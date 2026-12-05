import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  DEFAULT_FIAT_EFFECTIVE_LOSS_RATE,
  computeFinanceCostSummary,
  getFiatGatewayFeeRate,
} from "../../lib/admin/finance-cost.ts";
import {
  DEFAULT_FINANCE_CHANNEL_RULES,
  buildLockedChannelFeeSnapshot,
  createDefaultFinanceChannelFeeConfig,
  extractLockedFeeSnapshot,
  lockPaymentSessionFeeSnapshot,
} from "../../lib/finance/channel-fee-config.ts";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("default channel fee schedule: 3% gateway + 1% withdrawal = 4% total loss, buyer bears 3%, merchant bears 1% withdrawal only, USDT 0%", () => {
  assert.equal(DEFAULT_FIAT_EFFECTIVE_LOSS_RATE, 0.01);

  for (const code of ["alipay", "wechat"]) {
    const rule = DEFAULT_FINANCE_CHANNEL_RULES[code];
    assert.equal(rule.gatewayRate, 0.03);
    assert.equal(rule.invoiceRate, 0);
    assert.equal(rule.withdrawalRate, 0.01);
    assert.equal(rule.buyerRate, 0.03);
    assert.equal(rule.merchantSubsidyRate, 0);
    assert.equal(rule.effectiveLossRate, 0.01);
  }

  const inv = DEFAULT_FINANCE_CHANNEL_RULES.alipay_invoice;
  assert.equal(inv.gatewayRate, 0.03);
  assert.equal(inv.invoiceRate, 0.05);
  assert.equal(inv.withdrawalRate, 0.01);
  assert.equal(inv.buyerRate, 0.08);
  assert.equal(inv.merchantSubsidyRate, 0);
  assert.equal(inv.effectiveLossRate, 0.01);

  for (const code of ["usdt_trc20", "usdt_bep20"]) {
    const rule = DEFAULT_FINANCE_CHANNEL_RULES[code];
    assert.equal(rule.effectiveLossRate, 0);
    assert.equal(getFiatGatewayFeeRate(code), 0);
  }
});

test("historical orders with locked fee snapshots never change profit when current fee rates are later adjusted", () => {
  const v1Config = createDefaultFinanceChannelFeeConfig();
  const snapV1 = buildLockedChannelFeeSnapshot({
    channelCode: "wechat",
    feeBaseAmount: 200,
    config: v1Config,
    source: "payment_completed",
    lockedAt: "2026-12-05T02:00:00.000Z",
  });
  assert.ok(snapV1);
  assert.equal(snapV1.total_loss_rate, 0.04);
  assert.equal(snapV1.effective_loss_rate, 0.01);
  assert.equal(snapV1.locked_fee_amount, 2);
  assert.equal(snapV1.net_settlement_amount, 198);

  const snapInv = buildLockedChannelFeeSnapshot({
    channelCode: "alipay_invoice",
    feeBaseAmount: 200,
    config: v1Config,
    source: "payment_completed",
    lockedAt: "2026-12-05T02:00:00.000Z",
  });
  assert.ok(snapInv);
  assert.equal(snapInv.total_loss_rate, 0.09);
  assert.equal(snapInv.effective_loss_rate, 0.01);
  assert.equal(snapInv.locked_fee_amount, 2);
  assert.equal(snapInv.net_settlement_amount, 198);

  // Suppose next month rates change from 1% to 3%
  const summaryWithV1Rate = computeFinanceCostSummary({
    gmv: 300,
    recharge: 100,
    paidOrders: [
      { id: "ord-old", total_amount: 200, payment_method: "wechat" },
      { id: "ord-new", total_amount: 100, payment_method: "alipay" },
    ],
    paidRecharges: [
      { id: "rc-old", channel_code: "alipay", credited_amount: 100 },
    ],
    orderItems: [
      { id: "oi-1", order_id: "ord-old", product_id: "p1", quantity: 1, unit_price: 200, line_total: 200 },
      { id: "oi-2", order_id: "ord-new", product_id: "p1", quantity: 1, unit_price: 100, line_total: 100 },
    ],
    products: [{ id: "p1", name: "测试商品", price: 100 }],
    costData: {
      fulfillmentCostByItemId: {},
      skuCostBySkuId: {},
      productCostByProductId: { p1: { costCny: 50, source: "metadata_cost" } },
      orderPaymentMethodById: { "ord-old": "wechat", "ord-new": "alipay" },
      lockedFeeByOrderId: {
        "ord-old": { rate: snapV1.effective_loss_rate, feeAmount: snapV1.locked_fee_amount, locked: true },
      },
      lockedFeeByRechargeId: {
        "rc-old": { rate: 0.01, feeAmount: 1, locked: true },
      },
      defaultChannelFeeRates: { alipay: 0.01, wechat: 0.01 },
      orderItems: [],
    },
    gatewayFeeRate: 0.01,
  });

  // Now simulate merchant raising new-order fee rate to 3%
  const summaryAfterRateHike = computeFinanceCostSummary({
    gmv: 300,
    recharge: 100,
    paidOrders: [
      { id: "ord-old", total_amount: 200, payment_method: "wechat" },
      { id: "ord-new", total_amount: 100, payment_method: "alipay" },
    ],
    paidRecharges: [
      { id: "rc-old", channel_code: "alipay", credited_amount: 100 },
    ],
    orderItems: [
      { id: "oi-1", order_id: "ord-old", product_id: "p1", quantity: 1, unit_price: 200, line_total: 200 },
      { id: "oi-2", order_id: "ord-new", product_id: "p1", quantity: 1, unit_price: 100, line_total: 100 },
    ],
    products: [{ id: "p1", name: "测试商品", price: 100 }],
    costData: {
      fulfillmentCostByItemId: {},
      skuCostBySkuId: {},
      productCostByProductId: { p1: { costCny: 50, source: "metadata_cost" } },
      orderPaymentMethodById: { "ord-old": "wechat", "ord-new": "alipay" },
      lockedFeeByOrderId: {
        "ord-old": { rate: snapV1.effective_loss_rate, feeAmount: snapV1.locked_fee_amount, locked: true },
      },
      lockedFeeByRechargeId: {
        "rc-old": { rate: 0.01, feeAmount: 1, locked: true },
      },
      defaultChannelFeeRates: { alipay: 0.03, wechat: 0.03 },
      orderItems: [],
    },
    gatewayFeeRate: 0.03,
  });

  // ord-old (locked ¥2) + rc-old (locked ¥1) + ord-new (un-locked: 1% -> ¥1 vs 3% -> ¥3)
  assert.equal(summaryWithV1Rate.gatewayFee, 4);
  assert.equal(summaryAfterRateHike.gatewayFee, 6);
  // Only the unlocked ¥100 order changed by ¥2; locked ¥200 order & ¥100 recharge stayed untouched!
  assert.equal(summaryWithV1Rate.netProfit - summaryAfterRateHike.netProfit, 2);
});

