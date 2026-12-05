import http from "node:http";
import { pathToFileURL } from "node:url";

import { createAiChatResponder, loadAiChatConfig } from "./ai-chat.mjs";
import {
  createTelegramApiClient,
  handleTelegramUpdate,
  parseAllowedChatIds,
  verifySharedSecret,
} from "./bot.mjs";

const MAX_BODY_BYTES = 1024 * 256;

/**
 * @param {http.IncomingMessage} req
 * @returns {Promise<Record<string, unknown> | null>}
 */
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    /** @type {Buffer[]} */
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error("BODY_TOO_LARGE"));
        req.destroy();
        return;
      }
      chunks.push(buf);
    });
    req.on("end", () => {
      if (chunks.length === 0) {
        resolve(null);
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        resolve(parsed && typeof parsed === "object" ? parsed : null);
      } catch {
        reject(new Error("INVALID_JSON"));
      }
    });
    req.on("error", reject);
  });
}

/**
 * @param {http.ServerResponse} res
 * @param {number} status
 * @param {Record<string, unknown>} payload
 */
function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(body);
}

/**
 * @param {Record<string, string | undefined>} [env]
 * @param {{ fetchImpl?: typeof fetch }} [options]
 */
export function createBotServer(env = process.env, options = {}) {
  const botToken = String(env.TELEGRAM_BOT_TOKEN ?? "").trim();
  const apiBaseUrl = String(env.TELEGRAM_API_BASE_URL ?? "https://api.telegram.org").trim();
  const defaultChatId = String(env.TELEGRAM_ADMIN_CHAT_ID ?? "").trim();
  const relaySecret = String(env.TELEGRAM_BOT_RELAY_SECRET ?? "").trim();
  const webhookSecret = String(env.TELEGRAM_WEBHOOK_SECRET ?? "").trim();
  const mode = String(env.TELEGRAM_BOT_MODE ?? "polling").trim().toLowerCase();
  const allowedChatIds = parseAllowedChatIds(env.TELEGRAM_ALLOWED_CHAT_IDS);

  const api = createTelegramApiClient({
    botToken,
    apiBaseUrl,
    fetchImpl: options.fetchImpl,
  });
  const aiConfig = loadAiChatConfig(env);
  const aiChat = createAiChatResponder(aiConfig, { fetchImpl: options.fetchImpl });

  let botUsername = String(env.TELEGRAM_BOT_USERNAME ?? "").trim().replace(/^@/, "");
  /** @type {number | null} */
  let botId = null;
  let pollingActive = false;
  let pollingOffset = 0;

  async function refreshBotIdentity() {
    if (!botToken) return;
    const me = await api.getMe();
    if (me.ok && me.result && typeof me.result === "object") {
      const rec = /** @type {Record<string, unknown>} */ (me.result);
      if (typeof rec.username === "string") botUsername = rec.username;
      if (typeof rec.id === "number") botId = rec.id;
    }
  }

  async function runPollingLoop() {
    if (!botToken || mode !== "polling") return;
    pollingActive = true;
    await refreshBotIdentity();
    console.log(`[Jianlian TG Bot] Polling started${botUsername ? ` as @${botUsername}` : ""}`);

    while (pollingActive) {
      const res = await api.getUpdates({
        offset: pollingOffset,
        timeout: 25,
        allowed_updates: ["message", "edited_message"],
      });
      if (!res.ok) {
        console.warn("[Jianlian TG Bot] getUpdates failed:", res.error ?? "unknown");
        await new Promise((r) => setTimeout(r, 3000));
        continue;
      }
      const updates = Array.isArray(res.result) ? res.result : [];
      for (const item of updates) {
        if (!item || typeof item !== "object") continue;
        const update = /** @type {Record<string, unknown>} */ (item);
        const updateId = typeof update.update_id === "number" ? update.update_id : null;
        if (updateId !== null && updateId >= pollingOffset) {
          pollingOffset = updateId + 1;
        }
        try {
          await handleTelegramUpdate({
            update,
            api,
            botUsername,
            botId,
            allowedChatIds,
            aiChat,
          });
        } catch (err) {
          console.warn("[Jianlian TG Bot] update handler failed:", err instanceof Error ? err.message : String(err));
        }
      }
    }
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");

    if (req.method === "GET" && url.pathname === "/health") {
      sendJson(res, 200, {
        ok: true,
        service: "jianlian-telegram-bot",
        mode,
        hasBotToken: Boolean(botToken),
        hasDefaultChatId: Boolean(defaultChatId),
        aiChatEnabled: aiConfig.enabled,
        aiProvider: aiConfig.provider,
        botUsername: botUsername || null,
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/notify") {
      const providedSecret = String(req.headers["x-telegram-relay-secret"] ?? "");
      if (!verifySharedSecret(providedSecret, relaySecret)) {
        sendJson(res, 401, { ok: false, error: "Unauthorized relay secret" });
        return;
      }
      let body = null;
      try {
        body = await readJsonBody(req);
      } catch (error) {
        const code = error instanceof Error && error.message === "BODY_TOO_LARGE" ? 413 : 400;
        sendJson(res, code, { ok: false, error: "Invalid request payload" });
        return;
      }
      const chatId = String(body?.chat_id ?? defaultChatId).trim();
      const text = String(body?.text ?? "").trim();
      const parseMode = body?.parse_mode === "MarkdownV2" ? "MarkdownV2" : "HTML";
      if (!chatId || !text) {
        sendJson(res, 400, { ok: false, error: "Missing chat_id or text" });
        return;
      }
      const sent = await api.sendMessage({
        chat_id: chatId,
        text,
        parse_mode: parseMode,
        disable_web_page_preview: body?.disable_web_page_preview !== false,
      });
      if (!sent.ok) {
        sendJson(res, 502, { ok: false, error: sent.error ?? "Telegram send failed" });
        return;
      }
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === "POST" && url.pathname === "/webhook") {
      const providedSecret = String(req.headers["x-telegram-bot-api-secret-token"] ?? "");
      if (!verifySharedSecret(providedSecret, webhookSecret)) {
        sendJson(res, 401, { ok: false, error: "Unauthorized webhook secret" });
        return;
      }
      let update = null;
      try {
        update = await readJsonBody(req);
      } catch {
        sendJson(res, 400, { ok: false, error: "Invalid webhook JSON" });
        return;
      }
      if (!update) {
        sendJson(res, 200, { ok: true, handled: false });
        return;
      }
      if (!botUsername && botToken) {
        await refreshBotIdentity().catch(() => undefined);
      }
      const result = await handleTelegramUpdate({
        update,
        api,
        botUsername,
        botId,
        allowedChatIds,
        aiChat,
      });
      sendJson(res, 200, { ok: true, ...result });
      return;
    }

    sendJson(res, 404, { ok: false, error: "Not found" });
  });

  return {
    server,
    startPolling: runPollingLoop,
    stopPolling: () => {
      pollingActive = false;
    },
    refreshBotIdentity,
  };
}

const isDirectMain =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectMain) {
  const port = Number(process.env.PORT ?? 8788);
  const host = String(process.env.HOST ?? "127.0.0.1");
  const botServer = createBotServer(process.env);
  botServer.server.listen(port, host, () => {
    console.log(`[Jianlian TG Bot] Listening on http://${host}:${port}`);
    void botServer.startPolling();
  });
}
