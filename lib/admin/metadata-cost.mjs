/**
 * Unified CNY unit-cost extraction & effective-time versioning from product / SKU metadata.
 *
 * Priority order:
 * 1. Versioned manual cost history (`cost_history`) matched by order item timestamp
 * 2. Explicit admin manual override (`cost_price_cny`, `cost_price`) when no versioned history exists
 * 3. Fresh supplier daily-synced CNY cost (`supplier_last_synced_cost_cny`)
 * 4. Fresh supplier daily-synced USD cost × synced/fallback rate (`supplier_last_synced_usd_cost` / `usd_cost`)
 * 5. Legacy supplier CNY cost (`supplier_cost_cny`)
 * 6. Legacy supplier unit cost (`supplier_cost` / `supplier_unit_cost`), converting USD/USDT via synced or live fallback rate
 */

export const COST_HISTORY_EPOCH_ISO = "1970-01-01T00:00:00.000Z";
const MAX_COST_HISTORY_ENTRIES = 50;

function toFiniteNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toIsoStringOrNull(value) {
  if (typeof value !== "string" && !(value instanceof Date)) return null;
  const ms = value instanceof Date ? value.getTime() : Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

function resolveMetadataUsdRate(meta, fallbackUsdCnyRate) {
  const syncedRate =
    toFiniteNumber(meta.supplier_last_synced_rate) ??
    toFiniteNumber(meta.usd_cny_rate);
  if (syncedRate !== null && syncedRate >= 5 && syncedRate <= 12) {
    return syncedRate;
  }
  const fb = toFiniteNumber(fallbackUsdCnyRate);
  if (fb !== null && fb >= 5 && fb <= 12) {
    return fb;
  }
  return 6.7;
}

function extractSupplierFallbackCostCny(meta, options = {}) {
  const allowZero = options.allowZero === true;
  const isValid = (n) => n !== null && (allowZero ? n >= 0 : n > 0);

  // Fresh daily-synced CNY cost (Bitrefill / 5mail / etc.) beats stale supplier_cost_cny
  const syncedCny = toFiniteNumber(meta.supplier_last_synced_cost_cny);
  if (isValid(syncedCny)) {
    return { costCny: Number(syncedCny.toFixed(4)), source: "supplier_synced_cost" };
  }

  // Fresh daily-synced USD cost converted at synced/live rate
  const syncedUsd = toFiniteNumber(meta.supplier_last_synced_usd_cost) ?? toFiniteNumber(meta.usd_cost);
  if (isValid(syncedUsd)) {
    const rate = resolveMetadataUsdRate(meta, options.fallbackUsdCnyRate);
    return {
      costCny: Number((syncedUsd * rate).toFixed(4)),
      source: "supplier_synced_usd_cost",
    };
  }

  // Legacy CNY supplier cost (Daju / Didipifa / Xingxuan / manual supplier binding)
  const legacyCny = toFiniteNumber(meta.supplier_cost_cny);
  if (isValid(legacyCny)) {
    return { costCny: Number(legacyCny.toFixed(4)), source: "metadata_cost" };
  }

  // Legacy supplier unit cost with currency conversion
  const supplierCost = toFiniteNumber(meta.supplier_cost) ?? toFiniteNumber(meta.supplier_unit_cost);
  if (isValid(supplierCost)) {
    const currency = String(meta.supplier_cost_currency ?? meta.supplier_currency ?? "CNY")
      .trim()
      .toUpperCase();
    const rate = resolveMetadataUsdRate(meta, options.fallbackUsdCnyRate);
    const costCny = currency === "USD" || currency === "USDT" ? supplierCost * rate : supplierCost;
    return { costCny: Number(costCny.toFixed(4)), source: "supplier_sku_cost" };
  }

  return null;
}

/**
 * Normalize and sort `metadata.cost_history` ascending by `effective_from`.
 * @param {unknown} rawHistory
 * @returns {Array<{ cost_cny: number | null; effective_from: string; mode?: string; updated_by?: string | null }>}
 */
export function normalizeCostHistory(rawHistory) {
  let list = rawHistory;
  if (typeof list === "string") {
    try {
      list = JSON.parse(list);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list) || list.length === 0) return [];

  const dedupByMs = new Map();
  for (const item of list) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rec = /** @type {Record<string, unknown>} */ (item);
    const iso = toIsoStringOrNull(rec.effective_from ?? rec.effectiveFrom);
    if (!iso) continue;
    const rawCost = rec.cost_cny !== undefined ? rec.cost_cny : rec.costCny;
    let costCny = null;
    if (rawCost !== null && rawCost !== undefined && rawCost !== "") {
      const n = toFiniteNumber(rawCost);
      if (n === null || n < 0) continue;
      costCny = Number(n.toFixed(4));
    }
    const ms = Date.parse(iso);
    const mode = typeof rec.mode === "string" && rec.mode.trim() ? rec.mode.trim() : undefined;
    const updatedBy =
      typeof rec.updated_by === "string" && rec.updated_by.trim()
        ? rec.updated_by.trim().slice(0, 120)
        : typeof rec.updatedBy === "string" && rec.updatedBy.trim()
          ? rec.updatedBy.trim().slice(0, 120)
          : undefined;
    dedupByMs.set(ms, {
      cost_cny: costCny,
      effective_from: iso,
      ...(mode ? { mode } : {}),
      ...(updatedBy ? { updated_by: updatedBy } : {}),
    });
  }

  return Array.from(dedupByMs.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, entry]) => entry);
}

