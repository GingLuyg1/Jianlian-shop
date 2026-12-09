/**
 * Unified CNY unit-cost extraction from product / SKU metadata.
 *
 * Priority order:
 * 1. Explicit admin manual override (`cost_price_cny`, `cost_price`)
 * 2. Fresh supplier daily-synced CNY cost (`supplier_last_synced_cost_cny`)
 * 3. Fresh supplier daily-synced USD cost × synced/fallback rate (`supplier_last_synced_usd_cost` / `usd_cost`)
 * 4. Legacy supplier CNY cost (`supplier_cost_cny`)
 * 5. Legacy supplier unit cost (`supplier_cost` / `supplier_unit_cost`), converting USD/USDT via synced or live fallback rate
 */

function toFiniteNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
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

  // 2. Fresh daily-synced CNY cost (Bitrefill / 5mail / etc.) beats stale supplier_cost_cny
  const syncedCny = toFiniteNumber(meta.supplier_last_synced_cost_cny);
  if (isValid(syncedCny)) {
    return { costCny: Number(syncedCny.toFixed(4)), source: "supplier_synced_cost" };
  }

  // 3. Fresh daily-synced USD cost converted at synced/live rate
  const syncedUsd = toFiniteNumber(meta.supplier_last_synced_usd_cost) ?? toFiniteNumber(meta.usd_cost);
  if (isValid(syncedUsd)) {
    const rate = resolveMetadataUsdRate(meta, options.fallbackUsdCnyRate);
    return {
      costCny: Number((syncedUsd * rate).toFixed(4)),
      source: "supplier_synced_usd_cost",
    };
  }

  // 4. Legacy CNY supplier cost (Daju / Didipifa / Xingxuan / manual supplier binding)
  const legacyCny = toFiniteNumber(meta.supplier_cost_cny);
  if (isValid(legacyCny)) {
    return { costCny: Number(legacyCny.toFixed(4)), source: "metadata_cost" };
  }

  // 5. Legacy supplier unit cost with currency conversion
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
