import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { generateKeyPairSync } from "node:crypto";
import esbuild from "esbuild";

import {
  createSnpayClient,
  createSnpaySignature,
} from "../../lib/payments/providers/snpay-core.mjs";
import { createKuajingZyPurchaseStore } from "../../lib/providers/kuajingzy/purchase-store.mjs";
import { fulfillSupplierCandidates } from "../../lib/providers/core/fulfillment-core.mjs";
import { createBitrefillFulfillmentCore } from "../../lib/providers/bitrefill/paid-order-local.mjs";
import * as bootstrap from "../../lib/payments/callback-session-bootstrap.mjs";
import * as observations from "../../lib/payments/callback-observability.mjs";
import * as snpayPolicy from "../../lib/payments/snpay-reconciliation-policy.mjs";
import { syntheticCandidate } from "../fixtures/kuajingzy-mall-synthetic.mjs";

const root = process.cwd();
const require = createRequire(import.meta.url);

function readRel(relPath) {
  return fs.readFileSync(path.join(root, relPath), "utf8");
}

function loadTs(relPath, mocks = {}) {
  const fullPath = path.join(root, relPath);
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
      const resolved = path.join(root, specifier.slice(2));
      for (const ext of ["", ".ts", ".tsx", ".mjs", ".js"]) {
        const candidate = resolved + ext;
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          if (candidate.endsWith(".ts") || candidate.endsWith(".tsx")) {
            return loadTs(path.relative(root, candidate).replaceAll("\\", "/"), mocks);
          }
          return require(candidate);
        }
      }
    }
    if (specifier.startsWith("./") || specifier.startsWith("../")) {
      const baseDir = path.dirname(fullPath);
      const resolved = path.resolve(baseDir, specifier);
      for (const ext of ["", ".ts", ".tsx", ".mjs", ".js"]) {
        const candidate = resolved + ext;
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          if (candidate.endsWith(".ts") || candidate.endsWith(".tsx")) {
            return loadTs(path.relative(root, candidate).replaceAll("\\", "/"), mocks);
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

// ============================================================================
// 1. [JL-P0-5SIM-EXP] temp-phone/checkout: payment_expires_at, 23505, reuse amount
// ============================================================================

test("[JL-P0-5SIM-EXP] temp-phone checkout sets payment_expires_at/refund defaults, handles 23505 conflict, and reuses existingOrder.total_amount", async () => {
  const insertedOrders = [];
  const createSessionCalls = [];
  const state = {
    existingOrder: null,
    insertOrderError: null,
    conflictOrder: null,
    conflictItems: [{ id: "oi-conflict-1" }],
    orderSelectCount: 0,
  };

  const fakeService = {
    from(table) {
      let op = "select";
      let payload = null;
      const chain = {
        select() { return chain; },
        insert(row) { op = "insert"; payload = row; return chain; },
        delete() { op = "delete"; return chain; },
        eq() { return chain; },
        limit() { return chain; },
        async maybeSingle() {
          if (table === "orders") {
            state.orderSelectCount += 1;
            if (state.orderSelectCount === 1) return { data: state.existingOrder, error: null };
            return { data: state.conflictOrder, error: null };
          }
          if (table === "products") return { data: { id: "prod-5sim-1" }, error: null };
          if (table === "temp_phone_activations") return { data: null, error: null };
          return { data: null, error: null };
        },
        async single() {
          if (table === "orders" && op === "insert") {
            insertedOrders.push(payload);
            if (state.insertOrderError) return { data: null, error: state.insertOrderError };
            return { data: { id: "ord-new-1", order_no: payload.order_no, total_amount: payload.total_amount }, error: null };
          }
          return { data: null, error: null };
        },
        then(resolve, reject) {
          const run = async () => {
            if (table === "order_items" && op === "select") {
              return { data: state.conflictItems, error: null };
            }
            return { data: [], error: null };
          };
          return run().then(resolve, reject);
        },
      };
      return chain;
    },
  };

  const route = loadTs("app/api/temp-phone/checkout/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/auth/guest-user": { isGuestAuthUser: () => false },
    "@/lib/legal/legal-service": {
      verifyCheckoutAgreements: async () => [],
      recordOrderAgreementAcceptances: async () => {},
    },
    "@/lib/notifications/telegram": { notifyTelegramNewOrder: async () => {} },
    "@/lib/orders/balance-payment-failure.mjs": { classifyBalancePaymentFailure: () => ({ message: "err", code: "ERR", status: 400 }) },
    "@/lib/orders/balance-payment-service": { payOrderWithBalance: async () => ({ status: "paid", paymentStatus: "paid" }) },
    "@/lib/orders/order-queries": { getOrderErrorMessage: (_e, fb) => fb },
    "@/lib/payments/bep20-chain-service": { createBep20PaymentSession: async () => ({}), getBep20ErrorMessage: () => "" },
    "@/lib/payments/liuhaoyi-limits.mjs": { assertLiuhaoyiPaymentAmount: () => {}, isLiuhaoyiPaymentMethod: (m) => m === "alipay" },
    "@/lib/payments/payment-methods": { normalizePaymentMethod: (m) => m },
    "@/lib/payments/payment-session-service": {
      PaymentSessionError: class PaymentSessionError extends Error { constructor(c, m) { super(m); this.code = c; } },
      createPaymentSession: async (input) => {
        createSessionCalls.push(input);
        return { sessionNo: "PS-5SIM-1" };
      },
    },
    "@/lib/payments/request-client-ip": { getPaymentClientIp: () => "1.2.3.4" },
    "@/lib/payments/request-client-device.mjs": { derivePaymentClientDevice: () => "pc" },
    "@/lib/payments/trc20-chain-service": { createTrc20PaymentSession: async () => ({}), getTrc20ErrorMessage: () => "" },
    "@/lib/providers/bitrefill/binance-c2c-rate.mjs": { fetchBinanceC2cUsdtCnyBuyRate: async () => ({ roundedRate: 7.0 }) },
    "@/lib/providers/fivesim/client": {
      isFivesimAutoPurchaseEnabled: () => true,
      getCachedFivesimCountries: async () => new Map([["england", { textEn: "England" }]]),
      getCachedFivesimProductPrices: async () => [{ operator: "virtual21", cost: 0.5, count: 10 }],
      getCachedFivesimBalance: async () => 50,
    },
    "@/lib/providers/fivesim/fulfillment": {
      TEMP_PHONE_PUBLIC_SELECT: "id,order_id",
      sanitizeTempPhoneActivationForClient: (x) => x,
    },
    "@/lib/risk/customer-trust-service": { resolveUserPaymentTrustProfile: async () => ({ blockFiatOrder: false, singleLimitCny: 1000 }) },
    "@/lib/risk/risk-service": {
      isActiveRiskWhitelistedAdmin: async () => true,
      evaluateOrderRisk: async () => ({ action: "allow" }),
      shouldBlockRisk: () => false,
      riskResponseMessage: () => "",
      buildRiskBlockPayload: () => ({}),
    },
    "@/lib/security/rate-limit": {
      checkRateLimit: () => ({ allowed: true }),
      getRequestSourceKey: () => "ip",
      getUserRateLimitKey: () => "u",
      readBoundedJsonBody: async (req) => ({ ok: true, data: await req.json() }),
    },
    "@/lib/supabase/server": {
      hasSupabaseServerConfig: () => true,
      getSupabaseServerClient: () => ({
        auth: { getUser: async () => ({ data: { user: { id: "user-1", email: "u@example.com" } }, error: null }) },
      }),
    },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeService },
    "@/lib/users/account-guard": { assertUserBusinessAllowed: async () => {}, isAccountRestrictionError: () => false },
  });

  const makeReq = (clientRequestId) =>
    new Request("https://www.jianlian.shop/api/temp-phone/checkout", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        country: "england",
        operator: "virtual21",
        product: "openai",
        customer_email: "u@example.com",
        payment_method: "alipay",
        client_request_id: clientRequestId,
      }),
    });

  // Case 1: Fresh order sets payment_expires_at (~15m), refund_status='none', refunded_amount=0
  const r1 = await route.POST(makeReq("req-fresh-1"));
  assert.equal(r1.status, 200);
  assert.equal(insertedOrders.length, 1);
  assert.equal(insertedOrders[0].refund_status, "none");
  assert.equal(insertedOrders[0].refunded_amount, 0);
  const expDiffMs = Date.parse(insertedOrders[0].payment_expires_at) - Date.parse(insertedOrders[0].created_at);
  assert.ok(expDiffMs >= 14 * 60 * 1000 && expDiffMs <= 16 * 60 * 1000, "payment_expires_at must be ~15 minutes");

  // Case 2: Concurrent 23505 double-click recovers existing order & uses existing total_amount (not returning 500)
  state.orderSelectCount = 0;
  state.existingOrder = null;
  state.insertOrderError = { code: "23505", message: "duplicate key" };
  state.conflictOrder = {
    id: "ord-conflict-1",
    order_no: "JL202612179999",
    status: "pending_payment",
    payment_status: "unpaid",
    total_amount: 3.33,
    payment_method: "alipay",
    payment_expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
  };
  const r2 = await route.POST(makeReq("req-dup-2"));
  assert.equal(r2.status, 200);
  const b2 = await r2.json();
  assert.equal(b2.order.order_no, "JL202612179999");
  assert.equal(b2.order.total_amount, 3.33);

  // Case 3: Reusing cancelled existingOrder returns 409
  state.orderSelectCount = 0;
  state.insertOrderError = null;
  state.existingOrder = {
    id: "ord-cancelled-1",
    order_no: "JL202612178888",
    status: "cancelled",
    payment_status: "unpaid",
    total_amount: 5.0,
    payment_method: "alipay",
    payment_expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
  };
  const r3 = await route.POST(makeReq("req-term-3"));
  assert.equal(r3.status, 409);
});

