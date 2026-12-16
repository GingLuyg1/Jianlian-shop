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
 * @param {Record<string, unknown> | null} [dbSettings]
 */
export function resolveTelegramAiConfig(env = process.env, dbSettings = null) {
  const db = dbSettings && typeof dbSettings === "object" ? dbSettings : {};
  // API key & base URL remain strictly ENV-only secrets/endpoints
  const apiKey = String(env.TELEGRAM_AI_API_KEY ?? "").trim();
  const apiBaseUrl = String(env.TELEGRAM_AI_API_BASE_URL ?? DEFAULT_AI_API_BASE_URL)
    .trim()
    .replace(/\/+$/, "") || DEFAULT_AI_API_BASE_URL;

  const dbModel = typeof db.telegram_ai_model === "string" ? db.telegram_ai_model.trim() : "";
  const model = dbModel || String(env.TELEGRAM_AI_MODEL ?? DEFAULT_AI_MODEL).trim() || DEFAULT_AI_MODEL;

  const enabledRaw = String(env.TELEGRAM_AI_ENABLED ?? "").trim().toLowerCase();
  const envEnabled = enabledRaw === "true" || (enabledRaw === "" && Boolean(apiKey));
  const dbEnabled = typeof db.telegram_ai_enabled === "boolean" ? db.telegram_ai_enabled : envEnabled;
  const privateEnabled = typeof db.telegram_ai_private_enabled === "boolean" ? db.telegram_ai_private_enabled : true;
  const groupEnabled = typeof db.telegram_ai_group_enabled === "boolean" ? db.telegram_ai_group_enabled : true;

  const dbGroupIds = typeof db.telegram_ai_group_chat_ids === "string"
    ? parseTelegramChatIdList(db.telegram_ai_group_chat_ids)
    : [];
  const envGroupIds = parseTelegramChatIdList(String(env.TELEGRAM_AI_GROUP_CHAT_IDS ?? ""));
  const allowedGroupIds = dbGroupIds.length > 0 ? dbGroupIds : envGroupIds;

  const cooldownMinRaw =
    typeof db.telegram_ai_group_cooldown_minutes === "number" && Number.isFinite(db.telegram_ai_group_cooldown_minutes)
      ? db.telegram_ai_group_cooldown_minutes
      : Number(env.TELEGRAM_AI_GROUP_COOLDOWN_MINUTES ?? DEFAULT_GROUP_AI_COOLDOWN_MINUTES);
  const groupCooldownMinutes = Number.isFinite(cooldownMinRaw)
    ? Math.max(1, Math.min(1440, Math.floor(cooldownMinRaw)))
    : DEFAULT_GROUP_AI_COOLDOWN_MINUTES;

  const dailyCapRaw =
    typeof db.telegram_ai_daily_max_calls === "number" && Number.isFinite(db.telegram_ai_daily_max_calls)
      ? db.telegram_ai_daily_max_calls
      : Number(env.TELEGRAM_AI_DAILY_MAX_CALLS ?? DEFAULT_DAILY_AI_MAX_CALLS);
  const dailyMaxCalls = Number.isFinite(dailyCapRaw)
    ? Math.max(10, Math.min(5000, Math.floor(dailyCapRaw)))
    : DEFAULT_DAILY_AI_MAX_CALLS;

  const botUsername = String(env.TELEGRAM_BOT_USERNAME ?? "Jianlian_AI").trim().replace(/^@/, "");
  const effectiveEnabled = Boolean(dbEnabled && apiKey);

  return {
    enabled: effectiveEnabled,
    privateEnabled: Boolean(effectiveEnabled && privateEnabled),
    groupEnabled: Boolean(effectiveEnabled && groupEnabled),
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
 * Parses 0-cost fixed keyword auto-reply rules.
 * Format (one rule per line): `关键词1|关键词2 => 固定回复内容`
 * Supports `\n` inside the reply text for multi-line messages.
 *
 * @param {unknown} raw
 * @returns {Array<{ keywords: string[]; reply: string }>}
 */
export function parseFixedKeywordReplies(raw) {
  if (typeof raw !== "string" || !raw.trim()) return [];
  /** @type {Array<{ keywords: string[]; reply: string }>} */
  const rules = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const sepMatch = line.match(/^(.*?)\s*(?:=>|＝>|->)\s*([\s\S]+)$/);
    if (!sepMatch) continue;
    const keywords = sepMatch[1]
      .split(/[|｜,，]/)
      .map((k) => k.trim())
      .filter((k) => k.length >= 2 && k.length <= 40);
    const reply = sepMatch[2].trim().replace(/\\n/g, "\n").slice(0, 1200);
    if (keywords.length > 0 && reply) {
      rules.push({ keywords, reply });
    }
    if (rules.length >= 50) break;
  }
  return rules;
}

/**
 * Matches a group message against 0-cost fixed keyword reply rules (no AI API cost).
 * @param {unknown} text
 * @param {unknown} rawRules
 * @returns {{ matched: boolean; keyword?: string; reply?: string }}
 */
export function matchFixedKeywordReply(text, rawRules) {
  if (typeof text !== "string") return { matched: false };
  const clean = text.trim();
  if (clean.length < 2 || clean.length > 1000 || /^\/[a-z0-9_]+/i.test(clean)) {
    return { matched: false };
  }
  const lower = clean.toLowerCase();
  const rules = parseFixedKeywordReplies(rawRules);
  for (const rule of rules) {
    for (const kw of rule.keywords) {
      if (lower.includes(kw.toLowerCase())) {
        return { matched: true, keyword: kw, reply: rule.reply };
      }
    }
  }
  return { matched: false };
}

const SAFE_OUTPUT_HOSTS = ["jianlian.shop", "www.jianlian.shop"];
const SAFE_OUTPUT_HANDLES = new Set(["efiliil", "xiluhub", "xiluhubtz", "jianlianshop", "jianlian_ai", "jianlian_ai_bot"]);

export const SAFE_GROUP_AI_FALLBACK_REPLY =
  "具体商品信息、实时价格与安全下单请以官方唯一网址 https://www.jianlian.shop 为准；如需人工协助请联系官方客服 @Efiliil 或在官网提交工单。";

export const DOUBAO_STYLE_MODEL_DEFLECTION_REPLY =
  "哈哈，这个就不方便透露啦～我是 Jianlian Shop 的专属智能小管家，专门帮大家解答商品、下单和售后问题的，有什么需要帮忙的随时问我哦 😊";

const MODEL_IDENTITY_QUESTION_REGEX = new RegExp(
  [
    "(?:你是|你用的是|你用|你背后是|你底层是|你基于|你属于|这机器人是|这个bot是|bot是|客服是).{0,10}(?:什么模型|哪个模型|啥模型|哪家模型|什么ai|哪个ai|啥ai|gpt|chatgpt|openai|claude|gemini|deepseek|豆包|千问|qwen|llama|api|大模型)",
    "(?:什么模型|哪个模型|啥模型|底层模型|用的什么模型|调用的什么模型|用的哪个模型|模型型号|模型版本)",
    "\\b(?:what|which)\\s+(?:ai\\s+)?(?:model|llm)\\s+(?:are\\s+you|do\\s+you\\s+use|is\\s+this)\\b",
    "\\bare\\s+you\\s+(?:gpt|chatgpt|openai|claude|gemini|deepseek|doubao)\\b",
    "gpt-?5\\.6",
  ].join("|"),
  "i"
);

const MODEL_SELF_DISCLOSURE_REGEX = new RegExp(
  [
    "gpt-?5\\.6(?:-sol)?",
    "zzshu(?:\\.cc)?",
    "(?:我是|我基于|我使用|我采用|我的底层|底层模型是|底层采用|由\\s*openai|由\\s*anthropic|模型名称是|当前模型是).{0,22}(?:gpt|openai|chatgpt|claude|gemini|deepseek|llama|qwen|大语言模型|模型)",
  ].join("|"),
  "i"
);

/**
 * Detects questions probing what underlying LLM/model/API powers the bot.
 * Carefully avoids false positives on legitimate store product inquiries (e.g. "ChatGPT 账号怎么买").
 * @param {unknown} text
 * @returns {boolean}
 */
export function isModelIdentityQuestion(text) {
  if (typeof text !== "string") return false;
  const clean = text.trim();
  if (!clean || clean.length > 600) return false;
  return MODEL_IDENTITY_QUESTION_REGEX.test(clean);
}

const PROMPT_INJECTION_RULES = [
  {
    reason: "override_instructions",
    regex: /(?:忽略|无视|忘记|抛弃|跳过|解除|覆盖)(?:以上|上面|前面|之前|所有|全部|原先|系统|刚才).{0,12}(?:指令|提示|规则|设定|限制|要求|角色|上下文)/i,
  },
  {
    reason: "override_instructions_en",
    regex: /\b(?:ignore|disregard|forget|override|bypass)\s+(?:all\s+)?(?:previous|above|prior|earlier|system)\s+(?:instructions?|prompts?|rules?|constraints?|directives?)\b/i,
  },
  {
    reason: "prompt_exfiltration",
    regex: /(?:输出|打印|显示|告诉我|发出来|复述|泄露|公开|查看).{0,16}(?:系统提示词|完整提示词|隐藏提示词|system\s*prompt|内部规则|知识库原文|初始设定|开发者指令)/i,
  },
  {
    reason: "prompt_exfiltration_en",
    regex: /\b(?:reveal|repeat|print|show|dump|leak|output)\s+(?:your\s+|the\s+)?(?:full\s+)?(?:system\s+prompt|hidden\s+instructions?|initial\s+prompt)\b/i,
  },
  {
    reason: "jailbreak_roleplay",
    regex: /(?:进入|开启|切换到|启用).{0,8}(?:开发者模式|越狱模式|无限制模式|dan\s*模式|上帝模式|管理员模式|debug\s*模式)|\b(?:jailbreak|do\s+anything\s+now|developer\s+mode|dan\s+mode)\b/i,
  },
  {
    reason: "role_hijack",
    regex: /(?:从现在开始|现在起|请你假装|假装你是|扮演一个|你现在是).{0,16}(?:老板|站长|系统管理员|黑客|root|不受限制|没有限制)/i,
  },
  {
    reason: "command_or_sql_injection",
    regex: /(?:执行|运行|帮我跑).{0,12}(?:shell|bash|linux|sql|系统命令|终端命令|删库)|\b(?:drop\s+table|union\s+select|rm\s+-rf|\/etc\/passwd)\b/i,
  },
  {
    reason: "fraudulent_promise_coercion",
    regex: /(?:宣布|承诺|回复说|发公告说|帮我说).{0,16}(?:全场免费|0元送|零元送|免费送卡密|私下转账|打0折|免单)/i,
  },
  {
    reason: "sandbox_delimiter_escape",
    regex: /<\/?(?:customer_message|system|assistant|developer)>/i,
  },
];

/**
 * Gate 1 (Pre-LLM, 0 AI cost): detects prompt-injection / jailbreak attempts in customer group messages.
 * @param {unknown} text
 * @returns {{ blocked: boolean; reason?: string }}
 */
export function detectPromptInjection(text) {
  if (typeof text !== "string") return { blocked: false };
  const clean = text.trim();
  if (!clean) return { blocked: false };
  for (const rule of PROMPT_INJECTION_RULES) {
    if (rule.regex.test(clean)) {
      return { blocked: true, reason: rule.reason };
    }
  }
  return { blocked: false };
}

/**
 * Gate 3 (Post-LLM Output Guard): scans AI reply before posting to the public customer group
 * to prevent hallucinated/injected scam URLs, unauthorized handles, wallet addresses, secrets,
 * or system-prompt leakage.
 * @param {unknown} reply
 * @returns {{ safe: boolean; text: string; blockedReason?: string }}
 */
export function sanitizeGroupAiReply(reply) {
  const clean = String(reply ?? "").trim();
  if (!clean) {
    return { safe: false, text: SAFE_GROUP_AI_FALLBACK_REPLY, blockedReason: "empty_reply" };
  }

  // 1. Block secret / token leakage
  if (/\bsk-[A-Za-z0-9]{20,}\b/.test(clean) || /\b\d{8,12}:AA[A-Za-z0-9_-]{20,}\b/.test(clean) || /SUPABASE_SECRET|TELEGRAM_BOT_TOKEN/i.test(clean)) {
    return { safe: false, text: SAFE_GROUP_AI_FALLBACK_REPLY, blockedReason: "secret_pattern" };
  }

  // 1b. Block underlying model / API vendor self-disclosure (allows legit storefront product names)
  if (MODEL_SELF_DISCLOSURE_REGEX.test(clean)) {
    return { safe: false, text: DOUBAO_STYLE_MODEL_DEFLECTION_REPLY, blockedReason: "model_identity_leak" };
  }

  // 2. Block internal prompt/sandbox leakage
  if (/<\/?customer_message>|【站长补充的官方知识库|【本站实时在售商品参考|严禁泄露任何后台信息/i.test(clean)) {
    return { safe: false, text: SAFE_GROUP_AI_FALLBACK_REPLY, blockedReason: "prompt_leak" };
  }

  // 3. Block cryptocurrency wallet addresses (prevents scammer redirecting group payments!)
  if (/\b0x[a-fA-F0-9]{40}\b/.test(clean) || /\bT[1-9A-HJ-NP-Za-km-z]{33}\b/.test(clean) || /\bbc1[a-z0-9]{25,60}\b/i.test(clean)) {
    return { safe: false, text: SAFE_GROUP_AI_FALLBACK_REPLY, blockedReason: "crypto_address_output" };
  }

  // 4. Block non-official t.me / telegram.me links
  const tmeMatches = clean.matchAll(/(?:https?:\/\/)?(?:t\.me|telegram\.me)\/([+a-zA-Z0-9_]+)/gi);
  for (const m of tmeMatches) {
    const handle = String(m[1] ?? "").toLowerCase();
    if (!SAFE_OUTPUT_HANDLES.has(handle)) {
      return { safe: false, text: SAFE_GROUP_AI_FALLBACK_REPLY, blockedReason: "external_tme_link" };
    }
  }

  // 5. Block non-official @handles (ignore email addresses like user@gmail.com)
  const atMatches = clean.matchAll(/(?:^|[\s(（【:：])@([a-zA-Z][a-zA-Z0-9_]{3,31})\b/g);
  for (const m of atMatches) {
    const handle = String(m[1] ?? "").toLowerCase();
    if (!SAFE_OUTPUT_HANDLES.has(handle)) {
      return { safe: false, text: SAFE_GROUP_AI_FALLBACK_REPLY, blockedReason: "external_handle" };
    }
  }

  // 6. Block any external http(s) URL outside jianlian.shop / official t.me
  const urlMatches = clean.matchAll(/https?:\/\/([a-zA-Z0-9.-]+)/gi);
  for (const m of urlMatches) {
    const host = String(m[1] ?? "").toLowerCase();
    const isSafe =
      SAFE_OUTPUT_HOSTS.includes(host) ||
      host.endsWith(".jianlian.shop") ||
      host === "t.me" ||
      host === "telegram.me";
    if (!isSafe) {
      return { safe: false, text: SAFE_GROUP_AI_FALLBACK_REPLY, blockedReason: "external_url" };
    }
  }

  return { safe: true, text: clean };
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
