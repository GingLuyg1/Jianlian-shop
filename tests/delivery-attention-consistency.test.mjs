import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = process.cwd();

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("delivery-attention single source of truth defines active order statuses and distinct-order counting", () => {
  const src = readText("lib/orders/delivery-attention.ts");
  assert.match(src, /export const ACTIVE_DELIVERY_ATTENTION_ORDER_STATUSES = \[\s*"paid",\s*"processing",\s*"failed",\s*\] as const/);
  assert.match(src, /export function isOrderEligibleForDeliveryAttention\(/);
  assert.match(src, /paymentStatus === "paid"/);
  assert.match(src, /export function countDistinctDeliveryAttentionOrders</);
  // isInventoryShortageDelivery must require delivery_status === 'failed' AND eligible parent order
  assert.match(
    src,
    /export function isInventoryShortageDelivery[\s\S]*?hasEligibleParentOrderIfPresent\(row\)[\s\S]*?delivery_status[\s\S]*?=== "failed"[\s\S]*?isInventoryShortageFailure\(row\.failure_reason\)/
  );
  // isManualPendingDelivery and isAutoDeliveryFailed must also check parent order eligibility
  assert.match(src, /export function isManualPendingDelivery[\s\S]*?hasEligibleParentOrderIfPresent\(row\)/);
  assert.match(src, /export function isAutoDeliveryFailed[\s\S]*?hasEligibleParentOrderIfPresent\(row\)/);
});

test("listAdminOrders excludes refunded/cancelled/expired/completed/unpaid orders from all attention queues", () => {
  const src = readText("lib/orders/order-queries.ts");
  assert.match(src, /ACTIVE_DELIVERY_ATTENTION_ORDER_STATUSES/);
  assert.match(
    src,
    /options\.attention === "pending_orders"[\s\S]*?\.eq\("payment_status", "paid"\)\.in\("status", \["paid", "processing"\]\)/
  );
  assert.match(
    src,
    /options\.attention === "manual_delivery"[\s\S]*?\.eq\("payment_status", "paid"\)[\s\S]*?\.in\("status", \[\.\.\.ACTIVE_DELIVERY_ATTENTION_ORDER_STATUSES\]\)/
  );
  assert.match(
    src,
    /options\.attention === "auto_delivery_failed"[\s\S]*?\.eq\("payment_status", "paid"\)[\s\S]*?\.in\("status", \[\.\.\.ACTIVE_DELIVERY_ATTENTION_ORDER_STATUSES\]\)/
  );
  assert.match(
    src,
    /options\.attention === "inventory_shortage"[\s\S]*?\.eq\("payment_status", "paid"\)[\s\S]*?\.in\("status", \[\.\.\.ACTIVE_DELIVERY_ATTENTION_ORDER_STATUSES\]\)[\s\S]*?\.eq\("attention_deliveries\.delivery_status", "failed"\)/
  );
});

test("dashboard summary and series APIs inner-join orders and exclude terminal/non-paid orders from delivery todos", () => {
  const summarySrc = readText("app/api/admin/dashboard/summary/route.ts");
  assert.match(summarySrc, /ACTIVE_DELIVERY_ATTENTION_ORDER_STATUSES/);
  assert.match(summarySrc, /countDistinctDeliveryAttentionOrders/);
  assert.match(summarySrc, /orders!inner\(status,payment_status\)/);
  assert.match(summarySrc, /\.eq\("orders\.payment_status", "paid"\)/);
  assert.match(summarySrc, /\.in\("orders\.status", \[\.\.\.ACTIVE_DELIVERY_ATTENTION_ORDER_STATUSES\]\)/);
  assert.match(summarySrc, /getDashboardSummaryCache/);
  assert.match(summarySrc, /setDashboardSummaryCache/);

  const seriesSrc = readText("app/api/admin/dashboard/series/route.ts");
  assert.match(seriesSrc, /ACTIVE_DELIVERY_ATTENTION_ORDER_STATUSES/);
  assert.match(seriesSrc, /orders!inner\(status,payment_status\)/);
  assert.match(seriesSrc, /\.eq\("orders\.payment_status", "paid"\)/);
  assert.match(seriesSrc, /\.in\("orders\.status", \[\.\.\.ACTIVE_DELIVERY_ATTENTION_ORDER_STATUSES\]\)/);

  const dashboardPage = [
    readText("app/admin/page.tsx"),
    readText("components/admin/dashboard/admin-dashboard-loader.ts"),
    readText("hooks/admin/useAdminDashboard.ts"),
  ].join("\n");
  assert.match(dashboardPage, /countDistinctDeliveryAttentionOrders\(deliveries, isManualPendingDelivery\)/);
  assert.match(dashboardPage, /countDistinctDeliveryAttentionOrders\(deliveries, isAutoDeliveryFailed\)/);
  assert.match(dashboardPage, /countDistinctDeliveryAttentionOrders\(deliveries, isInventoryShortageDelivery\)/);
  assert.match(dashboardPage, /order\.payment_status === "paid" && \["paid", "processing"\]\.includes\(order\.status\)/);
});

test("OrderFulfillmentPanel shows closed status instead of active delivery_failed alarm for refunded/cancelled/expired orders", () => {
  const panel = readText("components/admin/orders/OrderFulfillmentPanel.tsx");
  assert.match(panel, /isRefundedOrder/);
  assert.match(panel, /isTerminalClosedOrder/);
  assert.match(panel, /已退款关闭/);
  assert.match(panel, /itemClosed \? 0 : item\.pendingQuantity/);
  assert.match(panel, /关闭前记录：/);
});

test("refund and delivery routes close undelivered rows and invalidate dashboard summary cache", () => {
  const directRefund = readText("app/api/admin/orders/[orderId]/refund/route.ts");
  assert.match(directRefund, /closeUndeliveredRecordsForRefundedOrder/);
  assert.match(directRefund, /invalidateDashboardSummaryCache\(\)/);

  const refundReview = readText("app/api/admin/refunds/[refundId]/route.ts");
  assert.match(refundReview, /LEGACY_REFUND_REVIEW_DISABLED/);
  assert.match(refundReview, /status:\s*410/);
  assert.doesNotMatch(refundReview, /super_admin_process_refund_request/);

  const deliverRoute = readText("app/api/admin/orders/[orderId]/items/[itemId]/deliver/route.ts");
  assert.match(deliverRoute, /invalidateDashboardSummaryCache\(\)/);

  const orderPatchRoute = readText("app/api/admin/orders/[orderId]/route.ts");
  assert.match(orderPatchRoute, /invalidateDashboardSummaryCache\(\)/);

  const closureHelper = readText("lib/orders/refund-closure.ts");
  assert.match(closureHelper, /from\("order_deliveries"\)[\s\S]*?delivery_status: "cancelled"/);
  assert.match(closureHelper, /from\("order_items"\)[\s\S]*?delivery_status: "cancelled"/);
  assert.match(closureHelper, /from\("order_status_logs"\)[\s\S]*?to_status: "refunded"/);
});
