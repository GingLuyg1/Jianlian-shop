import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("Block A: finance summary, operations workspace, business reports, and SKU cache invalidation", () => {
  const financeCost = read("lib/admin/finance-cost.ts");
  assert.match(financeCost, /referralCommission/);
  assert.match(financeCost, /allSettledOrders/);

  const financeRoute = read("app/api/admin/finance/summary/route.ts");
  assert.match(financeRoute, /referral_commissions/);
  assert.doesNotMatch(financeRoute, /\["pending",\s*"available",\s*"withdrawn",\s*"paid"\]/);
  assert.match(financeRoute, /metrics\.referralCommission|referralCommission/);

  const financePage = read("app/admin/finance/page.tsx");
  assert.match(financePage, /referralCommission/);
  assert.match(financePage, /返佣/);

  const opsRoute = read("app/api/admin/operations/[workspace]/route.ts");
  assert.match(opsRoute, /['"]PENDING['"],\s*['"]PURCHASING['"],\s*['"]UNCERTAIN['"],\s*['"]RECONCILIATION['"],\s*['"]NEEDS_INPUT['"]/);
  assert.match(opsRoute, /['"]FAILED['"]/);
  assert.match(opsRoute, /payment_expires_at/);

  const reports = read("lib/reports/business-reports.ts");
  assert.match(reports, /allSalesRanking/);
  assert.match(reports, /allSkuSalesRanking/);
  assert.match(reports, /firstPurchaseUsers/);

  const skuCreate = read("app/api/admin/products/[id]/skus/route.ts");
  const skuDetail = read("app/api/admin/products/[id]/skus/[skuId]/route.ts");
  assert.match(skuCreate, /revalidateProductCache/);
  assert.match(skuDetail, /revalidateProductCache/);
});

test("Block B1 & B2: 5mail/5SIM P1 fixes and workspace safeguards", () => {
  const apiOtpPoll = read("app/api/api-otp/orders/[orderNo]/poll/route.ts");
  assert.match(apiOtpPoll, /transientErrorCount/);
  assert.match(apiOtpPoll, /warning/);

  const apiOtpCheckout = read("app/api/api-otp/checkout/route.ts");
  assert.doesNotMatch(apiOtpCheckout, /reservation_released_at\s*:/);

  const seed = read("lib/providers/fivemail/catalog-seed.ts");
  assert.doesNotMatch(seed, /5mail 定制接码服务通道/);
  assert.match(seed, /专属定制邮箱接码服务通道/);

  const dict = read("lib/i18n/dictionaries/catalog-products.ts");
  assert.doesNotMatch(dict, /:\s*"[^"]*\(g_api_[^)]+\)"/);

  const batchModal = read("components/tools/ApiBatchOtpToolModal.tsx");
  assert.match(batchModal, /pollingActiveRef/);
  assert.match(batchModal, /runIdRef/);
  assert.match(batchModal, /429/);

  const apiOtpClient = read("components/api-otp/ApiOtpWorkspaceClient.tsx");
  assert.match(apiOtpClient, /warning/);

  const catalogRoute = read("app/api/temp-phone/catalog/route.ts");
  assert.match(catalogRoute, /affordable/);
  assert.match(catalogRoute, /inStockOnly/);

  const tempPhoneClient = read("components/temp-phone/TempPhoneWorkspaceClient.tsx");
  assert.match(tempPhoneClient, /loadActivations/);
  assert.match(tempPhoneClient, /刷新下一条短信/);

  const memberOrders = read("app/account/orders/page.tsx");
  assert.match(memberOrders, /进入接码工作台/);
});

test("Block B3: invite cookie fallback, ticket drag-upload & error card, order payment paid panel, EN category page", () => {
  const inviteRoute = read("app/r/[inviteCode]/route.ts");
  assert.match(inviteRoute, /jl_invite_code/);

  const authScreen = read("components/auth/AuthScreen.tsx");
  assert.match(authScreen, /jianlian_invite_code/);
  assert.match(authScreen, /jl_invite_code/);
  assert.match(authScreen, /safeLocalStorageSet/);
  assert.match(authScreen, /safeLocalStorageGet/);

  const ticketsClient = read("components/support/TicketsCenterClient.tsx");
  assert.match(ticketsClient, /listLoadError/);
  assert.match(ticketsClient, /重新加载/);
  assert.match(ticketsClient, /processAttachmentFiles/);
  assert.match(ticketsClient, /onDrop/);

  const orderPayPage = read("components/payment/OrderPaymentPage.tsx");
  assert.match(orderPayPage, /WhiteLabelReceiptButton/);
  assert.match(orderPayPage, /查看交付详情 \/ 卡密/);
  assert.match(orderPayPage, /物流发货摘要/);

  const recharge = read("components/account/AccountRechargeContent.tsx");
  assert.doesNotMatch(recharge, /RechargeProofForm/);
  assert.match(recharge, /刷新记录/);

  const allProducts = read("components/products/AllProductsContent.tsx");
  assert.match(allProducts, /scheduleSearchCommit\("",\s*true\)/);

  const orderStatus = read("lib/orders/order-status.ts");
  assert.match(orderStatus, /部分退款/);

  const receipt = read("lib/orders/white-label-receipt.mjs");
  assert.match(receipt, /paidAt/);

  const checkoutNav = read("lib/products/checkout-navigation.ts");
  assert.match(checkoutNav, /sourceParts\[1\] === "en"/);

  assert.equal(fs.existsSync(path.join(ROOT, "app/en/products/category/[slug]/page.tsx")), true);
});

test("Block C: authorized retired demo/preview/sms-code pages and dead exports stay deleted", () => {
  const deletedFiles = [
    "app/preview/layout.tsx",
    "app/preview/page.tsx",
    "app/payment/demo/page.tsx",
    "components/payment/DemoFiatPaymentPage.tsx",
    "app/order-success/gift-card-preview/page.tsx",
    "app/order-success/gift-card-preview/GiftCardPreviewClient.tsx",
    "app/products/sms-code/page.tsx",
  ];
  for (const rel of deletedFiles) {
    assert.equal(fs.existsSync(path.join(ROOT, rel)), false, `Expected ${rel} to be deleted`);
  }

  const checkoutHelpers = read("components/checkout/checkout-helpers.ts");
  assert.doesNotMatch(checkoutHelpers, /export const PRICE_LABELS/);
  assert.doesNotMatch(checkoutHelpers, /export const SKU_OPTIONS_BY_PRODUCT_ID/);
  assert.doesNotMatch(checkoutHelpers, /export function getSmsCountryByProductId/);
  assert.doesNotMatch(checkoutHelpers, /export function getAiCategoryByProductId/);

  const liveChat = read("components/support/GlobalStorefrontLiveChat.tsx");
  assert.doesNotMatch(liveChat, /"\/preview"/);

  const giftCard = read("components/orders/GiftCardDeliveryView.tsx");
  assert.doesNotMatch(giftCard, /gift-card-preview/);
});

test("Runtime behavior: receipt refund guard, paidAt camelCase, and delivery sanitizer", async () => {
  const orderPayPage = read("components/payment/OrderPaymentPage.tsx");
  assert.match(orderPayPage, /allowRefunded=\{false\}/);
  assert.match(orderPayPage, /order\.status !== "refunded" && order\.refund_status !== "full"/);

  const { isOrderEligibleForWhiteLabelReceipt, buildWhiteLabelReceipt } = await import(
    "../../lib/orders/white-label-receipt.mjs"
  );
  assert.equal(
    isOrderEligibleForWhiteLabelReceipt(
      { order_no: "ORD-RF", payment_status: "paid", status: "refunded", total_amount: 10 },
      { allowRefunded: false }
    ),
    false
  );
  const receipt = buildWhiteLabelReceipt({
    order_no: "ORD-PA",
    payment_status: "paid",
    status: "completed",
    paidAt: "2026-12-26T08:00:00.000Z",
    total_amount: 12,
    currency: "CNY",
    order_items: [{ product_name: "Test Item", quantity: 1, unit_price: 12, line_total: 12 }],
  });
  assert.match(receipt.paymentDateUtc || "", /2026-12-26/);

  const { sanitizeCustomerDeliveryText } = await import(
    "../../lib/orders/sanitize-customer-delivery.ts"
  );
  const preserved = sanitizeCustomerDeliveryText(
    "user@example.com----pass#123----https://www.jianlian.shop/api/otp/tok_abc123----note"
  );
  assert.match(preserved || "", /user@example\.com/);
  assert.match(preserved || "", /pass#123/);
  assert.match(preserved || "", /https:\/\/www\.jianlian\.shop\/api\/otp\/tok_abc123/);
  assert.match(preserved || "", /----note/);
});
