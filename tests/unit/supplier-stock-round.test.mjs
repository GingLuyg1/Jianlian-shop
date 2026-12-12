import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBitrefillMcpProductDetail } from '../../lib/providers/bitrefill/live-client.mjs';
import { runSupplierBalanceCheck } from '../../lib/notifications/supplier-balance-retry.mjs';
import { xingxuanStock } from '../../scripts/ops/sync-xingxuan-stock-snapshots.mjs';

test("stock parser preserves unknown values and distinguishes out of stock", () => {
  assert.throws(() => parseBitrefillMcpProductDetail("p", "in_stock: unknown"), /STOCK_UNKNOWN/);
  assert.equal(parseBitrefillMcpProductDetail("p", "in_stock: false").inStock, false);
  const item = { skus: [{ id: 1, stock_quantity: 3 }, { id: 2, stock_quantity: 5 }] };
  assert.equal(xingxuanStock(item, "2"), 5);
  assert.equal(xingxuanStock(item, "3"), null);
  assert.equal(xingxuanStock(item), 8);
  assert.equal(xingxuanStock({stock:null}), null);
});

test("supplier timeout and missing balance never trigger a zero-balance diagnosis", async () => {
  const check = fn => runSupplierBalanceCheck({ name: "supplier", fn, retryDelayMs: 0 });
  const result = await check(async () => { throw Object.assign(new Error(), {status:522}); });
  assert.equal(result.ok, false);
  assert.match(result.display, /522/);
  const empty = await check(async () => ({amount:null,currency:"CNY",lowThreshold:10}));
  assert.equal(empty.ok, false);
  assert.equal(empty.low, undefined);
  assert.equal((await check(async () => ({amount:0,currency:"CNY",lowThreshold:10}))).low, true);
});
