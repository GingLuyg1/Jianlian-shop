import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();

function readRel(relPath) {
  return fs.readFileSync(path.join(root, relPath), "utf8");
}

test("AdminSupplierBindingSheet exposes Xingxuan AI tab and defaults to it for xingxuan-bound SKUs", () => {
  const sheetSrc = readRel("components/admin/suppliers/AdminSupplierBindingSheet.tsx");
  assert.match(sheetSrc, /import XingxuanSkuBindingFields from "\.\/XingxuanSkuBindingFields"/);
  assert.match(sheetSrc, /metadata\.supplier === "xingxuan"\s*\?\s*"xingxuan"/);
  assert.match(sheetSrc, /value:\s*"xingxuan",\s*name:\s*"星选 AI"/);
  assert.match(sheetSrc, /provider === "xingxuan"/);
  assert.match(sheetSrc, /<XingxuanSkuBindingFields/);
});

test("XingxuanSkuBindingFields wires catalog, detail, POST bind, DELETE unbind, and explicit errors", () => {
  const fieldsSrc = readRel("components/admin/suppliers/XingxuanSkuBindingFields.tsx");
  assert.match(fieldsSrc, /\/api\/admin\/suppliers\/xingxuan\?resource=products/);
  assert.match(fieldsSrc, /\/api\/admin\/suppliers\/xingxuan\?resource=product&id=/);
  assert.match(fieldsSrc, /\/api\/admin\/suppliers\/xingxuan\/bindings\/\$\{encodeURIComponent\(product\.id\)\}/);
  assert.match(fieldsSrc, /method:\s*"POST"/);
  assert.match(fieldsSrc, /method:\s*"DELETE"/);
  assert.match(fieldsSrc, /supplier_product_id/);
  assert.match(fieldsSrc, /supplier_sku_id/);
  assert.match(fieldsSrc, /supplier_cost/);
  assert.match(fieldsSrc, /supplier_max_unit_cost/);
  assert.match(fieldsSrc, /supplier_auto_purchase_enabled/);
  assert.match(fieldsSrc, /setSaveError\(/);
  assert.match(fieldsSrc, /window\.confirm/);
});
