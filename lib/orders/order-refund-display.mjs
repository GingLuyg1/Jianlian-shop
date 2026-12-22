function toMoneyNumber(value) {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function toCents(value) {
  return Math.round(toMoneyNumber(value) * 100);
}

function fromCents(cents) {
  return Math.round(cents) / 100;
}

function formatAmount(value, currency = "CNY") {
  const amount = fromCents(Math.max(0, toCents(value)));
  const symbol = currency === "CNY" ? "¥" : currency ? `${currency} ` : "";
  return `${symbol}${amount.toFixed(2)}`;
}

const IN_FLIGHT_REFUND_STATUSES = new Set(["requested", "reviewing", "approved", "processing"]);

/**
 * Computes consistent order refund metrics for both admin order list rows and order detail drawer.
 * Uses integer-cent arithmetic to prevent IEEE-754 floating-point drift.
 * @param {Record<string, unknown> | null | undefined} order
 * @param {Array<Record<string, unknown>> | null} [refundRecords]
 */
export function computeOrderRefundSummary(order, refundRecords = null) {
  const totalCents = Math.max(0, toCents(order?.total_amount));
  const addonCents = Math.max(0, toCents(order?.addon_amount));
  const productCapCents = Math.max(0, totalCents - addonCents);
  const currency = String(order?.currency || "CNY");
  const orderStatus = String(order?.status ?? "").trim().toLowerCase();
  const paymentStatus = String(order?.payment_status ?? "").trim().toLowerCase();
  const refundStatus = String(order?.refund_status ?? "").trim().toLowerCase();

  let succeededFromRecordsCents = 0;
  let processingCents = 0;
  let processingCount = 0;
  if (Array.isArray(refundRecords)) {
    for (const rec of refundRecords) {
      const st = String(rec?.status ?? "").trim().toLowerCase();
      const amtCents = Math.max(
        0,
        toCents(
          rec?.effectiveAmount ??
            rec?.approvedAmount ??
            rec?.approved_amount ??
            rec?.requestedAmount ??
            rec?.requested_amount
        )
      );
      if (st === "succeeded" || st === "completed" || st === "refunded") {
        succeededFromRecordsCents += amtCents;
      } else if (IN_FLIGHT_REFUND_STATUSES.has(st)) {
        processingCents += amtCents;
        processingCount += 1;
      }
    }
  }

  const orderRefundedColumnCents = Math.max(0, toCents(order?.refunded_amount));
  let refundedCents = Math.max(orderRefundedColumnCents, succeededFromRecordsCents);

  const isExplicitFull =
    orderStatus === "refunded" || paymentStatus === "refunded" || refundStatus === "full";
  if (isExplicitFull && refundedCents <= 0) {
    refundedCents = productCapCents;
  }
  refundedCents = Math.min(totalCents, refundedCents);

  const remainingRefundableCents = Math.max(0, productCapCents - refundedCents);
  const netCents = Math.max(0, totalCents - refundedCents);

  let refundState = "none";
  if (isExplicitFull || (refundedCents > 0 && remainingRefundableCents <= 0 && productCapCents > 0)) {
    refundState = "full";
  } else if (
    refundedCents > 0 ||
    refundStatus === "partial" ||
    paymentStatus === "partially_refunded"
  ) {
    refundState = "partial";
  }

  const refundedAmount = fromCents(refundedCents);
  const listRefundTag =
    refundState === "full"
      ? `全额退款 · 已退 ${formatAmount(refundedAmount, currency)}`
      : refundState === "partial"
        ? `部分退款 · 已退 ${formatAmount(refundedAmount, currency)}`
        : null;

  return {
    totalAmount: fromCents(totalCents),
    addonAmount: fromCents(addonCents),
    productCap: fromCents(productCapCents),
    refundedAmount,
    netAmount: fromCents(netCents),
    remainingRefundable: fromCents(remainingRefundableCents),
    processingAmount: fromCents(processingCents),
    processingCount,
    currency,
    refundState,
    hasRefund: refundState !== "none",
    listRefundTag,
  };
}
