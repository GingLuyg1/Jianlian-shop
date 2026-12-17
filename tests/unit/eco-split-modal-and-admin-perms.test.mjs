import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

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

function readRel(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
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

  // 7. Route wiring contracts for send-otp & status
  const sendOtpRoute = readRel("app/api/eco-transfer/send-otp/route.ts");
  assert.match(sendOtpRoute, /getTurnstileSecretKey,\s*verifyTurnstileToken/);
  assert.match(sendOtpRoute, /verifyTurnstileToken\(rawTurnstileToken,\s*getClientIp\(request\)/);
  assert.match(sendOtpRoute, /requireWhenSecretPresent:\s*true/);
  assert.doesNotMatch(sendOtpRoute, /hasValidTurnstilePassCookie/);

  const statusRoute = readRel("app/api/eco-transfer/status/route.ts");
  assert.match(statusRoute, /turnstileEnabled:\s*isTurnstileConfigured\(\)/);
  assert.match(statusRoute, /turnstileSiteKey:\s*getTurnstileSiteKey\(\)/);
  assert.doesNotMatch(statusRoute, /TURNSTILE_SECRET_KEY|getTurnstileSecretKey/);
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
