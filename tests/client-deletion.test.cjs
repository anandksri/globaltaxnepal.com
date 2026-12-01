const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");
const vm = require("node:vm");
const { PrismaClient } = require("@prisma/client");

function loadAction(prisma, admin, removeStoredDocument = async () => {}) {
  const clientsPath = path.join(__dirname, "../lib/admin/clients.ts");
  const clientsModule = new Module(clientsPath, module);
  clientsModule.filename = clientsPath;
  clientsModule.paths = Module._nodeModulePaths(path.dirname(clientsPath));
  clientsModule._compile(ts.transpileModule(fs.readFileSync(clientsPath, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, clientsPath);
  const mocks = {
    "@prisma/client": require("@prisma/client"),
    "next/cache": { revalidatePath() {} },
    "next/navigation": { redirect: (url) => { throw new Error(`REDIRECT ${url}`); } },
    "@/lib/admin/auth": { requirePermission: async (module, action) => {
      assert.equal(module, "CLIENTS");
      assert.equal(action, "DELETE");
      return admin;
    } },
    "@/lib/admin/clients": clientsModule.exports,
    "@/lib/admin/document-storage": { removeStoredDocument },
    "@/lib/prisma": { prisma },
  };
  const filename = path.join(__dirname, "../app/admin/(protected)/clients/actions.ts");
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, {
    exports, require: (id) => Object.hasOwn(mocks, id) ? mocks[id] : require(id),
    File, Buffer, Date, console,
  });
  return exports.deleteClient;
}

test("permanently deletes client records while preserving shared items", {
  skip: !process.env.CLIENT_DELETE_TEST_DATABASE_URL,
}, async () => {
  const prisma = new PrismaClient({ datasources: { db: { url: process.env.CLIENT_DELETE_TEST_DATABASE_URL } } });
  try {
    const role = await prisma.role.create({ data: { name: `delete-test-${crypto.randomUUID()}` } });
    const user = await prisma.user.create({ data: { email: `${crypto.randomUUID()}@example.test`, passwordHash: "test", roleId: role.id } });
    const client = await prisma.client.create({ data: { type: "INDIVIDUAL", displayName: "Delete client" } });
    const other = await prisma.client.create({ data: { type: "INDIVIDUAL", displayName: "Keep client" } });
    const category = await prisma.accountCategory.create({ data: { name: crypto.randomUUID(), type: "INCOME" } });
    const bill = await prisma.bill.create({ data: {
      billNumber: crypto.randomUUID(), clientId: client.id, clientName: client.displayName,
      billDate: new Date(), subtotal: 100, taxableAmount: 100, totalAmount: 100, createdById: user.id,
      items: { create: { description: "Test", quantity: 1, unit: "unit", rate: 100, amount: 100, position: 0 } },
    } });
    const payment = await prisma.payment.create({ data: {
      billId: bill.id, receivedById: user.id, paymentDate: new Date(), method: "CASH", amount: 100,
    } });
    const income = await prisma.incomeRecord.create({ data: {
      referenceNumber: crypto.randomUUID(), incomeDate: new Date(), categoryId: category.id,
      description: "Test", amount: 100, method: "CASH", clientId: client.id,
      sourcePaymentId: payment.id, createdById: user.id,
    } });
    const receipt = await prisma.receiptVoucher.create({ data: {
      voucherNumber: crypto.randomUUID(), clientId: client.id, clientName: client.displayName,
      voucherDate: new Date(), amount: 100, method: "CASH", description: "Test", createdById: user.id,
    } });
    const tax = await prisma.clientTaxRecord.create({ data: {
      clientId: client.id, vatRegistered: false, taxPeriod: "2026", taxType: "test",
    } });
    const task = await prisma.complianceTask.create({ data: {
      clientId: client.id, title: "Delete task", category: "test", dueDate: new Date(), createdById: user.id,
    } });
    const sharedTask = await prisma.complianceTask.create({ data: {
      clientId: client.id, title: "Shared task", category: "test", dueDate: new Date(), createdById: user.id,
    } });
    await prisma.notification.create({ data: { userId: user.id, title: "Task", body: "Test", taskId: task.id } });
    const register = await prisma.officeRegister.create({ data: {
      kind: "test", title: "Delete register", clientId: client.id, data: {}, createdById: user.id,
    } });
    const otherRegister = await prisma.officeRegister.create({ data: {
      kind: "test", title: "Keep register", clientId: other.id, data: {}, createdById: user.id,
      tasks: { create: { taskId: sharedTask.id } },
    } });
    const makeDocument = (title, fileData) => prisma.document.create({ data: {
      clientId: client.id, title, category: "OTHER", originalName: `${title}.pdf`,
      storageKey: `${crypto.randomUUID()}.pdf`, mimeType: "application/pdf", fileSize: 5,
      fileData, uploadedById: user.id,
    } });
    const ownDoc = await makeDocument("private", null);
    const sharedDoc = await makeDocument("shared", Buffer.from("%PDF-"));
    await prisma.clientMonthlyData.create({ data: {
      clientId: client.id, dates: {}, documents: { create: { documentId: ownDoc.id } },
    } });
    await prisma.clientMonthlyData.create({ data: {
      clientId: other.id, dates: {}, documents: { create: { documentId: sharedDoc.id } },
    } });
    await prisma.taxRecordDocument.create({ data: { taxRecordId: tax.id, documentId: ownDoc.id } });
    await prisma.officeRegisterDocument.create({ data: { registerId: register.id, documentId: sharedDoc.id } });

    const restricted = loadAction(prisma, { id: user.id, roleName: "STAFF", permissions: [] });
    const denied = await restricted(client.id, {}, new FormData());
    assert.match(denied.error, /delete permission for BILLING/);
    assert.ok(await prisma.client.findUnique({ where: { id: client.id } }));
    assert.ok(await prisma.bill.findUnique({ where: { id: bill.id } }));

    const removedFiles = [];
    const action = loadAction(prisma, { id: user.id, roleName: "SUPER_ADMIN", permissions: [] }, async (key) => removedFiles.push(key));
    await assert.rejects(action(client.id, {}, new FormData()), /REDIRECT \/admin\/clients/);
    assert.equal(await prisma.client.findUnique({ where: { id: client.id } }), null);
    assert.equal(await prisma.bill.findUnique({ where: { id: bill.id } }), null);
    assert.equal(await prisma.payment.findUnique({ where: { id: payment.id } }), null);
    assert.equal(await prisma.incomeRecord.findUnique({ where: { id: income.id } }), null);
    assert.equal(await prisma.receiptVoucher.findUnique({ where: { id: receipt.id } }), null);
    assert.equal(await prisma.clientTaxRecord.findUnique({ where: { id: tax.id } }), null);
    assert.equal(await prisma.officeRegister.findUnique({ where: { id: register.id } }), null);
    assert.equal(await prisma.complianceTask.findUnique({ where: { id: task.id } }), null);
    assert.equal(await prisma.notification.count({ where: { taskId: task.id } }), 0);
    assert.equal(await prisma.document.findUnique({ where: { id: ownDoc.id } }), null);
    assert.deepEqual(removedFiles, [ownDoc.storageKey]);
    assert.equal((await prisma.document.findUniqueOrThrow({ where: { id: sharedDoc.id } })).clientId, null);
    assert.equal((await prisma.complianceTask.findUniqueOrThrow({ where: { id: sharedTask.id } })).clientId, null);
    assert.ok(await prisma.officeRegister.findUnique({ where: { id: otherRegister.id } }));
    assert.ok(await prisma.clientMonthlyDocument.findUnique({ where: { clientId_documentId: { clientId: other.id, documentId: sharedDoc.id } } }));
    assert.equal(await prisma.activityLog.count({ where: { action: "CLIENT_DELETED", targetId: client.id } }), 1);
  } finally {
    await prisma.$disconnect();
  }
});
