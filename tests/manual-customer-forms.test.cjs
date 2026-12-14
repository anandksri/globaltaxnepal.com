const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");
const vm = require("node:vm");

function compile(file) {
  const filename = path.join(__dirname, "..", file);
  return {
    filename,
    code: ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
  };
}

const billingSource = compile("lib/admin/billing.ts");
const billingModule = new Module(billingSource.filename, module);
billingModule.filename = billingSource.filename;
billingModule.paths = Module._nodeModulePaths(path.dirname(billingSource.filename));
billingModule.require = (id) => id === "@/lib/admin/bikram-sambat"
  ? {
      isValidBsDate: () => false,
      normalizeDateInput: (value) => value,
      dateOrToday: (value) => value || "2026-12-14",
    }
  : Module.prototype.require.call(billingModule, id);
billingModule._compile(billingSource.code, billingSource.filename);

function loadActions(file, transaction) {
  const { code } = compile(file);
  const exports = {};
  const mocks = {
    "@prisma/client": require("@prisma/client"),
    "next/cache": { revalidatePath() {} },
    "next/navigation": { redirect: (url) => { throw new Error(`NEXT_REDIRECT ${url}`); } },
    "@/lib/admin/billing": billingModule.exports,
    "@/lib/admin/bikram-sambat": {
      normalizeDateInput: (value) => value,
      isValidBsDate: () => false,
      dateOrToday: (value) => value || "2026-12-14",
    },
    "@/lib/admin/auth": { requirePermission: async () => ({ id: "admin" }) },
    "@/lib/admin/sensitive-data": { encryptSensitiveText: () => null },
    "@/lib/prisma": { prisma: { $transaction: (callback) => callback(transaction) } },
  };
  vm.runInNewContext(code, {
    exports,
    require: (id) => Object.hasOwn(mocks, id) ? mocks[id] : require(id),
    console,
    Error,
    Date,
  });
  return exports;
}

function mockTransaction() {
  const calls = [];
  const client = {
    id: "client-1",
    displayName: "Manual Customer",
    contactPerson: null,
    email: null,
    phone: null,
    province: null,
    district: null,
    municipality: null,
    wardNumber: null,
    streetAddress: null,
    address: null,
    panNumber: null,
    vatRegistered: false,
    vatNumber: null,
    isActive: true,
  };
  const tx = {
    client: {
      create: async ({ data }) => { calls.push(["client", data]); return client; },
      findUnique: async ({ where }) => { calls.push(["findClient", where]); return client; },
    },
    companySettings: { findUnique: async () => ({ currencyCode: "NPR" }) },
    bill: { create: async ({ data }) => { calls.push(["bill", data]); return { id: "bill-1", billNumber: data.billNumber }; } },
    receiptVoucher: {
      create: async ({ data }) => { calls.push(["receipt", data]); return { id: "receipt-1", voucherNumber: data.voucherNumber }; },
      findUnique: async () => ({ clientId: client.id, voucherNumber: "RV-1", incomeRecord: null }),
      update: async ({ data }) => { calls.push(["receiptUpdate", data]); },
    },
    activityLog: { create: async () => {} },
  };
  return { tx, calls };
}

function billForm(mode) {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    customerMode: mode,
    manualName: "Manual Customer",
    billDate: "2026-11-30",
    customBillNumber: "B-1",
    itemDescription: "Service",
    itemQuantity: "1",
    itemUnit: "year",
    itemRate: "100",
  })) data.set(key, value);
  if (mode === "existing") data.set("clientId", "client-1");
  return data;
}

function receiptForm(mode) {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    customerMode: mode,
    manualName: "Manual Customer",
    voucherDate: "2026-11-30",
    amount: "100",
    method: "CASH",
    description: "",
    customVoucherNumber: "RV-1",
  })) data.set(key, value);
  if (mode === "existing") data.set("clientId", "client-1");
  return data;
}

test("manual bill forms accept the absent client field; existing customers still require one", () => {
  assert.equal(billingModule.exports.parseBillFormData(billForm("manual")).success, true);
  const missing = billForm("existing");
  missing.delete("clientId");
  const result = billingModule.exports.parseBillFormData(missing);
  assert.equal(result.success, false);
  assert.equal(result.error.issues[0].message, "Select a client.");
});

for (const [file, action] of [
  ["app/admin/(protected)/billing/actions.ts", "createBill"],
  ["app/admin/(protected)/details-bills/actions.ts", "createDetailsBill"],
]) {
  test(`${action} saves a manual customer without looking up an empty client ID`, async () => {
    const { tx, calls } = mockTransaction();
    const actions = loadActions(file, tx);
    await assert.rejects(actions[action]({}, billForm("manual")), /NEXT_REDIRECT/);
    assert.equal(calls.some(([kind]) => kind === "findClient"), false);
    assert.equal(calls.find(([kind]) => kind === "bill")[1].clientId, "client-1");
  });
}

