import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { getCombinedOrderStatusBadge, mapCombinedStatusFilterToParams } from "../../lib/orders/combined-order-status.mjs";
import { computeOrderRefundSummary } from "../../lib/orders/order-refund-display.mjs";
import {
  formatRefundReasonSummary,
  getRefundReasonLabel,
  resolveRefundChannelDisplay,
  summarizeRefundLedgerStats,
} from "../../lib/refunds/refund-breakdown.mjs";
import { loadTs } from "../helpers/payment-session-guard-harness.mjs";

const root = process.cwd();
const readRel = (relPath) => fs.readFileSync(path.join(root, relPath), "utf8");

// ============================================================================
// Task 1: Muse invite boost product details notice & redemption instructions
// ============================================================================

test("[Task 1] MuseProductDetails invite-boost branch renders owner declaration, xingxuan.si/muse link, notices, and preserves 3-step guide", () => {
  const src = readRel("components/products/details/MuseProductDetails.tsx");

  assert.match(src, /🚨【重要声明】/);
  assert.match(src, /卡密发出去不是产品本身问题，概不退换！/);
  assert.match(src, /【重要提醒】/);
  assert.match(src, /10亿一单，老号上限30单\(310亿\)、新注册号仅3单\(40亿\)即满！/);
  assert.match(src, /href="https:\/\/xingxuan\.si\/muse"/);
  assert.match(src, /target="_blank"/);
  assert.match(src, /rel="noopener noreferrer"/);
  assert.match(src, /输入您收到的卡密 \+ 您的 6 位邀请码，系统全自动排队完成充值，支持实时查询进度！/);
  assert.doesNotMatch(src, /，！/, "Should clean redundant punctuation '，！' into '！'");
  assert.match(src, /【注意事项】/);
  assert.match(src, /拍前请查看账号剩余可邀请额度，超上限不退；/);
  assert.match(src, /刷多少亿提前计算好，按单数刷；/);
  assert.match(src, /只保证代刷数量，不保证封号，风控属于不可抗力，请找官方申诉勿找店家。/);

  // Existing 3-step workflow remains intact
  assert.match(src, /下单与助力流程（3 步完成）/);
});

// ============================================================================
// Task 2: Admin orders list & detail partial/full refund display + fulfillment quantity fix
// ============================================================================

test("[Task 2] computeOrderRefundSummary and combined badge distinguish partial, full, and non-refunded orders", () => {
  // Partial refund on a completed order
  const partialOrder = {
    total_amount: 100,
    addon_amount: 0,
    refunded_amount: 50,
    refund_status: "partial",
    payment_status: "partially_refunded",
    status: "completed",
    currency: "CNY",
  };
  const partialSummary = computeOrderRefundSummary(partialOrder);
  assert.equal(partialSummary.refundState, "partial");
  assert.equal(partialSummary.refundedAmount, 50);
  assert.equal(partialSummary.netAmount, 50);
  assert.equal(partialSummary.remainingRefundable, 50);
  assert.equal(partialSummary.listRefundTag, "部分退款 · 已退 ¥50.00");

  const partialBadge = getCombinedOrderStatusBadge("completed", "partially_refunded", "partial", 50);
  assert.equal(partialBadge.label, "部分退款");
  assert.equal(partialBadge.tone, "warning");

  // Full refund with non-refundable addon
  const fullWithAddon = {
    total_amount: 120,
    addon_amount: 20,
    refunded_amount: 100,
    refund_status: "full",
    payment_status: "refunded",
    status: "refunded",
    currency: "CNY",
  };
  const fullSummary = computeOrderRefundSummary(fullWithAddon);
  assert.equal(fullSummary.refundState, "full");
  assert.equal(fullSummary.refundedAmount, 100);
  assert.equal(fullSummary.netAmount, 20);
  assert.equal(fullSummary.remainingRefundable, 0);
  assert.equal(fullSummary.listRefundTag, "全额退款 · 已退 ¥100.00");

  // Filter mapping supports partially_refunded
  assert.deepEqual(mapCombinedStatusFilterToParams("partially_refunded"), {
    status: "all",
    paymentStatus: "partially_refunded",
  });

  // In-flight processing refund tracking from relations
  const withProcessing = computeOrderRefundSummary(
    { total_amount: 84, refunded_amount: 0, payment_status: "paid", status: "completed", currency: "CNY" },
    [
      { id: "r1", status: "processing", approvedAmount: 42, requestedAmount: 42 },
      { id: "r2", status: "succeeded", approvedAmount: 42, requestedAmount: 42 },
    ]
  );
  assert.equal(withProcessing.refundedAmount, 42);
  assert.equal(withProcessing.netAmount, 42);
  assert.equal(withProcessing.processingAmount, 42);
  assert.equal(withProcessing.processingCount, 1);
  assert.equal(withProcessing.refundState, "partial");
});