/**
 * Resolve unit cost from a normalized `cost_history` timeline at a specific order timestamp.
 * Returns `null` when the history explicitly records no cost for that period (or order predates first version).
 *
 * @param {unknown} rawHistory
 * @param {string | Date | null | undefined} atTime
 * @param {{ allowZero?: boolean }} [options]
 * @returns {{ matched: boolean; cost: { costCny: number; source: string } | null }}
 */
export function resolveCostFromHistoryAtTime(rawHistory, atTime, options = {}) {
  const history = normalizeCostHistory(rawHistory);
  if (history.length === 0) {
    return { matched: false, cost: null };
  }

  const allowZero = options.allowZero === true;
  const isValid = (n) => n !== null && (allowZero ? n >= 0 : n > 0);
  const atIso = toIsoStringOrNull(atTime);
  const targetMs = atIso ? Date.parse(atIso) : Number.POSITIVE_INFINITY;

  let activeEntry = null;
  for (const entry of history) {
    const entryMs = Date.parse(entry.effective_from);
    if (entryMs <= targetMs) {
      activeEntry = entry;
    } else {
      break;
    }
  }

  if (!activeEntry) {
    // Order predates the first versioned cost entry; do not leak future cost backward.
    return { matched: true, cost: null };
  }

  if (isValid(activeEntry.cost_cny)) {
    return {
      matched: true,
      cost: {
        costCny: Number(/** @type {number} */ (activeEntry.cost_cny).toFixed(4)),
        source: "metadata_cost_history",
      },
    };
  }

  return { matched: true, cost: null };
}

/**
 * @param {unknown} metadata
 * @param {{ fallbackUsdCnyRate?: number | null; allowZero?: boolean }} [options]
 * @returns {{ costCny: number; source: string } | null}
 */
export function extractMetadataCostCny(metadata, options = {}) {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  const meta = /** @type {Record<string, unknown>} */ (metadata);
  const allowZero = options.allowZero === true;
  const isValid = (n) => n !== null && (allowZero ? n >= 0 : n > 0);

  // 1. Admin manual cost override always wins
  const manualOverride = toFiniteNumber(meta.cost_price_cny) ?? toFiniteNumber(meta.cost_price);
  if (isValid(manualOverride)) {
    return { costCny: Number(manualOverride.toFixed(4)), source: "metadata_cost" };
  }

  return extractSupplierFallbackCostCny(meta, options);
}

/**
 * Extract effective CNY unit cost at a specific order timestamp.
 * Uses `metadata.cost_history` when present so historical orders keep their original cost
 * after an admin changes unit cost for future orders.
 *
 * @param {unknown} metadata
 * @param {string | Date | null | undefined} atTime
 * @param {{ fallbackUsdCnyRate?: number | null; allowZero?: boolean }} [options]
 * @returns {{ costCny: number; source: string } | null}
 */
export function extractMetadataCostCnyAtTime(metadata, atTime, options = {}) {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  const meta = /** @type {Record<string, unknown>} */ (metadata);

  const historyResult = resolveCostFromHistoryAtTime(meta.cost_history, atTime, options);
  if (historyResult.matched) {
    if (historyResult.cost) {
      return historyResult.cost;
    }
    // Historical period had no manual cost: fall back only to supplier baseline (never future manual cost).
    return extractSupplierFallbackCostCny(meta, options);
  }

  return extractMetadataCostCny(meta, options);
}

