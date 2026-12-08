import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadPureTypeScript } from "../helpers/load-pure-typescript.mjs";

import {
  countLatestReconciliationExceptions,
  DASHBOARD_PAYMENT_RECONCILIATIONS_DEDUPED_SELECT,
} from "../../lib/admin/dashboard-payment-schema.mjs";
const {
  STALE_EXPIRY_GRACE_MS,
  expireOverduePaymentsAndRecharges,
  isOverdueUnpaidChainSession,
  isOverdueUnpaidRecharge,
  resetStaleExpirySweepThrottle,
} = loadPureTypeScript(new URL("../../lib/payments/expire-stale-records.ts", import.meta.url));

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("isOverdueUnpaidRecharge only expires strictly unpaid rows past expires_at + grace buffer", () => {
  const now = Date.parse("2026-12-04T08:00:00.000Z");

  // Clearly overdue unpaid BEP20 recharge -> true
  assert.equal(
    isOverdueUnpaidRecharge(
      {
        status: "waiting_payment",
        expires_at: "2026-12-04T07:50:00.000Z",
        paid_at: null,
        credited_amount: 0,
      },
      now
    ),
    true
  );

  // Within 60s grace window -> false (avoid racing with last-second payment)
  assert.equal(
    isOverdueUnpaidRecharge(
      {
        status: "waiting_payment",
        expires_at: new Date(now - STALE_EXPIRY_GRACE_MS + 5000).toISOString(),
        paid_at: null,
        credited_amount: 0,
      },
      now
    ),
    false
  );

  // Already credited or has paid_at / tx reference / submitted_at -> NEVER expire
  assert.equal(
    isOverdueUnpaidRecharge(
      { status: "waiting_payment", expires_at: "2026-12-01T00:00:00.000Z", credited_amount: 10 },
      now
    ),
    false
  );
  assert.equal(
    isOverdueUnpaidRecharge(
      { status: "waiting_payment", expires_at: "2026-12-01T00:00:00.000Z", transaction_reference: "0xabc123" },
      now
    ),
    false
  );
  assert.equal(
    isOverdueUnpaidRecharge(
      { status: "succeeded", expires_at: "2026-12-01T00:00:00.000Z", credited_amount: 0 },
      now
    ),
    false
  );
});

test("isOverdueUnpaidChainSession never expires sessions with submitted tx hash or confirmation", () => {
  const now = Date.parse("2026-12-04T08:00:00.000Z");
  assert.equal(
    isOverdueUnpaidChainSession(
      { status: "waiting_payment", expires_at: "2026-12-04T07:00:00.000Z", submitted_tx_hash: null, confirmed_at: null },
      now
    ),
    true
  );
  assert.equal(
    isOverdueUnpaidChainSession(
      { status: "waiting_payment", expires_at: "2026-12-04T07:00:00.000Z", submitted_tx_hash: "0xdeadbeef", confirmed_at: null },
      now
    ),
    false
  );
});

test("countLatestReconciliationExceptions ignores earlier failed attempts once the same session is matched or resolved", () => {
  assert.match(DASHBOARD_PAYMENT_RECONCILIATIONS_DEDUPED_SELECT, /payment_session_id/);
  assert.match(DASHBOARD_PAYMENT_RECONCILIATIONS_DEDUPED_SELECT, /checked_at/);

  const rows = [
    // Session A: failed at 10:00, matched at 10:39 -> NOT an exception!
    { id: "r1", payment_session_id: "sess-A", business_id: "JL1", result: "query_failed", checked_at: "2026-12-04T02:00:00Z" },
    { id: "r2", payment_session_id: "sess-A", business_id: "JL1", result: "matched", checked_at: "2026-12-04T02:39:00Z" },
    // Session B: failed at 23:36, pending at 23:40, resolved at 23:41 -> NOT an exception!
    { id: "r3", payment_session_id: "sess-B", business_id: "JL2", result: "query_failed", checked_at: "2026-10-09T15:36:00Z" },
    { id: "r4", payment_session_id: "sess-B", business_id: "JL2", result: "resolved", checked_at: "2026-10-09T15:41:00Z" },
    // Session C: latest check is still mismatched -> counts as 1!
    { id: "r5", payment_session_id: "sess-C", business_id: "JL3", result: "mismatched", checked_at: "2026-12-04T05:00:00Z" },
  ];

  assert.equal(countLatestReconciliationExceptions(rows), 1);
});

test("expireOverduePaymentsAndRecharges throttles repeated global sweeps and honors force=true", async () => {
  resetStaleExpirySweepThrottle();
  let queryCalls = 0;
  const mockChain = {
    select() { queryCalls += 1; return this; },
    in() { return this; },
    eq() { return this; },
    not() { return this; },
    lt() { return this; },
    is() { return this; },
    update() { return this; },
    async limit() { return { data: [], error: null }; },
  };
  const mockSupabase = { from() { return mockChain; } };

  const first = await expireOverduePaymentsAndRecharges(mockSupabase, { nowMs: Date.now() });
  assert.equal(first.skipped, false);
  assert.ok(queryCalls >= 4);

  const callsAfterFirst = queryCalls;
  const second = await expireOverduePaymentsAndRecharges(mockSupabase, { nowMs: Date.now() });
  assert.equal(second.skipped, true);
  assert.equal(queryCalls, callsAfterFirst);

  const forced = await expireOverduePaymentsAndRecharges(mockSupabase, { force: true, nowMs: Date.now() });
  assert.equal(forced.skipped, false);
  assert.ok(queryCalls > callsAfterFirst);
});

test("operational hardening contracts: auto-expiry wiring, cancelled-order revenue exclusion, orphan fulfillment cancellation, and reconciliation dedupe", () => {
  const expireCron = read("app/api/internal/orders/expire/route.ts");
  assert.match(expireCron, /expireOverduePaymentsAndRecharges/);

  const adminPayments = read("app/api/admin/payments/route.ts");
  assert.match(adminPayments, /expireOverduePaymentsAndRecharges/);

  const adminRecharges = read("app/api/admin/recharges/route.ts");
  assert.match(adminRecharges, /expireOverduePaymentsAndRecharges/);

  const financeSummary = read("app/api/admin/finance/summary/route.ts");
  const revenueMetrics = read("lib/reports/order-revenue-metrics.mjs");
  assert.match(financeSummary, /\.not\("status",\s*"in",\s*POSTGREST_CLOSED_ORDER_STATUS_LIST\)/);
  assert.match(revenueMetrics, /"cancelled",\s*"expired",\s*"failed",\s*"refunded"/);

  const dashboardSummary = read("app/api/admin/dashboard/summary/route.ts");
  assert.match(dashboardSummary, /countLatestReconciliationExceptions/);
  assert.match(dashboardSummary, /isEffectivePaidOrder/);
  assert.match(dashboardSummary, /getEffectiveOrderNetAmount/);
  assert.match(dashboardSummary, /\.not\("status",\s*"in",\s*"\(paid,closed,cancelled,expired,refunded\)"\)/);

  const orderPatch = read("app/api/admin/orders/[orderId]/route.ts");
  assert.match(orderPatch, /from\("supplier_fulfillment_requests"\)/);
  assert.match(orderPatch, /status:\s*"FAILED"/);
  assert.match(orderPatch, /ORDER_CANCELLED/);

  const recList = read("app/api/admin/payments/reconciliations/route.ts");
  assert.match(recList, /dedupe/);
  assert.match(recList, /attempt_count/);

  const recRecheck = read("app/api/admin/payments/reconciliations/[reconciliationId]/recheck/route.ts");
  assert.match(recRecheck, /"pending"/);
});
