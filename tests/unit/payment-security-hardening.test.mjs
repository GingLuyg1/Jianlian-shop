import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateKeyPairSync } from "node:crypto";
import path from "node:path";
import ts from "typescript";

import * as snpayCore from "../../lib/payments/providers/snpay-core.mjs";
import * as liuhaoyiCore from "../../lib/payments/providers/liuhaoyi-core.mjs";
import * as bootstrap from "../../lib/payments/callback-session-bootstrap.mjs";
import * as observations from "../../lib/payments/callback-observability.mjs";
import * as onlinePolicy from "../../lib/payments/online-payment-policy.mjs";
import * as customerTrustPolicy from "../../lib/risk/customer-trust-policy.mjs";

const ROOT = process.cwd();

function readRepo(relPath) {
  return readFileSync(path.join(ROOT, relPath), "utf8");
}

function loadTs(relPath, imports = {}) {
  const compiled = ts.transpileModule(readRepo(relPath), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  const customRequire = (name) => {
    if (name === "server-only") return {};
    if (name === "node:crypto" || name === "crypto") return globalThis.__nodeCrypto;
    if (Object.hasOwn(imports, name)) return imports[name];
    throw new Error(`UNEXPECTED_IMPORT:${name}`);
  };
  new Function("require", "module", "exports", compiled)(customRequire, mod, mod.exports);
  return mod.exports;
}

globalThis.__nodeCrypto = await import("node:crypto");

const circuitBreaker = loadTs("lib/security/auto-delivery-circuit-breaker.ts", {
  "@/lib/payments/online-payment-policy.mjs": onlinePolicy,
  "@/lib/risk/customer-trust-policy.mjs": customerTrustPolicy,
  "@/lib/security/payment-security-alert": {
    notifyPaymentSecurityAlert: async () => undefined,
  },
});

test("auto-delivery circuit breaker allows normal traffic and manual admin triggers", () => {
  const normal = circuitBreaker.evaluateAutoDeliveryLimits({
    orderAmountCny: 284.36,
    isOnlineFiat: true,
    global10mCount: 4,
    global10mAmountCny: 950,
    global1hCount: 12,
    global1hAmountCny: 2400,
    fiat10mCount: 3,
    fiat10mAmountCny: 800,
    fiat1hCount: 9,
    fiat1hAmountCny: 1900,
  });
  assert.equal(normal.allowed, true);

  assert.equal(circuitBreaker.isManualAdminDeliveryTrigger("admin_retry"), true);
  assert.equal(circuitBreaker.isManualAdminDeliveryTrigger("admin_manual"), true);
  assert.equal(circuitBreaker.isManualAdminDeliveryTrigger("callback"), false);
  assert.equal(circuitBreaker.isManualAdminDeliveryTrigger("delivery_compensation"), false);
  assert.equal(circuitBreaker.isManualAdminDeliveryTrigger("balance_payment"), false);
});

test("auto-delivery circuit breaker trips on 100-bot fiat burst, 1h slow-drip attack, high single order, and emergency pause", () => {
  // 10-minute online fiat burst (> ¥2,500)
  const fiat10mAmount = circuitBreaker.evaluateAutoDeliveryLimits({
    orderAmountCny: 499,
    isOnlineFiat: true,
    global10mCount: 6,
    global10mAmountCny: 2994,
    global1hCount: 6,
    global1hAmountCny: 2994,
    fiat10mCount: 6,
    fiat10mAmountCny: 2994,
    fiat1hCount: 6,
    fiat1hAmountCny: 2994,
  });
  assert.equal(fiat10mAmount.allowed, false);
  assert.equal(fiat10mAmount.reason, "FIAT_10M_SURGE_AMOUNT");

  // 10-minute online fiat count burst (> 12 orders even at small amounts)
  const fiat10mCount = circuitBreaker.evaluateAutoDeliveryLimits({
    orderAmountCny: 50,
    isOnlineFiat: true,
    global10mCount: 13,
    global10mAmountCny: 650,
    global1hCount: 13,
    global1hAmountCny: 650,
    fiat10mCount: 13,
    fiat10mAmountCny: 650,
    fiat1hCount: 13,
    fiat1hAmountCny: 650,
  });
  assert.equal(fiat10mCount.allowed, false);
  assert.equal(fiat10mCount.reason, "FIAT_10M_SURGE_COUNT");

  // 1-hour slow-drip fiat attack (> ¥6,000)
  const fiat1hAmount = circuitBreaker.evaluateAutoDeliveryLimits({
    orderAmountCny: 450,
    isOnlineFiat: true,
    global10mCount: 3,
    global10mAmountCny: 1350,
    global1hCount: 15,
    global1hAmountCny: 6300,
    fiat10mCount: 3,
    fiat10mAmountCny: 1350,
    fiat1hCount: 15,
    fiat1hAmountCny: 6300,
  });
  assert.equal(fiat1hAmount.allowed, false);
  assert.equal(fiat1hAmount.reason, "FIAT_1H_SURGE_AMOUNT");

  // Global USDT/balance burst (> ¥3,000 in 10m)
  const global10m = circuitBreaker.evaluateAutoDeliveryLimits({
    orderAmountCny: 600,
    isOnlineFiat: false,
    global10mCount: 6,
    global10mAmountCny: 3600,
    global1hCount: 6,
    global1hAmountCny: 3600,
    fiat10mCount: 0,
    fiat10mAmountCny: 0,
    fiat1hCount: 0,
    fiat1hAmountCny: 0,
  });
  assert.equal(global10m.allowed, false);
  assert.equal(global10m.reason, "GLOBAL_10M_SURGE_AMOUNT");

  // High single-order ceiling (> ¥2,000)
  const singleHigh = circuitBreaker.evaluateAutoDeliveryLimits({
    orderAmountCny: 2500,
    isOnlineFiat: false,
    global10mCount: 1,
    global10mAmountCny: 2500,
    global1hCount: 1,
    global1hAmountCny: 2500,
    fiat10mCount: 0,
    fiat10mAmountCny: 0,
    fiat1hCount: 0,
    fiat1hAmountCny: 0,
  });
  assert.equal(singleHigh.allowed, false);
  assert.equal(singleHigh.reason, "SINGLE_ORDER_HIGH_VALUE");

  // Emergency pause kill switch
  const paused = circuitBreaker.evaluateAutoDeliveryLimits(
    {
      orderAmountCny: 10,
      isOnlineFiat: true,
      global10mCount: 1,
      global10mAmountCny: 10,
      global1hCount: 1,
      global1hAmountCny: 10,
      fiat10mCount: 1,
      fiat10mAmountCny: 10,
      fiat1hCount: 1,
      fiat1hAmountCny: 10,
    },
    { ...circuitBreaker.DEFAULT_AUTO_DELIVERY_CIRCUIT_BREAKER_CONFIG, emergencyPaused: true }
  );
  assert.equal(paused.allowed, false);
  assert.equal(paused.reason, "EMERGENCY_PAUSE");
});

test("enforceAutoDeliveryCircuitBreaker blocks delivery and records log + risk_event on surge, but allows admin_retry", async () => {
  const nowIso = new Date().toISOString();
  const orders = Array.from({ length: 7 }, (_, i) => ({
    id: `ord-${i}`,
    order_no: `ORD-BURST-${i}`,
    user_id: `usr-${i}`,
    total_amount: 450,
    currency: "CNY",
    payment_method: "alipay",
    payment_status: "paid",
    fulfillment_status: "pending",
    paid_at: nowIso,
    created_at: nowIso,
  }));

  const rpcCalls = [];
  const riskEvents = [];
  let alertsSent = 0;

  const breakerWithSpy = loadTs("lib/security/auto-delivery-circuit-breaker.ts", {
    "@/lib/payments/online-payment-policy.mjs": onlinePolicy,
    "@/lib/risk/customer-trust-policy.mjs": customerTrustPolicy,
    "@/lib/security/payment-security-alert": {
      notifyPaymentSecurityAlert: async () => {
        alertsSent += 1;
      },
    },
  });

  const mockSupabase = {
    rpc: async (name, args) => {
      rpcCalls.push({ name, args });
      return { data: null, error: null };
    },
    from(table) {
      if (table === "orders") {
        let singleId = null;
        const q = {
          select: () => q,
          eq(col, val) {
            if (col === "id") singleId = val;
            return q;
          },
          gte: () => q,
          limit: () => q,
          maybeSingle: async () => ({
            data: orders.find((o) => o.id === singleId) ?? null,
            error: null,
          }),
          then: (resolve) => Promise.resolve({ data: orders, error: null }).then(resolve),
        };
        return q;
      }
      if (table === "risk_events") {
        return {
          upsert: async (row) => {
            riskEvents.push(row);
            return { data: null, error: null };
          },
        };
      }
      throw new Error(`UNEXPECTED_TABLE:${table}`);
    },
  };

  const blocked = await breakerWithSpy.enforceAutoDeliveryCircuitBreaker(mockSupabase, "ord-6", "callback");
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.reason, "FIAT_10M_SURGE_AMOUNT");
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].name, "write_delivery_log");
  assert.equal(riskEvents.length, 1);
  assert.equal(riskEvents[0].rule_code, "AUTO_DELIVERY_CIRCUIT_BREAKER");
  assert.equal(riskEvents[0].risk_level, "critical");
  assert.equal(alertsSent, 1);

  // Admin manual retry bypasses circuit breaker cleanly
  const manual = await breakerWithSpy.enforceAutoDeliveryCircuitBreaker(mockSupabase, "ord-6", "admin_retry");
  assert.equal(manual.allowed, true);
});

