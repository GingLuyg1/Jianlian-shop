import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

import { evaluateSilentBotRequest } from "../../lib/security/cf-bot-guard-core.mjs";
import { TRUST_L0_REGISTERED_LIMIT_CNY } from "../../lib/risk/customer-trust-policy.mjs";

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
      order: () => q,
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

test("fiat AML structuring bug fixes: unpaid pending never inflates paid structuring & admin-trusted whitelist relaxes 30m count while keeping all hard caps", async () => {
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
      gte: (col, val) => {
        const cutoff = Date.parse(String(val));
        if (Number.isFinite(cutoff)) {
          filters.push((r) => {
            const tsVal = Date.parse(String(r[col] ?? ""));
            return Number.isFinite(tsVal) && tsVal >= cutoff;
          });
        }
        return q;
      },
      order: () => q,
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
    if (id === "@/lib/security/client-ip") return { getTrustedClientIp: () => "203.0.113.42" };
    if (id === "@/lib/supabase/service-role") return { getSupabaseServiceRoleClient: () => fakeDb };
    if (id === "@/lib/risk/customer-trust-service") return { resolveUserPaymentTrustProfile: async () => null };
    throw new Error(`Unexpected require: ${id}`);
  };
  new Function("require", "module", "exports", code)(customRequire, mod, mod.exports);
  const {
    evaluateOrderRisk,
    evaluateRechargeRisk,
    isAdminTrustedFiatWhitelist,
    AML_FIAT_30M_WHITELIST_COUNT_THRESHOLD,
    AML_FIAT_30M_WHITELIST_SMALL_TX_COUNT_THRESHOLD,
    AML_FIAT_WHITELIST_BASE_SINGLE_LIMIT_CNY,
  } = mod.exports;

  // Constant alignment check
  assert.equal(AML_FIAT_30M_WHITELIST_COUNT_THRESHOLD, 10);
  assert.equal(AML_FIAT_30M_WHITELIST_SMALL_TX_COUNT_THRESHOLD, 15);
  assert.equal(AML_FIAT_WHITELIST_BASE_SINGLE_LIMIT_CNY, TRUST_L0_REGISTERED_LIMIT_CNY);

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const oldAccountIso = "2025-01-01T00:00:00Z";
  const twoDaysAgoIso = new Date(nowMs - 2 * 86400 * 1000).toISOString();
  const futureIso = new Date(nowMs + 600_000).toISOString();
  const fakeReq = new Request("https://www.jianlian.shop/api/orders", { method: "POST" });

  const standardTrust = {
    tierCode: "l0_base",
    singleLimitCny: 500,
    hourlyLimitCny: 1000,
    weeklyLimitCny: 2000,
    newAccount24hLimitCny: null,
    bypassNewAccountRisk: false,
    blockFiatOrder: false,
    blockFiatRecharge: false,
    customSingleLimitCny: null,
    riskStatus: "normal",
    isGuest: false,
    isNewAccount: false,
    newAccountRestricted: false,
  };

  // Bug 1 - Case A (real incident): 1 paid (¥143) + 1 unpaid pending_payment (¥263) + 3rd attempt (¥248) -> MUST NOT trigger AML_FIAT_STRUCTURING_BURST
  mockTables = {
    admin_users: [],
    profiles: [{ id: "u-normal", risk_status: "normal", account_status: "active", created_at: oldAccountIso, registration_ip: "203.0.113.42" }],
    orders: [
      { id: "o-paid", user_id: "u-normal", total_amount: 143, status: "completed", payment_status: "paid", payment_method: "alipay", created_at: nowIso },
      { id: "o-pending", user_id: "u-normal", total_amount: 263, status: "pending_payment", payment_status: "unpaid", payment_method: "alipay", created_at: nowIso },
    ],
    account_recharges: [],
    payment_sessions: [
      { id: "s-pending", user_id: "u-normal", business_type: "order", business_id: "o-pending", provider: "snpay", status: "pending", provider_order_no: "SN1", expires_at: futureIso, created_at: nowIso },
    ],
  };
  const rBug1Allow = await evaluateOrderRisk({
    supabase: fakeDb,
    request: fakeReq,
    userId: "u-normal",
    paymentChannel: "alipay",
    accountCreatedAt: oldAccountIso,
    orderAmount: 248,
    trustProfile: standardTrust,
  });
  assert.equal(rBug1Allow.matched_rules.some((m) => m.rule_code === "AML_FIAT_STRUCTURING_BURST"), false);
  assert.equal(rBug1Allow.recommended_action, "allow");

  // Bug 1 - Case B: Ordinary user with 2 PAID orders (¥143 + ¥263) + 3rd attempt (¥248) -> MUST strictly trigger AML_FIAT_STRUCTURING_BURST
  mockTables.orders = [
    { id: "o-paid-1", user_id: "u-normal", total_amount: 143, status: "completed", payment_status: "paid", payment_method: "alipay", created_at: nowIso },
    { id: "o-paid-2", user_id: "u-normal", total_amount: 263, status: "paid", payment_status: "paid", payment_method: "alipay", created_at: nowIso },
  ];
  mockTables.payment_sessions = [];
  const rBug1Block = await evaluateOrderRisk({
    supabase: fakeDb,
    request: fakeReq,
    userId: "u-normal",
    paymentChannel: "alipay",
    accountCreatedAt: oldAccountIso,
    orderAmount: 248,
    trustProfile: standardTrust,
  });
  assert.equal(rBug1Block.matched_rules.some((m) => m.rule_code === "AML_FIAT_STRUCTURING_BURST"), true);
  assert.equal(rBug1Block.recommended_action, "temporarily_block");

  // Bug 1 - Case C: Unpaid pending flood STILL strictly triggers ORDER_UNPAID_BURST & AML_FIAT_UNPAID_BURST
  mockTables.orders = Array.from({ length: 6 }, (_, i) => ({
    id: `o-unpaid-${i}`,
    user_id: "u-normal",
    total_amount: 50,
    status: "pending_payment",
    payment_status: "unpaid",
    payment_method: "alipay",
    created_at: nowIso,
  }));
  const rUnpaidFlood = await evaluateOrderRisk({
    supabase: fakeDb,
    request: fakeReq,
    userId: "u-normal",
    paymentChannel: "alipay",
    accountCreatedAt: oldAccountIso,
    orderAmount: 50,
    trustProfile: standardTrust,
  });
  assert.equal(rUnpaidFlood.matched_rules.some((m) => m.rule_code === "AML_FIAT_STRUCTURING_BURST"), false);
  assert.equal(rUnpaidFlood.matched_rules.some((m) => m.rule_code === "AML_FIAT_UNPAID_BURST"), true);
  assert.equal(rUnpaidFlood.matched_rules.some((m) => m.rule_code === "ORDER_UNPAID_BURST"), true);
  assert.notEqual(rUnpaidFlood.recommended_action, "allow");

  // P0 Regression - Case C2: Concurrent multi-QR cap bypass (L0 pulling 3rd ¥500 QR while 2x ¥500 active pending) -> MUST BLOCK!
  mockTables.orders = [
    { id: "qr-l0-1", user_id: "u-normal", total_amount: 500, status: "pending_payment", payment_status: "unpaid", payment_method: "alipay", created_at: nowIso },
    { id: "qr-l0-2", user_id: "u-normal", total_amount: 500, status: "pending_payment", payment_status: "unpaid", payment_method: "alipay", created_at: nowIso },
  ];
  mockTables.payment_sessions = [
    { id: "ps-l0-1", user_id: "u-normal", business_type: "order", business_id: "qr-l0-1", provider: "snpay", status: "pending", provider_order_no: "SNL01", expires_at: futureIso, created_at: nowIso },
    { id: "ps-l0-2", user_id: "u-normal", business_type: "order", business_id: "qr-l0-2", provider: "snpay", status: "pending", provider_order_no: "SNL02", expires_at: futureIso, created_at: nowIso },
  ];
  const rL0MultiQr = await evaluateOrderRisk({
    supabase: fakeDb, request: fakeReq, userId: "u-normal", paymentChannel: "alipay", accountCreatedAt: oldAccountIso, orderAmount: 500, trustProfile: standardTrust,
  });
  assert.equal(rL0MultiQr.matched_rules.some((m) => m.rule_code === "AML_FIAT_STRUCTURING_BURST"), true, "L0 active pending 2x¥500 + ¥500 must be blocked by 1h reservation cap");
  assert.equal(rL0MultiQr.recommended_action, "temporarily_block");

  // P0 Regression - Case C3: New account pulling 3rd ¥300 QR while 2x ¥300 active pending (would breach ¥600 1h & 24h cap) -> MUST BLOCK!
  const newAccountTrust = {
    ...standardTrust,
    tierCode: "new_account",
    singleLimitCny: 300,
    hourlyLimitCny: 600,
    weeklyLimitCny: 1500,
    newAccount24hLimitCny: 600,
    isNewAccount: true,
    newAccountRestricted: true,
  };
  mockTables.profiles = [{ id: "u-new", risk_status: "normal", account_status: "active", created_at: nowIso, registration_ip: "203.0.113.42" }];
  mockTables.orders = [
    { id: "qr-new-1", user_id: "u-new", total_amount: 300, status: "pending_payment", payment_status: "unpaid", payment_method: "alipay", created_at: nowIso },
    { id: "qr-new-2", user_id: "u-new", total_amount: 300, status: "pending_payment", payment_status: "unpaid", payment_method: "alipay", created_at: nowIso },
  ];
  mockTables.payment_sessions = [
    { id: "ps-new-1", user_id: "u-new", business_type: "order", business_id: "qr-new-1", provider: "snpay", status: "pending", provider_order_no: "SNN1", expires_at: futureIso, created_at: nowIso },
    { id: "ps-new-2", user_id: "u-new", business_type: "order", business_id: "qr-new-2", provider: "snpay", status: "pending", provider_order_no: "SNN2", expires_at: futureIso, created_at: nowIso },
  ];
  const rNewMultiQr = await evaluateOrderRisk({
    supabase: fakeDb, request: fakeReq, userId: "u-new", paymentChannel: "alipay", accountCreatedAt: nowIso, orderAmount: 300, trustProfile: newAccountTrust,
  });
  assert.equal(rNewMultiQr.matched_rules.some((m) => m.rule_code === "AML_FIAT_STRUCTURING_BURST"), true);
  assert.equal(rNewMultiQr.matched_rules.some((m) => m.rule_code === "AML_FIAT_NEW_ACCOUNT_DAILY_LIMIT"), true);
  assert.notEqual(rNewMultiQr.recommended_action, "allow");

  // P0 Regression - Case C4: Once those 2x ¥500 unpaid sessions expire, L0 user retrying ¥500 MUST ALLOW!
  const pastIso = new Date(nowMs - 60_000).toISOString();
  mockTables.profiles = [{ id: "u-normal", risk_status: "normal", account_status: "active", created_at: oldAccountIso, registration_ip: "203.0.113.42" }];
  mockTables.orders = [
    { id: "qr-exp-1", user_id: "u-normal", total_amount: 500, status: "pending_payment", payment_status: "unpaid", payment_method: "alipay", created_at: nowIso },
    { id: "qr-exp-2", user_id: "u-normal", total_amount: 500, status: "pending_payment", payment_status: "unpaid", payment_method: "alipay", created_at: nowIso },
  ];
  mockTables.payment_sessions = [
    { id: "ps-exp-1", user_id: "u-normal", business_type: "order", business_id: "qr-exp-1", provider: "snpay", status: "pending", provider_order_no: "SNE1", expires_at: pastIso, created_at: nowIso },
    { id: "ps-exp-2", user_id: "u-normal", business_type: "order", business_id: "qr-exp-2", provider: "snpay", status: "expired", provider_order_no: "SNE2", expires_at: pastIso, created_at: nowIso },
  ];
  const rExpiredRelease = await evaluateOrderRisk({
    supabase: fakeDb, request: fakeReq, userId: "u-normal", paymentChannel: "alipay", accountCreatedAt: oldAccountIso, orderAmount: 500, trustProfile: standardTrust,
  });
  assert.equal(rExpiredRelease.matched_rules.some((m) => m.rule_code === "AML_FIAT_STRUCTURING_BURST"), false);
  assert.equal(rExpiredRelease.recommended_action, "allow");

  // P2 Regression - Case C5: partially_refunded paid order counts as paid; pending/pending counts as unpaid
  mockTables.payment_sessions = [];
  mockTables.orders = [
    { id: "p2-pr-1", user_id: "u-normal", total_amount: 200, status: "completed", payment_status: "partially_refunded", payment_method: "alipay", created_at: nowIso },
    { id: "p2-pr-2", user_id: "u-normal", total_amount: 200, status: "completed", payment_status: "partially_refunded", payment_method: "alipay", created_at: nowIso },
  ];
  const rPartiallyRefunded = await evaluateOrderRisk({
    supabase: fakeDb, request: fakeReq, userId: "u-normal", paymentChannel: "alipay", accountCreatedAt: oldAccountIso, orderAmount: 200, trustProfile: standardTrust,
  });
  assert.equal(rPartiallyRefunded.matched_rules.some((m) => m.rule_code === "AML_FIAT_STRUCTURING_BURST"), true, "partially_refunded paid orders must remain counted as paid");

  mockTables.orders = Array.from({ length: 6 }, (_, i) => ({
    id: `p2-pp-${i}`, user_id: "u-normal", total_amount: 20, status: "pending", payment_status: "pending", payment_method: "alipay", created_at: nowIso,
  }));
  const rPendingPending = await evaluateOrderRisk({
    supabase: fakeDb, request: fakeReq, userId: "u-normal", paymentChannel: "alipay", accountCreatedAt: oldAccountIso, orderAmount: 20, trustProfile: standardTrust,
  });
  assert.equal(rPendingPending.matched_rules.some((m) => m.rule_code === "AML_FIAT_UNPAID_BURST"), true, "status=pending & payment_status=pending must count toward unpaid burst");

  // Bug 2 & P1 - Whitelist helper strict positive-allowlist fail-closed unit checks
  assert.equal(isAdminTrustedFiatWhitelist({ ...standardTrust, bypassNewAccountRisk: true }), true);
  assert.equal(isAdminTrustedFiatWhitelist({ ...standardTrust, customSingleLimitCny: 2000 }), true);
  assert.equal(isAdminTrustedFiatWhitelist({ ...standardTrust, bypassNewAccountRisk: true, isGuest: true }), false, "Guest must never qualify for admin whitelist");
  assert.equal(isAdminTrustedFiatWhitelist({ ...standardTrust, customSingleLimitCny: 2000, isGuest: true }), false, "Guest with custom limit must never qualify for admin whitelist");
  assert.equal(isAdminTrustedFiatWhitelist({ ...standardTrust, customSingleLimitCny: 500 }), false, "Equal to base ¥500 is not an elevated whitelist");
  assert.equal(isAdminTrustedFiatWhitelist({ ...standardTrust, customSingleLimitCny: 100 }), false, "Lowered ¥100 cap is restrictive, never whitelist");
  assert.equal(isAdminTrustedFiatWhitelist({ ...standardTrust, bypassNewAccountRisk: true, customSingleLimitCny: 100 }), false, "Explicitly lowered cap overrides bypass for structuring relaxation");
  assert.equal(isAdminTrustedFiatWhitelist({ ...standardTrust, bypassNewAccountRisk: true, blockFiatOrder: true }), false);
  assert.equal(isAdminTrustedFiatWhitelist({ ...standardTrust, bypassNewAccountRisk: true, blockFiatRecharge: true }), false);
  assert.equal(isAdminTrustedFiatWhitelist({ ...standardTrust, bypassNewAccountRisk: true, riskStatus: "watch" }), false, "Non-normal trustProfile riskStatus=watch must fail closed");
  assert.equal(isAdminTrustedFiatWhitelist({ ...standardTrust, customSingleLimitCny: 2000, riskStatus: "normal" }, "watch"), false, "Non-normal DB profile risk_status=watch must fail closed");
  assert.equal(isAdminTrustedFiatWhitelist({ ...standardTrust, bypassNewAccountRisk: true, riskStatus: "blocked" }), false);
  assert.equal(isAdminTrustedFiatWhitelist({ ...standardTrust, customSingleLimitCny: 2000, riskStatus: "normal" }, "high_risk"), false);
  assert.equal(isAdminTrustedFiatWhitelist({ ...standardTrust, customSingleLimitCny: 2000, riskStatus: "restricted" }), false);
  assert.equal(isAdminTrustedFiatWhitelist({ ...standardTrust, customSingleLimitCny: 2000, riskStatus: "normal" }, "normal", "suspended"), false, "Non-active DB profile account_status=suspended must fail closed");
  assert.equal(isAdminTrustedFiatWhitelist({ ...standardTrust, bypassNewAccountRisk: true, riskStatus: "normal" }, "normal", "active"), true);

  // Bug 2 - Case D: Admin-whitelisted VIP (customSingleLimitCny=2000, hourly=4400, weekly=10000):
  // 3rd through 9th paid tx in 30m within 1h cap -> ALLOW; 10th paid tx -> BLOCK!
  const vipTrust = {
    ...standardTrust,
    tierCode: "admin_override",
    singleLimitCny: 2000,
    hourlyLimitCny: 4400,
    weeklyLimitCny: 10000,
    customSingleLimitCny: 2000,
  };
  mockTables.profiles = [{ id: "u-vip", risk_status: "normal", account_status: "active", created_at: oldAccountIso, registration_ip: "203.0.113.42" }];
  mockTables.payment_sessions = [];

  // 2 paid -> 3rd attempt (total ¥900) => ALLOW
  mockTables.orders = Array.from({ length: 2 }, (_, i) => ({
    id: `vip-o-${i}`, user_id: "u-vip", total_amount: 300, status: "completed", payment_status: "paid", payment_method: "alipay", created_at: nowIso,
  }));
  const rVip3rd = await evaluateOrderRisk({
    supabase: fakeDb, request: fakeReq, userId: "u-vip", paymentChannel: "alipay", accountCreatedAt: oldAccountIso, orderAmount: 300, trustProfile: vipTrust,
  });
  assert.equal(rVip3rd.recommended_action, "allow", `VIP 3rd order must be allowed, got: ${JSON.stringify(rVip3rd.matched_rules)}`);

  // 8 paid x ¥400 (= ¥3200) -> 9th attempt ¥400 (total ¥3600 <= ¥4400) => ALLOW
  mockTables.orders = Array.from({ length: 8 }, (_, i) => ({
    id: `vip-o-${i}`, user_id: "u-vip", total_amount: 400, status: "completed", payment_status: "paid", payment_method: "alipay", created_at: nowIso,
  }));
  const rVip9th = await evaluateOrderRisk({
    supabase: fakeDb, request: fakeReq, userId: "u-vip", paymentChannel: "alipay", accountCreatedAt: oldAccountIso, orderAmount: 400, trustProfile: vipTrust,
  });
  assert.equal(rVip9th.recommended_action, "allow", `VIP 9th order within 1h cap must be allowed, got: ${JSON.stringify(rVip9th.matched_rules)}`);

  // 9 paid x ¥400 (= ¥3600) -> 10th attempt ¥400 (hits whitelist 10-tx ceiling) => BLOCK
  mockTables.orders = Array.from({ length: 9 }, (_, i) => ({
    id: `vip-o-${i}`, user_id: "u-vip", total_amount: 400, status: "completed", payment_status: "paid", payment_method: "alipay", created_at: nowIso,
  }));
  const rVip10th = await evaluateOrderRisk({
    supabase: fakeDb, request: fakeReq, userId: "u-vip", paymentChannel: "alipay", accountCreatedAt: oldAccountIso, orderAmount: 400, trustProfile: vipTrust,
  });
  assert.equal(rVip10th.matched_rules.some((m) => m.rule_code === "AML_FIAT_STRUCTURING_BURST"), true);
  assert.equal(rVip10th.recommended_action, "temporarily_block");

  // Bug 2 - Case E: Whitelist still strictly enforces 1-hour cumulative cap (¥4400) & 7-day cap (¥10000)
  mockTables.orders = [
    { id: "vip-h1", user_id: "u-vip", total_amount: 2000, status: "completed", payment_status: "paid", payment_method: "alipay", created_at: nowIso },
    { id: "vip-h2", user_id: "u-vip", total_amount: 2000, status: "completed", payment_status: "paid", payment_method: "alipay", created_at: nowIso },
  ];
  const rVipOver1h = await evaluateOrderRisk({
    supabase: fakeDb, request: fakeReq, userId: "u-vip", paymentChannel: "alipay", accountCreatedAt: oldAccountIso, orderAmount: 401, trustProfile: vipTrust,
  });
  assert.equal(rVipOver1h.matched_rules.some((m) => m.rule_code === "AML_FIAT_STRUCTURING_BURST"), true);
  assert.equal(rVipOver1h.recommended_action, "temporarily_block");

  mockTables.orders = Array.from({ length: 5 }, (_, i) => ({
    id: `vip-w-${i}`, user_id: "u-vip", total_amount: 1900, status: "completed", payment_status: "paid", payment_method: "alipay", created_at: twoDaysAgoIso,
  }));
  const rVipOver7d = await evaluateOrderRisk({
    supabase: fakeDb, request: fakeReq, userId: "u-vip", paymentChannel: "alipay", accountCreatedAt: oldAccountIso, orderAmount: 600, trustProfile: vipTrust,
  });
  assert.equal(rVipOver7d.matched_rules.some((m) => m.rule_code === "AML_FIAT_WEEKLY_CUMULATIVE_LIMIT"), true);
  assert.equal(rVipOver7d.recommended_action, "temporarily_block");

  // Bug 2 - Case F: bypassNewAccountRisk=true (without raising single limit) allows 3rd-9th tx within ¥1000/1h
  const bypassTrust = { ...standardTrust, bypassNewAccountRisk: true };
  mockTables.orders = Array.from({ length: 4 }, (_, i) => ({
    id: `bp-o-${i}`, user_id: "u-vip", total_amount: 150, status: "completed", payment_status: "paid", payment_method: "alipay", created_at: nowIso,
  }));
  const rBypass5th = await evaluateOrderRisk({
    supabase: fakeDb, request: fakeReq, userId: "u-vip", paymentChannel: "alipay", accountCreatedAt: oldAccountIso, orderAmount: 150, trustProfile: bypassTrust,
  });
  assert.equal(rBypass5th.recommended_action, "allow");

  // Bug 2 - Case G: Negative guards (lowered cap ¥100 / riskStatus=blocked / blockFiatOrder=true / blockFiatRecharge=true) MUST strictly block
  const loweredCapTrust = {
    ...standardTrust,
    singleLimitCny: 100,
    hourlyLimitCny: 300,
    weeklyLimitCny: 600,
    customSingleLimitCny: 100,
  };
  mockTables.orders = [
    { id: "lc-1", user_id: "u-vip", total_amount: 100, status: "completed", payment_status: "paid", payment_method: "alipay", created_at: nowIso },
    { id: "lc-2", user_id: "u-vip", total_amount: 100, status: "completed", payment_status: "paid", payment_method: "alipay", created_at: nowIso },
  ];
  const rLoweredCap = await evaluateOrderRisk({
    supabase: fakeDb, request: fakeReq, userId: "u-vip", paymentChannel: "alipay", accountCreatedAt: oldAccountIso, orderAmount: 100, trustProfile: loweredCapTrust,
  });
  assert.equal(rLoweredCap.matched_rules.some((m) => m.rule_code === "AML_FIAT_STRUCTURING_BURST"), true);
  assert.equal(rLoweredCap.recommended_action, "temporarily_block");

  mockTables.orders = [
    { id: "blk-1", user_id: "u-vip", total_amount: 200, status: "completed", payment_status: "paid", payment_method: "alipay", created_at: nowIso },
    { id: "blk-2", user_id: "u-vip", total_amount: 200, status: "completed", payment_status: "paid", payment_method: "alipay", created_at: nowIso },
  ];
  const rBlockedStatus = await evaluateOrderRisk({
    supabase: fakeDb, request: fakeReq, userId: "u-vip", paymentChannel: "alipay", accountCreatedAt: oldAccountIso, orderAmount: 200,
    trustProfile: { ...vipTrust, riskStatus: "blocked" },
  });
  assert.equal(rBlockedStatus.matched_rules.some((m) => m.rule_code === "AML_FIAT_STRUCTURING_BURST"), true);
  assert.equal(rBlockedStatus.matched_rules.some((m) => m.rule_code === "ACCOUNT_RESTRICTED_HIGH_RISK_ACTION"), true);
  assert.notEqual(rBlockedStatus.recommended_action, "allow");

  const rBlockFiatOrder = await evaluateOrderRisk({
    supabase: fakeDb, request: fakeReq, userId: "u-vip", paymentChannel: "alipay", accountCreatedAt: oldAccountIso, orderAmount: 200,
    trustProfile: { ...vipTrust, blockFiatOrder: true },
  });
  assert.equal(rBlockFiatOrder.matched_rules.some((m) => m.rule_code === "AML_FIAT_STRUCTURING_BURST"), true);
  assert.equal(rBlockFiatOrder.matched_rules.some((m) => m.rule_code === "ACCOUNT_RESTRICTED_HIGH_RISK_ACTION"), true);
  assert.notEqual(rBlockFiatOrder.recommended_action, "allow");

  const rBlockFiatRecharge = await evaluateRechargeRisk({
    supabase: fakeDb, request: fakeReq, userId: "u-vip", paymentChannel: "alipay", accountCreatedAt: oldAccountIso, orderAmount: 200,
    trustProfile: { ...vipTrust, blockFiatRecharge: true },
  });
  assert.equal(rBlockFiatRecharge.matched_rules.some((m) => m.rule_code === "AML_FIAT_STRUCTURING_BURST"), true);
  assert.equal(rBlockFiatRecharge.matched_rules.some((m) => m.rule_code === "ACCOUNT_RESTRICTED_HIGH_RISK_ACTION"), true);
  assert.notEqual(rBlockFiatRecharge.recommended_action, "allow");

  // P1 End-to-end negative regressions: isGuest / riskStatus=watch / profile.risk_status=watch / profile.account_status=suspended MUST fall back to strict 3-tx limit
  mockTables.profiles = [{ id: "u-vip", risk_status: "normal", account_status: "active", created_at: oldAccountIso, registration_ip: "203.0.113.42" }];
  const rGuestWhitelistDenied = await evaluateOrderRisk({
    supabase: fakeDb, request: fakeReq, userId: "u-vip", paymentChannel: "alipay", accountCreatedAt: oldAccountIso, orderAmount: 200,
    trustProfile: { ...vipTrust, isGuest: true },
  });
  assert.equal(rGuestWhitelistDenied.matched_rules.some((m) => m.rule_code === "AML_FIAT_STRUCTURING_BURST"), true);

  const rWatchTrustDenied = await evaluateOrderRisk({
    supabase: fakeDb, request: fakeReq, userId: "u-vip", paymentChannel: "alipay", accountCreatedAt: oldAccountIso, orderAmount: 200,
    trustProfile: { ...vipTrust, riskStatus: "watch" },
  });
  assert.equal(rWatchTrustDenied.matched_rules.some((m) => m.rule_code === "AML_FIAT_STRUCTURING_BURST"), true);

  mockTables.profiles = [{ id: "u-vip", risk_status: "watch", account_status: "active", created_at: oldAccountIso, registration_ip: "203.0.113.42" }];
  const rWatchDbDenied = await evaluateOrderRisk({
    supabase: fakeDb, request: fakeReq, userId: "u-vip", paymentChannel: "alipay", accountCreatedAt: oldAccountIso, orderAmount: 200,
    trustProfile: vipTrust,
  });
  assert.equal(rWatchDbDenied.matched_rules.some((m) => m.rule_code === "AML_FIAT_STRUCTURING_BURST"), true);

  mockTables.profiles = [{ id: "u-vip", risk_status: "normal", account_status: "suspended", created_at: oldAccountIso, registration_ip: "203.0.113.42" }];
  const rSuspendedDbDenied = await evaluateOrderRisk({
    supabase: fakeDb, request: fakeReq, userId: "u-vip", paymentChannel: "alipay", accountCreatedAt: oldAccountIso, orderAmount: 200,
    trustProfile: vipTrust,
  });
  assert.equal(rSuspendedDbDenied.matched_rules.some((m) => m.rule_code === "AML_FIAT_STRUCTURING_BURST"), true);
});
