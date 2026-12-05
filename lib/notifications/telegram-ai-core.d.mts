export const DEFAULT_GROUP_AI_COOLDOWN_MINUTES: number;
export const DEFAULT_DAILY_AI_MAX_CALLS: number;
export const DEFAULT_AI_MODEL: string;
export const DEFAULT_AI_API_BASE_URL: string;
export const GROUP_SUPPORT_KEYWORD_REGEX: RegExp;

export type ResolvedTelegramAiConfig = {
  enabled: boolean;
  privateEnabled: boolean;
  groupEnabled: boolean;
  apiKey: string;
  apiBaseUrl: string;
  model: string;
  allowedGroupIds: string[];
  groupCooldownMinutes: number;
  groupCooldownMs: number;
  dailyMaxCalls: number;
  botUsername: string;
};

export type FixedKeywordReplyRule = {
  keywords: string[];
  reply: string;
};

export type FixedKeywordReplyMatch = {
  matched: boolean;
  keyword?: string;
  reply?: string;
};

export type GroupAiTriggerDecision = {
  shouldReply: boolean;
  reason:
    | "not_group"
    | "group_not_allowed"
    | "empty_text"
    | "cooldown_active"
    | "no_keyword"
    | "matched_mention"
    | "matched_reply"
    | "matched_keyword";
  cleanedPrompt?: string;
};

export const SAFE_GROUP_AI_FALLBACK_REPLY: string;
export const DOUBAO_STYLE_MODEL_DEFLECTION_REPLY: string;

export type PromptInjectionCheckResult = {
  blocked: boolean;
  reason?: string;
};

export type GroupAiOutputGuardResult = {
  safe: boolean;
  text: string;
  blockedReason?: string;
};

export function resolveTelegramAiConfig(
  env?: Record<string, string | undefined>,
  dbSettings?: Record<string, unknown> | null
): ResolvedTelegramAiConfig;
export function parseFixedKeywordReplies(raw: unknown): FixedKeywordReplyRule[];
export function matchFixedKeywordReply(text: unknown, rawRules: unknown): FixedKeywordReplyMatch;
export function isModelIdentityQuestion(text: unknown): boolean;
export function detectPromptInjection(text: unknown): PromptInjectionCheckResult;
export function sanitizeGroupAiReply(reply: unknown): GroupAiOutputGuardResult;
export function isClearAiHistoryCommand(text: unknown): boolean;
export function matchesGroupSupportKeyword(text: unknown): boolean;
export function evaluateGroupAiTrigger(input: {
  chatType?: string | null;
  chatId?: string | number | null;
  allowedGroupIds: Iterable<string>;
  text?: string | null;
  botUsername?: string | null;
  replyToBot?: boolean;
  lastRepliedAtMs?: number;
  cooldownMs: number;
  nowMs?: number;
}): GroupAiTriggerDecision;
