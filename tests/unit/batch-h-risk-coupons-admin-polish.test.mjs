import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  evaluateCouponCostFloor,
  extractKnownUnitCostCny,
} from "../../lib/coupons/coupon-cost-floor.mjs";

const root = path.resolve(process.cwd());
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("H2 extractKnownUnitCostCny respects priority and rejects invalid values", () => {
  assert.equal(extractKnownUnitCostCny(null), null);
  assert.equal(extractKnownUnitCostCny({}), null);
  assert.equal(extractKnownUnitCostCny({ supplier_unit_cost: -1, cost_price_cny: "abc", cost_price: 0 }), null);
  assert.equal(extractKnownUnitCostCny({ supplier_unit_cost: 6.5, cost_price_cny: 7.0 }), 6.5);
  assert.equal(extractKnownUnitCostCny({ cost_price_cny: "5.25", cost_price: 6.0 }), 5.25);
  assert.equal(extractKnownUnitCostCny({ primary_cost: 3.9 }), 3.9);
});

test("H2 evaluateCouponCostFloor blocks below-cost coupon discounts using exact cents", () => {
  assert.equal(
    evaluateCouponCostFloor({ unitPriceCny: 10, quantity: 1, couponDiscountCny: 0, unitCostCny: 8 }).allowed,
    true
  );
  assert.equal(
    evaluateCouponCostFloor({ unitPriceCny: 10, quantity: 1, couponDiscountCny: 5, unitCostCny: null }).allowed,
    true
  );
  const blocked = evaluateCouponCostFloor({
    unitPriceCny: 10,
    quantity: 2,
    couponDiscountCny: 5,
    unitCostCny: 8,
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.code, "COUPON_BELOW_COST_FLOOR");
  assert.equal(blocked.discountedTotalCny, 15);
  assert.equal(blocked.minCostTotalCny, 16);

  const exact = evaluateCouponCostFloor({
    unitPriceCny: 10,
    quantity: 2,
    couponDiscountCny: 4,
    unitCostCny: 8,
  });
  assert.equal(exact.allowed, true);
  assert.equal(exact.discountedTotalCny, 16);
});

test("H1 migration closes temp-phone 50-concurrency paid/processing TOCTOU gap safely", () => {
  const sql = read("supabase/migrations/20261228213000_temp_phone_concurrency_inflight_paid_guard.sql");
  assert.match(sql, /^[\s\S]*begin;[\s\S]*commit;[\s\S]*$/i);
  assert.match(sql, /set local lock_timeout = '5s'/i);
  assert.match(sql, /TEMP_PHONE_INFLIGHT_PAID_GUARD_V1/);
  assert.match(sql, /o\.status in \('paid', 'processing'\)/);
  assert.match(sql, /not exists \(\s*select 1\s+from public\.temp_phone_activations a\s+where a\.order_id = o\.id\s*\)/i);
  assert.match(sql, /revoke all on function public\.enforce_temp_phone_order_concurrency_cap\(\) from public, anon, authenticated/i);
  assert.match(sql, /BATCH_H1_POSTCHECK_ACL_TOO_BROAD/);
});

test("H2 orders preflight, didipifa/xingxuan auto-refund, and coupon batch disable are wired", () => {
  const ordersRoute = read("app/api/orders/route.ts");
  assert.match(ordersRoute, /evaluateCouponCostFloor/);
  assert.match(ordersRoute, /COUPON_BELOW_COST_FLOOR/);

  const didi = read("lib/providers/didipifa/fulfillment.ts");
  assert.match(didi, /autoRefundOrderToBalance/);
  assert.match(didi, /AUTO-COST-RF:\$\{orderId\}:\$\{orderItemId\}/);

  const xingxuan = read("lib/providers/xingxuan/fulfillment.ts");
  assert.match(xingxuan, /autoRefundOrderToBalance/);
  assert.match(xingxuan, /AUTO-COST-RF:\$\{orderId\}:\$\{orderItemId\}/);

  const couponsApi = read("app/api/admin/coupons/route.ts");
  assert.match(couponsApi, /action === "disable_batch"/);
  assert.match(couponsApi, /disable_coupon_batch/);

  const couponsPage = read("app/admin/coupons/page.tsx");
  assert.match(couponsPage, /coupons-disable-batch-btn/);
  assert.match(couponsPage, /coupons-disable-batch-confirm-btn/);
  assert.match(couponsPage, /setBatchDisableTarget\(batchFilter\)/);
});

test("H3 admin fake-effectiveness traps, refunds requested filter, and H4 soldout CTA", () => {
  const finance = read("app/admin/finance/page.tsx");
  assert.match(finance, /data-testid="finance-fee-config-readonly-disclaimer"/);

  const paySettings = read("components/admin/payments/PaymentSettingsPanel.tsx");
  assert.match(paySettings, /channel\.channel === "alipay" \|\| channel\.channel === "wechat" \|\| channel\.channel === "alipay_invoice"/);
  assert.match(paySettings, /TRON_RECEIVE_ADDRESS/);
  assert.match(paySettings, /六号易（已停用，仅历史只读）/);

  const refunds = read("app/admin/refunds/page.tsx");
  assert.match(refunds, /\{\s*value:\s*"requested",\s*label:\s*"待审核"\s*\}/);

  const purchasePanel = read("components/checkout/CheckoutPurchasePanel.tsx");
  assert.match(purchasePanel, /data-testid="checkout-soldout-support-cta"/);

  const dashboardHook = read("hooks/admin/useAdminDashboard.ts");
  assert.match(dashboardHook, /ticket summary fetch failed/);
});
