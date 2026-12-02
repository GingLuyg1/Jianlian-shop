import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("Bitrefill dynamic pricing supports two-way repricing, ±15% circuit breaker, parent min price sync, and email summary", () => {
  const service = read("lib/providers/bitrefill/cost-sync-service.ts");
  assert.match(service, /PRICE_DRIFT_CIRCUIT_BREAKER/);
  assert.match(service, /maxPriceDriftPercent/);
  assert.match(service, /Math\.abs\(rawDriftPercent\) > maxPriceDriftPercent/);
  assert.match(service, /notifyBitrefillPriceSyncSummary/);
  assert.match(service, /affectedProductIds/);
  assert.match(service, /\.from\("products"\)/);
  assert.match(service, /Math\.min\(\.\.\.prices\)/);
  assert.match(service, /select\("id,product_id,sku_title,sku_code,price,status,updated_at,metadata"\)/);
  assert.match(service, /UPSTREAM_PRODUCT_DELISTED/);
  assert.match(service, /UPSTREAM_OUT_OF_STOCK/);
  assert.match(service, /QUOTE_STALE_AUTO_UNLISTED/);
  assert.match(service, /notifyBitrefillAvailabilityTransitions/);
  assert.match(service, /action: "unlisted"/);
  assert.match(service, /action: "relisted"/);
  assert.match(service, /scope === "failed"/);
  assert.doesNotMatch(service, /cost_price:/);

  const route = read("app/api/admin/suppliers/bitrefill/cost-sync/route.ts");
  assert.match(route, /hasValidBitrefillSyncBearer/);
  assert.match(route, /updateRetailPrice/);
  assert.match(route, /maxPriceDriftPercent/);

  const internalRoute = read("app/api/internal/bitrefill-cost-sync/route.ts");
  const syncAuth = read("lib/providers/bitrefill/sync-auth.mjs");
  assert.match(internalRoute, /hasValidBitrefillSyncBearer/);
  assert.match(syncAuth, /timingSafeEqual/);
  assert.match(syncAuth, /BITREFILL_COST_SYNC_SECRET/);
  assert.match(internalRoute, /syncBitrefillCostsAndRates/);
  assert.match(internalRoute, /scope/);

  const retryTimer = read("ops/systemd/jianlian-bitrefill-failed-sync.timer");
  const retryWorker = read("scripts/ops/bitrefill-failed-sync-worker.mjs");
  assert.match(retryTimer, /OnUnitActiveSec=7h/);
  assert.match(retryWorker, /scope", "failed"/);
  assert.doesNotMatch(retryWorker, /console\.log\([^\n]*(?:SECRET|Authorization)/);

  const ui = read("components/admin/suppliers/AdminSuppliersWorkspace.tsx");
  assert.match(ui, /一键联动调价/);
  assert.match(ui, /AdminConfirmDialog/);
  assert.doesNotMatch(ui, /window\.confirm/);

  // High-denomination SKUs must NOT be blocked by a hard $50 global order limit;
  // fulfillment should proceed whenever Bitrefill wallet balance is sufficient and hold for manual delivery otherwise.
  assert.doesNotMatch(service, /anomaly\s*=\s*"GLOBAL_LIMIT_EXCEEDED"/);
  const liveFulfillment = read("lib/providers/bitrefill/live-fulfillment.ts");
  assert.doesNotMatch(liveFulfillment, /BITREFILL_ORDER_COST_EXCEEDED/);
  assert.match(liveFulfillment, /BITREFILL_BALANCE_INSUFFICIENT/);
  assert.match(liveFulfillment, /manual_fallback:\s*true/);
});
