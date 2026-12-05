export type JoinCaptchaChallenge = {
  question: string;
  answer: number;
  options: number[];
};

export type ParsedCaptchaCallback = {
  userId: string;
  choice: number;
};

export type SpamDetectionResult = {
  isSpam: boolean;
  reason?: "external_link" | "tme_link" | "spam_phrase" | "custom_keyword";
};

export type AdminModCommand = {
  action: "dban" | "dmute" | "dwarn";
  reason: string;
};

export function generateJoinCaptcha(): JoinCaptchaChallenge;
export function buildCaptchaCallbackData(userId: string | number, choice: number): string;
export function parseCaptchaCallbackData(data: unknown): ParsedCaptchaCallback | null;
export function detectGroupSpam(text: unknown, extraKeywordsRaw?: unknown): SpamDetectionResult;
export function isCallAdminMessage(text: unknown): boolean;
export function parseAdminModCommand(text: unknown): AdminModCommand | null;
export function buildControlToggleCallbackData(settingKey: string): string;
export function parseControlToggleCallbackData(data: unknown): { settingKey: string } | null;
export function buildRetryDeliveryCallbackData(orderId: string): string;
export function parseRetryDeliveryCallbackData(data: unknown): { orderId: string } | null;
export function buildRetryConfirmCallbackData(orderId: string, nonce: string): string;
export function parseRetryConfirmCallbackData(data: unknown): { orderId: string; nonce: string } | null;
export function buildRetryCancelCallbackData(orderId: string): string;
export function parseRetryCancelCallbackData(data: unknown): { orderId: string } | null;
