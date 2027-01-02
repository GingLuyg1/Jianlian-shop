import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import ts from "typescript";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);

function loadTsModule(relativePath, mocks = {}) {
  const fullPath = path.join(repoRoot, relativePath);
  const source = fs.readFileSync(fullPath, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: fullPath,
  });

  const mod = { exports: {} };
  const customRequire = (specifier) => {
    if (specifier in mocks) return mocks[specifier];
    if (specifier === "server-only") return {};
    return require(specifier);
  };

  const fn = vm.runInNewContext(
    `(function (exports, require, module, __filename, __dirname) {\n${outputText}\n})`,
    { process, console, URL, Date, Math, Set, Map, Promise, Buffer }
  );
  fn(mod.exports, customRequire, mod, fullPath, path.dirname(fullPath));
  return mod.exports;
}

function createMockSupabase({
  adminRow = null,
  adminError = null,
  profileRow = null,
  unpaidOrderCount = 0,
  rechargeRows = [],
  sessionRows = [],
} = {}) {
  const riskEventInserts = [];

  function makeBuilder(table) {
    const state = { filters: {}, isHead: false };
    const builder = {
      select(_cols, opts) {
        if (opts?.head) state.isHead = true;
        return builder;
      },
      eq(col, val) {
        state.filters[col] = val;
        return builder;
      },
      in(col, val) {
        state.filters[col] = val;
        return builder;
      },
      neq(col, val) {
        state.filters[`neq:${col}`] = val;
        return builder;
      },
      gte(col, val) {
        state.filters[`gte:${col}`] = val;
        return builder;
      },
      order() {
        return builder;
      },
      limit() {
        return builder;
      },
      upsert(row) {
        riskEventInserts.push(row);
        return {
          select() {
            return {
              maybeSingle: async () => ({ data: { id: "evt-1" }, error: null }),
            };
          },
        };
      },
      maybeSingle: async () => {
        if (table === "admin_users") {
          return { data: adminRow, error: adminError };
        }
        if (table === "profiles") {
          return { data: profileRow, error: null };
        }
        return { data: null, error: null };
      },
      then(resolve, reject) {
        let result = { data: [], count: 0, error: null };
        if (table === "orders" && state.isHead) {
          result = { data: null, count: unpaidOrderCount, error: null };
        } else if (table === "account_recharges" && !state.isHead) {
          result = { data: rechargeRows, count: rechargeRows.length, error: null };
        } else if (table === "payment_sessions" && !state.isHead) {
          result = { data: sessionRows, count: sessionRows.length, error: null };
        }
        return Promise.resolve(result).then(resolve, reject);
      },
    };
    return builder;
  }

  return {
    riskEventInserts,
    client: {
      from(table) {
        return makeBuilder(table);
      },
    },
  };
}

function loadRiskService(serviceRoleClient) {
  const policyPath = path.join(repoRoot, "lib/payments/online-payment-policy.mjs");
  return loadTsModule("lib/risk/risk-service.ts", {
    "@/lib/payments/online-payment-policy.mjs": {
      isOnlineFiatChannel: (ch) => ["alipay", "alipay_invoice", "wechat", "wechat_pay"].includes(String(ch ?? "").toLowerCase()),
      policyPath,
    },
    "@/lib/risk/customer-trust-service": { resolveUserPaymentTrustProfile: async () => null },
    "@/lib/security/client-ip": { getTrustedClientIp: () => "127.0.0.1" },
    "@/lib/supabase/service-role": {
      getSupabaseServiceRoleClient: () => serviceRoleClient,
    },
  });
}

test("active admin user bypasses order and payment risk blocking without recording risk events", async () => {
  const mock = createMockSupabase({
    adminRow: { user_id: "admin-1", admin_level: "super_admin", status: "active" },
    profileRow: { id: "admin-1", risk_status: "high_risk", account_status: "active", created_at: new Date().toISOString() },
    unpaidOrderCount: 20,
  });
  const risk = loadRiskService(mock.client);

  const orderResult = await risk.evaluateOrderRisk({
    supabase: mock.client,
    userId: "admin-1",
    quantity: 100,
    orderAmount: 5000,
    paymentChannel: "balance",
    customerEmail: "admin@example.com",
  });
  assert.equal(orderResult.recommended_action, "allow");
  assert.equal(orderResult.risk_score, 0);
  assert.equal(orderResult.matched_rules.length, 0);
  assert.equal(mock.riskEventInserts.length, 0);

  const paymentResult = await risk.evaluatePaymentRisk({
    supabase: mock.client,
    userId: "admin-1",
    paymentChannel: "alipay",
  });
  assert.equal(paymentResult.recommended_action, "allow");
  assert.equal(paymentResult.risk_score, 0);
});

