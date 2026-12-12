import assert from "node:assert/strict";
import test from "node:test";
import { loadTs, source } from "../helpers/payment-session-guard-harness.mjs";

const hookPath = "hooks/payment/useOrderPayment.ts";
const hook = source(hookPath);
const hookStart = hook.indexOf("  const createSession = useCallback(");
const hookEnd = hook.indexOf("  const loadBep20Session", hookStart);
const checkout = hook.slice(hookStart, hookEnd);

function mountCheckout(result, status) {
  const state = { calls: 0, loading: false, session: null, reviewOrder: "", error: "" };
  const order = { order_no: "SYNTHETIC_ORDER" };
  const started = { current: "" };
  const inFlight = { current: false };
  function render() {
    const effects = [];
    const { createSession } = loadTs(hookPath, {}, checkout + "\nexport { createSession };", {
      order,
      orderNo: order.order_no,
      useCallback: fn => fn,
      router: {},
      orderSwitchEpochRef: { current: 0 },
      selectedChannel: "wechat",
      preferredExternalChannel: "wechat",
      canPay: true,
      creatingSession: state.loading,
      session: state.session,
      sessionRequiresReview: state.reviewOrder === order.order_no,
      externalSessionStarted: started,
      createSessionInFlight: inFlight,
      setCreatingSession: (value) => { state.loading = value; },
      setSession: (value) => { state.session = value; },
      setError: (value) => { state.error = value; },
      setSessionReviewOrder: (value) => { state.reviewOrder = value; },
      setPaymentStatus: () => {},
      getOrderErrorMessage: (error) => error.message,
      useEffect: (effect) => effects.push(effect),
      fetchWithTimeout: async (path) => {
        assert.equal(path, "/api/payments/create");
        state.calls++;
        return Response.json(result, { status });
      },
    });
    effects.forEach((effect) => effect());
    return createSession;
  }
  return { render, state };
}

test("checkout stops automatic retries after gateway failure or rate limiting", async () => {
  for (const status of [400, 429]) {
    const checkout = mountCheckout({ error: "模拟创建失败" }, status);
    checkout.render();
    await new Promise(setImmediate);
    checkout.render();
    await new Promise(setImmediate);
    checkout.render();
    assert.equal(checkout.state.calls, 1);
    assert.equal(checkout.state.loading, false);
    assert.equal(checkout.state.error, "模拟创建失败");
  }
});

test("an uncertain provider result also disables explicit repeat submission", async () => {
  const checkout = mountCheckout({ code: "SESSION_FAILED_REQUIRES_REVIEW", error: "模拟需核实" }, 400);
  checkout.render();
  await new Promise(setImmediate);
  await checkout.render()("wechat");
  assert.equal(checkout.state.calls, 1);
  assert.equal(checkout.state.reviewOrder, "SYNTHETIC_ORDER");
});

test("the guard selects only signed-response failures for the current order, channel and user", async () => {
  const path = "lib/payments/payment-session-service.ts";
  const file = source(path);
  const helper = file.slice(file.indexOf("async function assertNoUnverifiedSnpayOrderSession("), file.indexOf("async function getReusableSession("));
  class PaymentSessionError extends Error {
    constructor(code, message) { super(message); this.code = code; }
  }
  const { assertNoUnverifiedSnpayOrderSession } = loadTs(path, {}, helper + "\nexport { assertNoUnverifiedSnpayOrderSession };", {
    PaymentSessionError,
    SNPAY_UNVERIFIED_RESPONSE: "SNPAY_RESPONSE_SIGNATURE_INVALID",
    ORDER_SESSION_REVIEW_MESSAGE: "模拟需核实",
  });
  const business = { id: "order-id", businessNo: "synthetic-order", userId: "test-user" };
  const filters = new Map();
  let reply = { data: { id: "synthetic-failed-session" }, error: null };
  const query = {
    select() { return query; },
    eq(key, value) { filters.set(key, value); return query; },
    contains(key, value) { filters.set(key, value); return query; },
    limit(value) { assert.equal(value, 1); return query; },
    async maybeSingle() { return reply; },
  };
  const db = { from: (table) => { assert.equal(table, "payment_sessions"); return query; } };
  await assert.rejects(assertNoUnverifiedSnpayOrderSession(db, business, "wechat"), { code: "SESSION_FAILED_REQUIRES_REVIEW" });
  assert.deepEqual(Object.fromEntries(filters), {
    business_type: "order", business_id: business.id, business_no: business.businessNo,
    user_id: business.userId, channel_code: "wechat", provider: "snpay", status: "failed",
    metadata: { errorCode: "SNPAY_RESPONSE_SIGNATURE_INVALID" },
  });
  reply = { data: null, error: null };
  await assertNoUnverifiedSnpayOrderSession(db, business, "wechat");
  reply = { data: null, error: Error("read failed") };
  await assert.rejects(assertNoUnverifiedSnpayOrderSession(db, business, "wechat"), /read failed/);
  assert.match(file, /assertNoUnverifiedSnpayOrderSession\(service, business, channelCode\)[\s\S]+const reserved = await reservePaymentSession/);
  assert.match(file, /const reserved = await reservePaymentSession[\s\S]+assertNoUnverifiedSnpayOrderSession\(service, business, channel\.code\)[\s\S]+resolveProviderForNewPayment\(channel\)\.createPayment/);
});
