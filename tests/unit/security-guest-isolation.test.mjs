import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("guest order isolation guards all order, delivery, fulfillment, and payment routes", () => {
  const orderScopedRoutes = [
    "app/api/orders/[orderNo]/route.ts",
    "app/api/orders/[orderNo]/delivery/route.ts",
    "app/api/orders/[orderNo]/fulfillment/route.ts",
    "app/api/payments/route.ts",
    "app/api/payments/create/route.ts",
    "app/api/payments/close/route.ts",
    "app/api/payments/status/[sessionNo]/route.ts",
    "app/api/payments/bep20/session/route.ts",
    "app/api/payments/bep20/verify/route.ts",
    "app/api/payments/trc20/session/route.ts",
    "app/api/payments/trc20/verify/route.ts",
  ];

  for (const rel of orderScopedRoutes) {
    const src = read(rel);
    assert.match(src, /isGuestAuthUser/, `${rel} must check isGuestAuthUser`);
    assert.match(src, /hasGuestOrderAccess/, `${rel} must verify hasGuestOrderAccess for guest sessions`);
  }
});

test("member-only account, wallet, privacy, recharge, referral, ticket, refund, v1, and bind routes reject guest sessions", () => {
  const memberOnlyRoutes = [
    "app/api/account/assets/route.ts",
    "app/api/account/privacy/route.ts",
    "app/api/account/profile/route.ts",
    "app/api/account/balance-transactions/route.ts",
    "app/api/account/agent-api/route.ts",
    "app/api/recharges/route.ts",
    "app/api/recharges/[rechargeNo]/route.ts",
    "app/api/recharges/[rechargeNo]/proof/route.ts",
    "app/api/recharges/[rechargeNo]/bep20/verify/route.ts",
    "app/api/recharges/[rechargeNo]/trc20/verify/route.ts",
    "app/api/referrals/route.ts",
    "app/api/referrals/transfer-to-balance/route.ts",
    "app/api/refunds/route.ts",
    "app/api/tickets/route.ts",
    "app/api/v1/orders/[orderNo]/route.ts",
    "app/api/v1/products/route.ts",
    "app/api/v1/products/[identifier]/route.ts",
    "app/api/v1/user/assets/route.ts",
    "app/api/order-query/bind/route.ts",
    "app/api/auth/resend-verification/route.ts",
    "app/api/eco-transfer/status/route.ts",
    "app/api/eco-transfer/send-otp/route.ts",
    "app/api/eco-transfer/submit/route.ts",
  ];

  for (const rel of memberOnlyRoutes) {
    const src = read(rel);
    assert.match(src, /isGuestAuthUser|authenticateAgentV1Request/, `${rel} must explicitly reject guest sessions`);
  }
  assert.match(read("lib/auth/agent-v1-auth.ts"), /isGuestAuthUser/);
});

test("guest sessions cannot use wallet balance payment on order creation", () => {
  const src = read("app/api/orders/route.ts");
  assert.match(src, /isGuestAuthUser\(user\)\s*&&\s*paymentMethod\s*===\s*"balance"/);
  assert.match(src, /GUEST_BALANCE_PAYMENT_FORBIDDEN/);
});

test("account security send-code enforces fresh server-side Turnstile verification (no replayable pass cookie)", () => {
  const sendCodeSrc = read("app/api/account/security/send-code/route.ts");
  assert.match(sendCodeSrc, /isTurnstileConfigured/);
  assert.match(sendCodeSrc, /verifyTurnstileToken/);
  assert.doesNotMatch(sendCodeSrc, /hasValidTurnstilePassCookie/);
});

test("order cancel and payment close routes enforce rate limiting", () => {
  assert.match(read("app/api/orders/[orderNo]/route.ts"), /checkRateLimit/);
  assert.match(read("app/api/payments/close/route.ts"), /checkRateLimit/);
});

test("homepage bottom guarantee strip avoids !grid-cols-1 conflict with sm:border-l", () => {
  const src = `${read("app/page.tsx")}\n${read("components/home/HomePageClient.tsx")}`;
  const flagship = read("components/home/FlagshipHomeExperience.tsx");
  assert.doesNotMatch(src, /isMobile\s*&&\s*"!grid-cols-1 !gap-2"/);
  assert.doesNotMatch(flagship, /isMobile\s*&&\s*"!grid-cols-1 !gap-2"/);
  assert.match(flagship, /md:grid-cols-3/);
});

test("API merchant application requires target website and at least one server IP on both client and server", () => {
  const pageSrc = read("app/account/api/page.tsx");
  const routeSrc = read("app/api/account/agent-api/route.ts");
  assert.match(pageSrc, /承接网站 \/ 对接平台（名称及网址）/);
  assert.match(pageSrc, /if \(ipsParsed\.length === 0\)/);
  assert.match(pageSrc, /id="applyIps"[\s\S]*?required/);
  assert.doesNotMatch(pageSrc, /拟加白的服务器公网 IP \/ CIDR（选填/);
  assert.match(routeSrc, /if \(rawIps\.length === 0\)[\s\S]*?status:\s*400/);
});
