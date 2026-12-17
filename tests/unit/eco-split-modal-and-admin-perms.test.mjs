import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import esbuild from "esbuild";

import {
  getTurnstileSecretKeyFromEnv,
  getTurnstileSiteKeyFromEnv,
  isTurnstileConfiguredFromEnv,
  verifyTurnstileTokenWithOptions,
} from "../../lib/security/turnstile-verify.mjs";
import { ADMIN_MODULE_PERMISSION_KEYS } from "../../lib/admin/admin-module-permissions.mjs";
import {
  FIVEMAIL_OTP_EXPIRED_REASONS,
  getOtpExpiredReasonMeta,
  normalizeOtpExpiredReason,
  resolveOtpExpiredReasonFromAccess,
} from "../../lib/providers/fivemail/otp-expiry-ui.mjs";
import {
  PUBLIC_OTP_LINK_MAX_AGE_MS,
  PUBLIC_OTP_UPSTREAM_POLL_WINDOW_MS,
  evaluatePublicOtpAccess,
} from "../../lib/providers/fivemail/public-otp-access.mjs";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const require = createRequire(import.meta.url);

function readRel(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function loadTs(relPath, mocks = {}) {
  const fullPath = path.join(ROOT, relPath);
  const source = fs.readFileSync(fullPath, "utf8");
  const { code } = esbuild.transformSync(source, {
    loader: relPath.endsWith(".tsx") ? "tsx" : "ts",
    format: "cjs",
    target: "node20",
    sourcefile: fullPath,
  });
  const mod = { exports: {} };
  const localRequire = (specifier) => {
    if (specifier === "server-only") return {};
    if (Object.prototype.hasOwnProperty.call(mocks, specifier)) {
      return mocks[specifier];
    }
    if (specifier.startsWith("@/")) {
      const resolved = path.join(ROOT, specifier.slice(2));
      for (const ext of ["", ".ts", ".tsx", ".mjs", ".js"]) {
        const candidate = resolved + ext;
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          if (candidate.endsWith(".ts") || candidate.endsWith(".tsx")) {
            return loadTs(path.relative(ROOT, candidate).replaceAll("\\", "/"), mocks);
          }
          return require(candidate);
        }
      }
    }
    return require(specifier);
  };
  const fn = new Function("exports", "require", "module", "__filename", "__dirname", code);
  fn(mod.exports, localRequire, mod, fullPath, path.dirname(fullPath));
  return mod.exports;
}

