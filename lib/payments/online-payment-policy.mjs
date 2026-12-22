import { compareRechargeDecimals, parseRequestedCnyAmount } from "./recharge-rate.mjs";

export const ONLINE_CNY_MINIMUM = 0.01;
export const ONLINE_CNY_MAXIMUM = 1000;
export const ONLINE_CNY_ADMIN_OVERRIDE_MAXIMUM = 2000;
export const ONLINE_CNY_SPLIT_HINT_THRESHOLD = 1000;
export const ALIPAY_INVOICE_SITE_FEE_RATE = 0.05;
export const WECHAT_SITE_FEE_RATE = 0.015;
export const EXTERNAL_CASHIER_FEE_RATE = 0.03;
export const ONLINE_PAYMENT_LIMIT_MESSAGE = "单笔支付金额上限为 ¥1000（不含手续费）\n请拆单支付或切换余额 / USDT 支付";

export function formatOnlinePaymentLimitMessage(limitCny = ONLINE_CNY_MAXIMUM, options = {}) {
  const numeric = Number(limitCny);
  const safeLimit = Number.isFinite(numeric) && numeric > 0 ? Math.round(numeric) : ONLINE_CNY_MAXIMUM;
  if (options?.isNewAccountRestricted) {
    return `当前账号处于新号保护期，单笔法币支付上限为 ¥${safeLimit}（不含手续费）\n请联系客服解除新账号风控，或切换余额 / USDT 支付`;
  }
  if (safeLimit === ONLINE_CNY_MAXIMUM && !options?.tierLabel) {
    return ONLINE_PAYMENT_LIMIT_MESSAGE;
  }
  return `当前账号单笔法币支付上限为 ¥${safeLimit}（不含手续费）\n请拆单支付、联系客服调整额度，或切换余额 / USDT 支付`;
}