/**
 * Apply a cost update to product/SKU metadata with effective-time history tracking.
 *
 * - `effectiveMode = "future_only"`: freezes previous effective cost for all orders before `effectiveFrom`,
 *   and applies `nextCostCny` to orders at/after `effectiveFrom`.
 * - `effectiveMode = "retroactive"`: resets history so `nextCostCny` applies to both historical and future orders
 *   (intended for initial backfill of unconfigured cost or correcting typos).
 * - `effectiveMode = "auto"` (default): uses `"retroactive"` when previous cost was unconfigured (`null`),
 *   and `"future_only"` when replacing an existing cost.
 *
 * @param {unknown} metadata
 * @param {number | null} nextCostCny
 * @param {{
 *   effectiveMode?: "auto" | "future_only" | "retroactive";
 *   effectiveFrom?: string | Date | null;
 *   updatedBy?: string | null;
 *   fallbackUsdCnyRate?: number | null;
 * }} [options]
 * @returns {Record<string, unknown>}
 */
export function applyVersionedCostToMetadata(metadata, nextCostCny, options = {}) {
  const next =
    metadata && typeof metadata === "object" && !Array.isArray(metadata)
      ? { /** @type {Record<string, unknown>} */ ...metadata }
      : {};

  const normalizedNextCost =
    nextCostCny === null || nextCostCny === undefined
      ? null
      : Number(Number(nextCostCny).toFixed(4));

  const previousEffective = extractMetadataCostCny(next, {
    allowZero: true,
    fallbackUsdCnyRate: options.fallbackUsdCnyRate,
  });
  const previousCost = previousEffective ? previousEffective.costCny : null;

  const requestedMode = options.effectiveMode ?? "auto";
  const resolvedMode =
    requestedMode === "retroactive"
      ? "retroactive"
      : requestedMode === "future_only"
        ? "future_only"
        : previousCost === null
          ? "retroactive"
          : "future_only";

  const updatedBy =
    typeof options.updatedBy === "string" && options.updatedBy.trim()
      ? options.updatedBy.trim().slice(0, 120)
      : undefined;

  if (normalizedNextCost === null) {
    delete next.cost_price;
    delete next.cost_price_cny;
  } else {
    next.cost_price = normalizedNextCost;
    next.cost_price_cny = normalizedNextCost;
  }

  if (resolvedMode === "retroactive") {
    if (normalizedNextCost === null) {
      delete next.cost_history;
    } else {
      next.cost_history = [
        {
          cost_cny: normalizedNextCost,
          effective_from: COST_HISTORY_EPOCH_ISO,
          mode: "retroactive",
          ...(updatedBy ? { updated_by: updatedBy } : {}),
        },
      ];
    }
    return next;
  }

  // future_only: preserve historical cost for earlier orders and append a new effective version
  const effectiveFromIso = toIsoStringOrNull(options.effectiveFrom) ?? new Date().toISOString();
  const effectiveMs = Date.parse(effectiveFromIso);

  let history = normalizeCostHistory(next.cost_history);
  if (history.length === 0) {
    history = [
      {
        cost_cny: previousCost,
        effective_from: COST_HISTORY_EPOCH_ISO,
        mode: "baseline",
      },
    ];
  }

  // Remove any entries at or after effectiveMs (handles same-timestamp edits cleanly)
  const earlierEntries = history.filter((entry) => Date.parse(entry.effective_from) < effectiveMs);
  const lastEarlier = earlierEntries.length > 0 ? earlierEntries[earlierEntries.length - 1] : null;

  if (!lastEarlier || lastEarlier.cost_cny !== normalizedNextCost) {
    earlierEntries.push({
      cost_cny: normalizedNextCost,
      effective_from: effectiveFromIso,
      mode: "future_only",
      ...(updatedBy ? { updated_by: updatedBy } : {}),
    });
  }

  if (earlierEntries.length > MAX_COST_HISTORY_ENTRIES) {
    // Always retain the earliest baseline + the latest N-1 changes
    next.cost_history = [
      earlierEntries[0],
      ...earlierEntries.slice(-(MAX_COST_HISTORY_ENTRIES - 1)),
    ];
  } else {
    next.cost_history = earlierEntries;
  }

  return next;
}
