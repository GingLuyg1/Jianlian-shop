import assert from "node:assert/strict";
import fs from "node:fs";
import { isIP } from "node:net";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

import {
  GUEST_EMAIL_PATTERN,
  isEligibleOrphanGuestUser,
} from "../../scripts/cleanup-orphan-guests.mjs";

const ROOT = process.cwd();

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function loadTsWithAllowlist(relPath, extraRequires = {}) {
  const fullPath = path.join(ROOT, relPath);
  const transpiled = ts.transpileModule(fs.readFileSync(fullPath, "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const mod = { exports: {} };
  const customRequire = (name) => {
    if (name === "server-only") return {};
    if (name === "node:net") return { isIP };
    if (name in extraRequires) return extraRequires[name];
    throw new Error(`Unexpected runtime require in test: ${name}`);
  };
  new Function("require", "module", "exports", "process", transpiled)(customRequire, mod, mod.exports, process);
  return mod.exports;
}

test("Resend HTTP upgrade supports headers/tags with anti-threading X-Entity-Ref-ID, Auto-Submitted, ASCII sanitization, and zero PII", () => {
  const typesSrc = readText("lib/email/types.ts");
  assert.match(typesSrc, /headers\?:\s*Record<string,\s*string>/);
  assert.match(typesSrc, /tags\?:\s*SendEmailTag\[\]/);

  const providerSrc = readText("lib/email/provider.ts");
  assert.match(providerSrc, /"X-Entity-Ref-ID":\s*entityRef/);
  assert.match(providerSrc, /"Auto-Submitted":\s*"auto-generated"/);
  assert.match(providerSrc, /sanitizeResendHeaders/);
  assert.match(providerSrc, /sanitizeResendTags/);
  assert.match(providerSrc, /tag\.value\.includes\("@"\)/);
  assert.match(providerSrc, /payload\.tags = sanitizedTags/);
});

test("Auth OTP email templates render bilingual inline-CSS HTML & plain text aligned with Reply-To: Xilu@jianlian.shop", () => {
  const { renderAuthOtpEmail } = loadTsWithAllowlist("lib/email/auth-otp-templates.ts");
  const purposes = [
    "register",
    "forgot_password",
    "change_email_current",
    "change_email_new",
    "reset_password",
    "order_query",
  ];

  for (const purpose of purposes) {
    const rendered = renderAuthOtpEmail({ purpose, code: "842916", expiresMinutes: 10 });
    assert.match(rendered.subject, /842916/);
    assert.equal(rendered.replyTo, "Xilu@jianlian.shop");
    assert.doesNotMatch(rendered.html, /<style[\s>]/i, `${purpose} template must use inline CSS only`);
    assert.match(rendered.html, /style="/);
    assert.match(rendered.html, /842916/);
    assert.match(rendered.html, /Xilu@jianlian\.shop/);
    assert.match(rendered.html, /Valid for 10 minutes/);
    assert.match(rendered.html, /有效期 10 分钟/);
    assert.doesNotMatch(rendered.html, /请勿直接回复/);
    assert.match(rendered.text, /842916/);
    assert.match(rendered.text, /Xilu@jianlian\.shop/);
    assert.match(rendered.text, /Reply directly to this email/);
  }
});

test("Trusted client IP extraction honors TRUSTED_PROXY_MODE, validates with node:net isIP(), and never trusts spoofed x-forwarded-for[0]", () => {
  const {
    getTrustedClientIp,
    getTrustedClientIpOrUnknown,
    getTrustedProxyMode,
    normalizeValidIp,
  } = loadTsWithAllowlist("lib/security/client-ip.ts");

  const makeReq = (headersObj) => ({
    headers: new Headers(headersObj),
  });

  // Default mode: cloudflare_nginx
  assert.equal(getTrustedProxyMode({}), "cloudflare_nginx");
  assert.equal(getTrustedProxyMode({ TRUSTED_PROXY_MODE: "invalid-mode" }), "cloudflare_nginx");

  // Spoofed XFF must never beat cf-connecting-ip or x-real-ip
  const spoofedCfReq = makeReq({
    "x-forwarded-for": "1.1.1.1, 2.2.2.2",
    "cf-connecting-ip": "198.51.100.42",
    "x-real-ip": "203.0.113.9",
  });
  assert.equal(getTrustedClientIp(spoofedCfReq, { mode: "cloudflare_nginx" }), "198.51.100.42");
  assert.equal(getTrustedClientIp(spoofedCfReq, { mode: "cloudflare" }), "198.51.100.42");
  assert.equal(getTrustedClientIp(spoofedCfReq, { mode: "nginx" }), "203.0.113.9");
  assert.equal(getTrustedClientIp(spoofedCfReq, { mode: "direct" }), null);
  assert.equal(getTrustedClientIpOrUnknown(spoofedCfReq, { mode: "direct" }), "unknown");

  // XFF-only request without trusted CF or Nginx headers is rejected (null)
  const xffOnlyReq = makeReq({ "x-forwarded-for": "198.51.100.99" });
  assert.equal(getTrustedClientIp(xffOnlyReq, { mode: "cloudflare_nginx" }), null);

  // Invalid IP strings rejected by node:net isIP(); valid IPv4:port / [IPv6]:port normalized
  assert.equal(normalizeValidIp("not-an-ip"), null);
  assert.equal(normalizeValidIp("999.999.999.999"), null);
  assert.equal(normalizeValidIp("203.0.113.5:54321"), "203.0.113.5");
  assert.equal(normalizeValidIp("[2001:db8::1]:443"), "2001:db8::1");

  // All 9 call sites consolidated onto lib/security/client-ip.ts
  const consolidatedFiles = [
    "lib/security/rate-limit.ts",
    "app/api/analytics/page-view/route.ts",
    "app/api/tools/network-check/route.ts",
    "lib/auth/agent-v1-auth.ts",
    "lib/payments/request-client-ip.ts",
    "lib/risk/risk-service.ts",
    "lib/admin/audit-log-service.ts",
    "lib/legal/legal-service.ts",
    "app/api/admin/global-search/route.ts",
  ];
  for (const rel of consolidatedFiles) {
    const src = readText(rel);
    assert.match(src, /@\/lib\/security\/client-ip/, `${rel} must use unified lib/security/client-ip`);
    assert.doesNotMatch(src, /x-forwarded-for/i, `${rel} must not parse x-forwarded-for directly`);
  }
});

test("Persistent auth OTP service and 4 direct-Resend auth routes align with cross-workpack DB contract and safety invariants", () => {
  const otpSvc = readText("lib/auth/auth-email-otp-service.ts");
  assert.match(otpSvc, /\.from\("auth_email_otps"\)/);
  assert.match(otpSvc, /rpc\("auth_lookup_user_by_email"/);
  assert.match(otpSvc, /rpc\("auth_revoke_user_sessions"/);
  assert.match(otpSvc, /timingSafeEqual/);
  assert.match(otpSvc, /42883/);
  assert.match(otpSvc, /PGRST202/);
  assert.match(otpSvc, /\.neq\("status",\s*"failed"\)/);
  assert.match(otpSvc, /\.eq\("attempt_count",\s*observedAttempts\)/);
  assert.doesNotMatch(otpSvc, /new Map\s*</);

  const regSend = readText("app/api/auth/register/send-code/route.ts");
  assert.match(regSend, /validateRegistrationEmailServer/);
  assert.match(regSend, /verifyTurnstileToken/);
  assert.match(regSend, /lookupAuthUserByEmail/);
  assert.match(regSend, /EMAIL_ALREADY_REGISTERED/);
  assert.match(regSend, /issueAuthEmailOtp/);
  assert.doesNotMatch(regSend, /hasValidTurnstilePassCookie/);

  const regComplete = readText("app/api/auth/register/complete/route.ts");
  const pwdCheckIdx = regComplete.indexOf("validateAuthPassword(password)");
  const otpConsumeIdx = regComplete.indexOf("verifyAndConsumeAuthEmailOtp(");
  assert.ok(pwdCheckIdx > 0 && otpConsumeIdx > pwdCheckIdx, "password must be validated before consuming register OTP");
  assert.match(regComplete, /validateRegistrationEmailServer/);
  assert.match(regComplete, /admin\.createUser/);
  assert.match(regComplete, /email_confirm:\s*true/);
  assert.match(regComplete, /inviteWarning/);

  const forgotSend = readText("app/api/auth/forgot-password/send-code/route.ts");
  assert.match(forgotSend, /verifyTurnstileToken/);
  assert.match(forgotSend, /lookupAuthUserByEmail/);
  assert.match(forgotSend, /lookup\.isGuest/);
  assert.match(forgotSend, /issueAuthEmailOtp/);
  assert.doesNotMatch(forgotSend, /hasValidTurnstilePassCookie/);

  const forgotReset = readText("app/api/auth/forgot-password/reset/route.ts");
  const fpPwdIdx = forgotReset.indexOf("validateAuthPassword(newPassword)");
  const fpOtpIdx = forgotReset.indexOf("verifyAndConsumeAuthEmailOtp(");
  assert.ok(fpPwdIdx > 0 && fpOtpIdx > fpPwdIdx, "password must be validated before consuming forgot-password OTP");
  assert.match(forgotReset, /lookup\.isGuest/);
  assert.match(forgotReset, /admin\.updateUserById/);
  assert.match(forgotReset, /revokeAuthUserSessions/);
});

test("Account security routes & order-query enforce fresh Turnstile, 72-byte passwords, disposable blocking, non-burning checks, and session revocation", () => {
  const secReset = readText("app/api/account/security/reset-password-by-code/route.ts");
  assert.match(secReset, /validateAuthPassword/);
  assert.match(secReset, /isGuestAuthUser/);
  assert.match(secReset, /revokeAuthUserSessions/);
  const svcCheckIdx = secReset.indexOf("getSupabaseServiceRoleClient()");
  const verifyIdx = secReset.indexOf("await verifyEmailCode(");
  assert.ok(svcCheckIdx > 0 && verifyIdx > svcCheckIdx, "service role check must run before consuming password-reset OTP");

  const changeEmail = readText("app/api/account/security/change-email/route.ts");
  assert.match(changeEmail, /validateRegistrationEmailServer\(newEmail\)/);
  assert.match(changeEmail, /email_changed_at:\s*nowIso/);
  const updateAuthIdx = changeEmail.indexOf("service.auth.admin.updateUserById");
  const consumeIdx = changeEmail.indexOf("consumeEmailCode(");
  assert.ok(updateAuthIdx > 0 && consumeIdx > updateAuthIdx, "change-email must only consume codes after updateUserById succeeds");

  const orderQuery = readText("app/api/order-query/route.ts");
  assert.doesNotMatch(orderQuery, /createTurnstilePass|verifyTurnstilePass|turnstilePass/);
  assert.match(orderQuery, /await verifyEmailCode\(/);
  assert.match(orderQuery, /isSyntheticGuestEmail/);
});

test("Internal email worker route enforces loopback source, rate limiting, bounded body, and systemd timer uses stdin Bearer auth", () => {
  const workerRoute = readText("app/api/internal/email/process/route.ts");
  assert.match(workerRoute, /cf-connecting-ip/);
  assert.match(workerRoute, /cf-ray/);
  assert.match(workerRoute, /EMAIL_WORKER_SOURCE_FORBIDDEN/);
  assert.match(workerRoute, /checkRateLimit\(\s*"internal_task_ip"/);
  assert.match(workerRoute, /checkRateLimit\(\s*"email_delivery_worker"/);
  assert.match(workerRoute, /readBoundedRawBytes\(request,\s*8 \* 1024\)/);

  const serviceUnit = readText("ops/systemd/jianlian-email-delivery-worker.service");
  assert.match(serviceUnit, /flock -n -E 0 \/run\/lock\/jianlian-email-delivery-worker\.lock/);
  assert.match(serviceUnit, /X-Email-Worker-Secret:\$\$EMAIL_WORKER_SECRET/);
  assert.match(serviceUnit, /-K -/);
  assert.match(serviceUnit, /127\.0\.0\.1:3001/);
  assert.match(serviceUnit, /\/api\/internal\/email\/process/);
  const execLine = serviceUnit.split(/\r?\n/).find((l) => l.startsWith("ExecStart=")) || "";
  assert.doesNotMatch(execLine, /\\|%/, "systemd ExecStart must avoid backslashes and % specifiers");

  const timerUnit = readText("ops/systemd/jianlian-email-delivery-worker.timer");
  assert.match(timerUnit, /OnUnitInactiveSec=1min/);
  assert.match(timerUnit, /Unit=jianlian-email-delivery-worker\.service/);
});

test("Frontend auth pages wire new Resend OTP flows, PASSWORD_RECOVERY listener, guest blocking, and 8-72 byte password guidance", () => {
  const forgotPage = readText("app/forgot-password/page.tsx");
  assert.match(forgotPage, /\/api\/auth\/forgot-password\/send-code/);
  assert.match(forgotPage, /\/api\/auth\/forgot-password\/reset/);
  assert.doesNotMatch(forgotPage, /resetPasswordForEmail/);
  assert.match(forgotPage, /PASSWORD_POLICY_DESCRIPTION/);

  const resetPage = readText("app/reset-password/page.tsx");
  assert.match(resetPage, /onAuthStateChange/);
  assert.match(resetPage, /PASSWORD_RECOVERY/);
  assert.match(resetPage, /isGuestAuthUser/);
  assert.match(resetPage, /PASSWORD_POLICY_DESCRIPTION/);
  assert.match(resetPage, /validateAuthPassword/);

  const authScreen = readText("components/auth/AuthScreen.tsx");
  assert.match(authScreen, /if \(!password\)/);
  assert.match(authScreen, /isGuestAuthUser\(signInData\.user\)/);
  assert.match(authScreen, /\/api\/auth\/register\/send-code/);
  assert.match(authScreen, /\/api\/auth\/register\/complete/);
});

test("Guest isolation regex, immutable app_metadata, orphan cleanup, order rejection, and Eco risk/config hardening", () => {
  const {
    SYNTHETIC_GUEST_EMAIL_PATTERN,
    isSyntheticGuestEmail,
  } = loadTsWithAllowlist("lib/admin/guest-email.ts");

  assert.equal(SYNTHETIC_GUEST_EMAIL_PATTERN.source, GUEST_EMAIL_PATTERN.source);

  const legacyGuest = "guest_0123456789abcdef@guest.jianlian.shop";
  const isolatedGuest = "guest_0123456789abcdef_0123456789ab@guest.jianlian.shop";
  assert.equal(isSyntheticGuestEmail(legacyGuest), true);
  assert.equal(isSyntheticGuestEmail(isolatedGuest), true);
  assert.equal(isSyntheticGuestEmail("buyer@gmail.com"), false);

  const cutoffMs = Date.parse("2026-01-01T00:00:00Z");
  assert.equal(
    isEligibleOrphanGuestUser(
      { email: isolatedGuest, app_metadata: { is_guest: true }, created_at: "2025-01-01T00:00:00Z" },
      cutoffMs,
    ),
    true,
  );
  assert.equal(
    isEligibleOrphanGuestUser(
      { email: legacyGuest, user_metadata: { is_guest: true }, created_at: "2025-01-01T00:00:00Z" },
      cutoffMs,
    ),
    true,
  );
  assert.equal(
    isEligibleOrphanGuestUser(
      { email: "buyer@gmail.com", app_metadata: { is_guest: false }, created_at: "2025-01-01T00:00:00Z" },
      cutoffMs,
    ),
    false,
  );

  const guestUserLib = readText("lib/auth/guest-user.ts");
  assert.match(guestUserLib, /app_metadata\?\.is_guest === true/);
  assert.match(guestUserLib, /user_metadata\?\.is_guest === true/);

  const guestSession = readText("app/api/auth/guest-session/route.ts");
  assert.match(guestSession, /app_metadata:\s*\{[\s\S]*?is_guest:\s*true/);
  assert.match(guestSession, /deleteUser\(userId\)/);

  const adminUserDetail = readText("app/api/admin/users/[userId]/route.ts");
  assert.match(adminUserDetail, /from "@\/lib\/admin\/guest-email"/);
  assert.match(adminUserDetail, /isSyntheticGuestEmail/);

  const ordersRoute = readText("app/api/orders/route.ts");
  assert.match(ordersRoute, /isSyntheticGuestEmail\(customerEmail\)/);
  assert.match(ordersRoute, /SYNTHETIC_GUEST_EMAIL_FORBIDDEN/);
  assert.match(ordersRoute, /rawCustomerEmail\.toLowerCase\(\)/);

  for (const ecoRoute of [
    "app/api/eco-transfer/status/route.ts",
    "app/api/eco-transfer/send-otp/route.ts",
    "app/api/eco-transfer/submit/route.ts",
  ]) {
    const src = readText(ecoRoute);
    assert.match(src, /assertUserBusinessAllowed/, `${ecoRoute} must enforce server-side account/risk guard`);
  }

  const ecoConfig = readText("lib/eco-transfer/config.ts");
  assert.match(ecoConfig, /XILU_ECO_HUB_BASE_URL\s*\|\|\s*process\.env\.XILU_ECO_HUB_URL/);
});
