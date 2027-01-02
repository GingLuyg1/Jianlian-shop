import "server-only";

import { notifyTelegramAdminAlert } from "@/lib/notifications/telegram";

const COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes per alert key
const lastAlertSentAt = new Map<string, number>();

export type PaymentSecurityAlertType =
  | "AUTO_DELIVERY_CIRCUIT_BREAKER"
  | "CALLBACK_REQUERY_MISMATCH"
  | "CALLBACK_PROVIDER_ORDER_CONFLICT"
  | "GLOBAL_FIAT_SURGE"
  | "PROXY_PAY_MULTI_BUYER"
  | "CROSS_ACCOUNT_SAME_BUYER"
  | "SAME_IP_REGISTER_BURST"
  | "WATCHED_ACCOUNT_FIAT_ACTIVITY"
  | "PAYMENT_CHANNEL_UPSTREAM_DEGRADED";

const UPSTREAM_FAILURE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes sliding window
const UPSTREAM_FAILURE_THRESHOLD = 3; // Alert after 3 failures within window
const UPSTREAM_FAILURE_COOLDOWN_MS = 15 * 60 * 1000; // 15 minutes cooldown to avoid alert storm
const MAX_TRACKED_CHANNEL_KEYS = 32;
const upstreamFailureTimestamps = new Map<string, number[]>();

const CHANNEL_DISPLAY_LABELS: Record<string, string> = {
  wechat: "微信支付",
  alipay: "支付宝",
  alipay_invoice: "支付宝开票",
};

export type UpstreamPaymentFailureInput = {
  provider: string;
  channelCode: string;
  errorCode: string;
  businessType: string;
  businessNo?: string | null;
  providerMessageSafe?: string | null;
  nowMs?: number;
};

export function resetUpstreamPaymentFailureTrackerForTest(): void {
  upstreamFailureTimestamps.clear();
  for (const key of Array.from(lastAlertSentAt.keys())) {
    if (key.startsWith("PAYMENT_CHANNEL_UPSTREAM_DEGRADED:")) {
      lastAlertSentAt.delete(key);
    }
  }
}

export async function recordUpstreamPaymentFailureAndAlert(
  input: UpstreamPaymentFailureInput
): Promise<boolean> {
  try {
    const provider = String(input.provider || "").trim().toLowerCase() || "unknown";
    const channelCode = String(input.channelCode || "").trim().toLowerCase() || "unknown";
    const dedupeKey = `${provider}:${channelCode}`;
    const now =
      typeof input.nowMs === "number" && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
    const cutoff = now - UPSTREAM_FAILURE_WINDOW_MS;

    if (
      upstreamFailureTimestamps.size >= MAX_TRACKED_CHANNEL_KEYS &&
      !upstreamFailureTimestamps.has(dedupeKey)
    ) {
      for (const [k, stamps] of Array.from(upstreamFailureTimestamps.entries())) {
        const fresh = stamps.filter((ts) => ts >= cutoff);
        if (fresh.length === 0) upstreamFailureTimestamps.delete(k);
        else upstreamFailureTimestamps.set(k, fresh);
      }
      if (
        upstreamFailureTimestamps.size >= MAX_TRACKED_CHANNEL_KEYS &&
        !upstreamFailureTimestamps.has(dedupeKey)
      ) {
        const oldestKey = upstreamFailureTimestamps.keys().next().value;
        if (oldestKey) upstreamFailureTimestamps.delete(oldestKey);
      }
    }

    const recent = (upstreamFailureTimestamps.get(dedupeKey) ?? []).filter((ts) => ts >= cutoff);
    recent.push(now);
    upstreamFailureTimestamps.set(dedupeKey, recent);

    if (recent.length < UPSTREAM_FAILURE_THRESHOLD) {
      return false;
    }

    const alertMapKey = `PAYMENT_CHANNEL_UPSTREAM_DEGRADED:${dedupeKey}`;
    const prevSent = lastAlertSentAt.get(alertMapKey) ?? 0;
    if (now - prevSent < UPSTREAM_FAILURE_COOLDOWN_MS) {
      return false;
    }

    const channelLabel = CHANNEL_DISPLAY_LABELS[channelCode] ?? channelCode;
    const providerLabel = provider === "snpay" ? "德云付" : provider;
    const safeMsg =
      typeof input.providerMessageSafe === "string" && input.providerMessageSafe.trim()
        ? input.providerMessageSafe.trim().slice(0, 120)
        : null;
    const safeBizNo =
      typeof input.businessNo === "string" && input.businessNo.trim()
        ? input.businessNo.trim().slice(0, 64)
        : null;

    await notifyPaymentSecurityAlert({
      type: "PAYMENT_CHANNEL_UPSTREAM_DEGRADED",
      dedupeKey,
      severity: "warning",
      cooldownMs: UPSTREAM_FAILURE_COOLDOWN_MS,
      title: `${providerLabel} ${channelLabel} 通道连续异常（疑似商户掉线）`,
      summary: `过去 10 分钟内上游支付通道已连续创建失败 ${recent.length} 次，请及时核查子商户池状态。`,
      details: {
        支付服务商: providerLabel,
        支付通道: channelLabel,
        "10分钟失败次数": recent.length,
        最近错误码: String(input.errorCode || "UNKNOWN").slice(0, 64),
        上游安全摘要: safeMsg,
        触发业务类型: String(input.businessType || "unknown").slice(0, 32),
        示例单号: safeBizNo,
      },
      actionHint:
        "请立即联系德云付客服核实微信/支付宝子商户池状态；客户可先尝试重试或切换支付宝 / USDT 渠道。",
    });
    lastAlertSentAt.set(alertMapKey, now);
    return true;
  } catch (err) {
    console.error("[PaymentSecurityAlert] upstream degraded tracking failed", err);
    return false;
  }
}

export type PaymentSecurityAlertInput = {
  type: PaymentSecurityAlertType;
  dedupeKey?: string;
  severity?: "critical" | "warning" | "info";
  cooldownMs?: number;
  title: string;
  summary: string;
  details: Record<string, string | number | boolean | null | undefined>;
  businessId?: string | null;
  actionHint?: string;
};

export async function notifyPaymentSecurityAlert(
  input: PaymentSecurityAlertInput
): Promise<void> {
  try {
    const key = `${input.type}:${input.dedupeKey ?? "global"}`;
    const now = Date.now();
    const cooldownMs =
      typeof input.cooldownMs === "number" && Number.isFinite(input.cooldownMs) && input.cooldownMs >= 0
        ? input.cooldownMs
        : COOLDOWN_MS;
    const prev = lastAlertSentAt.get(key) ?? 0;
    if (now - prev < cooldownMs) {
      return;
    }
    lastAlertSentAt.set(key, now);

    const entries = Object.entries(input.details)
      .filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== "")
      .map(([label, value]) => ({ label, value }));

    const actionHint =
      input.actionHint ||
      "请立即登录支付宝/微信商户后台与本站运营后台核对真实实收款项；确认收款无误后，可在「订单管理」中对已拦截订单手动点击「重试发货」。";

    await notifyTelegramAdminAlert({
      severity: input.severity ?? "critical",
      category: `支付安全高危告警 / ${input.type}`,
      title: input.title,
      summary: input.summary,
      details: entries,
      actionHint,
      timestamp: new Date(now),
    });
  } catch (err) {
    console.error("[PaymentSecurityAlert] failed to send Telegram alert", err);
  }
}
