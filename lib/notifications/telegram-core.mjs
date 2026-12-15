const SYNTHETIC_GUEST_EMAIL_PATTERN = /^guest_[0-9a-f]{16}@guest\.jianlian\.shop$/i;
const SYNTHETIC_GUEST_EMAIL_SUFFIX = "@guest.jianlian.shop";

const DEFAULT_TELEGRAM_API_BASE = "https://api.telegram.org";
const DEFAULT_LOW_STOCK_THRESHOLD = 5;
const DEFAULT_TIMEOUT_MS = 12000;
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_RETRY_DELAY_MS = 1500;
const MAX_TELEGRAM_TEXT_LENGTH = 3900;

export const TELEGRAM_EVENT_TYPES = [
  "new_order",
  "payment_success",
  "low_stock",
  "new_ticket",
  "ticket_reply",
  "refund",
  "admin_alert",
  "announcement_broadcast",
  "test",
];

/**
 * @param {unknown} value
 * @returns {string}
 */
export function escapeTelegramHtml(value) {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .trim();
}

/**
 * @param {unknown} value
 * @param {number} [maxLen]
 * @returns {string}
 */
export function truncateTelegramText(value, maxLen = 180) {
  const clean = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(0, maxLen - 1))}…`;
}

/**
 * Filters out synthetic guest emails (`guest_*@guest.jianlian.shop`) so they never leak to Telegram.
 * @param {unknown} value
 * @returns {string}
 */
export function sanitizeTelegramCustomerEmail(value) {
  if (typeof value !== "string") return "游客/未登记邮箱";
  const trimmed = value.trim();
  if (!trimmed) return "游客/未登记邮箱";
  const lower = trimmed.toLowerCase();
  if (SYNTHETIC_GUEST_EMAIL_PATTERN.test(lower) || lower.endsWith(SYNTHETIC_GUEST_EMAIL_SUFFIX)) {
    return "游客/未登记邮箱";
  }
  return trimmed;
}

/**
 * Normalizes Telegram chat_id input.
 * Accepts numeric user/group/supergroup IDs (`123456789`, `-1001234567890`),
 * `@username`, or public `https://t.me/<username>` / `t.me/<username>` links
 * (converting public t.me links to `@<username>`).
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeTelegramChatId(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";

  const tmeMatch = trimmed.match(/^(?:https?:\/\/)?(?:t\.me|telegram\.me)\/([a-zA-Z][a-zA-Z0-9_]{3,31})\/?(?:\?.*)?$/i);
  if (tmeMatch) {
    return `@${tmeMatch[1]}`;
  }

  return trimmed;
}

/**
 * Validates Telegram chat_id (numeric user/group/supergroup ID, @channelusername, or public t.me link).
 * @param {unknown} value
 * @returns {boolean}
 */
export function isValidTelegramChatId(value) {
  if (typeof value !== "string") return false;
  const trimmed = normalizeTelegramChatId(value);
  if (!trimmed) return true;
  if (/^-?\d{5,20}$/.test(trimmed)) return true;
  if (/^@[a-zA-Z][a-zA-Z0-9_]{3,31}$/.test(trimmed)) return true;
  return false;
}

/**
 * Splits a comma/newline/semicolon-separated list of Telegram chat IDs or t.me links
 * and normalizes each item.
 * @param {unknown} value
 * @returns {string[]}
 */
export function parseTelegramChatIdList(value) {
  if (typeof value !== "string") return [];
  const rawParts = value
    .split(/[\r\n,;]+/)
    .map((part) => normalizeTelegramChatId(part))
    .filter(Boolean);
  return Array.from(new Set(rawParts));
}

/**
 * Validates a multi-target chat ID list string.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isValidTelegramChatIdList(value) {
  if (typeof value !== "string") return false;
  if (!value.trim()) return true;
  const parts = value
    .split(/[\r\n,;]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.every((part) => isValidTelegramChatId(part));
}

/**
 * Masks chat ID for safe admin/log display.
 * @param {string} chatId
 * @returns {string}
 */
export function maskTelegramChatId(chatId) {
  const trimmed = String(chatId ?? "").trim();
  if (!trimmed) return "";
  if (trimmed.length <= 6) return `${trimmed.slice(0, 2)}***`;
  return `${trimmed.slice(0, 4)}***${trimmed.slice(-3)}`;
}

