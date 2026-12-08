export const LIUHAOYI_MIN_PAYMENT_CENTS = 1n;
export const LIUHAOYI_MAX_PAYMENT_CENTS = 100000n;

export function isLiuhaoyiPaymentMethod(value) {
  return value === "alipay" || value === "alipay_invoice" || value === "wechat_pay" || value === "wechat";
}

export function cnyToMinorUnits(value) {
  const normalized = typeof value === "number"
    ? (Number.isFinite(value) ? value.toFixed(2) : "")
    : String(value ?? "").trim();
  const match = /^(0|[1-9]\d*)(?:\.(\d{1,2}))?$/.exec(normalized);
  if (!match) return null;
  return BigInt(match[1]) * 100n + BigInt((match[2] ?? "").padEnd(2, "0"));
}

export function isLiuhaoyiAmountOverLimit(value) {
  const cents = cnyToMinorUnits(value);
  return cents !== null && cents > LIUHAOYI_MAX_PAYMENT_CENTS;
}

export function assertLiuhaoyiPaymentAmount(value, maxCny = 1000) {
  const cents = cnyToMinorUnits(value);
  if (cents === null) {
    throw new Error("六号易支付金额必须是最多两位小数的人民币金额");
  }
  if (cents < LIUHAOYI_MIN_PAYMENT_CENTS) {
    throw new Error("单笔支付金额最低为 ¥0.01");
  }
  const maxNumeric = Number(maxCny);
  const maxCents = Number.isFinite(maxNumeric) && maxNumeric > 0
    ? BigInt(Math.round(maxNumeric * 100))
    : LIUHAOYI_MAX_PAYMENT_CENTS;
  if (cents > maxCents) {
    throw new Error("单笔支付金额超限，建议分单购买或切换余额/USDT支付");
  }
  return `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`;
}

export function assertLiuhaoyiAmountBreakdown(requestedAmount, feeAmount, payableAmount, maxCny = 1000) {
  const requested = assertLiuhaoyiPaymentAmount(requestedAmount, maxCny);
  const requestedCents = cnyToMinorUnits(requestedAmount);
  const feeCents = cnyToMinorUnits(feeAmount);
  const payableCents = cnyToMinorUnits(payableAmount);
  if (feeCents !== 0n || requestedCents === null || payableCents !== requestedCents) {
    throw new Error("六号易支付不得由本站附加买家手续费");
  }
  return requested;
}
