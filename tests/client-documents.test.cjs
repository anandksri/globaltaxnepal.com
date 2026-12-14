const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");
const vm = require("node:vm");

let bikramSambat;

function loadModule(relativePath) {
  const filename = path.join(__dirname, "..", relativePath);
  const source = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  loaded.require = (id) => id === "@/lib/admin/bikram-sambat"
    ? (bikramSambat ??= loadModule("lib/admin/bikram-sambat.ts"))
    : Module.prototype.require.call(loaded, id);
  loaded._compile(source, filename);
  return loaded.exports;
}

function loadCreateClient() {
  const calls = [];
  const tx = {
    client: { create: async ({ data }) => { calls.push(["client", data]); return { id: "client-1" }; } },
    document: { create: async ({ data }) => { calls.push(["document", data]); return { id: "document-1" }; } },
    activityLog: { create: async () => {} },
  };
  const mocks = {
    "@prisma/client": require("@prisma/client"),
    "next/cache": { revalidatePath() {} },
    "next/navigation": { redirect: (url) => { throw new Error(`REDIRECT ${url}`); } },
    "@/lib/admin/auth": { requirePermission: async (module, action) => { calls.push(["permission", module, action]); return { id: "admin" }; } },
    "@/lib/admin/bikram-sambat": loadModule("lib/admin/bikram-sambat.ts"),
    "@/lib/admin/clients": loadModule("lib/admin/clients.ts"),
    "@/lib/admin/document-storage": {
      maxDocumentSize: 10 * 1024 * 1024,
      getDocumentFileMetadata: (name, type, bytes) =>
        name.endsWith(".png") && type === "image/png" && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
          ? { storageKey: "image.png", mimeType: type }
          : name.endsWith(".pdf") && type === "application/pdf" && bytes.subarray(0, 5).toString() === "%PDF-"
            ? { storageKey: "file.pdf", mimeType: type }
            : { storageKey: "file-key", mimeType: "application/octet-stream" },
    },
    "@/lib/prisma": { prisma: { $transaction: (callback) => callback(tx) } },
  };
  const filename = path.join(__dirname, "../app/admin/(protected)/clients/actions.ts");
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    require: (id) => Object.hasOwn(mocks, id) ? mocks[id] : require(id),
    File,
    Buffer,
    Date,
    console,
  });
  return { createClient: exports.createClient, calls };
}

function clientForm() {
  const form = new FormData();
  for (const name of [
    "contactPerson", "email", "phone", "additionalContactName", "additionalContactMobile",
    "additionalContactAddress", "additionalContactFirmName", "province", "district",
    "municipality", "wardNumber", "streetAddress", "panNumber", "vatNumber", "registrationDate", "notes",
  ]) form.set(name, "");
  form.set("type", "INDIVIDUAL");
  form.set("displayName", "Client");
  form.set("vatRegistered", "false");
  form.set("isActive", "true");
  return form;
}

function appendDocument(form, file, title, category, date = "") {
  form.append("documentFiles", file);
  form.append("documentTitles", title);
  form.append("documentCategories", category);
  form.append("documentDates", date);
}

test("creates a client without documents or document permission", async () => {
  const { createClient, calls } = loadCreateClient();
  await assert.rejects(createClient({}, clientForm()), /REDIRECT \/admin\/clients\/client-1/);
  assert.equal(calls.filter(([kind]) => kind === "document").length, 0);
  assert.equal(calls.some(([kind, module]) => kind === "permission" && module === "DOCUMENTS"), false);
});

test("ignores unselected file placeholders, including multipart empty strings", async () => {
  const { createClient, calls } = loadCreateClient();
  const form = clientForm();
  appendDocument(form, "", "", "PAN_CERTIFICATE");
  appendDocument(form, new File([], "", { type: "application/octet-stream" }), "", "OTHER");
  await assert.rejects(createClient({}, form), /REDIRECT/);
  assert.equal(calls.some(([kind]) => kind === "document"), false);
  assert.equal(calls.some(([kind, module]) => kind === "permission" && module === "DOCUMENTS"), false);
});

test("saves selected documents with their corresponding metadata", async () => {
  const { createClient, calls } = loadCreateClient();
  const form = clientForm();
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  appendDocument(form, new File([png], "one.png", { type: "image/png" }), "First", "PAN_CERTIFICATE", "2083-08-15");
  appendDocument(form, new File([png], "two.png", { type: "image/png" }), "", "OTHER");
  await assert.rejects(createClient({}, form), /REDIRECT/);
  const documents = calls.filter(([kind]) => kind === "document").map(([, data]) => data);
  assert.equal(documents.length, 2);
  assert.equal(documents[0].title, "First");
  assert.equal(documents[0].category, "PAN_CERTIFICATE");
  // The attachment date is typed in BS and stored as the matching AD date.
  assert.equal(documents[0].documentDate.toISOString().slice(0, 10), "2026-11-30");
  assert.equal(documents[1].title, "two");
  assert.equal(documents[1].category, "OTHER");
  assert.ok(calls.some(([kind, module]) => kind === "permission" && module === "DOCUMENTS"));
});

test("rejects a selected empty file instead of silently dropping it", async () => {
  const { createClient, calls } = loadCreateClient();
  const form = clientForm();
  appendDocument(form, new File([], "empty.png", { type: "image/png" }), "", "OTHER");
  const result = await createClient({}, form);
  assert.equal(result.fieldErrors.documentFile, "The selected file is empty.");
  assert.equal(calls.some(([kind]) => kind === "client"), false);
});

test("saves PDF PAN and other document types with their metadata", async () => {
  const { createClient, calls } = loadCreateClient();
  const form = clientForm();
  appendDocument(form, new File(["%PDF-1.7"], "pan.pdf", { type: "application/pdf" }), "PAN", "PAN_CERTIFICATE");
  appendDocument(form, new File(["word content"], "certificate.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }), "Certificate", "SUPPORTING_DOCUMENT");
  appendDocument(form, new File(["archive"], "other.zip", { type: "application/zip" }), "Other", "OTHER");
  await assert.rejects(createClient({}, form), /REDIRECT/);
  const documents = calls.filter(([kind]) => kind === "document").map(([, data]) => data);
  assert.deepEqual(documents.map(({ originalName }) => originalName), ["pan.pdf", "certificate.docx", "other.zip"]);
  assert.deepEqual(documents.map(({ category }) => category), ["PAN_CERTIFICATE", "SUPPORTING_DOCUMENT", "OTHER"]);
  assert.deepEqual(documents.map(({ mimeType }) => mimeType), ["application/pdf", "application/octet-stream", "application/octet-stream"]);
});
