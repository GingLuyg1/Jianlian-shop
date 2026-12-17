import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("F-01: payment session close/create loop is sealed against unlimited upstream sessions", () => {
  const svc = read("lib/payments/payment-session-service.ts");
  assert.ok(svc.includes('latestStatus === "closed"'), "createPaymentSession must reject creating a replacement session after closed");
  assert.ok(svc.includes("SESSION_CLOSE_UNSUPPORTED"), "closePaymentSession must reject closing sessions on non-closable providers (SNPAY/Liuhaoyi)");
  assert.ok(svc.includes("!capabilities.supportsClose"), "closePaymentSession must check provider supportsClose capability");

  const closeRoute = read("app/api/payments/close/route.ts");
  assert.ok(closeRoute.includes('"payment_close"'), "close route must use dedicated user+IP payment_close rate limit instead of sessionNo");
  assert.ok(closeRoute.includes("getRequestSourceKey(request)"), "close route must enforce IP-level rate limiting");
});

test("F-02 & F-03: unpaid burst rules actually block (>=55) and count closed/expired/cancelled external fiat sessions", () => {
  const risk = read("lib/risk/risk-service.ts");
  assert.match(risk, /ORDER_UNPAID_BURST:\s*\{[^}]*weight:\s*60/);
  assert.match(risk, /PAYMENT_SESSION_BURST:\s*\{[^}]*weight:\s*60/);
  assert.match(risk, /RECHARGE_REQUEST_BURST:\s*\{[^}]*weight:\s*60/);
  assert.match(risk, /PAYMENT_CHANNEL_SWITCHING:\s*\{[^}]*weight:\s*35/);
  assert.ok(risk.includes('addHit(hits, "PAYMENT_CHANNEL_SWITCHING"'), "PAYMENT_CHANNEL_SWITCHING must be actively evaluated");
  assert.ok(risk.includes("EXTERNAL_FIAT_PROVIDERS"), "AML rules must directly inspect external fiat payment_sessions");
  assert.ok(risk.includes("activeUnpaidFiatSessionsSelf >= AML_FIAT_ACTIVE_UNPAID_SESSIONS_LIMIT"), "concurrent active unpaid fiat sessions must be capped");
  assert.ok(risk.includes("globalUnpaidRatioTriggered"), "global surge breaker must monitor 15m unpaid ratio");
  assert.ok(risk.includes("PAYMENT_UNPAID_BURST_BLOCK_MESSAGE"), "user-facing cooldown message must be returned for unpaid bursts");
});

test("F-04 & F-08: IP rate limits on orders/payments/recharges, CF-Connecting-IP priority, and bounded callback streaming", () => {
  const paymentClientIp = read("lib/payments/request-client-ip.ts");
  const trustedClientIp = read("lib/security/client-ip.ts");
  assert.ok(
    paymentClientIp.includes("getTrustedClientIp"),
    "getPaymentClientIp must delegate to centralized getTrustedClientIp"
  );
  assert.ok(
    trustedClientIp.includes('"cf-connecting-ip"') &&
      trustedClientIp.includes('"x-real-ip"') &&
      !trustedClientIp.includes('headers.get("x-forwarded-for")'),
    "getTrustedClientIp must prefer cf-connecting-ip / x-real-ip and never trust spoofable x-forwarded-for"
  );

  assert.ok(read("app/api/orders/route.ts").includes('"order_create_ip"'), "POST /api/orders must apply IP rate limit");
  assert.ok(read("app/api/payments/create/route.ts").includes('"payment_session_create_ip"'), "POST /api/payments/create must apply IP rate limit");
  assert.ok(read("app/api/recharges/route.ts").includes('"recharge_create_ip"'), "POST /api/recharges must apply IP rate limit");

  const cb = read("lib/payments/payment-callback-service.ts");
  assert.ok(cb.includes("readBoundedCallbackBody(request, MAX_CALLBACK_STREAM_BYTES)"), "payment callbacks must stream-limit body size to stop chunked DoS");
  assert.ok(
    cb.indexOf("isPaymentChannelCode(channelCode)") < cb.indexOf("createCallbackLog(service,"),
    "payment callbacks must reject unsupported channels before writing DB logs"
  );
});

test("P0 Agent v1 IP whitelist selects real `ip` column, queries application_id OR app_id, supports CIDR, and fails closed", () => {
  const v1 = read("lib/auth/agent-v1-auth.ts");
  assert.ok(!v1.includes("ip_address"), "agent-v1-auth must not query non-existent ip_address column");
  assert.ok(v1.includes('.select("ip,status")'), "agent-v1-auth must select ip,status");
  assert.ok(v1.includes("application_id.eq."), "agent-v1-auth must query by application_id OR app_id");
  assert.ok(v1.includes("if (wlErr)"), "agent-v1-auth must fail closed on whitelist DB error");
  assert.ok(v1.includes("ipMatchesCidr"), "agent-v1-auth must support real IPv4 CIDR matching");
});

