import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../..");

function read(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

test("uncertain-fulfillment-check hard-blocks force retry when provider_order_code exists", () => {
  const src = read("lib/providers/core/uncertain-fulfillment-check.ts");
  assert.match(src, /import "server-only";/);
  assert.match(src, /if \(providerOrderCode\)[\s\S]{0,220}canForceRetry = false;/);
  assert.match(src, /createDidipifaClient\(\)\.getBalance\(\)/);
  assert.match(src, /createTigeraccClient\(\)\.getBalance\(\)/);
  assert.match(src, /createXiamuidClient\(\)\.getBalance\(\)/);
  assert.match(src, /createXingxuanClient\(\)\.getBalance\(\)/);
  assert.match(src, /status !== "UNCERTAIN"/);
});

test("admin order route enforces permissions, confirmation, note, state checks, atomic unlock, and audit log", () => {
  const src = read("app/api/admin/orders/[orderId]/route.ts");
  assert.match(src, /body\?\.action === "check_uncertain_delivery"/);
  assert.match(src, /body\?\.action === "force_retry_uncertain_delivery"/);
  assert.match(src, /body\.confirm_upstream_unpaid !== true \|\| note\.length < 4/);
  assert.match(src, /UPSTREAM_ORDER_ALREADY_EXISTS/);
  assert.match(src, /\.eq\("status", "UNCERTAIN"\)\s*\.is\("provider_order_code", null\)/);
  assert.match(src, /ADMIN_FORCE_RETRY_UNLOCKED/);
  assert.match(src, /deliverDigitalOrder\(serviceClient, targetOrderId, "admin_force_retry"\)/);
  assert.match(src, /action: "force_retry_uncertain_delivery"/);
  assert.match(src, /"full", "partial", "processing"/);
  assert.match(src, /dispatchAgentWebhookForOrder/);
});

test("OrderFulfillmentPanel shows live check dialog with mandatory checkbox, note, and double-submit lock", () => {
  const src = read("components/admin/orders/OrderFulfillmentPanel.tsx");
  assert.match(src, /admin-order-force-retry-btn/);
  assert.match(src, /核对并强制重发/);
  assert.match(src, /check_uncertain_delivery/);
  assert.match(src, /force_retry_uncertain_delivery/);
  assert.match(src, /forceRetryLockRef/);
  assert.match(src, /confirm_upstream_unpaid: true/);
  assert.match(src, /!forceConfirmed \|\|\s*forceNote\.trim\(\)\.length < 4/);
});

test("one-shot Didipifa recovery script enforces dry-run default, expected balance, cost cap, atomic unlock, and canonical RPCs", () => {
  const src = read("scripts/ops/force-retry-verified-uncertain-didipifa.mjs");
  assert.match(src, /apply: argv\.includes\("--apply"\)/);
  assert.match(src, /BALANCE_MISMATCH/);
  assert.match(src, /DIDIPIFA_AUTO_PURCHASE_ENABLED/);
  assert.match(src, /status=eq\.UNCERTAIN&provider_order_code=is\.null/);
  assert.match(src, /claim_supplier_fulfillment/);
  assert.match(src, /record_supplier_fulfillment_outcome/);
  assert.match(src, /resolveEffectivePaidUnitCny/);
  assert.match(src, /upstreamStatus !== "completed"/);
  assert.match(src, /delivery_link_proxies/);
  assert.match(src, /cost cap exceeded/);
});
