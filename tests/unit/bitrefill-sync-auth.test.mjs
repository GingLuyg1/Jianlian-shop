import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { hasValidBitrefillSyncBearer } from "../../lib/providers/bitrefill/sync-auth.mjs";

const dedicated = "dedicated-bitrefill-secret-123456";
const legacy = "legacy-shared-cron-secret-123456";

test("dedicated Bitrefill secret disables shared cron credentials", () => {
  const env = { BITREFILL_COST_SYNC_SECRET: dedicated, INTERNAL_CRON_SECRET: legacy };
  assert.equal(hasValidBitrefillSyncBearer(`Bearer ${dedicated}`, env), true);
  assert.equal(hasValidBitrefillSyncBearer(`Bearer ${legacy}`, env), false);
});

test("legacy cron secret is accepted only during the compatibility transition", () => {
  const env = { INTERNAL_CRON_SECRET: legacy };
  assert.equal(hasValidBitrefillSyncBearer(`Bearer ${legacy}`, env), true);
  assert.equal(hasValidBitrefillSyncBearer("Bearer short", env), false);
});

test("malformed and oversized authorization values fail closed", () => {
  assert.equal(hasValidBitrefillSyncBearer(dedicated, { BITREFILL_COST_SYNC_SECRET: dedicated }), false);
  assert.equal(hasValidBitrefillSyncBearer(`Bearer ${"x".repeat(4097)}`, { BITREFILL_COST_SYNC_SECRET: dedicated }), false);
  assert.equal(hasValidBitrefillSyncBearer("Bearer one two", { BITREFILL_COST_SYNC_SECRET: dedicated }), false);
});

test("worker requires the dedicated secret and enforces the same length bounds", () => {
  const source = readFileSync(new URL("../../scripts/ops/bitrefill-failed-sync-worker.mjs", import.meta.url), "utf8");
  assert.match(source, /process\.env\.BITREFILL_COST_SYNC_SECRET/);
  assert.doesNotMatch(source, /process\.env\.(?:INTERNAL_CRON_SECRET|INTERNAL_JOB_SECRET|CRON_SECRET)/);
  assert.match(source, /secret\.length < 24/);
  assert.match(source, /secret\.length > 4096/);
});
