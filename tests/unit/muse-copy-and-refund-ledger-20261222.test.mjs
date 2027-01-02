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

test("[Task 1] MuseProductDetails invite-boost branch renders owner API-boost declaration & notices without leaking upstream site", () => {
  const src = readRel("components/products/details/MuseProductDetails.tsx");

  assert.match(src, /🚨【重要声明】/);
  assert.match(src, /下单提交助力后，非产品本身问题概不退换！/);
  assert.match(src, /【重要提醒】/);
  assert.match(src, /10亿一单，老号上限 30 单（310亿）、新注册号仅 3 单（40亿）即满！/);
  assert.match(src, /下单填写您的 6 位邀请码，支付后系统通过 API 全自动排队完成助力充值，支持在「我的订单」实时查询进度！/);
  assert.doesNotMatch(src, /xingxuan/i, "Must NEVER leak upstream domain or brand in public Muse product details");
  assert.doesNotMatch(src, /打开官方全自动兑换网址|输入您收到的卡密/);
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
  const ordersPage = [
    readRel("app/admin/orders/page.tsx"),
    readRel("components/admin/orders/AdminOrderDetailDrawer.tsx"),
  ].join("\n");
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
  assert.match(refundsUi, /已完成总额/);
  assert.match(refundsUi, /处理中 \/ 待核/);
  assert.match(refundsUi, /失败 \/ 已拒绝/);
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
    "@/lib/v1/agent-webhook-service": { dispatchAgentWebhookForOrder: async () => undefined },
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

// ============================================================================
// Round-2 Hardening Regressions (P0-1, P1-1, P1-2, P1-3, P2-5, P2-6, P2-7, P2-8)
// ============================================================================

test("[P0-1 Fail-Closed] active in-flight refund query error/throw returns 503 on external, balance, and snpay_api", async () => {
  const orderId = "22222222-2222-4222-8222-222222222222";
  const valueAddedService = loadTs("lib/addons/value-added-service.ts", {});

  const makeRoute = (mode) => {
    let rpcCalled = false;
    let orderUpdated = false;
    let snpayCalled = false;
    const fakeService = {
      from(table) {
        let isActiveQuery = false;
        const chain = {
          select() { return chain; },
          update() { orderUpdated = true; return chain; },
          eq(col, val) {
            if (table === "refund_requests" && col === "status" && val === "processing") {
              isActiveQuery = true;
            }
            return chain;
          },
          in(col) {
            if (table === "refund_requests" && col === "status") {
              isActiveQuery = true;
            }
            return chain;
          },
          order() { return chain; },
          limit() {
            if (table === "refund_requests" && isActiveQuery) {
              if (mode === "throw") {
                return Promise.reject(new Error("DB_CONNECTION_RESET"));
              }
              return Promise.resolve({ data: null, error: { code: "08006", message: "connection lost" } });
            }
            if (table === "payment_sessions") {
              return Promise.resolve({
                data: [
                  {
                    id: "ps-1",
                    session_no: "PS202612220001",
                    provider: "snpay",
                    channel_code: "alipay",
                    status: "paid",
                    provider_order_no: "TR202612220001",
                    payable_amount: 84,
                    currency: "CNY",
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
                  order_no: "JL202612220002",
                  user_id: "usr-2",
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

    const mod = loadTs("app/api/admin/orders/[orderId]/refund/route.ts", {
      "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
      "@/lib/addons/value-added-service": valueAddedService,
      "@/lib/v1/agent-webhook-service": { dispatchAgentWebhookForOrder: async () => undefined },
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
        querySnpayRefund: async () => { snpayCalled = true; return {}; },
        refundSnpayPayment: async () => { snpayCalled = true; return {}; },
        SnpayProviderError: class SnpayProviderError extends Error {},
      },
      "@/lib/security/rate-limit": {
        checkRateLimit: () => ({ allowed: true }),
        getAdminRateLimitKey: () => "rl-key",
      },
      "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeService },
    });

    return { mod, getFlags: () => ({ rpcCalled, orderUpdated, snpayCalled }) };
  };

  for (const mode of ["error", "throw"]) {
    const { mod, getFlags } = makeRoute(mode);

    const extRes = await mod.POST(
      new Request(`http://127.0.0.1/api/admin/orders/${orderId}/refund`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: 42, reason: "fail-closed test", refundMethod: "external" }),
      }),
      { params: Promise.resolve({ orderId }) }
    );
    assert.equal(extRes.status, 503, `external (${mode}) must fail-closed with 503`);
    assert.equal((await extRes.json()).code, "REFUND_ACTIVE_CHECK_FAILED");

    const balRes = await mod.POST(
      new Request(`http://127.0.0.1/api/admin/orders/${orderId}/refund`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: 42, reason: "fail-closed test", refundMethod: "balance" }),
      }),
      { params: Promise.resolve({ orderId }) }
    );
    assert.equal(balRes.status, 503, `balance (${mode}) must fail-closed with 503`);
    assert.equal((await balRes.json()).code, "REFUND_ACTIVE_CHECK_FAILED");

    if (mode === "error") {
      const snRes = await mod.POST(
        new Request(`http://127.0.0.1/api/admin/orders/${orderId}/refund`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ amount: 42, reason: "fail-closed test", refundMethod: "snpay_api" }),
        }),
        { params: Promise.resolve({ orderId }) }
      );
      assert.equal(snRes.status, 503, "snpay_api must fail-closed with 503 on active check error");
      assert.equal((await snRes.json()).code, "REFUND_ACTIVE_CHECK_FAILED");
    }

    assert.deepEqual(getFlags(), { rpcCalled: false, orderUpdated: false, snpayCalled: false });
  }
});

test("[P1-1 Idempotency] balance retry with succeeded client_request_id succeeds even when another in-flight refund exists on the order", async () => {
  const orderId = "33333333-3333-4333-8333-333333333333";
  const valueAddedService = loadTs("lib/addons/value-added-service.ts", {});
  let rpcCalled = false;

  const fakeService = {
    from(table) {
      let queryClientReqId = null;
      const chain = {
        select() { return chain; },
        eq(col, val) {
          if (col === "client_request_id") queryClientReqId = val;
          return chain;
        },
        in() { return chain; },
        limit() {
          // Another active processing refund exists on the same order
          if (table === "refund_requests") {
            return Promise.resolve({
              data: [
                {
                  id: "rf-other-proc",
                  refund_no: "RF_OTHER_PROC",
                  status: "processing",
                  provider_status: "snpay_uncertain_query_required",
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
                order_no: "JL202612220003",
                user_id: "usr-3",
                status: "completed",
                payment_status: "partially_refunded",
                payment_method: "alipay",
                currency: "CNY",
                total_amount: 100,
                addon_amount: 0,
                refunded_amount: 20,
                refund_status: "partial",
              },
              error: null,
            });
          }
          if (table === "refund_requests" && queryClientReqId === "REQ-IDEMP-OK") {
            return Promise.resolve({
              data: {
                id: "rf-prev-ok",
                refund_no: "RF_PREV_OK",
                order_id: orderId,
                approved_amount: 20,
                status: "succeeded",
                refund_method: "balance",
                currency: "CNY",
              },
              error: null,
            });
          }
          if (table === "refund_requests" && queryClientReqId === "REQ-OTHER-ORDER") {
            return Promise.resolve({
              data: {
                id: "rf-other-ord",
                refund_no: "RF_OTHER_ORD",
                order_id: "99999999-9999-4999-8999-999999999999",
                approved_amount: 20,
                status: "succeeded",
                refund_method: "balance",
                currency: "CNY",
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

  const mod = loadTs("app/api/admin/orders/[orderId]/refund/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/addons/value-added-service": valueAddedService,
    "@/lib/v1/agent-webhook-service": { dispatchAgentWebhookForOrder: async () => undefined },
    "@/lib/admin/api-auth": {
      requireApiSuperAdmin: async () => ({
        ok: true,
        user: { id: "super-1", email: "super@example.com" },
        supabase: {
          ...fakeService,
          rpc: async () => { rpcCalled = true; return { data: {}, error: null }; },
        },
      }),
    },
    "@/lib/admin/audit-log-service": { writeAdminAuditLog: async () => ({ ok: true }) },
    "@/lib/admin/dashboard-summary-cache": { invalidateDashboardSummaryCache: () => {} },
    "@/lib/cache/server-memory-cache": { invalidateServerCache: () => {} },
    "@/lib/orders/refund-closure": { closeUndeliveredRecordsForRefundedOrder: async () => {} },
    "@/lib/notifications/telegram": { notifyTelegramRefund: async () => {} },
    "@/lib/payments/providers/snpay": {
      querySnpayRefund: async () => ({}),
      refundSnpayPayment: async () => ({}),
      SnpayProviderError: class SnpayProviderError extends Error {},
    },
    "@/lib/security/rate-limit": {
      checkRateLimit: () => ({ allowed: true }),
      getAdminRateLimitKey: () => "rl-key",
    },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeService },
  });

  // Legitimate idempotent retry returns 200 idempotent:true instead of being killed by the unrelated processing lock
  const retryRes = await mod.POST(
    new Request(`http://127.0.0.1/api/admin/orders/${orderId}/refund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount: 20, reason: "retry", requestId: "REQ-IDEMP-OK", refundMethod: "balance" }),
    }),
    { params: Promise.resolve({ orderId }) }
  );
  assert.equal(retryRes.status, 200);
  const retryBody = await retryRes.json();
  assert.equal(retryBody.result.idempotent, true);
  assert.equal(retryBody.result.refund_no, "RF_PREV_OK");
  assert.equal(rpcCalled, false);

  // Cross-order client_request_id returns 409 REFUND_REQUEST_ID_CONFLICT
  const conflictRes = await mod.POST(
    new Request(`http://127.0.0.1/api/admin/orders/${orderId}/refund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount: 20, reason: "cross-order", requestId: "REQ-OTHER-ORDER", refundMethod: "balance" }),
    }),
    { params: Promise.resolve({ orderId }) }
  );
  assert.equal(conflictRes.status, 409);
  assert.equal((await conflictRes.json()).code, "REFUND_REQUEST_ID_CONFLICT");
});

test("[P1-2 & P2-6] 4-bucket identity holds for 0-amount succeeded rows and integer-cent math avoids float drift", () => {
  const stats = summarizeRefundLedgerStats([
    { status: "succeeded", refund_method: "balance", approved_amount: 0.1 },
    { status: "succeeded", refund_method: "balance", approved_amount: 0.2 },
    { status: "succeeded", refund_method: "external", provider_status: "external_alipay_refunded", approved_amount: 0 },
    { status: "processing", refund_method: "external", approved_amount: 0.1 },
    { status: "requested", refund_method: "balance", requested_amount: 0.2 },
    { status: "failed", refund_method: "external", requested_amount: 10 },
    { status: "cancelled", refund_method: "balance", requested_amount: 5 },
  ]);

  assert.equal(stats.allRecordsCount, 7);
  assert.equal(stats.succeededCount, 3, "0-amount succeeded row must still count toward succeededCount");
  assert.equal(stats.succeededAmount, 0.3);
  assert.equal(stats.balanceAmount, 0.3);
  assert.equal(stats.inFlightAmount, 0.3);
  assert.equal(
    stats.succeededCount + stats.inFlightCount + stats.failedOrRejectedCount + stats.cancelledCount,
    stats.allRecordsCount
  );

  // Integer-cent arithmetic in computeOrderRefundSummary
  const floatSummary = computeOrderRefundSummary(
    { total_amount: 0.3, addon_amount: 0, refunded_amount: 0, payment_status: "paid", status: "completed", currency: "CNY" },
    [
      { status: "succeeded", approvedAmount: 0.1 },
      { status: "succeeded", approvedAmount: 0.2 },
    ]
  );
  assert.equal(floatSummary.refundedAmount, 0.3);
  assert.equal(floatSummary.netAmount, 0);
  assert.equal(floatSummary.remainingRefundable, 0);
  assert.equal(floatSummary.refundState, "full");
});

test("[P1-2 & P1-3 & P2-7/8] refunds route uses cursor pagination without .limit(5000) or unbounded channel .in(id), and runbook documents SNPay unlock", () => {
  const refundsRoute = readRel("app/api/admin/refunds/route.ts");
  assert.doesNotMatch(refundsRoute, /\.limit\(5000\)/, "must use 1000-row cursor pagination instead of .limit(5000)");
  assert.doesNotMatch(refundsRoute, /channelMatchedIds/, "must not build unbounded channel ID arrays for .in('id', ...)");
  assert.match(refundsRoute, /loadAllRefundSummaryRows/);
  assert.match(refundsRoute, /loadDisplayChannelFilteredPage/);
  assert.match(refundsRoute, /summaryUnavailable/);
  assert.match(refundsRoute, /\.range\(batchFrom, batchTo\)/);

  const orderRefundRoute = readRel("app/api/admin/orders/[orderId]/refund/route.ts");
  assert.doesNotMatch(orderRefundRoute, /请在「售后退款」/);

  const ordersPage = [
    readRel("app/admin/orders/page.tsx"),
    readRel("components/admin/orders/AdminOrderDetailDrawer.tsx"),
  ].join("\n");
  assert.match(ordersPage, /refund_status:\s*fullyRefunded \? "full" : "partial"/);

  const runbook = readRel("docs/refund-operation-runbook.md");
  assert.match(runbook, /snpay_uncertain_query_required/);
  assert.match(runbook, /and status = 'processing'/i);
  assert.match(runbook, /and provider_status = 'snpay_uncertain_query_required'/i);
  assert.match(runbook, /refund_status_logs/);
});

test("[P2-5] summarizeFulfillmentItems never marks delivered_quantity=0 with empty deliveries or pending deliveries as delivered", () => {
  const { summarizeFulfillmentItems } = loadTs("lib/orders/order-fulfillment-status.ts", {});

  // delivery_status='delivered', delivered_quantity=0, but NO delivered rows -> must NOT fabricate deliveredQuantity=30
  const emptyDeliveryRes = summarizeFulfillmentItems(
    [
      {
        id: "item-empty",
        order_id: "ord-empty",
        product_name: "卡密",
        quantity: 30,
        delivery_type: "auto_delivery",
        delivery_status: "delivered",
        delivered_quantity: 0,
      },
    ],
    []
  );
  assert.equal(emptyDeliveryRes[0].deliveredQuantity, 0);
  assert.equal(emptyDeliveryRes[0].pendingQuantity, 30);

  // delivery_status='delivered', delivered_quantity=0, 1 delivered row + 1 pending row -> must NOT fabricate full quantity
  const mixedPendingRes = summarizeFulfillmentItems(
    [
      {
        id: "item-mixed",
        order_id: "ord-mixed",
        product_name: "卡密",
        quantity: 30,
        delivery_type: "auto_delivery",
        delivery_status: "delivered",
        delivered_quantity: 0,
      },
    ],
    [
      { id: "d1", order_id: "ord-mixed", order_item_id: "item-mixed", delivery_status: "delivered" },
      { id: "d2", order_id: "ord-mixed", order_item_id: "item-mixed", delivery_status: "pending" },
    ]
  );
  assert.equal(mixedPendingRes[0].deliveredQuantity, 1);
  assert.equal(mixedPendingRes[0].pendingQuantity, 29);
});
