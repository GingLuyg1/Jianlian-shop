import { parseTelegramChatIdList } from "./telegram-core.mjs";

export const DEFAULT_GROUP_AI_COOLDOWN_MINUTES = 10;
export const DEFAULT_DAILY_AI_MAX_CALLS = 200;
export const DEFAULT_AI_MODEL = "gpt-5.6-sol";
export const DEFAULT_AI_API_BASE_URL = "https://api.zzshu.cc/v1";

/**
 * Storefront customer-support keywords monitored in allowed customer groups
 * AFTER the 10-minute cooldown window has elapsed.
 */
export const GROUP_SUPPORT_KEYWORD_REGEX = new RegExp(
  [
    "怎么买", "怎么购买", "怎么下单", "购买", "下单", "多少钱", "价格", "报价",
    "官网", "网址", "链接", "入口", "有货", "没货", "库存", "缺货", "补货", "上架",
    "怎么付", "怎么付款", "支付", "付款", "支付宝", "微信", "usdt", "bep20", "trc20", "链上", "充值", "余额", "没到账", "未到账", "到账", "汇率", "优惠券", "折扣",
    "发货", "自动发货", "多久发", "没收到", "卡密", "查单", "查订单", "订单", "兑换",
    "怎么用", "怎么登", "登录", "改密", "质保", "售后", "退款", "工单", "客服", "联系", "人工",
    "apple\\s*id", "苹果\\s*id", "美区", "土区", "日区", "chatgpt", "\\bgpt\\b", "claude", "gemini", "grok", "礼品卡", "gift\\s*card", "sim", "esim", "流量卡", "会员", "续费", "账号", "独享", "成品号",
  ].join("|"),
  "i"
);

/**
 * @param {Record<string, string | undefined>} [env]
 */
export function resolveTelegramAiConfig(env = process.env) {
  const apiKey = String(env.TELEGRAM_AI_API_KEY ?? "").trim();
  const apiBaseUrl = String(env.TELEGRAM_AI_API_BASE_URL ?? DEFAULT_AI_API_BASE_URL)
    .trim()
    .replace(/\/+$/, "") || DEFAULT_AI_API_BASE_URL;
  const model = String(env.TELEGRAM_AI_MODEL ?? DEFAULT_AI_MODEL).trim() || DEFAULT_AI_MODEL;
  const enabledRaw = String(env.TELEGRAM_AI_ENABLED ?? "").trim().toLowerCase();
  const enabled = enabledRaw === "true" || (enabledRaw === "" && Boolean(apiKey));
  const allowedGroupIds = parseTelegramChatIdList(String(env.TELEGRAM_AI_GROUP_CHAT_IDS ?? ""));
  const cooldownMinRaw = Number(env.TELEGRAM_AI_GROUP_COOLDOWN_MINUTES ?? DEFAULT_GROUP_AI_COOLDOWN_MINUTES);
  const groupCooldownMinutes = Number.isFinite(cooldownMinRaw)
    ? Math.max(1, Math.min(1440, Math.floor(cooldownMinRaw)))
    : DEFAULT_GROUP_AI_COOLDOWN_MINUTES;
  const dailyCapRaw = Number(env.TELEGRAM_AI_DAILY_MAX_CALLS ?? DEFAULT_DAILY_AI_MAX_CALLS);
  const dailyMaxCalls = Number.isFinite(dailyCapRaw)
    ? Math.max(10, Math.min(5000, Math.floor(dailyCapRaw)))
    : DEFAULT_DAILY_AI_MAX_CALLS;
  const botUsername = String(env.TELEGRAM_BOT_USERNAME ?? "Jianlian_AI").trim().replace(/^@/, "");

  return {
    enabled: Boolean(enabled && apiKey),
    apiKey,
    apiBaseUrl,
    model,
    allowedGroupIds,
    groupCooldownMinutes,
    groupCooldownMs: groupCooldownMinutes * 60_000,
    dailyMaxCalls,
    botUsername,
  };
}

/**
 * @param {unknown} text
 * @returns {boolean}
 */
export function isClearAiHistoryCommand(text) {
  const clean = String(text ?? "").trim().toLowerCase();
  return /^(?:\/clear|\/reset|清空记忆|清除记忆|新对话|重置对话|忘记上下文)$/.test(clean);
}

/**
 * @param {unknown} text
 * @returns {boolean}
 */
export function matchesGroupSupportKeyword(text) {
  if (typeof text !== "string") return false;
  const clean = text.trim();
  if (clean.length < 2 || clean.length > 1000) return false;
  // Ignore slash commands meant for other bots
  if (/^\/[a-z0-9_]+/i.test(clean)) return false;
  return GROUP_SUPPORT_KEYWORD_REGEX.test(clean);
}

/**
 * Evaluates whether a group message should trigger the AI customer-support bot.
 * Hard rule: strictly enforces the 10-minute cooldown after the last group reply;
 * ONLY once >= cooldownMs has elapsed does it capture support keywords (or @mention / reply-to-bot).
 *
 * @param {{
 *   chatType?: string | null;
 *   chatId?: string | number | null;
 *   allowedGroupIds: Iterable<string>;
 *   text?: string | null;
 *   botUsername?: string | null;
 *   replyToBot?: boolean;
 *   lastRepliedAtMs?: number;
 *   cooldownMs: number;
 *   nowMs?: number;
 * }} input
 * @returns {{
 *   shouldReply: boolean;
 *   reason: "not_group" | "group_not_allowed" | "empty_text" | "cooldown_active" | "no_keyword" | "matched_mention" | "matched_reply" | "matched_keyword";
 *   cleanedPrompt?: string;
 * }}
 */
export function evaluateGroupAiTrigger(input) {
  const chatType = String(input.chatType ?? "").toLowerCase();
  if (chatType !== "group" && chatType !== "supergroup") {
    return { shouldReply: false, reason: "not_group" };
  }

  const chatId = input.chatId !== undefined && input.chatId !== null ? String(input.chatId).trim() : "";
  const allowed = new Set(Array.from(input.allowedGroupIds ?? []).map((id) => String(id).trim()).filter(Boolean));
  if (!chatId || !allowed.has(chatId)) {
    return { shouldReply: false, reason: "group_not_allowed" };
  }

  const rawText = String(input.text ?? "").trim();
  if (!rawText) {
    return { shouldReply: false, reason: "empty_text" };
  }

  // Enforce strict group-wide cooldown (e.g. 10 minutes since last reply)
  const nowMs = typeof input.nowMs === "number" ? input.nowMs : Date.now();
  const lastMs = typeof input.lastRepliedAtMs === "number" ? input.lastRepliedAtMs : 0;
  if (lastMs > 0 && nowMs - lastMs < input.cooldownMs) {
    return { shouldReply: false, reason: "cooldown_active" };
  }

  const botUsername = String(input.botUsername ?? "").trim().replace(/^@/, "");
  if (botUsername) {
    const mentionRegex = new RegExp(`@${botUsername}\\b`, "i");
    if (mentionRegex.test(rawText)) {
      const cleaned = rawText.replace(new RegExp(`@${botUsername}`, "ig"), "").trim() || "你好，请介绍一下本站怎么购买与售后";
      return { shouldReply: true, reason: "matched_mention", cleanedPrompt: cleaned };
    }
  }

  if (input.replyToBot) {
    return { shouldReply: true, reason: "matched_reply", cleanedPrompt: rawText };
  }

  if (matchesGroupSupportKeyword(rawText)) {
    return { shouldReply: true, reason: "matched_keyword", cleanedPrompt: rawText };
  }

  return { shouldReply: false, reason: "no_keyword" };
}
