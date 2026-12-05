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
  reason?: "external_link" | "tme_link" | "spam_phrase";
};

export type AdminModCommand = {
  action: "dban" | "dmute" | "dwarn";
  reason: string;
};

export function generateJoinCaptcha(): JoinCaptchaChallenge;
export function buildCaptchaCallbackData(userId: string | number, choice: number): string;
export function parseCaptchaCallbackData(data: unknown): ParsedCaptchaCallback | null;
export function detectGroupSpam(text: unknown): SpamDetectionResult;
export function isCallAdminMessage(text: unknown): boolean;
export function parseAdminModCommand(text: unknown): AdminModCommand | null;