test("receipt creation and update save manual customers and validate existing customer selection", async () => {
  const { tx, calls } = mockTransaction();
  const actions = loadActions("app/admin/(protected)/vouchers/actions.ts", tx);
  await assert.rejects(actions.createReceiptVoucher({}, receiptForm("manual")), /NEXT_REDIRECT/);
  await assert.rejects(actions.updateReceiptVoucher("receipt-1", {}, receiptForm("manual")), /NEXT_REDIRECT/);
  assert.equal(calls.filter(([kind]) => kind === "client").length, 2);
  assert.equal(calls.find(([kind]) => kind === "receipt")[1].clientId, "client-1");
  assert.equal(calls.find(([kind]) => kind === "receiptUpdate")[1].clientId, "client-1");

  const missing = receiptForm("existing");
  missing.delete("clientId");
  const result = await actions.createReceiptVoucher({}, missing);
  assert.equal(result.fieldErrors.clientId, "Select a client.");

  await assert.rejects(actions.createReceiptVoucher({}, receiptForm("existing")), /NEXT_REDIRECT/);
  assert.equal(calls.filter(([kind]) => kind === "findClient").length, 1);
});

test("forms without clients offer manual entry instead of an empty client selector", () => {
  const React = require("react");
  const { renderToStaticMarkup } = require("react-dom/server");
  for (const [file, component, props] of [
    ["app/admin/(protected)/billing/bill-form.tsx", "BillForm", { currencyCode: "NPR", today: "2026-11-30" }],
    ["app/admin/(protected)/details-bills/details-bill-form.tsx", "DetailsBillForm", { today: "2026-11-30" }],
    ["app/admin/(protected)/vouchers/voucher-form.tsx", "VoucherForm", { kind: "receipt", currencyCode: "NPR" }],
  ]) {
    const source = compile(file);
    const loaded = new Module(source.filename, module);
    loaded.filename = source.filename;
    loaded.paths = Module._nodeModulePaths(path.dirname(source.filename));
    loaded.require = (id) => id === "@/lib/admin/billing"
      ? billingModule.exports
      : id === "@/lib/admin/bikram-sambat"
      ? { adDateToBsDate: () => "", todayBsDate: () => "2083-08-28" }
      : Module.prototype.require.call(loaded, id);
    loaded._compile(source.code, source.filename);
    const html = renderToStaticMarkup(React.createElement(loaded.exports[component], {
      ...props,
      clients: [],
      action: async () => ({}),
    }));
    assert.match(html, /name="manualName"/);
    assert.doesNotMatch(html, /name="clientId"/);
  }
});

test("compliance form offers manual clients and direct document upload instead of stored-document selection", () => {
  const React = require("react");
  const { renderToStaticMarkup } = require("react-dom/server");
  const source = compile("app/admin/(protected)/tax/tax-forms.tsx");
  const bikramSambatModule = {
    adDateToBsDate: () => "",
    todayBsDate: () => "2083-08-28",
  };
  const loaded = new Module(source.filename, module);
  loaded.filename = source.filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(source.filename));
  loaded.require = (id) => id === "@/lib/admin/bikram-sambat"
    ? bikramSambatModule
    : Module.prototype.require.call(loaded, id);
  loaded._compile(source.code, source.filename);
  const html = renderToStaticMarkup(React.createElement(loaded.exports.ComplianceTaskForm, {
    action: async () => ({}),
    clients: [],
    staff: [],
  }));
  assert.match(html, /Create manual client/);
  assert.match(html, /name="uploadDocument"/);
  assert.match(html, /Any file type, up to 10 MB/);
  assert.match(html, /name="dueDate"/);
  assert.match(html, /placeholder="2083-08-28"/);
  assert.doesNotMatch(html, /tax-document-ids/);
});

test("optional compliance uploads ignore empty file selections", () => {
  const actionSource = fs.readFileSync(path.join(__dirname, "..", "app/admin/(protected)/tax/actions.ts"), "utf8");
  assert.match(actionSource, /if \(value\.size === 0\) return null;/);
  assert.doesNotMatch(actionSource, /COMPLIANCE_UPLOAD_EMPTY/);
});

test("compliance task table includes a delete action", () => {
  const pageSource = fs.readFileSync(path.join(__dirname, "..", "app/admin/(protected)/tax/compliance/page.tsx"), "utf8");
  const actionSource = fs.readFileSync(path.join(__dirname, "..", "app/admin/(protected)/tax/actions.ts"), "utf8");
  const formSource = fs.readFileSync(path.join(__dirname, "..", "app/admin/(protected)/tax/tax-forms.tsx"), "utf8");
  assert.match(pageSource, /DeleteComplianceTaskButton/);
  assert.match(pageSource, /deleteComplianceTask\.bind/);
  assert.match(actionSource, /export async function deleteComplianceTask/);
  assert.match(actionSource, /COMPLIANCE_TASK_DELETED/);
  assert.match(formSource, /Delete the compliance task/);
});

