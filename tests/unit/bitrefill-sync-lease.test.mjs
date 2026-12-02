import test from "node:test";
import assert from "node:assert/strict";

import { createExclusiveTaskRunner } from "../../lib/providers/bitrefill/sync-lease.mjs";

test("overlapping Bitrefill sync work fails closed", async () => {
  const run = createExclusiveTaskRunner("BITREFILL_COST_SYNC_ALREADY_RUNNING");
  let release;
  const first = run(() => new Promise((resolve) => { release = resolve; }));
  await assert.rejects(
    run(async () => "second"),
    /BITREFILL_COST_SYNC_ALREADY_RUNNING/
  );
  release("first");
  assert.equal(await first, "first");
});

test("the exclusive lease is released after success and failure", async () => {
  const run = createExclusiveTaskRunner("BUSY");
  assert.equal(await run(async () => "ok"), "ok");
  await assert.rejects(run(async () => { throw new Error("boom"); }), /boom/);
  assert.equal(await run(async () => "recovered"), "recovered");
});