test("Eco send-otp Turnstile server verification enforces secret-present checks and degrades cleanly when unconfigured", async () => {
  // 1. Unconfigured environment degrades smoothly without breaking existing unit tests
  const skipped = await verifyTurnstileTokenWithOptions("", "1.2.3.4", {
    env: {},
    requireWhenSecretPresent: true,
  });
  assert.deepEqual(skipped, { ok: true, skipped: true });
  assert.equal(getTurnstileSecretKeyFromEnv({}), "");
  assert.equal(getTurnstileSiteKeyFromEnv({}), "");
  assert.equal(isTurnstileConfiguredFromEnv({ TURNSTILE_SECRET_KEY: "sec-only" }), false);

  // 2. TURNSTILE_SECRET_KEY configured -> missing token MUST be rejected
  const missing = await verifyTurnstileTokenWithOptions("   ", "1.2.3.4", {
    env: { TURNSTILE_SECRET_KEY: "secret_test_key" },
    requireWhenSecretPresent: true,
    missingTokenMessage: "请先完成 Cloudflare 人机验证后再获取确认码",
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.code, "TURNSTILE_REQUIRED");
  assert.equal(missing.message, "请先完成 Cloudflare 人机验证后再获取确认码");

  // 3. Invalid token rejected by Cloudflare siteverify
  const invalid = await verifyTurnstileTokenWithOptions("bad-token", "1.2.3.4", {
    env: { TURNSTILE_SECRET_KEY: "secret_test_key" },
    requireWhenSecretPresent: true,
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ success: false, "error-codes": ["invalid-input-response"] }),
    }),
  });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.code, "TURNSTILE_INVALID");

  // 4. Upstream 5xx returns TURNSTILE_UPSTREAM_ERROR
  const upstreamErr = await verifyTurnstileTokenWithOptions("tok-500", "1.2.3.4", {
    env: { TURNSTILE_SECRET_KEY: "secret_test_key" },
    requireWhenSecretPresent: true,
    fetchImpl: async () => ({ ok: false, status: 502 }),
  });
  assert.equal(upstreamErr.ok, false);
  assert.equal(upstreamErr.code, "TURNSTILE_UPSTREAM_ERROR");

  // 5. Network failure / timeout returns TURNSTILE_TIMEOUT
  const timeoutRes = await verifyTurnstileTokenWithOptions("tok-timeout", "1.2.3.4", {
    env: { TURNSTILE_SECRET_KEY: "secret_test_key" },
    requireWhenSecretPresent: true,
    fetchImpl: async () => {
      throw new Error("AbortError");
    },
  });
  assert.equal(timeoutRes.ok, false);
  assert.equal(timeoutRes.code, "TURNSTILE_TIMEOUT");

  // 6. Valid token passes and sends secret, response, and remoteip (omitting "unknown")
  let capturedBody = "";
  const passed = await verifyTurnstileTokenWithOptions("valid-cf-token", "203.0.113.8", {
    env: { TURNSTILE_SECRET_KEY: "secret_test_key" },
    requireWhenSecretPresent: true,
    fetchImpl: async (_url, init) => {
      capturedBody = String(init?.body ?? "");
      return { ok: true, json: async () => ({ success: true }) };
    },
  });
  assert.deepEqual(passed, { ok: true });
  const params = new URLSearchParams(capturedBody);
  assert.equal(params.get("secret"), "secret_test_key");
  assert.equal(params.get("response"), "valid-cf-token");
  assert.equal(params.get("remoteip"), "203.0.113.8");

  // 7. Route wiring contracts for send-otp & status (both strictly aligned on isTurnstileConfigured())
  const sendOtpRoute = readRel("app/api/eco-transfer/send-otp/route.ts");
  assert.match(sendOtpRoute, /isTurnstileConfigured,\s*verifyTurnstileToken/);
  assert.match(sendOtpRoute, /if\s*\(\s*isTurnstileConfigured\(\)\s*\)/);
  assert.doesNotMatch(sendOtpRoute, /getTurnstileSecretKey/);
  assert.match(sendOtpRoute, /verifyTurnstileToken\(rawTurnstileToken,\s*getClientIp\(request\)/);
  assert.match(sendOtpRoute, /requireWhenSecretPresent:\s*true/);
  assert.doesNotMatch(sendOtpRoute, /hasValidTurnstilePassCookie/);

  const statusRoute = readRel("app/api/eco-transfer/status/route.ts");
  assert.match(statusRoute, /turnstileEnabled:\s*isTurnstileConfigured\(\)/);
  assert.match(statusRoute, /turnstileSiteKey:\s*getTurnstileSiteKey\(\)/);
  assert.doesNotMatch(statusRoute, /TURNSTILE_SECRET_KEY|getTurnstileSecretKey/);
});

