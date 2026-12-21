import test from "node:test";
import assert from "node:assert/strict";
import { loadTs, source } from "../helpers/payment-session-guard-harness.mjs";

const processStub = {
  env: {
    SUPPLIER_AUTO_PURCHASE_ENABLED: "true",
    XINGXUAN_AUTO_PURCHASE_ENABLED: "true",
    XINGXUAN_API_KEY: "fixture",
    XINGXUAN_API_SECRET: "fixture",
  },
};

function mockSupplier(responses) {
  const submitted = [];
  const client = loadTs("lib/providers/xingxuan/client.ts", {
    "@/lib/providers/xingxuan/signing.mjs": { signDujiaoNextRequest: () => ({ signature: "fixture" }) },
  }, undefined, {
    process: processStub,
    setTimeout: callback => callback(),
    fetch: async (_url, request) => {
      submitted.push(request.body);
      return responses.shift();
    },
  });
  return { client, submitted };
}

const purchase = {
  skuId: 2422, quantity: 1, downstreamOrderNo: "jl_test",
  manualFormData: { invite_code: "ABC123" },
};

test("Muse gateway retry preserves the order key and the entire original purchase payload", async () => {
  const { client, submitted } = mockSupplier([
    new Response("", { status: 502 }),
    Response.json({ ok: true, order_id: 12, status: "paid" }),
  ]);
  const order = await client.createXingxuanClient().createOrder(purchase);
  assert.equal(order.order_id, 12);
  assert.equal(submitted.length, 2);
  assert.equal(submitted[0], submitted[1]);
  assert.equal(JSON.parse(submitted[1]).downstream_order_no, "jl_test");
});

test("Business errors, ambiguous charges and existing order IDs never trigger another POST", async () => {
  for (const [status, body, code] of [
    [503, { error_code: "payment_outcome_unknown" }, "XINGXUAN_PAYMENT_OUTCOME_UNKNOWN"],
    [502, { order_id: 12 }, "XINGXUAN_PAYMENT_OUTCOME_UNKNOWN"],
    [409, { error_code: "insufficient_stock" }, "XINGXUAN_INSUFFICIENT_STOCK"],
    [200, { ok: false, error_code: "payment_failed" }, "XINGXUAN_PAYMENT_FAILED"],
  ]) {
    const { client, submitted } = mockSupplier([Response.json(body, { status })]);
    await assert.rejects(client.createXingxuanClient().createOrder(purchase), { code });
    assert.equal(submitted.length, 1);
  }
});

async function runFulfillment(action, status, orderCode, response) {
  const { client, submitted } = mockSupplier([
    response ?? Response.json({ ok: true, order_id: 12, status, fulfillment: { payload: "internal" } }),
  ]);
  const { fulfillXingxuanOrderWithSupabase } = loadTs("lib/providers/xingxuan/fulfillment.ts", {
    "./client": client,
    "./order-key": loadTs("lib/providers/xingxuan/order-key.ts", {}),
    "../core/supplier-router-core.mjs": { zeroSupplierSummary: () => ({ handled: 0, fulfilled: 0, uncertain: 0, failed: 0 }) },
    "../core/supplier-balance-alert": { isSupplierInsufficientBalanceError: () => false },
  }, undefined, { process: processStub, setTimeout: callback => callback() });
  const item = { id: "item1", quantity: 1, product_snapshot: { supplier_binding: {
    fulfillment_source: "supplier", supplier: "xingxuan", supplier_sku: "2422",
  } } };
  const order = { id: "order1", payment_status: "paid", status: "processing", customer_note: "Muse 邀请码：ABC123" };
  const outcomes = [];
  const db = {
    from: table => ({ select: () => ({ eq: () => table === "orders"
      ? { maybeSingle: () => ({ data: order }) } : { data: [item] } }) }),
    rpc: async (name, args) => {
      if (name === "claim_supplier_fulfillment") {
        return { data: { action, status: "PURCHASING", request_id: "test", provider_order_code: orderCode } };
      }
      outcomes.push(args);
      return { error: null };
    },
  };
  await fulfillXingxuanOrderWithSupabase(db, order.id, "test");
  return { outcomes, submitted };
}

