import { parseKuajingZyStockPolicy } from "../providers/core/supplier-stock-readiness.mjs";
import { getKuajingZyPurchaseGateState, KUAJINGZY_PURCHASE_RELEASE_ENABLED } from "../providers/kuajingzy/purchase-gate-state.mjs";
import { compareDajuDecimal, parseDajuProductBinding } from "../providers/daju/mapper.mjs";

export const SKU_ACTIVATION_REASON_LABELS = Object.freeze({
  SELLABLE_CAP_REQUIRED: "本站可售额度必须大于 0",
  SELLABLE_CAP_EXCEEDS_SUPPLIER_SNAPSHOT: "本站可售额度超过供应商快照",
  SUPPLIER_PURCHASE_DISABLED: "供应商采购能力未开放",
  ZERO_STOCK: "SKU 库存必须大于 0",
  NO_FULFILLMENT_SOURCE: "当前无可验证履约来源",
  SUPPLIER_BINDING_INCOMPLETE: "SKU 供应商绑定不完整",
  SUPPLIER_STOCK_UNVERIFIED: "供应商库存尚未完成可信同步",
  LOCAL_INVENTORY_EMPTY: "SKU 级本地数字库存为空",
  INVENTORY_REQUIRES_VERIFICATION: "库存仍处于待验证状态",
  READINESS_CHECK_FAILED: "履约 readiness 无法确认",
});

function record(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function positiveInteger(value) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0;
}

const CANONICAL_SUPPLIER_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;

export function validSupplierStockTimestamp(value) {
  return typeof value === "string"
    && CANONICAL_SUPPLIER_TIMESTAMP.test(value)
    && Number.isFinite(Date.parse(value));
}

export function getEffectiveSkuDeliveryType(product, sku) {
  return String(sku?.delivery_type || product?.delivery_type || "manual");
}

export function getEffectiveSkuDeliveryMode(product, sku) {
  const skuMeta = record(sku?.metadata);
  const skuMode = typeof skuMeta.delivery_mode === "string" ? skuMeta.delivery_mode.trim() : "";
  if (skuMode) return skuMode;
  const skuBase = typeof sku?.delivery_type === "string" && sku.delivery_type.trim() ? sku.delivery_type.trim() : "";
  if (skuBase) {
    if (skuBase === "automatic" && skuMeta.fulfillment_source === "local_inventory" && !skuMeta.supplier) {
      return "automatic_digital_inventory";
    }
    return skuBase;
  }
  const prodMeta = record(product?.metadata);
  const prodMode = typeof prodMeta.delivery_mode === "string" ? prodMeta.delivery_mode.trim() : "";
  if (prodMode) return prodMode;
  const prodBase = typeof product?.delivery_type === "string" && product.delivery_type.trim() ? product.delivery_type.trim() : "manual";
  if (prodBase === "automatic" && prodMeta.fulfillment_source === "local_inventory" && !prodMeta.supplier) {
    return "automatic_digital_inventory";
  }
  return prodBase;
}

export function isSupplierDeliverySku(product, sku) {
  return getEffectiveSkuDeliveryMode(product, sku) === "automatic";
}

export function isAutomaticSkuActivation(previousStatus, nextStatus, product, sku) {
  return previousStatus !== "active"
    && nextStatus === "active"
    && getEffectiveSkuDeliveryType(product, sku) === "automatic";
}

