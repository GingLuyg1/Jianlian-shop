import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

import { evaluateSilentBotRequest } from "../../lib/security/cf-bot-guard-core.mjs";

function makeReq(headers = {}) {
  return { headers: new Headers(headers) };
}

test("silent CF bot guard blocks CLI/automation UAs, bad CF bot/threat scores, verified crawlers, and cross-site forgery", () => {
  for (const ua of [
    "curl/8.4.0",
    "python-requests/2.31.0",
    "Mozilla/5.0 HeadlessChrome/125.0.0.0 Safari/537.36",
    "Go-http-client/2.0",
    "axios/1.7.2",
    "Playwright/1.44",
    "PostmanRuntime/7.39.0",
  ]) {
    const res = evaluateSilentBotRequest(makeReq({ "user-agent": ua }));
    assert.equal(res.ok, false, `Expected UA blocked: ${ua}`);
    assert.equal(res.code, "BOT_AUTOMATION_UA");
  }

  // Missing UA behind Cloudflare
  assert.equal(
    evaluateSilentBotRequest(makeReq({ "cf-ray": "a6c47e00dcb92038-NRT" })).code,
    "BOT_MISSING_UA"
  );

  // Verified crawler attempting POST mutation
  assert.equal(
    evaluateSilentBotRequest(
      makeReq({ "user-agent": "Mozilla/5.0 Chrome/130.0", "cf-verified-bot": "true" })
    ).code,
    "BOT_VERIFIED_CRAWLER"
  );

  // Low Cloudflare Bot Score (< 15)
  assert.equal(
    evaluateSilentBotRequest(
      makeReq({ "user-agent": "Mozilla/5.0 Chrome/130.0", "cf-bot-score": "5" })
    ).code,
    "BOT_CF_LOW_SCORE"
  );

  // High Cloudflare Threat Score (>= 40)
  assert.equal(
    evaluateSilentBotRequest(
      makeReq({ "user-agent": "Mozilla/5.0 Chrome/130.0", "cf-threat-score": "45" })
    ).code,
    "BOT_CF_THREAT_SCORE"
  );

  // Cross-site POST forgery & untrusted Origin
  assert.equal(
    evaluateSilentBotRequest(
      makeReq({ "user-agent": "Mozilla/5.0 Chrome/130.0", "sec-fetch-site": "cross-site" })
    ).code,
    "BOT_CROSS_SITE_FORGERY"
  );
  assert.equal(
    evaluateSilentBotRequest(
      makeReq({ "user-agent": "Mozilla/5.0 Chrome/130.0", origin: "https://evil-script.example" })
    ).code,
    "BOT_UNTRUSTED_ORIGIN"
  );
});

test("silent CF bot guard allows normal desktop, mobile, and WeChat browsers transparently", () => {
  const realBrowsers = [
    {
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "cf-ray": "a6c47e00dcb92038-NRT",
      "cf-bot-score": "92",
      "cf-threat-score": "0",
      "sec-fetch-site": "same-origin",
      origin: "https://www.jianlian.shop",
    },
    {
      "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.50",
      "cf-ray": "a6c47e00dcb92039-HKG",
      origin: "https://www.jianlian.shop",
    },
    {
      "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15",
      origin: "http://localhost:3000",
    },
  ];

  for (const headers of realBrowsers) {
    assert.deepEqual(evaluateSilentBotRequest(makeReq(headers)), { ok: true });
  }
});