test("[Task 2] summarizeFulfillmentItems fixes merged 1-row delivery for quantity=30 (JL202612220316235692 regression)", () => {
  const { summarizeFulfillmentItems, computeOrderFulfillmentStatus } = loadTs(
    "lib/orders/order-fulfillment-status.ts",
    {}
  );

  // Production case: quantity=30, delivered_quantity=30, delivery_status='delivered', but 1 merged order_deliveries row
  const mergedSummaries = summarizeFulfillmentItems(
    [
      {
        id: "item-30",
        order_id: "ord-30",
        product_name: "Muse 邀请码助力",
        quantity: 30,
        delivery_type: "auto_delivery",
        delivery_status: "delivered",
        delivered_quantity: 30,
        delivery_completed_at: "2026-12-22T03:17:00Z",
      },
    ],
    [
      {
        id: "del-1",
        order_id: "ord-30",
        order_item_id: "item-30",
        delivery_status: "delivered",
        delivered_at: "2026-12-22T03:17:00Z",
      },
    ]
  );
  assert.equal(mergedSummaries.length, 1);
  assert.equal(mergedSummaries[0].deliveredQuantity, 30);
  assert.equal(mergedSummaries[0].pendingQuantity, 0);
  assert.equal(mergedSummaries[0].deliveryStatus, "delivered");
  assert.equal(computeOrderFulfillmentStatus(mergedSummaries), "delivered");

  // Historical item with delivery_status='delivered' and null delivered_quantity + 1 merged delivery row
  const legacyMerged = summarizeFulfillmentItems(
    [
      {
        id: "item-legacy",
        order_id: "ord-legacy",
        product_name: "批量卡密",
        quantity: 10,
        delivery_type: "auto_delivery",
        delivery_status: "delivered",
        delivered_quantity: null,
      },
    ],
    [
      {
        id: "del-legacy-1",
        order_id: "ord-legacy",
        order_item_id: "item-legacy",
        delivery_status: "delivered",
      },
    ]
  );
  assert.equal(legacyMerged[0].deliveredQuantity, 10);
  assert.equal(legacyMerged[0].pendingQuantity, 0);
  assert.equal(legacyMerged[0].deliveryStatus, "delivered");

  // Partial delivery with 2 rows delivered out of 5
  const partialSummaries = summarizeFulfillmentItems(
    [
      {
        id: "item-partial",
        order_id: "ord-partial",
        product_name: "卡密",
        quantity: 5,
        delivery_type: "auto_delivery",
        delivery_status: "processing",
        delivered_quantity: 2,
      },
    ],
    [
      { id: "d1", order_id: "ord-partial", order_item_id: "item-partial", delivery_status: "delivered" },
      { id: "d2", order_id: "ord-partial", order_item_id: "item-partial", delivery_status: "delivered" },
    ]
  );
  assert.equal(partialSummaries[0].deliveredQuantity, 2);
  assert.equal(partialSummaries[0].pendingQuantity, 3);
  assert.equal(partialSummaries[0].deliveryStatus, "processing");
});

test("[Task 2] admin orders UI & order-relations expose refund overview and per-order refund records", () => {
  const ordersPage = readRel("app/admin/orders/page.tsx");
  const relationsSrc = readRel("lib/admin/order-relations.ts");

  assert.match(ordersPage, /computeOrderRefundSummary/);
  assert.match(ordersPage, /退款概览与本单退款记录/);
  assert.match(ordersPage, /本单退款记录/);
  assert.match(ordersPage, /实收净额/);
  assert.match(ordersPage, /剩余可退金额/);

  assert.match(relationsSrc, /refundRecords/);
  assert.match(relationsSrc, /resolveRefundChannelDisplay/);
  assert.match(relationsSrc, /getRefundReasonLabel/);
  assert.match(relationsSrc, /review_note/);
});

// ============================================================================
// Task 3: Read-only refund ledger, channel/reason Chinese labels, stats & double-refund guard
// ============================================================================