// ============================================================================
// 2. [JL-P0-5MAIL-ST] api-otp/checkout: pending_payment, guest cookie, 23505
// ============================================================================

test("[JL-P0-5MAIL-ST] api-otp checkout creates status='pending_payment', sets guest cookie on all responses, and handles 23505", async () => {
  const insertedOrders = [];
  const guestCookies = [];
  const state = {
    existingOrder: null,
    insertOrderError: null,
    conflictOrder: null,
    orderSelectCount: 0,
  };

  const fakeService = {
    from(table) {
      let op = "select";
      let payload = null;
      const chain = {
        select() { return chain; },
        insert(row) { op = "insert"; payload = row; return chain; },
        delete() { op = "delete"; return chain; },
        eq() { return chain; },
        in() { return chain; },
        limit() { return chain; },
        async maybeSingle() {
          if (table === "orders") {
            state.orderSelectCount += 1;
            return { data: state.orderSelectCount === 1 ? state.existingOrder : state.conflictOrder, error: null };
          }
          return { data: null, error: null };
        },
        async single() {
          if (table === "orders" && op === "insert") {
            insertedOrders.push(payload);
            if (state.insertOrderError) return { data: null, error: state.insertOrderError };
            return {
              data: { id: "otp-ord-1", order_no: payload.order_no, status: payload.status, payment_status: "unpaid", total_amount: payload.total_amount, payment_method: payload.payment_method },
              error: null,
            };
          }
          return { data: null, error: null };
        },
        then(resolve, reject) {
          const run = async () => {
            if (table === "fivemail_services") {
              return {
                data: [{ code: "g_api_instagram", name: "Instagram", upstream_price_usd: 0.05, sell_price_cny: 0.35, stock: 100, enabled: true, product_id: "p-1", sku_id: "s-1" }],
                error: null,
              };
            }
            if (table === "order_items" && op === "select") {
              return { data: [{ id: "oi-1" }], error: null };
            }
            return { data: [], error: null };
          };
          return run().then(resolve, reject);
        },
      };
      return chain;
    },
  };

  const route = loadTs("app/api/api-otp/checkout/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/auth/guest-user": { isGuestAuthUser: () => true },
    "@/lib/security/guest-order-cookie": {
      appendGuestOrderCookie: (_res, _req, uid, orderNo) => {
        guestCookies.push({ uid, orderNo });
      },
    },
    "@/lib/legal/legal-service": {
      verifyCheckoutAgreements: async () => [],
      recordOrderAgreementAcceptances: async () => {},
    },
    "@/lib/notifications/telegram": { notifyTelegramNewOrder: async () => {} },
    "@/lib/orders/balance-payment-failure.mjs": { classifyBalancePaymentFailure: () => ({ message: "err", code: "ERR", status: 400 }) },
    "@/lib/orders/balance-payment-service": { payOrderWithBalance: async () => ({}) },
    "@/lib/orders/order-queries": { getOrderErrorMessage: (_e, fb) => fb },
    "@/lib/payments/bep20-chain-service": { createBep20PaymentSession: async () => ({}), getBep20ErrorMessage: () => "" },
    "@/lib/payments/liuhaoyi-limits.mjs": { assertLiuhaoyiPaymentAmount: () => {}, isLiuhaoyiPaymentMethod: (m) => m === "alipay" },
    "@/lib/payments/payment-methods": { normalizePaymentMethod: (m) => m },
    "@/lib/payments/payment-session-service": {
      PaymentSessionError: class PaymentSessionError extends Error { constructor(c, m) { super(m); this.code = c; } },
      createPaymentSession: async () => ({ sessionNo: "PS-OTP-1" }),
    },
    "@/lib/payments/request-client-ip": { getPaymentClientIp: () => "1.2.3.4" },
    "@/lib/payments/request-client-device.mjs": { derivePaymentClientDevice: () => "pc" },
    "@/lib/payments/trc20-chain-service": { createTrc20PaymentSession: async () => ({}), getTrc20ErrorMessage: () => "" },
    "@/lib/providers/fivemail/client": {
      isFivemailAutoPurchaseEnabled: () => true,
      getCachedFivemailBalance: async () => 100,
      getCachedFivemailShopStockMap: async () => new Map([["g_api_instagram", { stock: 100, price: 0.05 }]]),
    },
    "@/lib/risk/customer-trust-service": { resolveUserPaymentTrustProfile: async () => ({ blockFiatOrder: false, singleLimitCny: 1000 }) },
    "@/lib/risk/risk-service": {
      isActiveRiskWhitelistedAdmin: async () => true,
      evaluateOrderRisk: async () => ({ action: "allow" }),
      shouldBlockRisk: () => false,
      riskResponseMessage: () => "",
      buildRiskBlockPayload: () => ({}),
    },
    "@/lib/security/rate-limit": {
      checkRateLimit: () => ({ allowed: true }),
      checkRequestSize: () => null,
      getRequestSourceKey: () => "ip",
      getUserRateLimitKey: () => "u",
    },
    "@/lib/supabase/server": {
      hasSupabaseServerConfig: () => true,
      getSupabaseServerClient: () => ({
        auth: { getUser: async () => ({ data: { user: { id: "guest-1", email: "pool@guest.jianlian.shop" } }, error: null }) },
      }),
    },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeService },
    "@/lib/users/account-guard": { assertUserBusinessAllowed: async () => {}, isAccountRestrictionError: () => false },
  });

  const makeReq = (clientRequestId) =>
    new Request("https://www.jianlian.shop/api/api-otp/checkout", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        items: [{ service_code: "g_api_instagram", quantity: 2 }],
        customer_email: "buyer@example.com",
        payment_method: "alipay",
        client_request_id: clientRequestId,
      }),
    });

  // Case 1: Fresh order writes status = 'pending_payment' & appends guest cookie
  const res1 = await route.POST(makeReq("otp-req-1"));
  assert.equal(res1.status, 200);
  assert.equal(insertedOrders[0].status, "pending_payment");
  assert.equal(guestCookies.length, 1);
  assert.equal(guestCookies[0].uid, "guest-1");

  // Case 2: 23505 conflict recovers order and appends guest cookie
  state.orderSelectCount = 0;
  state.insertOrderError = { code: "23505", message: "duplicate" };
  state.conflictOrder = {
    id: "otp-ord-dup",
    order_no: "JL202612175555",
    status: "pending_payment",
    payment_status: "unpaid",
    total_amount: 0.7,
    payment_method: "alipay",
    payment_expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
  };
  const res2 = await route.POST(makeReq("otp-req-2"));
  assert.equal(res2.status, 200);
  assert.equal(guestCookies.length, 2);
  assert.equal(guestCookies[1].orderNo, "JL202612175555");
});

// ============================================================================
// 3. [JL-P0-5SIM-ARB / P1-5SIM-CRON / Egress] finish, cancel, fulfillment, reconcile
// ============================================================================