test("Ambiguous Muse response with an upstream order ID permits lookup only", async () => {
  const { outcomes, submitted } = await runFulfillment("PURCHASE", null, null,
    Response.json({ ok: false, order_id: 12 }, {status: 503}));
  assert.equal(submitted.length, 1);
  assert.equal(outcomes[0].p_status, "UNCERTAIN");
  assert.equal(outcomes[0].p_provider_order_code, "12");
  assert.equal(outcomes[0].p_delivery_content, null);
});

test("Muse only issues a customer receipt after explicit acceptance", async () => {
  for (const status of ["", "pending", "unpaid"]) {
    const { outcomes } = await runFulfillment("PURCHASE", status);
    assert.equal(outcomes[0].p_status, "UNCERTAIN");
    assert.equal(outcomes[0].p_delivery_content, null);
  }
  const { outcomes } = await runFulfillment("PURCHASE", "paid");
  assert.equal(outcomes[0].p_status, "FULFILLED");
  assert.doesNotMatch(outcomes[0].p_delivery_content, /internal/);
  const query = await runFulfillment("QUERY", "paid", "invalid");
  assert.equal(query.submitted.length, 0);
});

test("Guest and registered entries group without duplicating spend; admin identity and order ownership stay separate", () => {
  const { mergeSameEmailUsers } = loadTs("lib/admin/user-dedup.ts", {});
  const route = "app/api/admin/users/route.ts";
  const { attachUserSpendMetrics } = loadTs(route, {
    "next/server": {}, "@/lib/admin/api-auth": {}, "@/lib/admin/user-dedup": {},
    "@/lib/admin/user-management-compatibility.mjs": {}, "@/lib/security/postgrest-sanitize": {},
    "@/lib/supabase/paginated-select": {}, "@/lib/supabase/service-role": {}, "@/lib/risk/customer-trust-service": {},
  }, source(route) + "\nexport { attachUserSpendMetrics };");
  const user = { role: "user", email: "buyer@example.com", id: "member", balance: 0 };
  const rows = mergeSameEmailUsers([
    { ...user, email: " Buyer@EXAMPLE.com ", id: "guest", isGuest: true },
    { ...user, id: "admin", role: "admin" },
    user,
  ]);
  const order = { id: "o", status: "processing", payment_status: "paid", total_amount: 0.8,
    user_id: "guest", customer_email: user.email };
  const result = attachUserSpendMetrics(rows, [order, order]);
  assert.equal(result.length, 2);
  const member = result.find(row => row.id === "member");
  assert.deepEqual(member.mergedGuestIds, ["guest"]);
  assert.equal(member.paidOrderCount, 1);
  assert.equal(member.totalSpend, 0.8);
  assert.equal(result.find(row => row.id === "admin").totalSpend, 0);
});
test("Cross-page paid guest is listed once under its member without merging unrelated buyers or hiding filtered accounts", async () => {
  const route = "app/api/admin/users/route.ts";
  const { groupPageContacts } = loadTs(route, {
    "next/server": {}, "@/lib/admin/api-auth": {}, "@/lib/admin/user-dedup": loadTs("lib/admin/user-dedup.ts", {}),
    "@/lib/admin/user-management-compatibility.mjs": {}, "@/lib/security/postgrest-sanitize": {},
    "@/lib/supabase/paginated-select": {chunkArray: rows => rows.length ? [rows] : []},
    "@/lib/supabase/service-role": {}, "@/lib/risk/customer-trust-service": {},
  }, source(route) + "\nexport { groupPageContacts };");
  const member = {id: "member", email: "a@example.test", role: "user", balance: 0};
  const guest = {...member, id: "guest", isGuest: true};
  const db = {from: () => ({select: () => ({in: (key, values) => ({eq: () => {
    if (key === "email") {
      assert.deepEqual(values, [member.email]);
      return {data: [member]};
    }
    assert.deepEqual(values, ["guest","other"]);
    return {data: [{...guest,email:"guest_abc@guest.jianlian.shop"},{...member,id:"other",email:"b@example.test"}]};
  }})})})};
  const paid = {user_id: "guest",customer_email: member.email};
  const options = {includeLinked: true, allowCrossPage: true};
  assert.deepEqual(await groupPageContacts(db,[guest],[paid],options),[]);
  const page = await groupPageContacts(db,[member],[paid,{...paid,user_id:"other"}],options);
  assert.equal(page.length,1);
  assert.deepEqual(page[0].mergedUserIds,["guest"]);
  assert.equal((await groupPageContacts(db,[guest],[paid],{includeLinked:false,allowCrossPage:false})).length,1);
});
