import type { PaymentSubmitForm } from "@/lib/payments/channel-types";
import { formatCurrency } from "@/lib/i18n/money";

export type PaymentChannel = {
  code: string;
  channel_code?: string;
  display_name?: string;
  name?: string;
  currency?: string;
  network?: string;
  configured?: boolean;
  enabled?: boolean;
};

export type PaymentSession = {
  sessionNo: string;
  status: "pending" | "processing";
  paymentType: "redirect" | "qrcode" | "address" | "deeplink";
  paymentUrl?: string;
  submitForm?: PaymentSubmitForm;
  providerExternalFeeDisclosure?: string;
  qrCodeUrl?: string;
  qrCodeValue?: string;
  deepLinkUrl?: string;
  clientDevice?: "pc" | "mobile" | "wechat" | "alipay";
  walletAddress?: string;
  network?: string;
  currency: string;
  requestedAmount: number;
  feeAmount: number;
  payableAmount: number;
  expiresAt: string;
};

export type PaymentStatus = {
  sessionNo: string;
  status: string;
  paidAt: string | null;
  expiresAt: string | null;
};

export type Bep20ChainSession = {
  chainSessionId: string | null;
  orderNo: string;
  network: string;
  chainId: number;
  asset: string;
  orderCurrency: string;
  orderAmount: string;
  paymentCurrency: string;
  exchangeRate: string;
  exchangeRateSource: string;
  exchangeRateFetchedAt: string | null;
  exchangeRateExpiresAt: string | null;
  expectedAmount: string;
  receiveAddress: string;
  expiresAt: string;
  status: string;
  submittedTxHash: string | null;
  prefillSubmittedTxHash: boolean;
  paymentAction:
    | "continue_active_payment"
    | "renew_payment_session"
    | "view_status"
    | "rejected"
    | "paid"
    | "closed";
  canRenewPaymentSession: boolean;
  requiredConfirmations: number;
  tokenContract: string;
  pricingStatus: string;
  txHash?: string;
  confirmationCount?: number;
  confirmedAmount?: string | null;
  message?: string;
  overpaymentCredit: {
    overpaidUsdt: string;
    exchangeRate: string;
    creditedCny: string;
    processedAt: string;
    settlementSource: "automatic_service" | "manual_admin";
  } | null;
};

export function formatMoney(value: number | string | null | undefined, currency = "CNY") {
  return formatCurrency(value, currency);
}

export function formatDate(value: string | null | undefined) {
  if (!value) return "未记录";
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

export function getStatusText(status: string) {
  if (status === "paid") return "支付成功";
  if (status === "processing") return "支付处理中";
  if (status === "failed") return "支付失败";
  if (status === "expired") return "支付超时";
  if (status === "closed") return "订单关闭";
  return "等待支付";
}

export function getBep20SessionStatusText(session: Bep20ChainSession) {
  if (session.paymentAction === "paid") return "支付成功";
  if (session.paymentAction === "rejected") return "审核已结束";
  if (session.status === "expired" || session.paymentAction === "closed") return "已过期";
  if (session.status === "manual_review") return "人工核验中";
  if (session.status === "confirming") return "等待区块确认";
  if (session.status === "verified" || session.status === "completing") return "支付处理中";
  if (session.status === "underpaid") return "到账金额不足";
  if (session.status === "payment_failed") return "支付完成待重试";
  return "等待提交";
}

export function secondsLeft(expiresAt?: string | null) {
  if (!expiresAt) return 0;
  const target = new Date(expiresAt).getTime();
  if (!Number.isFinite(target)) return 0;
  return Math.max(0, Math.floor((target - Date.now()) / 1000));
}


export const RECHARGE_RETURN_TO_STORAGE_KEY = "jianlian_recharge_return_to";
export const USDT_SWITCH_TOAST_ID = "usdt-chain-switch";

export function sanitizePaymentReturnTo(raw: string | null | undefined): string {
  const value = String(raw ?? "").trim();
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return "";
  }
  return value;
}

export const RECHARGE_TERMINAL_STATUSES = new Set([
  "succeeded",
  "rejected",
  "cancelled",
  "expired",
]);
