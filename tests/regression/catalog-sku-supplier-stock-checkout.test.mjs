import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const file = (name) => fs.readFileSync(path.join(root, name), "utf8");

test("admin product edit exposes database SKU management and existing supplier binding", () => {
  const page = [
    file("app/admin/products/page.tsx"),
    file("hooks/admin/useAdminProducts.ts"),
    file("components/admin/products/AdminProductTable.tsx"),
    file("components/admin/products/AdminProductDialogs.tsx"),
  ].join("\n");
  const manager = file("components/admin/products/AdminProductSkuManager.tsx");
  assert.match(page, /AdminProductSkuManager/);
  assert.match(manager, /ensureTrailingEmptySkuRow/);
  assert.match(manager, /商品规格名称/);
  assert.match(manager, /商品规格编码/);
  assert.match(manager, /绑定供货商/);
  assert.match(manager, /onSupplierBinding\(product, row\.sku!/);
  assert.match(manager, /saveProductSkuWorkspace/);
  assert.match(manager, /buildSkuWorkspaceOperations/);
  assert.doesNotMatch(manager, /createProductSku|updateProductSku/);
  assert.match(manager, /deleteProductSku/);
});

test("supplier binding provides friendly SKU choices and saves website SKU mapping", () => {
  const sheet = file("components/admin/suppliers/AdminSupplierBindingSheet.tsx");
  const route = file("app/api/admin/suppliers/daju/bindings/[productId]/route.ts");
  assert.match(sheet, /listDajuSkuStockOptions/);
  assert.match(sheet, /供应商商品规格\{detail\.isSku/);
  assert.match(sheet, /成本 \{option\.price/);
  assert.match(sheet, /库存 \{option\.stock\}/);
  assert.match(sheet, /website_sku_id/);
  assert.match(sheet, /须确认网站零售价、展示规格和公开销售方案后单独绑定/);
  assert.match(sheet, /detail\.id === 15/);
  assert.match(sheet, /option\.sku === "14"/);
  assert.match(route, /from\("product_skus"\)/);
  assert.match(route, /DAJU_SUPPLIER_SKU_REQUIRED/);
  assert.match(route, /supplier_stock_snapshot/);
});

test("stock sync preserves snapshots and never performs supplier purchase", () => {
  const service = file("lib/providers/daju/stock-sync.ts");
  const route = file("app/api/admin/suppliers/daju/stock/[productId]/route.ts");
  const batchRoute = file("app/api/admin/suppliers/daju/stock/route.ts");
  assert.match(service, /syncDajuProductStock/);
  assert.match(service, /buildSupplierStockSnapshotUpdate/);
  assert.match(service, /resolveDajuSkuStockBinding\(metadataOf\(productRow\.metadata\), metadata, rows\.length === 1\)/);
  assert.match(service, /effectiveRows\.push\(\{ status: row\.status, stock: row\.stock \}\)/);
  assert.match(service, /buildSupplierStockAggregateUpdate/);
  assert.match(file("lib/providers/daju/stock.mjs"), /supplier_stock_stale: true/);
  assert.match(file("lib/providers/daju/stock.mjs"), /supplier_stock_sync_attempted_at/);
  assert.match(batchRoute, /from\("product_skus"\)/);
  assert.match(batchRoute, /collectDajuBoundProductIds/);
  assert.doesNotMatch(service, /\.purchase\s*\(/);
  assert.doesNotMatch(route, /\.purchase\s*\(/);
  assert.doesNotMatch(batchRoute, /\.purchase\s*\(/);
  assert.match(route, /sync_daju_supplier_stock/);
});

test("checkout prioritizes database SKU above email and disables unavailable variants", () => {
  const purchasePanel = file("components/checkout/CheckoutPurchasePanel.tsx");
  const checkout = [
    file("app/checkout/page.tsx"),
    file("hooks/checkout/useCheckoutState.ts"),
    purchasePanel,
    file("components/checkout/CheckoutProductWidgets.tsx"),
  ].join("\n");
  const selector = purchasePanel.indexOf("<SkuSelector");
  const email = purchasePanel.indexOf("联系邮箱", selector);
  assert.ok(selector > 0 && selector < email);
  assert.match(checkout, /mergeCheckoutSkuOptions\(\s*databaseSkuOptions/);
  assert.match(checkout, /productHasSkus: productRow\?\.has_skus === true/);
  assert.match(checkout, /isCompatibilityPlaceholder/);
  assert.match(checkout, /sku\.status !== "active" \|\| \(!sku\.isPreorder && Number\(sku\.stock \?\? 0\) <= 0\)/);
  assert.match(checkout, /sku_id: selectedDatabaseSkuId/);
  assert.match(checkout, /unitPrice = product \? \(hasSku \? selectedSku\?\.rmb/);
});

test("public catalog preserves the has_skus migration boundary without exposing draft SKUs", () => {
  const detail = file("app/api/catalog/products/[identifier]/route.ts");
  const list = file("app/api/catalog/products/route.ts");
  assert.match(detail, /stock,has_skus,delivery_type/);
  assert.match(detail, /\.in\("status", VISIBLE_PRODUCT_STATUSES\)/);
  assert.match(list, /stock,has_skus,status,delivery_type/);
  assert.match(list, /derivePublicCatalogSkuSummary\(product, activeSkus\)/);
  assert.match(list, /\.in\("status", SKU_STATUSES\)/);
});

test("legacy balance summary is removed and insufficient balance uses retained-order dialog", () => {
  const checkout = [
    file("app/checkout/page.tsx"),
    file("hooks/checkout/useCheckoutState.ts"),
    file("components/checkout/CheckoutPurchasePanel.tsx"),
    file("components/checkout/CheckoutDialogs.tsx"),
  ].join("\n");
  assert.doesNotMatch(checkout, /className="space-y-2 rounded-xl border border\[#ead9cc\]/);
  assert.match(checkout, /<Dialog open=\{balanceDialogOpen\}/);
  assert.match(checkout, /账户余额不足/);
  assert.match(checkout, /当前余额/);
  assert.match(checkout, /本次支付/);
  assert.match(checkout, /还需充值/);
  assert.match(checkout, /params\.set\("sku", selectedSku\.id\)/);
  assert.match(checkout, /setSelectedSkuId\(\(current\) => requestedSkuId \|\| current\)/);
  assert.match(checkout, /balance_insufficient_existing_order/);
  assert.match(checkout, /setPendingBalanceOrder\(existingOrder\)[\s\S]*setBalanceDialogOpen\(true\)/);
  assert.match(checkout, /clientRequestIdRef\.current = requestId/);
});
