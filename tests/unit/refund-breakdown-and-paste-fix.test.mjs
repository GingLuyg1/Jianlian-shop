import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  classifyRefundChannel,
  summarizeRefundBreakdown,
  SUCCEEDED_REFUND_STATUSES,
} from "../../lib/refunds/refund-breakdown.mjs";

test("classifyRefundChannel & summarizeRefundBreakdown accurately separate balance, Alipay, WeChat, and other refunds", () => {
  const rows = [
    { status: "succeeded", refund_method: "balance", approved_amount: 14.9, orders: { payment_method: "alipay" } },
    { status: "succeeded", refund_method: "balance", approved_amount: 0.34, orders: { payment_method: "balance" } },
    { status: "succeeded", refund_method: "external", provider_status: "external_alipay_refunded", approved_amount: 84, orders: { payment_method: "alipay_invoice" } },
    { status: "succeeded", refund_method: "external", provider_status: "external_wechat_refunded", approved_amount: 39.48, orders: { payment_method: "wechat" } },
    { status: "succeeded", refund_method: "external", approved_amount: 16, orders: { payment_method: "alipay" } },
    { status: "succeeded", refund_method: "external", provider_status: "external_usdt_refunded", approved_amount: 25.5, orders: { payment_method: "usdt_bep20" } },
    // Non-succeeded refunds must be excluded
    { status: "rejected", refund_method: "external", approved_amount: 999, orders: { payment_method: "alipay" } },
    { status: "requested", refund_method: "balance", requested_amount: 50, orders: { payment_method: "balance" } },
  ];

  assert.equal(classifyRefundChannel(rows[0]), "balance");
  assert.equal(classifyRefundChannel(rows[2]), "alipay");
  assert.equal(classifyRefundChannel(rows[3]), "wechat");
  assert.equal(classifyRefundChannel(rows[4]), "alipay");
  assert.equal(classifyRefundChannel(rows[5]), "other");

  const summary = summarizeRefundBreakdown(rows);
  assert.equal(summary.totalCount, 6);
  assert.equal(summary.totalAmount, 180.22);
  assert.equal(summary.balanceCount, 2);
  assert.equal(summary.balanceAmount, 15.24);
  assert.equal(summary.externalCount, 4);
  assert.equal(summary.externalAmount, 164.98);
  assert.equal(summary.alipayCount, 2);
  assert.equal(summary.alipayAmount, 100);
  assert.equal(summary.wechatCount, 1);
  assert.equal(summary.wechatAmount, 39.48);
  assert.equal(summary.otherCount, 1);
  assert.equal(summary.otherAmount, 25.5);
});

test("admin ticket page binds onPaste only once and stops propagation to prevent duplicate pasted screenshots", () => {
  const source = readFileSync(new URL("../../app/admin/tickets/page.tsx", import.meta.url), "utf8");
  const matches = source.match(/onPaste=\{handlePasteImages\}/g) ?? [];
  assert.equal(matches.length, 1, "onPaste={handlePasteImages} should be bound exactly once");
  assert.match(source, /e\.stopPropagation\(\)/);
});

test("dashboard summary includes succeeded refund status and admin order search resolves platform order numbers", () => {
  assert.ok(SUCCEEDED_REFUND_STATUSES.includes("succeeded"));
  const dashboardSrc = readFileSync(new URL("../../app/api/admin/dashboard/summary/route.ts", import.meta.url), "utf8");
  assert.match(dashboardSrc, /SUCCEEDED_REFUND_STATUSES/);
  const orderQueriesSrc = readFileSync(new URL("../../lib/orders/order-queries.ts", import.meta.url), "utf8");
  assert.match(orderQueriesSrc, /provider_order_no\.ilike/);
  assert.match(orderQueriesSrc, /matchedOrderIdsByPayment/);
});
