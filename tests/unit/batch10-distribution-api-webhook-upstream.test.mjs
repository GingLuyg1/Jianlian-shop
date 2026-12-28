import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  decryptAgentSecret,
  encryptAgentSecret,
  generateWebhookSecret,
  signAgentWebhookPayload,
  verifyAgentWebhookSignature,
} from "../../lib/v1/agent-secret-crypto.mjs";
import {
  assertPublicWebhookHost,
  isPublicIpAddress,
  validateWebhookUrlSyntax,
} from "../../lib/v1/webhook-ssrf-guard.mjs";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Batch 10.1: migration SQL is transactional, deny-all RLS, and service_role-only", () => {
  const sql = read("supabase/migrations/20261227160000_agent_distribution_webhook_and_upstream.sql");
  assert.match(sql, /\bbegin;/i);
  assert.match(sql, /\bcommit;/i);
  assert.match(sql, /set local lock_timeout = '5s';/i);
  assert.match(sql, /set local statement_timeout = '30s';/i);
  assert.match(sql, /create table if not exists public\.agent_api_credentials/i);
  assert.match(sql, /create table if not exists public\.agent_webhook_deliveries/i);
  assert.match(sql, /alter table public\.agent_api_credentials enable row level security;/i);
  assert.match(sql, /alter table public\.agent_webhook_deliveries enable row level security;/i);
  assert.match(sql, /revoke all on public\.agent_api_credentials from public, anon, authenticated;/i);
  assert.match(sql, /revoke all on public\.agent_webhook_deliveries from public, anon, authenticated;/i);
  assert.match(sql, /grant all on public\.agent_api_credentials to service_role;/i);
  assert.match(sql, /grant all on public\.agent_webhook_deliveries to service_role;/i);
  // Must NOT alter existing agent_applications (which allows authenticated SELECT).
  assert.doesNotMatch(sql, /alter table public\.agent_applications/i);
});

test("Batch 10.2: AES-256-GCM secret encryption round-trip, tamper rejection, and webhook HMAC verification", () => {
  const master = "test-master-key-with-at-least-32-chars-0123456789";
  const raw = "jl_live_abcdef0123456789abcdef0123456789";
  const enc = encryptAgentSecret(raw, master);
  assert.ok(enc.startsWith("v1:"));
  assert.equal(decryptAgentSecret(enc, master), raw);

  // Tampered ciphertext (flip real byte) must fail closed.
  const parts = enc.split(":");
  const tamperedBuf = Buffer.from(parts[3], "base64url");
  tamperedBuf[0] ^= 0xff;
  assert.throws(() => decryptAgentSecret(`${parts[0]}:${parts[1]}:${parts[2]}:${tamperedBuf.toString("base64url")}`, master));
  assert.throws(() => decryptAgentSecret(enc, "wrong-master-key-0123456789abcdef"));

  // Webhook secret generation + constant-time HMAC signature verification.
  const wh = generateWebhookSecret();
  assert.match(wh.raw, /^whsec_[0-9a-f]{48}$/);
  assert.ok(wh.prefix.includes("****"));

  const nowSec = 1735280000;
  const body = JSON.stringify({ event: "order.delivered", order_no: "JL001" });
  const sig = signAgentWebhookPayload(nowSec, body, wh.raw);
  assert.match(sig, /^sha256=[0-9a-f]{64}$/);
  assert.deepEqual(
    verifyAgentWebhookSignature({
      timestamp: nowSec,
      rawBody: body,
      signatureHeader: sig,
      webhookSecret: wh.raw,
      nowUnixSeconds: nowSec + 10,
    }),
    { ok: true, reason: null }
  );
  assert.equal(
    verifyAgentWebhookSignature({
      timestamp: nowSec,
      rawBody: body + " ",
      signatureHeader: sig,
      webhookSecret: wh.raw,
      nowUnixSeconds: nowSec,
    }).ok,
    false
  );
  assert.equal(
    verifyAgentWebhookSignature({
      timestamp: nowSec - 600,
      rawBody: body,
      signatureHeader: sig,
      webhookSecret: wh.raw,
      nowUnixSeconds: nowSec,
    }).ok,
    false
  );
});

