const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

const file = path.join(__dirname, "../lib/admin/bikram-sambat.ts");
const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const loaded = new Module(file, module);
loaded.filename = file;
loaded.paths = Module._nodeModulePaths(path.dirname(file));
loaded._compile(code, file);
const bs = loaded.exports;

test("typed dates are BS: valid ones convert to AD and blank stays blank", () => {
  assert.equal(bs.normalizeDateInput("2083-08-15"), "2026-11-30");
  assert.equal(bs.normalizeDateInput("  2083-08-15 "), "2026-11-30");
  assert.equal(bs.normalizeDateInput(""), "");
  assert.equal(bs.normalizeDateInput("   "), "");
});

test("a value that is not a valid BS date is marked invalid instead of passing as AD", () => {
  for (const value of ["2101-01-01", "1999-12-30", "2083-14-01", "2083-08-45", "30/11/2026", "abc"]) {
    assert.equal(bs.normalizeDateInput(value), bs.invalidDateInput, value);
  }
  assert.equal(bs.dateOrToday("2101-01-01"), bs.invalidDateInput);
});

test("a blank date means today in Nepal, as an AD date", () => {
  assert.match(bs.dateOrToday(""), /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(bs.dateOrToday(""), bs.todayAdDate());
  assert.equal(bs.todayBsDate(), bs.adDateToBsDate(bs.todayAdDate()));
});

test("AD to BS and back is lossless, and an already-BS value is not converted again", () => {
  assert.equal(bs.adDateToBsDate("2026-11-30"), "2083-08-15");
  assert.equal(bs.normalizeDateInput(bs.adDateToBsDate("2026-11-30")), "2026-11-30");
  // A BS year is outside the AD range, so converting it again yields nothing rather than a wrong date.
  assert.equal(bs.adDateToBsDate("2083-08-15"), "");
  assert.equal(bs.adDateToBsDate(null), "");
  assert.equal(bs.formatBsDate(null), "—");
});

test("the BS text field formats digits as YYYY-MM-DD while typing", () => {
  assert.equal(bs.formatBsDateInput("2083"), "2083");
  assert.equal(bs.formatBsDateInput("208308"), "2083-08");
  assert.equal(bs.formatBsDateInput("20830815"), "2083-08-15");
  assert.equal(bs.formatBsDateInput("2083-08-15-99"), "2083-08-15");
  assert.equal(bs.formatBsDateInput("ab2c"), "2");
});
