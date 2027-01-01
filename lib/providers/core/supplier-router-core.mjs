const AUTOMATIC_DELIVERY_TYPES = new Set([
  "automatic",
  "auto",
  "card",
  "account",
  "auto_delivery",
]);

const SUPPLIER_CAPABILITY_REGISTRY = Object.freeze({
  bitrefill: Object.freeze({
    catalog: true, availability: true, availabilityType: "boolean", fixedPackage: true, variableRange: "parse_only",
    // Production purchase/persistence code exists, but the literal release gate
    // remains closed. Preserve the established boolean purchase contract.
    purchase: false, orderLookup: "fixture_only", delivery: "fixture_only",
    reconciliation: "fixture_only", webhook: "signal_only", productionWiring: "release_gated",
  }),
  kuajingzy: Object.freeze({
    catalog: true, availability: true, availabilityType: "catalog_snapshot", fixedPackage: false, variableRange: false,
    purchase: true, orderLookup: true, delivery: true, reconciliation: true, webhook: false,
    productionWiring: "full_production",
  }),
  didipifa: Object.freeze({
    catalog: true, availability: true, availabilityType: "quantity", fixedPackage: false, variableRange: false,
    purchase: true, orderLookup: true, delivery: true, reconciliation: true, webhook: false,
    productionWiring: "full_production",
  }),
  xingxuan: Object.freeze({
    catalog: true, availability: true, availabilityType: "quantity", fixedPackage: false, variableRange: false,
    purchase: true, orderLookup: true, delivery: true, reconciliation: true, webhook: true,
    productionWiring: "full_production",
  }),
  xiamuid: Object.freeze({
    catalog: true, availability: true, availabilityType: "quantity", fixedPackage: false, variableRange: false,
    purchase: true, orderLookup: true, delivery: true, reconciliation: true, webhook: false,
    productionWiring: "full_production",
  }),
  tigeracc: Object.freeze({
    catalog: true, availability: true, availabilityType: "quantity", fixedPackage: false, variableRange: false,
    purchase: true, orderLookup: true, delivery: true, reconciliation: true, webhook: false,
    productionWiring: "full_production",
  }),
  fivemail: Object.freeze({
    catalog: true, availability: true, availabilityType: "quantity", fixedPackage: false, variableRange: false,
    purchase: true, orderLookup: true, delivery: true, reconciliation: false, webhook: false,
    productionWiring: "full_production",
  }),
  fivesim: Object.freeze({
    catalog: true, availability: true, availabilityType: "quantity", fixedPackage: false, variableRange: false,
    purchase: true, orderLookup: true, delivery: true, reconciliation: false, webhook: false,
    productionWiring: "full_production",
  }),
  esimaccess: Object.freeze({
    catalog: true, availability: true, availabilityType: "boolean", fixedPackage: true, variableRange: false,
    purchase: true, orderLookup: true, delivery: true, reconciliation: true, webhook: true,
    productionWiring: "full_production",
  }),
});

function isPlainRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function discoverSupplierProvider(supplierCode) {
  if (typeof supplierCode !== "string" || supplierCode !== supplierCode.trim()) {
    throw new Error("SUPPLIER_PROVIDER_CODE_INVALID");
  }
  const capabilities = SUPPLIER_CAPABILITY_REGISTRY[supplierCode];
  if (!capabilities) throw new Error("SUPPLIER_ROUTER_UNSUPPORTED_SUPPLIER");
  return { supplier: supplierCode, capabilities };
}

export function canSupplierAutoPurchase(supplierCode) {
  return discoverSupplierProvider(supplierCode).capabilities.purchase === true;
}

export function collectFrozenSupplierCodes(items) {
  if (!Array.isArray(items)) throw new Error("SUPPLIER_ROUTER_ITEMS_INVALID");
  const suppliers = new Set();
  for (const rawItem of items) {
    if (!isPlainRecord(rawItem)) throw new Error("SUPPLIER_ROUTER_ITEM_INVALID");
    if (!AUTOMATIC_DELIVERY_TYPES.has(String(rawItem.delivery_type))) continue;
    if (rawItem.delivery_status === "delivered") continue;

    const snapshot = isPlainRecord(rawItem.product_snapshot) ? rawItem.product_snapshot : null;
    if (!snapshot || !Object.prototype.hasOwnProperty.call(snapshot, "supplier_binding") || snapshot.supplier_binding === null) {
      continue;
    }

    const binding = snapshot.supplier_binding;
    if (
      !isPlainRecord(binding)
      || typeof binding.supplier !== "string"
      || !binding.supplier
      || binding.supplier !== binding.supplier.trim()
    ) {
      throw new Error("SUPPLIER_ROUTING_BINDING_INVALID");
    }

    suppliers.add(binding.supplier);
  }
  return Array.from(suppliers).sort();
}

export function resolveSupplierHandlers(supplierCodes, registry) {
  if (!Array.isArray(supplierCodes) || !isPlainRecord(registry)) {
    throw new Error("SUPPLIER_ROUTER_REGISTRY_INVALID");
  }
  return supplierCodes.map((supplierCode) => {
    const handler = registry[supplierCode];
    if (typeof handler !== "function") {
      throw new Error("SUPPLIER_ROUTER_UNSUPPORTED_SUPPLIER");
    }
    return handler;
  });
}

export function zeroSupplierSummary() {
  return { handled: 0, fulfilled: 0, failed: 0, uncertain: 0, needsInput: 0 };
}

export function addSupplierSummary(target, source) {
  target.handled += source.handled;
  target.fulfilled += source.fulfilled;
  target.failed += source.failed;
  target.uncertain += source.uncertain;
  target.needsInput += source.needsInput;
  if (source.lastErrorCode) {
    target.lastErrorCode = source.lastErrorCode;
  }
  return target;
}

export async function executeSupplierHandlers(handlers, invoke) {
  if (!Array.isArray(handlers) || typeof invoke !== "function") {
    throw new Error("SUPPLIER_ROUTER_EXECUTION_INVALID");
  }
  const summary = zeroSupplierSummary();
  for (const handler of handlers) {
    addSupplierSummary(summary, await invoke(handler));
  }
  return summary;
}