test("bill forms provide one draft print target and compact print CSS", () => {
  for (const file of [
    "app/admin/(protected)/billing/bill-form.tsx",
    "app/admin/(protected)/details-bills/details-bill-form.tsx",
  ]) {
    const source = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
    assert.match(source, /draft-invoice-print/);
    assert.doesNotMatch(source, /disabled={!billNumber && !initial}/);
  }
  const css = fs.readFileSync(path.join(__dirname, "..", "app/globals.css"), "utf8");
  assert.match(css, /size: A4 portrait/);
  assert.match(css, /break-inside: avoid;/);
});

test("bill and details bill documents do not print company logos", () => {
  for (const file of [
    "app/admin/(protected)/billing/[id]/page.tsx",
    "app/admin/(protected)/details-bills/[id]/page.tsx",
  ]) {
    const source = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
    assert.doesNotMatch(source, /<Image/);
  }
  const pdfSource = fs.readFileSync(
    path.join(__dirname, "..", "app/admin/(protected)/billing/[id]/pdf/route.ts"),
    "utf8",
  );
  assert.doesNotMatch(pdfSource, /SVGtoPDF|document\.image/);
});

test("receipt and payment vouchers have exactly one print target", () => {
  const source = fs.readFileSync(
    path.join(__dirname, "..", "app/admin/(protected)/vouchers/voucher-form.tsx"),
    "utf8",
  );
  assert.match(source, /Printable receipt voucher/);
  assert.match(source, /draft-voucher-print print-target/);
  const documentSource = fs.readFileSync(
    path.join(__dirname, "..", "app/admin/(protected)/vouchers/voucher-document.tsx"),
    "utf8",
  );
  assert.match(documentSource, /invoice-print print-target/);
  const css = fs.readFileSync(path.join(__dirname, "..", "app/globals.css"), "utf8");
  assert.match(css, /@page \{/);
  assert.match(css, /:has\(\.print-target\)/);
});

test("print CSS removes everything except the print target from layout", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "app/globals.css"), "utf8");
  const printCss = css.slice(css.indexOf("@media print"));
  assert.match(css, /size: A4 portrait/);
  // Non-target content must leave layout, not merely be invisible.
  assert.match(printCss, /body \*:not\(\.print-target\):not\(\.print-target \*\):not\(:has\(\.print-target\)\)\s*\{\s*display: none !important/);
  assert.match(printCss, /body \*:has\(\.print-target\):not\(\.print-target\)/);
  assert.match(printCss, /min-height: 0 !important/);
  assert.doesNotMatch(printCss, /visibility: hidden/);
  assert.doesNotMatch(printCss, /297mm/);
  assert.doesNotMatch(printCss, /position: absolute/);
});

test("normal and details bill tables expose delete actions", () => {
  const normalPage = fs.readFileSync(
    path.join(__dirname, "..", "app/admin/(protected)/billing/page.tsx"),
    "utf8",
  );
  const detailsPage = fs.readFileSync(
    path.join(__dirname, "..", "app/admin/(protected)/details-bills/page.tsx"),
    "utf8",
  );
  const normalActions = fs.readFileSync(
    path.join(__dirname, "..", "app/admin/(protected)/billing/actions.ts"),
    "utf8",
  );
  const detailsActions = fs.readFileSync(
    path.join(__dirname, "..", "app/admin/(protected)/details-bills/actions.ts"),
    "utf8",
  );
  assert.match(normalPage, /DeleteBillButton/);
  assert.match(detailsPage, /DeleteBillButton/);
  assert.match(normalActions, /export async function deleteBill/);
  assert.match(normalActions, /BILL_DELETED/);
  assert.match(detailsActions, /export async function deleteDetailsBill/);
  assert.match(detailsActions, /DETAILS_BILL_DELETED/);
});

test("a bill saves with only a customer: blank date, quantity, rate and rows fall back to defaults", () => {
  const data = new FormData();
  data.set("customerMode", "manual");
  data.set("manualName", "Only Name");
  for (const key of ["billDate", "itemDescription", "itemQuantity", "itemUnit", "itemRate"]) data.set(key, "");
  const result = billingModule.exports.parseBillFormData(data);
  assert.equal(result.success, true);
  assert.equal(result.data.billDate, "2026-12-14");
  assert.deepEqual({ ...result.data.items[0] }, { description: "", quantity: "1", unit: "unit", rate: "0" });

  const noRows = new FormData();
  noRows.set("customerMode", "manual");
  noRows.set("manualName", "Only Name");
  const withoutRows = billingModule.exports.parseBillFormData(noRows);
  assert.equal(withoutRows.success, true);
  assert.equal(withoutRows.data.items.length, 1);
  assert.equal(withoutRows.data.discount, "0");
});