test("handlePaymentCallback rejects valid signed callback when active server-side re-query contradicts or fails, or when provider_order_no conflicts", async () => {
  const keys = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });

  const makeRunner = ({ providerOrderNo = "SN_ORIG_1", queryMode = "paid" }) => {
    const reconciliations = [];
    let completionCalls = 0;
    let queryCalls = 0;

    const session = {
      id: "sess-1",
      session_no: "PS_SECURITY_998877",
      business_type: "order",
      business_id: "ord-sec-1",
      business_no: "ORD_SEC_1",
      provider: "snpay",
      channel_code: "alipay",
      currency: "CNY",
      payable_amount: "100.00",
      provider_order_no: providerOrderNo,
      provider_transaction_id: null,
      status: "pending",
      created_at: new Date(Date.now() - 60_000).toISOString(),
      expires_at: new Date(Date.now() + 300_000).toISOString(),
    };

    const callbackClient = {
      from(table) {
        const q = {
          select: () => q,
          eq: () => q,
          in: () => q,
          insert: () => q,
          update: () => q,
          upsert(row) {
            if (table === "payment_reconciliations") reconciliations.push(row);
            return q;
          },
          maybeSingle: async () => ({
            data:
              table === "payment_sessions"
                ? session
                : table === "orders"
                  ? {
                      id: session.business_id,
                      status: "pending",
                      payment_status: "unpaid",
                      payment_expires_at: session.expires_at,
                      reservation_released_at: null,
                    }
                  : null,
            error: null,
          }),
          single: async () => ({ data: { id: "log-1" }, error: null }),
          then: (resolve) => Promise.resolve({ error: null }).then(resolve),
        };
        return q;
      },
    };

    const fakeProvider = {
      verifyCallback: async () => true,
      parseCallback: async () => ({
        provider: "snpay",
        businessNo: session.session_no,
        sessionNo: session.session_no,
        providerOrderNo: "SN_ORIG_1",
        providerTransactionId: "SN_ORIG_1",
        status: "paid",
        amount: "100.00",
        currency: "CNY",
        channelCode: "alipay",
        paidAt: new Date(Date.now() - 10_000).toISOString(),
      }),
      queryPayment: async () => {
        queryCalls += 1;
        if (queryMode === "network_error") throw new Error("upstream timeout");
        if (queryMode === "unpaid") {
          return { found: true, paid: false, status: "pending", amount: "100.00", currency: "CNY" };
        }
        if (queryMode === "not_found") {
          return { found: false, paid: false, status: "pending" };
        }
        if (queryMode === "amount_mismatch") {
          return {
            found: true,
            paid: true,
            status: "paid",
            amount: "0.01",
            currency: "CNY",
            providerTransactionId: "SN_ORIG_1",
            providerChannel: "alipay",
          };
        }
        return {
          found: true,
          paid: true,
          status: "paid",
          amount: "100.00",
          currency: "CNY",
          providerTransactionId: "SN_ORIG_1",
          providerChannel: "alipay",
        };
      },
      formatCallbackResponse: (res) =>
        new Response(res.ok ? "success" : "fail", { status: res.ok ? 200 : 400 }),
    };

    const callbackMod = loadTs("lib/payments/payment-callback-service.ts", {
      "@/lib/payments/callback-session-bootstrap.mjs": bootstrap,
      "@/lib/payments/callback-observability.mjs": observations,
      "@/lib/payments/complete-payment-service": {
        completePayment: async () => {
          completionCalls += 1;
          return { ok: true, idempotent: false, businessType: "order", businessId: "ord-sec-1", businessNo: "ORD_SEC_1" };
        },
      },
      "@/lib/payments/payment-errors": { getSafeErrorMessage: (e, fb) => (e instanceof Error ? e.message : fb) },
      "@/lib/payments/payment-status-machine": loadTs("lib/payments/payment-status-machine.ts"),
      "@/lib/payments/providers": {
        isPaymentChannelCode: (c) => c === "alipay",
        normalizeProviderPaymentStatus: (s) => s,
        resolveProviderForExistingSession: () => fakeProvider,
      },
      "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => callbackClient },
    });

    const payload = {
      pid: "900001",
      timestamp: String(Math.floor(Date.now() / 1000)),
      sign_type: "RSA",
      out_trade_no: session.session_no,
      trade_no: "SN_ORIG_1",
      type: "alipay",
      money: "100.00",
      trade_status: "TRADE_SUCCESS",
    };
    payload.sign = snpayCore.createSnpaySignature(payload, keys.privateKey);
    const req = new Request(
      `https://www.jianlian.shop/api/payments/callback/alipay?${new URLSearchParams(payload).toString()}`
    );

    return {
      run: async () => {
        const oldInfo = console.info;
        console.info = () => {};
        try {
          const res = await callbackMod.handlePaymentCallback(req, "alipay");
          return { status: res.status, text: await res.text(), completionCalls, queryCalls, reconciliations };
        } finally {
          console.info = oldInfo;
        }
      },
    };
  };

  // 1. Conflicting provider_order_no rejected BEFORE re-query
  const conflict = await makeRunner({ providerOrderNo: "SN_DIFFERENT_ORDER", queryMode: "paid" }).run();
  assert.equal(conflict.status, 400);
  assert.equal(conflict.completionCalls, 0);
  assert.equal(conflict.queryCalls, 0);
  assert.equal(conflict.reconciliations[0]?.error_code, "CALLBACK_PROVIDER_ORDER_MISMATCH");

  // 2. Active re-query returns unpaid -> REJECTED!
  const unpaid = await makeRunner({ queryMode: "unpaid" }).run();
  assert.equal(unpaid.status, 400);
  assert.equal(unpaid.completionCalls, 0);
  assert.equal(unpaid.queryCalls, 1);
  assert.equal(unpaid.reconciliations[0]?.error_code, "CALLBACK_REQUERY_UNPAID");

  // 3. Active re-query returns not found -> REJECTED!
  const notFound = await makeRunner({ queryMode: "not_found" }).run();
  assert.equal(notFound.status, 400);
  assert.equal(notFound.completionCalls, 0);
  assert.equal(notFound.reconciliations[0]?.error_code, "CALLBACK_REQUERY_NOT_FOUND");

  // 4. Active re-query returns mismatched amount -> REJECTED!
  const mismatch = await makeRunner({ queryMode: "amount_mismatch" }).run();
  assert.equal(mismatch.status, 400);
  assert.equal(mismatch.completionCalls, 0);
  assert.equal(mismatch.reconciliations[0]?.error_code, "CALLBACK_REQUERY_AMOUNT_MISMATCH");

  // 5. Active re-query network error -> FAIL CLOSED!
  const netErr = await makeRunner({ queryMode: "network_error" }).run();
  assert.equal(netErr.status, 400);
  assert.equal(netErr.completionCalls, 0);
  assert.equal(netErr.reconciliations[0]?.error_code, "CALLBACK_REQUERY_FAILED");

  // 6. Active re-query confirms paid + matching amount/trade_no/channel -> COMPLETES!
  const ok = await makeRunner({ queryMode: "paid" }).run();
  assert.equal(ok.status, 200);
  assert.equal(ok.text, "success");
  assert.equal(ok.completionCalls, 1);
  assert.equal(ok.queryCalls, 1);
});

