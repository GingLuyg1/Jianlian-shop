export function extractKnownUnitCostCny(metadata: unknown): number | null;

export function evaluateCouponCostFloor(input?: {
  unitPriceCny?: unknown;
  quantity?: unknown;
  couponDiscountCny?: unknown;
  unitCostCny?: unknown;
}): {
  allowed: boolean;
  reason?: string;
  code?: "COUPON_BELOW_COST_FLOOR";
  effectiveUnitCny?: number;
  unitCostCny?: number;
  discountedTotalCny?: number;
  minCostTotalCny?: number;
};
