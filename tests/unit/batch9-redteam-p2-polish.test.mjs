import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Batch 9.1: distribution profit card warns on unconfigured cost orders and links to /admin/finance", () => {
  const cards = read("components/admin/dashboard/AdminDashboardMetricCards.tsx");
  assert.match(cards, /subNoteTone\?:\s*"muted"\s*\|\s*"danger"\s*\|\s*"emerald"\s*\|\s*"warning"/);
  assert.match(cards, /subNoteTone === "warning"/);
  assert.match(cards, /text-amber-700/);

  const sections = read("components/admin/dashboard/AdminDashboardSections.tsx");
  assert.match(sections, /distributionStats\.unconfiguredCostOrders > 0/);
  assert.match(sections, /含 \$\{distributionStats\.unconfiguredCostOrders\} 单未配成本（毛利偏高）/);
  assert.match(sections, /点击去财务补配成本/);
  assert.match(sections, /distributionStats\.unconfiguredCostOrders > 0 \? "\/admin\/finance" : "\/admin\/agents"/);
});

test("Batch 9.2: ACG-Faka /shared/* hardens CAS inventory/supplier rollback, explicit race errors, and retires kuajingzy", () => {
  const catalog = read("lib/shared-protocol/acg-faka-catalog.ts");
  assert.doesNotMatch(catalog, /ALLOWED_AUTO_SUPPLIERS\s*=\s*new Set\(\[[^\]]*"kuajingzy"/);
  assert.match(catalog, /ALLOWED_AUTO_SUPPLIERS\s*=\s*new Set\(\["xingxuan",\s*"didipifa"\]\)/);
  assert.match(catalog, /formatAvailableRacesSummary/);
  assert.match(catalog, /请选择具体商品规格（race），可选规格：/);
  assert.match(catalog, /不存在或已下架，可选规格：/);

  const stockRoute = read("app/shared/commodity/stock/route.ts");
  assert.match(stockRoute, /if \(race\)/);
  assert.match(stockRoute, /return acgJsonError\(selected\.msg\)/);

  const inventoryRoute = read("app/shared/commodity/inventory/route.ts");
  assert.match(inventoryRoute, /if \(race\)/);
  assert.match(inventoryRoute, /return acgJsonError\(selected\.msg\)/);

  const trade = read("lib/shared-protocol/acg-faka-trade.ts");
  assert.match(trade, /attemptedIds = new Set<string>\(\)/);
  assert.match(trade, /round < 6/);
  assert.match(trade, /attempt < 8/);
  assert.match(trade, /restoreSupplierStockCas/);
  assert.match(trade, /\.gte\("stock",\s*quantity\)/);
  assert.match(trade, /\.eq\("stock",\s*curStock\)/);
  assert.match(trade, /status\s*\?\?\s*""\)\.trim\(\) !== "active"/);
  // Both payment failure and auto-refund paths must restore supplier stock and sync SKU summary.
  const restoreCalls = trade.match(/await restoreSupplierStockCas\(/g) ?? [];
  assert.equal(restoreCalls.length, 2, `Expected 2 restoreSupplierStockCas call sites, got ${restoreCalls.length}`);
  const syncCalls = trade.match(/await syncSharedSkuCodeInventory\(/g) ?? [];
  assert.ok(syncCalls.length >= 3, `Expected SKU cache sync after reserve/payment fail/refund, got ${syncCalls.length}`);
});

test("Batch 9.3: ApiBatchOtpToolModal keeps invalid lines, caps network failures at 3, and unifies error pills", () => {
  const modal = read("components/tools/ApiBatchOtpToolModal.tsx");
  assert.match(modal, /const MAX_NETWORK_FAILURES = 3;/);
  assert.match(modal, /errorKind\?:\s*BatchRowErrorKind \| null;/);
  assert.match(modal, /networkFailures\?:\s*number;/);
  assert.match(modal, /errorKind:\s*"format"/);
  assert.match(modal, /errorKind:\s*"network"/);
  assert.match(modal, /errorKind:\s*"api"/);
  assert.match(modal, /格式有误/);
  assert.match(modal, /网络异常/);
  assert.match(modal, /提取失败/);
  assert.match(modal, /data-testid="batch-otp-error-row"/);
  assert.match(modal, /data-error-kind=\{r\.errorKind \?\? "api"\}/);
  assert.match(modal, /nextFailures >= MAX_NETWORK_FAILURES/);
  assert.match(modal, /需修正/);
});

test("Batch 9.4: retired kuajingzy 410 routes, /preview header rule, and 4 dead /products/sms-code branches removed", () => {
  for (const rel of [
    "app/api/admin/suppliers/kuajingzy/route.ts",
    "app/api/admin/suppliers/kuajingzy/bindings/[productId]/route.ts",
    "app/api/admin/suppliers/kuajingzy/stock/[productId]/route.ts",
  ]) {
    assert.equal(fs.existsSync(path.join(ROOT, rel)), false, `Expected removed route: ${rel}`);
  }

  const nextCfg = read("next.config.js");
  assert.doesNotMatch(nextCfg, /"\/preview"/);
  assert.doesNotMatch(nextCfg, /"\/preview\/:path\*"/);
  // Must preserve 301 redirect for SEO/backlinks
  assert.match(nextCfg, /source:\s*"\/products\/sms-code"/);
  assert.match(nextCfg, /destination:\s*"\/products\/digital-accounts"/);
  assert.match(nextCfg, /permanent:\s*true/);

  assert.doesNotMatch(read("components/layout/SidebarSlidingList.tsx"), /sms-code/);
  assert.doesNotMatch(read("lib/catalog/public-product-query-cache.ts"), /\/products\/sms-code/);
  assert.doesNotMatch(read("lib/analytics/behavior-presentation.ts"), /\/products\/sms-code/);
  assert.doesNotMatch(read("lib/analytics/privacy.ts"), /\/products\/sms-code/);
});
