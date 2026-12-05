import { timingSafeEqual } from "node:crypto";

const DEFAULT_API_BASE = "https://api.telegram.org";

/**
 * Constant-time string secret comparison (fails closed when expected is empty).
 * @param {string} provided
 * @param {string} expected
 * @returns {boolean}
 */
export function verifySharedSecret(provided, expected) {
  const expectedClean = String(expected ?? "").trim();
  const providedClean = String(provided ?? "").trim();
  if (!expectedClean || !providedClean) return false;
  const a = Buffer.from(providedClean, "utf8");
  const b = Buffer.from(expectedClean, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Parses comma-separated allowed chat IDs from env.
 * @param {string | undefined} raw
 * @returns {Set<string>}
 */
export function parseAllowedChatIds(raw) {
  return new Set(
    String(raw ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
  );
}

/**
 * Determines whether a Telegram message should trigger a bot command or AI reply.
 *
 * @param {{
 *   text?: string;
 *   chatType?: string;
 *   botUsername?: string;
 *   replyToBot?: boolean;
 * }} input
 * @returns {{
 *   kind: "ignore" | "command" | "ai";
 *   command?: "start" | "help" | "chatid" | "clear";
 *   prompt?: string;
 * }}
 */
export function classifyIncomingMessage(input) {
  const rawText = String(input.text ?? "").trim();
  if (!rawText) return { kind: "ignore" };

  const botUsername = String(input.botUsername ?? "").trim().replace(/^@/, "").toLowerCase();
  const chatType = String(input.chatType ?? "private").toLowerCase();
  const isGroup = chatType === "group" || chatType === "supergroup";

  // Commands: /start, /help, /chatid, /clear, /ask (with optional @botUsername suffix)
  const cmdMatch = rawText.match(/^\/([a-zA-Z0-9_]+)(?:@([a-zA-Z0-9_]+))?(?:\s+([\s\S]*))?$/);
  if (cmdMatch) {
    const cmd = cmdMatch[1].toLowerCase();
    const targetBot = (cmdMatch[2] ?? "").toLowerCase();
    const rest = (cmdMatch[3] ?? "").trim();
    if (targetBot && botUsername && targetBot !== botUsername) {
      return { kind: "ignore" };
    }
    if (cmd === "start" || cmd === "help" || cmd === "chatid" || cmd === "clear") {
      return { kind: "command", command: cmd };
    }
    if (cmd === "ask" || cmd === "chat") {
      if (!rest) return { kind: "command", command: "help" };
      return { kind: "ai", prompt: rest };
    }
    return { kind: "ignore" };
  }

  // Group chat: only respond when explicitly @mentioned or replied to
  if (isGroup) {
    if (botUsername) {
      const mentionRegex = new RegExp(`@${botUsername}\\b`, "i");
      if (mentionRegex.test(rawText)) {
        const cleaned = rawText.replace(new RegExp(`@${botUsername}`, "ig"), "").trim();
        return cleaned ? { kind: "ai", prompt: cleaned } : { kind: "command", command: "help" };
      }
    }
    if (input.replyToBot) {
      return { kind: "ai", prompt: rawText };
    }
    return { kind: "ignore" };
  }

  // Direct private message to bot
  return { kind: "ai", prompt: rawText };
}

/**
 * Creates a lightweight Telegram Bot API client.
 * @param {{
 *   botToken: string;
 *   apiBaseUrl?: string;
 *   fetchImpl?: typeof fetch;
 *   timeoutMs?: number;
 * }} config
 */
export function createTelegramApiClient(config) {
  const botToken = String(config.botToken ?? "").trim();
  const apiBaseUrl = String(config.apiBaseUrl ?? DEFAULT_API_BASE).trim().replace(/\/+$/, "") || DEFAULT_API_BASE;
  const fetchImpl = config.fetchImpl ?? globalThis.fetch;
  const timeoutMs = Number.isFinite(Number(config.timeoutMs)) ? Math.max(1000, Number(config.timeoutMs)) : 10000;

  /**
   * @param {string} method
   * @param {Record<string, unknown>} [body]
   * @param {number} [overrideTimeoutMs]
   */
  async function call(method, body = {}, overrideTimeoutMs = timeoutMs) {
    if (!botToken) {
      return { ok: false, error: "TELEGRAM_BOT_TOKEN 未配置" };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), overrideTimeoutMs);
    try {
      const response = await fetchImpl(`${apiBaseUrl}/bot${botToken}/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const payload = /** @type {{ ok?: boolean; result?: unknown; description?: string } | null} */ (
        await response.json().catch(() => null)
      );
      if (!response.ok || payload?.ok === false) {
        const rawErr = payload?.description || `Telegram HTTP ${response.status}`;
        const safeErr = String(rawErr).replace(/bot\d+:[A-Za-z0-9_-]+/g, "bot<redacted>");
        return { ok: false, status: response.status, error: safeErr };
      }
      return { ok: true, result: payload?.result };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      return { ok: false, error: msg.replace(/bot\d+:[A-Za-z0-9_-]+/g, "bot<redacted>") };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    getMe: () => call("getMe"),
    /**
     * @param {{
     *   chat_id: string | number;
     *   text: string;
     *   parse_mode?: "HTML" | "MarkdownV2";
     *   disable_web_page_preview?: boolean;
     *   reply_to_message_id?: number;
     * }} params
     */
    sendMessage: (params) =>
      call("sendMessage", {
        disable_web_page_preview: true,
        ...params,
      }),
    /**
     * @param {{ offset?: number; timeout?: number; allowed_updates?: string[] }} params
     */
    getUpdates: (params) => call("getUpdates", params, ((params.timeout ?? 20) + 10) * 1000),
  };
}

/**
 * Handles a single Telegram Update object (works identically for webhook and long polling).
 *
 * @param {{
 *   update: Record<string, unknown>;
 *   api: ReturnType<typeof createTelegramApiClient>;
 *   botUsername: string;
 *   botId?: number | null;
 *   allowedChatIds: Set<string>;
 *   aiChat: {
 *     reply: (chatKey: string, prompt: string, senderName?: string) => Promise<{ ok: boolean; reply: string }>;
 *     clearHistory: (chatKey: string) => void;
 *   };
 * }} ctx
 */
export async function handleTelegramUpdate(ctx) {
  const msg = /** @type {Record<string, unknown> | undefined} */ (ctx.update.message ?? ctx.update.edited_message);
  if (!msg || typeof msg !== "object") return { handled: false, reason: "no_message" };

  const from = /** @type {Record<string, unknown> | undefined} */ (msg.from);
  if (from?.is_bot === true) return { handled: false, reason: "ignore_bot" };

  const chat = /** @type {Record<string, unknown> | undefined} */ (msg.chat);
  const chatId = chat?.id !== undefined && chat?.id !== null ? String(chat.id) : "";
  if (!chatId) return { handled: false, reason: "no_chat_id" };

  const chatType = typeof chat?.type === "string" ? chat.type : "private";
  const messageId = typeof msg.message_id === "number" ? msg.message_id : undefined;
  const text = typeof msg.text === "string" ? msg.text : "";
  const replyToMsg = /** @type {Record<string, unknown> | undefined} */ (msg.reply_to_message);
  const replyToFrom = /** @type {Record<string, unknown> | undefined} */ (replyToMsg?.from);
  const replyToBot = Boolean(
    replyToFrom?.is_bot &&
    ((ctx.botId && replyToFrom?.id === ctx.botId) ||
      (ctx.botUsername && String(replyToFrom?.username ?? "").toLowerCase() === ctx.botUsername.toLowerCase()))
  );

  const decision = classifyIncomingMessage({
    text,
    chatType,
    botUsername: ctx.botUsername,
    replyToBot,
  });

  if (decision.kind === "ignore") {
    return { handled: false, reason: "ignored" };
  }

  if (decision.kind === "command") {
    if (decision.command === "chatid") {
      const chatTitle = typeof chat?.title === "string" && chat.title.trim() ? ` (${escapeHtml(chat.title)})` : "";
      await ctx.api.sendMessage({
        chat_id: chatId,
        parse_mode: "HTML",
        reply_to_message_id: messageId,
        text: [
          `🆔 <b>当前会话 Chat ID</b>${chatTitle}`,
          `<code>${escapeHtml(chatId)}</code>`,
          `• 类型：${escapeHtml(chatType)}`,
          "可将上方 ID 粘贴到 Jianlian 后台「系统设置 → TG 机器人通知」或环境变量 <code>TELEGRAM_ADMIN_CHAT_ID</code>。",
        ].join("\n"),
      });
      return { handled: true, action: "chatid" };
    }

    if (decision.command === "clear") {
      ctx.aiChat.clearHistory(chatId);
      await ctx.api.sendMessage({
        chat_id: chatId,
        reply_to_message_id: messageId,
        text: "已清空本会话的 AI 对话上下文。",
      });
      return { handled: true, action: "clear" };
    }

    const botMention = ctx.botUsername ? `@${ctx.botUsername}` : "@机器人";
    await ctx.api.sendMessage({
      chat_id: chatId,
      parse_mode: "HTML",
      reply_to_message_id: messageId,
      text: [
        "🤖 <b>Jianlian Telegram 机器人使用说明</b>",
        "• <b>业务推送</b>：自动接收新订单、支付成功、库存不足、新工单、退款通知",
        "• <code>/chatid</code>：获取当前群组或个人 Chat ID",
        `• <code>/ask 问题</code> 或在群里 <code>${escapeHtml(botMention)} 问题</code>：调用已配置的 AI API 对话`,
        "• <code>/clear</code>：清空当前会话 AI 上下文",
      ].join("\n"),
    });
    return { handled: true, action: decision.command };
  }

  if (ctx.allowedChatIds.size > 0 && !ctx.allowedChatIds.has(chatId)) {
    return { handled: false, reason: "chat_not_allowed" };
  }

  const senderName =
    typeof from?.first_name === "string"
      ? [from.first_name, typeof from.last_name === "string" ? from.last_name : ""].filter(Boolean).join(" ")
      : typeof from?.username === "string"
        ? from.username
        : "";

  const aiResult = await ctx.aiChat.reply(chatId, decision.prompt ?? "", senderName);
  await ctx.api.sendMessage({
    chat_id: chatId,
    reply_to_message_id: messageId,
    text: aiResult.reply,
  });
  return { handled: true, action: "ai", ok: aiResult.ok };
}