test("[JL-P0-5SIM-ARB] /finish blocks non-received or refunded; /cancel blocks finished->cancel arbitrage and requires terminal allowlist", async () => {
  const validId = "11111111-1111-4111-8111-111111111111";
  let currentRow = null;
  let finishUpstreamCalls = 0;
  let refundCalls = 0;

  const fakeService = {
    from() {
      const chain = {
        select() { return chain; },
        update() { return chain; },
        eq() { return chain; },
        async maybeSingle() { return { data: currentRow, error: null }; },
      };
      return chain;
    },
  };

  const commonMocks = {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/security/rate-limit": { checkRateLimit: () => ({ allowed: true }), getUserRateLimitKey: () => "k" },
    "@/lib/supabase/server": {
      hasSupabaseServerConfig: () => true,
      getSupabaseServerClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: "u-1" } }, error: null }) } }),
    },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeService },
  };

  const finishRoute = loadTs("app/api/temp-phone/activations/[id]/finish/route.ts", {
    ...commonMocks,
    "@/lib/providers/fivesim/client": {
      FivesimError: class FivesimError extends Error { constructor(c, m, s = 502) { super(m); this.code = c; this.status = s; } },
      finishFivesimOrder: async () => { finishUpstreamCalls += 1; return { status: "finished", upstreamStatus: "FINISHED", sms: [{ code: "123456" }], latestCode: "123456", expiresAt: null }; },
    },
    "@/lib/providers/fivesim/fulfillment": {
      sanitizeTempPhoneActivationForClient: (x) => x,
      syncTempPhoneActivationWithUpstream: async (_s, act, snap) => ({ activation: { ...act, status: snap.status }, autoRefunded: false }),
    },
  });

  // Pending row cannot call /finish -> 409
  currentRow = { id: validId, user_id: "u-1", upstream_order_id: "up-1", status: "pending", refunded: false, sms_messages: [], latest_code: null };
  const fPending = await finishRoute.POST(new Request("https://www.jianlian.shop/api/temp-phone/activations/id/finish", { method: "POST" }), { params: Promise.resolve({ id: validId }) });
  assert.equal(fPending.status, 409);
  assert.equal(finishUpstreamCalls, 0);

  // Refunded row cannot call /finish -> 409
  currentRow = { id: validId, user_id: "u-1", upstream_order_id: "up-1", status: "received", refunded: true, sms_messages: [{ code: "123456" }], latest_code: "123456" };
  const fRefunded = await finishRoute.POST(new Request("https://www.jianlian.shop/api/temp-phone/activations/id/finish", { method: "POST" }), { params: Promise.resolve({ id: validId }) });
  assert.equal(fRefunded.status, 409);
  assert.equal(finishUpstreamCalls, 0);

  // Received + !refunded -> allowed
  currentRow = { id: validId, user_id: "u-1", upstream_order_id: "up-1", status: "received", refunded: false, sms_messages: [{ code: "123456" }], latest_code: "123456" };
  const fOk = await finishRoute.POST(new Request("https://www.jianlian.shop/api/temp-phone/activations/id/finish", { method: "POST" }), { params: Promise.resolve({ id: validId }) });
  assert.equal(fOk.status, 200);
  assert.equal(finishUpstreamCalls, 1);

  // Cancel route tests
  let upstreamCheckSnap = { status: "finished", upstreamStatus: "FINISHED", sms: [], latestCode: null, expiresAt: null };
  const cancelRoute = loadTs("app/api/temp-phone/activations/[id]/cancel/route.ts", {
    ...commonMocks,
    "@/lib/providers/fivesim/client": {
      FivesimError: class FivesimError extends Error { constructor(c, m, s = 502) { super(m); this.code = c; this.status = s; } },
      checkFivesimOrder: async () => upstreamCheckSnap,
      cancelFivesimOrder: async () => upstreamCheckSnap,
    },
    "@/lib/providers/fivesim/fulfillment": {
      TEMP_PHONE_PUBLIC_SELECT: "id",
      sanitizeTempPhoneActivationForClient: (x) => x,
      syncTempPhoneActivationWithUpstream: async (_s, act, snap) => ({ activation: { ...act, status: snap.status }, autoRefunded: false }),
      refundTempPhoneActivationIfEligible: async () => { refundCalls += 1; return { refunded: true, amount: 5 }; },
    },
  });

  // Entry blocks finished / received / refunded -> 409
  for (const blocked of [
    { status: "finished", refunded: false, sms_messages: [], latest_code: null },
    { status: "received", refunded: false, sms_messages: [], latest_code: null },
    { status: "canceled", refunded: true, sms_messages: [], latest_code: null },
  ]) {
    currentRow = { id: validId, user_id: "u-1", upstream_order_id: "up-2", ...blocked };
    const cRes = await cancelRoute.POST(new Request("https://www.jianlian.shop/api/temp-phone/activations/id/cancel", { method: "POST" }), { params: Promise.resolve({ id: validId }) });
    assert.equal(cRes.status, 409);
  }
  assert.equal(refundCalls, 0);

  // Upstream already FINISHED with 0 sms (finish->cancel arbitrage) -> MUST return 409 and NOT refund!
  currentRow = { id: validId, user_id: "u-1", upstream_order_id: "up-3", status: "pending", refunded: false, sms_messages: [], latest_code: null };
  upstreamCheckSnap = { status: "finished", upstreamStatus: "FINISHED", sms: [], latestCode: null, expiresAt: null };
  const cArb = await cancelRoute.POST(new Request("https://www.jianlian.shop/api/temp-phone/activations/id/cancel", { method: "POST" }), { params: Promise.resolve({ id: validId }) });
  assert.equal(cArb.status, 409);
  assert.equal(refundCalls, 0);

  // Upstream canceled with 0 sms -> allowed to refund
  upstreamCheckSnap = { status: "canceled", upstreamStatus: "CANCELED", sms: [], latestCode: null, expiresAt: null };
  const cOk = await cancelRoute.POST(new Request("https://www.jianlian.shop/api/temp-phone/activations/id/cancel", { method: "POST" }), { params: Promise.resolve({ id: validId }) });
  assert.equal(cOk.status, 200);
  assert.equal(refundCalls, 1);
});

