import { randomInt } from "node:crypto";

const SAFE_LINK_HOSTS = ["jianlian.shop", "www.jianlian.shop"];
const SAFE_TME_HANDLES = new Set(["efiliil", "jianlianshop", "jianlian_ai", "jianlian_ai_bot"]);

const SPAM_PHRASE_REGEX = new RegExp(
  [
    "兼职日结", "日赚[0-9百千万]+", "刷单兼职", "免费领u", "搬砖套利", "跑分", "代收代付",
    "色情", "约炮", "裸聊", "博彩", "棋牌代理", "招代理日入", "私聊领福利", "进群领红包",
    "电报拉人", "强拉僵尸粉", "轰炸机", "社工库", "查档开盒",
  ].join("|"),
  "i"
);

const CALL_ADMIN_REGEX = /(?:@管理员|@群主|呼叫管理员|呼叫管理|找管理员|找群主|找人工|叫管理员|叫客服|转人工|人工客服)/i;

/**
 * Generates an interactive math join-captcha with 4 button choices.
 */
export function generateJoinCaptcha() {
  const a = randomInt(2, 10);
  const b = randomInt(2, 10);
  const answer = a + b;
  const optionsSet = new Set([answer]);
  while (optionsSet.size < 4) {
    const delta = randomInt(-4, 5);
    const candidate = answer + delta;
    if (candidate > 0 && candidate !== answer) {
      optionsSet.add(candidate);
    }
  }
  const options = Array.from(optionsSet).sort((x, y) => x - y);
  // Deterministic Fisher-Yates shuffle using crypto.randomInt
  for (let i = options.length - 1; i > 0; i -= 1) {
    const j = randomInt(0, i + 1);
    const tmp = options[i];
    options[i] = options[j];
    options[j] = tmp;
  }
  return {
    question: `${a} + ${b} = ?`,
    answer,
    options,
  };
}

/**
 * @param {string | number} userId
 * @param {number} choice
 * @returns {string}
 */
export function buildCaptchaCallbackData(userId, choice) {
  return `jc:${String(userId).trim()}:${choice}`;
}

/**
 * @param {unknown} data
 * @returns {{ userId: string; choice: number } | null}
 */
export function parseCaptchaCallbackData(data) {
  if (typeof data !== "string") return null;
  const match = data.trim().match(/^jc:(\d{5,20}):(\d{1,3})$/);
  if (!match) return null;
  return {
    userId: match[1],
    choice: Number(match[2]),
  };
}

/**
 * Detects unauthorized external links or spam ads in customer group messages.
 * Whitelists `jianlian.shop` and official Jianlian Telegram handles.
 * @param {unknown} text
 * @param {unknown} [extraKeywordsRaw]
 * @returns {{ isSpam: boolean; reason?: "external_link" | "tme_link" | "spam_phrase" | "custom_keyword" }}
 */
export function detectGroupSpam(text, extraKeywordsRaw) {
  if (typeof text !== "string") return { isSpam: false };
  const clean = text.trim();
  if (!clean) return { isSpam: false };

  if (SPAM_PHRASE_REGEX.test(clean)) {
    return { isSpam: true, reason: "spam_phrase" };
  }

  if (typeof extraKeywordsRaw === "string" && extraKeywordsRaw.trim()) {
    const lower = clean.toLowerCase();
    const customWords = extraKeywordsRaw
      .split(/[\r\n,，]+/)
      .map((w) => w.trim())
      .filter((w) => w.length >= 2 && w.length <= 60);
    for (const word of customWords) {
      if (lower.includes(word.toLowerCase())) {
        return { isSpam: true, reason: "custom_keyword" };
      }
    }
  }

  // Check t.me / telegram.me invite or channel links
  const tmeMatches = clean.matchAll(/(?:https?:\/\/)?(?:t\.me|telegram\.me)\/([+a-zA-Z0-9_]+)/gi);
  for (const m of tmeMatches) {
    const handle = String(m[1] ?? "").toLowerCase();
    if (!SAFE_TME_HANDLES.has(handle)) {
      return { isSpam: true, reason: "tme_link" };
    }
  }

  // Check http(s) URLs outside jianlian.shop
  const urlMatches = clean.matchAll(/https?:\/\/([a-zA-Z0-9.-]+)/gi);
  for (const m of urlMatches) {
    const host = String(m[1] ?? "").toLowerCase();
    const isSafe =
      SAFE_LINK_HOSTS.includes(host) ||
      host.endsWith(".jianlian.shop") ||
      host === "t.me" ||
      host === "telegram.me";
    if (!isSafe) {
      return { isSpam: true, reason: "external_link" };
    }
  }

  return { isSpam: false };
}

