import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = process.cwd();

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("[Linkage-1] admin payment callbacks API accepts attention=all and UI omits all", () => {
  const api = readText("app/api/admin/payments/callbacks/route.ts");
  assert.match(api, /rawAttention && rawAttention !== "all" && rawAttention !== "failed"/);
  const ui = readText("components/admin/payments/AdminPaymentCallbackPanel.tsx");
  assert.match(ui, /if \(attention === "failed"\) params\.set\("attention", "failed"\)/);
});

test("[Linkage-2] sidebar pending-badges uses REFUND_ACTIVE_STATUSES (requested), orders refund dispatches badge refresh, and refunds page is read-only", () => {
  const badges = readText("app/api/admin/pending-badges/route.ts");
  assert.match(badges, /REFUND_ACTIVE_STATUSES/);
  assert.doesNotMatch(badges, /\.in\("status",\s*\["pending"/);

  const ordersPage = [
    readText("app/admin/orders/page.tsx"),
    readText("components/admin/orders/AdminOrderDetailDrawer.tsx"),
  ].join("\n");
  assert.match(ordersPage, /jianlian-admin-badges-updated/);
  const refundsPage = readText("app/admin/refunds/page.tsx");
  assert.doesNotMatch(refundsPage, /method:\s*["']PATCH["']/);
});

test("[Linkage-3/4/5] dashboard summary aligns payment exceptions, callback/reconciliation predicates, and SKU effective_stock", () => {
  const summary = readText("app/api/admin/dashboard/summary/route.ts");
  const schema = readText("lib/admin/dashboard-payment-schema.mjs");
  const dashboardLoader = readText("components/admin/dashboard/admin-dashboard-loader.ts");
  assert.match(summary, /isDashboardPaymentCallbackException/);
  assert.match(summary, /countLatestReconciliationExceptions/);
  assert.match(dashboardLoader, /countLatestReconciliationExceptions/);
  assert.match(schema, /export function isDashboardPaymentReconciliationException[\s\S]*?RECONCILIATION_EXCEPTION_RESULTS/);
  assert.match(schema, /export function countLatestReconciliationExceptions[\s\S]*?RECONCILIATION_EXCEPTION_RESULTS/);
  assert.match(summary, /from\("order_payments"\)[\s\S]*?\.not\("exception_type", "is", null\)/);
  assert.match(summary, /from\("account_recharges"\)[\s\S]*?\.not\("exception_type", "is", null\)/);
  assert.match(summary, /from\("product_skus"\)[\s\S]*?\.eq\("status", "active"\)/);
  assert.match(summary, /activeSkuStockByProduct/);

  const productsPage = [
    readText("app/admin/products/page.tsx"),
    readText("hooks/admin/useAdminProducts.ts"),
  ].join("\n");
  assert.match(productsPage, /nextStock === "low" \? "low_stock" : nextStock/);
});

test("[Linkage-6] storefront order views handle refunded, expired, and partially_refunded consistently", () => {
  const secure = readText("components/account/orders/SecureOrderDelivery.tsx");
  assert.match(secure, /const expired = normalizedOrderStatus === "expired"/);
  assert.match(secure, /const refunded = normalizedOrderStatus === "refunded" \|\| normalizedPaymentStatus === "refunded"/);
  assert.match(secure, /normalizedPaymentStatus === "partially_refunded"/);
  assert.match(secure, /订单已完成退款，交付流程已关闭/);

  const orderSuccess = readText("app/order-success/page.tsx");
  assert.match(orderSuccess, /paymentStatus === "paid" \|\| paymentStatus === "partially_refunded"/);

  const orderQuery = readText("app/api/order-query/route.ts");
  assert.match(orderQuery, /paymentStatus === "partially_refunded"[\s\S]*?status !== "refunded"/);

  const tokenDelivery = readText("lib/orders/order-token-delivery.ts");
  assert.match(tokenDelivery, /order\.payment_status !== "partially_refunded"/);

  const accountOrders = readText("app/account/orders/page.tsx");
  assert.match(accountOrders, /partially_refunded:\s*"部分退款"/);
  assert.match(accountOrders, /该订单已完成退款处理，无数字交付内容/);
});

test("[Linkage-7/8/9/10/11/12] agents revenue, ticket cache/link, supplier queue, dashboard finance, assets, and cache busting", () => {
  const agents = readText("app/api/admin/agents/route.ts");
  const revenueMetrics = readText("lib/reports/order-revenue-metrics.mjs");
  assert.match(agents, /EFFECTIVE_PAID_PAYMENT_STATUSES/);
  assert.match(agents, /POSTGREST_CLOSED_ORDER_STATUS_LIST/);
  assert.match(agents, /getEffectiveOrderNetAmount/);
  assert.match(revenueMetrics, /"paid",\s*"partially_refunded"/);
  assert.match(revenueMetrics, /"cancelled",\s*"expired",\s*"failed",\s*"refunded"/);

  const tickets = readText("lib/tickets/server.ts");
  assert.match(tickets, /TICKET_COUNTS_CACHE_MAX_AGE_MS/);
  assert.match(tickets, /listAdminServerTickets[\s\S]*?TICKETS_COUNTS_SETTING_KEY/);

  const dashboard = [
    readText("app/admin/page.tsx"),
    readText("hooks/admin/useAdminDashboard.ts"),
    readText("components/admin/dashboard/AdminDashboardSections.tsx"),
  ].join("\n");
  assert.match(dashboard, /href: "\/admin\/tickets\?tab=processing"/);
  assert.match(dashboard, /href: "\/admin\/products\?stockLevel=low_stock"/);
  assert.match(dashboard, /paidRecharges:\s*rangePaidRecharges/);

  const ops = readText("lib/admin/operations-readonly.mjs");
  assert.match(ops, /matchedOrderIds/);
  assert.match(ops, /isActiveSupplierAttentionFilter/);

  const assets = readText("app/api/account/assets/route.ts");
  assert.match(assets, /unfinishedOrderStatuses = new Set\(\["pending_payment", "paid", "processing"\]\)/);

  const cacheTags = readText("lib/cache/cache-tags.ts");
  assert.match(cacheTags, /invalidateDashboardSummaryCache\(\)/);
});
