import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
const count = (text, needle) => text.split(needle).length - 1;
const migration = read("supabase/migrations/20261209170000_wechat_site_fee_completion_and_stock_sync.sql");

function between(text, start, end) {
  const s = text.indexOf(start);
  assert.ok(s >= 0, start);
  const e = text.indexOf(end, s + start.length);
  assert.ok(e > s, end);
  return text.slice(s + start.length, e);
}
const literal = (name) => {
  const m = migration.match(new RegExp(`${name} text := '((?:[^']|'')*)';`));
  assert.ok(m, name);
  return m[1].replace(/''/g, "'");
};

// Reconstruct the live complete_payment_session body from the migration chain:
// 20261008 canonical body -> 20261009 SNPay guard insert -> 20261201 invoice patch.
function reconstructCompleteSession() {
  const base = read("supabase/migrations/20261008103916_paid_before_expiry_expired_state_completion.sql");
  let def = base.slice(base.indexOf("CREATE OR REPLACE FUNCTION public.complete_payment_session("));
  def = def.slice(0, def.indexOf("$function$;", def.indexOf("AS $function$") + 14) + 11);

  const m1 = read("supabase/migrations/20261009180000_order_reconciliation_inventory_boundary.sql");
  const guard = between(m1, "replacement := $guard$    -- SNPAY-only", "$guard$ || anchor;");
  const anchor = "    v_result := public.complete_order_payment(";
  assert.equal(count(def, anchor), 1);
  def = def.replace(anchor, "    -- SNPAY-only" + guard + anchor);

  const m2 = read("supabase/migrations/20261201210000_alipay_invoice_channel_and_limits.sql");
  const oldBlock = between(m2, "old_block := $old$", "$old$;");
  const newBlock = between(m2, "new_block := $new$", "$new$;");
  assert.equal(count(def, oldBlock), 1, "20261201 anchor reproducible");
  return def.replace(oldBlock, newBlock);
}

test("WeChat fee migration anchors are unique against reconstructed live definition", () => {
  const def = reconstructCompleteSession();
  const anchors = ["a_cap", "a_fee", "a_pay"].map(literal);
  for (const a of anchors) assert.equal(count(def, a), 1, a);
  let patched = def;
  for (const [a, r] of [["a_cap", "r_cap"], ["a_fee", "r_fee"], ["a_pay", "r_pay"]]) {
    patched = patched.replace(literal(a), literal(r));
  }
  assert.match(patched, /payable_amount > 2100 -- WECHAT_SITE_FEE_BOUNDARY_V1/);
  assert.match(patched, /round\(\(v_order\.total_amount \* 0\.015\)::numeric, 2\)/);
  assert.match(patched, /round\(\(v_order\.total_amount \* 0\.05\)::numeric, 2\)/, "invoice rule kept");
  assert.doesNotMatch(patched, /payable_amount > 500\b/);
  assert.doesNotMatch(patched, /fee_amount <> 0\s*\r?\n\s*or v_session\.payable_amount is distinct from v_order\.total_amount/);
});

// Mirror of the patched SQL predicate for alipay/wechat (true => rejected).
function rejected({ channel, total, fee, payable }) {
  const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
  const expectedFee = channel === "wechat" && fee !== 0 ? r2(total * 0.015) : 0;
  return fee !== expectedFee || payable !== r2(total + fee) || payable <= 0 || payable > 2100;
}

test("patched predicate: incident order and boundaries", () => {
  assert.equal(rejected({ channel: "wechat", total: 38.9, fee: 0.58, payable: 39.48 }), false, "JL202612090735459309");
  assert.equal(rejected({ channel: "wechat", total: 100, fee: 0, payable: 100 }), false, "legacy 0% wechat");
  assert.equal(rejected({ channel: "wechat", total: 1000, fee: 15, payable: 1015 }), false);
  assert.equal(rejected({ channel: "wechat", total: 100, fee: 2, payable: 102 }), true, "tampered fee");
  assert.equal(rejected({ channel: "alipay", total: 800, fee: 0, payable: 800 }), false, ">500 alipay now allowed");
  assert.equal(rejected({ channel: "alipay", total: 100, fee: 1.5, payable: 101.5 }), true, "alipay must be 0 fee");
  assert.equal(rejected({ channel: "alipay", total: 2200, fee: 0, payable: 2200 }), true);
});

test("release_order_inventory stock-sync anchor exists exactly once in baseline", () => {
  const base = read("supabase/migrations/20260710_order_lifecycle_compatibility_baseline.sql");
  const fn = between(base, "create or replace function public.release_order_inventory(", "$$;");
  assert.equal(count(fn, literal("v_anchor")), 1);
  assert.match(fn, /v_now timestamptz := now\(\)/);
  assert.match(migration, /STOCK_SYNC_AFTER_DIGITAL_RELEASE_V1/);
  assert.match(migration, /perform public\.sync_product_available_stock\(x\.product_id\)/);
  assert.match(migration, /^begin;/m);
  assert.match(migration, /^commit;\s*$/m);
});
