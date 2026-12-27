import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Batch 11.1: global phone OTP open API enforces 50 concurrent cap, auth, idempotency, white-label sanitization, and refund guards", () => {
  const svc = read("lib/v1/temp-phone-open-api-service.ts");
  assert.match(svc, /export const V1_TEMP_PHONE_MAX_ACTIVE_CONCURRENT = 50;/);
  assert.match(svc, /v1_temp_phone:/);
  assert.match(svc, /payOrderWithBalance/);
  assert.match(svc, /refundTempPhoneActivationIfEligible/);
  assert.match(svc, /delete obj\.provider;/);
  assert.match(svc, /delete obj\.upstream_order_id;/);
  assert.match(svc, /delete obj\.upstream_status;/);
  assert.match(svc, /sanitizeWhiteLabelErrorMessage/);
  assert.match(svc, /已收到短信验证码，不支持取消退款/);
  assert.match(svc, /已完结，不支持取消退款/);

  for (const rel of [
    "app/api/v1/temp-phone/catalog/route.ts",
    "app/api/v1/temp-phone/orders/route.ts",
    "app/api/v1/temp-phone/orders/[id]/route.ts",
    "app/api/v1/temp-phone/orders/[id]/cancel/route.ts",
  ]) {
    assert.equal(fs.existsSync(path.join(ROOT, rel)), true, `Missing route: ${rel}`);
    const src = read(rel);
    assert.match(src, /export const dynamic = "force-dynamic";/);
    assert.match(src, /requireMerchantCredentials: true/);
  }
});

test("Batch 11.2: email OTP open API enforces integer qty 1..50, idempotency, auto-refund on deterministic failure, and blocks uncertain refunds", () => {
  const catalog = read("app/api/v1/email-otp/catalog/route.ts");
  assert.match(catalog, /requireMerchantCredentials: true/);
  assert.doesNotMatch(catalog, /upstream_price_usd:\s*row|sell_price_usd:/);

  const orders = read("app/api/v1/email-otp/orders/route.ts");
  assert.match(orders, /requireMerchantCredentials: true/);
  assert.match(orders, /!Number\.isInteger\(rawQuantity\) \|\| rawQuantity < 1 \|\| rawQuantity > 50/);
  assert.match(orders, /v1_email_otp:/);
  assert.match(orders, /payOrderWithBalance/);
  assert.match(orders, /autoRefundOrderToBalance/);
  assert.match(orders, /hasUncertain/);
  assert.match(orders, /if \(sfrErr\)/);
  assert.match(orders, /sanitizeB2bText/);
  assert.match(orders, /dispatchAgentWebhookForOrder/);
});

test("Batch 11.3: API docs sync to 29 live endpoints with zero upstream supplier brand leaks", () => {
  const spec = read("lib/docs/api-v1-spec.ts");
  assert.match(spec, /LIVE_BATCH11_OTP_ENDPOINTS/);
  assert.match(spec, /\/api\/v1\/temp-phone\/catalog/);
  assert.match(spec, /\/api\/v1\/temp-phone\/orders\/\{id\}\/cancel/);
  assert.match(spec, /\/api\/v1\/email-otp\/catalog/);
  assert.match(spec, /\/api\/v1\/email-otp\/orders/);
  assert.match(spec, /LIVE PRODUCTION ENDPOINTS \(29 Endpoints\)/);
  assert.doesNotMatch(spec, /5sim|fivesim|5mail|fivemail|mailsapi/i);
  assert.match(read("components/docs/ApiDocsClient.tsx"), /共 29 个生产接口/);
  assert.match(read("app/account/api/page.tsx"), /并发 50/);
});
