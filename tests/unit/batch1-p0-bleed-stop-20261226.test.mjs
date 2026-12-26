import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { getQrPayloadOpenAction } from "../../lib/payments/payment-artifact-presentation.mjs";

const root = process.cwd();
const readRepoFile = (relPath) => fs.readFileSync(path.join(root, relPath), "utf8");

test("Block A: tailwind.config.ts defines missing 5-step opacity scales and critical transparent modals are fixed", () => {
  const twConfig = readRepoFile("tailwind.config.ts");
  for (const step of ["15", "35", "45", "55", "65", "85"]) {
    assert.match(twConfig, new RegExp(`\\b${step}:\\s*'0\\.${step}'`));
  }

  const confirmDlg = readRepoFile("components/ui/GlassConfirmDialog.tsx");
  assert.doesNotMatch(confirmDlg, /\/42|\/96/);
  assert.match(confirmDlg, /bg-\[#FDFBF7\]\/95/);

  const apiOtpUi = readRepoFile("components/api-otp/ApiOtpWorkspaceClient.tsx");
  assert.doesNotMatch(apiOtpUi, /\/42|\/38|\/88|py-0\.2|h-4\.5 w-4\.5/);
  assert.match(apiOtpUi, /bg-\[#fffaf4\]\/95/);

  const allProducts = readRepoFile("components/products/AllProductsContent.tsx");
  assert.doesNotMatch(allProducts, /bg-\[#fffdfa\]\/92|bg-\[#fffdfa\]\/94/);

  const apiDocs = readRepoFile("components/docs/ApiDocsClient.tsx");
  assert.doesNotMatch(apiDocs, /bg-\[#fbf7f2\]\/92/);

  const publicLayout = readRepoFile("components/layout/PublicLayout.tsx");
  assert.doesNotMatch(publicLayout, /bg-\[#1C140E\]\/32|from-white\/76|to-\[#F8EEE3\]\/74|bg-white\/58|bg-white\/56|bg-white\/48|bg-white\/84/);
});

test("Block B P0-1: sanitizeCustomerDeliveryText preserves own OTP URLs across ---- and : delimiters while blocking redirects", () => {
  const src = readRepoFile("lib/orders/sanitize-customer-delivery.ts");
  const m = src.match(/const SAFE_OWN_OTP_URL_RE\s*=\s*(\/.+\/[gimsuy]*);/);
  assert.ok(m, "SAFE_OWN_OTP_URL_RE must exist");
  const re = eval(m[1]);
  const sampleUrl = "https://www.jianlian.shop/api/otp/abcdef0123456789abcdef0123456789";

  // Allowed delimiters
  assert.deepEqual(`alex@gmail.com----${sampleUrl}`.match(re), [sampleUrl]);
  assert.deepEqual(`alex@gmail.com:${sampleUrl}`.match(re), [sampleUrl]);
  assert.deepEqual(`alex@gmail.com|${sampleUrl}`.match(re), [sampleUrl]);
  assert.deepEqual(`alex@gmail.com,${sampleUrl}`.match(re), [sampleUrl]);
  assert.deepEqual(`alex@gmail.com ${sampleUrl}`.match(re), [sampleUrl]);
  assert.deepEqual(sampleUrl.match(re), [sampleUrl]);

  // Blocked spoofing/redirect patterns
  assert.equal(`https://evil.com/?next=${sampleUrl}`.match(re), null);
  assert.equal(`https://evil.com/${sampleUrl}`.match(re), null);
  assert.equal(`evil.${sampleUrl}`.match(re), null);
});

test("Block B P0-2/3/5/6: guest cookie scope, auto_refunded re-read, 200 cap, and partially_refunded compatibility", () => {
  const otpOrders = readRepoFile("app/api/api-otp/orders/route.ts");
  assert.match(otpOrders, /hasGuestOrderAccess\(request,\s*user\.id,\s*requestedOrderNo\)/);
  assert.match(otpOrders, /mailboxQuery\.eq\("order_no",\s*requestedOrderNo\)/);

  const otpCheckout = readRepoFile("app/api/api-otp/checkout/route.ts");
  assert.match(otpCheckout, /auto_refunded:\s*autoRefunded/);
  assert.match(otpCheckout, /refunded_amount:\s*normalizedRefundedAmount/);

  const mainOrders = readRepoFile("app/api/orders/route.ts");
  assert.match(mainOrders, /auto_refunded:\s*autoRefunded/);
  assert.match(mainOrders, /refunded_amount:\s*normalizedRefundedAmount/);

  const preflight = readRepoFile("lib/providers/core/supplier-order-preflight.ts");
  assert.match(preflight, /FIVEMAIL_QUANTITY_LIMIT_EXCEEDED/);
  assert.match(preflight, /FIVEMAIL_AUTO_PURCHASE_DISABLED/);

  const fmFulfill = readRepoFile("lib/providers/fivemail/fulfillment.ts");
  assert.match(fmFulfill, /if \(rawQty > 200\)/);
  assert.doesNotMatch(fmFulfill, /Math\.min\(200,/);

  const emailSvc = readRepoFile("lib/email/order-delivery-email.ts");
  assert.match(emailSvc, /\["paid",\s*"partially_refunded"\]\.includes/);

  const guestDel = readRepoFile("lib/orders/guest-verified-delivery.ts");
  assert.match(guestDel, /\["paid",\s*"partially_refunded"\]\.includes/);
  assert.match(guestDel, /\["cancelled",\s*"expired",\s*"failed",\s*"refunded"\]\.includes/);

  const adminDeliver = readRepoFile("app/api/admin/orders/[orderId]/items/[itemId]/deliver/route.ts");
  assert.match(adminDeliver, /\["paid",\s*"partially_refunded"\]\.includes/);
});

test("Block C: Temp-Phone incoming polling loop fixed, catalog force refresh, idempotency reset, and cleanup", () => {
  const catalogApi = readRepoFile("app/api/temp-phone/catalog/route.ts");
  assert.match(catalogApi, /force:\s*forceRefresh/);

  const tpUi = readRepoFile("components/temp-phone/TempPhoneWorkspaceClient.tsx");
  assert.match(tpUi, /\[incomingOrderNo,\s*incomingOrderSynced,\s*isLoggedIn,\s*loadActivations,\s*loadCatalog,\s*selectedProduct\]/);
  assert.doesNotMatch(tpUi, /skeletonLeaving|skeletonLeaveTimerRef|realtime-step|py-0\.2|h-4\.5 w-4\.5/);
  assert.match(tpUi, /min-h-0 flex-1 space-y-2\.5 overflow-y-auto/);
  assert.match(tpUi, /if \(!res\.ok\)\s*\{[\s\S]{0,260}checkoutIdempotencyRef\.current = null;/);

  const apiOtpUi = readRepoFile("components/api-otp/ApiOtpWorkspaceClient.tsx");
  assert.doesNotMatch(apiOtpUi, /pollLoopRef/);

  const gmailDetails = readRepoFile("components/products/details/GmailAccountProductDetails.tsx");
  assert.doesNotMatch(gmailDetails, /2fa\.show|2fa\.run/);
  assert.match(gmailDetails, /\/tools\?tool=2fa/);
});

test("Block D: Ticket paste updater, /reset-password guard, alipay_invoice mobile deep link, safety modal fee, USDT underpaid/expired", () => {
  const ticketsUi = readRepoFile("components/support/TicketsCenterClient.tsx");
  assert.match(ticketsUi, /typeof nextOrUpdater === "function"\s*\?\s*nextOrUpdater\(p\.images\)\s*:\s*nextOrUpdater/);
  assert.doesNotMatch(ticketsUi, /images:\s*imgs as any/);

  const resetPwd = readRepoFile("app/reset-password/page.tsx");
  assert.doesNotMatch(resetPwd, /event === "SIGNED_IN"/);
  assert.match(resetPwd, /hasRecoveryCallbackProof/);
  assert.match(resetPwd, /hasTypeRecovery && hasTokenProof/);

  const invoiceAction = getQrPayloadOpenAction({
    value: "https://qr.alipay.com/bax00001test",
    channelCode: "alipay_invoice",
    clientDevice: "mobile",
  });
  assert.ok(invoiceAction);
  assert.equal(invoiceAction.label, "打开支付宝支付");

  const orderPayPage = readRepoFile("components/payment/OrderPaymentPage.tsx");
  assert.match(orderPayPage, /amountDisplay=\{order \? displayCashierAmountText : null\}/);
  assert.match(orderPayPage, /data-testid="payment-refunded-view"/);

  const bepPanel = readRepoFile("components/payment/Bep20PaymentPanel.tsx");
  assert.match(bepPanel, /isNonPayableChainStatus/);
  assert.match(bepPanel, /underpaid/);

  const bepSummary = readRepoFile("components/account/orders/Bep20OrderPaymentSummary.tsx");
  assert.match(bepSummary, /!timingVisibility\.terminal\s*&&\s*!isExpired/);
  assert.doesNotMatch(bepSummary, /!timingVisibility\.terminal \|\| isExpired/);

  const rechargeHook = readRepoFile("hooks/payment/useRechargePayment.ts");
  assert.doesNotMatch(rechargeHook, /isCnyGatewayRecharge && recharge\?\.expiresAt/);
  const rechargePage = readRepoFile("components/payment/RechargePaymentPage.tsx");
  assert.match(rechargePage, /expiredByTime \?/);
});
