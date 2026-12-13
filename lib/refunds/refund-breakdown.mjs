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
  return "其他外部/人工退回";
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
