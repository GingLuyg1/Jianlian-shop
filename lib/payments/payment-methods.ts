import type { PaymentChannelCode } from "./channel-types";

export const PAYMENT_METHODS = [
  "balance",
  "alipay",
  "alipay_invoice",
  "wechat_pay",
  "binance_pay",
  "usdt_trc20",
  "usdt_bep20",
] as const;

export type PaymentMethodCode = (typeof PAYMENT_METHODS)[number];

export type PaymentMethodOption = {
  code: PaymentMethodCode;
  label: string;
  description?: string;
  network?: string;
  channelCodes: PaymentChannelCode[];
};

export const DEFAULT_PAYMENT_METHOD: PaymentMethodCode = "balance";

/**
 * 唯一废弃支付渠道清单：
 * - 不再在前端支付选择器或后台渠道管理列表中展示为可配置/可选渠道；
 * - 历史订单、充值记录、财务报表等只读场景仍保留 `PAYMENT_METHOD_OPTIONS` 与中文名称映射。
 */
export const DEPRECATED_PAYMENT_METHOD_CODES = ["binance_pay"] as const;
const DEPRECATED_PAYMENT_METHOD_SET: ReadonlySet<string> = new Set(DEPRECATED_PAYMENT_METHOD_CODES);

/**
 * 已停用新下单的支付 Provider 清单：
 * - 禁止为订单支付与余额充值创建任何新的 payment_sessions；
 * - 历史 provider='liuhaoyi' / 'binance' 会话、订单详情、回调查证与后台财务只读展示继续保留。
 */
export const DEPRECATED_PAYMENT_PROVIDERS = ["liuhaoyi", "binance"] as const;
const DEPRECATED_PAYMENT_PROVIDER_SET: ReadonlySet<string> = new Set(DEPRECATED_PAYMENT_PROVIDERS);

export function isDeprecatedPaymentMethod(value: unknown): boolean {
  const raw = String(value ?? "").trim().toLowerCase();
  return raw.length > 0 && DEPRECATED_PAYMENT_METHOD_SET.has(raw);
}

export function isDeprecatedPaymentProvider(value: unknown): boolean {
  const raw = String(value ?? "").trim().toLowerCase();
  return raw.length > 0 && DEPRECATED_PAYMENT_PROVIDER_SET.has(raw);
}

export function filterActivePaymentChannels<
  T extends { code?: unknown; channel?: unknown; channel_code?: unknown }
>(channels: readonly T[]): T[] {
  return channels.filter(
    (item) =>
      !isDeprecatedPaymentMethod(item.code) &&
      !isDeprecatedPaymentMethod(item.channel) &&
      !isDeprecatedPaymentMethod(item.channel_code)
  );
}

export const PAYMENT_METHOD_OPTIONS: PaymentMethodOption[] = [
  {
    code: "balance",
    label: "余额支付",
    description: "使用账户可用余额支付",
    channelCodes: [],
  },
  {
    code: "alipay",
    label: "支付宝",
    description: "支付宝支付",
    channelCodes: ["alipay"],
  },
  {
    code: "alipay_invoice",
    label: "支付宝开票",
    description: "支付宝开票通道（含 8% 综合手续费）",
    channelCodes: ["alipay_invoice"],
  },
  {
    code: "wechat_pay",
    label: "微信支付",
    description: "微信支付",
    channelCodes: ["wechat"],
  },
  {
    code: "binance_pay",
    label: "币安支付",
    description: "暂未开放",
    channelCodes: ["binance_pay"],
  },
  {
    code: "usdt_trc20",
    label: "USDT-TRC20",
    network: "TRON 网络",
    description: "TRON 网络，系统自动识别链上到账，免填 TxHash",
    channelCodes: ["usdt_trc20"],
  },
  {
    code: "usdt_bep20",
    label: "USDT-BEP20",
    network: "BNB Smart Chain 网络",
    description: "BNB Smart Chain 网络，提交订单后进入链上 TxHash 核验",
    channelCodes: ["usdt_bep20"],
  },
];

export const ACTIVE_PAYMENT_METHOD_OPTIONS: PaymentMethodOption[] = PAYMENT_METHOD_OPTIONS.filter(
  (option) => !isDeprecatedPaymentMethod(option.code)
);

export function normalizePaymentMethod(value: unknown): PaymentMethodCode | null {
  const raw = String(value ?? "").trim().toLowerCase();
  const method =
    raw === "wechat"
      ? "wechat_pay"
      : raw === "internal_balance" || raw === "wallet"
        ? "balance"
        : raw;
  return PAYMENT_METHODS.includes(method as PaymentMethodCode) ? (method as PaymentMethodCode) : null;
}

export function getPaymentMethodOption(value: unknown) {
  const method = normalizePaymentMethod(value);
  return PAYMENT_METHOD_OPTIONS.find((option) => option.code === method) ?? null;
}

export function getPaymentMethodLabel(value: unknown) {
  return getPaymentMethodOption(value)?.label ?? "未知支付方式";
}

export function isExternalPaymentMethod(value: unknown) {
  const method = normalizePaymentMethod(value);
  return Boolean(method && method !== "balance");
}