export function getSupplierStockEvidence(metadataValue) {
  const metadata = record(metadataValue);
  if (metadata.supplier === "kuajingzy") {
    const policy = parseKuajingZyStockPolicy(metadata);
    const snapshot = metadata.supplier_stock_snapshot;
    const at = metadata.supplier_stock_last_success_at;
    const timestamp = validSupplierStockTimestamp(at) ? Date.parse(at) : NaN;
    const fresh = Number.isFinite(timestamp) && timestamp <= Date.now() && Date.now()-timestamp <= 86400000;
    return {supplier_requested:metadata.fulfillment_source==='supplier',binding_complete:Boolean(policy),
      snapshot:Number.isSafeInteger(snapshot)&&snapshot>0?snapshot:null,
      sync_status:metadata.supplier_stock_sync_status??null,last_success_at:Number.isFinite(timestamp)?at:null,
      stale:metadata.supplier_stock_stale!==false||!fresh,
      ready:Boolean(policy)&&Number.isSafeInteger(snapshot)&&snapshot>0&&fresh
        &&metadata.supplier_stock_stale===false&&metadata.supplier_stock_sync_status==='synced'};
  }
  if (metadata.supplier === "didipifa") {
    const productId = String(metadata.supplier_product_id ?? "").trim();
    const maxCost = Number(metadata.supplier_max_unit_cost);
    const bindingComplete =
      metadata.fulfillment_source === "supplier"
      && /^[1-9]\d{0,11}$/.test(productId)
      && Number.isFinite(maxCost)
      && maxCost > 0
      && metadata.supplier_auto_purchase_enabled !== false;
    const snapshot = metadata.supplier_stock_snapshot;
    const snapshotValid = typeof snapshot === "number" && Number.isSafeInteger(snapshot) && snapshot > 0;
    const syncStatus = typeof metadata.supplier_stock_sync_status === "string" ? metadata.supplier_stock_sync_status : null;
    const lastSuccessAt = validSupplierStockTimestamp(metadata.supplier_stock_last_success_at)
      ? metadata.supplier_stock_last_success_at
      : null;
    const stale = metadata.supplier_stock_stale === true;
    return {
      supplier_requested: metadata.fulfillment_source === "supplier",
      binding_complete: bindingComplete,
      snapshot: snapshotValid ? snapshot : null,
      sync_status: syncStatus,
      last_success_at: lastSuccessAt,
      stale,
      ready: bindingComplete && snapshotValid && syncStatus === "synced" && Boolean(lastSuccessAt) && !stale,
    };
  }
  if (metadata.supplier === "xingxuan" || metadata.supplier === "xiamuid" || metadata.supplier === "tigeracc") {
    const productId = String(metadata.supplier_product_id ?? "").trim();
    const supplierSku = String(metadata.supplier_sku ?? metadata.supplier_sku_id ?? "").trim();
    const maxCost = Number(metadata.supplier_max_unit_cost);
    const bindingComplete =
      metadata.fulfillment_source === "supplier"
      && Boolean(productId)
      && Boolean(supplierSku)
      && Number.isFinite(maxCost)
      && maxCost > 0
      && metadata.supplier_auto_purchase_enabled !== false;
    const snapshot = metadata.supplier_stock_snapshot;
    const snapshotValid = typeof snapshot === "number" && Number.isSafeInteger(snapshot) && snapshot > 0;
    const syncStatus = typeof metadata.supplier_stock_sync_status === "string" ? metadata.supplier_stock_sync_status : null;
    const lastSuccessAt = validSupplierStockTimestamp(metadata.supplier_stock_last_success_at)
      ? metadata.supplier_stock_last_success_at
      : null;
    const stale = metadata.supplier_stock_stale === true;
    return {
      supplier_requested: metadata.fulfillment_source === "supplier",
      binding_complete: bindingComplete,
      snapshot: snapshotValid ? snapshot : null,
      sync_status: syncStatus,
      last_success_at: lastSuccessAt,
      stale,
      ready: bindingComplete && snapshotValid && syncStatus === "synced" && !stale,
    };
  }
  if (metadata.supplier === "bitrefill") {
    const productId = String(metadata.supplier_product_id ?? "").trim();
    const bindingComplete = Boolean(productId);
    const snapshot = metadata.supplier_stock_snapshot;
    const snapshotValid = typeof snapshot === "number" && Number.isSafeInteger(snapshot) && snapshot > 0;
    const syncStatus = typeof metadata.supplier_stock_sync_status === "string" ? metadata.supplier_stock_sync_status : null;
    const lastSuccessAt = validSupplierStockTimestamp(metadata.supplier_stock_last_success_at) ? metadata.supplier_stock_last_success_at : null;
    const stale = metadata.supplier_stock_stale === true;
    return {
      supplier_requested: metadata.fulfillment_source === "supplier",
      binding_complete: bindingComplete,
      snapshot: snapshotValid ? snapshot : null,
      sync_status: syncStatus,
      last_success_at: lastSuccessAt,
      stale,
      ready: bindingComplete && snapshotValid && syncStatus === "synced" && Boolean(lastSuccessAt) && !stale,
    };
  }
  // Legacy fallback preserved for SQL parity / historical SKU diagnostics only.
  const binding = parseDajuProductBinding(metadata);
  const supplierRequested = metadata.fulfillment_source === "supplier";
  const bindingComplete = Boolean(
    binding
    && binding.maxUnitCost !== null
    && compareDajuDecimal(binding.maxUnitCost, "0") === 1,
  );
  const snapshot = metadata.supplier_stock_snapshot;
  const snapshotValid = typeof snapshot === "number"
    && Number.isSafeInteger(snapshot)
    && snapshot > 0;
  const syncStatus = typeof metadata.supplier_stock_sync_status === "string"
    ? metadata.supplier_stock_sync_status
    : null;
  const lastSuccessAt = validSupplierStockTimestamp(metadata.supplier_stock_last_success_at)
    ? metadata.supplier_stock_last_success_at
    : null;
  const stale = metadata.supplier_stock_stale === true;
  const ready = bindingComplete
    && snapshotValid
    && syncStatus === "synced"
    && Boolean(lastSuccessAt)
    && !stale;

  return {
    supplier_requested: supplierRequested,
    binding_complete: bindingComplete,
    snapshot: snapshotValid ? snapshot : null,
    sync_status: syncStatus,
    last_success_at: lastSuccessAt,
    stale,
    ready,
  };
}

