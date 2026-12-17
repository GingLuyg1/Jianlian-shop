import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { loadTs } from "../helpers/payment-session-guard-harness.mjs";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("[JL-R1-P0-PAY1] preserveLateOrderPaymentEvidence writes legal CHECK value provider_paid_local_unpaid", () => {
  const src = read("lib/payments/payment-callback-service.ts");
  const fnMatch = src.match(/async function preserveLateOrderPaymentEvidence[\s\S]*?^\}/m);
  assert.ok(fnMatch, "preserveLateOrderPaymentEvidence function must exist");
  assert.match(fnMatch[0], /reconcile_status:\s*"provider_paid_local_unpaid"/);
  assert.doesNotMatch(fnMatch[0], /reconcile_status:\s*"manual_review"/);
});

test("[JL-R1-P0-AUTH1] /account/security never pre-consumes Turnstile and sends fresh turnstileToken for all 3 OTP buttons", () => {
  const pageSrc = read("app/account/security/page.tsx");
  assert.doesNotMatch(pageSrc, /fetch\("\/api\/auth\/turnstile",\s*\{\s*method:\s*"POST"/);
  assert.match(pageSrc, /purpose:\s*"current_email_verify",\s*turnstileToken:/);
  assert.match(pageSrc, /purpose:\s*"new_email_verify",\s*turnstileToken:/);
  assert.match(pageSrc, /purpose:\s*"password_reset",\s*turnstileToken:/);
  assert.match(pageSrc, /resetSecurityTurnstile\(\)/);
  assert.match(pageSrc, /resetNewEmailTurnstile\(\)/);
});

test("[JL-R1-P0-AUTH2] /account/orders guest lookup sends fresh turnstileToken without pre-burn and backend enforces requireWhenSecretPresent", () => {
  const pageSrc = read("app/account/orders/page.tsx");
  const routeSrc = read("app/api/order-query/route.ts");

  assert.doesNotMatch(pageSrc, /JSON\.stringify\(\{\s*mode:\s*"verify_turnstile"/);
  assert.doesNotMatch(pageSrc, /turnstilePass/);
  assert.match(pageSrc, /mode:\s*"email_send_code"[\s\S]*?turnstileToken:/);
  assert.match(pageSrc, /finally\s*\{[\s\S]*?resetGuestTurnstile\(\)/);

  const sendCodeBlock = routeSrc.match(/if\s*\(mode === "email_send_code"\)[\s\S]*?generateAndSendEmailCode/);
  assert.ok(sendCodeBlock, "email_send_code block must exist");
  assert.match(sendCodeBlock[0], /verifyTurnstileToken\([^)]*requireWhenSecretPresent:\s*true/);
});

test("[JL-R1-P0-ECO1] hub-client classifies 429 TOO_MANY_PENDING_AUDITS as deterministic_reject, keeps generic 429 retryable, and passes pending counts", async () => {
  let nextResponse = { status: 200, body: {} };
  const mockFetch = async () =>
    new Response(JSON.stringify(nextResponse.body), {
      status: nextResponse.status,
      headers: { "content-type": "application/json" },
    });

  const hubClient = loadTs(
    "lib/eco-transfer/hub-client.ts",
    {
      "server-only": {},
      "./config": {
        getEcoTransferConfig: () => ({
          configured: true,
          hubBaseUrl: "https://hub.example.test",
          jianlianKeyId: "jl-k1",
          jianlianPrivateKeyPem: "MOCK_KEY",
        }),
      },
      "./protocol.mjs": {
        buildSignedEcoHttpHeaders: () => ({ "x-eco-sig": "mock" }),
        ECO_ERROR_CODES: {
          HUB_SUBMIT_FAILED: "HUB_SUBMIT_FAILED",
          ONE_WAY_VALVE_BLOCKED: "ONE_WAY_VALVE_BLOCKED",
          TARGET_ACCOUNT_NOT_FOUND: "TARGET_ACCOUNT_NOT_FOUND",
          TARGET_ACCOUNT_DISABLED: "TARGET_ACCOUNT_DISABLED",
          EMAIL_NOT_VERIFIED: "EMAIL_NOT_VERIFIED",
        },
        ECO_HUB_LOOKUP_TARGET_PATH: "/api/eco/lookup-target",
        ECO_HUB_SUBMIT_AUDIT_PATH: "/api/eco/submit-audit",
        ECO_SITE_ID: "jianlian",
        normalizeEcoEmail: (e) => String(e ?? "").trim().toLowerCase(),
      },
    },
    undefined,
    { fetch: mockFetch, AbortSignal },
  );

  assert.ok(hubClient.ECO_HUB_DETERMINISTIC_REJECT_CODES.includes("TOO_MANY_PENDING_AUDITS"));

  // 1) Whitelisted 429 TOO_MANY_PENDING_AUDITS => deterministic_reject (safe auto-refund)
  nextResponse = {
    status: 429,
    body: { code: "TOO_MANY_PENDING_AUDITS", message: "pending audit limit reached" },
  };
  const rejectRes = await hubClient.submitEcoAuditToHub({ transfer_id: "eco_jl_wt_1" });
  assert.equal(rejectRes.ok, false);
  assert.equal(rejectRes.kind, "deterministic_reject");
  assert.equal(rejectRes.code, "TOO_MANY_PENDING_AUDITS");

  // 2) Generic 429 without allowlisted code => retryable_failure (MUST NOT blind-refund)
  nextResponse = {
    status: 429,
    body: { code: "RATE_LIMITED", message: "too many requests" },
  };
  const generic429 = await hubClient.submitEcoAuditToHub({ transfer_id: "eco_jl_wt_2" });
  assert.equal(generic429.ok, false);
  assert.equal(generic429.kind, "retryable_failure");

  // 3) lookupEcoTargetAccount parses active_pending_count & max_pending_per_email
  nextResponse = {
    status: 200,
    body: {
      exists: true,
      email_verified: true,
      can_receive: true,
      account_masked: "al***e@example.com",
      active_pending_count: 2,
      max_pending_per_email: 2,
    },
  };
  const lookupRes = await hubClient.lookupEcoTargetAccount({
    targetSite: "weavetok",
    email: "alice@example.com",
  });
  assert.equal(lookupRes.ok, true);
  assert.equal(lookupRes.activePendingCount, 2);
  assert.equal(lookupRes.maxPendingPerEmail, 2);

  // Verify status route & modal consume activePendingCount / maxPendingPerEmail and block submission at cap
  const statusSrc = read("app/api/eco-transfer/status/route.ts");
  assert.match(statusSrc, /activePendingCount:\s*lookup\.activePendingCount/);
  assert.match(statusSrc, /maxPendingPerEmail:\s*lookup\.maxPendingPerEmail/);
  const modalSrc = read("components/eco-transfer/EcoTransferOutModal.tsx");
  assert.match(modalSrc, /pendingAuditLimitReached/);
  assert.match(modalSrc, /!pendingAuditLimitReached/);
  assert.match(modalSrc, /eco-pending-audit-limit-banner/);
});

test("[JL-R1-P0-UI1] GET /api/admin/eco-transfers enforces admin auth + module perm, masks emails, and is strictly read-only", async () => {
  const makeRoute = ({ adminResult, rows = [] }) =>
    loadTs("app/api/admin/eco-transfers/route.ts", {
      "next/server": {
        NextResponse: {
          json: (body, init) => Response.json(body, init),
        },
      },
      "@/lib/admin/admin-module-permissions.mjs": {
        hasAdminModulePermission: (authz, key) =>
          authz?.admin_level === "super_admin" || authz?.permissions?.[key] === true,
      },
      "@/lib/admin/api-auth": {
        requireApiAdmin: async () => adminResult,
      },
      "@/lib/security/rate-limit": {
        checkRateLimit: () => ({ allowed: true }),
        getAdminRateLimitKey: (id, scope) => `${scope}:${id}`,
      },
      "@/lib/supabase/service-role": {
        getSupabaseServiceRoleClient: () => ({
          from: () => {
            const q = {
              select: () => q,
              eq: () => q,
              or: () => q,
              order: () => q,
              range: async () => ({ data: rows, count: rows.length, error: null }),
            };
            return q;
          },
        }),
      },
    });

  // 1) Strictly read-only exports (only GET, zero mutation HTTP methods)
  const routeMod = makeRoute({
    adminResult: {
      ok: true,
      user: { id: "super-1" },
      adminAuthorization: { user_id: "super-1", admin_level: "super_admin", status: "active", permissions: {} },
    },
    rows: [
      {
        id: "row-1",
        transfer_id: "eco_jl_wt_12345678901234567890",
        user_id: "user-1",
        normalized_email: "secret.buyer@example.com",
        email_sha256: "deadbeef".repeat(8),
        source_freeze_proof: "SENSITIVE_PROOF_MUST_NOT_LEAK",
        target_site: "weavetok",
        fund_source: "paid_balance",
        amount_cents: 5000,
        amount_cny: 50,
        status: "pending_audit",
        frozen_at_unix: 1700000000,
        expires_at_unix: 1700086400,
        hub_submitted_at: "2026-12-17T08:00:00Z",
        hub_submit_attempts: 1,
        hub_last_error: null,
        dst_ledger_id: null,
        completed_at_unix: null,
        refund_reason: null,
        refunded_at_unix: null,
        debit_transaction_no: "BT-1",
        refund_transaction_no: null,
        created_at: "2026-12-17T08:00:00Z",
      },
    ],
  });
  assert.equal(typeof routeMod.GET, "function");
  assert.equal(routeMod.POST, undefined);
  assert.equal(routeMod.PUT, undefined);
  assert.equal(routeMod.PATCH, undefined);
  assert.equal(routeMod.DELETE, undefined);

  const okRes = await routeMod.GET(new Request("http://localhost/api/admin/eco-transfers?status=pending_audit&targetSite=weavetok"));
  assert.equal(okRes.status, 200);
  const okJson = await okRes.json();
  assert.equal(okJson.ok, true);
  assert.equal(okJson.readOnly, true);
  assert.equal(okJson.rows.length, 1);
  assert.equal(okJson.rows[0].maskedEmail, "se***r@example.com");
  const serialized = JSON.stringify(okJson);
  assert.ok(!serialized.includes("secret.buyer@example.com"), "plaintext email must never leak");
  assert.ok(!serialized.includes("SENSITIVE_PROOF_MUST_NOT_LEAK"), "source_freeze_proof must never leak");

  // 2) Ordinary admin without reports.export permission gets 403
  const forbiddenMod = makeRoute({
    adminResult: {
      ok: true,
      user: { id: "admin-no-perm" },
      adminAuthorization: { user_id: "admin-no-perm", admin_level: "admin", status: "active", permissions: {} },
    },
  });
  const forbiddenRes = await forbiddenMod.GET(new Request("http://localhost/api/admin/eco-transfers"));
  assert.equal(forbiddenRes.status, 403);

  // 3) Finance page mounts read-only tab & component has no fund write actions
  const financePage = read("app/admin/finance/page.tsx");
  assert.match(financePage, /TabsTrigger value="eco-transfers"/);
  assert.match(financePage, /<AdminEcoTransfersAuditPanel \/>/);
  const panelSrc = read("components/admin/finance/AdminEcoTransfersAuditPanel.tsx");
  assert.match(panelSrc, /\/api\/admin\/eco-transfers/);
  assert.doesNotMatch(panelSrc, /method:\s*"(?:POST|PUT|PATCH|DELETE)"/i);
});

test("[JL-R1-P1-PAY2] SNPay refund finalize returns idempotently and skips orders CAS when refund_requests update affects 0 rows", async () => {
  const orderId = "10000000-0000-4000-8000-000000000099";
  let ordersUpdateCalls = 0;

  const mockServiceClient = {
    from(table) {
      let op = "select";
      const q = {
        select() { return q; },
        eq() { return q; },
        in() { return q; },
        order() { return q; },
        limit() { return q; },
        insert: () => ({
          select: () => ({
            single: async () => ({ data: { id: "rf-1", refund_no: "RF-SN-1" }, error: null }),
          }),
          then: (resolve) => Promise.resolve({ error: null }).then(resolve),
        }),
        update() {
          op = "update";
          if (table === "orders") ordersUpdateCalls += 1;
          return q;
        },
        maybeSingle: async () => {
          if (table === "orders") {
            return {
              data: {
                id: orderId,
                order_no: "JL-SN-1",
                user_id: "u-1",
                status: "delivered",
                payment_status: "paid",
                payment_method: "alipay",
                currency: "CNY",
                total_amount: 100,
                addon_amount: 0,
                refunded_amount: 0,
                refund_status: "none",
              },
              error: null,
            };
          }
          if (table === "refund_requests") {
            return { data: null, error: null };
          }
          return { data: null, error: null };
        },
        then(resolve, reject) {
          if (table === "payment_sessions") {
            return Promise.resolve({
              data: [
                {
                  id: "ps-1",
                  session_no: "PS-SN-1",
                  provider: "snpay",
                  channel_code: "alipay",
                  status: "paid",
                  provider_order_no: "SN-TRADE-1",
                  provider_transaction_id: "SN-TRADE-1",
                  payable_amount: 100,
                  currency: "CNY",
                },
              ],
              error: null,
            }).then(resolve, reject);
          }
          if (table === "refund_requests" && op === "update") {
            // Simulate concurrent winner already transitioning status from processing -> succeeded (0 rows affected!)
            return Promise.resolve({ data: [], error: null }).then(resolve, reject);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve, reject);
        },
      };
      return q;
    },
    rpc: async () => ({ data: null, error: null }),
  };

  const refundRoute = loadTs("app/api/admin/orders/[orderId]/refund/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/admin/api-auth": {
      requireApiSuperAdmin: async () => ({
        ok: true,
        user: { id: "super-1", email: "super@example.com" },
        supabase: mockServiceClient,
      }),
    },
    "@/lib/admin/audit-log-service": { writeAdminAuditLog: async () => undefined },
    "@/lib/admin/dashboard-summary-cache": { invalidateDashboardSummaryCache: () => undefined },
    "@/lib/cache/server-memory-cache": { invalidateServerCache: () => undefined },
    "@/lib/orders/refund-closure": { closeUndeliveredRecordsForRefundedOrder: async () => undefined },
    "@/lib/addons/value-added-service": {
      computeOrderRefundableProductCap: () => ({
        productCap: 100,
        remainingRefundable: 100,
        excludedAddonAmount: 0,
      }),
      isValueAddedServiceSchemaMissing: () => false,
    },
    "@/lib/notifications/telegram": { notifyTelegramRefund: async () => undefined },
    "@/lib/payments/providers/snpay": {
      querySnpayRefund: async () => ({ ok: false }),
      refundSnpayPayment: async () => ({
        refundNo: "SN-RF-CONFIRMED-1",
        money: 50,
        reduceMoney: 50,
      }),
      SnpayProviderError: class SnpayProviderError extends Error {},
    },
    "@/lib/security/rate-limit": {
      checkRateLimit: () => ({ allowed: true }),
      getAdminRateLimitKey: () => "k",
    },
    "@/lib/supabase/service-role": {
      getSupabaseServiceRoleClient: () => mockServiceClient,
    },
  });

  const res = await refundRoute.POST(
    new Request(`http://localhost/api/admin/orders/${orderId}/refund`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        refundMethod: "snpay_api",
        amount: 50,
        reason: "concurrent test",
        requestId: "REQ-CONCURRENT-1",
      }),
    }),
    { params: Promise.resolve({ orderId }) },
  );
  assert.equal(res.status, 200);
  const payload = await res.json();
  assert.equal(payload.ok, true);
  assert.equal(payload.result.idempotent, true);
  assert.equal(ordersUpdateCalls, 0, "MUST NOT call orders CAS update when refund_requests finalize affected 0 rows");

  // Also verify mapDirectRefundError maps REFUND_GUEST_USER_NOT_ALLOWED (400) & REFUND_REQUEST_ID_CONFLICT (409)
  const routeSrc = read("app/api/admin/orders/[orderId]/refund/route.ts");
  assert.match(routeSrc, /REFUND_GUEST_USER_NOT_ALLOWED[\s\S]*?status:\s*400/);
  assert.match(routeSrc, /REFUND_REQUEST_ID_CONFLICT[\s\S]*?status:\s*409/);
});

test("[JL-R1-P1-OPS & P1-DB & P1-DASH] systemd curl-K space-free header, temp-phone rate-limit/loopback, OTP pepper, inviteCode escape, signOut fallback, dashboard precision", () => {
  const emailSvc = read("ops/systemd/jianlian-email-delivery-worker.service");
  assert.match(emailSvc, /header = X-Email-Worker-Secret:\$\$EMAIL_WORKER_SECRET/);
  assert.doesNotMatch(emailSvc, /header = Authorization: Bearer/);

  const emailRoute = read("app/api/internal/email/process/route.ts");
  assert.match(emailRoute, /x-email-worker-secret/);
  assert.match(emailRoute, /authorization/);

  const tempPhoneRoute = read("app/api/internal/temp-phone/reconcile/route.ts");
  assert.match(tempPhoneRoute, /checkRateLimit\(\s*"temp_phone_reconcile"/);
  assert.match(tempPhoneRoute, /cf-ray/);
  assert.match(tempPhoneRoute, /hops\.some\(/);

  const rateLimitSrc = read("lib/security/rate-limit.ts");
  assert.match(rateLimitSrc, /temp_phone_reconcile:\s*\{\s*windowMs:\s*60_000,\s*max:\s*4/);

  const resetPwRoute = read("app/api/account/security/reset-password-by-code/route.ts");
  assert.match(resetPwRoute, /supabase\.auth\.signOut\(\{\s*scope:\s*"global"\s*\}\)/);

  const regCompleteRoute = read("app/api/auth/register/complete/route.ts");
  assert.match(regCompleteRoute, /\^\[A-Z0-9_-\]\{2,32\}\$/);
  assert.match(regCompleteRoute, /replace\(\/\[\\\\%_\]\/g/);

  const otpSvc = loadTs("lib/auth/auth-email-otp-service.ts", {
    "server-only": {},
    "node:crypto": { createHash, randomInt, timingSafeEqual },
    "@/lib/email/auth-otp-templates": { renderAuthOtpEmail: () => ({ subject: "", html: "", text: "" }) },
    "@/lib/email/provider": { sendEmail: async () => ({ ok: true }) },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => null },
    "@/lib/auth/guest-user": { isGuestAuthUser: () => false },
  });
  const bareSha256 = createHash("sha256").update("123456", "utf8").digest("hex");
  const peppered = otpSvc.hashAuthOtpCode("123456");
  assert.notEqual(peppered, bareSha256, "6-digit OTP hash must incorporate server pepper");
  assert.equal(peppered.length, 64);

  const dashHook = read("hooks/admin/useAdminDashboard.ts");
  assert.match(dashHook, /agg\.buyer_totals/);
  assert.match(dashHook, /agg\.daily_channel_stats/);
  assert.match(dashHook, /agg\.daily_fiat_flows/);
  assert.match(dashHook, /agg\.hourly_today/);
  assert.match(dashHook, /agg\.hourly_yesterday/);
});