/**
 * @param {unknown} value
 * @param {boolean} fallback
 * @returns {boolean}
 */
function toBoolean(value, fallback) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true" || normalized === "1" || normalized === "yes") return true;
    if (normalized === "false" || normalized === "0" || normalized === "no") return false;
  }
  return fallback;
}

/**
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
export function normalizeLowStockThreshold(value, fallback = DEFAULT_LOW_STOCK_THRESHOLD) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(9999, Math.max(0, Math.floor(parsed)));
}

/**
 * @param {string | undefined} rawUrl
 * @returns {string}
 */
function normalizeBaseUrl(rawUrl, fallback) {
  const trimmed = String(rawUrl ?? "").trim().replace(/\/+$/, "");
  if (!trimmed) return fallback;
  if (!/^https?:\/\/[^\s]+$/i.test(trimmed)) return fallback;
  return trimmed;
}

/**
 * Resolves effective Telegram notification config.
 * Priority: non-secret operational switches come from DB settings with env fallbacks;
 * secrets (botToken, relaySecret) are strictly read from env only.
 *
 * @param {{
 *   settings?: Record<string, unknown> | null,
 *   env?: Record<string, string | undefined> | null
 * }} input
 */
export function resolveTelegramNotificationConfig(input = {}) {
  const settings = input.settings && typeof input.settings === "object" ? input.settings : {};
  const env = input.env && typeof input.env === "object" ? input.env : {};

  const botToken = String(env.TELEGRAM_BOT_TOKEN ?? "").trim();
  const relayUrl = normalizeBaseUrl(env.TELEGRAM_BOT_RELAY_URL, "");
  const relaySecret = String(env.TELEGRAM_BOT_RELAY_SECRET ?? "").trim();
  const apiBaseUrl = normalizeBaseUrl(env.TELEGRAM_API_BASE_URL, DEFAULT_TELEGRAM_API_BASE);

  const dbChatId = typeof settings.telegram_chat_id === "string" ? normalizeTelegramChatId(settings.telegram_chat_id) : "";
  const envChatId = normalizeTelegramChatId(String(env.TELEGRAM_ADMIN_CHAT_ID ?? ""));
  const chatId = dbChatId || envChatId;

  const dbBroadcastIds = typeof settings.telegram_broadcast_chat_ids === "string"
    ? parseTelegramChatIdList(settings.telegram_broadcast_chat_ids)
    : [];
  const envBroadcastIds = parseTelegramChatIdList(String(env.TELEGRAM_PUBLIC_BROADCAST_CHAT_IDS ?? ""));
  const broadcastChatIds = dbBroadcastIds.length > 0 ? dbBroadcastIds : envBroadcastIds;

  const hasExplicitDbEnabled = typeof settings.telegram_notifications_enabled === "boolean";
  const envEnabled = toBoolean(env.TELEGRAM_NOTIFICATIONS_ENABLED, Boolean(botToken && (chatId || broadcastChatIds.length > 0)));
  const enabled = hasExplicitDbEnabled ? Boolean(settings.telegram_notifications_enabled) : envEnabled;

  const lowStockThreshold = normalizeLowStockThreshold(
    settings.telegram_low_stock_threshold ?? env.TELEGRAM_LOW_STOCK_THRESHOLD,
    DEFAULT_LOW_STOCK_THRESHOLD
  );

  const events = {
    new_order: toBoolean(settings.telegram_notify_new_order, true),
    payment_success: toBoolean(settings.telegram_notify_payment_success, true),
    low_stock: toBoolean(settings.telegram_notify_low_stock, true),
    new_ticket: toBoolean(settings.telegram_notify_new_ticket, true),
    refund: toBoolean(settings.telegram_notify_refund, true),
    admin_alert: toBoolean(settings.telegram_notify_admin_alerts, true),
    announcement_broadcast: toBoolean(settings.telegram_broadcast_announcements, true),
  };

  return {
    enabled,
    botToken,
    chatId,
    broadcastChatIds,
    apiBaseUrl,
    relayUrl,
    relaySecret,
    lowStockThreshold,
    events,
    transportMode: relayUrl ? /** @type {const} */ ("relay") : /** @type {const} */ ("direct"),
  };
}

/**
 * @param {string | Date | undefined} value
 * @returns {string}
 */
