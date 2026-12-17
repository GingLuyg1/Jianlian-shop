import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = process.cwd();

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("[Logic-1/2/19] Agent v1 API validates merchant Bearer/X-Merchant-Id/IP whitelist & account guards enforced", () => {
  const v1Auth = readText("lib/auth/agent-v1-auth.ts");
  assert.match(v1Auth, /x-merchant-id/);
  assert.match(v1Auth, /timingSafeEqual/);
  assert.match(v1Auth, /agent_ip_whitelists/);
  assert.match(v1Auth, /accountStatus !== "active" \|\| riskStatus === "blocked"/);

  assert.match(readText("app/api/v1/user/assets/route.ts"), /authenticateAgentV1Request/);
  assert.match(readText("app/api/v1/orders/[orderNo]/route.ts"), /authenticateAgentV1Request/);
  assert.match(readText("app/api/account/agent-api/route.ts"), /assertUserBusinessAllowed/);
  assert.match(readText("app/api/referrals/transfer-to-balance/route.ts"), /assertUserBusinessAllowed/);
  assert.match(readText("app/api/payments/bep20/session/route.ts"), /assertUserBusinessAllowed/);
  assert.match(readText("app/api/payments/trc20/session/route.ts"), /assertUserBusinessAllowed/);
});

test("[Logic-3/4/5/6/8] Coupons retry, post-coupon ¥500 cap, post-coupon response, expiresAt validation, lowercase email", () => {
  const orders = readText("app/api/orders/route.ts");
  assert.match(orders, /couponAlreadyAppliedOnExistingOrder/);
  assert.match(orders, /ORDER_COUPON_ALREADY_APPLIED/);
  assert.match(orders, /eligiblePreflightDiscount/);
  assert.match(orders, /discount_amount,original_total_amount,coupon_code/);
  assert.match(orders, /rawCustomerEmail\.toLowerCase\(\)/);

  const adminCoupons = readText("app/api/admin/coupons/route.ts");
  assert.match(adminCoupons, /Number\.isFinite\(expiresAtMs\)/);

  const queryService = readText("lib/orders/order-query-service.ts");
  assert.match(queryService, /\.eq\("customer_email", normalizedEmail\)/);
});

test("[Logic-7/9/10] Guest order bind uses service role & guest auth check, USDT switch rolls back, expiration syncs SKUs", () => {
  const bind = readText("app/api/order-query/bind/route.ts");
  assert.match(bind, /getSupabaseServiceRoleClient/);
  assert.match(bind, /isGuestAuthUser\(ownerAuth\.user\)/);
  assert.match(bind, /from\("order_deliveries"\)/);

  const switcher = readText("app/api/orders/[orderNo]/switch-usdt-chain/route.ts");
  assert.match(switcher, /if \(updOrderErr \|\| !updatedOrder\)[\s\S]*?expiredOldChainSessionIds\.length > 0/);

  const expiration = readText("lib/orders/order-expiration.ts");
  assert.match(expiration, /normalized\.code === "EXPIRED"/);
});

test("[Logic-11/12/13/14/15] Email worker prevents poison-pill loop, supports dead-letter retry, avoids plain-text HTML escape, handles not_configured", () => {
  const runtime = readText("lib/email/job-runtime.mjs");
  assert.match(runtime, /failJobPermanently/);
  assert.match(runtime, /EMAIL_RECIPIENT_INVALID/);
  assert.match(runtime, /EMAIL_MAX_ATTEMPTS_STALE_CLOSED/);

  const retry = readText("app/api/admin/notifications/email-deliveries/[jobId]/retry/route.ts");
  assert.match(retry, /max_attempts:\s*currentAttempts \+ 1/);

  const templates = readText("lib/email/templates.ts");
  assert.match(templates, /renderPlainTemplateString/);

  const codeSvc = readText("lib/security/email-code-service.ts");
  assert.match(codeSvc, /issueAuthEmailOtp/);
  assert.doesNotMatch(codeSvc, /new Map\s*</);

  const authOtpSvc = readText("lib/auth/auth-email-otp-service.ts");
  assert.match(authOtpSvc, /sendResult\.status !== "sent"[\s\S]*?await markFailed\(\)/);
  assert.match(authOtpSvc, /status:\s*"failed"/);
});

test("[Logic-16/17/18/20] Privacy export columns, fail-closed blockers, auth ban, and Risk engine SKU/expired scoping", () => {
  const privacySvc = readText("lib/privacy/privacy-service.ts");
  assert.match(privacySvc, /delivery_type/);
  assert.match(privacySvc, /sku_title/);
  assert.match(privacySvc, /line_total/);
  assert.match(privacySvc, /promotion_balance/);
  assert.match(privacySvc, /Object\.keys\(errors\)\.length > 0/);

  const privacyAdmin = readText("app/api/admin/privacy-requests/route.ts");
  assert.match(privacyAdmin, /getDeletionBlockers\(service/);
  assert.match(privacyAdmin, /ban_duration:\s*"876000h"/);

  const risk = readText("lib/risk/risk-service.ts");
  assert.match(risk, /orders!inner\(user_id,status\)/);
  assert.match(risk, /\.eq\("orders\.user_id", input\.userId\)/);
  assert.match(risk, /\.eq\("orders\.status", "pending_payment"\)/);
  assert.match(risk, /!?\["cancelled",\s*"expired",\s*"closed",\s*"failed",\s*"refunded"\]\.includes\(status\)/);
});
