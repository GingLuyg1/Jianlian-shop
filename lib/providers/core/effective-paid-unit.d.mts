export type EffectivePaidOrderInput = {
  total_amount?: number | string | null;
  subtotal?: number | string | null;
  discount_amount?: number | string | null;
  addon_amount?: number | string | null;
  paid_amount?: number | string | null;
} | null | undefined;

export type EffectivePaidItemInput = {
  id?: string | number | null;
  quantity?: number | string | null;
  unit_price?: number | string | null;
  line_total?: number | string | null;
};

export type EffectivePaidUnitResult = {
  listedUnitCny: number;
  effectiveUnitPaidCny: number;
  discountRatio: number;
  orderProductPaidNetCny: number;
  discountApplied: boolean;
};

export function resolveEffectivePaidUnitCny(input: {
  order: EffectivePaidOrderInput;
  items?: ReadonlyArray<EffectivePaidItemInput> | null;
  targetItem: EffectivePaidItemInput;
}): EffectivePaidUnitResult;

export function evaluateCostAgainstPaidUnit(input: {
  liveUnitCostCny: number | string | null | undefined;
  effectiveUnitPaidCny: number | string | null | undefined;
}): { allowed: boolean; code: null | "PROFIT_GUARD_INVALID_AMOUNT" | "COST_EXCEEDS_PAID_UNIT" };
