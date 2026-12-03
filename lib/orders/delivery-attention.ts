/**
 * Single source of truth for delivery attention queues (dashboard counts,
 * summary API, series API, and admin order list filters). Keep all A/B callers
 * pointed here so dashboard badges and filtered lists can never drift apart.
 */

export const AUTO_DELIVERY_TYPES = [
  "automatic",
  "auto",
  "card",
  "account",
  "auto_delivery",
  "supplier_delivery",
] as const;

/**
 * Only paid, non-terminal orders are eligible for active delivery attention
 * queues. Terminal states (refunded, cancelled, expired, completed, delivered)
 * and unpaid orders must never appear as active fulfillment todos.
 */
export const ACTIVE_DELIVERY_ATTENTION_ORDER_STATUSES = [
  "paid",
  "processing",
  "failed",
] as const;

const AUTO_DELIVERY_TYPE_SET = new Set<string>(AUTO_DELIVERY_TYPES);
const ACTIVE_DELIVERY_ATTENTION_ORDER_STATUS_SET = new Set<string>(
  ACTIVE_DELIVERY_ATTENTION_ORDER_STATUSES
);

type ParentOrderLike = {
  status?: unknown;
  payment_status?: unknown;
};

export type DeliveryAttentionRow = {
  id?: unknown;
  order_id?: unknown;
  delivery_status?: unknown;
  delivery_type?: unknown;
  failure_reason?: unknown;
  orders?: ParentOrderLike | ParentOrderLike[] | null;
  order_status?: unknown;
  order_payment_status?: unknown;
};

export function normalizeDeliveryType(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

export function isAutoDeliveryType(value: unknown): boolean {
  return AUTO_DELIVERY_TYPE_SET.has(normalizeDeliveryType(value));
}

export function isOrderEligibleForDeliveryAttention(
  order?: ParentOrderLike | null
): boolean {
  if (!order) return false;
  const status = String(order.status ?? "").trim().toLowerCase();
  const paymentStatus = String(order.payment_status ?? "").trim().toLowerCase();
  return (
    paymentStatus === "paid" &&
    ACTIVE_DELIVERY_ATTENTION_ORDER_STATUS_SET.has(status)
  );
}

function extractParentOrder(row: DeliveryAttentionRow): ParentOrderLike | null {
  if (row.orders) {
    if (Array.isArray(row.orders)) {
      return row.orders[0] ?? null;
    }
    return row.orders;
  }
  if (row.order_status !== undefined || row.order_payment_status !== undefined) {
    return {
      status: row.order_status,
      payment_status: row.order_payment_status,
    };
  }
  return null;
}

function hasEligibleParentOrderIfPresent(row: DeliveryAttentionRow): boolean {
  const parent = extractParentOrder(row);
  if (!parent) return true;
  return isOrderEligibleForDeliveryAttention(parent);
}

export function isManualPendingDelivery(row: DeliveryAttentionRow): boolean {
  return (
    hasEligibleParentOrderIfPresent(row) &&
    String(row.delivery_status ?? "").trim().toLowerCase() === "pending" &&
    !isAutoDeliveryType(row.delivery_type)
  );
}

export function isAutoDeliveryFailed(row: DeliveryAttentionRow): boolean {
  return (
    hasEligibleParentOrderIfPresent(row) &&
    String(row.delivery_status ?? "").trim().toLowerCase() === "failed" &&
    isAutoDeliveryType(row.delivery_type)
  );
}

const INVENTORY_SHORTAGE_PATTERNS = [
  /库存/i,
  /insufficient/i,
  /shortage/i,
  /out[_ ]of[_ ]stock/i,
  /sellable_cap_exhausted/i,
  /digital_inventory_insufficient/i,
];

export function isInventoryShortageFailure(reason: unknown): boolean {
  const text = String(reason ?? "").trim();
  if (!text) return false;
  return INVENTORY_SHORTAGE_PATTERNS.some((pattern) => pattern.test(text));
}

export function isInventoryShortageDelivery(row: DeliveryAttentionRow): boolean {
  return (
    hasEligibleParentOrderIfPresent(row) &&
    String(row.delivery_status ?? "").trim().toLowerCase() === "failed" &&
    isInventoryShortageFailure(row.failure_reason)
  );
}

/**
 * Count distinct orders matching a delivery attention predicate so dashboard
 * badge counts match `/admin/orders?attention=...` row counts 1:1 even when a
 * single order has multiple delivery records.
 */
export function countDistinctDeliveryAttentionOrders<T extends DeliveryAttentionRow>(
  rows: readonly T[],
  predicate: (row: T) => boolean
): number {
  const seenOrderKeys = new Set<string>();
  rows.forEach((row, index) => {
    if (!predicate(row)) return;
    const orderId = String(row.order_id ?? "").trim();
    if (orderId) {
      seenOrderKeys.add(`order:${orderId}`);
    } else {
      const rowId = String(row.id ?? "").trim();
      seenOrderKeys.add(rowId ? `row:${rowId}` : `idx:${index}`);
    }
  });
  return seenOrderKeys.size;
}

/** PostgREST foreign-table `.or(...)` filter for manual delivery types. */
export const MANUAL_DELIVERY_POSTGREST_OR =
  `delivery_type.is.null,delivery_type.not.in.(${AUTO_DELIVERY_TYPES.join(",")})`;

/** PostgREST foreign-table `.or(...)` filter for inventory shortage failures. */
export const INVENTORY_SHORTAGE_POSTGREST_OR = [
  "failure_reason.ilike.%库存%",
  "failure_reason.ilike.%insufficient%",
  "failure_reason.ilike.%shortage%",
  "failure_reason.ilike.%out_of_stock%",
  "failure_reason.ilike.%out of stock%",
  "failure_reason.ilike.%sellable_cap_exhausted%",
].join(",");
