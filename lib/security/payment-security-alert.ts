import "server-only";

import { sendEmail } from "@/lib/email/provider";

const ALERT_RECIPIENT =
  process.env.PAYMENT_SECURITY_ALERT_EMAIL ||
  process.env.SUPPLIER_BALANCE_ALERT_EMAIL ||
  ["Gac000189", "gmail.com"].join("@");

const COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes per alert key
const lastAlertSentAt = new Map<string, number>();

export type PaymentSecurityAlertType =
  | "AUTO_DELIVERY_CIRCUIT_BREAKER"
  | "CALLBACK_REQUERY_MISMATCH"
  | "CALLBACK_PROVIDER_ORDER_CONFLICT"
  | "GLOBAL_FIAT_SURGE";

export type PaymentSecurityAlertInput = {
  type: PaymentSecurityAlertType;
  dedupeKey?: string;
  title: string;
  summary: string;
  details: Record<string, string | number | boolean | null | undefined>;
  businessId?: string | null;
  actionHint?: string;
};

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function notifyPaymentSecurityAlert(
  input: PaymentSecurityAlertInput
): Promise<void> {
  try {
    const key = `${input.type}:${input.dedupeKey ?? "global"}`;
    const now = Date.now();
    const prev = lastAlertSentAt.get(key) ?? 0;
    if (now - prev < COOLDOWN_MS) {
      return;
    }
    lastAlertSentAt.set(key, now);

    const timeDisplay = new Date(now).toLocaleString("zh-CN", {
      timeZone: "Asia/Shanghai",
      hour12: false,
    });

    const entries = Object.entries(input.details).filter(
      ([, v]) => v !== undefined && v !== null && String(v).trim() !== ""
    );

    const detailRowsHtml = entries
      .map(
        ([label, value]) =>
          `<div><strong>${escapeHtml(label)}：</strong><code>${escapeHtml(value)}</code></div>`
      )
      .join("");

    const detailRowsText = entries.map(([label, value]) => `${label}：${value}`);

    const actionHint =
      input.actionHint ||
      "请立即登录支付宝/微信商户后台与本站运营后台核对真实实收款项；确认收款无误后，可在「订单管理」中对已拦截订单手动点击「重试发货」。";

    const subject = `【Jianlian Shop 支付安全高危告警】${input.title}`;
    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 580px; margin: 0 auto; padding: 24px; border: 1px solid #f5c2c7; border-radius: 14px; background: #fff9f9; color: #1f2329;">
        <h2 style="margin: 0 0 12px; font-size: 18px; color: #b42318;">🚨 ${escapeHtml(input.title)}</h2>
        <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.65; color: #4e5969;">
          ${escapeHtml(input.summary)}
        </p>
        <div style="background: #ffffff; border: 1px solid #f1d4d7; border-radius: 10px; padding: 14px 16px; font-size: 13px; line-height: 1.85;">
          <div><strong>告警类型：</strong><code>${escapeHtml(input.type)}</code></div>
          ${detailRowsHtml}
          <div><strong>触发时间：</strong>${escapeHtml(timeDisplay)} (北京时间)</div>
        </div>
        <p style="margin: 16px 0 0; font-size: 12px; color: #667085; line-height: 1.65;">
          ${escapeHtml(actionHint)}
        </p>
      </div>
    `;

    const text = [
      subject,
      input.summary,
      `告警类型：${input.type}`,
      ...detailRowsText,
      `触发时间：${timeDisplay} (北京时间)`,
      actionHint,
    ].join("\n");

    await sendEmail({
      to: ALERT_RECIPIENT,
      subject,
      html,
      text,
      templateCode: "admin_system_alert",
      businessType: "admin",
      businessId: input.businessId ?? null,
      idempotencyKey: `payment-security-alert:${key}:${Math.floor(now / COOLDOWN_MS)}`,
    });
  } catch (err) {
    console.error("[PaymentSecurityAlert] failed to send email alert", err);
  }
}
