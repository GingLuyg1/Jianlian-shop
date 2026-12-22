import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { loadTs } from "../helpers/payment-session-guard-harness.mjs";

const ROOT = process.cwd();
const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");

function loadGuestMergeModule() {
  const guestEmailMod = loadTs("lib/admin/guest-email.ts", {});
  return loadTs("lib/orders/claim-guest-orders.ts", {
    "server-only": {},
    "@/lib/admin/guest-email": guestEmailMod,
  });
}

test("mergeSameEmailGuestsForVerifiedAccount calls atomic RPC and returns parsed counts", async () => {
  const { mergeSameEmailGuestsForVerifiedAccount } = loadGuestMergeModule();
  const calls = [];
  const service = {
    rpc: async (name, args) => {
      calls.push({ name, args });
      return {
        data: {
          ok: true,
          merged_guests: 2,
          moved_orders: 3,
          skipped_with_balance: [{ guest_user_id: "g-bal" }],
          skipped_mixed_email: [],
          skipped_unpaid_only: [{ guest_user_id: "g-unpaid" }],
          created_at_updated: true,
        },
        error: null,
      };
    },
  };

  const uid = "11111111-1111-4111-8111-111111111111";
  const res = await mergeSameEmailGuestsForVerifiedAccount(service, {
    userId: uid,
    email: "  Buyer@Example.COM ",
    emailConfirmedAt: "2026-12-22T01:00:00.000Z",
    isGuest: false,
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "merge_same_email_guests_into_registered");
  assert.deepEqual(calls[0].args, {
    p_registered_user_id: uid,
    p_verified_email: "buyer@example.com",
  });
  assert.equal(res.ok, true);
  assert.equal(res.usedRpc, true);
  assert.equal(res.mergedGuests, 2);
  assert.equal(res.movedOrders, 3);
  assert.equal(res.claimedCount, 3);
  assert.equal(res.skippedWithBalanceCount, 1);
  assert.equal(res.skippedUnpaidOnlyCount, 1);
  assert.equal(res.createdAtUpdated, true);
});

test("mergeSameEmailGuestsForVerifiedAccount strictly rejects missing/undefined emailConfirmedAt, guest, synthetic email, and invalid UUID", async () => {
  const { mergeSameEmailGuestsForVerifiedAccount } = loadGuestMergeModule();
  let rpcCount = 0;
  const service = {
    rpc: async () => {
      rpcCount += 1;
      return { data: null, error: null };
    },
  };
  const validUid = "22222222-2222-4222-8222-222222222222";

  const cases = [
    { userId: validUid, email: "a@example.com", emailConfirmedAt: undefined },
    { userId: validUid, email: "a@example.com", emailConfirmedAt: null },
    { userId: validUid, email: "a@example.com", emailConfirmedAt: "   " },
    { userId: validUid, email: "a@example.com", emailConfirmedAt: "2026-12-22T00:00:00Z", isGuest: true },
    { userId: validUid, email: "guest_1234567890abcdef@guest.jianlian.shop", emailConfirmedAt: "2026-12-22T00:00:00Z" },
    { userId: "not-a-uuid", email: "a@example.com", emailConfirmedAt: "2026-12-22T00:00:00Z" },
  ];

  for (const input of cases) {
    const res = await mergeSameEmailGuestsForVerifiedAccount(service, input);
    assert.equal(res.ok, false);
    assert.equal(res.mergedGuests, 0);
    assert.equal(res.movedOrders, 0);
  }
  assert.equal(rpcCount, 0);
});

test("mergeSameEmailGuestsForVerifiedAccount never throws on RPC failure and redacts email in logs", async () => {
  const { mergeSameEmailGuestsForVerifiedAccount } = loadGuestMergeModule();
  const warnings = [];
  const origWarn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    const service = {
      rpc: async () => ({
        data: null,
        error: { code: "42501", message: "failed for secret.user@example.com" },
      }),
    };
    const res = await mergeSameEmailGuestsForVerifiedAccount(service, {
      userId: "33333333-3333-4333-8333-333333333333",
      email: "secret.user@example.com",
      emailConfirmedAt: "2026-12-22T00:00:00Z",
    });
    assert.equal(res.ok, false);
    assert.equal(res.claimedCount, 0);
    assert.equal(warnings.length, 1);
    const serialized = JSON.stringify(warnings[0]);
    assert.doesNotMatch(serialized, /secret\.user@example\.com/);
    assert.match(serialized, /\[redacted-email\]/);
  } finally {
    console.warn = origWarn;
  }
});

