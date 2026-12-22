function toSafeMoney(value) {
  const num = Number(value ?? 0);
  return Number.isFinite(num) ? num : 0;
}

function toCents(value) {
  return Math.round(toSafeMoney(value) * 100);
}

function fromCents(cents) {
  return Math.round(cents) / 100;
}

function normalizeToken(value) {
  return String(value ?? "").trim().toLowerCase();
}

export const SUCCEEDED_REFUND_STATUSES = Object.freeze(["succeeded", "refunded", "completed"]);

const SUCCEEDED_REFUND_STATUS_SET = new Set(SUCCEEDED_REFUND_STATUSES);

export function isSucceededRefundStatus(status) {
  return SUCCEEDED_REFUND_STATUS_SET.has(normalizeToken(status));
}

/**
 * Classifies a refund_requests row into one of four accounting buckets:
 * - "balance": refunded to Jianlian site wallet balance
 * - "alipay": refunded back to Alipay (original route / external)
 * - "wechat": refunded back to WeChat Pay (original route / external)
 * - "other": refunded via other external/manual channels (USDT, bank, etc.)
 */
export function classifyRefundChannel(row) {
  const refundMethod = normalizeToken(row?.refund_method ?? row?.refundMethod);
  if (refundMethod === "balance") return "balance";

  const providerStatus = normalizeToken(row?.provider_status ?? row?.providerStatus);
  if (providerStatus.includes("alipay")) return "alipay";
  if (providerStatus.includes("wechat") || providerStatus.includes("wxpay")) return "wechat";
  if (providerStatus.includes("usdt")) return "other";

  const orderObj = Array.isArray(row?.orders) ? row.orders[0] : row?.orders;
  const paymentMethod = normalizeToken(row?.payment_method ?? row?.paymentMethod ?? orderObj?.payment_method);
  if (paymentMethod === "alipay" || paymentMethod === "alipay_invoice" || paymentMethod.startsWith("alipay")) {
    return "alipay";
  }
  if (paymentMethod === "wechat" || paymentMethod === "wechat_pay" || paymentMethod.startsWith("wechat")) {
    return "wechat";
  }
  return "other";
}

export function getRefundChannelLabel(bucket) {
  if (bucket === "balance") return "退回平台余额";
  if (bucket === "alipay") return "支付宝原路退回";
  if (bucket === "wechat") return "微信原路退回";
  if (bucket === "usdt") return "USDT 原路退回";
  return "其他外部/人工退回";
}

/**
 * Resolves a human-readable Chinese refund channel for UI ledger / order detail display.
 * Distinguishes balance, Alipay, WeChat, USDT, and other external/manual refunds.
 */
export function resolveRefundChannelDisplay(row) {
  const refundMethod = normalizeToken(row?.refund_method ?? row?.refundMethod);
  if (refundMethod === "balance") {
    return { key: "balance", label: "退回平台余额" };
  }

  const providerStatus = normalizeToken(row?.provider_status ?? row?.providerStatus);
  if (providerStatus.includes("alipay")) {
    return { key: "alipay", label: "支付宝原路退回" };
  }
  if (providerStatus.includes("wechat") || providerStatus.includes("wxpay")) {
    return { key: "wechat", label: "微信原路退回" };
  }
  if (providerStatus.includes("usdt") || providerStatus.includes("bep20") || providerStatus.includes("trc20")) {
    return { key: "usdt", label: "USDT 原路退回" };
  }

  const orderObj = Array.isArray(row?.orders) ? row.orders[0] : row?.orders;
  const paymentMethod = normalizeToken(row?.payment_method ?? row?.paymentMethod ?? orderObj?.payment_method);
  if (paymentMethod === "alipay" || paymentMethod === "alipay_invoice" || paymentMethod.startsWith("alipay")) {
    return { key: "alipay", label: "支付宝原路退回" };
  }
  if (paymentMethod === "wechat" || paymentMethod === "wechat_pay" || paymentMethod.startsWith("wechat")) {
    return { key: "wechat", label: "微信原路退回" };
  }
  if (paymentMethod.startsWith("usdt") || paymentMethod.includes("crypto")) {
    return { key: "usdt", label: "USDT 原路退回" };
  }

  const reasonCode = normalizeToken(row?.reason_code ?? row?.reasonCode);
  if (reasonCode === "admin_direct_refund" || reasonCode === "auto_out_of_stock_refund" || reasonCode === "auto_partial_out_of_stock_refund") {
    return { key: "balance", label: "退回平台余额" };
  }

  return { key: "other", label: "其他外部/人工退回" };
}

const REFUND_REASON_LABELS = Object.freeze({
  admin_external_refund: "管理员补录原路退回",
  admin_snpay_api_refund: "德云付 API 原路退回",
  admin_direct_refund: "管理员直接退回余额",
  auto_out_of_stock_refund: "缺货自动退回余额",
  auto_partial_out_of_stock_refund: "部分缺货自动退回余额",
  duplicate_payment: "重复付款",
  item_unavailable: "商品缺货/不可用",
  delivery_failed: "交付失败",
  customer_request: "用户主动申请",
  quality_issue: "商品异常/不可用",
  wrong_order: "拍错/重复下单",
  other: "其他原因",
});

