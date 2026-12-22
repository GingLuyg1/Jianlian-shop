function toSafeMoney(value) {
  const num = Number(value ?? 0);
  return Number.isFinite(num) ? num : 0;
}

function roundMoney(value) {
  return Math.round(value * 100) / 100;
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

const IN_FLIGHT_PENDING_STATUSES = new Set(["requested", "reviewing", "approved"]);
const PROCESSING_STATUS = "processing";
const FAILED_OR_REJECTED_STATUSES = new Set(["failed", "rejected"]);

export function summarizeRefundLedgerStats(rows) {
  const base = summarizeRefundBreakdown(rows);
  let allRecordsCount = 0;
  let pendingCount = 0;
  let pendingAmount = 0;
  let processingCount = 0;
  let processingAmount = 0;
  let failedCount = 0;
  let rejectedCount = 0;
  let cancelledCount = 0;
  let otherStatusCount = 0;
  let usdtAmount = 0;
  let usdtCount = 0;

  if (Array.isArray(rows)) {
    for (const row of rows) {
      allRecordsCount += 1;
      const st = normalizeToken(row?.status);
      const amt = Math.max(0, toSafeMoney(row?.approved_amount ?? row?.approvedAmount ?? row?.requested_amount ?? row?.requestedAmount));

      if (isSucceededRefundStatus(st)) {
        const displayChannel = resolveRefundChannelDisplay(row);
        if (displayChannel.key === "usdt" && amt > 0) {
          usdtAmount += amt;
          usdtCount += 1;
        }
        continue;
      }
      if (st === PROCESSING_STATUS) {
        processingCount += 1;
        processingAmount += amt;
      } else if (IN_FLIGHT_PENDING_STATUSES.has(st)) {
        pendingCount += 1;
        pendingAmount += amt;
      } else if (st === "failed") {
        failedCount += 1;
      } else if (st === "rejected") {
        rejectedCount += 1;
      } else if (st === "cancelled") {
        cancelledCount += 1;
      } else if (FAILED_OR_REJECTED_STATUSES.has(st)) {
        failedCount += 1;
      } else {
        otherStatusCount += 1;
      }
    }
  }

  return {
    ...base,
    usdtAmount: roundMoney(usdtAmount),
    usdtCount,
    allRecordsCount,
    succeededCount: base.totalCount,
    succeededAmount: base.totalAmount,
    pendingCount,
    pendingAmount: roundMoney(pendingAmount),
    processingCount,
    processingAmount: roundMoney(processingAmount),
    inFlightCount: pendingCount + processingCount,
    inFlightAmount: roundMoney(pendingAmount + processingAmount),
    failedCount,
    rejectedCount,
    cancelledCount,
    failedOrRejectedCount: failedCount + rejectedCount,
    closedNonSucceededCount: failedCount + rejectedCount + cancelledCount + otherStatusCount,
  };
}

export function summarizeRefundBreakdown(rows) {
  const summary = {
    totalAmount: 0,
    totalCount: 0,
    balanceAmount: 0,
    balanceCount: 0,
    externalAmount: 0,
    externalCount: 0,
    alipayAmount: 0,
    alipayCount: 0,
    wechatAmount: 0,
    wechatCount: 0,
    otherAmount: 0,
    otherCount: 0,
  };

  if (!Array.isArray(rows)) return summary;

  for (const row of rows) {
    if (!isSucceededRefundStatus(row?.status)) continue;
    const amt = Math.max(0, toSafeMoney(row?.approved_amount ?? row?.approvedAmount ?? row?.requested_amount ?? row?.requestedAmount));
    if (amt <= 0) continue;

    const bucket = classifyRefundChannel(row);
    summary.totalAmount += amt;
    summary.totalCount += 1;

    if (bucket === "balance") {
      summary.balanceAmount += amt;
      summary.balanceCount += 1;
    } else {
      summary.externalAmount += amt;
      summary.externalCount += 1;
      if (bucket === "alipay") {
        summary.alipayAmount += amt;
        summary.alipayCount += 1;
      } else if (bucket === "wechat") {
        summary.wechatAmount += amt;
        summary.wechatCount += 1;
      } else {
        summary.otherAmount += amt;
        summary.otherCount += 1;
      }
    }
  }

  return {
    ...summary,
    totalAmount: roundMoney(summary.totalAmount),
    balanceAmount: roundMoney(summary.balanceAmount),
    externalAmount: roundMoney(summary.externalAmount),
    alipayAmount: roundMoney(summary.alipayAmount),
    wechatAmount: roundMoney(summary.wechatAmount),
    otherAmount: roundMoney(summary.otherAmount),
  };
}
