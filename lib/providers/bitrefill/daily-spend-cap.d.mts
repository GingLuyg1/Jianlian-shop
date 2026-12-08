export const BITREFILL_MAX_ORDER_QUANTITY: number;
export const BITREFILL_DAILY_SPEND_COUNTED_STATUSES: readonly string[];

export function isBitrefillMetadata(
  metadata: Record<string, unknown> | null | undefined,
  slug?: string | null
): boolean;

export function getBeijingDayStartIso(nowMs?: number): string;

export function parseBitrefillDailyLimitUsd(env?: Record<string, string | undefined>): number | null;

export function parseBitrefillDailyLimitUnits(env?: Record<string, string | undefined>): number | null;

export function evaluateBitrefillDailySpendCap(input: {
  dailyLimitUsd: number | null;
  spentTodayUsd: number;
  orderUsdCost: number;
}): {
  allowed: boolean;
  enforced: boolean;
  dailyLimitUsd: number | null;
  spentTodayUsd: number;
  projectedUsd: number;
  remainingUsd: number | null;
};

export function evaluateBitrefillDailyUnitCap(input: {
  dailyLimitUnits: number | null;
  purchasedUnitsToday: number;
  orderUnits: number;
}): {
  allowed: boolean;
  enforced: boolean;
  dailyLimitUnits: number | null;
  purchasedUnitsToday: number;
  projectedUnits: number;
  remainingUnits: number | null;
};