export function getRefundReasonLabel(reasonCode) {
  const token = normalizeToken(reasonCode);
  if (!token) return "其他原因";
  return REFUND_REASON_LABELS[token] ?? "其他退款原因";
}

export function formatRefundReasonSummary(reasonCode, reasonDetail) {
  const label = getRefundReasonLabel(reasonCode);
  const detail = typeof reasonDetail === "string" && reasonDetail.trim() ? reasonDetail.trim() : null;
  return {
    label,
    detail,
    text: detail ? `${label}：${detail}` : label,
  };
}

export function summarizeRefundBreakdown(rows) {
  let totalCents = 0;
  let totalCount = 0;
  let balanceCents = 0;
  let balanceCount = 0;
  let externalCents = 0;
  let externalCount = 0;
  let alipayCents = 0;
  let alipayCount = 0;
  let wechatCents = 0;
  let wechatCount = 0;
  let otherCents = 0;
  let otherCount = 0;

  if (Array.isArray(rows)) {
    for (const row of rows) {
      if (!isSucceededRefundStatus(row?.status)) continue;
      const amtCents = Math.max(0, toCents(row?.approved_amount ?? row?.approvedAmount ?? row?.requested_amount ?? row?.requestedAmount));
      if (amtCents <= 0) continue;

      const bucket = classifyRefundChannel(row);
      totalCents += amtCents;
      totalCount += 1;

      if (bucket === "balance") {
        balanceCents += amtCents;
        balanceCount += 1;
      } else {
        externalCents += amtCents;
        externalCount += 1;
        if (bucket === "alipay") {
          alipayCents += amtCents;
          alipayCount += 1;
        } else if (bucket === "wechat") {
          wechatCents += amtCents;
          wechatCount += 1;
        } else {
          otherCents += amtCents;
          otherCount += 1;
        }
      }
    }
  }

  return {
    totalAmount: fromCents(totalCents),
    totalCount,
    balanceAmount: fromCents(balanceCents),
    balanceCount,
    externalAmount: fromCents(externalCents),
    externalCount,
    alipayAmount: fromCents(alipayCents),
    alipayCount,
    wechatAmount: fromCents(wechatCents),
    wechatCount,
    otherAmount: fromCents(otherCents),
    otherCount,
  };
}

const IN_FLIGHT_PENDING_STATUSES = new Set(["requested", "reviewing", "approved"]);
const PROCESSING_STATUS = "processing";

/**
 * Full-ledger status & channel summary using integer-cent accumulation.
 * Guarantees 4-bucket identity for any input (including 0-amount succeeded rows):
 *   succeededCount + inFlightCount + failedOrRejectedCount + cancelledCount === allRecordsCount
 */
export function summarizeRefundLedgerStats(rows) {
  const base = summarizeRefundBreakdown(rows);
  let allRecordsCount = 0;
  let succeededRecordsCount = 0;
  let pendingCount = 0;
  let pendingCents = 0;
  let processingCount = 0;
  let processingCents = 0;
  let failedCount = 0;
  let rejectedCount = 0;
  let cancelledCount = 0;
  let usdtCents = 0;
  let usdtCount = 0;

  if (Array.isArray(rows)) {
    for (const row of rows) {
      allRecordsCount += 1;
      const st = normalizeToken(row?.status);
      const amtCents = Math.max(
        0,
        toCents(row?.approved_amount ?? row?.approvedAmount ?? row?.requested_amount ?? row?.requestedAmount)
      );

      if (isSucceededRefundStatus(st)) {
        succeededRecordsCount += 1;
        const displayChannel = resolveRefundChannelDisplay(row);
        if (displayChannel.key === "usdt" && amtCents > 0) {
          usdtCents += amtCents;
          usdtCount += 1;
        }
        continue;
      }
      if (st === PROCESSING_STATUS) {
        processingCount += 1;
        processingCents += amtCents;
      } else if (IN_FLIGHT_PENDING_STATUSES.has(st)) {
        pendingCount += 1;
        pendingCents += amtCents;
      } else if (st === "rejected") {
        rejectedCount += 1;
      } else if (st === "cancelled") {
        cancelledCount += 1;
      } else {
        // Explicit "failed" or any unknown non-succeeded terminal status falls into failed bucket
        failedCount += 1;
      }
    }
  }

  return {
    ...base,
    usdtAmount: fromCents(usdtCents),
    usdtCount,
    allRecordsCount,
    succeededCount: succeededRecordsCount,
    succeededAmount: base.totalAmount,
    pendingCount,
    pendingAmount: fromCents(pendingCents),
    processingCount,
    processingAmount: fromCents(processingCents),
    inFlightCount: pendingCount + processingCount,
    inFlightAmount: fromCents(pendingCents + processingCents),
    failedCount,
    rejectedCount,
    cancelledCount,
    failedOrRejectedCount: failedCount + rejectedCount,
    closedNonSucceededCount: failedCount + rejectedCount + cancelledCount,
  };
}
