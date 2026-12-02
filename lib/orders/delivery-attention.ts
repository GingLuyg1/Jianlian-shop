/**
 * Single source of truth for delivery attention queues (dashboard counts,
 * summary API, and admin order list filters). Keep all A/B callers pointed
 * here so dashboard badges and filtered lists can never drift apart.
 */

export const AUTO_DELIVERY_TYPES = [
  "automatic",
  "auto",
  "card",
  "account",
  "auto_delivery",
  "supplier_delivery",
] as const;

const AUTO_DELIVERY_TYPE_SET = new Set<string>(AUTO_DELIVERY_TYPES);

export function normalizeDeliveryType(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

export function isAutoDeliveryType(value: unknown): boolean {
  return AUTO_DELIVERY_TYPE_SET.has(normalizeDeliveryType(value));
}

export function isManualPendingDelivery(row: {
  delivery_status?: unknown;
  delivery_type?: unknown;
}): boolean {
  return String(row.delivery_status ?? "").trim().toLowerCase() === "pending" && !isAutoDeliveryType(row.delivery_type);
}

export function isAutoDeliveryFailed(row: {
  delivery_status?: unknown;
  delivery_type?: unknown;
}): boolean {
  return String(row.delivery_status ?? "").trim().toLowerCase() === "failed" && isAutoDeliveryType(row.delivery_type);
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

export function isInventoryShortageDelivery(row: {
  delivery_status?: unknown;
  failure_reason?: unknown;
}): boolean {
  return isInventoryShortageFailure(row.failure_reason);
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