test("P1 internal secrets use timingSafeEqual and pre-auth IP rate limits", () => {
  const helper = read("lib/security/internal-secret.ts");
  assert.ok(helper.includes("timingSafeEqual"), "internal secret helper must use timingSafeEqual");
  for (const rel of [
    "lib/orders/order-expiration.ts",
    "lib/payments/bep20-underpayment-service.ts",
    "lib/recharges/bep20-recharge-scanner.ts",
  ]) {
    assert.ok(read(rel).includes("verifyInternalSecret("), `${rel} must use verifyInternalSecret`);
  }
  for (const rel of [
    "app/api/internal/orders/expire/route.ts",
    "app/api/internal/payments/bep20/underpayments/settle/route.ts",
    "app/api/internal/recharges/bep20/scan/route.ts",
  ]) {
    assert.ok(read(rel).includes('"internal_task_ip"'), `${rel} must enforce pre-auth IP rate limit`);
  }
});

test("P1 tickets DoS, proof upload magic bytes, auth callback origin, and media magic bytes are hardened", () => {
  const tickets = read("app/api/tickets/route.ts");
  assert.ok(tickets.includes("readBoundedJsonBody"), "tickets API must use streaming readBoundedJsonBody");
  assert.ok(tickets.includes("assertUserBusinessAllowed("), "tickets API must check account restriction");

  const proof = read("app/api/recharges/[rechargeNo]/proof/route.ts");
  assert.ok(proof.includes("checkRequestSize(request, MAX_REQUEST_BYTES)"), "proof upload must enforce request size cap");
  assert.ok(proof.includes("detectProofMimeFromMagicBytes("), "proof upload must verify real file magic bytes");
  assert.ok(proof.includes("assertUserBusinessAllowed("), "proof upload must check account restriction");

  const callback = read("app/auth/callback/route.ts");
  assert.ok(callback.includes("getAuthSiteOrigin("), "auth callback must use trusted getAuthSiteOrigin");

  const media = read("lib/media/media-service.ts");
  assert.ok(!media.includes("declaredType && ALLOWED_MIME.has(declaredType)"), "media detectMime must not fall back to untrusted declaredType");
  assert.ok(media.includes("boundedListInteger("), "media list pagination must guard against NaN");
});

test("P2 cross-account caches, ILIKE wildcards, network-check private IP, coupon oracle, and storefront bugs are fixed", () => {
  assert.ok(read("app/account/page.tsx").includes("useAccountEmail()"), "account overview cache must be keyed by user email");
  assert.ok(read("app/account/privacy/page.tsx").includes("useAccountEmail()"), "account privacy cache must be keyed by user email");
  assert.ok(read("app/api/admin/users/[userId]/route.ts").includes("escapeIlikePattern(email)"), "user sibling lookup must escape ILIKE wildcards");
  assert.ok(read("app/api/admin/agents/route.ts").includes("escapeIlikePattern(email)"), "agent whitelist lookup must escape ILIKE wildcards");
  assert.ok(read("app/api/admin/notifications/email-deliveries/route.ts").includes("escapeIlikePattern(businessNo)"), "email deliveries lookup must escape ILIKE wildcards");
  assert.ok(read("lib/orders/order-queries.ts").includes("escapeIlikePattern(search.slice(0, 100)"), "user order lookup must escape ILIKE wildcards");
  assert.ok(read("app/api/tools/network-check/route.ts").includes('ip.startsWith("169.254.")'), "network-check must block link-local & CGNAT ranges");
  assert.ok(read("lib/coupons/coupon-service.ts").includes('"COUPON_UNAVAILABLE"'), "coupon validation must not leak existence via distinct status/codes");
  assert.ok(!read("app/account/refunds/page.tsx").includes("PublicLayout"), "/account/refunds must not double-wrap PublicLayout");
  assert.ok(read("app/products/[id]/page.tsx").includes("useCheckoutState("), "product page must reuse unified checkout state hook");
  assert.ok(read("hooks/checkout/useCheckoutState.ts").includes("isPreorderDeliveryMode("), "unified checkout hook must allow purchasing preorder items with 0 stock");
  assert.ok(read("hooks/checkout/useCheckoutState.ts").includes("notifyAccountBalanceUpdated()"), "unified checkout hook balance checkout must refresh balance and route to order-success");
  assert.ok([read("app/payment/page.tsx"), read("components/payment/Bep20PaymentPanel.tsx")].join("\n").includes('networkLabel={isTrc20 ? "USDT-TRC20" : "USDT-BEP20"}'), "payment QR must label TRC20 vs BEP20 dynamically");
  assert.ok(read("supabase/migrations/20261203154500_payment_anti_abuse_and_rpc_hardening.sql").includes("REFERRAL_CYCLE_NOT_ALLOWED"), "SQL migration must prevent referral cycles");
});
