import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  ceilDiv,
  decimalString,
  decimalToRawAmount,
  decimalToScaled,
  getChainUserPaymentAction,
  isUniqueViolation,
  normalizeDecimal,
  pow10,
  rawToDecimal,
  scaledToDecimal,
  scaledToFixedDecimal,
} from "../../lib/payments/chain-decimal.mjs";

const root = process.cwd();

test("Shared chain BigInt decimal math preserves exact precision without float drift", () => {
  assert.equal(pow10(6), 1_000_000n);
  assert.equal(pow10(18), 1_000_000_000_000_000_000n);
  assert.equal(ceilDiv(10n, 3n), 4n);
  assert.equal(ceilDiv(9n, 3n), 3n);

  assert.equal(decimalString("00012.3400"), "12.34");
  assert.equal(decimalString("000.000"), "0");
  assert.equal(decimalString("invalid"), "0");

  assert.equal(decimalToScaled("12.3456", 4), 123456n);
  assert.equal(scaledToDecimal(123400n, 4), "12.34");
  assert.equal(scaledToFixedDecimal(123400n, 4), "12.3400");

  assert.equal(normalizeDecimal("1.23451", 4, "truncate"), "1.2345");
  assert.equal(normalizeDecimal("1.23451", 4, "ceil"), "1.2346");
  assert.equal(normalizeDecimal("1.23450", 4, "ceil"), "1.2345");

  assert.equal(decimalToRawAmount("1.5", 18), 1_500_000_000_000_000_000n);
  assert.equal(rawToDecimal(1_500_000_000_000_000_000n, 18), "1.5");
  assert.equal(decimalToRawAmount("10.1234", 6), 10_123_400n);
  assert.equal(rawToDecimal(10_123_400n, 6), "10.1234");

  assert.equal(isUniqueViolation({ code: "23505" }), true);
  assert.equal(isUniqueViolation({ code: "42501" }), false);
  assert.equal(isUniqueViolation(null), false);
});

test("Shared getChainUserPaymentAction state machine is identical for BEP20 & TRC20", () => {
  const now = Date.parse("2026-12-17T14:00:00.000Z");
  const future = "2026-12-17T14:15:00.000Z";
  const past = "2026-12-17T13:45:00.000Z";

  assert.equal(getChainUserPaymentAction({ status: "paid", expires_at: past }, now), "paid");
  assert.equal(
    getChainUserPaymentAction({ status: "manual_review", expires_at: past, manual_review_decision: "rejected" }, now),
    "rejected"
  );
  assert.equal(getChainUserPaymentAction({ status: "expired", expires_at: past }, now), "closed");
  for (const st of ["manual_review", "confirming", "verified", "completing", "payment_failed", "underpaid"]) {
    assert.equal(getChainUserPaymentAction({ status: st, expires_at: past }, now), "view_status");
  }
  assert.equal(getChainUserPaymentAction({ status: "waiting_payment", expires_at: past }, now), "renew_payment_session");
  assert.equal(getChainUserPaymentAction({ status: "waiting_payment", expires_at: future }, now), "continue_active_payment");
});

test("Source contract: BEP20 & TRC20 both delegate shared state/SQL/math to chain-payment-shared & chain-decimal", () => {
  const bep20 = fs.readFileSync(path.join(root, "lib/payments/bep20-chain-service.ts"), "utf8");
  const trc20 = fs.readFileSync(path.join(root, "lib/payments/trc20-chain-service.ts"), "utf8");
  const shared = fs.readFileSync(path.join(root, "lib/payments/chain-payment-shared.ts"), "utf8");

  assert.ok(shared.includes('import "server-only"'), "shared service must remain server-only");
  for (const [label, src] of [["BEP20", bep20], ["TRC20", trc20]]) {
    assert.ok(src.includes('@/lib/payments/chain-decimal.mjs'), `${label} must import shared chain-decimal`);
    assert.ok(src.includes('@/lib/payments/chain-payment-shared'), `${label} must import shared chain-payment-shared`);
    assert.ok(src.includes("ensureChainPaymentSessionRecord("), `${label} must reuse ensureChainPaymentSessionRecord`);
    assert.ok(src.includes("ensureChainOrderPaymentRecord("), `${label} must reuse ensureChainOrderPaymentRecord`);
    assert.ok(src.includes("prepareChainPaymentCompletion("), `${label} must reuse prepareChainPaymentCompletion`);
    assert.ok(src.includes("finishChainPaymentCompletion("), `${label} must reuse finishChainPaymentCompletion`);
    assert.ok(src.includes("getChainUserPaymentAction("), `${label} must reuse getChainUserPaymentAction`);
  }
});