test("[5SIM-Egress & Atomic Claim & Reconcile] sync skips unchanged DB update, refund claims atomically with rollback on failure, and cron/systemd work", async () => {
  const dbUpdates = [];
  let autoRefundOk = false;
  let rowState = {
    id: "act-1",
    order_id: "ord-1",
    order_no: "JL-1",
    user_id: "u-1",
    upstream_order_id: "up-100",
    phone: "+447700900001",
    country: "england",
    country_label: "英国",
    operator: "virtual21",
    product_code: "openai",
    product_label: "OpenAI",
    status: "pending",
    upstream_status: "PENDING",
    sell_price_cny: 5,
    sms_messages: [],
    latest_code: null,
    received_at: null,
    expires_at: "2026-12-17T00:00:00.000Z",
    refunded: false,
    refund_transaction_no: null,
    last_polled_at: "2026-12-16T23:50:00.000Z",
    created_at: "2026-12-16T23:40:00.000Z",
    updated_at: "2026-12-16T23:50:00.000Z",
  };

  const fakeService = {
    from(table) {
      let op = "select";
      let patch = null;
      const filters = {};
      const chain = {
        select() { return chain; },
        update(p) { op = "update"; patch = p; return chain; },
        eq(k, v) { filters[k] = v; return chain; },
        is(k, v) { filters[k] = v; return chain; },
        in(k, v) { filters[k] = v; return chain; },
        order() { return chain; },
        limit() { return chain; },
        async maybeSingle() {
          if (op === "update") {
            dbUpdates.push({ table, patch, filters: { ...filters } });
            Object.assign(rowState, patch);
          }
          return { data: { ...rowState }, error: null };
        },
        then(resolve, reject) {
          const run = async () => {
            if (table === "temp_phone_activations" && op === "update") {
              dbUpdates.push({ table, patch, filters: { ...filters } });
              if (filters.refunded !== undefined && rowState.refunded !== filters.refunded) {
                return { data: [], error: null };
              }
              Object.assign(rowState, patch);
              return { data: [{ ...rowState }], error: null };
            }
            if (table === "temp_phone_activations" && op === "select") {
              if (filters.status && rowState.status !== filters.status) {
                return { data: [], error: null };
              }
              if (filters.refunded !== undefined && rowState.refunded !== filters.refunded) {
                return { data: [], error: null };
              }
              return { data: [{ ...rowState }], error: null };
            }
            return { data: [], error: null };
          };
          return run().then(resolve, reject);
        },
      };
      return chain;
    },
  };

  const fulfillment = loadTs("lib/providers/fivesim/fulfillment.ts", {
    "@/lib/orders/auto-refund-to-balance": {
      autoRefundOrderToBalance: async () =>
        autoRefundOk
          ? { ok: true, idempotent: false, refundAmount: 5, transactionNo: "BT-5SIM-1" }
          : { ok: false, idempotent: false, error: "TEMP_ERROR" },
    },
    "./client": {
      buyFivesimActivation: async () => ({ id: "up-new", phone: "+441", status: "pending", upstreamStatus: "PENDING", price: 0.5, sms: [], latestCode: null, expiresAt: null }),
      cancelFivesimOrder: async () => ({}),
      checkFivesimOrder: async () => ({ status: "timeout", upstreamStatus: "TIMEOUT", sms: [], latestCode: null, expiresAt: rowState.expires_at }),
      FivesimError: class FivesimError extends Error { constructor(c, m, s = 502) { super(m); this.code = c; this.status = s; } },
      isFivesimAutoPurchaseEnabled: () => true,
    },
    "../core/supplier-balance-alert": {
      isSupplierInsufficientBalanceError: () => false,
      notifySupplierInsufficientBalance: async () => {},
    },
  });

  // 1. Unchanged upstream snapshot -> ZERO DB updates (Egress hemostasis!)
  const unchanged = await fulfillment.syncTempPhoneActivationWithUpstream(fakeService, rowState, {
    status: "pending",
    upstreamStatus: "PENDING",
    sms: [],
    latestCode: null,
    expiresAt: rowState.expires_at,
  });
  assert.equal(unchanged.dbUpdated, false);
  assert.equal(dbUpdates.length, 0);

  // 2. Atomic claim rolls back refunded=false when autoRefundOrderToBalance fails
  rowState.status = "timeout";
  autoRefundOk = false;
  const rfFail = await fulfillment.refundTempPhoneActivationIfEligible(fakeService, rowState, {
    reason: "timeout",
    userVisibleNote: "timeout",
  });
  assert.equal(rfFail.refunded, false);
  assert.equal(rowState.refunded, false, "failed autoRefund MUST rollback atomic claim");

  // 3. Reconcile batch syncs expired pending activation and triggers autoRefund
  rowState.status = "pending";
  rowState.upstream_status = "PENDING";
  rowState.refunded = false;
  autoRefundOk = true;
  const batchRes = await fulfillment.reconcilePendingTempPhoneActivationsBatch(fakeService, {
    limit: 10,
    dryRun: false,
    nowMs: Date.parse("2026-12-17T00:05:00.000Z"),
  });
  assert.equal(batchRes.ok, true);
  assert.equal(batchRes.eligible, 1);
  assert.equal(batchRes.autoRefunded, 1);
  assert.equal(rowState.refunded, true);
  assert.equal(rowState.refund_transaction_no, "BT-5SIM-1");

  // 3b. Mixed batch regression: plain-text SMS received rows (latest_code=null, sms_messages.length>0)
  // MUST NOT starve pending rows and MUST NOT be refunded; legacy 0-SMS received rows ARE reconciled in remaining slots.
  const mixedRows = [
    {
      ...rowState,
      id: "act-plaintext-1",
      order_id: "ord-pt-1",
      order_no: "JL-PT-1",
      status: "received",
      upstream_status: "RECEIVED",
      sms_messages: [{ text: "Your login message without numeric code", code: null }],
      latest_code: null,
      refunded: false,
      expires_at: "2026-12-16T00:00:00.000Z",
    },
    {
      ...rowState,
      id: "act-pending-2",
      order_id: "ord-p-2",
      order_no: "JL-P-2",
      status: "pending",
      upstream_status: "PENDING",
      sms_messages: [],
      latest_code: null,
      refunded: false,
      expires_at: "2026-12-17T00:00:00.000Z",
    },
    {
      ...rowState,
      id: "act-legacy-zero-3",
      order_id: "ord-lz-3",
      order_no: "JL-LZ-3",
      status: "received",
      upstream_status: "RECEIVED",
      sms_messages: [],
      latest_code: null,
      refunded: false,
      expires_at: "2026-12-16T12:00:00.000Z",
    },
  ];
  const mixedService = {
    from(table) {
      let op = "select";
      let patch = null;
      const filters = {};
      const chain = {
        select() { return chain; },
        update(p) { op = "update"; patch = p; return chain; },
        eq(k, v) { filters[k] = v; return chain; },
        is(k, v) { filters[`is:${k}`] = v; return chain; },
        filter(k, _op, v) { filters[`filter:${k}`] = v; return chain; },
        order() { return chain; },
        limit() { return chain; },
        async maybeSingle() {
          const hit = mixedRows.find((r) => r.id === filters.id);
          if (op === "update" && hit) Object.assign(hit, patch);
          return { data: hit ? { ...hit } : null, error: null };
        },
        then(resolve, reject) {
          const run = async () => {
            if (table !== "temp_phone_activations") return { data: [], error: null };
            if (op === "update") {
              const hit = mixedRows.find((r) => r.id === filters.id);
              if (!hit) return { data: [], error: null };
              if (filters.refunded !== undefined && hit.refunded !== filters.refunded) return { data: [], error: null };
              Object.assign(hit, patch);
              return { data: [{ ...hit }], error: null };
            }
            const matched = mixedRows.filter((r) => {
              if (filters.status !== undefined && r.status !== filters.status) return false;
              if (filters.refunded !== undefined && r.refunded !== filters.refunded) return false;
              if (filters["is:latest_code"] === null && r.latest_code !== null) return false;
              if (filters["filter:sms_messages"] === "[]" && Array.isArray(r.sms_messages) && r.sms_messages.length > 0) return false;
              return true;
            });
            return { data: matched.map((r) => ({ ...r })), error: null };
          };
          return run().then(resolve, reject);
        },
      };
      return chain;
    },
  };
  const mixedRes = await fulfillment.reconcilePendingTempPhoneActivationsBatch(mixedService, {
    limit: 2,
    dryRun: true,
    nowMs: Date.parse("2026-12-17T00:05:00.000Z"),
  });
  assert.equal(mixedRes.ok, true);
  assert.deepEqual(
    mixedRes.items.map((item) => item.id),
    ["act-pending-2", "act-legacy-zero-3"],
    "Primary pending row must run first without starvation, legacy 0-SMS received fills remaining slot, and plain-text SMS row must be skipped"
  );

  // 4. Internal reconcile route + systemd templates
  const prevSecret = process.env.TEMP_PHONE_RECONCILE_SECRET;
  process.env.TEMP_PHONE_RECONCILE_SECRET = "test-5sim-reconcile-secret";
  try {
    const reconcileRoute = loadTs("app/api/internal/temp-phone/reconcile/route.ts", {
      "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
      "@/lib/providers/fivesim/fulfillment": {
        reconcilePendingTempPhoneActivationsBatch: async (_svc, opts) => ({
          ok: true, dryRun: Boolean(opts.dryRun), scanned: 1, eligible: 1, synced: opts.dryRun ? 0 : 1, autoRefunded: 0, failed: 0, items: [],
        }),
      },
      "@/lib/security/rate-limit": {
        checkRateLimit: () => ({ allowed: true }),
        getInternalTaskRateLimitKey: () => "k",
        getRequestSourceKey: () => "src",
        readBoundedRawBytes: async (req) => ({ ok: true, bytes: Buffer.from(await req.arrayBuffer()) }),
      },
      "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeService },
    });

    assert.equal((await reconcileRoute.GET(new Request("http://127.0.0.1:3001/api/internal/temp-phone/reconcile"))).status, 405);
    assert.equal(
      (await reconcileRoute.GET(new Request("http://127.0.0.1:3001/api/internal/temp-phone/reconcile?dry_run=1", {
        headers: { "x-internal-job-secret": "test-5sim-reconcile-secret", "cf-connecting-ip": "203.0.113.5" },
      }))).status,
      403
    );
    assert.equal(
      (await reconcileRoute.POST(new Request("http://127.0.0.1:3001/api/internal/temp-phone/reconcile", {
        method: "POST",
        headers: { "x-internal-job-secret": "test-5sim-reconcile-secret" },
      }))).status,
      200
    );
  } finally {
    if (prevSecret === undefined) delete process.env.TEMP_PHONE_RECONCILE_SECRET;
    else process.env.TEMP_PHONE_RECONCILE_SECRET = prevSecret;
  }

  const svcUnit = readRel("ops/systemd/jianlian-temp-phone-reconcile.service");
  const timerUnit = readRel("ops/systemd/jianlian-temp-phone-reconcile.timer");
  const execLine = svcUnit.split(/\r?\n/).find((l) => l.startsWith("ExecStart=")) || "";
  assert.match(svcUnit, /\/api\/internal\/temp-phone\/reconcile/);
  assert.match(execLine, /flock/);
  assert.doesNotMatch(execLine, /\\/);
  assert.doesNotMatch(execLine, /(?<!%)%[a-zA-Z]/);
  assert.match(execLine, /echo\s+"header = X-Internal-Job-Secret:\$\$SECRET"\s*\|\s*\/usr\/bin\/curl[\s\S]*-K\s+-/);
  assert.match(timerUnit, /OnUnitInactiveSec=2min/);
});

// ============================================================================
// 4. [JL-P0-SNPAY-RF] queryRefund status mapping & identity checks + admin refund lock/query/CAS
// ============================================================================

test("[JL-P0-SNPAY-RF] queryRefund distinguishes succeeded/processing/failed/unknown and checks identity/money", async () => {
  const merchantKeys = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  const platformKeys = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  const FIXED_NOW_MS = 1_780_000_000_000;
  let nextResp = {};

  const client = createSnpayClient({
    merchantId: "1001",
    merchantPrivateKey: merchantKeys.privateKey,
    platformPublicKey: platformKeys.publicKey,
    apiBaseUrl: "https://api.snpay.cn",
    now: () => FIXED_NOW_MS,
    fetchImpl: async () => {
      const payload = {
        code: 0,
        timestamp: String(Math.floor(FIXED_NOW_MS / 1000)),
        sign_type: "RSA",
        ...nextResp,
      };
      payload.sign = createSnpaySignature(payload, platformKeys.privateKey);
      return Response.json(payload);
    },
  });

  // status = 0 -> processing (NEVER failed!)
  nextResp = { refund_no: "SNRF1", out_refund_no: "RF1", trade_no: "TR1", money: "10.00", status: 0 };
  const rProc = await client.queryRefund({ outRefundNo: "RF1", expectedTradeNo: "TR1", expectedMoney: 10 });
  assert.equal(rProc.status, "processing");
  assert.equal(rProc.succeeded, false);

  // status = 2 -> failed
  nextResp = { refund_no: "SNRF1", out_refund_no: "RF1", trade_no: "TR1", money: "10.00", status: 2 };
  const rFail = await client.queryRefund({ outRefundNo: "RF1", expectedTradeNo: "TR1", expectedMoney: 10 });
  assert.equal(rFail.status, "failed");

  // unknown status -> unknown
  nextResp = { refund_no: "SNRF1", out_refund_no: "RF1", trade_no: "TR1", money: "10.00", status: "WEIRD_STATE" };
  const rUnk = await client.queryRefund({ outRefundNo: "RF1", expectedTradeNo: "TR1", expectedMoney: 10 });
  assert.equal(rUnk.status, "unknown");

  // mismatched out_refund_no -> rejects
  nextResp = { refund_no: "SNRF1", out_refund_no: "RF_OTHER", trade_no: "TR1", money: "10.00", status: 1 };
  await assert.rejects(() => client.queryRefund({ outRefundNo: "RF1" }), (e) => e?.code === "SNPAY_REFUND_IDENTITY_MISMATCH");

  // mismatched money -> rejects
  nextResp = { refund_no: "SNRF1", out_refund_no: "RF1", trade_no: "TR1", money: "9.00", status: 1 };
  await assert.rejects(() => client.queryRefund({ outRefundNo: "RF1", expectedMoney: 10 }), (e) => e?.code === "SNPAY_AMOUNT_MISMATCH");
});

