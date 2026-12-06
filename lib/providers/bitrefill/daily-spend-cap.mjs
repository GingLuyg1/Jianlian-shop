const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const BITREFILL_DAILY_SPEND_COUNTED_STATUSES = Object.freeze([
  "SUBMITTING",
  "UNCERTAIN",
  "EXTERNAL_CREATED",
  "RECONCILING",
  "SUCCEEDED",
]);

function toCents(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100);
}

/**
 * Returns the UTC ISO timestamp corresponding to 00:00:00 Asia/Shanghai (UTC+8)
 * for the given instant.
 */
export function getBeijingDayStartIso(nowMs = Date.now()) {
  const safeNow = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const shifted = safeNow + BEIJING_OFFSET_MS;
  const startOfDayShifted = Math.floor(shifted / DAY_MS) * DAY_MS;
  return new Date(startOfDayShifted - BEIJING_OFFSET_MS).toISOString();
}

/**
 * Parses BITREFILL_DAILY_PURCHASE_LIMIT_USD from env.
 * Returns null when unset/disabled (0 or empty); throws if explicitly invalid.
 */
export function parseBitrefillDailyLimitUsd(env = process.env) {
  const raw = String(env?.BITREFILL_DAILY_PURCHASE_LIMIT_USD ?? "").trim();
  if (!raw || raw === "0") return null;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error("BITREFILL_DAILY_LIMIT_INVALID");
  }
  return Number(parsed.toFixed(2));
}

export function evaluateBitrefillDailySpendCap(input) {
  const dailyLimitUsd = input?.dailyLimitUsd == null ? null : Number(input.dailyLimitUsd);
  const spentCents = toCents(input?.spentTodayUsd ?? 0);
  const orderCents = toCents(input?.orderUsdCost ?? 0);

  if (spentCents === null || orderCents === null) {
    return {
      allowed: false,
      enforced: true,
      dailyLimitUsd: dailyLimitUsd ?? 0,
      spentTodayUsd: 0,
      projectedUsd: 0,
      remainingUsd: 0,
    };
  }

  if (dailyLimitUsd == null || !Number.isFinite(dailyLimitUsd) || dailyLimitUsd <= 0) {
    return {
      allowed: true,
      enforced: false,
      dailyLimitUsd: null,
      spentTodayUsd: Number((spentCents / 100).toFixed(2)),
      projectedUsd: Number(((spentCents + orderCents) / 100).toFixed(2)),
      remainingUsd: null,
    };
  }

  const limitCents = toCents(dailyLimitUsd);
  if (limitCents === null || limitCents <= 0) {
    return {
      allowed: false,
      enforced: true,
      dailyLimitUsd: 0,
      spentTodayUsd: Number((spentCents / 100).toFixed(2)),
      projectedUsd: Number(((spentCents + orderCents) / 100).toFixed(2)),
      remainingUsd: 0,
    };
  }

  const projectedCents = spentCents + orderCents;
  const remainingCents = Math.max(0, limitCents - spentCents);
  return {
    allowed: projectedCents <= limitCents,
    enforced: true,
    dailyLimitUsd: Number((limitCents / 100).toFixed(2)),
    spentTodayUsd: Number((spentCents / 100).toFixed(2)),
    projectedUsd: Number((projectedCents / 100).toFixed(2)),
    remainingUsd: Number((remainingCents / 100).toFixed(2)),
  };
}