test("a bill still needs a customer", () => {
  const data = billForm("manual");
  data.set("manualName", "");
  const result = billingModule.exports.parseBillFormData(data);
  assert.equal(result.success, false);
  assert.equal(result.error.issues[0].message, "Enter a customer name.");
});

test("a receipt voucher saves with a blank amount and date (amount 0, date today)", async () => {
  const { tx, calls } = mockTransaction();
  const actions = loadActions("app/admin/(protected)/vouchers/actions.ts", tx);
  const data = receiptForm("manual");
  data.set("amount", "");
  data.set("voucherDate", "");
  await assert.rejects(actions.createReceiptVoucher({}, data), /NEXT_REDIRECT/);
  const receipt = calls.find(([kind]) => kind === "receipt")[1];
  assert.equal(receipt.amount.toString(), "0");
  assert.equal(receipt.voucherDate.toISOString().slice(0, 10), "2026-12-14");
});

test("income saves with no category, amount or description, filed under Uncategorized", async () => {
  const { tx, calls } = mockTransaction();
  tx.accountCategory = {
    upsert: async (args) => { calls.push(["category", args]); return { id: "category-1" }; },
  };
  tx.accountNumberSequence = { upsert: async () => ({ currentValue: 1 }) };
  tx.incomeRecord = { create: async ({ data }) => { calls.push(["income", data]); return { id: "income-1", referenceNumber: "INC-1" }; } };
  const actions = loadActions("app/admin/(protected)/accounts/actions.ts", tx);
  const data = new FormData();
  for (const key of ["date", "categoryId", "amount", "description", "reference", "clientId"]) data.set(key, "");
  await assert.rejects(actions.createIncome({}, data), /NEXT_REDIRECT/);
  const category = calls.find(([kind]) => kind === "category")[1];
  assert.equal(category.where.type_name.name, "Uncategorized");
  const income = calls.find(([kind]) => kind === "income")[1];
  assert.equal(income.categoryId, "category-1");
  assert.equal(income.amount.toString(), "0");
  assert.equal(income.method, "CASH");
  assert.equal(income.incomeDate.toISOString().slice(0, 10), "2026-12-14");
});

test("editing a compliance task keeps its existing BS dates", () => {
  const React = require("react");
  const { renderToStaticMarkup } = require("react-dom/server");
  const source = compile("app/admin/(protected)/tax/tax-forms.tsx");
  const loaded = new Module(source.filename, module);
  loaded.filename = source.filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(source.filename));
  loaded.require = (id) => id === "@/lib/admin/bikram-sambat"
    ? { adDateToBsDate: () => "", todayBsDate: () => "2083-08-28" }
    : Module.prototype.require.call(loaded, id);
  loaded._compile(source.code, source.filename);
  const html = renderToStaticMarkup(React.createElement(loaded.exports.ComplianceTaskForm, {
    action: async () => ({}),
    clients: [],
    staff: [],
    initial: {
      title: "t", clientId: "", category: "", description: "", dueDate: "2083-08-29",
      assignedToId: "", status: "COMPLETED", completedAt: "2083-09-01", notes: "", documentIds: [],
    },
  }));
  assert.match(html, /value="2083-08-29"/);
  assert.match(html, /value="2083-09-01"/);
  const record = React.createElement(loaded.exports.TaxRecordForm, {
    action: async () => ({}),
    clients: [],
    documents: [],
    initial: { clientId: "", taxPeriod: "", taxType: "", filingStatus: "NOT_FILED", filingDate: "2083-05-02", dueDate: "2083-05-30", notes: "", documentIds: [] },
  });
  const recordHtml = renderToStaticMarkup(record);
  assert.match(recordHtml, /value="2083-05-02"/);
  assert.match(recordHtml, /value="2083-05-30"/);
});

test("only identifying fields are marked required on the management forms", () => {
  const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  const count = (file) => (read(file).match(/\brequired\b/g) ?? []).length;
  // bill: customer select + manual name; voucher: the same per kind; tax: client, title, manual client name.
  assert.equal(count("app/admin/(protected)/billing/bill-form.tsx"), 2);
  assert.equal(count("app/admin/(protected)/details-bills/details-bill-form.tsx"), 2);
  assert.equal(count("app/admin/(protected)/vouchers/voucher-form.tsx"), 4);
  assert.equal(count("app/admin/(protected)/tax/tax-forms.tsx"), 3);
  assert.equal(count("app/admin/(protected)/accounts/account-form.tsx"), 0);
  assert.equal(count("app/admin/(protected)/students/registers/register-form.tsx"), 0);
});
