const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");
const vm = require("node:vm");

function load(relativePath, mocks = {}, globals = {}) {
  const filename = path.join(__dirname, "..", relativePath);
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, {
    exports, require: (id) => Object.hasOwn(mocks, id) ? mocks[id] : require(id),
    Buffer, File, FormData, Headers, Response, ReadableStream, Date, console, process,
    ...globals,
  });
  return exports;
}

function setup(database, userId = "admin") {
  const sessions = new Map();
  const chunks = new Map();
  const documents = [];
  const transaction = {
    documentUpload: {
      updateMany: async ({ where }) => {
        const session = sessions.get(where.id);
        if (!session || session.userId !== where.userId || session.size !== where.size || session.nextIndex !== where.nextIndex) return { count: 0 };
        session.nextIndex++;
        return { count: 1 };
      },
      delete: async ({ where }) => { sessions.delete(where.id); chunks.delete(where.id); },
    },
    documentUploadChunk: {
      create: async ({ data }) => { const items = chunks.get(data.uploadId) ?? []; items.push(data); chunks.set(data.uploadId, items); },
      findMany: async ({ where }) => chunks.get(where.uploadId) ?? [],
    },
    client: { findUnique: async () => ({ id: "client" }) },
    document: { create: async ({ data }) => { documents.push(data); return { id: "document-1" }; } },
    activityLog: { create: async () => {} },
  };
  const prisma = database ?? {
    documentUpload: {
      deleteMany: async () => {},
      create: async ({ data }) => sessions.set(data.id, { ...data, nextIndex: 0 }),
    },
    $transaction: async (callback) => callback(transaction),
  };
  const storage = load("lib/admin/document-storage.ts", { "server-only": {} });
  const upload = load("lib/admin/document-upload.ts", {}, { crypto: crypto.webcrypto });
  const route = load("app/admin/(protected)/documents/upload/chunk/route.ts", {
    "@/lib/admin/auth": { requirePermission: async () => ({ id: userId }) },
    "@/lib/admin/document-upload": upload,
    "@/lib/admin/document-storage": storage,
    "@/lib/prisma": { prisma },
  });
  let requests = 0;
  const client = load("lib/admin/document-upload.ts", {}, {
    crypto: crypto.webcrypto,
    fetch: async (_url, options) => {
      requests++;
      return route.POST({
        headers: new Headers({ origin: "https://example.test" }),
        nextUrl: { origin: "https://example.test" },
        formData: async () => options.body,
      });
    },
  });
  return { client, route, documents, sessions, getRequests: () => requests };
}

function form(file) {
  const data = new FormData();
  data.set("title", "Test");
  data.set("category", "OTHER");
  data.set("clientId", "");
  data.set("description", "");
  data.set("file", file);
  return data;
}

function multiForm(files) {
  const data = new FormData();
  data.set("title", "Test");
  data.set("category", "OTHER");
  data.set("clientId", "");
  data.set("description", "");
  for (const file of files) data.append("file", file);
  return data;
}

test("uploads a 50 MB file in chunks and reconstructs it exactly", async () => {
  const { client, documents, sessions, getRequests } = setup();
  const content = Buffer.alloc(50 * 1024 * 1024, 0x5a);
  const id = await client.uploadDocument(form(new File([content], "archive.zip", { type: "application/zip" })));
  assert.equal(id, "document-1");
  assert.equal(getRequests(), 17);
  assert.equal(documents[0].originalName, "archive.zip");
  assert.equal(documents[0].mimeType, "application/octet-stream");
  assert.ok(Buffer.from(documents[0].fileData).equals(content));
  assert.equal(sessions.size, 0);
});

test("uploads with a blank title and category, using the file name and Other", async () => {
  const { client, documents } = setup();
  const data = form(new File(["%PDF-1.7"], "Invoice March.pdf", { type: "application/pdf" }));
  data.set("title", "");
  data.set("category", "");
  await client.uploadDocument(data);
  assert.equal(documents[0].title, "Invoice March");
  assert.equal(documents[0].category, "OTHER");
});

test("rejects files over 500 MB before making a request", async () => {
  const { client, getRequests } = setup();
  await assert.rejects(client.uploadDocument(form(new File([Buffer.alloc(500 * 1024 * 1024 + 1)], "large.docx"))), /500 MB/);
  assert.equal(getRequests(), 0);
});

test("uploads several files selected at once, each as its own document named after its file", async () => {
  const { client, documents } = setup();
  const ids = await client.uploadDocuments(multiForm([
    new File(["%PDF-1.7"], "Invoice March.pdf", { type: "application/pdf" }),
    new File(["%PDF-1.7"], "Invoice April.pdf", { type: "application/pdf" }),
  ]));
  assert.equal(ids.length, 2);
  assert.equal(documents.length, 2);
  assert.equal(documents[0].title, "Invoice March");
  assert.equal(documents[1].title, "Invoice April");
  assert.equal(documents[0].category, "OTHER");
  assert.equal(documents[1].category, "OTHER");
});