test("lockPaymentSessionFeeSnapshot is strictly write-once and preserves existing metadata keys", async () => {
  let storedRow = {
    id: "sess-1",
    channel_code: "wechat",
    requested_amount: 100,
    payable_amount: 100,
    paid_at: "2026-12-04T02:00:00.000Z",
    metadata: { callback_trade_no: "SN123456" },
  };
  let updateCalls = 0;

  const mockSupabase = {
    from(table) {
      if (table === "site_settings") {
        return {
          select() { return this; },
          eq() { return this; },
          async maybeSingle() { return { data: null, error: null }; },
        };
      }
      if (table === "payment_sessions") {
        return {
          select() { return this; },
          eq() { return this; },
          async maybeSingle() { return { data: structuredClone(storedRow), error: null }; },
          update(patch) {
            updateCalls += 1;
            storedRow = { ...storedRow, ...patch };
            return {
              async eq() { return { error: null }; },
            };
          },
        };
      }
      throw new Error(`Unexpected table ${table}`);
    },
  };

  const first = await lockPaymentSessionFeeSnapshot(mockSupabase, "sess-1", "payment_completed");
  assert.ok(first);
  assert.equal(first.effective_loss_rate, 0.01);
  assert.equal(first.locked_fee_amount, 1);
  assert.equal(updateCalls, 1);
  assert.equal(storedRow.metadata.callback_trade_no, "SN123456");

  // Second call must NOT overwrite the already-locked snapshot
  const second = await lockPaymentSessionFeeSnapshot(mockSupabase, "sess-1", "historical_backfill");
  assert.equal(updateCalls, 1, "already locked session must not be updated again");
  assert.equal(second?.source, "payment_completed");
  assert.equal(extractLockedFeeSnapshot(storedRow.metadata)?.locked_fee_amount, 1);
});

test("fee-config API enforces super_admin, write guard, audit log, and valid site_settings group constraint", () => {
  const routeSrc = read("app/api/admin/finance/fee-config/route.ts");
  assert.match(routeSrc, /getServerSuperAdminContext/);
  assert.match(routeSrc, /enforceAdminWriteGuard/);
  assert.match(routeSrc, /writeAdminAuditLog/);
  assert.match(routeSrc, /updatedByUserId:\s*admin\.user\.id/);

  const libSrc = read("lib/finance/channel-fee-config.ts");
  assert.match(libSrc, /setting_group:\s*"order"/);
  assert.doesNotMatch(libSrc, /setting_group:\s*"finance"/);
});
