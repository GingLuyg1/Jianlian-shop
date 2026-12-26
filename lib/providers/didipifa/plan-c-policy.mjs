/**
 * Plan C (方案 C) Primary/Backup Supplier Routing & Cost Circuit-Breaker Policy.
 *
 * Rules:
 * 1. Primary supplier (didipifa) in stock (stock > 0): use primary supplier, active.
 * 2. Primary supplier out of stock (stock <= 0):
 *    - If a backup supplier (kuajingzy) is configured AND live backup unit cost < SKU sale price
 *      AND backup stock > 0: auto-failover to backup supplier so the SKU stays purchasable.
 *    - If live backup unit cost >= SKU sale price: trigger COST CIRCUIT BREAKER (🛑 备源熔断)
 *      and mark SKU sold_out (never sell at a loss).
 *    - If no backup supplier or backup stock <= 0: mark SKU sold_out.
 * 3. When primary supplier restocks (stock > 0), automatically recover from backup back to primary.
 */

export const DEFAULT_DIDIPIFA_LOW_BALANCE_THRESHOLD_CNY = 20;

export function toPositiveNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function toNonNegativeInt(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
}

export function computeSafeMaxUnitCost(cost, salePrice, driftMultiplier = 1.15) {
  const c = toPositiveNumber(cost);
  const p = toPositiveNumber(salePrice);
  if (c === null) return null;
  const drifted = Number((c * driftMultiplier).toFixed(4));
  if (p === null) return drifted;
  const cap = Number(Math.max(0.01, p - 0.01).toFixed(4));
  return Number(Math.min(drifted, cap).toFixed(4));
}

export function evaluatePlanCFailover({
  salePrice,
  currentStatus,
  primaryGoodsId,
  primaryStock,
  primaryCost,
  backupSupplier,
  backupProductId,
  backupSku,
  backupStock,
  backupCost,
}) {
  const pStock = toNonNegativeInt(primaryStock);
  const pCost = toPositiveNumber(primaryCost);
  const sPrice = toPositiveNumber(salePrice);
  const bCost = toPositiveNumber(backupCost);
  const bStock = toNonNegativeInt(backupStock);
  const normalizedBackup = String(backupSupplier ?? "").trim().toLowerCase();
  // KuajingZY is retired; ignore legacy backup bindings pointing to it.
  const hasBackup = Boolean(normalizedBackup && normalizedBackup !== "kuajingzy" && backupProductId);
  const primaryCircuitBreakerTripped = Boolean(
    pCost !== null && sPrice !== null && pCost >= sPrice
  );
  const circuitBreakerTripped = Boolean(
    primaryCircuitBreakerTripped || (hasBackup && bCost !== null && sPrice !== null && bCost >= sPrice)
  );

  const lockedStatus = currentStatus === "inactive" || currentStatus === "draft";

  // 1. Primary in stock -> route to primary (didipifa) unless primary cost >= sale price
  if (pStock > 0 && !primaryCircuitBreakerTripped) {
    const maxCost = computeSafeMaxUnitCost(pCost, sPrice, 1.15);
    return {
      mode: "primary",
      activeSupplier: "didipifa",
      activeProductId: String(primaryGoodsId),
      activeSku: null,
      activeCost: pCost !== null ? String(pCost) : null,
      activeMaxUnitCost: maxCost !== null ? String(maxCost) : null,
      effectiveStock: pStock,
      nextStatus: lockedStatus ? currentStatus : "active",
      failoverActive: false,
      circuitBreakerTripped,
      reason: "PRIMARY_IN_STOCK",
    };
  }

  if (pStock > 0 && primaryCircuitBreakerTripped) {
    const maxCost = computeSafeMaxUnitCost(pCost, sPrice, 1.15);
    return {
      mode: "sold_out",
      activeSupplier: "didipifa",
      activeProductId: String(primaryGoodsId),
      activeSku: null,
      activeCost: String(pCost),
      activeMaxUnitCost: maxCost !== null ? String(maxCost) : null,
      effectiveStock: 0,
      nextStatus: lockedStatus ? currentStatus : "sold_out",
      failoverActive: false,
      circuitBreakerTripped: true,
      reason: "PRIMARY_COST_CIRCUIT_BREAKER",
    };
  }

  // 2. Primary out of stock -> evaluate Plan C backup + cost circuit breaker
  if (hasBackup && !circuitBreakerTripped && bCost !== null && sPrice !== null && bCost < sPrice && bStock > 0) {
    const maxBackupCost = computeSafeMaxUnitCost(bCost, sPrice, 1.05);
    return {
      mode: "backup_failover",
      activeSupplier: String(backupSupplier),
      activeProductId: String(backupProductId),
      activeSku: backupSku ?? null,
      activeCost: String(bCost),
      activeMaxUnitCost: maxBackupCost !== null ? String(maxBackupCost) : null,
      effectiveStock: bStock,
      nextStatus: lockedStatus ? currentStatus : "active",
      failoverActive: true,
      circuitBreakerTripped: false,
      reason: "FAILOVER_TO_BACKUP",
    };
  }

  // 3. Sold out (either circuit breaker tripped, no backup, or backup also out of stock)
  const maxCost = computeSafeMaxUnitCost(pCost, sPrice, 1.15);
  return {
    mode: "sold_out",
    activeSupplier: "didipifa",
    activeProductId: String(primaryGoodsId),
    activeSku: null,
    activeCost: pCost !== null ? String(pCost) : null,
    activeMaxUnitCost: maxCost !== null ? String(maxCost) : null,
    effectiveStock: 0,
    nextStatus: lockedStatus ? currentStatus : "sold_out",
    failoverActive: false,
    circuitBreakerTripped,
    reason: !hasBackup
      ? "SINGLE_SOURCE_OUT_OF_STOCK"
      : circuitBreakerTripped
        ? "BACKUP_COST_CIRCUIT_BREAKER"
        : "BACKUP_OUT_OF_STOCK",
  };
}

export function shouldTriggerLowBalanceAlert(balance, threshold = DEFAULT_DIDIPIFA_LOW_BALANCE_THRESHOLD_CNY) {
  const b = Number(balance);
  const t = Number(threshold);
  if (!Number.isFinite(b) || !Number.isFinite(t)) return false;
  return b < t;
}