test("[JL-P0-SNPAY-RF] admin snpay_api refund keeps processing lock on timeout, queries existing refundNo on retry, and uses CAS for orders.refunded_amount", async () => {
  const orderId = "22222222-2222-4222-8222-222222222222";
  const refundRows = [];
  let orderRow = {
    id: orderId,
    order_no: "JL-SNPAY-1",
    user_id: "user-1",
    status: "completed",
    payment_status: "paid",
    payment_method: "alipay",
    currency: "CNY",
    total_amount: 100,
    addon_amount: 0,
    refunded_amount: 0,
    refund_status: "none",
  };
  let simulateCasConflictOnce = true;
  let refundMode = "timeout";
  let queryCalls = [];
  let refundCalls = [];

  class FakeSnpayProviderError extends Error {
    constructor(code, message, extra = {}) {
      super(message);
      this.code = code;
      Object.assign(this, extra);
    }
  }

  const fakeService = {
    async rpc() { return { data: null, error: null }; },
    from(table) {
      let op = "select";
      let patch = null;
      const filters = {};
      const chain = {
        select() { return chain; },
        insert(row) { op = "insert"; patch = row; return chain; },
        update(p) { op = "update"; patch = p; return chain; },
        eq(k, v) { filters[k] = v; return chain; },
        order() { return chain; },
        limit() { return chain; },
        async maybeSingle() {
          if (table === "orders") return { data: { ...orderRow }, error: null };
          if (table === "refund_requests") {
            const match = refundRows.find((r) =>
              (!filters.client_request_id || r.client_request_id === filters.client_request_id) &&
              (!filters.status || r.status === filters.status)
            );
            return { data: match ?? null, error: null };
          }
          return { data: null, error: null };
        },
        async single() {
          if (table === "refund_requests" && op === "insert") {
            const created = { id: `rf-${refundRows.length + 1}`, ...patch };
            refundRows.push(created);
            return { data: { id: created.id, refund_no: created.refund_no }, error: null };
          }
          return { data: null, error: null };
        },
        then(resolve, reject) {
          const run = async () => {
            if (table === "payment_sessions") {
              return {
                data: [{ id: "ps-1", session_no: "PS-1", provider: "snpay", channel_code: "alipay", status: "paid", provider_order_no: "TR-1", payable_amount: 100, currency: "CNY" }],
                error: null,
              };
            }
            if (table === "refund_requests" && op === "select") {
              const matched = refundRows.filter((r) => (!filters.status || r.status === filters.status));
              return { data: matched, error: null };
            }
            if (table === "refund_requests" && op === "update") {
              for (const r of refundRows) {
                if (r.id === filters.id && (!filters.status || r.status === filters.status)) {
                  Object.assign(r, patch);
                }
              }
              return { data: [{ id: filters.id }], error: null };
            }
            if (table === "orders" && op === "update") {
              if (simulateCasConflictOnce) {
                simulateCasConflictOnce = false;
                orderRow.refunded_amount = 20; // Simulate concurrent partial refund of 20
                return { data: [], error: null };
              }
              if (filters.refunded_amount === orderRow.refunded_amount) {
                Object.assign(orderRow, patch);
                return { data: [{ id: orderRow.id }], error: null };
              }
              return { data: [], error: null };
            }
            return { data: [], error: null };
          };
          return run().then(resolve, reject);
        },
      };
      return chain;
    },
  };

  const route = loadTs("app/api/admin/orders/[orderId]/refund/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/admin/api-auth": { requireApiSuperAdmin: async () => ({ ok: true, user: { id: "admin-1", email: "admin@test.local" }, supabase: fakeService }) },
    "@/lib/admin/audit-log-service": { writeAdminAuditLog: async () => ({ ok: true }) },
    "@/lib/admin/dashboard-summary-cache": { invalidateDashboardSummaryCache: () => {} },
    "@/lib/cache/server-memory-cache": { invalidateServerCache: () => {} },
    "@/lib/orders/refund-closure": { closeUndeliveredRecordsForRefundedOrder: async () => {} },
    "@/lib/notifications/telegram": { notifyTelegramRefund: async () => {} },
    "@/lib/security/rate-limit": { checkRateLimit: () => ({ allowed: true }), getAdminRateLimitKey: () => "k" },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeService },
    "@/lib/payments/providers/snpay": {
      SnpayProviderError: FakeSnpayProviderError,
      refundSnpayPayment: async (input) => {
        refundCalls.push(input);
        if (refundMode === "timeout") throw new FakeSnpayProviderError("SNPAY_TIMEOUT", "超时");
        if (refundMode === "signed_reject") {
          throw new FakeSnpayProviderError("SNPAY_API_REJECTED", "余额不足", { providerErrorResponseSignatureVerified: true });
        }
        return { refundNo: "SNRF-OK", outRefundNo: input.outRefundNo, tradeNo: "TR-1", money: input.money, reduceMoney: input.money };
      },
      querySnpayRefund: async (input) => {
        queryCalls.push(input);
        return { succeeded: true, status: "succeeded", refundNo: "SNRF-RECOVERED", outRefundNo: input.outRefundNo, tradeNo: "TR-1", money: 30, reduceMoney: 30 };
      },
    },
  });

  const makeReq = (requestId) =>
    new Request(`https://www.jianlian.shop/api/admin/orders/${orderId}/refund`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ refundMethod: "snpay_api", amount: 30, reason: "测试退款", requestId }),
    });

  // 1. Timeout MUST keep refund_requests.status = 'processing' & provider_status = 'snpay_uncertain_query_required'
  const rTimeout = await route.POST(makeReq("adm-req-1"), { params: Promise.resolve({ orderId }) });
  assert.equal(rTimeout.status, 502);
  assert.equal(refundRows.length, 1);
  assert.equal(refundRows[0].status, "processing");
  assert.equal(refundRows[0].provider_status, "snpay_uncertain_query_required");
  const originalRefundNo = refundRows[0].refund_no;

  // 2. Admin retries -> queries SNPAY using ORIGINAL refund_no (NEVER calls refundSnpayPayment again!), settles with CAS (20 + 30 = 50)
  const rRetry = await route.POST(makeReq("adm-req-2"), { params: Promise.resolve({ orderId }) });
  assert.equal(rRetry.status, 200);
  assert.equal(refundCalls.length, 1, "Must NOT create a second SNPAY refund call while processing record exists");
  assert.equal(queryCalls.length, 1);
  assert.equal(queryCalls[0].outRefundNo, originalRefundNo);
  assert.equal(refundRows[0].status, "succeeded");
  assert.equal(orderRow.refunded_amount, 50, "CAS retry must preserve concurrent 20 + 30 = 50");
  assert.equal(orderRow.payment_status, "partially_refunded");

  // 3. Verified SNPAY_API_REJECTED flips status to 'failed' so lock is safely released
  refundMode = "signed_reject";
  const rReject = await route.POST(makeReq("adm-req-3"), { params: Promise.resolve({ orderId }) });
  assert.equal(rReject.status, 400);
  assert.equal(refundRows.length, 2);
  assert.equal(refundRows[1].status, "failed");
});

// ============================================================================
// 5. [JL-P1-5MAIL-COUPON & KJZY-ADDON & EXP-SYNC & Egress & Callback & AutoRefund & Scanner & 7 Suppliers]
// ============================================================================