function resolvePurchaseContext(purchaseContext) {
  if (purchaseContext && Object.keys(purchaseContext).length > 0) return purchaseContext;
  if (typeof window === "undefined" && typeof process !== "undefined" && process?.env) {
    return {
      releaseGate: KUAJINGZY_PURCHASE_RELEASE_ENABLED,
      env: process.env,
    };
  }
  return {};
}

export function evaluateSkuActivationReadiness({ product, sku, localAvailableCount = 0, localInventoryError = false, purchaseContext } = {}) {
  const effectivePurchaseContext = resolvePurchaseContext(purchaseContext);
  const skuMetadata=record(sku?.metadata);
  const metadata=(skuMetadata.supplier??product?.metadata?.supplier)==='kuajingzy'
    ? {...Object.fromEntries(Object.entries(record(product?.metadata)).filter(([k])=>!k.startsWith("supplier_stock_")&&k!=="supplier_availability_snapshot")),...skuMetadata} : skuMetadata;
  const stock = positiveInteger(sku?.stock);
  const localCount = positiveInteger(localAvailableCount);
  const supplier = getSupplierStockEvidence(metadata);
  if (metadata.supplier==='kuajingzy') {
    // MODEL_C: website stock is a local sellable cap, never an upstream mirror.
    const reasons=[];
    if(stock<=0) reasons.push('SELLABLE_CAP_REQUIRED');
    if(!supplier.binding_complete) reasons.push('SUPPLIER_BINDING_INCOMPLETE');
    if(!supplier.ready) reasons.push('SUPPLIER_STOCK_UNVERIFIED');
    if(supplier.snapshot!==null && stock>supplier.snapshot) reasons.push('SELLABLE_CAP_EXCEEDS_SUPPLIER_SNAPSHOT');
    if(!getKuajingZyPurchaseGateState({...effectivePurchaseContext,binding:parseKuajingZyStockPolicy(metadata)}).ready) reasons.push('SUPPLIER_PURCHASE_DISABLED');
    if(localInventoryError) reasons.push('READINESS_CHECK_FAILED');
    return {ready:reasons.length===0,reasons,source:supplier.ready?'supplier':'none',stock,
      local_available_count:localCount,supplier,inventory_state:metadata.inventory_state??null};
  }
  const isBoundedSnapshotSupplier =
    metadata.supplier === "didipifa" || metadata.supplier === "xingxuan" || metadata.supplier === "xiamuid" || metadata.supplier === "tigeracc";
  const exactSupplierReady = supplier.ready && (
    isBoundedSnapshotSupplier
      ? stock > 0 && supplier.snapshot !== null && stock <= supplier.snapshot
      : supplier.snapshot === stock
  );
  const localInventoryReady = !supplier.supplier_requested && !localInventoryError && localCount > 0;
  const trustedSource = exactSupplierReady || localInventoryReady;
  const reasons = [];

  if (stock <= 0) reasons.push("ZERO_STOCK");
  if (localInventoryError) reasons.push("READINESS_CHECK_FAILED");

  if (supplier.supplier_requested) {
    if (!supplier.binding_complete) reasons.push("SUPPLIER_BINDING_INCOMPLETE");
    else if (!exactSupplierReady) reasons.push("SUPPLIER_STOCK_UNVERIFIED");
  } else if (!localInventoryReady) {
    reasons.push("LOCAL_INVENTORY_EMPTY");
  }

  if (!trustedSource) reasons.push("NO_FULFILLMENT_SOURCE");
  if (metadata.inventory_state === "requires_verification" && !trustedSource) {
    reasons.push("INVENTORY_REQUIRES_VERIFICATION");
  }

  return {
    ready: reasons.length === 0,
    reasons: [...new Set(reasons)],
    source: exactSupplierReady ? "supplier" : localInventoryReady ? "local_inventory" : "none",
    stock,
    local_available_count: localCount,
    supplier,
    inventory_state: typeof metadata.inventory_state === "string" ? metadata.inventory_state : null,
  };
}