/**
 * @param {unknown} text
 * @returns {boolean}
 */
export function isCallAdminMessage(text) {
  if (typeof text !== "string") return false;
  return CALL_ADMIN_REGEX.test(text.trim());
}

/**
 * Parses admin quick-moderation commands in group chats when replying to a target user's message.
 * Supports `/dban`, `/dmute`, `/dwarn` (with optional reason).
 * @param {unknown} text
 * @returns {{ action: "dban" | "dmute" | "dwarn"; reason: string } | null}
 */
export function parseAdminModCommand(text) {
  if (typeof text !== "string") return null;
  const match = text.trim().match(/^\/(dban|dmute|dwarn)(?:@[a-zA-Z0-9_]+)?(?:\s+([\s\S]*))?$/i);
  if (!match) return null;
  const action = /** @type {"dban" | "dmute" | "dwarn"} */ (match[1].toLowerCase());
  const reason = String(match[2] ?? "").trim().slice(0, 160);
  return { action, reason };
}

/**
 * @param {string} settingKey
 * @returns {string}
 */
export function buildControlToggleCallbackData(settingKey) {
  return `tgctl:${String(settingKey).trim()}`;
}

/**
 * @param {unknown} data
 * @returns {{ settingKey: string } | null}
 */
export function parseControlToggleCallbackData(data) {
  if (typeof data !== "string") return null;
  const match = data.trim().match(/^tgctl:([a-z0-9_]{3,60})$/);
  if (!match) return null;
  return { settingKey: match[1] };
}

/**
 * @param {string} orderId
 * @returns {string}
 */
export function buildRetryDeliveryCallbackData(orderId) {
  return `tgretry:${String(orderId).trim()}`;
}

/**
 * @param {unknown} data
 * @returns {{ orderId: string } | null}
 */
export function parseRetryDeliveryCallbackData(data) {
  if (typeof data !== "string") return null;
  const match = data.trim().match(/^tgretry:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i);
  if (!match) return null;
  return { orderId: match[1] };
}

/**
 * Step 2 confirmation callback for safe Telegram retry delivery (single-use 60s nonce).
 * @param {string} orderId
 * @param {string} nonce
 * @returns {string}
 */
export function buildRetryConfirmCallbackData(orderId, nonce) {
  return `tgretry_ok:${String(orderId).trim()}:${String(nonce).trim()}`;
}

/**
 * @param {unknown} data
 * @returns {{ orderId: string; nonce: string } | null}
 */
export function parseRetryConfirmCallbackData(data) {
  if (typeof data !== "string") return null;
  const match = data
    .trim()
    .match(/^tgretry_ok:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):([a-f0-9]{8,16})$/i);
  if (!match) return null;
  return { orderId: match[1], nonce: match[2].toLowerCase() };
}

/**
 * @param {string} orderId
 * @returns {string}
 */
export function buildRetryCancelCallbackData(orderId) {
  return `tgretry_no:${String(orderId).trim()}`;
}

/**
 * @param {unknown} data
 * @returns {{ orderId: string } | null}
 */
export function parseRetryCancelCallbackData(data) {
  if (typeof data !== "string") return null;
  const match = data.trim().match(/^tgretry_no:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i);
  if (!match) return null;
  return { orderId: match[1] };
}