function parseCnyCents(value) {
  // Preserve caller precision so values like numeric 1.001 fail the two-decimal
  // CNY contract instead of being silently rounded via toFixed(2).
  const text = typeof value === "number" && Number.isFinite(value) ? String(value) : value;
  const normalized = parseRequestedCnyAmount(text);
  if (!normalized) return null;
  const [whole, fraction = ""] = normalized.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

function formatCnyCents(cents) {
  const safe = cents < 0n ? 0n : cents;
  return `${safe / 100n}.${String(safe % 100n).padStart(2, "0")}`;
}

function feeRateBps(rate) {
  const num = Number(rate ?? 0);
  if (!Number.isFinite(num) || num <= 0) return 0n;
  return BigInt(Math.round(num * 10000));
}

export function calculateEffectiveFeeRate(siteFeeRate = 0, externalFeeRate = EXTERNAL_CASHIER_FEE_RATE) {
  const siteBps = feeRateBps(siteFeeRate);
  const extBps = feeRateBps(externalFeeRate);
  const effectiveMicroBps = (10000n + siteBps) * (10000n + extBps) - 100000000n;
  const effectiveFeeRate = Number(effectiveMicroBps) / 100000000;
  const roundedPercentBps = (effectiveMicroBps + 5000n) / 10000n;
  const effectiveFeePercent = Number(roundedPercentBps) / 100;
  const effectiveFeePercentLabel = `${effectiveFeePercent}%`;
  return {
    effectiveFeeRate,
    effectiveFeePercent,
    effectiveFeePercentLabel,
  };
}

export function isOnlineFiatChannel(channelOrMethod) {
  return ["alipay", "alipay_invoice", "wechat", "wechat_pay"].includes(String(channelOrMethod ?? "").trim().toLowerCase());
}

export function expectedSiteFeeRateForChannel(channelOrMethod) {
  const normalized = String(channelOrMethod ?? "").trim().toLowerCase();
  if (normalized === "alipay_invoice") return ALIPAY_INVOICE_SITE_FEE_RATE;
  if (normalized === "wechat" || normalized === "wechat_pay") return WECHAT_SITE_FEE_RATE;
  return 0;
}

export function expectedExternalCashierFeeRateForChannel(channelOrMethod) {
  const normalized = String(channelOrMethod ?? "").trim().toLowerCase();
  if (normalized === "alipay" || normalized === "alipay_invoice" || normalized === "wechat" || normalized === "wechat_pay") {
    return EXTERNAL_CASHIER_FEE_RATE;
  }
  return 0;
}

export function calculateSiteFeeBreakdown(principal, siteFeeRate = 0) {
  const principalCents = parseCnyCents(principal);
  if (principalCents === null) return null;
  const bps = feeRateBps(siteFeeRate);
  const siteFeeCents = bps > 0n ? (principalCents * bps + 5000n) / 10000n : 0n;
  const apiPayableCents = principalCents + siteFeeCents;
  return {
    principal: formatCnyCents(principalCents),
    siteFee: formatCnyCents(siteFeeCents),
    apiPayable: formatCnyCents(apiPayableCents),
    principalCents,
    siteFeeCents,
    apiPayableCents,
  };
}

export function maxApiPayableForChannel(channelOrMethod, limitCny = ONLINE_CNY_MAXIMUM) {
  const numericLimit = Number(limitCny);
  const effectiveCap = Number.isFinite(numericLimit) && numericLimit > 0 ? numericLimit : ONLINE_CNY_MAXIMUM;
  const siteFeeRate = expectedSiteFeeRateForChannel(channelOrMethod);
  const breakdown = calculateSiteFeeBreakdown(effectiveCap, siteFeeRate);
  return breakdown ? Number(breakdown.apiPayable) : effectiveCap;
}

// Limit: server-authoritative CNY check. Single online fiat payment principal cannot exceed the
// effective customer trust limit (default ¥1000; channel / external fees excluded from principal cap).
export function isOnlineCnyOverLimit(value, limitCny = ONLINE_CNY_MAXIMUM) {
  const text = typeof value === "number" && Number.isFinite(value) ? String(value) : value;
  const numericLimit = Number(limitCny);
  const effectiveCap = Number.isFinite(numericLimit) && numericLimit > 0 ? numericLimit : ONLINE_CNY_MAXIMUM;
  return compareRechargeDecimals(text, String(effectiveCap)) === 1;
}

export function isOnlineCnyGrossOverLimit(principal, siteFeeRate = 0, externalFeeRate = EXTERNAL_CASHIER_FEE_RATE) {
  const estimate = estimateExternalBuyerFee(principal, siteFeeRate, externalFeeRate);
  if (!estimate) return false;
  return compareRechargeDecimals(estimate.cashierTotalEstimate, String(ONLINE_CNY_MAXIMUM)) === 1;
}

export function isStrictPositiveCny(value) {
  const text = typeof value === "number" && Number.isFinite(value) ? String(value) : value;
  return parseRequestedCnyAmount(text) !== null;
}

export function onlineOrderPrincipal(price, quantity) {
  if (!Number.isSafeInteger(quantity) || quantity <= 0) return null;
  const unitCents = parseCnyCents(price);
  if (unitCents === null) return null;
  return formatCnyCents(unitCents * BigInt(quantity));
}

// Display & limit estimate. Site fee (e.g. 5% for alipay_invoice) is included in
// apiPayable sent to the gateway; external cashier fee (3%) is charged on top by SNPay.
// Neither fee increases credited principal.
export function estimateExternalBuyerFee(principal, siteFeeRate = 0, externalFeeRate = EXTERNAL_CASHIER_FEE_RATE) {
  const breakdown = calculateSiteFeeBreakdown(principal, siteFeeRate);
  if (!breakdown) return null;
  const extBps = feeRateBps(externalFeeRate);
  const externalFeeCents = extBps > 0n ? (breakdown.apiPayableCents * extBps + 5000n) / 10000n : 0n;
  const totalFeeCents = breakdown.siteFeeCents + externalFeeCents;
  const cashierTotalCents = breakdown.apiPayableCents + externalFeeCents;
  const { effectiveFeeRate, effectiveFeePercentLabel } = calculateEffectiveFeeRate(siteFeeRate, externalFeeRate);
  return {
    principal: breakdown.principal,
    siteFee: breakdown.siteFee,
    apiPayable: breakdown.apiPayable,
    buyerFeeEstimate: formatCnyCents(externalFeeCents),
    totalFeeEstimate: formatCnyCents(totalFeeCents),
    cashierTotalEstimate: formatCnyCents(cashierTotalCents),
    creditPrincipal: breakdown.principal,
    effectiveFeeRate,
    effectiveFeePercentLabel,
  };
}