test("silent CF bot guard is wired to browser mutation APIs and Checkout Turnstile uses interaction-only silent mode", () => {
  for (const rel of [
    "app/api/orders/route.ts",
    "app/api/recharges/route.ts",
    "app/api/payments/create/route.ts",
    "app/api/auth/guest-session/route.ts",
    "app/api/auth/register/send-code/route.ts",
    "app/api/auth/forgot-password/send-code/route.ts",
  ]) {
    assert.match(readFileSync(rel, "utf8"), /checkSilentBotGuard\(/, `${rel} must invoke checkSilentBotGuard`);
  }

  // Must NEVER block server-to-server Agent v1 API or payment gateway callbacks
  assert.doesNotMatch(readFileSync("app/api/v1/orders/[orderNo]/route.ts", "utf8"), /checkSilentBotGuard/);
  assert.doesNotMatch(readFileSync("app/api/v1/products/route.ts", "utf8"), /checkSilentBotGuard/);
  assert.doesNotMatch(readFileSync("lib/payments/payment-callback-service.ts", "utf8"), /checkSilentBotGuard/);

  // Checkout guest Turnstile runs invisibly in interaction-only mode
  const panelSrc = readFileSync("components/checkout/CheckoutPurchasePanel.tsx", "utf8");
  assert.match(panelSrc, /appearance="interaction-only"/);
  assert.match(panelSrc, /action="guest_checkout"/);
  const widgetSrc = readFileSync("components/security/TurnstileWidget.tsx", "utf8");
  assert.match(widgetSrc, /"before-interactive-callback"/);
  assert.match(widgetSrc, /appearance/);
});

test("fiat AML risk tuning: small unpaid retries & small paid purchases never trigger AML_FIAT_STRUCTURING_BURST, while true structuring & unpaid floods still block", async () => {
  const code = ts.transpileModule(readFileSync("lib/risk/risk-service.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;

  let mockTables = {};
  const makeQuery = (table) => {
    const filters = [];
    const q = {
      select: () => q,
      eq: (col, val) => { filters.push((r) => r[col] === val); return q; },
      neq: (col, val) => { filters.push((r) => r[col] !== val); return q; },
      in: (col, vals) => { filters.push((r) => vals.includes(r[col])); return q; },
      gte: () => q,
      limit: () => q,
      maybeSingle: async () => {
        const rows = (mockTables[table] ?? []).filter((r) => filters.every((fn) => fn(r)));
        return { data: rows[0] ?? null, error: null };
      },
      upsert: () => ({ select: () => ({ maybeSingle: async () => ({ data: { id: "evt-1" }, error: null }) }) }),
      then: (resolve) => {
        const rows = (mockTables[table] ?? []).filter((r) => filters.every((fn) => fn(r)));
        resolve({ data: rows, count: rows.length, error: null });
      },
    };
    return q;
  };
  const fakeDb = { from: (table) => makeQuery(table) };

  const mod = { exports: {} };
  const customRequire = (id) => {
    if (id === "server-only") return {};
    if (id === "crypto") return { createHash: () => ({ update: () => ({ digest: () => "hash" }) }), randomUUID: () => "req-1" };
    if (id === "@/lib/payments/online-payment-policy.mjs") return { isOnlineFiatChannel: (c) => ["alipay", "alipay_invoice", "wechat", "wechat_pay"].includes(c) };
    if (id === "@/lib/security/client-ip") return { getTrustedClientIp: () => "172.235.240.12" };
    if (id === "@/lib/supabase/service-role") return { getSupabaseServiceRoleClient: () => fakeDb };
    if (id === "@/lib/risk/customer-trust-service") return { resolveUserPaymentTrustProfile: async () => null };
    throw new Error(`Unexpected require: ${id}`);
  };
  new Function("require", "module", "exports", code)(customRequire, mod, mod.exports);
  const { evaluateOrderRisk } = mod.exports;

  const nowIso = new Date().toISOString();
  const futureIso = new Date(Date.now() + 600_000).toISOString();
  const baseInput = {
    supabase: fakeDb,
    userId: "u-buyer",
    customerEmail: "19050113865@163.com",
    paymentChannel: "alipay",
    accountCreatedAt: nowIso,
    trustProfile: {
      tierCode: "guest",
      singleLimitCny: 300,
      hourlyLimitCny: 600,
      weeklyLimitCny: 1500,
      newAccount24hLimitCny: 600,
      bypassNewAccountRisk: false,
      isGuest: true,
      isNewAccount: true,
      newAccountRestricted: true,
    },
  };

  // Scenario 1 (exact 19050113865@163.com incident): 2 unpaid small orders (¥8.74 + ¥2.20) + 3rd attempt (¥2.20) -> MUST ALLOW!
  mockTables = {
    admin_users: [],
    profiles: [{ id: "u-buyer", risk_status: "normal", created_at: nowIso, registration_ip: "172.235.240.12" }],
    orders: [
      { id: "o1", user_id: "u-buyer", total_amount: 8.74, status: "pending_payment", payment_status: "unpaid", payment_method: "alipay", created_at: nowIso },
      { id: "o2", user_id: "u-buyer", total_amount: 2.2, status: "pending_payment", payment_status: "unpaid", payment_method: "alipay", created_at: nowIso },
    ],
    account_recharges: [],
    payment_sessions: [
      { id: "s1", user_id: "u-buyer", business_type: "order", business_id: "o1", provider: "snpay", status: "pending", provider_order_no: "SN1", expires_at: futureIso, created_at: nowIso },
      { id: "s2", user_id: "u-buyer", business_type: "order", business_id: "o2", provider: "snpay", status: "pending", provider_order_no: "SN2", expires_at: futureIso, created_at: nowIso },
    ],
  };
  const r1 = await evaluateOrderRisk({ ...baseInput, orderAmount: 2.2 });
  assert.equal(r1.recommended_action, "allow", `2 small unpaid retries must be allowed, got: ${JSON.stringify(r1.matched_rules)}`);

  // Scenario 2: 2 small PAID orders (¥5 + ¥10) + 3rd small order (¥20, total ¥35 < ¥300) -> MUST ALLOW!
  mockTables.orders = [
    { id: "o1", user_id: "u-buyer", total_amount: 5, status: "completed", payment_status: "paid", payment_method: "alipay", created_at: nowIso },
    { id: "o2", user_id: "u-buyer", total_amount: 10, status: "completed", payment_status: "paid", payment_method: "alipay", created_at: nowIso },
  ];
  mockTables.payment_sessions = [];
  const r2 = await evaluateOrderRisk({ ...baseInput, orderAmount: 20 });
  assert.equal(r2.recommended_action, "allow", `3 small paid orders totaling ¥35 must be allowed, got: ${JSON.stringify(r2.matched_rules)}`);

  // Scenario 3: True structuring — 2 paid ¥200 orders + 3rd ¥200 attempt (3 tx, ¥600 >= ¥300 in 30m) -> MUST BLOCK!
  mockTables.orders = [
    { id: "o1", user_id: "u-buyer", total_amount: 200, status: "completed", payment_status: "paid", payment_method: "alipay", created_at: nowIso },
    { id: "o2", user_id: "u-buyer", total_amount: 200, status: "completed", payment_status: "paid", payment_method: "alipay", created_at: nowIso },
  ];
  const r3 = await evaluateOrderRisk({ ...baseInput, orderAmount: 200 });
  assert.ok(r3.matched_rules.some((m) => m.rule_code === "AML_FIAT_STRUCTURING_BURST"), "True structuring (3 x ¥200 in 30m) must trigger AML_FIAT_STRUCTURING_BURST");
  assert.equal(r3.recommended_action, "temporarily_block");

  // Scenario 4: Channel-death unpaid flood (4 active unpaid sessions) -> MUST BLOCK via AML_FIAT_UNPAID_BURST!
  mockTables.orders = [];
  mockTables.payment_sessions = [1, 2, 3, 4].map((i) => ({
    id: `s${i}`, user_id: "u-buyer", business_type: "order", business_id: `o${i}`, provider: "snpay", status: "pending", provider_order_no: `SN${i}`, expires_at: futureIso, created_at: nowIso,
  }));
  const r4 = await evaluateOrderRisk({ ...baseInput, orderAmount: 10 });
  assert.ok(r4.matched_rules.some((m) => m.rule_code === "AML_FIAT_UNPAID_BURST"), "4+ active unpaid sessions must trigger AML_FIAT_UNPAID_BURST");
  assert.equal(r4.recommended_action, "temporarily_block");
});
