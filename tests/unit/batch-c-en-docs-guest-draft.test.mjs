import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  buildGuestLoginUrl,
  DEFAULT_GUEST_DRAFT_TTL_MS,
  GUEST_DRAFT_KEYS,
  MAX_GUEST_DRAFT_BYTES,
  parseGuestDraft,
  sanitizeInternalReturnPath,
  serializeGuestDraft,
} from "../../lib/browser/guest-draft.mjs";

const ROOT = process.cwd();
const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");

test("[Guest Draft] sanitizeInternalReturnPath & buildGuestLoginUrl preserve /en & query and block open redirects", () => {
  assert.equal(sanitizeInternalReturnPath("/api-otp", "?tab=buy"), "/api-otp?tab=buy");
  assert.equal(sanitizeInternalReturnPath("/en/api-otp", "foo=1"), "/en/api-otp?foo=1");
  assert.equal(
    sanitizeInternalReturnPath("/tickets", "?order=JL123", { compose: "1" }),
    "/tickets?order=JL123&compose=1"
  );
  assert.equal(
    buildGuestLoginUrl("/en/temp-phone", "?tab=buy"),
    "/login?redirect=%2Fen%2Ftemp-phone%3Ftab%3Dbuy"
  );

  // Open redirects & internal prefixes MUST fall back to "/"
  for (const bad of [
    "//evil.com/phish",
    "https://evil.com/phish",
    "http://evil.com",
    "javascript:alert(1)",
    "/\\evil.com",
    "\\evil.com",
    "/api/orders",
    "/_next/static/chunk.js",
  ]) {
    assert.equal(sanitizeInternalReturnPath(bad, "?x=1"), "/", `Expected open redirect blocked: ${bad}`);
  }
});

test("[Guest Draft] serializeGuestDraft & parseGuestDraft enforce version, TTL, and byte cap", () => {
  const now = 1_767_000_000_000;
  const raw = serializeGuestDraft({ selectedCode: "g_api_claude", quantity: 3 }, now, DEFAULT_GUEST_DRAFT_TTL_MS);
  assert.ok(raw, "valid draft must serialize");
  assert.deepEqual(parseGuestDraft(raw, now + 1000), { selectedCode: "g_api_claude", quantity: 3 });
  assert.equal(parseGuestDraft(raw, now + DEFAULT_GUEST_DRAFT_TTL_MS + 1), null, "expired draft must return null");
  assert.equal(parseGuestDraft(JSON.stringify({ v: 2, expiresAt: now + 99999, data: {} }), now), null);
  assert.equal(parseGuestDraft("{not-json", now), null);

  const huge = { description: "x".repeat(MAX_GUEST_DRAFT_BYTES + 100) };
  assert.equal(serializeGuestDraft(huge, now), null, "oversized draft must be rejected");

  assert.equal(GUEST_DRAFT_KEYS.API_OTP, "jianlian_guest_draft_api_otp_v1");
  assert.equal(GUEST_DRAFT_KEYS.TEMP_PHONE, "jianlian_guest_draft_temp_phone_v1");
  assert.equal(GUEST_DRAFT_KEYS.TICKET, "jianlian_guest_draft_ticket_v1");
});

