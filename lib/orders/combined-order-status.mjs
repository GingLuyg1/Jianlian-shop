export function getCombinedOrderStatusBadge(
  orderStatusRaw,
  paymentStatusRaw,
  refundStatusRaw = "",
  refundedAmountRaw = 0
) {
  const orderStatus = String(orderStatusRaw ?? "").trim().toLowerCase();
  const paymentStatus = String(paymentStatusRaw ?? "").trim().toLowerCase();
  const refundStatus = String(refundStatusRaw ?? "").trim().toLowerCase();
  const refundedAmount = Number(refundedAmountRaw ?? 0);

  if (orderStatus === "refunded" || paymentStatus === "refunded" || refundStatus === "full") {
    return { label: "已退款", tone: "neutral" };
  }

  if (
    paymentStatus === "partially_refunded" ||
    refundStatus === "partial" ||
    (Number.isFinite(refundedAmount) && refundedAmount > 0)
  ) {
    return { label: "部分退款", tone: "warning" };
  }

  if (paymentStatus === "paid") {
    if (orderStatus === "completed") {
      return { label: "已完成", tone: "success" };
    }
    if (orderStatus === "delivered") {
      return { label: "已发货", tone: "success" };
    }
    if (orderStatus === "cancelled") {
      return { label: "已取消 · 已支付", tone: "danger" };
    }
    if (orderStatus === "expired") {
      return { label: "已过期 · 已支付", tone: "danger" };
    }
    if (orderStatus === "failed") {
      return { label: "异常 · 已支付", tone: "danger" };
    }
    return { label: "已支付 · 待发货", tone: "info" };
  }

  if (orderStatus === "completed") {
    return { label: "已完成", tone: "success" };
  }
  if (orderStatus === "delivered") {
    return { label: "已发货", tone: "success" };
  }
  if (orderStatus === "expired") {
    return { label: "已过期", tone: "neutral" };
  }
  if (orderStatus === "cancelled") {
    return { label: "已取消", tone: "neutral" };
  }
  if (orderStatus === "failed" || paymentStatus === "failed") {
    return { label: "支付失败", tone: "danger" };
  }
  if (orderStatus === "pending_payment" || paymentStatus === "unpaid" || paymentStatus === "pending") {
    return { label: "待支付", tone: "warning" };
  }
  return { label: "处理中", tone: "info" };
}

export function mapCombinedStatusFilterToParams(combinedValue) {
  switch (String(combinedValue ?? "all").trim()) {
    case "pending_payment":
      return { status: "pending_payment", paymentStatus: "all" };
    case "paid_pending":
      return { status: "all", paymentStatus: "paid" };
    case "completed":
      return { status: "completed", paymentStatus: "all" };
    case "expired":
      return { status: "expired", paymentStatus: "all" };
    case "cancelled":
      return { status: "cancelled", paymentStatus: "all" };
    case "refunded":
      return { status: "refunded", paymentStatus: "all" };
    case "partially_refunded":
      return { status: "all", paymentStatus: "partially_refunded" };
    case "payment_failed":
      return { status: "all", paymentStatus: "failed" };
    default:
      return { status: "all", paymentStatus: "all" };
  }
}

export function deriveCombinedStatusFilterValue(status, paymentStatus) {
  const s = String(status ?? "all").trim();
  const p = String(paymentStatus ?? "all").trim();
  if (s === "all" && p === "all") return "all";
  if (s === "pending_payment") return "pending_payment";
  if (s === "completed") return "completed";
  if (s === "expired") return "expired";
  if (s === "cancelled") return "cancelled";
  if (p === "partially_refunded") return "partially_refunded";
  if (s === "refunded" || p === "refunded") return "refunded";
  if (p === "failed") return "payment_failed";
  if (p === "paid" || s === "paid" || s === "processing") return "paid_pending";
  return "all";
}
