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
  | "WATCHED_ACCOUNT_FIAT_ACTIVITY";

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
