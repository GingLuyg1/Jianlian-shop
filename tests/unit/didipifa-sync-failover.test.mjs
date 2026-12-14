import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  DEFAULT_DIDIPIFA_LOW_BALANCE_THRESHOLD_CNY,
  computeSafeMaxUnitCost,
  evaluatePlanCFailover,
  shouldTriggerLowBalanceAlert,
} from "../../lib/providers/didipifa/plan-c-policy.mjs";
import {
  evaluateSkuActivationReadiness,
  getSupplierStockEvidence,
} from "../../lib/products/sku-activation-readiness.mjs";
import { buildSkuOperationalDiagnostic } from "../../lib/products/fulfillment-inventory-diagnostics.mjs";

test("Plan C routes to primary didipifa when in stock and auto-recovers from failover", () => {
  const res = evaluatePlanCFailover({
    salePrice: 12.9,
    currentStatus: "active",
    primaryGoodsId: "285",
    primaryStock: 449,
    primaryCost: 3.9,
    backupSupplier: "kuajingzy",
    backupProductId: "imp_backup_hk",
    backupSku: null,
    backupStock: 50,
    backupCost: 12.0,
  });

  assert.equal(res.mode, "primary");
  assert.equal(res.activeSupplier, "didipifa");
  assert.equal(res.activeProductId, "285");
  assert.equal(res.effectiveStock, 449);
  assert.equal(res.nextStatus, "active");
  assert.equal(res.failoverActive, false);
  assert.equal(res.circuitBreakerTripped, false);
});

test("Plan C fails over to kuajingzy backup when didipifa is OOS and backup cost < sale price", () => {
  const res = evaluatePlanCFailover({
    salePrice: 12.9,
    currentStatus: "active",
    primaryGoodsId: "285",
    primaryStock: 0,
    primaryCost: 3.9,
    backupSupplier: "kuajingzy",
    backupProductId: "imp_backup_hk",
    backupSku: "sku_1",
    backupStock: 88,
    backupCost: 12.0,
  });

  assert.equal(res.mode, "backup_failover");
  assert.equal(res.activeSupplier, "kuajingzy");
  assert.equal(res.activeProductId, "imp_backup_hk");
  assert.equal(res.activeSku, "sku_1");
  assert.equal(res.effectiveStock, 88);
  assert.equal(res.nextStatus, "active");
  assert.equal(res.failoverActive, true);
  assert.equal(res.circuitBreakerTripped, false);
  assert.ok(Number(res.activeMaxUnitCost) < 12.9);
});

test("Plan C trips cost circuit breaker and marks sold_out when backup cost >= sale price (Apple ID ¥7.8 vs ¥9.75)", () => {
  const res = evaluatePlanCFailover({
    salePrice: 7.8,
    currentStatus: "active",
    primaryGoodsId: "553",
    primaryStock: 0,
    primaryCost: 1.8,
    backupSupplier: "kuajingzy",
    backupProductId: "imp_backup_us",
    backupSku: null,
    backupStock: 400,
    backupCost: 9.75,
  });

  assert.equal(res.mode, "sold_out");
  assert.equal(res.activeSupplier, "didipifa");
  assert.equal(res.effectiveStock, 0);
  assert.equal(res.nextStatus, "sold_out");
  assert.equal(res.failoverActive, false);
  assert.equal(res.circuitBreakerTripped, true);
  assert.equal(res.reason, "BACKUP_COST_CIRCUIT_BREAKER");
});

test("Plan C never reactivates inactive/draft SKUs", () => {
  const res = evaluatePlanCFailover({
    salePrice: 12.9,
    currentStatus: "inactive",
    primaryGoodsId: "285",
    primaryStock: 100,
    primaryCost: 3.9,
    backupSupplier: null,
    backupProductId: null,
    backupSku: null,
    backupStock: 0,
    backupCost: null,
  });

  assert.equal(res.nextStatus, "inactive");
});

test("Low balance alert threshold defaults to 20 CNY and triggers strictly below threshold", () => {
  assert.equal(DEFAULT_DIDIPIFA_LOW_BALANCE_THRESHOLD_CNY, 20);
  assert.equal(shouldTriggerLowBalanceAlert(19.99), true);
  assert.equal(shouldTriggerLowBalanceAlert(20.0), false);
  assert.equal(shouldTriggerLowBalanceAlert(26.1), false);
  assert.equal(computeSafeMaxUnitCost(1.8, 7.8), 2.07);
  assert.equal(computeSafeMaxUnitCost(12.0, 12.9, 1.15), 12.89);
});

test("Didipifa admin route and fulfillment enforce 20 CNY default low-balance threshold", () => {
  const routeSrc = readFileSync(join(process.cwd(), "app/api/admin/suppliers/didipifa/route.ts"), "utf8");
  const fulfillSrc = readFileSync(join(process.cwd(), "lib/providers/didipifa/fulfillment.ts"), "utf8");
  assert.match(routeSrc, /DIDIPIFA_LOW_BALANCE_THRESHOLD_CNY.*20/);
  assert.match(fulfillSrc, /DIDIPIFA_LOW_BALANCE_THRESHOLD_CNY.*20/);
  assert.match(fulfillSrc, /notifySupplierInsufficientBalance/);
});