test("UI P0/P1 regression: EcoTransferOutModal & TurnstileWidget fix all 7 modal/CF bugs", () => {
  const modal = readRel("components/eco-transfer/EcoTransferOutModal.tsx");
  const turnstile = readRel("components/security/TurnstileWidget.tsx");

  // Bug 1: Never auto-mount TurnstileWidget while typing Step 3 amount; require explicit click on trigger button
  assert.match(modal, /const \[cfChallengeOpen,\s*setCfChallengeOpen\]\s*=\s*useState<boolean>\(false\)/);
  assert.match(modal, /data-testid="eco-cf-trigger-btn"/);
  assert.match(modal, /人机验证并发送确认码/);
  assert.match(modal, /!cfChallengeOpen\s*\?/);

  // Bug 2: Strictly unmount TurnstileWidget when showOtpOverlay is true (no opacity-0 hidden CF layer)
  assert.match(modal, /cfEnabled\s*\?\s*\(\s*showOtpOverlay\s*\?/);
  assert.doesNotMatch(modal, /aria-hidden=\{showOtpOverlay\}/);
  assert.doesNotMatch(modal, /opacity-0/);

  // Bug 3: Never auto-increment cfResetSignal on /send-otp failure; show manual retry button instead
  const sendOtpFailureBlock = modal.slice(
    modal.indexOf("if (!res.ok || !json?.ok || !json.otpId)"),
    modal.indexOf("setOtpId(json.otpId)"),
  );
  assert.doesNotMatch(sendOtpFailureBlock, /setCfResetSignal/);
  assert.match(sendOtpFailureBlock, /setCfSendFailed\(true\)/);
  assert.match(modal, /data-testid="eco-cf-retry-btn"/);
  assert.match(modal, /重新验证/);

  // Bug 4: Clear amountInput on dialog re-open
  const openEffectBlock = modal.slice(modal.indexOf("useEffect(() => {\r\n    if (open)") !== -1 ? modal.indexOf("useEffect(() => {\r\n    if (open)") : modal.indexOf("useEffect(() => {\n    if (open)"), modal.indexOf("}, [open, defaultFundSource"));
  assert.match(openEffectBlock, /setAmountInput\(""\)/);

  // Bug 5: Initial skeleton is live (not dead code) and hides ¥0.00 / — until statusData arrives
  assert.match(modal, /data-testid="eco-transfer-initial-skeleton"/);
  assert.match(modal, /hasLoadedStatusRef/);
  assert.match(modal, /const isInitialLoad = !hasLoadedStatusRef\.current/);

  // Bug 6: eco-cf-reverify-btn respects cooldownSec > 0 || sendingOtp
  assert.match(modal, /data-testid="eco-cf-reverify-btn"[\s\S]{0,160}disabled=\{cooldownSec > 0 \|\| sendingOtp\}/);

  // Bug 7: Monotonic request seq guards against out-of-order targetSite responses & valid Tailwind v3 classes
  assert.match(modal, /statusRequestSeqRef/);
  assert.match(modal, /if \(reqSeq !== statusRequestSeqRef\.current\) return;/);
  assert.doesNotMatch(modal, /\bshadow-2xs\b/);
  assert.doesNotMatch(modal, /\bduration-250\b/);

  // TurnstileWidget error-callback MUST NOT call onExpireRef and must support manual retry
  const errCbIdx = turnstile.lastIndexOf('"error-callback":');
  const errCbBlock = turnstile.slice(errCbIdx, turnstile.indexOf("});", errCbIdx));
  assert.doesNotMatch(errCbBlock, /onExpireRef\.current/);
  assert.match(errCbBlock, /setLoadError\(true\)/);
  assert.match(turnstile, /data-testid="turnstile-manual-retry-btn"/);
});

test("EcoTransferOutModal implements split layout, CF-to-OTP in-place overlay, token-reuse prevention, and strict outbound-only guard", () => {
  const modal = readRel("components/eco-transfer/EcoTransferOutModal.tsx");

  // Split desktop / stacked mobile layout & preserved entry points
  assert.match(modal, /data-testid="eco-transfer-split-layout"/);
  assert.match(modal, /grid-cols-1[\s\S]*lg:grid-cols-\[/);
  assert.match(modal, /data-testid="eco-transfer-left-panel"/);
  assert.match(modal, /data-testid="eco-transfer-right-panel"/);

  // Left panel: outbound-only badge, masked email, fund sources + 72h frozen, strict 2-decimal validation
  assert.match(modal, /单向只出不进/);
  assert.match(modal, /function maskEmailDisplay\(/);
  assert.match(modal, /实充可用余额/);
  assert.match(modal, /满 72h 可转返佣/);
  assert.match(modal, /72h 冻结中/);
  assert.match(modal, /parseYuanToCentsStrict/);

  // Step 4: Turnstile first -> 6-digit email OTP overlays CF box -> reset on change/resend + graceful fallback
  assert.match(modal, /import TurnstileWidget from "@\/components\/security\/TurnstileWidget"/);
  assert.match(modal, /data-testid="eco-otp-verification-box"/);
  assert.match(modal, /data-testid="eco-cf-stage"/);
  assert.match(modal, /data-testid="eco-otp-overlay-stage"/);
  assert.match(modal, /data-testid="eco-otp-fallback-stage"/);
  assert.match(modal, /resetSignal=\{cfResetSignal\}/);
  assert.match(modal, /invalidateOtpAndResetCf/);
  assert.match(modal, /handleResendOrReturnToCf/);
  assert.match(modal, /turnstileToken/);

  // Right panel: rules card + balance transfer records with required status labels & retry button
  assert.match(modal, /data-testid="eco-transfer-rules-card"/);
  assert.match(modal, /规则说明/);
  assert.match(modal, /不可提现、不可开票、不可再转出/);
  assert.match(modal, /超 24 小时未审/);
  assert.match(modal, /data-testid="eco-transfer-records-card"/);
  assert.match(modal, /资金变动记录/);
  assert.match(modal, /人工审核中/);
  assert.match(modal, /已完成/);
  assert.match(modal, /已退回/);
  assert.match(modal, /重试同步审核/);

  // One-way valve zero-inbound guard
  assert.match(modal, /weavetok/);
  assert.match(modal, /naifuair/);
  assert.doesNotMatch(modal, /转入本站|从其他站转入|跨站入账|eco_transfer_in|credit_eco_transfer/);

  // Entry points on /account & /promotion remain unchanged
  assert.match(readRel("app/account/page.tsx"), /<EcoTransferOutModal[\s\S]*defaultFundSource="paid_balance"/);
  assert.match(readRel("app/promotion/page.tsx"), /<EcoTransferOutModal[\s\S]*defaultFundSource="matured_commission"/);

  // Bilingual dictionary coverage
  const dict = readRel("lib/i18n/dictionaries/account-promo.ts");
  for (const phrase of [
    "单向只出不进",
    "满 72h 可转返佣",
    "规则说明",
    "重验并重发",
    "已完成",
    "已退回",
    "暂无跨站单向划转记录",
  ]) {
    assert.ok(dict.includes(`"${phrase}"`), `account-promo.ts missing EN translation for: ${phrase}`);
  }
});

test("Admin settings embeds super_admin-only module permissions panel without creating a top-level menu", () => {
  const settingsRoute = readRel("app/api/admin/settings/route.ts");
  assert.match(settingsRoute, /currentAdmin:/);
  assert.match(settingsRoute, /isSuperAdmin:/);

  const settingsPage = readRel("app/admin/settings/page.tsx");
  assert.match(settingsPage, /AdminModulePermissionsPanel/);
  assert.match(settingsPage, /id:\s*"admin_permissions"/);
  assert.match(settingsPage, /superAdminOnly:\s*true/);
  assert.match(settingsPage, /activeGroup === "admin_permissions" && isSuperAdmin/);

  const panel = readRel("components/admin/settings/AdminModulePermissionsPanel.tsx");
  assert.match(panel, /ADMIN_MODULE_PERMISSION_KEYS/);
  assert.match(panel, /ADMIN_MODULE_PERMISSION_KEYS\.map\(/);
  assert.match(panel, /\/api\/admin\/admin-users/);
  assert.match(panel, /\/api\/admin\/admin-users\/\$\{encodeURIComponent\(row\.user_id\)\}/);
  assert.match(panel, /method:\s*"PATCH"/);
  for (const key of ADMIN_MODULE_PERMISSION_KEYS) {
    assert.ok(panel.includes(`"${key}"`), `AdminModulePermissionsPanel missing metadata for ${key}`);
  }

  const adminUsersRoute = readRel("app/api/admin/admin-users/route.ts");
  assert.match(adminUsersRoute, /requireApiSuperAdmin\(\)/);
  assert.match(adminUsersRoute, /checkRateLimit/);
});

test("5mail API OTP expiry reason mapping & bilingual UI cover revoked, poll_window_expired, and link_expired", () => {
  assert.deepEqual([...FIVEMAIL_OTP_EXPIRED_REASONS], ["revoked", "poll_window_expired", "link_expired"]);
  assert.equal(normalizeOtpExpiredReason("REVOKED"), "revoked");
  assert.equal(normalizeOtpExpiredReason("unknown"), null);

  const now = Date.parse("2026-12-17T12:00:00Z");
  const activeOrder = { status: "delivered", payment_status: "paid" };

  // Refunded -> revoked
  const revokedAccess = evaluatePublicOtpAccess({
    createdAt: new Date(now - 60_000).toISOString(),
    order: { status: "refunded", payment_status: "refunded" },
    nowMs: now,
  });
  assert.equal(resolveOtpExpiredReasonFromAccess(revokedAccess, "done"), "revoked");

  // >30d -> link_expired
  const linkExpiredAccess = evaluatePublicOtpAccess({
    createdAt: new Date(now - PUBLIC_OTP_LINK_MAX_AGE_MS - 5000).toISOString(),
    order: activeOrder,
    nowMs: now,
  });
  assert.equal(resolveOtpExpiredReasonFromAccess(linkExpiredAccess, "done"), "link_expired");

  // >7d and waiting -> poll_window_expired; >7d but already done (<30d) -> still readable (null)
  const pollExpiredAccess = evaluatePublicOtpAccess({
    createdAt: new Date(now - PUBLIC_OTP_UPSTREAM_POLL_WINDOW_MS - 5000).toISOString(),
    order: activeOrder,
    nowMs: now,
  });
  assert.equal(resolveOtpExpiredReasonFromAccess(pollExpiredAccess, "waiting"), "poll_window_expired");
  assert.equal(resolveOtpExpiredReasonFromAccess(pollExpiredAccess, "done"), null);

  // All three reasons have distinct friendly Chinese & English copy and i18n dictionary coverage
  const apiOtpDict = readRel("lib/i18n/dictionaries/api-otp-docs.ts");
  const toolsDict = readRel("lib/i18n/dictionaries/tools-tutorials.ts");
  for (const reason of FIVEMAIL_OTP_EXPIRED_REASONS) {
    const meta = getOtpExpiredReasonMeta(reason);
    assert.equal(meta.reason, reason);
    assert.ok(meta.badge.length > 0 && meta.message.length > 0);
    assert.ok(meta.badgeEn.length > 0 && meta.messageEn.length > 0);
    assert.ok(apiOtpDict.includes(`"${meta.badge}"`), `api-otp-docs.ts missing badge: ${meta.badge}`);
    assert.ok(apiOtpDict.includes(`"${meta.message}"`), `api-otp-docs.ts missing message: ${meta.message}`);
    assert.ok(toolsDict.includes(`"${meta.badge}"`), `tools-tutorials.ts missing badge: ${meta.badge}`);
    assert.ok(toolsDict.includes(`"${meta.message}"`), `tools-tutorials.ts missing message: ${meta.message}`);
  }

  // Wired in API routes, workbench UI, and batch OTP modal
  assert.match(readRel("app/api/api-otp/orders/route.ts"), /evaluatePublicOtpAccess/);
  assert.match(readRel("app/api/api-otp/orders/route.ts"), /resolveOtpExpiredReasonFromAccess/);
  assert.match(readRel("app/api/api-otp/orders/[orderNo]/poll/route.ts"), /evaluatePublicOtpAccess/);
  assert.match(readRel("app/api/api-otp/orders/[orderNo]/poll/route.ts"), /expiredReasons/);
  assert.match(readRel("components/api-otp/ApiOtpWorkspaceClient.tsx"), /getOtpExpiredReasonMeta/);
  assert.match(readRel("components/api-otp/ApiOtpWorkspaceClient.tsx"), /api-otp-expired-notice/);
  assert.match(readRel("components/tools/ApiBatchOtpToolModal.tsx"), /getOtpExpiredReasonMeta/);
  assert.match(readRel("components/tools/ApiBatchOtpToolModal.tsx"), /batch-otp-expired-reason/);
});

test("[5mail P2-9] /api/api-otp/orders/[orderNo]/poll blocks >7d inboxStyle single refresh, skips expired mailSummaries, and unifies cache key by row.id", async () => {
  const nowMs = Date.now();
  const tenDaysAgo = new Date(nowMs - 10 * 24 * 60 * 60 * 1000).toISOString();
  const fortyDaysAgo = new Date(nowMs - 40 * 24 * 60 * 60 * 1000).toISOString();
  const oneHourAgo = new Date(nowMs - 60 * 60 * 1000).toISOString();

  const cachedByMailboxId = new Map([
    ["mb-over7d", { subject: "Old valid mail", from: "a@test.com", snippet: "123456", verifyUrl: null, date: 1 }],
    ["mb-refunded", { subject: "Refunded secret", from: "b@test.com", snippet: "999999", verifyUrl: null, date: 2 }],
    ["mb-over30d", { subject: "Expired 30d secret", from: "c@test.com", snippet: "888888", verifyUrl: null, date: 3 }],
  ]);

  let upstreamFetchCalls = 0;
  let rowsToReturn = [];

  const fakeService = {
    from() {
      const chain = {
        select() { return chain; },
        eq() { return chain; },
        order() { return chain; },
        limit() { return chain; },
        update() { return chain; },
        then(resolve, reject) {
          return Promise.resolve({ data: rowsToReturn, error: null }).then(resolve, reject);
        },
      };
      return chain;
    },
  };

  const pollRoute = loadTs("app/api/api-otp/orders/[orderNo]/poll/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/auth/guest-user": { isGuestAuthUser: () => false },
    "@/lib/security/guest-order-cookie": { hasGuestOrderAccess: () => true },
    "@/lib/security/rate-limit": {
      checkRateLimit: () => ({ allowed: true }),
      getUserRateLimitKey: () => "k",
    },
    "@/lib/supabase/server": {
      hasSupabaseServerConfig: () => true,
      getSupabaseServerClient: () => ({
        auth: { getUser: async () => ({ data: { user: { id: "user-1" } }, error: null }) },
      }),
    },
    "@/lib/supabase/service-role": {
      getSupabaseServiceRoleClient: () => fakeService,
    },
    "@/lib/providers/fivemail/client": {
      cacheFivemailLatestMailForMailbox: (id, mail) => cachedByMailboxId.set(String(id), mail),
      peekCachedFivemailLatestMailByMailboxId: (id) => cachedByMailboxId.get(String(id)) ?? null,
      peekCachedFivemailLatestMail: () => {
        throw new Error("poll route must NOT read cache by upstream_uid");
      },
      isInboxStyleFivemailMailbox: () => true,
      fetchFivemailOtpCode: async () => {
        upstreamFetchCalls += 1;
        return {
          status: "done",
          code: "654321",
          latestMail: { subject: "Fresh", from: "fresh@test.com", snippet: "654321", verifyUrl: null, date: 4 },
        };
      },
    },
  });

  // Case 1: Single-mailbox refresh on done inboxStyle mailbox older than 7 days (<30 days)
  // MUST NOT call upstream 5mail, and still returns cached summary keyed by row.id
  rowsToReturn = [
    {
      id: "mb-over7d",
      email: "a@gmail.com",
      service_code: "g_api_mail",
      upstream_uid: "uid-over7d",
      upstream_url: "https://shop.5mail.io/inbox/list?uid=uid-over7d",
      otp_code: "123456",
      otp_status: "done",
      fetch_count: 1,
      received_at: tenDaysAgo,
      created_at: tenDaysAgo,
      order: { status: "delivered", payment_status: "paid" },
    },
  ];
  const res1 = await pollRoute.POST(
    new Request("http://localhost/api/api-otp/orders/ORD1/poll", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mailboxId: "mb-over7d" }),
    }),
    { params: Promise.resolve({ orderNo: "ORD1" }) },
  );
  const body1 = await res1.json();
  assert.equal(res1.status, 200);
  assert.equal(body1.polled, 0, "done inboxStyle >7d must not poll upstream");
  assert.equal(upstreamFetchCalls, 0);
  assert.equal(body1.mailSummaries["mb-over7d"]?.subject, "Old valid mail");

  // Case 2: Refunded & >30d rows MUST be omitted from mailSummaries even when cached
  rowsToReturn = [
    {
      id: "mb-refunded",
      email: "b@gmail.com",
      service_code: "g_api_mail",
      upstream_uid: "uid-refunded",
      upstream_url: "https://shop.5mail.io/inbox/list?uid=uid-refunded",
      otp_code: "999999",
      otp_status: "done",
      fetch_count: 1,
      received_at: oneHourAgo,
      created_at: oneHourAgo,
      order: { status: "refunded", payment_status: "refunded" },
    },
    {
      id: "mb-over30d",
      email: "c@gmail.com",
      service_code: "g_api_mail",
      upstream_uid: "uid-over30d",
      upstream_url: "https://shop.5mail.io/inbox/list?uid=uid-over30d",
      otp_code: "888888",
      otp_status: "done",
      fetch_count: 1,
      received_at: fortyDaysAgo,
      created_at: fortyDaysAgo,
      order: { status: "delivered", payment_status: "paid" },
    },
  ];
  const res2 = await pollRoute.POST(
    new Request("http://localhost/api/api-otp/orders/ORD2/poll", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    }),
    { params: Promise.resolve({ orderNo: "ORD2" }) },
  );
  const body2 = await res2.json();
  assert.equal(res2.status, 200);
  assert.equal(body2.polled, 0);
  assert.equal(upstreamFetchCalls, 0);
  assert.equal(body2.expiredReasons["mb-refunded"], "revoked");
  assert.equal(body2.expiredReasons["mb-over30d"], "link_expired");
  assert.equal(body2.mailSummaries["mb-refunded"], undefined);
  assert.equal(body2.mailSummaries["mb-over30d"], undefined);
});