export async function readSkuActivationReadiness(service, product, sku) {
  const productId = String(sku?.product_id || product?.id || "");
  const skuId = String(sku?.id || "");
  if (!productId || !skuId) {
    return evaluateSkuActivationReadiness({ product, sku, localAvailableCount: 0 });
  }

  const result = await service
    .from("digital_inventory")
    .select("id", { count: "exact", head: true })
    .eq("product_id", productId)
    .eq("sku_id", skuId)
    .eq("status", "available");
  if (result.error) {
    return evaluateSkuActivationReadiness({ product, sku, localAvailableCount: 0, localInventoryError: true });
  }
  return evaluateSkuActivationReadiness({ product, sku, localAvailableCount: result.count ?? 0 });
}

export function formatSkuActivationReasons(reasons) {
  return (Array.isArray(reasons) ? reasons : [])
    .map((reason) => SKU_ACTIVATION_REASON_LABELS[reason] ?? reason)
    .join("；");
}

export function summarizeSkuReadiness(skus, diagnosticRows = [], product = null) {
  const rows = Array.isArray(skus) ? skus : [];
  const diagnostics = new Map(
    (Array.isArray(diagnosticRows) ? diagnosticRows : []).map((row) => [String(row.sku_id), row]),
  );
  const readiness = rows.map((sku) => {
    const isAutomatic = getEffectiveSkuDeliveryType(product, sku) === "automatic";
    const raw = diagnostics.get(String(sku.id))?.activation_readiness
      ?? evaluateSkuActivationReadiness({ product, sku, localAvailableCount: 0 });
    return { isAutomatic, raw };
  });
  return {
    total: rows.length,
    active: rows.filter((row) => row.status === "active").length,
    draft: rows.filter((row) => row.status === "draft").length,
    zero_stock: rows.filter((row) => Number(row.stock ?? 0) <= 0).length,
    supplier_unbound: rows.filter((row) => isSupplierDeliverySku(product, row) && !getSupplierStockEvidence(row?.metadata).binding_complete).length,
    requires_verification: rows.filter((row) => record(row?.metadata).inventory_state === "requires_verification").length,
    local_inventory_available: readiness.filter((item) => item.raw.local_available_count > 0).length,
    no_verified_source: readiness.filter((item) => item.isAutomatic && item.raw.source === "none").length,
    activation_ready: readiness.filter((item) => !item.isAutomatic || item.raw.ready).length,
  };
}