test("Batch 10.3: Webhook SSRF guard blocks non-HTTPS, credentials, unusual ports, localhost, and private/metadata IPs", async () => {
  assert.equal(isPublicIpAddress("8.8.8.8"), true);
  assert.equal(isPublicIpAddress("127.0.0.1"), false);
  assert.equal(isPublicIpAddress("10.0.0.1"), false);
  assert.equal(isPublicIpAddress("172.16.0.1"), false);
  assert.equal(isPublicIpAddress("192.168.1.1"), false);
  assert.equal(isPublicIpAddress("169.254.169.254"), false);
  assert.equal(isPublicIpAddress("100.64.0.1"), false);
  assert.equal(isPublicIpAddress("::1"), false);
  assert.equal(isPublicIpAddress("fc00::1"), false);
  assert.equal(isPublicIpAddress("fe80::1"), false);

  assert.equal(validateWebhookUrlSyntax("https://example.com/webhook").ok, true);
  assert.equal(validateWebhookUrlSyntax("http://example.com/webhook").ok, false);
  assert.equal(validateWebhookUrlSyntax("https://user:pass@example.com/webhook").ok, false);
  assert.equal(validateWebhookUrlSyntax("https://example.com:9000/webhook").ok, false);
  assert.equal(validateWebhookUrlSyntax("https://localhost/webhook").ok, false);
  assert.equal(validateWebhookUrlSyntax("https://127.0.0.1/webhook").ok, false);
  assert.equal(validateWebhookUrlSyntax("https://169.254.169.254/latest/meta-data").ok, false);

  const privateDns = await assertPublicWebhookHost("https://evil.example/hook", async () => [
    { address: "10.0.0.5" },
  ]);
  assert.equal(privateDns.ok, false);

  const publicDns = await assertPublicWebhookHost("https://good.example/hook", async () => [
    { address: "1.1.1.1" },
  ]);
  assert.equal(publicDns.ok, true);
});

test("Batch 10.4: all new REST, Upstream, Webhook, and Retry routes exist with strict auth & fail-closed guards", () => {
  const routes = [
    "app/api/v1/orders/route.ts",
    "app/api/v1/orders/create/route.ts",
    "app/api/v1/upstream/ping/route.ts",
    "app/api/v1/upstream/products/route.ts",
    "app/api/v1/upstream/products/[id]/route.ts",
    "app/api/v1/upstream/orders/route.ts",
    "app/api/v1/upstream/orders/[id]/route.ts",
    "app/api/account/agent-api/webhook/route.ts",
    "app/api/internal/agent-webhooks/retry/route.ts",
  ];
  for (const rel of routes) {
    assert.equal(fs.existsSync(path.join(ROOT, rel)), true, `Missing route: ${rel}`);
    assert.match(read(rel), /export const dynamic = "force-dynamic";/, `${rel} must be force-dynamic`);
  }

  // Order list & create enforce merchant bearer + IP whitelist + ownership
  assert.match(read("app/api/v1/orders/route.ts"), /requireMerchantCredentials: true/);
  assert.match(read("app/api/v1/orders/create/route.ts"), /requireMerchantCredentials: true/);
  assert.match(read("app/api/v1/orders/create/route.ts"), /executeDistributionOrder/);
  assert.match(read("app/api/v1/orders/create/route.ts"), /!Number\.isInteger\(rawQuantity\) \|\| rawQuantity < 1 \|\| rawQuantity > 50/);
  assert.match(read("app/api/v1/upstream/orders/route.ts"), /!Number\.isInteger\(rawQuantity\) \|\| rawQuantity < 1 \|\| rawQuantity > 50/);

  // Dujiao upstream auth verifies HMAC + timestamp + IP whitelist
  const djAuth = read("lib/v1/dujiao-upstream-auth.ts");
  assert.match(djAuth, /signDujiaoNextRequest/);
  assert.match(djAuth, /timingSafeEqual/);
  assert.match(djAuth, /ipMatchesWhitelist/);
  assert.match(djAuth, /v1_merchant_api/);

  // Dujiao upstream orders validates callback_url against SSRF and reuses shared order engine
  const djOrders = read("app/api/v1/upstream/orders/route.ts");
  assert.match(djOrders, /validateWebhookUrlSyntax/);
  assert.match(djOrders, /executeDistributionOrder/);

  // Internal webhook retry uses constant-time secret check
  assert.match(read("app/api/internal/agent-webhooks/retry/route.ts"), /timingSafeEqual/);

  // Webhook delivery summaries never persist plaintext card codes
  const whSvc = read("lib/v1/agent-webhook-service.ts");
  const ssrfGuard = read("lib/v1/webhook-ssrf-guard.mjs");
  assert.match(whSvc, /assertPublicWebhookHost/);
  assert.match(whSvc, /postPinnedWebhookHttps\(/);
  assert.match(whSvc, /card_count:\s*cards\.length/);
  assert.match(whSvc, /dujiao_signing:\s*useOverride/);
  assert.match(ssrfGuard, /res\.resume\(\)/);
  assert.match(ssrfGuard, /res\.destroy\(\)/);
  assert.doesNotMatch(whSvc, /target_url\.includes\("callback"\)/);

  // API docs & spec updated to 22 live production endpoints
  const spec = read("lib/docs/api-v1-spec.ts");
  assert.match(spec, /LIVE_BATCH10_ENDPOINTS/);
  assert.match(spec, /\/api\/v1\/orders\/create/);
  assert.match(spec, /\/api\/v1\/upstream\/ping/);
  assert.match(spec, /LIVE PRODUCTION ENDPOINTS \(30 Endpoints\)/);
  assert.match(read("app/account/api/page.tsx"), /AgentWebhookConfigPanel/);
});
