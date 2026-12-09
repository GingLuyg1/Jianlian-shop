import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { extractMetadataCostCny } from "../../lib/admin/metadata-cost.mjs";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("[FINANCE-COST] prefers fresh supplier_last_synced_cost_cny over stale supplier_cost_cny while honoring manual admin override", () => {
  // Real Amazon JP 1000 JPY SKU metadata snapshot: stale supplier_cost_cny=45.01 (7.0 rate) vs fresh synced 42.61 (6.7 rate)
  const amazonJpSkuMeta = {
    supplier: "bitrefill",
    usd_cost: 6.36,
    usd_cny_rate: 6.7,
    supplier_cost: "6.43",
    supplier_cost_cny: "45.01",
    supplier_cost_currency: "USD",
    supplier_last_synced_usd_cost: 6.36,
    supplier_last_synced_cost_cny: 42.61,
    supplier_last_synced_rate: 6.7,
  };
  const extracted = extractMetadataCostCny(amazonJpSkuMeta, { fallbackUsdCnyRate: 7.2 });
  assert.equal(extracted?.costCny, 42.61);
  assert.equal(extracted?.source, "supplier_synced_cost");

  // Manual admin cost override still wins over synced cost
  const overridden = extractMetadataCostCny({ ...amazonJpSkuMeta, cost_price_cny: 41.5 }, { fallbackUsdCnyRate: 6.7 });
  assert.equal(overridden?.costCny, 41.5);
  assert.equal(overridden?.source, "metadata_cost");

  // If only USD cost + synced rate exist, uses synced rate (6.7) rather than stale 7.2 fallback
  const usdOnly = extractMetadataCostCny(
    { supplier_last_synced_usd_cost: 6.36, supplier_last_synced_rate: 6.7 },
    { fallbackUsdCnyRate: 7.2 }
  );
  assert.equal(usdOnly?.costCny, 42.612);

  // Legacy non-Bitrefill CNY supplier (e.g., Daju / Didipifa / Xingxuan) continues reading supplier_cost_cny
  const legacyCny = extractMetadataCostCny({ supplier_cost_cny: "5.20" });
  assert.equal(legacyCny?.costCny, 5.2);
  assert.equal(legacyCny?.source, "metadata_cost");
});

test("[FINANCE-RATE-LINKAGE] Bitrefill fulfillment, cost sync, and all admin finance/agent routes use live daily USDT rate and unified cost extractor", () => {
  const liveFulfillment = read("lib/providers/bitrefill/live-fulfillment.ts");
  assert.match(liveFulfillment, /resolveStorefrontUsdtRate/);
  assert.match(liveFulfillment, /await resolveLiveBitrefillUsdCnyRate\(service, env\)/);

  const costSync = read("lib/providers/bitrefill/cost-sync-service.ts");
  assert.match(costSync, /supplier_cost:\s*String\(/);
  assert.match(costSync, /supplier_cost_cny:\s*String\(/);

  for (const rel of [
    "app/api/admin/finance/summary/route.ts",
    "app/api/admin/finance/cost-data/route.ts",
    "app/api/admin/finance/product-cost/route.ts",
    "app/api/admin/agents/route.ts",
  ]) {
    const src = read(rel);
    assert.match(src, /extractMetadataCostCny/, `${rel} must use unified extractMetadataCostCny`);
  }

  const bitrefillAdmin = read("app/api/admin/suppliers/bitrefill/route.ts");
  assert.match(bitrefillAdmin, /resolveStorefrontUsdtRate/);
});
