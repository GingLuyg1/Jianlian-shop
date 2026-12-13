import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadTs } from "../helpers/payment-session-guard-harness.mjs";

test("global search drops nonexistent products.currency column and surfaces provider platform order numbers", () => {
  const source = readFileSync(new URL("../../lib/admin/global-search.ts", import.meta.url), "utf8");
  const productIdx = source.indexOf('from("products")');
  assert.ok(productIdx > -1, "products query exists");
  const productSlice = source.slice(productIdx, productIdx + 240);
  assert.match(productSlice, /\.select\("id,name,slug,status,price,created_at"\)/);
  assert.doesNotMatch(productSlice, /currency/);
  assert.match(source, /平台单号：\$\{providerNo\}/);
  assert.match(source, /业务单号：\$\{bizNo\}/);
});

test("attachPaymentSessionRefs backfills provider_trade_no and payment_session_no from payment_sessions", async () => {
  const paymentTypes = loadTs("lib/payments/admin-payment-types.ts", {});
  const queries = loadTs("lib/payments/admin-payment-queries.ts", {
    "@/lib/admin/guest-email": { sanitizeAdminEmail: (v) => v ?? null },
    "./admin-payment-types": paymentTypes,
  });
  const fakeSupabase = {
    from(table) {
      assert.equal(table, "payment_sessions");
      return {
        select() { return this; },
        in() { return this; },
        order() {
          return Promise.resolve({
            data: [
              {
                business_type: "recharge",
                business_id: "r-1",
                session_no: "PS202612100739222HK9JR",
                provider_order_no: "2026121015392412852",
                provider_transaction_id: null,
                status: "paid",
                created_at: "2026-12-10T07:39:22Z",
              },
              {
                business_type: "order",
                business_id: "o-1",
                session_no: "PS20261213062907XXXX",
                provider_order_no: "2026121314290799999",
                provider_transaction_id: null,
                status: "paid",
                created_at: "2026-12-13T06:29:07Z",
              },
            ],
            error: null,
          });
        },
      };
    },
  };

  const base = [
    {
      id: "r-1",
      source: "account_recharges",
      payment_no: "RC2026121007392207MCQH",
      business_type: "recharge",
      business_no: "RC2026121007392207MCQH",
      provider_trade_no: null,
      payment_session_no: null,
      created_at: "2026-12-10T07:39:22Z",
      payable_amount: 16,
      status: "paid",
    },
    {
      id: "p-1",
      source: "order_payments",
      order_id: "o-1",
      payment_no: "PAY20261213001",
      business_type: "order",
      business_no: "JL202612130629073823",
      provider_trade_no: null,
      payment_session_no: null,
      created_at: "2026-12-13T06:29:07Z",
      payable_amount: 49.82,
      status: "paid",
    },
  ];

  const enriched = await queries.attachPaymentSessionRefs(fakeSupabase, base);
  assert.equal(enriched[0].provider_trade_no, "2026121015392412852");
  assert.equal(enriched[0].payment_session_no, "PS202612100739222HK9JR");
  assert.equal(enriched[1].provider_trade_no, "2026121314290799999");
  assert.equal(enriched[1].payment_session_no, "PS20261213062907XXXX");

  const filtered = queries.filterPaymentRecords(enriched, { search: "2026121015392412852" });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].payment_no, "RC2026121007392207MCQH");
});

test("agent approval email builder produces bilingual HTML without leaking secrets", () => {
  const source = readFileSync(new URL("../../lib/email/agent-approval-email.ts", import.meta.url), "utf8");
  assert.match(source, /Open API Console/);
  assert.match(source, /Next Steps/);
  assert.match(source, /开发者控制台/);
  assert.match(source, /never sent in plaintext via email/);
  assert.doesNotMatch(source, /input\.appSecret|app_secret|apiSecret|password/i);
});
