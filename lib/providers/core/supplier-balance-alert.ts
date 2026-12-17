import "server-only";

import { notifyTelegramAdminAlert } from "@/lib/notifications/telegram";

const COOLDOWN_MS = 30 * 60 * 1000; // 30 minutes per supplier + reason key
const lastAlertSentAt = new Map<string, number>();

export type SupplierBalanceAlertInput = {
  supplierCode: "bitrefill" | "didipifa" | "kuajingzy" | "xingxuan" | "fivemail" | "fivesim" | string;
  supplierName: string;
  availableBalance?: string | number | null;
  requiredAmount?: string | number | null;
  currency?: string;
  orderId?: string | null;
  orderItemId?: string | null;
  productId?: string | null;
  reason?: string | null;
};

export function isSupplierInsufficientBalanceError(error: unknown): boolean {
  const code =
    error && typeof error === "object" && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";
  const classification =
    error && typeof error === "object" && "classification" in error
      ? String((error as { classification?: unknown }).classification ?? "")
      : "";
  const message = error instanceof Error ? error.message : String(error ?? "");
  const combined = `${code} ${classification} ${message}`.toUpperCase();
  return (
    combined.includes("BALANCE_INSUFFICIENT") ||
    combined.includes("INSUFFICIENT_BALANCE") ||
    combined.includes("NO_DEBIT_INSUFFICIENT_BALANCE")
  );
}

export function isLowBalanceThresholdNotice(input: SupplierBalanceAlertInput): boolean {
  const reason = String(input.reason ?? "").trim().toUpperCase();
  return reason.startsWith("LOW_BALANCE_THRESHOLD");
}

function extractLowBalanceThresholdLabel(reason: string | null | undefined): string | null {
  const raw = String(reason ?? "").trim();
  const match = raw.match(/<\s*([0-9]+(?:\.[0-9]+)?\s*[A-Za-z¥￥]*)/);
  return match?.[1]?.trim() || null;
}

export function buildSupplierBalanceAlertPayload(
  input: SupplierBalanceAlertInput,
  now = Date.now()
) {
  const currency = input.currency || "CNY";
  const balanceDisplay =
    input.availableBalance !== undefined && input.availableBalance !== null
      ? `${input.availableBalance} ${currency}`
      : "余额不足（低于订单所需成本）";

  if (isLowBalanceThresholdNotice(input)) {
    const thresholdLabel = extractLowBalanceThresholdLabel(input.reason);
    const balanceValue = thresholdLabel ? `${balanceDisplay}（低于 ${thresholdLabel}）` : balanceDisplay;
    return {
      cooldownKey: `${input.supplierCode}:low_balance`,
      alert: {
        severity: "warning" as const,
        category: "",
        title: `上游供应商「${input.supplierName}」余额不足`,
        details: [{ label: "当前余额", value: balanceValue }],
        actionHint: "请及时充值。",
        timestamp: new Date(now),
      },
    };
  }

  const requiredDisplay =
    input.requiredAmount !== undefined && input.requiredAmount !== null
      ? `${input.requiredAmount} ${currency}`
      : null;

  const details: Array<{ label: string; value: string }> = [
    { label: "供应商", value: `${input.supplierName} (${input.supplierCode})` },
    { label: "当前可用余额", value: balanceDisplay },
  ];
  if (requiredDisplay) details.push({ label: "本次所需成本", value: requiredDisplay });
  if (input.orderId) details.push({ label: "关联客户订单 ID", value: input.orderId });
  if (input.orderItemId) details.push({ label: "关联订单明细 ID", value: input.orderItemId });
  if (input.productId) details.push({ label: "上游商品 ID", value: input.productId });
  if (input.reason) details.push({ label: "触发原因", value: input.reason });

  return {
    cooldownKey: `${input.supplierCode}:${input.orderId ? "order" : "low_balance"}`,
    alert: {
      severity: "warning" as const,
      category: "上游余额预警",
      title: `上游供应商「${input.supplierName}」账户余额不足`,
      summary: `检测到上游供应商 ${input.supplierName}（${input.supplierCode}）可用余额不足，可能影响客户付款后的自动采购发货。`,
      details,
      actionHint: "客户已支付订单会保留在待履约状态，不会丢单。完成上游充值后请在后台「供应商管理」或「订单管理」处理。",
      timestamp: new Date(now),
    },
  };
}

export async function notifySupplierInsufficientBalance(
  input: SupplierBalanceAlertInput
): Promise<void> {
  try {
    const now = Date.now();
    const { cooldownKey, alert } = buildSupplierBalanceAlertPayload(input, now);
    const prev = lastAlertSentAt.get(cooldownKey) ?? 0;
    if (now - prev < COOLDOWN_MS) {
      return;
    }
    lastAlertSentAt.set(cooldownKey, now);

    await notifyTelegramAdminAlert(alert);
  } catch (err) {
    console.error("[SupplierBalanceAlert] failed to send Telegram alert", err);
  }
}
