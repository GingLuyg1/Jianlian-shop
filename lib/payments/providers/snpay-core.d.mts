import type { PaymentChannelCode, PaymentClientDevice, PaymentSessionStatus } from "../channel-types";

export class SnpayCoreError extends Error {
  code: string;
  providerBusinessCode?: string;
  providerBusinessMessageSafe?: string;
  providerErrorResponseSignatureVerified?: boolean;
}

export function getSnpayBusinessErrorDiagnostics(error: unknown, sensitiveValues?: unknown[]): {
  providerBusinessCode?: string;
  providerBusinessMessageSafe?: string;
  providerErrorResponseSignatureVerified?: boolean;
};

export function snpayCanonicalString(parameters: Record<string, unknown>): string;
export function normalizeSnpayPrivateKey(value: unknown): string;
export function normalizeSnpayPlatformPublicKey(value: unknown): string;
export function createSnpaySignature(parameters: Record<string, unknown>, privateKey: string): string;
export function verifySnpaySignedPayload(
  parameters: Record<string, unknown>,
  publicKey: string,
  options?: { now?: number; maxClockSkewSeconds?: number },
): boolean;
export function snpayTypeForChannel(channel: PaymentChannelCode): "alipay" | "wxpay";
export function snpayChannelForType(value: unknown, expectedChannel?: PaymentChannelCode): "alipay" | "alipay_invoice" | "wechat" | null;
export function normalizeSnpayPaidAt(value: unknown): string | null;
export function parseSnpayCallbackBody(rawBody: unknown): Record<string, unknown>;
export function snpayDeviceForClient(value: unknown): PaymentClientDevice;
export function selectSnpayPaymentArtifact(payload: Record<string, unknown>): Record<string, unknown>;
export function normalizeSnpaySessionPresentation(input: {
  paymentType?: "redirect" | "qrcode" | "address" | "deeplink";
  paymentUrl?: string;
  qrCodeUrl?: string;
  qrCodeValue?: string;
}): {
  paymentType: "redirect" | "qrcode" | "address" | "deeplink";
  paymentUrl?: string;
  qrCodeUrl?: string;
  qrCodeValue?: string;
  deepLinkUrl?: string;
};

export function createSnpayClient(configuration: {
  merchantId: string;
  apiBaseUrl: string | URL;
  merchantPrivateKey: string;
  platformPublicKey: string;
  timeoutMs?: number;
  now?: () => number;
  fetchImpl?: typeof fetch;
}): {
  createPayment(input: {
    sessionNo: string;
    channelCode: PaymentChannelCode;
    notifyUrl: string;
    returnUrl: string;
    subject: string;
    amount: number;
    clientIp: string;
    clientDevice?: PaymentClientDevice;
    options?: { timeoutMs?: number };
  }): Promise<Record<string, unknown> & { providerOrderNo: string; paymentType: string }>;
  queryPayment(input: {
    providerOrderNo: string;
    sessionNo: string;
    channelCode: PaymentChannelCode;
    amount: number;
    options?: { timeoutMs?: number };
  }): Promise<Record<string, unknown> & { found: boolean; paid: boolean; status: PaymentSessionStatus; paidAt: string | null }>;
  refundPayment(input: {
    tradeNo?: string;
    outTradeNo?: string;
    money: number | string;
    outRefundNo: string;
    options?: { timeoutMs?: number };
  }): Promise<{
    payload: Record<string, unknown>;
    refundNo: string | null;
    outRefundNo: string;
    tradeNo: string | null;
    money: number;
    reduceMoney: number | null;
  }>;
  queryRefund(input: {
    refundNo?: string;
    outRefundNo?: string;
    options?: { timeoutMs?: number };
  }): Promise<{
    payload: Record<string, unknown>;
    succeeded: boolean;
    status: "succeeded" | "failed";
    refundNo: string | null;
    outRefundNo: string | null;
    tradeNo: string | null;
    outTradeNo: string | null;
    money: number | null;
    reduceMoney: number | null;
    addTime: string | null;
  }>;
  verifyCallback(rawBody: string, expected?: { channelCode?: PaymentChannelCode }): boolean;
  parseCallback(rawBody: string, expected?: { channelCode?: PaymentChannelCode }): Record<string, unknown> & {
    sessionNo: string;
    providerTransactionId: string;
    channelCode: PaymentChannelCode;
    amount: number;
    paidAt: string | null;
    found: boolean;
    paid: boolean;
    status: PaymentSessionStatus;
  };
};
