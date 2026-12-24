/**
 * Canonical single-source-of-truth bridge for admin order revenue & lifecycle
 * accounting across:
 * - app/api/admin/dashboard/summary/route.ts
 * - app/api/admin/dashboard/series/route.ts
 * - components/admin/dashboard/admin-dashboard-types.ts & admin-dashboard-loader.ts
 * - hooks/admin/useAdminDashboard.ts
 * - app/api/admin/finance/summary/route.ts & lib/admin/finance-cost.ts
 * - lib/reports/business-reports.ts
 * - app/api/admin/agents/route.ts
 *
 * Accounting rules:
 * 1. Effective paid orders include both `payment_status = "paid"` and
 *    `payment_status = "partially_refunded"` provided the order itself is not
 *    closed (`cancelled`, `expired`, `failed`, `refunded`) and its net retained
 *    amount after approved refunds is strictly positive.
 * 2. Closed orders always include `cancelled`, `expired`, `failed`, and `refunded`.
 * 3. Net retained order revenue deducts `orders.refunded_amount` (or a higher
 *    verified `succeededRefundAmount` from `refund_requests.approved_amount`),
 *    clamped to `[0, total_amount]` and rounded to 2 decimal places.
 */

export const EFFECTIVE_PAID_PAYMENT_STATUSES = Object.freeze(["paid", "partially_refunded"]);
export const CLOSED_ORDER_STATUSES = Object.freeze(["cancelled", "expired", "failed", "refunded"]);
export const PAID_ORDER_LIFECYCLE_STATUSES = Object.freeze([
  "paid",
  "processing",
  "delivered",
  "completed",
]);

export const POSTGREST_CLOSED_ORDER_STATUS_LIST = `(${CLOSED_ORDER_STATUSES.join(",")})`;

const EFFECTIVE_PAID_PAYMENT_STATUS_SET = new Set(EFFECTIVE_PAID_PAYMENT_STATUSES);
const CLOSED_ORDER_STATUS_SET = new Set(CLOSED_ORDER_STATUSES);
const PAID_ORDER_LIFECYCLE_STATUS_SET = new Set(PAID_ORDER_LIFECYCLE_STATUSES);

function toSafeMoney(value) {
  const num = Number(value ?? 0);
  return Number.isFinite(num) ? num : 0;
}

function roundMoney(value) {
  return Math.round(value * 100) / 100;
}

function normalizeStatusToken(value) {
  return String(value ?? "").trim().toLowerCase();
}

export function isClosedOrderStatus(status) {
  return CLOSED_ORDER_STATUS_SET.has(normalizeStatusToken(status));
}

export function getEffectiveOrderRefundedAmount(order, approvedRefundAmount) {
  const gross = Math.max(0, toSafeMoney(order?.total_amount));
  const fromOrder = Math.max(0, toSafeMoney(order?.refunded_amount));
  const fromApproved = Math.max(0, toSafeMoney(approvedRefundAmount));
  const refunded = Math.max(fromOrder, fromApproved);
  return roundMoney(Math.min(gross, refunded));
}

export function isEffectivePaidOrder(order, approvedRefundAmount) {
  const status = normalizeStatusToken(order?.status);
  const paymentStatus = normalizeStatusToken(order?.payment_status);

  // If an order is marked refunded (e.g. product refunded while non-refundable addon_amount was retained),
  // keep it as effective ONLY when addon_amount > 0 AND a refund amount was explicitly recorded
  // (preventing legacy status='refunded' rows with missing refunded_amount from inflating revenue to 100%).
  if (status === "refunded") {
    const addon = Math.max(0, toSafeMoney(order?.addon_amount));
    if (addon <= 0) return false;
    const gross = Math.max(0, toSafeMoney(order?.total_amount));
    const refunded = getEffectiveOrderRefundedAmount(order, approvedRefundAmount);
    return refunded > 0 && gross > 0 && roundMoney(gross - refunded) > 0;
  }

  if (CLOSED_ORDER_STATUS_SET.has(status)) return false;

  const hasPaidPayment = EFFECTIVE_PAID_PAYMENT_STATUS_SET.has(paymentStatus);
  const hasPaidLifecycle = !paymentStatus && PAID_ORDER_LIFECYCLE_STATUS_SET.has(status);
  if (!hasPaidPayment && !hasPaidLifecycle) return false;

  if (paymentStatus === "partially_refunded") {
    const gross = Math.max(0, toSafeMoney(order?.total_amount));
    if (gross > 0) {
      const refunded = getEffectiveOrderRefundedAmount(order, approvedRefundAmount);
      if (gross - refunded <= 0) return false;
    }
  }
  return true;
}

export function getEffectiveOrderNetAmount(order, approvedRefundAmount) {
  if (!isEffectivePaidOrder(order, approvedRefundAmount)) return 0;
  const gross = Math.max(0, toSafeMoney(order?.total_amount));
  if (gross <= 0) return 0;
  const refunded = getEffectiveOrderRefundedAmount(order, approvedRefundAmount);
  return roundMoney(Math.max(0, gross - refunded));
}

export function summarizeSucceededRefundsByOrder(refunds) {
  const map = new Map();
  if (!Array.isArray(refunds)) return map;
  for (const refund of refunds) {
    if (normalizeStatusToken(refund?.status) !== "succeeded") continue;
    const orderId = String(refund?.order_id ?? "").trim();
    if (!orderId) continue;
    const amt = Math.max(0, toSafeMoney(refund?.approved_amount ?? refund?.requested_amount));
    if (amt <= 0) continue;
    map.set(orderId, roundMoney((map.get(orderId) ?? 0) + amt));
  }
  return map;
}
