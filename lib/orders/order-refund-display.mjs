function toMoneyNumber(value) {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function roundMoney(value) {
  return Math.round(value * 100) / 100;
}

function formatAmount(value, currency = "CNY") {
  const amount = roundMoney(Math.max(0, toMoneyNumber(value)));
  const symbol = currency === "CNY" ? "¥" : currency ? `${currency} ` : "";
  return `${symbol}${amount.toFixed(2)}`;
}

const IN_FLIGHT_REFUND_STATUSES = new Set(["requested", "reviewing", "approved", "processing"]);

/**
 * Computes consistent order refund metrics for both admin order list rows and order detail drawer.
 * @param {Record<string, unknown> | null | undefined} order
 * @param {Array<Record<string, unknown>> | null} [refundRecords]
 */
export function computeOrderRefundSummary(order, refundRecords = null) {
  const totalAmount = roundMoney(Math.max(0, toMoneyNumber(order?.total_amount)));
  const addonAmount = roundMoney(Math.max(0, toMoneyNumber(order?.addon_amount)));
  const productCap = roundMoney(Math.max(0, totalAmount - addonAmount));
  const currency = String(order?.currency || "CNY");
  const orderStatus = String(order?.status ?? "").trim().toLowerCase();
  const paymentStatus = String(order?.payment_status ?? "").trim().toLowerCase();
  const refundStatus = String(order?.refund_status ?? "").trim().toLowerCase();

  let succeededFromRecords = 0;
  let processingAmount = 0;
  let processingCount = 0;
  if (Array.isArray(refundRecords)) {
    for (const rec of refundRecords) {
      const st = String(rec?.status ?? "").trim().toLowerCase();
      const amt = Math.max(
        0,
        toMoneyNumber(
          rec?.effectiveAmount ??
            rec?.approvedAmount ??
            rec?.approved_amount ??
            rec?.requestedAmount ??
            rec?.requested_amount
        )
      );
      if (st === "succeeded" || st === "completed" || st === "refunded") {
        succeededFromRecords += amt;
      } else if (IN_FLIGHT_REFUND_STATUSES.has(st)) {
        processingAmount += amt;
        processingCount += 1;
      }
    }
  }
  succeededFromRecords = roundMoney(succeededFromRecords);
  processingAmount = roundMoney(processingAmount);

  const orderRefundedColumn = roundMoney(Math.max(0, toMoneyNumber(order?.refunded_amount)));
  let refundedAmount = Math.max(orderRefundedColumn, succeededFromRecords);

  const isExplicitFull =
    orderStatus === "refunded" || paymentStatus === "refunded" || refundStatus === "full";
  if (isExplicitFull && refundedAmount <= 0) {
    refundedAmount = productCap;
  }
  refundedAmount = roundMoney(Math.min(totalAmount, refundedAmount));

  const remainingRefundable = roundMoney(Math.max(0, productCap - refundedAmount));
  const netAmount = roundMoney(Math.max(0, totalAmount - refundedAmount));

  let refundState = "none";
  if (isExplicitFull || (refundedAmount > 0 && remainingRefundable <= 0.0001 && productCap > 0)) {
    refundState = "full";
  } else if (
    refundedAmount > 0 ||
    refundStatus === "partial" ||
    paymentStatus === "partially_refunded"
  ) {
    refundState = "partial";
  }

  const listRefundTag =
    refundState === "full"
      ? `全额退款 · 已退 ${formatAmount(refundedAmount, currency)}`
      : refundState === "partial"
        ? `部分退款 · 已退 ${formatAmount(refundedAmount, currency)}`
        : null;

  return {
    totalAmount,
    addonAmount,
    productCap,
    refundedAmount,
    netAmount,
    remainingRefundable,
    processingAmount,
    processingCount,
    currency,
    refundState,
    hasRefund: refundState !== "none",
    listRefundTag,
  };
}
