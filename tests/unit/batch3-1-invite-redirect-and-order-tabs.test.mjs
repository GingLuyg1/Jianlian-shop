import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Invite shortlink and OAuth callback resolve trusted public origin in production", async () => {
  const inviteRoute = read("app/r/[inviteCode]/route.ts");
  assert.match(inviteRoute, /getRequestSiteOrigin\(request\)/);
  assert.match(inviteRoute, /Cache-Control",\s*"no-store"/);
  assert.doesNotMatch(inviteRoute, /new URL\("\/register",\s*request\.url\)/);

  const authCallback = read("app/auth/callback/route.ts");
  assert.match(authCallback, /getAuthSiteOrigin\(getRequestSiteOrigin\(request\)\)/);

  const authScreen = read("components/auth/AuthScreen.tsx");
  assert.match(authScreen, /document\.cookie = `jl_invite_code=/);

  const siteOriginSrc = read("lib/auth/site-origin.ts");
  assert.match(siteOriginSrc, /process\.env\.NODE_ENV !== "production"/);
  assert.match(siteOriginSrc, /export function getRequestSiteOrigin\(request: Request\): string/);
  assert.match(siteOriginSrc, /x-forwarded-host/);
  assert.match(siteOriginSrc, /x-forwarded-proto/);
  assert.match(siteOriginSrc, /return "https:\/\/www\.jianlian\.shop";/);
});

test("Member orders split mall and OTP scopes with distinct primary tabs and API support", () => {
  const orderTypes = read("lib/orders/order-types.ts");
  assert.match(orderTypes, /scopeCounts\?:/);

  const orderQueries = read("lib/orders/order-queries.ts");
  assert.match(orderQueries, /loadUserOtpOrderIdSet/);
  assert.match(orderQueries, /orderScope\?: "all" \| "mall" \| "otp"/);
  assert.match(orderQueries, /api-otp-gmail-service,temp-phone-global-sms/);
  assert.match(orderQueries, /sku_code\.ilike\.fivemail:%/);
  assert.match(orderQueries, /sku_code\.ilike\.fivesim:%/);

  const ordersApi = read("app/api/orders/route.ts");
  assert.match(ordersApi, /url\.searchParams\.get\("scope"\)/);
  assert.match(ordersApi, /orderScope/);

  const ordersPage = read("app/account/orders/page.tsx");
  assert.match(ordersPage, /data-testid=\{`orders-scope-\$\{scopeTab\.key\}`\}/);
  assert.match(ordersPage, /label:\s*"商城订单"/);
  assert.match(ordersPage, /label:\s*"接码订单"/);
  assert.match(ordersPage, /from-\[#EA580C\] to-\[#D96325\]/);
  assert.match(ordersPage, /scope:\s*orderScope/);
});

test("Remaining small cleanups: EN category localization and batch OTP error status parity", () => {
  const seoContent = read("lib/seo/catalog-seo-content.ts");
  assert.doesNotMatch(
    seoContent,
    /rawPath\.startsWith\("\/products\/category\/"\)\s*\|\|\s*rawPath === "\/products\/sms-code"/
  );
  assert.match(seoContent, /if \(rawPath === "\/products\/sms-code"\)/);

  const batchModal = read("components/tools/ApiBatchOtpToolModal.tsx");
  assert.match(
    batchModal,
    /const pending = currentRows\.filter\(\(r\) => r\.status !== "done" && r\.status !== "expired" && r\.status !== "error"\);/
  );
});
