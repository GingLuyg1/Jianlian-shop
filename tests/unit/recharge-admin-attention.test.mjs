import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadPureTypeScript } from "../helpers/load-pure-typescript.mjs";

const { requiresRechargeAdminAttention } = loadPureTypeScript(
  new URL("../../lib/recharges/admin-attention.ts", import.meta.url)
);

const source = readFileSync(join(process.cwd(), "lib/recharges/admin-attention.ts"), "utf8");
const pageSource = readFileSync(join(process.cwd(), "components/admin/payments/AdminPaymentRecordsPage.tsx"), "utf8");

test("recharge admin attention excludes all routine expired orders (including stale-sweep summary) while keeping actionable exceptions", () => {
  assert.match(source, /ROUTINE_EXPIRY_SUMMARY/);
  assert.match(source, /充值订单已过期/);
  assert.match(source, /支付已超时自动过期/);
  assert.match(source, /if \(isClosedWithoutAdminAction\)/);
  assert.match(source, /!ROUTINE_EXPIRY_SUMMARY\.test\(summary\)/);

  const routineExpiredSummaries = [
    null,
    "",
    "充值订单已过期",
    "支付已过期",
    "已超时过期",
    "支付已超时自动过期",
    "充值已超时自动过期",
  ];
  for (const error_summary of routineExpiredSummaries) {
    assert.equal(
      requiresRechargeAdminAttention({ status: "expired", review_mode: "manual", exception_type: null, error_summary }),
      false,
      `routine expired manual recharge (${String(error_summary)}) must not flood manual review tab`
    );
    assert.equal(
      requiresRechargeAdminAttention({ status: "expired", review_mode: "provider", exception_type: null, error_summary }),
      false,
      `routine expired provider recharge (${String(error_summary)}) must not flood manual review tab`
    );
  }

  for (const status of ["submitted", "reviewing", "approved", "failed"]) {
    assert.equal(
      requiresRechargeAdminAttention({ status, review_mode: "manual", exception_type: null, error_summary: null }),
      true,
      `active review status ${status} must require admin attention`
    );
  }

  assert.equal(
    requiresRechargeAdminAttention({
      status: "expired",
      review_mode: "provider",
      exception_type: "provider_paid_local_unpaid",
      error_summary: "支付渠道在充值订单过期后确认付款，禁止自动入账，等待人工客服核对",
    }),
    true,
    "late-payment expired exception must remain visible in manual review"
  );

  for (const status of ["paid", "succeeded"]) {
    assert.equal(
      requiresRechargeAdminAttention({ status, review_mode: "manual", exception_type: "snpay_late_payment_manual_v1", error_summary: "充值订单已过期" }),
      false,
      `completed recharge (${status}) must not require admin attention`
    );
  }
});

test("RechargeReviewPanel replaces native browser prompt/confirm with AdminConfirmDialog and renders status guidance", () => {
  assert.match(pageSource, /data-testid="recharge-review-guidance"/);
  assert.match(pageSource, /暂无待人工审核的充值记录/);
  assert.doesNotMatch(pageSource, /window\.prompt\(/);
  assert.doesNotMatch(pageSource, /window\.confirm\(/);
});