test("security source contracts: callback rate limit, guest IP capture, global surge risk, and email linkage", () => {
  const cbChannelRoute = readRepo("app/api/payments/callback/[channel]/route.ts");
  assert.match(cbChannelRoute, /checkRateLimit\(/);
  assert.match(cbChannelRoute, /"payment_callback"/);
  assert.match(cbChannelRoute, /checkRequestSize/);

  const cbDefaultRoute = readRepo("app/api/payments/callback/route.ts");
  assert.match(cbDefaultRoute, /checkRateLimit\(/);
  assert.match(cbDefaultRoute, /"payment_callback"/);

  const guestRoute = readRepo("app/api/auth/guest-session/route.ts");
  assert.match(guestRoute, /registration_ip:\s*normalizedClientIp/);
  assert.match(guestRoute, /last_login_ip:\s*normalizedClientIp/);

  const riskSrc = readRepo("lib/risk/risk-service.ts");
  assert.match(riskSrc, /AML_FIAT_GLOBAL_SURGE/);
  assert.match(riskSrc, /customer_email/);
  assert.match(riskSrc, /extractTrustedClientIp\(request\)/);

  const ordersRoute = readRepo("app/api/orders/route.ts");
  assert.match(ordersRoute, /customerEmail,\s*trustProfile,\s*riskContext:/);

  const deliverySrc = readRepo("lib/delivery/delivery-service.ts");
  assert.match(deliverySrc, /enforceAutoDeliveryCircuitBreaker/);
  assert.match(deliverySrc, /AUTO_DELIVERY_CIRCUIT_BREAKER/);

  // Ensure Liuhaoyi helper still validates MD5 signatures cleanly
  assert.equal(typeof liuhaoyiCore.verifyLiuhaoyiMd5Signature, "function");
});