test("mergeSameEmailGuestsForVerifiedAccount legacy fallback filters strictly to paid orders from zero-balance guests", async () => {
  const { claimGuestOrdersForVerifiedEmail } = loadGuestMergeModule();
  const uid = "44444444-4444-4444-8444-444444444444";
  const guestZeroId = "55555555-5555-4555-8555-555555555555";
  const guestBalId = "66666666-6666-4666-8666-666666666666";
  const updatedOrders = [];
  const orderSelectFilters = [];

  const service = {
    rpc: async () => ({
      data: null,
      error: { code: "PGRST202", message: "Could not find the function public.merge_same_email_guests_into_registered" },
    }),
    from: (table) => {
      if (table === "orders") {
        return {
          select: () => ({
            ilike: () => ({
              neq: () => ({
                eq: (col, val) => {
                  orderSelectFilters.push([col, val]);
                  return {
                    in: (col2, vals2) => {
                      orderSelectFilters.push([col2, vals2]);
                      return {
                        order: () => ({
                          limit: async () => ({
                            data: [
                              { id: "ord-zero", user_id: guestZeroId, customer_email: "buyer@example.com", payment_status: "paid", status: "completed" },
                              { id: "ord-bal", user_id: guestBalId, customer_email: "buyer@example.com", payment_status: "paid", status: "completed" },
                            ],
                            error: null,
                          }),
                        }),
                      };
                    },
                  };
                },
              }),
            }),
          }),
          update: (patch) => ({
            eq: (_col, orderId) => ({
              eq: (_colPay, payVal) => {
                assert.equal(payVal, "paid");
                return {
                  eq: () => ({
                    select: () => ({
                      maybeSingle: async () => {
                        updatedOrders.push({ orderId, userId: patch.user_id });
                        return { data: { id: orderId }, error: null };
                      },
                    }),
                  }),
                };
              },
            }),
          }),
        };
      }
      if (table === "profiles") {
        return {
          select: () => ({
            in: async () => ({
              data: [
                { id: guestZeroId, email: "guest_a1b2c3d4e5f60718@guest.jianlian.shop", role: "user", balance: 0, promotion_balance: 0 },
                { id: guestBalId, email: "guest_b1b2c3d4e5f60718@guest.jianlian.shop", role: "user", balance: 15, promotion_balance: 0 },
              ],
              error: null,
            }),
          }),
        };
      }
      if (table === "order_deliveries") {
        return {
          update: () => ({
            eq: async () => ({ error: null }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    },
  };

  const res = await claimGuestOrdersForVerifiedEmail(service, {
    userId: uid,
    email: "buyer@example.com",
    emailConfirmedAt: "2026-12-22T00:00:00Z",
  });

  assert.equal(res.claimedCount, 1);
  assert.deepEqual(updatedOrders, [{ orderId: "ord-zero", userId: uid }]);
  assert.deepEqual(orderSelectFilters[0], ["payment_status", "paid"]);
});

test("Auth entry points, admin users filter, and schema/backfill separation satisfy hardened P0/P1/P2 contracts", () => {
  const regSrc = read("app/api/auth/register/complete/route.ts");
  assert.match(regSrc, /created\.user\.email_confirmed_at/);
  assert.doesNotMatch(regSrc, /email_confirmed_at \?\? new Date/);

  const callbackSrc = read("app/auth/callback/route.ts");
  assert.match(callbackSrc, /!isGuestAuthUser\(user\) && user\.email && user\.email_confirmed_at/);
  assert.match(callbackSrc, /mergeSameEmailGuestsForVerifiedAccount/);

  const recordIpSrc = read("app/api/auth/record-ip/route.ts");
  assert.match(recordIpSrc, /!isGuestAuthUser\(user\) && user\.email && user\.email_confirmed_at/);
  assert.match(recordIpSrc, /mergeSameEmailGuestsForVerifiedAccount/);

  const changeEmailSrc = read("app/api/account/security/change-email/route.ts");
  assert.match(changeEmailSrc, /updatedAuth\?\.user\?\.email_confirmed_at/);
  assert.match(changeEmailSrc, /mergeSameEmailGuestsForVerifiedAccount/);

  const adminUsersSrc = read("app/api/admin/users/route.ts");
  assert.match(adminUsersSrc, /\.is\("merged_into_user_id", null\)/);
  assert.match(adminUsersSrc, /pgrst204/);
  assert.match(adminUsersSrc, /could not find/);
  assert.match(adminUsersSrc, /isExactUuidLookup/);

  const schemaSql = read("supabase/migrations/20261222120000_merge_guest_to_registered_account.sql");
  assert.match(schemaSql, /set local lock_timeout = '5s'/i);
  assert.match(schemaSql, /set local statement_timeout = '30s'/i);
  assert.match(schemaSql, /security definer/i);
  assert.match(schemaSql, /set search_path = pg_catalog, public/i);
  assert.match(schemaSql, /GUEST_MERGE_TARGET_EMAIL_UNVERIFIED/);
  assert.match(schemaSql, /GUEST_MERGE_REQUIRES_SERVICE_ROLE/);
  assert.match(schemaSql, /pg_advisory_xact_lock/);
  assert.match(schemaSql, /has_referral_commissions/);
  assert.match(schemaSql, /has_non_order_payment_sessions/);
  assert.match(schemaSql, /skipped_unpaid_only/);
  assert.match(schemaSql, /left\(oq\.client_request_id, 95\) \|\| ':mg:' \|\| left\(oq\.id::text, 8\)/);
  assert.doesNotMatch(schemaSql, /->>'is_guest'\)::boolean/i);
  assert.doesNotMatch(schemaSql, /update public\.risk_events/i);
  assert.doesNotMatch(schemaSql, /GUEST_MERGE_BACKFILL_SUMMARY/);

  const backfillSql = read("scripts/sql/backfill_merge_same_email_guests_20261222.sql");
  assert.match(backfillSql, /set transaction isolation level repeatable read/i);
  assert.match(backfillSql, /SECTION 1: READ-ONLY PRECHECK/);
  assert.match(backfillSql, /SECTION 2: TRANSACTIONAL IDEMPOTENT BACKFILL/);
  assert.match(backfillSql, /SECTION 3: READ-ONLY POSTCHECK/);
  assert.match(backfillSql, /BACKFILL_INVARIANT_VIOLATION/);
  assert.match(backfillSql, /referral_commissions/);
  assert.match(backfillSql, /SKIP_UNPAID_ONLY/);
  assert.doesNotMatch(backfillSql, /->>'is_guest'\)::boolean/i);
});