test("disabled admin user does NOT bypass order risk", async () => {
  const mock = createMockSupabase({
    adminRow: { user_id: "admin-disabled", admin_level: "super_admin", status: "disabled" },
    profileRow: { id: "admin-disabled", risk_status: "normal", account_status: "active", created_at: "2025-01-01T00:00:00Z" },
    unpaidOrderCount: 10,
  });
  const risk = loadRiskService(mock.client);

  const result = await risk.evaluateOrderRisk({
    supabase: mock.client,
    userId: "admin-disabled",
    quantity: 80,
    orderAmount: 100,
    paymentChannel: "balance",
  });
  assert.notEqual(result.recommended_action, "allow");
  assert.ok(result.matched_rules.some((r) => r.rule_code === "ORDER_UNPAID_BURST"));
  assert.ok(result.matched_rules.some((r) => r.rule_code === "ORDER_LARGE_QUANTITY"));
});

test("ordinary user spoofing an admin contact email does NOT bypass order risk", async () => {
  const mock = createMockSupabase({
    adminRow: null,
    profileRow: { id: "guest-1", risk_status: "normal", account_status: "active", created_at: "2025-01-01T00:00:00Z" },
    unpaidOrderCount: 8,
  });
  const risk = loadRiskService(mock.client);

  const result = await risk.evaluateOrderRisk({
    supabase: mock.client,
    userId: "guest-1",
    quantity: 1,
    orderAmount: 50,
    paymentChannel: "balance",
    customerEmail: "spoofed-admin@example.com",
  });
  assert.equal(result.recommended_action, "temporarily_block");
  assert.ok(result.matched_rules.some((r) => r.rule_code === "ORDER_UNPAID_BURST"));
});

test("admin whitelist fails closed when admin_users lookup errors", async () => {
  const mock = createMockSupabase({
    adminRow: null,
    adminError: { code: "42P01", message: "relation admin_users does not exist" },
    unpaidOrderCount: 8,
  });
  const risk = loadRiskService(mock.client);

  assert.equal(await risk.isActiveRiskWhitelistedAdmin(mock.client, "user-1"), false);
  const result = await risk.evaluateOrderRisk({
    supabase: mock.client,
    userId: "user-1",
    quantity: 1,
    paymentChannel: "balance",
  });
  assert.equal(result.recommended_action, "temporarily_block");
});