function formatBeijingTime(value) {
  const date = value instanceof Date ? value : value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return new Date().toISOString();
  try {
    return date.toLocaleString("zh-CN", {
      timeZone: "Asia/Shanghai",
      hour12: false,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return date.toISOString();
  }
}

/**
 * @param {number | string | null | undefined} amount
 * @param {string | undefined} currency
 * @returns {string}
 */
function formatMoney(amount, currency = "CNY") {
  const num = Number(amount);
  const code = String(currency ?? "CNY").trim().toUpperCase() || "CNY";
  if (!Number.isFinite(num)) return `- ${code}`;
  const formatted = code === "USDT" ? num.toFixed(4).replace(/\.?0+$/, "") : num.toFixed(2);
  if (code === "CNY") return `¥${formatted}`;
  return `${formatted} ${code}`;
}

/**
 * @param {string | undefined} method
 * @returns {string}
 */
function formatPaymentMethod(method) {
  const map = /** @type {Record<string, string>} */ ({
    balance: "账户余额",
    alipay: "支付宝",
    alipay_invoice: "支付宝(开票)",
    wechat_pay: "微信支付",
    wechat: "微信支付",
    usdt_bep20: "USDT (BEP20)",
    usdt_trc20: "USDT (TRC20)",
    external: "外部渠道",
  });
  const key = String(method ?? "").trim().toLowerCase();
  return map[key] || (key || "未指定");
}

/**
 * @param {Record<string, unknown>} event
 * @returns {string}
 */
export function formatTelegramNotificationMessage(event) {
  const siteName = escapeTelegramHtml(event.siteName || "Jianlian Shop");
  const timestamp = escapeTelegramHtml(formatBeijingTime(/** @type {string | Date | undefined} */ (event.timestamp)));
  const type = String(event.type ?? "");

  /** @type {string[]} */
  const lines = [];

  if (type === "new_order") {
    lines.push(`🛒 <b>【${siteName}】新订单提醒</b>`);
    lines.push(`• 订单号：<code>${escapeTelegramHtml(event.orderNo || "-")}</code>`);
    if (event.productName) {
      const skuPart = event.skuTitle ? ` / ${escapeTelegramHtml(event.skuTitle)}` : "";
      lines.push(`• 商品：${escapeTelegramHtml(event.productName)}${skuPart}`);
    }
    if (event.quantity !== undefined && event.quantity !== null) {
      lines.push(`• 数量：${escapeTelegramHtml(event.quantity)}`);
    }
    lines.push(`• 金额：<b>${escapeTelegramHtml(formatMoney(/** @type {number | string | undefined} */ (event.amount), /** @type {string | undefined} */ (event.currency)))}</b>`);
    lines.push(`• 支付方式：${escapeTelegramHtml(formatPaymentMethod(/** @type {string | undefined} */ (event.paymentMethod)))}`);
    lines.push(`• 客户：${escapeTelegramHtml(sanitizeTelegramCustomerEmail(event.customerEmail))}`);
    if (event.couponCode) {
      lines.push(`• 优惠券：<code>${escapeTelegramHtml(event.couponCode)}</code>`);
    }
  } else if (type === "payment_success") {
    const bizLabel = event.businessType === "recharge" ? "余额充值" : "商品订单";
    lines.push(`💰 <b>【${siteName}】支付成功（${bizLabel}）</b>`);
    lines.push(`• 业务单号：<code>${escapeTelegramHtml(event.businessNo || event.orderNo || "-")}</code>`);
    lines.push(`• 实付金额：<b>${escapeTelegramHtml(formatMoney(/** @type {number | string | undefined} */ (event.amount), /** @type {string | undefined} */ (event.currency)))}</b>`);
    lines.push(`• 渠道/方式：${escapeTelegramHtml(formatPaymentMethod(/** @type {string | undefined} */ (event.paymentMethod)))}`);
    if (event.source) {
      lines.push(`• 确认来源：${escapeTelegramHtml(event.source)}`);
    }
    if (event.customerEmail) {
      lines.push(`• 客户：${escapeTelegramHtml(sanitizeTelegramCustomerEmail(event.customerEmail))}`);
    }
    if (event.productName) {
      lines.push(`• 商品：${escapeTelegramHtml(event.productName)}`);
    }
    if (event.deliveryError) {
      lines.push(`• ⚠️ 发货提示：${escapeTelegramHtml(truncateTelegramText(event.deliveryError, 160))}`);
    }
  } else if (type === "low_stock") {
    lines.push(`⚠️ <b>【${siteName}】库存不足告警</b>`);
    lines.push(`• 商品：${escapeTelegramHtml(event.productName || "未知商品")}`);
    if (event.skuTitle) {
      lines.push(`• 规格：${escapeTelegramHtml(event.skuTitle)}`);
    }
    lines.push(`• 剩余可用库存：<b>${escapeTelegramHtml(event.remainingStock ?? 0)}</b>（阈值 ≤ ${escapeTelegramHtml(event.threshold ?? DEFAULT_LOW_STOCK_THRESHOLD)}）`);
    if (event.orderNo) {
      lines.push(`• 触发订单：<code>${escapeTelegramHtml(event.orderNo)}</code>`);
    }
    if (event.reason) {
      lines.push(`• 说明：${escapeTelegramHtml(truncateTelegramText(event.reason, 200))}`);
    }
  } else if (type === "new_ticket") {
    const priorityMap = /** @type {Record<string, string>} */ ({
      urgent: "🔴 紧急",
      high: "🟠 高",
      normal: "🟢 普通",
      low: "⚪ 低",
    });
    const priorityText = priorityMap[String(event.priority ?? "normal")] || String(event.priority ?? "普通");
    lines.push(`🎫 <b>【${siteName}】新工单提醒</b>`);
    lines.push(`• 工单号：<code>${escapeTelegramHtml(event.ticketId || "-")}</code>`);
    lines.push(`• 标题：${escapeTelegramHtml(truncateTelegramText(event.title, 100) || "售后咨询")}`);
    lines.push(`• 类型 / 优先级：${escapeTelegramHtml(event.ticketType || "other")} / ${escapeTelegramHtml(priorityText)}`);
    if (event.orderNo) {
      lines.push(`• 关联订单：<code>${escapeTelegramHtml(event.orderNo)}</code>`);
    }
    lines.push(`• 客户：${escapeTelegramHtml(sanitizeTelegramCustomerEmail(event.customerEmail))}`);
    if (event.description) {
      lines.push(`• 内容摘要：${escapeTelegramHtml(truncateTelegramText(event.description, 400))}`);
    }
    lines.push("💬 <i>直接「回复」此消息即可回复客户；回复「结单」可关闭工单。</i>");
  } else if (type === "ticket_reply") {
    lines.push(`💬 <b>【${siteName}】客户工单新留言</b>`);
    lines.push(`• 工单号：<code>${escapeTelegramHtml(event.ticketId || "-")}</code>`);
    if (event.title) {
      lines.push(`• 标题：${escapeTelegramHtml(truncateTelegramText(event.title, 100))}`);
    }
    if (event.orderNo) {
      lines.push(`• 关联订单：<code>${escapeTelegramHtml(event.orderNo)}</code>`);
    }
    lines.push(`• 客户：${escapeTelegramHtml(sanitizeTelegramCustomerEmail(event.customerEmail))}`);
    if (event.content) {
      lines.push(`• 留言内容：${escapeTelegramHtml(truncateTelegramText(event.content, 500))}`);
    }
    lines.push("💬 <i>直接「回复」此消息即可回复客户；回复「结单」可关闭工单。</i>");
  } else if (type === "refund") {
    lines.push(`↩️ <b>【${siteName}】退款动态通知</b>`);
    if (event.refundNo) {
      lines.push(`• 退款单号：<code>${escapeTelegramHtml(event.refundNo)}</code>`);
    }
    if (event.orderNo) {
      lines.push(`• 关联订单：<code>${escapeTelegramHtml(event.orderNo)}</code>`);
    }
    if (event.actionLabel) {
      lines.push(`• 动作/状态：${escapeTelegramHtml(event.actionLabel)}`);
    }
    if (event.amount !== undefined && event.amount !== null) {
      lines.push(`• 金额：<b>${escapeTelegramHtml(formatMoney(/** @type {number | string | undefined} */ (event.amount), /** @type {string | undefined} */ (event.currency)))}</b>`);
    }
    if (event.refundMethod) {
      lines.push(`• 退款方式：${escapeTelegramHtml(formatPaymentMethod(/** @type {string | undefined} */ (event.refundMethod)))}`);
    }
    if (event.reason) {
      lines.push(`• 原因/备注：${escapeTelegramHtml(truncateTelegramText(event.reason, 200))}`);
    }
    if (event.operatorEmail) {
      lines.push(`• 操作人：${escapeTelegramHtml(sanitizeTelegramCustomerEmail(event.operatorEmail))}`);
    }
  } else if (type === "admin_alert") {
    const severity = String(event.severity ?? "warning").toLowerCase();
    const icon = severity === "critical" ? "🚨" : severity === "info" ? "📢" : "⚠️";
    const category = event.category ? `（${escapeTelegramHtml(event.category)}）` : "";
    lines.push(`${icon} <b>【${siteName}】${escapeTelegramHtml(event.title || "管理员系统告警")}</b>${category}`);
    if (event.summary) {
      lines.push(escapeTelegramHtml(truncateTelegramText(event.summary, 400)));
    }
    const details = Array.isArray(event.details) ? event.details : [];
    for (const item of details.slice(0, 20)) {
      if (!item || typeof item !== "object") continue;
      const rec = /** @type {{ label?: unknown; value?: unknown }} */ (item);
      const label = escapeTelegramHtml(rec.label);
      const val = escapeTelegramHtml(truncateTelegramText(rec.value, 240));
      if (label && val) {
        lines.push(`• ${label}：${val}`);
      } else if (val) {
        lines.push(`• ${val}`);
      }
    }
    if (event.actionHint) {
      lines.push(`👉 ${escapeTelegramHtml(truncateTelegramText(event.actionHint, 300))}`);
    }
  } else if (type === "announcement_broadcast") {
    const kind = String(event.announcementType ?? "info").toLowerCase();
    const icon = kind === "important" ? "📌" : kind === "warning" ? "⚠️" : kind === "success" ? "🎉" : "📢";
    const title = escapeTelegramHtml(event.title || "站点最新公告");
    lines.push(`${icon} <b>【${siteName}】${title}</b>`);
    if (event.content) {
      lines.push("");
      lines.push(escapeTelegramHtml(String(event.content).trim().slice(0, 2000)));
    }
    if (event.siteUrl) {
      lines.push("");
      lines.push(`🌐 官方网址：${escapeTelegramHtml(event.siteUrl)}`);
    }
  } else {
    lines.push(`✅ <b>【${siteName}】Telegram 机器人测试推送</b>`);
    lines.push("• 状态：连接正常，已就绪接收新订单 / 支付成功 / 库存不足 / 新工单 / 退款通知。");
    if (event.operatorEmail) {
      lines.push(`• 触发管理员：${escapeTelegramHtml(sanitizeTelegramCustomerEmail(event.operatorEmail))}`);
    }
  }

  lines.push(`• 时间：${timestamp} (GMT+8)`);

  const joined = lines.join("\n");
  if (joined.length <= MAX_TELEGRAM_TEXT_LENGTH) return joined;
  return `${joined.slice(0, MAX_TELEGRAM_TEXT_LENGTH - 1)}…`;
}

/**
 * Strips any bot token substring from arbitrary error text before logging/returning.
 * @param {unknown} error
 * @param {string} [botToken]
 * @returns {string}
 */
export function redactTelegramError(error, botToken = "") {
  const raw = error instanceof Error ? error.message : String(error ?? "Telegram 请求失败");
  let sanitized = raw.replace(/bot\d+:[A-Za-z0-9_-]+/g, "bot<redacted>");
  if (botToken) {
    sanitized = sanitized.split(botToken).join("<redacted>");
  }
  return sanitized.slice(0, 260);
}

/**
 * @param {number | undefined} status
 * @returns {boolean}
 */
function isRetryableTelegramHttpStatus(status) {
  if (typeof status !== "number" || !Number.isFinite(status)) return true;
  if (status === 408 || status === 425 || status === 429) return true;
  return status >= 500;
}

/**
 * @param {string} text
 * @returns {Record<string, unknown> | null}
 */
function safeParseJsonObject(text) {
  if (!text) return null;
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Sends a Telegram HTML message either directly to Telegram Bot API
 * or via the optional `infra/telegram-bot` relay service.
 * Includes timeout hardening, exponential-backoff retry on transient failures,
 * optional IPv4-forced transport fallback, and relay -> direct failover.
 *
 * @param {{
 *   botToken?: string,
 *   chatId: string,
 *   html: string,
 *   apiBaseUrl?: string,
 *   relayUrl?: string,
 *   relaySecret?: string,
 *   timeoutMs?: number,
 *   maxAttempts?: number,
 *   retryDelayMs?: number,
 *   replyMarkup?: Record<string, unknown>,
 *   replyToMessageId?: number,
 *   fetchImpl?: typeof fetch,
 *   ipv4FallbackImpl?: (url: string, init: { method: string; headers: Record<string, string>; body: string; timeoutMs: number }) => Promise<{ status: number; bodyText: string }>,
 *   sleepImpl?: (ms: number) => Promise<void>
 * }} params
 */
export async function sendTelegramHtmlMessage(params) {
  const chatId = normalizeTelegramChatId(String(params.chatId ?? ""));
  const botToken = String(params.botToken ?? "").trim();
  const relayUrl = String(params.relayUrl ?? "").trim().replace(/\/+$/, "");
  const relaySecret = String(params.relaySecret ?? "").trim();
  const apiBaseUrl = normalizeBaseUrl(params.apiBaseUrl, DEFAULT_TELEGRAM_API_BASE);
  const timeoutMs = Number.isFinite(Number(params.timeoutMs)) ? Math.max(1000, Number(params.timeoutMs)) : DEFAULT_TIMEOUT_MS;
  const maxAttempts = Number.isFinite(Number(params.maxAttempts))
    ? Math.min(5, Math.max(1, Math.floor(Number(params.maxAttempts))))
    : DEFAULT_MAX_ATTEMPTS;
  const retryDelayMs = Number.isFinite(Number(params.retryDelayMs))
    ? Math.max(0, Math.floor(Number(params.retryDelayMs)))
    : DEFAULT_RETRY_DELAY_MS;
  const fetchImpl = params.fetchImpl ?? globalThis.fetch;
  const ipv4FallbackImpl = typeof params.ipv4FallbackImpl === "function" ? params.ipv4FallbackImpl : null;
  const sleepImpl =
    typeof params.sleepImpl === "function"
      ? params.sleepImpl
      : (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const replyMarkup = params.replyMarkup ?? undefined;
  const replyToMessageId = typeof params.replyToMessageId === "number" ? params.replyToMessageId : undefined;

  if (!chatId || !isValidTelegramChatId(chatId)) {
    return { ok: false, skipped: true, error: "Telegram Chat ID 未配置或格式无效" };
  }
  if (!relayUrl && !botToken) {
    return { ok: false, skipped: true, error: "服务端未配置 TELEGRAM_BOT_TOKEN（或 TELEGRAM_BOT_RELAY_URL）" };
  }
  if (typeof fetchImpl !== "function" && !ipv4FallbackImpl) {
    return { ok: false, skipped: false, error: "当前运行环境不支持 fetch" };
  }

  /** @type {Array<"relay" | "direct">} */
  const transports = [];
  if (relayUrl) transports.push("relay");
  if (botToken) transports.push("direct");

  /**
   * @param {"relay" | "direct"} transport
   * @param {boolean} useIpv4
   */
  async function executeOnce(transport, useIpv4) {
    const isRelay = transport === "relay";
    const targetUrl = isRelay
      ? (relayUrl.endsWith("/notify") ? relayUrl : `${relayUrl}/notify`)
      : `${apiBaseUrl}/bot${botToken}/sendMessage`;
    /** @type {Record<string, string>} */
    const headers = { "content-type": "application/json" };
    if (isRelay && relaySecret) {
      headers["x-telegram-relay-secret"] = relaySecret;
    }
    const bodyObject = isRelay
      ? {
          chat_id: chatId,
          text: params.html,
          parse_mode: "HTML",
          disable_web_page_preview: true,
        }
      : {
          chat_id: chatId,
          text: params.html,
          parse_mode: "HTML",
          disable_web_page_preview: true,
          ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
          ...(replyToMessageId ? { reply_to_message_id: replyToMessageId } : {}),
        };
    const bodyString = JSON.stringify(bodyObject);

    if (useIpv4 && ipv4FallbackImpl) {
      try {
        const res = await ipv4FallbackImpl(targetUrl, {
          method: "POST",
          headers,
          body: bodyString,
          timeoutMs,
        });
        const status = Number(res?.status ?? 0);
        const payload = safeParseJsonObject(String(res?.bodyText ?? ""));
        const okFlag = status >= 200 && status < 300 && payload?.ok !== false;
        if (!okFlag) {
          const retryAfterSec = Number(
            /** @type {{ parameters?: { retry_after?: unknown } } | null} */ (payload)?.parameters?.retry_after ?? 0
          );
          return {
            ok: false,
            skipped: false,
            status: status || undefined,
            networkError: status === 0,
            retryAfterMs: Number.isFinite(retryAfterSec) && retryAfterSec > 0 ? Math.min(10000, retryAfterSec * 1000) : 0,
            error: redactTelegramError(
              payload?.error || payload?.description || `${isRelay ? "Relay" : "Telegram"} HTTP ${status || "NETWORK"}`,
              botToken
            ),
          };
        }
        return {
          ok: true,
          skipped: false,
          mode: /** @type {"relay-ipv4" | "direct-ipv4"} */ (isRelay ? "relay-ipv4" : "direct-ipv4"),
        };
      } catch (error) {
        return {
          ok: false,
          skipped: false,
          networkError: true,
          retryAfterMs: 0,
          error: redactTelegramError(error, botToken),
        };
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(targetUrl, {
        method: "POST",
        headers,
        body: bodyString,
        signal: controller.signal,
      });
      const text = await response.text().catch(() => "");
      const payload = safeParseJsonObject(text);
      if (!response.ok || payload?.ok === false) {
        const retryAfterSec = Number(
          /** @type {{ parameters?: { retry_after?: unknown } } | null} */ (payload)?.parameters?.retry_after ?? 0
        );
        return {
          ok: false,
          skipped: false,
          status: response.status,
          networkError: false,
          retryAfterMs: Number.isFinite(retryAfterSec) && retryAfterSec > 0 ? Math.min(10000, retryAfterSec * 1000) : 0,
          error: redactTelegramError(
            payload?.error || payload?.description || `${isRelay ? "Relay" : "Telegram"} HTTP ${response.status}`,
            botToken
          ),
        };
      }
      return {
        ok: true,
        skipped: false,
        mode: /** @type {"relay" | "direct"} */ (transport),
      };
    } catch (error) {
      return {
        ok: false,
        skipped: false,
        networkError: true,
        retryAfterMs: 0,
        error: redactTelegramError(error, botToken),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  let totalAttempts = 0;
  /** @type {{ ok: boolean; skipped: boolean; status?: number; error?: string; mode?: "direct" | "relay" | "direct-ipv4" | "relay-ipv4"; attempts?: number; fallbackUsed?: boolean }} */
  let lastFailure = { ok: false, skipped: false, error: "Telegram 请求失败" };

  for (let tIndex = 0; tIndex < transports.length; tIndex++) {
    const transport = transports[tIndex];
    let preferIpv4 = typeof fetchImpl !== "function" && Boolean(ipv4FallbackImpl);
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      totalAttempts += 1;
      const result = await executeOnce(transport, preferIpv4);
      if (result.ok) {
        return {
          ok: true,
          skipped: false,
          mode: result.mode,
          attempts: totalAttempts,
          fallbackUsed: preferIpv4 || tIndex > 0,
        };
      }

      lastFailure = {
        ok: false,
        skipped: false,
        ...(result.status !== undefined ? { status: result.status } : {}),
        error: result.error,
        attempts: totalAttempts,
      };

      // If standard fetch failed at network/timeout layer (e.g. IPv6 blackhole), immediately switch to forced IPv4 on retry.
      if (result.networkError && ipv4FallbackImpl && !preferIpv4) {
        preferIpv4 = true;
      }

      const retryable = result.networkError || isRetryableTelegramHttpStatus(result.status);
      if (!retryable) {
        break;
      }
      if (attempt < maxAttempts) {
        const backoff = result.retryAfterMs > 0
          ? result.retryAfterMs
          : retryDelayMs * Math.pow(2, attempt - 1);
        if (backoff > 0) {
          await sleepImpl(backoff);
        }
      }
    }
  }

  return lastFailure;
}