test("[Task 3] resolveRefundChannelDisplay, getRefundReasonLabel, and summarizeRefundLedgerStats produce consistent Chinese ledger data", () => {
  assert.deepEqual(
    resolveRefundChannelDisplay({ refund_method: "balance", payment_method: "alipay" }),
    { key: "balance", label: "退回平台余额" }
  );
  assert.deepEqual(
    resolveRefundChannelDisplay({ refund_method: "external", provider_status: "external_alipay_refunded" }),
    { key: "alipay", label: "支付宝原路退回" }
  );
  assert.deepEqual(
    resolveRefundChannelDisplay({ refund_method: "external", provider_status: "snpay_wechat_processing" }),
    { key: "wechat", label: "微信原路退回" }
  );
  assert.deepEqual(
    resolveRefundChannelDisplay({ refund_method: "external", provider_status: "external_usdt_refunded" }),
    { key: "usdt", label: "USDT 原路退回" }
  );
  assert.deepEqual(
    resolveRefundChannelDisplay({ refund_method: "manual", payment_method: "other" }),
    { key: "other", label: "其他外部/人工退回" }
  );

  // Reason codes map to clear Chinese labels with zero raw English leaks
  for (const [code, expected] of [
    ["admin_external_refund", "管理员补录原路退回"],
    ["admin_snpay_api_refund", "德云付 API 原路退回"],
    ["admin_direct_refund", "管理员直接退回余额"],
    ["auto_out_of_stock_refund", "缺货自动退回余额"],
  ]) {
    const label = getRefundReasonLabel(code);
    assert.equal(label, expected);
    assert.doesNotMatch(label, /admin_|auto_/);
  }
  assert.equal(formatRefundReasonSummary("admin_external_refund", "买多退一半").text, "管理员补录原路退回：买多退一半");

  // Ledger stats strictly sum up to allRecordsCount
  const stats = summarizeRefundLedgerStats([
    { status: "succeeded", refund_method: "balance", approved_amount: 10 },
    { status: "succeeded", refund_method: "external", provider_status: "external_alipay_refunded", approved_amount: 50 },
    { status: "succeeded", refund_method: "external", provider_status: "external_usdt_refunded", approved_amount: 20 },
    { status: "processing", refund_method: "external", provider_status: "snpay_uncertain_query_required", approved_amount: 42 },
    { status: "requested", refund_method: "balance", requested_amount: 15 },
    { status: "failed", refund_method: "external", requested_amount: 30 },
    { status: "rejected", refund_method: "balance", requested_amount: 12 },
    { status: "cancelled", refund_method: "balance", requested_amount: 8 },
  ]);

  assert.equal(stats.allRecordsCount, 8);
  assert.equal(stats.succeededCount, 3);
  assert.equal(stats.succeededAmount, 80);
  assert.equal(stats.usdtCount, 1);
  assert.equal(stats.usdtAmount, 20);
  assert.equal(stats.processingCount, 1);
  assert.equal(stats.pendingCount, 1);
  assert.equal(stats.inFlightCount, 2);
  assert.equal(stats.inFlightAmount, 57);
  assert.equal(stats.failedCount, 1);
  assert.equal(stats.rejectedCount, 1);
  assert.equal(stats.failedOrRejectedCount, 2);
  assert.equal(stats.cancelledCount, 1);
  assert.equal(
    stats.succeededCount + stats.inFlightCount + stats.failedOrRejectedCount + stats.cancelledCount,
    stats.allRecordsCount
  );
});

test("[Task 3] /admin/refunds UI is strictly read-only and PATCH /api/admin/refunds/[refundId] returns 410 Gone after super-admin auth", async () => {
  const refundsUi = readRel("app/admin/refunds/page.tsx");
  assert.match(refundsUi, /本页仅作为全站退款流水与统计审计台账/);
  assert.match(refundsUi, /订单管理 → 订单详情/);
  assert.doesNotMatch(refundsUi, /method:\s*["']PATCH["']/);
  assert.doesNotMatch(refundsUi, /approve_balance|complete_external|mark_processing/);
  assert.match(refundsUi, /已完成退款总额/);
  assert.match(refundsUi, /处理中 \/ 待核实/);
  assert.match(refundsUi, /已失败 \/ 已拒绝/);
  assert.match(refundsUi, /selected\.reviewNote/);

  const auditEntries = [];
  const routeMod = loadTs("app/api/admin/refunds/[refundId]/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/admin/api-auth": {
      requireApiSuperAdmin: async () => ({
        ok: true,
        user: { id: "super-admin-1", email: "admin@example.com" },
        supabase: {},
      }),
    },
    "@/lib/admin/audit-log-service": {
      writeAdminAuditLog: async (entry) => {
        auditEntries.push(entry);
        return { ok: true };
      },
    },
    "@/lib/refunds/refund-utils": { normalizeRefundError: (v) => v },
    "@/lib/security/rate-limit": {
      checkRateLimit: () => ({ allowed: true }),
      getAdminRateLimitKey: () => "rl-key",
    },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => null },
  });

  const res = await routeMod.PATCH(
    new Request("http://127.0.0.1/api/admin/refunds/rf-1", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "complete_external", reviewNote: "try bypass" }),
    }),
    { params: Promise.resolve({ refundId: "rf-1" }) }
  );
  assert.equal(res.status, 410);
  const body = await res.json();
  assert.equal(body.code, "LEGACY_REFUND_REVIEW_DISABLED");
  assert.equal(auditEntries.length, 1);
  assert.equal(auditEntries[0].result, "denied");
  assert.equal(auditEntries[0].errorCode, "LEGACY_REFUND_REVIEW_DISABLED");
});

