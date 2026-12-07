import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateKeyPairSync } from "node:crypto";

import {
  ALIPAY_INVOICE_SITE_FEE_RATE,
  EXTERNAL_CASHIER_FEE_RATE,
  ONLINE_CNY_MAXIMUM,
  WECHAT_SITE_FEE_RATE,
  calculateSiteFeeBreakdown,
  estimateExternalBuyerFee,
  expectedExternalCashierFeeRateForChannel,
  expectedSiteFeeRateForChannel,
  isOnlineCnyOverLimit,
  isOnlineFiatChannel,
  maxApiPayableForChannel,
} from "../../lib/payments/online-payment-policy.mjs";
import {
  createSnpayClient,
  createSnpaySignature,
  snpayChannelForType,
  snpayTypeForChannel,
} from "../../lib/payments/providers/snpay-core.mjs";
import {
  snpayCandidateReason,
  snpayOrderParentReason,
} from "../../lib/payments/snpay-reconciliation-policy.mjs";
import {
  isKnownPaymentChannelCode,
  PAYMENT_PROVIDER_CHANNEL_SUPPORT,
} from "../../lib/payments/manual-channel-readiness.mjs";

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");

test("online CNY policy enforces ¥1000 principal limit (excluding site 5%/1.5% + SNPay 3%)", () => {
  assert.equal(ONLINE_CNY_MAXIMUM, 1000);
  assert.equal(ALIPAY_INVOICE_SITE_FEE_RATE, 0.05);
  assert.equal(isOnlineFiatChannel("alipay_invoice"), true);
  assert.equal(isOnlineFiatChannel("alipay"), true);
  assert.equal(isOnlineFiatChannel("wechat_pay"), true);
  assert.equal(isOnlineFiatChannel("usdt_bep20"), false);
  assert.equal(isOnlineFiatChannel("balance"), false);

  assert.equal(expectedSiteFeeRateForChannel("alipay_invoice"), 0.05);
  assert.equal(expectedSiteFeeRateForChannel("alipay"), 0);
  assert.equal(expectedSiteFeeRateForChannel("wechat"), 0.015);
  assert.equal(expectedSiteFeeRateForChannel("wechat_pay"), 0.015);

  // ¥100 principal on alipay_invoice: site 5% = ¥5.00, apiPayable = ¥105.00, SNPay 3% = ¥3.15, gross = ¥108.15
  const breakdown = calculateSiteFeeBreakdown("100.00", 0.05);
  assert.equal(breakdown.siteFee, "5.00");
  assert.equal(breakdown.apiPayable, "105.00");

  const estimate = estimateExternalBuyerFee("100.00", 0.05);
  assert.equal(estimate.principal, "100.00");
  assert.equal(estimate.siteFee, "5.00");
  assert.equal(estimate.apiPayable, "105.00");
  assert.equal(estimate.buyerFeeEstimate, "3.15");
  assert.equal(estimate.totalFeeEstimate, "8.15");
  assert.equal(estimate.cashierTotalEstimate, "108.15");
  assert.equal(estimate.creditPrincipal, "100.00");

  // Principal cap boundary: fees are excluded from the ¥1000 single-order/recharge cap.
  assert.equal(isOnlineCnyOverLimit("1000.00"), false);
  assert.equal(isOnlineCnyOverLimit("1000.01"), true);
  assert.equal(maxApiPayableForChannel("alipay"), 1000);
  assert.equal(maxApiPayableForChannel("wechat"), 1015);
  assert.equal(maxApiPayableForChannel("wechat_pay"), 1015);
  assert.equal(maxApiPayableForChannel("alipay_invoice"), 1050);

  // WeChat Pay: 1.5% site fee + 3% SNPay external cashier fee (~4.5% customer-facing total)
  assert.equal(EXTERNAL_CASHIER_FEE_RATE, 0.03);
  assert.equal(WECHAT_SITE_FEE_RATE, 0.015);
  assert.equal(expectedExternalCashierFeeRateForChannel("wechat"), 0.03);
  assert.equal(expectedExternalCashierFeeRateForChannel("wechat_pay"), 0.03);
  assert.equal(expectedExternalCashierFeeRateForChannel("alipay"), 0.03);
  assert.equal(expectedExternalCashierFeeRateForChannel("alipay_invoice"), 0.03);
  assert.equal(expectedExternalCashierFeeRateForChannel("usdt_bep20"), 0);

  const wechatEstimate = estimateExternalBuyerFee(
    "100.00",
    expectedSiteFeeRateForChannel("wechat"),
    expectedExternalCashierFeeRateForChannel("wechat")
  );
  assert.equal(wechatEstimate.principal, "100.00");
  assert.equal(wechatEstimate.siteFee, "1.50");
  assert.equal(wechatEstimate.apiPayable, "101.50");
  assert.equal(wechatEstimate.buyerFeeEstimate, "3.05");
  assert.equal(wechatEstimate.totalFeeEstimate, "4.55");
  assert.equal(wechatEstimate.cashierTotalEstimate, "104.55");
  assert.equal(wechatEstimate.creditPrincipal, "100.00");
});

