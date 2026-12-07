const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const BITREFILL_MAX_ORDER_QUANTITY = 15;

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

function toNonNegativeInt(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0 || !Number.isInteger(num)) return null;
  return num;
}

export function isBitrefillMetadata(metadata, slug = "") {
  const slugLower = String(slug ?? "").trim().toLowerCase();
  if (slugLower.startsWith("bitrefill-")) return true;
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return false;
  const supplier = String(metadata.supplier ?? "").trim().toLowerCase();
  const providerKey = String(metadata.provider_key ?? "").trim().toLowerCase();
  if (supplier === "bitrefill" || providerKey === "bitrefill") return true;
  const binding = metadata.supplier_binding;
  if (binding && typeof binding === "object" && !Array.isArray(binding)) {
    const bindingSupplier = String(binding.supplier ?? binding.provider_key ?? "").trim().toLowerCase();
    if (bindingSupplier === "bitrefill") return true;
  }
  return false;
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

/**
 * Parses BITREFILL_DAILY_PURCHASE_LIMIT_UNITS from env.
 * Returns null when unset/disabled (0 or empty); throws if explicitly invalid.
 */
export function parseBitrefillDailyLimitUnits(env = process.env) {
  const raw = String(env?.BITREFILL_DAILY_PURCHASE_LIMIT_UNITS ?? "").trim();
  if (!raw || raw === "0") return null;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 0) {
    throw new Error("BITREFILL_DAILY_UNITS_LIMIT_INVALID");
  }
  return parsed;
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

export function evaluateBitrefillDailyUnitCap(input) {
  const dailyLimitUnits = input?.dailyLimitUnits == null ? null : Number(input.dailyLimitUnits);
  const purchasedUnits = toNonNegativeInt(input?.purchasedUnitsToday ?? 0);
  const orderUnits = toNonNegativeInt(input?.orderUnits ?? 0);

  if (purchasedUnits === null || orderUnits === null) {
    return {
      allowed: false,
      enforced: true,
      dailyLimitUnits: dailyLimitUnits ?? 0,
      purchasedUnitsToday: 0,
      projectedUnits: 0,
      remainingUnits: 0,
    };
  }

  if (dailyLimitUnits == null || !Number.isFinite(dailyLimitUnits) || dailyLimitUnits <= 0) {
    return {
      allowed: true,
      enforced: false,
      dailyLimitUnits: null,
      purchasedUnitsToday: purchasedUnits,
      projectedUnits: purchasedUnits + orderUnits,
      remainingUnits: null,
    };
  }

  const limitInt = toNonNegativeInt(dailyLimitUnits);
  if (limitInt === null || limitInt <= 0) {
    return {
      allowed: false,
      enforced: true,
      dailyLimitUnits: 0,
      purchasedUnitsToday: purchasedUnits,
      projectedUnits: purchasedUnits + orderUnits,
      remainingUnits: 0,
    };
  }

  const projectedUnits = purchasedUnits + orderUnits;
  const remainingUnits = Math.max(0, limitInt - purchasedUnits);
  return {
    allowed: projectedUnits <= limitInt,
    enforced: true,
    dailyLimitUnits: limitInt,
    purchasedUnitsToday: purchasedUnits,
    projectedUnits,
    remainingUnits,
  };
}
