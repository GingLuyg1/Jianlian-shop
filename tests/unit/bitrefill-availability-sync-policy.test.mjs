import test from "node:test";
import assert from "node:assert/strict";

import {
  BITREFILL_FAILED_RETRY_INTERVAL_MS,
  buildBitrefillFailureMetadata,
  buildBitrefillSuccessMetadata,
  clearBitrefillAutoUnlisted,
  isBitrefillFailedRetryDue,
  markBitrefillAutoUnlisted,
} from "../../lib/providers/bitrefill/availability-sync-policy.mjs";

const now = Date.parse("2026-11-30T12:00:00.000Z");

test("transient quote failure stays listed until the third consecutive failure", () => {
  const first = buildBitrefillFailureMetadata({}, { nowMs: now, errorCode: "UPSTREAM_UNAVAILABLE", availability: "unknown" });
  assert.equal(first.failureCount, 1);
  assert.equal(first.shouldUnlist, false);
  assert.equal(first.metadata.supplier_quote_stale, false);
  const second = buildBitrefillFailureMetadata(first.metadata, { nowMs: now + BITREFILL_FAILED_RETRY_INTERVAL_MS, errorCode: "UPSTREAM_UNAVAILABLE", availability: "unknown" });
  assert.equal(second.failureCount, 2);
  assert.equal(second.shouldUnlist, false);
  const third = buildBitrefillFailureMetadata(second.metadata, { nowMs: now + BITREFILL_FAILED_RETRY_INTERVAL_MS * 2, errorCode: "UPSTREAM_UNAVAILABLE", availability: "unknown" });
  assert.equal(third.failureCount, 3);
  assert.equal(third.shouldUnlist, true);
  assert.equal(third.metadata.supplier_quote_stale, true);
});

test("confirmed out of stock, delisted product and removed package unlist immediately", () => {
  for (const availability of ["out_of_stock", "delisted", "package_unavailable"]) {
    const result = buildBitrefillFailureMetadata({}, { nowMs: now, errorCode: availability, availability });
    assert.equal(result.immediateUnlist, true);
    assert.equal(result.shouldUnlist, true);
    assert.equal(result.metadata.supplier_quantity_known, false);
    assert.equal(result.metadata.supplier_stock_snapshot, null);
  }
});

test("failed-only retry becomes due after seven hours and success clears stale state", () => {
  const failed = buildBitrefillFailureMetadata({}, { nowMs: now, errorCode: "UPSTREAM_UNAVAILABLE", availability: "unknown" });
  assert.equal(isBitrefillFailedRetryDue(failed.metadata, now + BITREFILL_FAILED_RETRY_INTERVAL_MS - 1), false);
  assert.equal(isBitrefillFailedRetryDue(failed.metadata, now + BITREFILL_FAILED_RETRY_INTERVAL_MS), true);
  const success = buildBitrefillSuccessMetadata(failed.metadata, { nowMs: now + BITREFILL_FAILED_RETRY_INTERVAL_MS });
  assert.equal(success.supplier_quote_consecutive_failures, 0);
  assert.equal(success.supplier_quote_stale, false);
  assert.equal(success.supplier_stock_stale, false);
  assert.equal(success.supplier_quantity_known, false);
});

test("only sync-owned unlisting markers are reversible", () => {
  const suspended = markBitrefillAutoUnlisted({ operator_note: "keep" }, "OUT_OF_STOCK", "active", now);
  assert.equal(suspended.supplier_auto_unlisted_by, "bitrefill_sync");
  const restored = clearBitrefillAutoUnlisted(suspended);
  assert.equal(restored.operator_note, "keep");
  assert.equal("supplier_auto_unlisted_by" in restored, false);
});