test("SNPay maps alipay_invoice to upstream type=alipay and verifies callbacks cleanly", () => {
  assert.equal(isKnownPaymentChannelCode("alipay_invoice"), true);
  assert.ok(PAYMENT_PROVIDER_CHANNEL_SUPPORT.snpay.includes("alipay_invoice"));
  assert.equal(snpayTypeForChannel("alipay_invoice"), "alipay");
  assert.equal(snpayChannelForType("alipay", "alipay_invoice"), "alipay_invoice");
  assert.equal(snpayChannelForType("alipay", "alipay"), "alipay");
  assert.equal(snpayChannelForType("wxpay", "alipay_invoice"), "wechat");

  const merchantKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const platformKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const nowMs = 1_760_000_000_000;
  const client = createSnpayClient({
    merchantId: "1041",
    apiBaseUrl: "https://api.snpay.cn",
    merchantPrivateKey: merchantKeys.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    platformPublicKey: platformKeys.publicKey.export({ type: "spki", format: "pem" }).toString(),
    now: () => nowMs,
  });

  const payload = {
    pid: "1041",
    type: "alipay",
    out_trade_no: "PS20261201INV001",
    trade_no: "SN20261201999",
    money: "105.00",
    trade_status: "TRADE_SUCCESS",
    endtime: "2026-12-01 20:55:00",
    timestamp: String(Math.floor(nowMs / 1000)),
    sign_type: "RSA",
  };
  const sign = createSnpaySignature(
    payload,
    platformKeys.privateKey.export({ type: "pkcs8", format: "pem" }).toString()
  );
  const rawBody = new URLSearchParams({ ...payload, sign }).toString();

  assert.equal(client.verifyCallback(rawBody, { channelCode: "alipay_invoice" }), true);
  assert.equal(client.verifyCallback(rawBody, { channelCode: "wechat" }), false);

  const parsed = client.parseCallback(rawBody, { channelCode: "alipay_invoice" });
  assert.equal(parsed.channelCode, "alipay_invoice");
  assert.equal(parsed.amount, 105);
  assert.equal(parsed.paid, true);
});

test("SNPay reconciliation accepts alipay_invoice with exact 5% site fee and <= 1000 cap", () => {
  const nowMs = Date.parse("2026-12-01T13:00:00Z");
  const session = {
    provider: "snpay",
    channel_code: "alipay_invoice",
    business_type: "order",
    business_id: "ord-1",
    business_no: "JL20261201001",
    user_id: "usr-1",
    session_no: "PS001",
    provider_order_no: "SN001",
    status: "pending",
    currency: "CNY",
    fee_amount: 5,
    payable_amount: 105,
    created_at: "2026-12-01T12:55:00Z",
    expires_at: "2026-12-01T13:10:00Z",
    last_synced_at: null,
  };
  assert.equal(snpayCandidateReason(session, nowMs), null);

  const order = {
    id: "ord-1",
    order_no: "JL20261201001",
    user_id: "usr-1",
    currency: "CNY",
    payment_method: "alipay_invoice",
    total_amount: 100,
    status: "pending_payment",
    payment_status: "unpaid",
    reservation_released_at: null,
    created_at: "2026-12-01T12:54:50Z",
    payment_expires_at: "2026-12-01T13:10:00Z",
  };
  assert.equal(snpayOrderParentReason(session, order), null);

  // Tampered fee_amount must fail closed
  assert.equal(
    snpayOrderParentReason({ ...session, fee_amount: 0, payable_amount: 100 }, order),
    "order_frozen_context_invalid"
  );
  // ¥1000 default cap & ¥2000 admin override cap with 5% invoice fee pass; principal > ¥2000 fails closed
  assert.equal(
    snpayOrderParentReason(
      { ...session, fee_amount: 50, payable_amount: 1050 },
      { ...order, total_amount: 1000 }
    ),
    null
  );
  assert.equal(
    snpayOrderParentReason(
      { ...session, fee_amount: 100, payable_amount: 2100 },
      { ...order, total_amount: 2000 }
    ),
    null
  );
  assert.equal(
    snpayOrderParentReason(
      { ...session, fee_amount: 100, payable_amount: 2100.01 },
      { ...order, total_amount: 2000.01 }
    ),
    "order_frozen_context_invalid"
  );

  // WeChat accepts ¥1000 principal (fee 15.00, payable 1015.00), both new 1.5% and legacy 0% sessions, rejecting tampered amounts
  const wxOrder = { ...order, payment_method: "wechat" };
  const wxSessionNew = { ...session, channel_code: "wechat", fee_amount: 1.5, payable_amount: 101.5 };
  const wxSessionLegacy = { ...session, channel_code: "wechat", fee_amount: 0, payable_amount: 100 };
  const wxSessionMaxPrincipal = { ...session, channel_code: "wechat", fee_amount: 15, payable_amount: 1015 };
  assert.equal(snpayOrderParentReason(wxSessionNew, wxOrder), null);
  assert.equal(snpayOrderParentReason(wxSessionLegacy, wxOrder), null);
  assert.equal(snpayOrderParentReason(wxSessionMaxPrincipal, { ...wxOrder, total_amount: 1000 }), null);
  assert.equal(
    snpayOrderParentReason({ ...wxSessionNew, fee_amount: 2, payable_amount: 102 }, wxOrder),
    "order_frozen_context_invalid"
  );
});

