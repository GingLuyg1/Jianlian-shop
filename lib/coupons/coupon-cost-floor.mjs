/**
 * Pure helper functions for pre-order coupon cost-floor protection.
 * Uses exact integer cents arithmetic to avoid floating-point drift.
 */

function toPositiveNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Extract a known positive CNY unit cost from product/SKU metadata.
 * Priority: supplier_unit_cost -> cost_price_cny -> cost_price -> primary_cost.
 */
export function extractKnownUnitCostCny(metadata) {
  if (!metadata || typeof metadata !== "object") return null;
  const candidates = [
    metadata.supplier_unit_cost,
    metadata.cost_price_cny,
    metadata.cost_price,
    metadata.primary_cost,
  ];
  for (const raw of candidates) {
    const num = toPositiveNumber(raw);
    if (num !== null) return num;
  }
  return null;
}

/**
 * Evaluate whether a coupon discount keeps total net paid amount >= total known cost.
 * Returns { allowed: true } when no coupon discount applies or when unit cost is unknown.
 */
export function evaluateCouponCostFloor({
  unitPriceCny,
  quantity,
  couponDiscountCny,
  unitCostCny,
} = {}) {
  const unitPrice = toPositiveNumber(unitPriceCny);
  const discount = Number(couponDiscountCny ?? 0);
  const qty = Math.floor(Number(quantity ?? 0));
  const unitCost = toPositiveNumber(unitCostCny);

  if (!Number.isFinite(discount) || discount <= 0) {
    return { allowed: true, reason: "NO_DISCOUNT" };
  }
  if (unitCost === null) {
    return { allowed: true, reason: "NO_KNOWN_COST" };
  }
  if (unitPrice === null || !Number.isFinite(qty) || qty < 1) {
    return { allowed: true, reason: "INVALID_ORDER_INPUT" };
  }

  const originalTotalCents = Math.round(unitPrice * 100) * qty;
  const discountCents = Math.round(discount * 100);
  const discountedTotalCents = Math.max(1, originalTotalCents - discountCents);
  const minCostTotalCents = Math.round(unitCost * 100) * qty;

  const effectiveUnitCny = Number((discountedTotalCents / 100 / qty).toFixed(4));
  if (discountedTotalCents < minCostTotalCents) {
    return {
      allowed: false,
      code: "COUPON_BELOW_COST_FLOOR",
      effectiveUnitCny,
      unitCostCny: unitCost,
      discountedTotalCny: Number((discountedTotalCents / 100).toFixed(2)),
      minCostTotalCny: Number((minCostTotalCents / 100).toFixed(2)),
    };
  }

  return {
    allowed: true,
    reason: "ABOVE_COST_FLOOR",
    effectiveUnitCny,
    unitCostCny: unitCost,
    discountedTotalCny: Number((discountedTotalCents / 100).toFixed(2)),
    minCostTotalCny: Number((minCostTotalCents / 100).toFixed(2)),
  };
}