test("[JL-P1-5MAIL-COUPON] fivemail prorates coupon refund, caps partial refund below productCap, and reads canonical DB public_token", async () => {
  const autoRefundCalls = [];
  const outcomes = [];
  // Order: 2 mailboxes @ ¥10 each = ¥20 subtotal, ¥10 coupon discount => total_amount=10, addon_amount=0
  // Seq 1 allocated (DB already holds canonical token 'db_canonical_token_1' via ignoreDuplicates race), Seq 2 throws OUT_OF_STOCK
  let allocCall = 0;
  const dbMailboxes = [];

  const fakeService = {
    async rpc(name, args) {
      if (name === "claim_supplier_fulfillment") {
        return { data: { action: "PURCHASE", request_id: args.p_request_id, attempt_token: "tok-1", status: "PURCHASING", provider_order_code: null }, error: null };
      }
      if (name === "record_supplier_fulfillment_outcome") {
        outcomes.push(args);
        return { data: { ok: true }, error: null };
      }
      return { data: null, error: null };
    },
    from(table) {
      let op = "select";
      const chain = {
        select() { return chain; },
        update() { op = "update"; return chain; },
        upsert(row) {
          op = "upsert";
          // Simulate DB already having seq_no=1 with canonical token (ignoreDuplicates keeps DB row!)
          if (!dbMailboxes.some((m) => m.seq_no === row.seq_no)) {
            dbMailboxes.push({ seq_no: row.seq_no, email: "db-authoritative@gmail.com", public_token: "db_canonical_token_1", separator: "----" });
          }
          return chain;
        },
        eq() { return chain; },
        order() { return chain; },
        async maybeSingle() {
          if (table === "orders") {
            return {
              data: { id: "ord-5m", order_no: "JL-5M-1", user_id: "u-1", status: "paid", payment_status: "paid", customer_note: "", total_amount: 10, subtotal: 20, discount_amount: 10, addon_amount: 0 },
              error: null,
            };
          }
          if (table === "fivemail_services") return { data: { upstream_price_usd: 0.05, exchange_rate: 7 }, error: null };
          return { data: null, error: null };
        },
        then(resolve, reject) {
          const run = async () => {
            if (table === "order_items" && op === "select") {
              return {
                data: [{
                  id: "oi-5m",
                  product_id: "p-1",
                  sku_id: "s-1",
                  sku_title: "Instagram",
                  product_name: "Instagram",
                  quantity: 2,
                  unit_price: 10,
                  line_total: 20,
                  delivery_type: "automatic",
                  delivery_status: "pending",
                  product_snapshot: { supplier_binding: { supplier: "fivemail", supplier_product_id: "g_api_instagram" } },
                }],
                error: null,
              };
            }
            if (table === "api_otp_mailboxes" && op === "select") {
              return { data: [...dbMailboxes], error: null };
            }
            return { data: [], error: null };
          };
          return run().then(resolve, reject);
        },
      };
      return chain;
    },
  };

  class FakeFivemailError extends Error {
    constructor(code, msg) { super(msg); this.code = code; }
  }

  const mod = loadTs("lib/providers/fivemail/fulfillment.ts", {
    "./client": {
      isFivemailAutoPurchaseEnabled: () => true,
      FivemailError: FakeFivemailError,
      allocateFivemailEmail: async () => {
        allocCall += 1;
        if (allocCall === 1) return { uid: "u1", url: "https://gapi.mailsapi.com/1", account: "stale-memory@gmail.com" };
        throw new FakeFivemailError("FIVEMAIL_OUT_OF_STOCK", "oos");
      },
    },
    "../core/supplier-balance-alert": { isSupplierInsufficientBalanceError: () => false, notifySupplierInsufficientBalance: async () => {} },
    "../../orders/auto-refund-to-balance": {
      autoRefundOrderToBalance: async (_svc, input) => {
        autoRefundCalls.push(input);
        return { ok: true, idempotent: false, refundAmount: input.amount };
      },
    },
  });

  const summary = await mod.fulfillFivemailOrderWithSupabase(fakeService, "ord-5m", "test");
  assert.equal(summary.fulfilled, 1);
  // Delivered content MUST use DB canonical email & public_token (NOT stale memory values)
  assert.match(outcomes[0].p_delivery_content, /db-authoritative@gmail\.com----https:\/\/www\.jianlian\.shop\/api\/otp\/db_canonical_token_1/);
  // Coupon prorated refund: 1 missing out of 2 on ¥10 net paid = ¥5.00 (strictly < ¥10 productCap!)
  assert.equal(autoRefundCalls.length, 1);
  assert.equal(autoRefundCalls[0].amount, 5);
});

test("[JL-P1-KJZY-ADDON] kuajingzy purchase-store deducts orders.addon_amount before paid <= totalLines check and allocation", async () => {
  const c = syntheticCandidate();
  const now = Date.parse("2026-12-17T00:00:00.000Z");
  const order = {
    id: c.orderId,
    user_id: "u-1",
    payment_status: "paid",
    payment_method: "balance",
    status: "paid",
    currency: "CNY",
    total_amount: "15.000000", // 10 product + 5 addon! Previously failed PAID_ALLOCATION_INVALID because 15 > 10
    addon_amount: "5.000000",
  };
  const item = {
    id: c.orderItemId,
    order_id: c.orderId,
    product_id: c.binding.websiteProductId,
    sku_id: c.binding.websiteSkuId,
    quantity: 1,
    line_total: "10.000000",
    delivery_type: "automatic",
    delivery_status: "pending",
    product_snapshot: {
      supplier_binding: {
        fulfillment_source: "supplier",
        supplier: "kuajingzy",
        website_product_id: c.binding.websiteProductId,
        website_sku_id: c.binding.websiteSkuId,
        supplier_product_id: c.binding.productId,
        supplier_sku: c.binding.sku,
        supplier_currency: "CNY",
        supplier_max_unit_cost: c.binding.maxUnitCost,
        supplier_min_unit_profit: c.binding.minUnitProfit,
        supplier_min_margin_bps: c.binding.minMarginBps,
        supplier_auto_purchase_enabled: true,
      },
    },
  };
  const service = {
    from(table) {
      const b = {
        select() { return b; },
        eq() { return b; },
        order() { return b; },
        single() { return b; },
        then(resolve) { return Promise.resolve({ data: table === "orders" ? order : [item], error: null }).then(resolve); },
      };
      return b;
    },
  };
  const db = createKuajingZyPurchaseStore(service, {
    clock: () => now,
    verifiedCosts: async (orderId) => ({
      source: "verified_payment_costs",
      orderId,
      settlementKind: "balance_ledger",
      settlementId: "s-1",
      provider: "internal_balance",
      currency: "CNY",
      paymentFee: "0.000000",
      otherFees: "0.000000",
      costScope: "order_settlement_only",
      checkedAt: new Date(now).toISOString(),
    }),
  });
  const rows = await db.loadCandidates(c.orderId);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].financials.paidItemAmount, "10.000000");
});

test("[EXP-SYNC & Interactive Egress] payment-session inherits order.payment_expires_at; snpay reconciliation skips interactive unpaid upsert while keeping non-interactive upsert", async () => {
  const sessionSvcSrc = readRel("lib/payments/payment-session-service.ts");
  assert.match(sessionSvcSrc, /const orderExpiryMs = Date\.parse\(business\.expiresAt\)/);
  assert.match(sessionSvcSrc, /Math\.min\(orderExpiryMs,\s*defaultExpiryMs\)/);

  const upserts = [];
  const nowMs = Date.parse("2026-12-17T01:00:00Z");
  const sessionRow = {
    id: "sess-1",
    session_no: "PS-1",
    business_type: "order",
    business_id: "ord-1",
    business_no: "JL-1",
    user_id: "u-1",
    provider: "snpay",
    channel_code: "alipay",
    currency: "CNY",
    payable_amount: "10.00",
    fee_amount: "0.00",
    provider_order_no: "SN-1",
    status: "pending",
    created_at: "2026-12-17T00:58:00Z",
    expires_at: "2026-12-17T01:13:00Z",
    last_synced_at: null,
    updated_at: "2026-12-17T00:58:00Z",
  };
  const orderRow = {
    id: "ord-1",
    order_no: "JL-1",
    user_id: "u-1",
    currency: "CNY",
    payment_method: "alipay",
    total_amount: "10.00",
    status: "pending_payment",
    payment_status: "unpaid",
    created_at: "2026-12-17T00:58:00Z",
    payment_expires_at: "2026-12-17T01:13:00Z",
    reservation_released_at: null,
  };
  const client = {
    from(table) {
      let op = "select";
      const b = {
        select() { return b; },
        eq() { return b; },
        is() { return b; },
        in() { return b; },
        update() { op = "update"; return b; },
        upsert(row) { op = "upsert"; upserts.push({ table, row }); return b; },
        async maybeSingle() {
          if (table === "payment_sessions") return { data: sessionRow, error: null };
          if (table === "orders") return { data: orderRow, error: null };
          return { data: null, error: null };
        },
        then(resolve) {
          if (table === "payment_sessions" && op === "update") return Promise.resolve({ data: [{ id: "sess-1" }], error: null }).then(resolve);
          if (table === "payment_sessions" && op === "select") return Promise.resolve({ data: [{ id: "sess-1" }], error: null }).then(resolve);
          return Promise.resolve({ data: [], error: null }).then(resolve);
        },
      };
      return b;
    },
  };

  const prevExec = process.env.SNPAY_RECONCILIATION_EXECUTE_ENABLED;
  process.env.SNPAY_RECONCILIATION_EXECUTE_ENABLED = "true";
  try {
    const recMod = loadTs("lib/payments/snpay-reconciliation-service.ts", {
      "@/lib/payments/complete-payment-service": { completePayment: async () => ({ idempotent: false }) },
      "@/lib/payments/providers": { resolveProviderForExistingSession: () => ({}) },
      "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => client },
      "@/lib/payments/snpay-reconciliation-policy.mjs": snpayPolicy,
    });
    const unpaidQuery = async () => ({
      found: true,
      paid: false,
      status: "pending",
      amount: "10.00",
      currency: "CNY",
      providerChannel: "alipay",
      providerTransactionId: "SN-1",
      rawSummary: { outTradeNo: "PS-1" },
      rawSummarySafe: { signatureVerified: true, timestampVerified: true, identityVerified: true },
    });

    // Interactive unpaid -> skips payment_reconciliations upsert!
    const rInteractive = await recMod.reconcileSnpaySession({ sessionId: "sess-1", execute: true, interactive: true }, { client, query: unpaidQuery, nowMs });
    assert.equal(rInteractive.kind, "unpaid");
    assert.equal(upserts.length, 0);

    // Non-interactive unpaid -> STILL writes 1 reconciliation row!
    const rCron = await recMod.reconcileSnpaySession({ sessionId: "sess-1", execute: true, interactive: false }, { client, query: unpaidQuery, nowMs });
    assert.equal(rCron.kind, "unpaid");
    assert.equal(upserts.length, 1);
  } finally {
    if (prevExec === undefined) delete process.env.SNPAY_RECONCILIATION_EXECUTE_ENABLED;
    else process.env.SNPAY_RECONCILIATION_EXECUTE_ENABLED = prevExec;
  }
});