test("[Task 3] POST /api/admin/orders/[orderId]/refund blocks duplicate external or balance refund when an active processing refund exists, without weakening SNPay signature verification", async () => {
  const orderRefundSrc = readRel("app/api/admin/orders/[orderId]/refund/route.ts");
  // SNPay signature verification rule for definitive failure remains intact
  assert.match(
    orderRefundSrc,
    /error\.code === "SNPAY_API_REJECTED" && error\.providerErrorResponseSignatureVerified === true/
  );
  // Canonical RPC paths remain intact
  assert.match(orderRefundSrc, /super_admin_direct_order_refund/);

  const orderId = "11111111-1111-4111-8111-111111111111";
  let rpcCalled = false;
  let orderUpdateCalled = false;
  const fakeService = {
    from(table) {
      const chain = {
        select() { return chain; },
        update() { orderUpdateCalled = true; return chain; },
        eq() { return chain; },
        in() { return chain; },
        limit() {
          if (table === "refund_requests") {
            return Promise.resolve({
              data: [
                {
                  id: "rf-proc-1",
                  refund_no: "RF202612220001",
                  status: "processing",
                  refund_method: "external",
                  provider_status: "snpay_uncertain_query_required",
                  reason_code: "admin_snpay_api_refund",
                  review_note: "德云付拒绝退款：管理员未开启商户后台自助退款",
                  approved_amount: 42,
                },
              ],
              error: null,
            });
          }
          return Promise.resolve({ data: [], error: null });
        },
        maybeSingle() {
          if (table === "orders") {
            return Promise.resolve({
              data: {
                id: orderId,
                order_no: "JL202612220001",
                user_id: "usr-1",
                status: "completed",
                payment_status: "paid",
                payment_method: "alipay",
                currency: "CNY",
                total_amount: 84,
                addon_amount: 0,
                refunded_amount: 0,
                refund_status: "none",
              },
              error: null,
            });
          }
          return Promise.resolve({ data: null, error: null });
        },
      };
      return chain;
    },
  };

  const valueAddedService = loadTs("lib/addons/value-added-service.ts", {});
  const routeMod = loadTs("app/api/admin/orders/[orderId]/refund/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/addons/value-added-service": valueAddedService,
    "@/lib/admin/api-auth": {
      requireApiSuperAdmin: async () => ({
        ok: true,
        user: { id: "super-1", email: "super@example.com" },
        supabase: {
          ...fakeService,
          rpc: async () => {
            rpcCalled = true;
            return { data: {}, error: null };
          },
        },
      }),
    },
    "@/lib/admin/audit-log-service": { writeAdminAuditLog: async () => ({ ok: true }) },
    "@/lib/admin/dashboard-summary-cache": { invalidateDashboardSummaryCache: () => {} },
    "@/lib/cache/server-memory-cache": { invalidateServerCache: () => {} },
    "@/lib/orders/refund-closure": { closeUndeliveredRecordsForRefundedOrder: async () => {} },
    "@/lib/notifications/telegram": { notifyTelegramRefund: async () => {} },
    "@/lib/payments/providers/snpay": {
      querySnpayRefund: async () => { throw new Error("should not call"); },
      refundSnpayPayment: async () => { throw new Error("should not call"); },
      SnpayProviderError: class SnpayProviderError extends Error {},
    },
    "@/lib/security/rate-limit": {
      checkRateLimit: () => ({ allowed: true }),
      getAdminRateLimitKey: () => "rl-key",
    },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeService },
  });

  // Attempt 1: external manual record while processing SNPay refund exists -> 409 blocked
  const extRes = await routeMod.POST(
    new Request(`http://127.0.0.1/api/admin/orders/${orderId}/refund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount: 42, reason: "重复补录测试", refundMethod: "external", externalChannel: "alipay" }),
    }),
    { params: Promise.resolve({ orderId }) }
  );
  assert.equal(extRes.status, 409);
  const extBody = await extRes.json();
  assert.equal(extBody.code, "REFUND_ACTIVE_REQUEST_EXISTS");
  assert.match(extBody.error, /RF202612220001/);
  assert.equal(orderUpdateCalled, false);

  // Attempt 2: balance direct refund while processing SNPay refund exists -> 409 blocked
  const balRes = await routeMod.POST(
    new Request(`http://127.0.0.1/api/admin/orders/${orderId}/refund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount: 42, reason: "重复退余额测试", refundMethod: "balance" }),
    }),
    { params: Promise.resolve({ orderId }) }
  );
  assert.equal(balRes.status, 409);
  const balBody = await balRes.json();
  assert.equal(balBody.code, "REFUND_ACTIVE_REQUEST_EXISTS");
  assert.equal(rpcCalled, false);
});
