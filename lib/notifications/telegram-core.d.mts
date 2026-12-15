export type TelegramEventType =
  | "new_order"
  | "payment_success"
  | "low_stock"
  | "new_ticket"
  | "ticket_reply"
  | "refund"
  | "admin_alert"
  | "announcement_broadcast"
  | "test";

export type TelegramBusinessEventType = Exclude<TelegramEventType, "test" | "ticket_reply">;

export type TelegramEventSwitches = Record<TelegramBusinessEventType, boolean>;

export type ResolvedTelegramNotificationConfig = {
  enabled: boolean;
  botToken: string;
  chatId: string;
  broadcastChatIds: string[];
  apiBaseUrl: string;
  relayUrl: string;
  relaySecret: string;
  lowStockThreshold: number;
  events: TelegramEventSwitches;
  transportMode: "relay" | "direct";
};

export type TelegramNotificationEvent =
  | {
      type: "new_order";
      siteName?: string;
      timestamp?: string | Date;
      orderNo: string;
      productName?: string | null;
      skuTitle?: string | null;
      quantity?: number | null;
      amount?: number | string | null;
      currency?: string;
      paymentMethod?: string | null;
      customerEmail?: string | null;
      couponCode?: string | null;
    }
  | {
      type: "payment_success";
      siteName?: string;
      timestamp?: string | Date;
      businessType: "order" | "recharge";
      businessNo?: string | null;
      orderNo?: string | null;
      amount?: number | string | null;
      currency?: string;
      paymentMethod?: string | null;
      source?: string | null;
      customerEmail?: string | null;
      productName?: string | null;
      deliveryError?: string | null;
    }
  | {
      type: "low_stock";
      siteName?: string;
      timestamp?: string | Date;
      productName: string;
      skuTitle?: string | null;
      remainingStock: number;
      threshold: number;
      orderNo?: string | null;
      reason?: string | null;
    }
  | {
      type: "new_ticket";
      siteName?: string;
      timestamp?: string | Date;
      ticketId: string;
      title: string;
      ticketType?: string | null;
      priority?: string | null;
      orderNo?: string | null;
      customerEmail?: string | null;
      description?: string | null;
    }
  | {
      type: "ticket_reply";
      siteName?: string;
      timestamp?: string | Date;
      ticketId: string;
      title?: string | null;
      orderNo?: string | null;
      customerEmail?: string | null;
      content?: string | null;
    }
  | {
      type: "refund";
      siteName?: string;
      timestamp?: string | Date;
      refundNo?: string | null;
      orderNo?: string | null;
      actionLabel: string;
      amount?: number | string | null;
      currency?: string;
      refundMethod?: string | null;
      reason?: string | null;
      operatorEmail?: string | null;
    }
  | {
      type: "admin_alert";
      siteName?: string;
      timestamp?: string | Date;
      severity?: "critical" | "warning" | "info";
      category?: string | null;
      title: string;
      summary?: string | null;
      details?: Array<{ label?: string | null; value: string | number | boolean | null | undefined }>;
      actionHint?: string | null;
    }
  | {
      type: "announcement_broadcast";
      siteName?: string;
      timestamp?: string | Date;
      title: string;
      content: string;
      announcementType?: string | null;
      siteUrl?: string | null;
    }
  | {
      type: "test";
      siteName?: string;
      timestamp?: string | Date;
      operatorEmail?: string | null;
    };

export type TelegramSendResult = {
  ok: boolean;
  skipped: boolean;
  status?: number;
  mode?: "relay" | "direct" | "relay-ipv4" | "direct-ipv4";
  attempts?: number;
  fallbackUsed?: boolean;
  error?: string;
};

export const TELEGRAM_EVENT_TYPES: readonly TelegramEventType[];

export function escapeTelegramHtml(value: unknown): string;
export function truncateTelegramText(value: unknown, maxLen?: number): string;
export function sanitizeTelegramCustomerEmail(value: unknown): string;
export function normalizeTelegramChatId(value: unknown): string;
export function isValidTelegramChatId(value: unknown): boolean;
export function parseTelegramChatIdList(value: unknown): string[];
export function isValidTelegramChatIdList(value: unknown): boolean;
export function maskTelegramChatId(chatId: string): string;
export function normalizeLowStockThreshold(value: unknown, fallback?: number): number;
export function resolveTelegramNotificationConfig(input?: {
  settings?: Record<string, unknown> | null;
  env?: Record<string, string | undefined> | null;
}): ResolvedTelegramNotificationConfig;
export function formatTelegramNotificationMessage(event: TelegramNotificationEvent): string;
export function redactTelegramError(error: unknown, botToken?: string): string;
export function sendTelegramHtmlMessage(params: {
  botToken?: string;
  chatId: string;
  html: string;
  apiBaseUrl?: string;
  relayUrl?: string;
  relaySecret?: string;
  timeoutMs?: number;
  maxAttempts?: number;
  retryDelayMs?: number;
  replyMarkup?: Record<string, unknown>;
  replyToMessageId?: number;
  fetchImpl?: typeof fetch;
  ipv4FallbackImpl?: (
    url: string,
    init: { method: string; headers: Record<string, string>; body: string; timeoutMs: number }
  ) => Promise<{ status: number; bodyText: string }>;
  sleepImpl?: (ms: number) => Promise<void>;
}): Promise<TelegramSendResult>;