test("[Callback Late Order + Minimal Log Writes] expired order callback blocks completePayment, writes manual_review evidence, and avoids verified/parsed intermediate updates", async () => {
  const keys = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  const logWrites = [];
  const sessionUpdates = [];
  const reconciliations = [];
  let completePaymentCalls = 0;

  const expiredAt = new Date(Date.now() - 60_000).toISOString();
  const createdAt = new Date(Date.now() - 1_000_000).toISOString();
  const session = {
    id: "sess-ord-late",
    session_no: "PS_LATE_ORDER_1",
    business_type: "order",
    business_id: "ord-late-1",
    business_no: "JL_LATE_1",
    status: "pending",
    payable_amount: "10.00",
    currency: "CNY",
    channel_code: "alipay",
    provider: "snpay",
    provider_order_no: "SN_LATE_1",
    provider_transaction_id: null,
    expires_at: expiredAt,
    created_at: createdAt,
  };
  const order = {
    status: "expired",
    payment_status: "unpaid",
    payment_expires_at: expiredAt,
    created_at: createdAt,
    reservation_released_at: expiredAt,
  };

  const client = {
    from(table) {
      let op = "select";
      let payload = null;
      const b = {
        select() { return b; },
        eq() { return b; },
        neq() { return b; },
        in() { return b; },
        insert(v) { op = "insert"; payload = v; logWrites.push({ table, op, v }); return b; },
        update(v) {
          op = "update";
          payload = v;
          if (table === "payment_callback_logs") logWrites.push({ table, op, v });
          if (table === "payment_sessions") sessionUpdates.push(v);
          return b;
        },
        upsert(v) { op = "upsert"; reconciliations.push(v); return b; },
        async maybeSingle() {
          if (table === "payment_sessions") return { data: session, error: null };
          if (table === "orders") return { data: order, error: null };
          return { data: null, error: null };
        },
        async single() { return { data: { id: "log-1" }, error: null }; },
        then(resolve) { return Promise.resolve({ error: null }).then(resolve); },
      };
      return b;
    },
  };

  const snpayCore = await import("../../lib/payments/providers/snpay-core.mjs");
  const snpayClient = snpayCore.createSnpayClient({
    merchantId: "900001",
    merchantPrivateKey: keys.privateKey,
    platformPublicKey: keys.publicKey,
    apiBaseUrl: "https://api.snpay.cn",
  });

  const cbSvc = loadTs("lib/payments/payment-callback-service.ts", {
    "@/lib/payments/callback-session-bootstrap.mjs": bootstrap,
    "@/lib/payments/callback-observability.mjs": observations,
    "@/lib/payments/complete-payment-service": {
      completePayment: async () => { completePaymentCalls += 1; return { idempotent: false, businessType: "order", businessId: "ord-late-1" }; },
    },
    "@/lib/payments/payment-errors": { getSafeErrorMessage: (_e, fb) => fb },
    "@/lib/payments/payment-status-machine": loadTs("lib/payments/payment-status-machine.ts"),
    "@/lib/payments/providers": {
      isPaymentChannelCode: () => true,
      normalizeProviderPaymentStatus: (s) => s,
      resolveProviderForExistingSession: () => ({
        verifyCallback: (raw, ctx) => snpayClient.verifyCallback(raw, ctx),
        parseCallback: (_p, ctx) => {
          const parsed = snpayClient.parseCallback(ctx.rawBody, ctx);
          return {
            provider: "snpay",
            businessNo: parsed.sessionNo,
            sessionNo: parsed.sessionNo,
            providerOrderNo: parsed.providerTransactionId,
            providerTransactionId: parsed.providerTransactionId,
            status: parsed.status,
            amount: parsed.amount,
            currency: "CNY",
            channelCode: parsed.channelCode,
            paidAt: parsed.paidAt,
          };
        },
        formatCallbackResponse: (r) => new Response(r.ok ? "success" : "fail", { status: r.ok ? 200 : 400 }),
      }),
    },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => client },
  });

  const payload = {
    pid: "900001",
    timestamp: String(Math.floor(Date.now() / 1000)),
    sign_type: "RSA",
    out_trade_no: "PS_LATE_ORDER_1",
    trade_no: "SN_LATE_1",
    type: "alipay",
    money: "10.00",
    trade_status: "TRADE_SUCCESS",
    endtime: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
  };
  payload.sign = snpayCore.createSnpaySignature(payload, keys.privateKey);

  const oldInfo = console.info;
  console.info = () => {};
  try {
    const res = await cbSvc.handlePaymentCallback(
      new Request("https://www.jianlian.shop/api/payments/callback/alipay", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }),
      "alipay"
    );
    assert.equal(res.status, 200);
  } finally {
    console.info = oldInfo;
  }

  assert.equal(completePaymentCalls, 0, "Expired order callback MUST NOT call completePayment");
  assert.equal(sessionUpdates.some((u) => u.reconcile_status === "provider_paid_local_unpaid"), true);
  assert.equal(reconciliations.length, 1);
  assert.equal(reconciliations[0].result, "manual_review");
  assert.equal(reconciliations[0].error_code, "CALLBACK_ORDER_PAID_AFTER_EXPIRY");
  // Exactly 1 insert + 1 final update (NO intermediate 'verified'/'parsed' updates)
  assert.equal(logWrites.filter((w) => w.op === "insert").length, 1);
  assert.equal(logWrites.filter((w) => w.op === "update").length, 1);
  assert.equal(logWrites.filter((w) => w.op === "update")[0].v.signature_result, "success");
});

