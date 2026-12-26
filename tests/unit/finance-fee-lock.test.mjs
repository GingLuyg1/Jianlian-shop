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
  LEGACY_WECHAT_PRE_20261216_EFFECTIVE_LOSS_RATE,
  WECHAT_RATE_45_EFFECTIVE_AT,
  buildLockedChannelFeeSnapshot,
  createDefaultFinanceChannelFeeConfig,
  extractLockedFeeSnapshot,
  lockPaymentSessionFeeSnapshot,
  resolveUnlockedChannelEffectiveLossRate,
} from "../../lib/finance/channel-fee-config.ts";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("default channel fee schedule: alipay 3%+1%=4% (buyer 3%/merchant 1%), invoice 3%+5%+1%=9% (buyer 8%/merchant 1%), wechat 4.5%+1%=5.5% (buyer 4.5%/merchant 1%), USDT 0%", () => {
  assert.equal(DEFAULT_FIAT_EFFECTIVE_LOSS_RATE, 0.01);

  const alipay = DEFAULT_FINANCE_CHANNEL_RULES.alipay;
  assert.equal(alipay.gatewayRate, 0.03);
  assert.equal(alipay.invoiceRate, 0);
  assert.equal(alipay.withdrawalRate, 0.01);
  assert.equal(alipay.buyerRate, 0.03);
  assert.equal(alipay.merchantSubsidyRate, 0);
  assert.equal(alipay.effectiveLossRate, 0.01);

  const wechat = DEFAULT_FINANCE_CHANNEL_RULES.wechat;
  assert.equal(wechat.gatewayRate, 0.045);
  assert.equal(wechat.invoiceRate, 0);
  assert.equal(wechat.withdrawalRate, 0.01);
  assert.equal(wechat.buyerRate, 0.045);
  assert.equal(wechat.merchantSubsidyRate, 0);
  assert.equal(wechat.effectiveLossRate, 0.01);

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
  v1Config.version = 1;
  v1Config.channels.wechat = {
    ...v1Config.channels.wechat,
    gatewayRate: 0.03,
    effectiveLossRate: -0.005,
  };
  const snapV1 = buildLockedChannelFeeSnapshot({
    channelCode: "wechat",
    feeBaseAmount: 200,
    config: v1Config,
    source: "payment_completed",
    lockedAt: "2026-12-05T02:00:00.000Z",
  });
  assert.ok(snapV1);
  assert.equal(snapV1.total_loss_rate, 0.04);
  assert.equal(snapV1.effective_loss_rate, -0.005);
  assert.equal(snapV1.locked_fee_amount, -1);
  assert.equal(snapV1.net_settlement_amount, 201);
  // Negative loss (merchant surplus) snapshots must round-trip cleanly via extractLockedFeeSnapshot
  const extractedSurplus = extractLockedFeeSnapshot({ fee_snapshot: snapV1 });
  assert.equal(extractedSurplus?.effective_loss_rate, -0.005);
  assert.equal(extractedSurplus?.locked_fee_amount, -1);
  assert.equal(extractedSurplus?.net_settlement_amount, 201);

  const v2Config = createDefaultFinanceChannelFeeConfig();
  const snapWechatV2 = buildLockedChannelFeeSnapshot({
    channelCode: "wechat",
    feeBaseAmount: 200,
    config: v2Config,
    source: "payment_completed",
    lockedAt: "2026-12-16T10:00:00.000Z",
  });
  assert.ok(snapWechatV2);
  assert.equal(snapWechatV2.total_loss_rate, 0.055);
  assert.equal(snapWechatV2.effective_loss_rate, 0.01);
  assert.equal(snapWechatV2.locked_fee_amount, 2);
  assert.equal(snapWechatV2.net_settlement_amount, 198);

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

  // ord-old (locked -¥1 surplus) + rc-old (locked ¥1) + ord-new (un-locked: 1% -> ¥1 vs 3% -> ¥3)
  assert.equal(summaryWithV1Rate.gatewayFee, 1);
  assert.equal(summaryAfterRateHike.gatewayFee, 3);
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

test("unlocked WeChat orders before 2026-12-16 keep legacy -0.5% rate while orders from 2026-12-16 onward use new 1% rate", () => {
  assert.equal(
    resolveUnlockedChannelEffectiveLossRate("wechat", 0.01, "2026-12-15T15:59:59.000Z"),
    LEGACY_WECHAT_PRE_20261216_EFFECTIVE_LOSS_RATE
  );
  assert.equal(
    resolveUnlockedChannelEffectiveLossRate("wechat", 0.01, WECHAT_RATE_45_EFFECTIVE_AT),
    0.01
  );
  assert.equal(
    resolveUnlockedChannelEffectiveLossRate("wechat_pay", 0.01, "2026-12-16T09:00:00.000Z"),
    0.01
  );

  const summary = computeFinanceCostSummary({
    gmv: 300,
    recharge: 0,
    paidOrders: [
      { id: "ord-pre", total_amount: 200, payment_method: "wechat", created_at: "2026-12-15T10:00:00.000Z" },
      { id: "ord-new", total_amount: 100, payment_method: "wechat", created_at: "2026-12-16T02:00:00.000Z" },
    ],
    paidRecharges: [],
    orderItems: [],
    products: [],
    costData: {
      fulfillmentCostByItemId: {},
      skuCostBySkuId: {},
      productCostByProductId: {},
      orderPaymentMethodById: { "ord-pre": "wechat", "ord-new": "wechat" },
      lockedFeeByOrderId: {},
      lockedFeeByRechargeId: {},
      defaultChannelFeeRates: { alipay: 0.01, wechat: 0.01 },
      orderItems: [],
    },
    gatewayFeeRate: 0.01,
  });

  // Pre-cutoff ¥200 * (-0.5%) = -¥1.00; Post-cutoff ¥100 * 1% = +¥1.00; Total = ¥0.00
  assert.equal(summary.gatewayFee, 0);
});

test("amended and partially/fully refunded orders scale locked gateway fee by effective net amount using locked historical rate", () => {
  const summary = computeFinanceCostSummary({
    gmv: 283.4,
    recharge: 0,
    paidOrders: [
      // Amended order: originally ¥447 locked at historical 3% (¥13.41), amended down to ¥223.50 -> 223.50 * 3% = ¥6.71
      { id: "ord-amended", total_amount: 223.5, refunded_amount: 0, status: "completed", payment_status: "paid", payment_method: "wechat" },
      // Partially refunded order: originally ¥100 locked at 1% (¥1.00), ¥50 refunded -> net ¥50 * 1% = ¥0.50
      { id: "ord-partial-refund", total_amount: 100, refunded_amount: 50, status: "partially_refunded", payment_status: "partially_refunded", payment_method: "alipay" },
      // Fully refunded order: net ¥0 -> fee ¥0
      { id: "ord-full-refund", total_amount: 200, refunded_amount: 200, status: "refunded", payment_status: "refunded", payment_method: "wechat" },
      // Unchanged order: ¥9.90 locked at 3% = ¥0.30
      { id: "ord-normal", total_amount: 9.9, refunded_amount: 0, status: "delivered", payment_status: "paid", payment_method: "alipay" },
    ],
    paidRecharges: [],
    orderItems: [],
    products: [],
    costData: {
      fulfillmentCostByItemId: {},
      skuCostBySkuId: {},
      productCostByProductId: {},
      orderPaymentMethodById: {
        "ord-amended": "wechat",
        "ord-partial-refund": "alipay",
        "ord-full-refund": "wechat",
        "ord-normal": "alipay",
      },
      lockedFeeByOrderId: {
        "ord-amended": { rate: 0.03, feeAmount: 13.41, feeBaseAmount: 447, locked: true },
        "ord-partial-refund": { rate: 0.01, feeAmount: 1, feeBaseAmount: 100, locked: true },
        "ord-full-refund": { rate: 0.03, feeAmount: 6, feeBaseAmount: 200, locked: true },
        "ord-normal": { rate: 0.03, feeAmount: 0.3, feeBaseAmount: 9.9, locked: true },
      },
      lockedFeeByRechargeId: {},
      defaultChannelFeeRates: { alipay: 0.01, wechat: 0.01 },
      orderItems: [],
    },
    gatewayFeeRate: 0.01,
  });

  // Batch 3 policy: captured fiat gateway fees are non-refundable expenses once settled.
  // 13.41 + 1.00 + 6.00 + 0.30 = 20.71
  assert.equal(summary.gatewayFee, 20.71);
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