test("UI & security source contracts: mobile dropdown pinned, admin dialog above drawer, AML undisclosed on recharge", () => {
  const checkout = [
    read("app/checkout/page.tsx"),
    read("hooks/checkout/useCheckoutState.ts"),
    read("components/checkout/checkout-helpers.ts"),
    read("components/checkout/CheckoutPaymentMethodSelect.tsx"),
    read("components/checkout/CheckoutDialogs.tsx"),
  ].join("\n");
  assert.match(checkout, /if \(!paymentDropdownOpen \|\| isMobile\) return;/);
  assert.doesNotMatch(checkout, /document\.addEventListener\("touchstart", handlePointerDown\)/);
  assert.match(checkout, /alipay_invoice/);
  assert.match(checkout, /单笔支付金额超过 ¥1000/);
  assert.match(checkout, /请拆单支付/);
  assert.doesNotMatch(checkout, /orderAmount > 1000/);

  const recharge = read("components/account/AccountRechargeContent.tsx");
  assert.doesNotMatch(recharge, /code:\s*"alipay_invoice"/);
  assert.doesNotMatch(recharge, /title="单笔限制"/);
  assert.doesNotMatch(recharge, /洗钱|高频拆单|一周累计|多号同 IP/);

  const rechargeApi = read("app/api/recharges/route.ts");
  assert.match(rechargeApi, /RECHARGE_INVOICE_UNSUPPORTED/);

  const drawer = read("components/admin/v2/AdminDetail.tsx");
  const dialog = read("components/ui/dialog.tsx");
  assert.match(drawer, /z-\[45\]/);
  assert.match(dialog, /z-\[70\]/);

  const risk = read("lib/risk/risk-service.ts");
  assert.match(risk, /账号高频拆单充值，联系客服处理解决/);
  assert.match(risk, /AML_FIAT_STRUCTURING_BURST/);
  assert.match(risk, /AML_FIAT_NEW_ACCOUNT_DAILY_LIMIT/);
  assert.match(risk, /AML_FIAT_WEEKLY_CUMULATIVE_LIMIT/);
  assert.match(risk, /AML_FIAT_SHARED_IP_MULTI_ACCOUNT/);
  assert.match(risk, /AML_FIAT_UNPAID_BURST/);

  const payment = [
    read("app/payment/page.tsx"),
    read("components/payment/RechargePaymentPage.tsx"),
    read("components/payment/OrderPaymentPage.tsx"),
    read("components/payment/Bep20PaymentPanel.tsx"),
    read("components/payment/PaymentQrWidgets.tsx"),
  ].join("\n");
  assert.match(payment, /实时监听链上转账中/);
  assert.match(payment, /唯一识别尾数/);
  assert.match(payment, /防丢币提醒/);
  assert.match(payment, /我已完成转账，立即查账/);
});
