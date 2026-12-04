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
