export type TelegramReplyKeyboardMarkup = {
  keyboard: Array<Array<{ text: string }>>;
  resize_keyboard?: boolean;
  is_persistent?: boolean;
};

export const TELEGRAM_ADMIN_KEYBOARD: TelegramReplyKeyboardMarkup;

export type ParsedAdminTelegramCommand =
  | { kind: "tickets" }
  | { kind: "balances" }
  | { kind: "usdt" }
  | { kind: "today" }
  | { kind: "ai_quota" }
  | { kind: "export_logs" }
  | { kind: "anomaly_check" }
  | { kind: "controls" }
  | { kind: "vps_status" }
  | { kind: "order_lookup"; orderNo: string }
  | { kind: "menu" }
  | { kind: "ticket_reply"; ticketId: string; content: string }
  | { kind: "ticket_close"; ticketId: string }
  | { kind: "unknown" };

export function verifyTelegramWebhookSecret(provided: string, expected: string): boolean;

export function isAuthorizedTelegramAdmin(input: {
  chatType?: string | null;
  chatId?: string | number | null;
  fromId?: string | number | null;
  allowedAdminIds: Iterable<string>;
}): boolean;

export function extractTicketIdFromText(text: unknown): string | null;

export function parseAdminTelegramCommand(input: {
  text?: string | null;
  replyToText?: string | null;
}): ParsedAdminTelegramCommand;

export function isTelegramGroupServiceMessage(msg: unknown): boolean;

export function shouldIgnoreTelegramBotMessage(msg: unknown): boolean;