test("orders route gates order rate limit bypass strictly on authenticated active admin status", () => {
  const ordersSrc = fs.readFileSync(path.join(repoRoot, "app/api/orders/route.ts"), "utf8");
  assert.match(ordersSrc, /isActiveRiskWhitelistedAdmin\(supabase,\s*user\.id\)/);
  assert.match(ordersSrc, /if\s*\(!isWhitelistedAdmin\)\s*\{[\s\S]*checkRateLimit\("order_create"/);
});

test("fiat recharge risk sums principal (excluding fees) and excludes gateway-timeout sessions without checkout artifact", async () => {
  const nowIso = new Date().toISOString();
  const userId = "user-fiat-1";
  const trustProfile = {
    tierCode: "l0_base",
    singleLimitCny: 500,
    hourlyLimitCny: 1000,
    weeklyLimitCny: 2000,
    newAccount24hLimitCny: null,
    bypassNewAccountRisk: true,
  };

  // Case 1: Earlier ¥500 recharge (even if payable_amount=507.5 with site fee) + new ¥500 principal = ¥1000 <= ¥1000 -> ALLOW
  const mockPaid500 = createMockSupabase({
    profileRow: { id: userId, risk_status: "normal", account_status: "active", created_at: "2026-01-01T00:00:00Z" },
    rechargeRows: [
      { id: "rc-1", user_id: userId, amount: 500, payable_amount: 507.5, status: "paid", channel_code: "wechat", created_at: nowIso },
    ],
    sessionRows: [],
  });
  const risk1 = loadRiskService(mockPaid500.client);
  const res1 = await risk1.evaluateRechargeRisk({
    supabase: mockPaid500.client,
    userId,
    orderAmount: 500,
    currency: "CNY",
    paymentChannel: "alipay",
    trustProfile,
  });
  assert.equal(res1.recommended_action, "allow");
  assert.equal(res1.matched_rules.some((r) => r.rule_code === "AML_FIAT_STRUCTURING_BURST"), false);

  // Case 2: Earlier ¥500 recharge failed at SNPay timeout (no provider_order_no / no payment_url) -> excluded from quota
  const mockGatewayTimeout = createMockSupabase({
    profileRow: { id: userId, risk_status: "normal", account_status: "active", created_at: "2026-01-01T00:00:00Z" },
    rechargeRows: [
      { id: "rc-paid", user_id: userId, amount: 500, payable_amount: 500, status: "paid", channel_code: "alipay", created_at: nowIso },
      { id: "rc-timeout", user_id: userId, amount: 500, payable_amount: 500, status: "waiting_payment", channel_code: "alipay", created_at: nowIso },
    ],
    sessionRows: [
      {
        id: "ps-timeout",
        user_id: userId,
        business_type: "recharge",
        business_id: "rc-timeout",
        status: "failed",
        provider_order_no: null,
        payment_url: null,
        expires_at: new Date(Date.now() + 600_000).toISOString(),
        created_at: nowIso,
      },
    ],
  });
  const risk2 = loadRiskService(mockGatewayTimeout.client);
  const res2 = await risk2.evaluateRechargeRisk({
    supabase: mockGatewayTimeout.client,
    userId,
    orderAmount: 500,
    currency: "CNY",
    paymentChannel: "alipay",
    trustProfile,
  });
  assert.equal(res2.recommended_action, "allow");
  assert.equal(res2.matched_rules.some((r) => r.rule_code === "AML_FIAT_STRUCTURING_BURST"), false);

  // Case 3: Real active pending ¥500 recharge WITH provider_order_no + ¥500.01 attempt = ¥1000.01 > ¥1000 -> STILL BLOCKED
  // (Active unpaid sessions reserve 1h/24h/7d cumulative amount caps to stop concurrent multi-QR cap bypass.)
  const mockRealOverLimit = createMockSupabase({
    profileRow: { id: userId, risk_status: "normal", account_status: "active", created_at: "2026-01-01T00:00:00Z" },
    rechargeRows: [
      { id: "rc-real", user_id: userId, amount: 500, payable_amount: 500, status: "waiting_payment", channel_code: "alipay", created_at: nowIso },
    ],
    sessionRows: [
      {
        id: "ps-real",
        user_id: userId,
        business_type: "recharge",
        business_id: "rc-real",
        status: "pending",
        provider_order_no: "202612190001",
        payment_url: "https://api.snpay.cn/pay",
        expires_at: new Date(Date.now() + 600_000).toISOString(),
        created_at: nowIso,
      },
    ],
  });
  const risk3 = loadRiskService(mockRealOverLimit.client);
  const res3 = await risk3.evaluateRechargeRisk({
    supabase: mockRealOverLimit.client,
    userId,
    orderAmount: 500.01,
    currency: "CNY",
    paymentChannel: "alipay",
    trustProfile,
  });
  assert.equal(res3.recommended_action, "temporarily_block");
  assert.equal(res3.matched_rules.some((r) => r.rule_code === "AML_FIAT_STRUCTURING_BURST"), true);

  // Case 4: Once that unpaid pending recharge session expires, its reserved amount is released -> retry ALLOWED
  const mockExpiredSessionReleased = createMockSupabase({
    profileRow: { id: userId, risk_status: "normal", account_status: "active", created_at: "2026-01-01T00:00:00Z" },
    rechargeRows: [
      { id: "rc-expired-sess", user_id: userId, amount: 500, payable_amount: 500, status: "waiting_payment", channel_code: "alipay", created_at: nowIso },
    ],
    sessionRows: [
      {
        id: "ps-expired-sess",
        user_id: userId,
        business_type: "recharge",
        business_id: "rc-expired-sess",
        status: "pending",
        provider_order_no: "202612190002",
        payment_url: "https://api.snpay.cn/pay",
        expires_at: new Date(Date.now() - 60_000).toISOString(),
        created_at: nowIso,
      },
    ],
  });
  const risk4 = loadRiskService(mockExpiredSessionReleased.client);
  const res4 = await risk4.evaluateRechargeRisk({
    supabase: mockExpiredSessionReleased.client,
    userId,
    orderAmount: 500.01,
    currency: "CNY",
    paymentChannel: "alipay",
    trustProfile,
  });
  assert.equal(res4.recommended_action, "allow");
  assert.equal(res4.matched_rules.some((r) => r.rule_code === "AML_FIAT_STRUCTURING_BURST"), false);
});
