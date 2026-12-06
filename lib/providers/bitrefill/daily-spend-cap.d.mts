export const BITREFILL_DAILY_SPEND_COUNTED_STATUSES: readonly string[];

export function getBeijingDayStartIso(nowMs?: number): string;

export function parseBitrefillDailyLimitUsd(env?: Record<string, string | undefined>): number | null;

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
