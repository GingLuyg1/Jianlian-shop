const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TX_HASH_PATTERN = /^(?:0x[0-9a-f]{40,}|[0-9a-f]{64})$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function classifyLookupQuery(rawInput) {
  const value = String(rawInput ?? "").trim();
  const upper = value.toUpperCase();
  if (!value) {
    return { kind: "empty", label: "未输入", normalized: "" };
  }
  if (UUID_PATTERN.test(value)) {
    return { kind: "uuid", label: "记录 UUID", normalized: value.toLowerCase() };
  }
  if (/^JL[0-9A-Z_-]{4,}$/.test(upper)) {
    return { kind: "order_no", label: "订单号", normalized: upper };
  }
  if (/^RC[0-9A-Z_-]{4,}$/.test(upper)) {
    return { kind: "recharge_no", label: "充值单号", normalized: upper };
  }
  if (/^PS[0-9A-Z_-]{4,}$/.test(upper)) {
    return { kind: "session_no", label: "支付会话号", normalized: upper };
  }
  if (/^PAY[0-9A-Z_-]{4,}$/.test(upper)) {
    return { kind: "payment_no", label: "支付单号", normalized: upper };
  }
  if (/^RF[0-9A-Z_-]{4,}$/.test(upper)) {
    return { kind: "refund_no", label: "退款单号", normalized: upper };
  }
  if (/^BT[0-9A-Z_-]{4,}$/.test(upper)) {
    return { kind: "balance_tx_no", label: "余额流水号", normalized: upper };
  }
  if (/^REC[0-9A-Z_-]{4,}$/.test(upper)) {
    return { kind: "reconciliation_no", label: "对账单号", normalized: upper };
  }
  if (TX_HASH_PATTERN.test(value)) {
    return { kind: "tx_hash", label: "链上交易哈希", normalized: value };
  }
  if (EMAIL_PATTERN.test(value) || value.includes("@")) {
    return { kind: "email", label: "邮箱", normalized: value.toLowerCase() };
  }
  return { kind: "provider_or_keyword", label: "渠道单号 / 关键词", normalized: value };
}

export function deriveOrderLookupAdvice(input) {
  const status = String(input?.status ?? "").trim().toLowerCase();
  const paymentStatus = String(input?.paymentStatus ?? "").trim().toLowerCase();
  const deliveryStatus = String(input?.deliveryStatus ?? "").trim().toLowerCase();
  const hasMismatchedReconciliation = Boolean(input?.hasMismatchedReconciliation);
  const hasProviderPaidSignal = Boolean(input?.hasProviderPaidSignal);
  const hasPendingRefund = Boolean(input?.hasPendingRefund);

  if (paymentStatus !== "paid" && (hasMismatchedReconciliation || hasProviderPaidSignal)) {
    return {
      tone: "danger",
      title: "渠道已付或对账异常，本站尚未入账",
      detail: "建议先点击「对账重查」核验上游真实付款状态，确认后按规范处理，切勿跳过支付流程直接改状态。",
      suggestedAction: "recheck_reconciliation",
    };
  }

  if (paymentStatus === "paid" && hasPendingRefund) {
    return {
      tone: "warning",
      title: "存在待审核售后退款申请",
      detail: "请核对交付状态与可退上限（不含增值服务费）后，前往售后退款或由超管就地处理。",
      suggestedAction: "review_refund",
    };
  }

  if (
    paymentStatus === "paid" &&
    !["delivered", "completed", "refunded", "cancelled"].includes(status) &&
    ["failed", "pending", "partial", ""].includes(deliveryStatus)
  ) {
    return {
      tone: "warning",
      title: "订单已支付但尚未完成交付",
      detail: "可先点击「重试自动发货」；若为人工商品或上游缺货，可在下方商品卡片逐项「手动发货」或联系买家后退款。",
      suggestedAction: "retry_auto_delivery",
    };
  }

  if (paymentStatus !== "paid" && status === "pending_payment") {
    return {
      tone: "info",
      title: "订单仍处于待支付状态",
      detail: "请先确认支付会话与回调无上游已付记录；若确认买家放弃付款且超时，可点击「关闭未支付」释放库存。",
      suggestedAction: "expire_unpaid_order",
    };
  }

  if (status === "refunded") {
    return {
      tone: "neutral",
      title: "订单已退款归档",
      detail: "资金已按规则退回用户余额，如需核对明细可查看下方退款记录与余额流水。",
      suggestedAction: "none",
    };
  }

  if (["cancelled", "expired"].includes(status)) {
    return {
      tone: "neutral",
      title: "订单已关闭 / 过期",
      detail: "如买家反馈实际已扣款，请核对下方支付会话与渠道对账记录。",
      suggestedAction: "none",
    };
  }

  return {
    tone: "success",
    title: "订单支付与交付状态正常",
    detail: "订单已完成核心履约流程；如需售后处理，超级管理员可直接发起退款到余额。",
    suggestedAction: "none",
  };
}

export function deriveRechargeLookupAdvice(input) {
  const status = String(input?.status ?? "").trim().toLowerCase();
  const hasMismatchedReconciliation = Boolean(input?.hasMismatchedReconciliation);

  if (hasMismatchedReconciliation && !["completed", "credited"].includes(status)) {
    return {
      tone: "danger",
      title: "充值对账存在异常或待人工复核",
      detail: "建议先执行「对账重查」核实渠道真实付款时间与金额；若为过期后付款，严禁自动入账，需超管核实后人工审核。",
      suggestedAction: "recheck_reconciliation",
    };
  }

  if (["submitted", "pending_review", "reviewing", "manual_review"].includes(status)) {
    return {
      tone: "warning",
      title: "充值单等待人工审核",
      detail: "请核对支付会话、凭证与渠道到账记录，确认无误后由超级管理员执行「通过入账」或「拒绝」。",
      suggestedAction: "review_recharge",
    };
  }

  if (["completed", "credited", "approved"].includes(status)) {
    return {
      tone: "success",
      title: "充值已入账完成",
      detail: "可在下方余额流水与审核事件中核对入账金额与流水号。",
      suggestedAction: "none",
    };
  }

  if (["expired", "rejected", "cancelled", "failed"].includes(status)) {
    return {
      tone: "neutral",
      title: "充值单已终止 / 过期",
      detail: "若用户反馈实际已转账，请核对支付会话及渠道单号后走人工审核流程。",
      suggestedAction: "none",
    };
  }

  return {
    tone: "info",
    title: "充值单待支付或等待回调",
    detail: "可查看支付会话过期时间与回调记录，或按需触发对账重查。",
    suggestedAction: "none",
  };
}
