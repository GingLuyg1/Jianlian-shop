import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("[5SIM-P1] procurement switch is strictly opt-in and fulfillment aborts before upstream purchase on DB error", () => {
  const clientSrc = read("lib/providers/fivesim/client.ts");
  assert.doesNotMatch(clientSrc, /FIVESIM_AUTO_PURCHASE_ENABLED\s*!==\s*"false"/);
  assert.match(clientSrc, /FIVESIM_AUTO_PURCHASE_ENABLED[\s\S]*===\s*"true"/);

  const fulfillmentSrc = read("lib/providers/fivesim/fulfillment.ts");
  assert.match(fulfillmentSrc, /existingActivationErr/);
  assert.match(fulfillmentSrc, /TEMP_PHONE_SCHEMA_UNAVAILABLE/);

  const checkoutSrc = read("app/api/temp-phone/checkout/route.ts");
  assert.match(checkoutSrc, /TEMP_PHONE_SCHEMA_UNAVAILABLE/);
  assert.match(checkoutSrc, /readBoundedJsonBody/);
});

test("[5SIM-P1] all temp-phone buyer routes sanitize activation output and ACL migration revokes authenticated direct SELECT", () => {
  const fulfillmentSrc = read("lib/providers/fivesim/fulfillment.ts");
  assert.match(fulfillmentSrc, /export function sanitizeTempPhoneActivationForClient/);
  // Ensure internal fields are never in the public select list
  const selectMatch = fulfillmentSrc.match(/TEMP_PHONE_PUBLIC_SELECT\s*=\s*"([^"]+)"/);
  assert.ok(selectMatch, "TEMP_PHONE_PUBLIC_SELECT must be exported");
  for (const forbidden of ["upstream_order_id", "upstream_cost_usd", "exchange_rate", "refund_transaction_no"]) {
    assert.ok(!selectMatch[1].includes(forbidden), `Public select must not include ${forbidden}`);
  }

  for (const rel of [
    "app/api/temp-phone/checkout/route.ts",
    "app/api/temp-phone/activations/route.ts",
    "app/api/temp-phone/activations/[id]/poll/route.ts",
    "app/api/temp-phone/activations/[id]/cancel/route.ts",
    "app/api/temp-phone/activations/[id]/finish/route.ts",
  ]) {
    const src = read(rel);
    assert.match(src, /sanitizeTempPhoneActivationForClient/, `${rel} must sanitize activation responses`);
  }

  const aclMigration = read("supabase/migrations/20261208235000_fivesim_temp_phone_acl_hardening.sql");
  assert.match(aclMigration, /revoke all on table public\.temp_phone_activations from public, anon, authenticated/i);
  assert.match(aclMigration, /grant all on table public\.temp_phone_activations to service_role/i);
});