test("[AutoRefund Fallback & Consistency Scanner] fallback sets partially_refunded, uses order CAS, recomputes referrer promotion_balance; scanner RF-001/RF-002 handle addon_amount and client_request_id", async () => {
  // 1. AutoRefund fallback: partial refund sets payment_status='partially_refunded' + full refund recomputes referrer promotion_balance
  const promoUpdates = [];
  const orderRow = {
    id: "ord-ar-1",
    order_no: "JL-AR-1",
    user_id: "buyer-1",
    status: "paid",
    payment_status: "paid",
    total_amount: 100,
    addon_amount: 0,
    refunded_amount: 0,
    refund_status: "none",
    currency: "CNY",
    admin_note: "",
  };
  const profile = { id: "buyer-1", email: "buyer@example.com", balance: 10 };

  const fakeService = {
    async rpc() { return { data: null, error: { code: "42883", message: "does not exist" } }; },
    from(table) {
      let op = "select";
      let patch = null;
      const filters = {};
      const chain = {
        select() { return chain; },
        insert(v) { op = "insert"; patch = v; return chain; },
        update(v) { op = "update"; patch = v; return chain; },
        eq(k, v) { filters[k] = v; return chain; },
        in(k, v) { filters[k] = v; return chain; },
        async maybeSingle() {
          if (table === "orders") return { data: { ...orderRow }, error: null };
          if (table === "profiles") return { data: { ...profile }, error: null };
          return { data: null, error: null };
        },
        async single() {
          if (table === "refund_requests") return { data: { id: "rf-ar-1", refund_no: patch.refund_no }, error: null };
          return { data: null, error: null };
        },
        then(resolve, reject) {
          const run = async () => {
            if (table === "profiles" && op === "update") {
              if (patch.promotion_balance !== undefined) {
                promoUpdates.push({ id: filters.id, promotion_balance: patch.promotion_balance });
                return { data: [{ id: filters.id }], error: null };
              }
              profile.balance = patch.balance;
              return { data: [{ id: profile.id }], error: null };
            }
            if (table === "orders" && op === "update") {
              if (filters.refunded_amount === orderRow.refunded_amount) {
                Object.assign(orderRow, patch);
                return { data: [{ id: orderRow.id }], error: null };
              }
              return { data: [], error: null };
            }
            if (table === "referral_commissions" && op === "update") {
              return { data: [{ referrer_id: "ref-1" }], error: null };
            }
            if (table === "referral_commissions" && op === "select") {
              return { data: [{ commission_amount: 12.5 }, { commission_amount: 7.5 }], error: null };
            }
            return { data: [], error: null };
          };
          return run().then(resolve, reject);
        },
      };
      return chain;
    },
  };

  const arMod = loadTs("lib/orders/auto-refund-to-balance.ts", {
    "@/lib/orders/refund-closure": { closeUndeliveredRecordsForRefundedOrder: async () => {} },
    "@/lib/notifications/telegram": { notifyTelegramRefund: async () => {}, notifyTelegramAdminAlert: async () => {} },
  });

  // Partial refund 40/100 -> payment_status must be 'partially_refunded'
  const rPart = await arMod.autoRefundOrderToBalance(fakeService, { orderId: "ord-ar-1", amount: 40, requestId: "req-part", reason: "partial" });
  assert.equal(rPart.ok, true);
  assert.equal(orderRow.payment_status, "partially_refunded");
  assert.equal(orderRow.refunded_amount, 40);

  // Remaining 60/100 -> full refund cancels referral_commissions & recomputes ref-1 promotion_balance = 20.00
  const rFull = await arMod.autoRefundOrderToBalance(fakeService, { orderId: "ord-ar-1", amount: 60, requestId: "req-full", reason: "full" });
  assert.equal(rFull.ok, true);
  assert.equal(rFull.fullRefund, true);
  assert.equal(orderRow.payment_status, "refunded");
  assert.deepEqual(promoUpdates, [{ id: "ref-1", promotion_balance: 20 }]);

  // 2. Consistency scanner RF-001 (addon_amount deducted) & RF-002 (client_request_id matched)
  const scannerService = {
    from(table) {
      const chain = {
        select() { return chain; },
        order() { return chain; },
        range() {
          if (table === "orders") {
            return Promise.resolve({
              data: [{ id: "o-1", order_no: "JL-1", status: "refunded", payment_status: "refunded", currency: "CNY", total_amount: 100, addon_amount: 10 }],
              error: null,
            });
          }
          if (table === "refund_requests") {
            return Promise.resolve({
              data: [
                { id: "r-1", refund_no: "RF-1", order_id: "o-1", requested_amount: 95, approved_amount: 95, currency: "CNY", status: "succeeded", refund_method: "balance", client_request_id: "AUTO-OOS-RF:o-1:i-1" },
              ],
              error: null,
            });
          }
          if (table === "balance_transactions") {
            return Promise.resolve({
              data: [
                { id: "bt-1", user_id: "u-1", transaction_no: "BT-1", business_type: "refund", business_id: "AUTO-OOS-RF:o-1:i-1", amount: 95, balance_before: 0, balance_after: 95, remark: "退款", created_at: "2026-12-17T00:00:00Z" },
              ],
              error: null,
            });
          }
          return Promise.resolve({ data: [], error: null });
        },
      };
      return chain;
    },
  };
  const scannerMod = loadTs("lib/consistency/scanner.ts", {
    "@/lib/admin/audit-log-service": { writeAdminAuditLog: async () => {} },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => scannerService },
  });
  assert.match(scannerMod.CONSISTENCY_SCAN_TABLE_COLUMNS.orders, /\baddon_amount\b/);
  assert.match(scannerMod.CONSISTENCY_SCAN_TABLE_COLUMNS.refund_requests, /\bclient_request_id\b/);
  const scanRes = await scannerMod.runDataConsistencyScan({ persist: false });
  assert.equal(scanRes.issues.some((i) => i.ruleCode === "RF-001"), true, "95 > (100 - 10) must trigger RF-001");
  assert.equal(scanRes.issues.some((i) => i.ruleCode === "RF-002"), false, "client_request_id match must NOT false-positive RF-002");
});

test("[7 Suppliers lastErrorCode & Bitrefill Prefix] delivery-service matches both BITREFILL_INSUFFICIENT_BALANCE and BITREFILL_BALANCE_INSUFFICIENT with suffix, and all supplier cores populate lastErrorCode", async () => {
  // 1. delivery-service handles both prefixes + :detail suffix
  for (const rawCode of [
    "BITREFILL_INSUFFICIENT_BALANCE:1.00<5.00",
    "BITREFILL_BALANCE_INSUFFICIENT:1.00<5.00",
  ]) {
    const delMod = loadTs("lib/delivery/delivery-service.ts", {
      "@/lib/providers/core/supplier-router": {
        fulfillSupplierOrderWithSupabase: async () => ({ handled: 1, fulfilled: 0, failed: 1, uncertain: 0, needsInput: 0, lastErrorCode: rawCode }),
      },
      "@/lib/providers/core/post-order-stock-refresh": { refreshSupplierStockForOrder: async () => [] },
      "@/lib/email/order-delivery-email": { sendOrderDeliveryEmail: async () => {} },
      "@/lib/notifications/telegram": { checkAndNotifyTelegramLowStockForOrder: async () => {} },
      "@/lib/security/auto-delivery-circuit-breaker": { enforceAutoDeliveryCircuitBreaker: async () => ({ allowed: true }) },
      "./local-stock-priority.mjs": {
        runLocalStockPriorityDelivery: async ({ deliverSupplier }) => ({
          reservation: { supplierFallbackCount: 1 },
          local: null,
          supplier: await deliverSupplier(),
        }),
      },
    });
    await assert.rejects(() => delMod.deliverDigitalOrder({}, "ord-br-1"), /Bitrefill 上游账户余额不足/);
  }

  // 2. Generic supplier fulfillment-core sets summary.lastErrorCode
  const coreSummary = await fulfillSupplierCandidates({
    candidates: [{ orderId: "o1", orderItemId: "i1", quantity: 1, binding: null, bindingInvalid: true, orderFields: {} }],
    store: {
      claim: async () => ({ action: "PURCHASE", requestId: "r1", attemptToken: "t1", status: "PURCHASING", orderCode: null }),
      recordOutcome: async () => {},
    },
    client: {},
    triggerSource: "test",
    createRequestId: () => "r1",
    validateReadiness: () => ({ ok: true, inputs: {} }),
    decideError: (e) => ({ state: "FAILED", retryable: false, code: e.code }),
    decideOrderResult: () => ({ kind: "uncertain", code: "PENDING" }),
    extractDeliveredContent: () => null,
    outcome: (...args) => args,
  });
  assert.equal(coreSummary.failed, 1);
  assert.equal(coreSummary.lastErrorCode, "SUPPLIER_BINDING_INVALID");

  // 3. Bitrefill local core sets summary.lastErrorCode on failure
  const localBitrefill = createBitrefillFulfillmentCore(
    {
      transport: {},
      loadPricing: async () => { throw new Error("BITREFILL_QUOTE_FAILED"); },
      loadFinancialEvidence: async () => { throw new Error("BITREFILL_P2_TRUSTED_FINANCIALS_REQUIRED"); },
      loadSupplierBalance: async () => ({}),
    },
    { assertPayment: () => {}, prepare: () => ({}), run: async () => ({}) }
  );
  const brSvc = {
    async rpc() { return { data: null, error: null }; },
    from(table) {
      const b = {
        select() { return b; },
        eq() { return b; },
        then(resolve) {
          if (table === "orders") return Promise.resolve({ data: [{ id: "o1", status: "paid", payment_status: "paid", currency: "USD" }], error: null }).then(resolve);
          if (table === "order_items") {
            return Promise.resolve({
              data: [{ id: "i1", order_id: "o1", delivery_type: "automatic", delivery_status: "pending", product_snapshot: { supplier_binding: { supplier: "bitrefill", fulfillment_source: "supplier" } } }],
              error: null,
            }).then(resolve);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve);
        },
      };
      return b;
    },
  };
  const brSummary = await localBitrefill(brSvc, "o1", "test");
  assert.equal(brSummary.failed, 1);
  assert.equal(brSummary.lastErrorCode, "BITREFILL_P2_TRUSTED_FINANCIALS_REQUIRED");

  // 4. Static contract verification that all 7 suppliers populate summary.lastErrorCode
  for (const rel of [
    "lib/providers/daju/fulfillment.ts",
    "lib/providers/core/fulfillment-core.mjs",
    "lib/providers/kuajingzy/purchase-server.ts",
    "lib/providers/didipifa/fulfillment.ts",
    "lib/providers/xingxuan/fulfillment.ts",
    "lib/providers/fivemail/fulfillment.ts",
    "lib/providers/fivesim/fulfillment.ts",
    "lib/providers/bitrefill/live-fulfillment.ts",
    "lib/providers/bitrefill/paid-order-local.mjs",
  ]) {
    assert.match(readRel(rel), /summary\.lastErrorCode\s*=/, `${rel} must set summary.lastErrorCode`);
  }
});