test("reports progress while uploading multiple files", async () => {
  const { client } = setup();
  const calls = [];
  await client.uploadDocuments(multiForm([
    new File(["a"], "one.txt"),
    new File(["b"], "two.txt"),
  ]), (completed, total, fileName) => calls.push([completed, total, fileName]));
  assert.deepEqual(calls, [
    [0, 2, "one.txt"],
    [1, 2, "two.txt"],
    [2, 2, ""],
  ]);
});

test("rejects a batch with more than 200 files", async () => {
  const { client, getRequests } = setup();
  const files = Array.from({ length: 201 }, (_, index) => new File(["x"], `file-${index}.txt`));
  await assert.rejects(client.uploadDocuments(multiForm(files)), /no more than 200 files/);
  assert.equal(getRequests(), 0);
});

test("rejects an empty batch", async () => {
  const { client } = setup();
  await assert.rejects(client.uploadDocuments(multiForm([])), /at least one document file/);
});

test("keeps verified PDF previews and treats spoofed or active files as downloads", async () => {
  const { client, documents } = setup();
  await client.uploadDocument(form(new File(["%PDF-1.7"], "ok.pdf", { type: "application/pdf" })));
  await client.uploadDocument(form(new File(["<script>alert(1)</script>"], "fake.png", { type: "image/png" })));
  await client.uploadDocument(form(new File(["<svg/>"], "drawing.svg", { type: "image/svg+xml" })));
  assert.equal(documents[0].mimeType, "application/pdf");
  assert.equal(documents[1].mimeType, "application/octet-stream");
  assert.equal(documents[2].mimeType, "application/octet-stream");
});

test("rejects an out-of-order chunk", async () => {
  const { route } = setup();
  const data = form(new File([Buffer.alloc(1)], "test.zip"));
  data.set("uploadId", crypto.randomUUID());
  data.set("index", "1");
  data.set("size", String(3 * 1024 * 1024 + 1));
  const response = await route.POST({
    headers: new Headers({ origin: "https://example.test" }),
    nextUrl: { origin: "https://example.test" },
    formData: async () => data,
  });
  assert.equal(response.status, 400);
});

test("streams large downloads and keeps unknown file types as attachments", async () => {
  const contents = Buffer.alloc(5 * 1024 * 1024, 0x5a);
  const route = load("app/admin/(protected)/documents/[id]/file/route.ts", {
    "@/lib/admin/auth": { requirePermission: async () => ({}) },
    "@/lib/admin/document-storage": {},
    "@/lib/admin/documents": { getDocumentFile: async () => ({
      id: "document-1", fileData: contents, originalName: "report.docx",
      mimeType: "application/octet-stream",
    }) },
  });
  const response = await route.GET(
    { nextUrl: new URL("https://example.test/file?inline=1") },
    { params: Promise.resolve({ id: "document-1" }) },
  );
  assert.match(response.headers.get("content-disposition"), /^attachment/);
  assert.equal(response.headers.get("content-length"), String(contents.length));
  assert.ok(Buffer.from(await response.arrayBuffer()).equals(contents));
});

test("stores a 50 MB upload in PostgreSQL", { skip: !process.env.DOCUMENT_UPLOAD_TEST_DATABASE_URL }, async () => {
  const { PrismaClient } = require("@prisma/client");
  const prisma = new PrismaClient({ datasources: { db: { url: process.env.DOCUMENT_UPLOAD_TEST_DATABASE_URL } } });
  try {
    const role = await prisma.role.create({ data: { name: `upload-test-${crypto.randomUUID()}` } });
    const user = await prisma.user.create({ data: {
      email: `${crypto.randomUUID()}@example.test`, passwordHash: "test", roleId: role.id,
    } });
    const { client } = setup(prisma, user.id);
    const content = Buffer.alloc(50 * 1024 * 1024, 0x5a);
    const id = await client.uploadDocument(form(new File([content], "archive.zip", { type: "application/zip" })));
    const document = await prisma.document.findUniqueOrThrow({ where: { id } });
    assert.ok(Buffer.from(document.fileData).equals(content));
    assert.equal(await prisma.documentUpload.count({ where: { userId: user.id } }), 0);
    await prisma.activityLog.deleteMany({ where: { actorId: user.id } });
    await prisma.document.delete({ where: { id } });
    await prisma.user.delete({ where: { id: user.id } });
    await prisma.role.delete({ where: { id: role.id } });
  } finally {
    await prisma.$disconnect();
  }
});