test("Didipifa and Xingxuan SKUs pass activation readiness and operational diagnostics even after stock decrements", () => {
  const nowIso = new Date().toISOString();
  const didiSku = {
    id: "sku-didi-1",
    sku_code: "appleid-old-jp",
    sku_title: "老号（注册时间半年以上 · 已开iCloud）",
    stock: 245,
    status: "active",
    delivery_type: "automatic",
    metadata: {
      fulfillment_source: "supplier",
      supplier: "didipifa",
      supplier_product_id: "554",
      supplier_max_unit_cost: "4.485",
      supplier_auto_purchase_enabled: true,
      supplier_stock_snapshot: 246,
      supplier_stock_sync_status: "synced",
      supplier_stock_last_success_at: nowIso,
      supplier_stock_stale: false,
    },
  };
  const prod = { id: "prod-1", delivery_type: "automatic", metadata: didiSku.metadata };

  const ev = getSupplierStockEvidence(didiSku.metadata);
  assert.equal(ev.binding_complete, true);
  assert.equal(ev.ready, true);

  const readiness = evaluateSkuActivationReadiness({ product: prod, sku: didiSku });
  assert.equal(readiness.ready, true);
  assert.deepEqual(readiness.reasons, []);

  const diag = buildSkuOperationalDiagnostic({ product: prod, sku: didiSku });
  assert.equal(diag.health, "ready");
  assert.equal(diag.supplier.bound, true);
  assert.equal(diag.fulfillment_source, "supplier");

  const xingxuanSku = {
    id: "sku-xx-1",
    sku_code: "muse-boost",
    sku_title: "自动助力",
    stock: 998,
    status: "active",
    delivery_type: "automatic",
    metadata: {
      fulfillment_source: "supplier",
      supplier: "xingxuan",
      supplier_product_id: 1537,
      supplier_sku: "2422",
      supplier_max_unit_cost: "0.70",
      supplier_auto_purchase_enabled: true,
      supplier_stock_snapshot: 3200,
      supplier_stock_sync_status: "synced",
      supplier_stock_last_success_at: nowIso,
      supplier_stock_stale: false,
    },
  };
  const xxReadiness = evaluateSkuActivationReadiness({ product: { id: "prod-2", delivery_type: "automatic" }, sku: xingxuanSku });
  assert.equal(xxReadiness.ready, true);
  assert.deepEqual(xxReadiness.reasons, []);
});

test("Local inventory switch and KuajingZY rebind clear Didipifa primary/failover keys to prevent cron hijack", () => {
  const metaSrc = readFileSync(join(process.cwd(), "app/api/admin/products/[id]/skus/metadata/route.ts"), "utf8");
  const kjSrc = readFileSync(join(process.cwd(), "app/api/admin/suppliers/kuajingzy/bindings/[productId]/route.ts"), "utf8");
  const syncSrc = readFileSync(join(process.cwd(), "scripts/ops/sync-didipifa-stock-snapshots.mjs"), "utf8");
  assert.match(metaSrc, /"primary_supplier"/);
  assert.match(metaSrc, /"failover_policy"/);
  assert.match(kjSrc, /"primary_supplier"/);
  assert.match(syncSrc, /meta\.fulfillment_source !== "supplier"/);
  assert.match(syncSrc, /supplier_min_margin_bps: 0/);
});

test("Low-balance threshold notice stays concise when no fulfillment failure occurred", () => {
  const alertSrc = readFileSync(join(process.cwd(), "lib/providers/core/supplier-balance-alert.ts"), "utf8");
  const fulfillSrc = readFileSync(join(process.cwd(), "lib/providers/didipifa/fulfillment.ts"), "utf8");
  const syncSrc = readFileSync(join(process.cwd(), "scripts/ops/sync-didipifa-stock-snapshots.mjs"), "utf8");

  assert.match(alertSrc, /export function isLowBalanceThresholdNotice/);
  assert.match(alertSrc, /export function buildSupplierBalanceAlertPayload/);
  assert.match(alertSrc, /title:\s*`上游供应商「\$\{input\.supplierName\}」余额不足`/);
  assert.match(alertSrc, /actionHint:\s*"请及时充值。"/);
  // Real fulfillment failures must keep pending-fulfillment guidance
  assert.match(alertSrc, /客户已支付订单会保留在待履约状态，不会丢单/);
  // Post-fulfillment threshold check must not attach order/item/product IDs
  const postBlock = fulfillSrc.slice(fulfillSrc.indexOf("Post-purchase low-balance alert"));
  const postAlertCall = postBlock.slice(0, postBlock.indexOf("});") + 3);
  assert.doesNotMatch(postAlertCall, /orderId|orderItemId|productId/);
  assert.match(syncSrc, /title:\s*"上游供应商「滴滴批发网」余额不足"/);
  assert.doesNotMatch(syncSrc, /系统巡检检测到/);
});
