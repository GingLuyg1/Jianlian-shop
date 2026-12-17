import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("P1-04: referral commission sync wired across all USDT, manual review, and late payment recharge paths", () => {
  const trcVerify = read("app/api/recharges/[rechargeNo]/trc20/verify/route.ts");
  assert.match(trcVerify, /syncRechargeReferralCommissionSafe\(service,\s*recharge\.id\)/);
  assert.match(trcVerify, /queueRechargeSuccessEmailBestEffort\(recharge\.id,\s*"trc20_verify"\)/);

  const trcService = read("lib/payments/trc20-chain-service.ts");
  assert.match(trcService, /syncRechargeReferralCommissionSafe\(service,\s*rechargeId\)/);
  assert.match(trcService, /queueRechargeSuccessEmailBestEffort\(rechargeId,\s*"trc20_auto_scan"\)/);

  const bepScanner = read("lib/recharges/bep20-recharge-scanner.ts");
  const bepMatches = bepScanner.match(/syncRechargeReferralCommissionSafe\(service,\s*match\.rechargeId\)/g) ?? [];
  assert.equal(bepMatches.length, 2, "both legacy and order_driven BEP20 scanner loops must sync referral commission");

  const reviewService = read("lib/recharges/review-service.ts");
  assert.match(reviewService, /syncRechargeReferralCommissionSafe\(service,\s*recharge\.id\)/);

  const lateService = read("lib/recharges/snpay-late-payment-service.ts");
  assert.match(lateService, /syncRechargeReferralCommissionSafe\(service,\s*recharge\.id\)/);
});

test("P1-06: finance summary uses immutable per-session fee snapshots and includes direct USDT recharges without double-counting", () => {
  const financeCost = read("lib/admin/finance-cost.ts");
  assert.match(financeCost, /export function getFiatGatewayFeeRate/);
  assert.match(financeCost, /DEFAULT_FIAT_EFFECTIVE_LOSS_RATE = 0\.01/);
  assert.match(financeCost, /lockedFeeByOrderId/);

  const summaryRoute = read("app/api/admin/finance/summary/route.ts");
  assert.match(summaryRoute, /extractLockedFeeSnapshot/);
  assert.match(summaryRoute, /loadFinanceChannelFeeConfig/);
  assert.match(summaryRoute, /paidSessionRechargeIds/);
  assert.match(summaryRoute, /directRechargesWithoutSession/);
  assert.match(summaryRoute, /paidRecharges,/);
});

test("P1-09 & P1-34: manual delivery override and logistics shipment use atomic DB RPCs with manual unique index", () => {
  const deliverRoute = read("app/api/admin/orders/[orderId]/items/[itemId]/deliver/route.ts");
  assert.match(deliverRoute, /rpc\(\s*"admin_deliver_order_item_override"/);
  assert.doesNotMatch(deliverRoute, /\.from\("digital_delivery_secrets"\)\.insert/);

  const orderRoute = read("app/api/admin/orders/[orderId]/route.ts");
  assert.match(orderRoute, /rpc\(\s*"admin_ship_logistics_order"/);

  const migration = read("supabase/migrations/20261203095000_phase_b_batch2_delivery_and_logistics_atomicity.sql");
  assert.match(migration, /order_deliveries_manual_item_delivered_uidx/);
  assert.match(migration, /delivery_type = 'manual_delivery'/);
  assert.match(migration, /function public\.admin_deliver_order_item_override/);
  assert.match(migration, /function public\.admin_ship_logistics_order/);
  assert.match(migration, /current_setting\('role', true\)/);
});

test("P1-22: checkout and product detail pages import matchers from lightweight detail-matchers without bypassing dynamic()", () => {
  const checkout = [
    read("app/checkout/page.tsx"),
    read("components/checkout/checkout-detail-registry.tsx"),
    read("components/checkout/CheckoutProductDetailCard.tsx"),
    read("components/checkout/CheckoutPurchasePanel.tsx"),
    read("hooks/checkout/useCheckoutState.ts"),
  ].join("\n");
  const detail = read("app/products/[id]/page.tsx");
  for (const src of [checkout, detail]) {
    assert.match(src, /@\/lib\/products\/detail-matchers/);
    assert.doesNotMatch(src, /^import\s+\{[^}]*\}\s+from\s+"@\/components\/products\/details\/(MuseProductDetails|AppleGiftCardProductDetails|SimTopupServiceProductDetails)"/m);
  }
});

test("P1-24 & P1-26: HoverMarqueeText gates mobile autoScroll by IntersectionObserver and payment page isolates countdown ticks", () => {
  const marquee = read("components/ui/HoverMarqueeText.tsx");
  assert.match(marquee, /IntersectionObserver/);
  assert.match(marquee, /scrolling && "will-change-transform"/);

  const payment = [
    read("app/payment/page.tsx"),
    read("hooks/payment/useRechargePayment.ts"),
    read("hooks/payment/useOrderPayment.ts"),
    read("components/payment/RechargePaymentPage.tsx"),
    read("components/payment/OrderPaymentPage.tsx"),
    read("components/payment/Bep20PaymentPanel.tsx"),
    read("components/payment/PaymentQrWidgets.tsx"),
  ].join("\n");
  assert.match(payment, /UsdtCountdownProgressBar/);
  assert.match(payment, /PaymentRemainingText/);
  assert.match(payment, /useExpiryFlag/);
  assert.doesNotMatch(payment, /setInterval\(\(\) => setNowTick/);
});

test("P1-30 & P1-31: admin users exposes truncation & merged detail scope, and admin dashboard uses server paginated series", () => {
  const usersList = read("app/api/admin/users/route.ts");
  assert.match(usersList, /truncated\b/);
  assert.match(usersList, /loadPagedProfiles/);

  const userDetail = read("app/api/admin/users/[userId]/route.ts");
  assert.match(userDetail, /resolveSameEmailUserScope/);
  assert.match(userDetail, /loadPaginatedRowsForUsers/);
  assert.match(userDetail, /mergedUserIds:/);

  const dashboard = [
    read("app/admin/page.tsx"),
    read("components/admin/dashboard/admin-dashboard-loader.ts"),
    read("components/admin/dashboard/AdminDashboardSections.tsx"),
    read("hooks/admin/useAdminDashboard.ts"),
  ].join("\n");
  assert.match(dashboard, /\/api\/admin\/dashboard\/series\?since=/);
  assert.match(dashboard, /fastSummary\?\.todos\.pendingOrders \?\?/);
  assert.doesNotMatch(dashboard, /getSupabaseBrowserClient\(\);\s*const today = startOfToday/);
});
