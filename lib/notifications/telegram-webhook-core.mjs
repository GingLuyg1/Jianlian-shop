import { timingSafeEqual } from "node:crypto";

export const TELEGRAM_ADMIN_KEYBOARD = {
  keyboard: [
    [{ text: "📋 待处理工单" }, { text: "💰 上游余额" }],
    [{ text: "⛓️ USDT 检查" }, { text: "🩺 异常体检" }],
    [{ text: "📊 今日概况" }, { text: "⚡ AI 额度" }],
    [{ text: "⚙️ 功能开关" }, { text: "📥 导出记录" }],
    [{ text: "🖥️ 服务器监控" }],
  ],
  resize_keyboard: true,
  is_persistent: true,
};

const TICKET_ID_REGEX = /\b((?:GD|TK)-[0-9]{8}-[0-9]{6}-[A-Z0-9]{2,8}|TK-[A-Z0-9-]{4,32})\b/i;

/**
 * Constant-time comparison for Telegram webhook secret header.
 * Fails closed when expected secret is empty.
 * @param {string} provided
 * @param {string} expected
 * @returns {boolean}
 */
export function verifyTelegramWebhookSecret(provided, expected) {
  const expectedClean = String(expected ?? "").trim();
  const providedClean = String(provided ?? "").trim();
  if (!expectedClean || !providedClean) return false;
  const a = Buffer.from(providedClean, "utf8");
  const b = Buffer.from(expectedClean, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Checks whether an incoming Telegram private message comes from an authorized admin ID.
 * @param {{
 *   chatType?: string | null;
 *   chatId?: string | number | null;
 *   fromId?: string | number | null;
 *   allowedAdminIds: Iterable<string>;
 * }} input
 * @returns {boolean}
 */
export function isAuthorizedTelegramAdmin(input) {
  const chatType = String(input.chatType ?? "").toLowerCase();
  // Only allow private DM between admin and bot for sensitive operations & ticket replies.
  if (chatType !== "private") return false;

  const chatId = input.chatId !== undefined && input.chatId !== null ? String(input.chatId).trim() : "";
  const fromId = input.fromId !== undefined && input.fromId !== null ? String(input.fromId).trim() : "";
  if (!chatId || !fromId || chatId !== fromId) return false;

  const allowed = new Set(
    Array.from(input.allowedAdminIds ?? [])
      .map((id) => String(id ?? "").trim())
      .filter((id) => /^\d{5,20}$/.test(id))
  );
  if (allowed.size === 0) return false;
  return allowed.has(fromId);
}

/**
 * Extracts a Jianlian ticket ID (`GD-YYYYMMDD-HHMMSS-XXXX`) from text.
 * @param {unknown} text
 * @returns {string | null}
 */
export function extractTicketIdFromText(text) {
  if (typeof text !== "string" || !text.trim()) return null;
  const match = text.match(TICKET_ID_REGEX);
  return match ? match[1].toUpperCase() : null;
}

/**
 * Parses Chinese natural prompts, persistent button taps, reply-to-ticket messages,
 * and slash commands sent by the admin to the Telegram bot.
 *
 * @param {{
 *   text?: string | null;
 *   replyToText?: string | null;
 * }} input
 * @returns {
 *   | { kind: "tickets" }
 *   | { kind: "balances" }
 *   | { kind: "usdt" }
 *   | { kind: "today" }
 *   | { kind: "ai_quota" }
 *   | { kind: "export_logs" }
 *   | { kind: "anomaly_check" }
 *   | { kind: "controls" }
 *   | { kind: "vps_status" }
 *   | { kind: "order_lookup"; orderNo: string }
 *   | { kind: "menu" }
 *   | { kind: "ticket_reply"; ticketId: string; content: string }
 *   | { kind: "ticket_close"; ticketId: string }
 *   | { kind: "unknown" }
 * }
 */
export function parseAdminTelegramCommand(input) {
  const text = String(input.text ?? "").trim();
  if (!text) return { kind: "unknown" };

  const replyTicketId = extractTicketIdFromText(input.replyToText ?? "");

  // 1. Direct reply to a ticket notification message in Telegram
  if (replyTicketId) {
    if (/^(?:\/close|结单|关闭工单|已完成|完成工单|标记完成)$/i.test(text)) {
      return { kind: "ticket_close", ticketId: replyTicketId };
    }
    return { kind: "ticket_reply", ticketId: replyTicketId, content: text };
  }

  // 2. Explicit ticket reply: `/reply GD-xxx 内容` or `回复 GD-xxx 内容`
  const explicitReply = text.match(/^(?:\/reply|回复|回工单)\s+((?:GD|TK)-[A-Z0-9-]{4,32})\s+([\s\S]+)$/i);
  if (explicitReply) {
    const content = explicitReply[2].trim();
    if (content) {
      return {
        kind: "ticket_reply",
        ticketId: explicitReply[1].toUpperCase(),
        content,
      };
    }
  }

  // 3. Explicit ticket close: `/close GD-xxx` or `结单 GD-xxx`
  const explicitClose = text.match(/^(?:\/close|结单|关闭工单|完成工单)\s+((?:GD|TK)-[A-Z0-9-]{4,32})$/i);
  if (explicitClose) {
    return {
      kind: "ticket_close",
      ticketId: explicitClose[1].toUpperCase(),
    };
  }

  // 4. Button taps & Chinese natural prompt matching
  const normalized = text
    .replace(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF\uFE0F]/gu, "")
    .trim()
    .toLowerCase();

  if (
    /^\/(?:start|help|menu)(?:@[a-z0-9_]+)?$/i.test(text) ||
    /^(?:菜单|帮助|指令|提示词|功能|你好|hi|hello)$/i.test(normalized)
  ) {
    return { kind: "menu" };
  }

  if (
    /^\/tickets?(?:@[a-z0-9_]+)?$/i.test(text) ||
    /^(?:待处理工单|工单|查工单|工单列表|未处理工单|查看工单|有什么工单|客户工单)$/.test(normalized)
  ) {
    return { kind: "tickets" };
  }

  if (
    /^\/(?:balance|balances|suppliers?)(?:@[a-z0-9_]+)?$/i.test(text) ||
    /^(?:上游余额|余额|查余额|供应商余额|查上游余额|卡网余额|渠道余额|余额检查)$/.test(normalized)
  ) {
    return { kind: "balances" };
  }

  if (
    /^\/(?:usdt|chain|scan)(?:@[a-z0-9_]+)?$/i.test(text) ||
    /^(?:usdt\s*检查|查\s*usdt|usdt|usdt状态|链上检查|链上状态|充值扫描|扫描状态|bep20|trc20)$/i.test(normalized)
  ) {
    return { kind: "usdt" };
  }

  if (
    /^\/(?:today|summary|stats|dashboard)(?:@[a-z0-9_]+)?$/i.test(text) ||
    /^(?:今日概况|今日|概况|今天|今日订单|今日数据|经营概况|报表|汇总)$/.test(normalized)
  ) {
    return { kind: "today" };
  }

  if (
    /^\/(?:quota|aiquota|api)(?:@[a-z0-9_]+)?$/i.test(text) ||
    /^(?:ai\s*额度|api\s*额度|查额度|查\s*ai\s*额度|api余额|ai余额|额度查询|模型额度)$/i.test(normalized)
  ) {
    return { kind: "ai_quota" };
  }

  if (
    /^\/(?:export|logs|ailogs)(?:@[a-z0-9_]+)?$/i.test(text) ||
    /^(?:导出记录|导出聊天记录|导出ai记录|聊天记录|ai记录|回复记录)$/i.test(normalized)
  ) {
    return { kind: "export_logs" };
  }

  if (
    /^\/(?:check|health|healthcheck|patrol|anomaly)(?:@[a-z0-9_]+)?$/i.test(text) ||
    /^(?:异常体检|体检|网站体检|巡检|系统体检|查异常|健康检查|异常检查|异常巡检)$/i.test(normalized)
  ) {
    return { kind: "anomaly_check" };
  }

  if (
    /^\/(?:settings|controls|config|toggle)(?:@[a-z0-9_]+)?$/i.test(text) ||
    /^(?:功能开关|开关|控制面板|设置|机器人设置|管理开关|bot设置)$/i.test(normalized)
  ) {
    return { kind: "controls" };
  }

  if (
    /^\/(?:vps|server|vpn|monitor|status)(?:@[a-z0-9_]+)?$/i.test(text) ||
    /^(?:服务器监控|服务器状态|服务器|查服务器|vps|vps状态|vps监控|查vps|机场|机场状态|机场监控|查机场|vpn|vpn状态|vpn监控|查vpn|主机状态|探活)$/i.test(
      normalized
    )
  ) {
    return { kind: "vps_status" };
  }

  // 5. Order lookup: direct order number like `JL202612050001` or `查单 JL2026...` / `/order JL...`
  const orderMatch = text.match(/^(?:(?:\/order|查单|查订单|订单|订单查询)\s+)?(JL[A-Z0-9-]{6,32})$/i);
  if (orderMatch) {
    return { kind: "order_lookup", orderNo: orderMatch[1].toUpperCase() };
  }

  return { kind: "unknown" };
}

/**
 * Identifies Telegram group membership service notices ("X joined", "X left", "Bot removed X").
 * @param {unknown} msg
 * @returns {boolean}
 */
export function isTelegramGroupServiceMessage(msg) {
  if (!msg || typeof msg !== "object") return false;
  const record = /** @type {{ chat?: { type?: unknown }; left_chat_member?: unknown; new_chat_members?: unknown }} */ (msg);
  const chatType = typeof record.chat?.type === "string" ? record.chat.type : "";
  if (chatType !== "group" && chatType !== "supergroup") return false;
  if (record.left_chat_member && typeof record.left_chat_member === "object") return true;
  if (Array.isArray(record.new_chat_members) && record.new_chat_members.length > 0) return true;
  return false;
}

/**
 * Bot-authored messages must generally be ignored to prevent reply loops,
 * EXCEPT group membership service notices (e.g. "Jianlian Bot removed X")
 * which still need to reach the group service-message cleanup branch.
 * @param {unknown} msg
 * @returns {boolean}
 */
export function shouldIgnoreTelegramBotMessage(msg) {
  if (!msg || typeof msg !== "object") return true;
  const record = /** @type {{ from?: { is_bot?: unknown } }} */ (msg);
  if (record.from?.is_bot !== true) return false;
  return !isTelegramGroupServiceMessage(msg);
}
