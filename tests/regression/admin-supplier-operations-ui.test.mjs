import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

function file(path) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

test("supplier operations UI uses active admin APIs without Daju or fulfillment authority leaks", () => {
  const navigation = file("components/admin/admin-navigation.ts");
  const supplierPage = file("app/admin/suppliers/page.tsx");
  const supplierWorkspace = file("components/admin/suppliers/AdminSuppliersWorkspace.tsx");
  const bindingSheet = file("components/admin/suppliers/AdminSupplierBindingSheet.tsx");
  const products = [
    file("app/admin/products/page.tsx"),
    file("hooks/admin/useAdminProducts.ts"),
    file("components/admin/products/AdminProductTable.tsx"),
    file("components/admin/products/AdminProductDialogs.tsx"),
  ].join("\n");
  const uiRegistry = file("components/admin/suppliers/supplier-ui-registry.ts");
  const browserSources = [supplierPage, supplierWorkspace, bindingSheet, uiRegistry].join("\n");

  assert.match(navigation, /label: "供应商管理", href: "\/admin\/suppliers"/);
  assert.match(supplierWorkspace, /import AdminPageShell from "@\/components\/admin\/AdminPageShell"/);
  assert.match(supplierWorkspace, /<AdminPageShell/);

  assert.match(uiRegistry, /adminEndpoint: "\/api\/admin\/suppliers\/didipifa"/);
  assert.match(uiRegistry, /adminEndpoint: "\/api\/admin\/suppliers\/xingxuan"/);
  assert.match(uiRegistry, /adminEndpoint: "\/api\/admin\/suppliers\/bitrefill"/);
  assert.doesNotMatch(uiRegistry, /\/api\/admin\/suppliers\/kuajingzy/);
  assert.match(uiRegistry, /code: "daju"[\s\S]*?大橘AI（历史受控）[\s\S]*?adminEndpoint: "\/api\/admin\/suppliers\/daju"/);
  assert.match(supplierWorkspace, /activeSupplier\.adminEndpoint}\?resource=balance/);
  assert.match(supplierWorkspace, /activeSupplier\.adminEndpoint}\?resource=products/);
  assert.match(supplierWorkspace, /activeSupplier\.adminEndpoint}\?resource=product&id=\$\{encodeURIComponent\(String\(productId\)\)\}/);
  assert.match(supplierWorkspace, /supplierUiRegistry\.map/);
  assert.doesNotMatch(browserSources, /ai\.hanfolk\.xyz/i);
  assert.doesNotMatch(browserSources, /X-API-Key|DAJU_API_KEY|process\.env/i);
  assert.doesNotMatch(browserSources, /\/purchase(?:[/?"'`]|$)|action:\s*["']purchase["']/i);

  assert.match(products, /供应商绑定/);
  assert.match(products, /<AdminSupplierBindingSheet/);
  assert.match(products, /<SupplierBindingBadge product=\{product\}/);

  // Retired Daju and KuajingZY UI/API bindings must be gone from active binding sheet.
  assert.doesNotMatch(bindingSheet, /\/api\/admin\/suppliers\/daju/);
  assert.doesNotMatch(bindingSheet, /KuajingZySkuBindingFields/);
  assert.match(bindingSheet, /<DidipifaSkuBindingFields/);
  assert.match(bindingSheet, /<BitrefillSkuBindingFields/);
  assert.equal(existsSync(join(process.cwd(), "components/admin/suppliers/KuajingZySkuBindingFields.tsx")), false);
  assert.equal(existsSync(join(process.cwd(), "app/api/admin/suppliers/daju/route.ts")), true);
  assert.equal(existsSync(join(process.cwd(), "app/api/admin/suppliers/daju/bindings/[productId]/route.ts")), false);
  for (const kjRoute of [
    "app/api/admin/suppliers/kuajingzy/route.ts",
    "app/api/admin/suppliers/kuajingzy/bindings/[productId]/route.ts",
    "app/api/admin/suppliers/kuajingzy/stock/[productId]/route.ts",
  ]) {
    const src = readFileSync(join(process.cwd(), kjRoute), "utf8");
    assert.match(src, /KUAJINGZY_RETIRED/);
    assert.match(src, /status:\s*410/);
  }

  assert.match(products, /metadata_base/);
  assert.match(products, /\{ \.\.\.productForm\.metadata_base \}/);
  for (const operation of ["listProducts", "getProduct", "createProduct", "updateProduct", "deleteProduct"]) {
    assert.match(products, new RegExp(`${operation}\\(`));
  }
});