test("[EN API Docs] native bilingual wiring, zero stale counts/draft labels, and full *En spec coverage", () => {
  const zhPage = read("app/api-docs/page.tsx");
  const enPage = read("app/en/api-docs/page.tsx");
  assert.match(zhPage, /initialLocale="zh-CN"/);
  assert.match(enPage, /initialLocale="en"/);

  const client = read("components/docs/ApiDocsClient.tsx");
  assert.match(client, /useStorefrontLocale/);
  assert.match(client, /data-no-translate="true"/);
  assert.match(client, /<AcgSharedDocsSection isEn=\{isEn\} \/>/);
  assert.match(client, /setDujiaoLocale\(isEn \? "en" : "zh"\)/);
  assert.match(client, /REST API v1 \(6 接口\)/);
  assert.match(client, /REST API v1 \(6 Live\)/);
  assert.doesNotMatch(client, /REST API v1 \(4 接口\)/);
  assert.doesNotMatch(client, /4 \/ 4 生产在线/);
  assert.doesNotMatch(client, /展开规划草案/);
  assert.doesNotMatch(client, /避免 AI 误调未公开的下单接口/);
  assert.doesNotMatch(client, /联系客服 TG 开通/);

  const acg = read("components/docs/AcgSharedDocsSection.tsx");
  assert.match(acg, /isEn = false/);
  assert.match(acg, /ACG-Faka \(V3\.1\.2\) No-Code Direct Supply/);
  assert.match(acg, /ACG-Faka Local MD5 Signature Debugger/);

  const spec = read("lib/docs/api-v1-spec.ts");
  assert.doesNotMatch(spec, /且未调用未公网开放的预约定制接口/);
  assert.doesNotMatch(spec, /Custom-enabled gateway only/);
  assert.doesNotMatch(spec, /After Custom Activation/);
  assert.match(spec, /titleEn: "Connectivity check & balance query"/);
  assert.match(spec, /layerEn: "Layer 2 · B2B Order Create IP Guard"/);
  assert.match(spec, /summaryEn: "Paginated merchant order list/);
  assert.match(spec, /summaryEn: "Purchase email OTP mailboxes from balance/);

  const llmsRoute = read("app/api-docs/llms.txt/route.ts");
  assert.match(llmsRoute, /live-30-endpoints-full-contract/);
});

test("[Package C] /api-otp defaults to qty 1 and all 3 guest flows save drafts before login redirect", () => {
  const apiOtp = read("components/api-otp/ApiOtpWorkspaceClient.tsx");
  assert.match(apiOtp, /GUEST_DRAFT_KEYS\.API_OTP/);
  assert.match(apiOtp, /buildGuestLoginUrl\(pathname \|\| "\/api-otp"/);
  assert.match(apiOtp, /setQuantity\(target && target\.stock > 0 \? 1 : 0\)/);
  assert.match(apiOtp, /setQuantity\(item\.stock > 0 \? 1 : 0\)/);
  assert.match(apiOtp, /setQuantity\(selectedService && selectedService\.stock > 0 \? 1 : 0\)/);
  assert.match(apiOtp, /clearGuestDraft\(GUEST_DRAFT_KEYS\.API_OTP\)/);

  const tempPhone = read("components/temp-phone/TempPhoneWorkspaceClient.tsx");
  assert.match(tempPhone, /GUEST_DRAFT_KEYS\.TEMP_PHONE/);
  assert.match(tempPhone, /buildGuestLoginUrl\(pathname \|\| "\/temp-phone"/);
  assert.match(tempPhone, /pendingDraftOfferKeyRef/);
  assert.match(tempPhone, /clearGuestDraft\(GUEST_DRAFT_KEYS\.TEMP_PHONE\)/);
  // Ensure guest login redirect happens BEFORE contactEmail format validation
  const checkoutStart = tempPhone.indexOf("const handleCheckout = async () => {");
  assert.ok(checkoutStart > 0);
  const checkoutSlice = tempPhone.slice(checkoutStart, checkoutStart + 1200);
  const loginCheckIdx = checkoutSlice.indexOf("if (!isLoggedIn)");
  const emailCheckIdx = checkoutSlice.indexOf("const cleanEmail = contactEmail.trim();");
  assert.ok(loginCheckIdx > 0 && emailCheckIdx > loginCheckIdx, "temp-phone login redirect must precede email validation");

  const tickets = read("components/support/TicketsCenterClient.tsx");
  assert.match(tickets, /GUEST_DRAFT_KEYS\.TICKET/);
  assert.match(tickets, /buildGuestLoginUrl\(pathname \|\| "\/tickets", search, \{ compose: "1" \}\)/);
  assert.match(tickets, /noValidate=\{!isAuthenticated\}/);
  assert.match(tickets, /clearGuestDraft\(GUEST_DRAFT_KEYS\.TICKET\)/);
  assert.match(tickets, /已恢复工单内容，请重新选择图片或附件后再提交/);
});
