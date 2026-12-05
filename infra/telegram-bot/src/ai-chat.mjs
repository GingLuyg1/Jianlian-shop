/**
 * Pluggable LLM chat adapter for Telegram group/private chat.
 * Supports:
 *   1. OpenAI-compatible Chat Completions API (OpenAI, DeepSeek, OpenRouter, OneAPI/NewAPI, etc.)
 *   2. Google Gemini generateContent REST API
 */

/**
 * @typedef {{ role: "user" | "assistant"; content: string }} ChatTurn
 */

/**
 * @typedef {{
 *   enabled: boolean;
 *   provider: "openai" | "gemini";
 *   apiBaseUrl: string;
 *   apiKey: string;
 *   model: string;
 *   geminiApiKey: string;
 *   geminiModel: string;
 *   systemPrompt: string;
 *   cooldownMs: number;
 *   maxHistoryTurns: number;
 *   timeoutMs: number;
 * }} AiChatConfig
 */

const DEFAULT_SYSTEM_PROMPT = "你是 Jianlian Shop 的 Telegram 群助理，请用简洁、清晰、准确的中文回答问题。";

/**
 * @param {Record<string, string | undefined>} env
 * @returns {AiChatConfig}
 */
export function loadAiChatConfig(env = process.env) {
  const providerRaw = String(env.AI_PROVIDER ?? "openai").trim().toLowerCase();
  const provider = providerRaw === "gemini" ? "gemini" : "openai";
  const cooldownRaw = Number(env.AI_COOLDOWN_MS ?? 3000);
  const historyRaw = Number(env.AI_MAX_HISTORY_TURNS ?? 6);
  const timeoutRaw = Number(env.AI_TIMEOUT_MS ?? 25000);

  return {
    enabled: String(env.AI_CHAT_ENABLED ?? "false").trim().toLowerCase() === "true",
    provider,
    apiBaseUrl: String(env.AI_API_BASE_URL ?? "https://api.openai.com/v1").trim().replace(/\/+$/, ""),
    apiKey: String(env.AI_API_KEY ?? "").trim(),
    model: String(env.AI_MODEL ?? "gpt-4o-mini").trim() || "gpt-4o-mini",
    geminiApiKey: String(env.GEMINI_API_KEY ?? "").trim(),
    geminiModel: String(env.GEMINI_MODEL ?? "gemini-2.5-flash").trim() || "gemini-2.5-flash",
    systemPrompt: String(env.AI_SYSTEM_PROMPT ?? DEFAULT_SYSTEM_PROMPT).trim() || DEFAULT_SYSTEM_PROMPT,
    cooldownMs: Number.isFinite(cooldownRaw) ? Math.max(0, Math.floor(cooldownRaw)) : 3000,
    maxHistoryTurns: Number.isFinite(historyRaw) ? Math.min(20, Math.max(0, Math.floor(historyRaw))) : 6,
    timeoutMs: Number.isFinite(timeoutRaw) ? Math.max(3000, Math.floor(timeoutRaw)) : 25000,
  };
}

/**
 * @param {AiChatConfig} config
 * @returns {{ ready: boolean; reason?: string }}
 */
export function checkAiChatReadiness(config) {
  if (!config.enabled) {
    return { ready: false, reason: "AI 群聊未开启（请设置 AI_CHAT_ENABLED=true）" };
  }
  if (config.provider === "gemini") {
    if (!config.geminiApiKey) {
      return { ready: false, reason: "未配置 GEMINI_API_KEY" };
    }
    return { ready: true };
  }
  if (!config.apiKey) {
    return { ready: false, reason: "未配置 AI_API_KEY" };
  }
  return { ready: true };
}

/**
 * Creates a stateful AI chat responder with bounded per-chat history and cooldown protection.
 * @param {AiChatConfig} config
 * @param {{ fetchImpl?: typeof fetch }} [options]
 */
export function createAiChatResponder(config, options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  /** @type {Map<string, ChatTurn[]>} */
  const histories = new Map();
  /** @type {Map<string, number>} */
  const lastReplyAt = new Map();

  /**
   * @param {string} chatKey
   */
  function clearHistory(chatKey) {
    histories.delete(chatKey);
  }

  /**
   * @param {string} chatKey
   * @param {string} prompt
   * @param {string} [senderName]
   * @returns {Promise<{ ok: boolean; reply: string; rateLimited?: boolean }>}
   */
  async function reply(chatKey, prompt, senderName = "") {
    const readiness = checkAiChatReadiness(config);
    if (!readiness.ready) {
      return { ok: false, reply: readiness.reason || "AI 聊天未配置" };
    }

    const now = Date.now();
    const prev = lastReplyAt.get(chatKey) ?? 0;
    if (config.cooldownMs > 0 && now - prev < config.cooldownMs) {
      return { ok: false, rateLimited: true, reply: "请求太频繁啦，请稍等几秒再问。" };
    }
    lastReplyAt.set(chatKey, now);

    const history = histories.get(chatKey) ?? [];
    const userMessage = senderName ? `[${senderName}]: ${prompt}` : prompt;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs);

    try {
      let answer = "";
      if (config.provider === "gemini") {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.geminiModel)}:generateContent`;
        const contents = [
          ...history.map((turn) => ({
            role: turn.role === "assistant" ? "model" : "user",
            parts: [{ text: turn.content }],
          })),
          { role: "user", parts: [{ text: userMessage }] },
        ];
        const response = await fetchImpl(endpoint, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-goog-api-key": config.geminiApiKey,
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: config.systemPrompt }] },
            contents,
          }),
          signal: controller.signal,
        });
        const payload = /** @type {{ candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>; error?: { message?: string } } | null} */ (
          await response.json().catch(() => null)
        );
        if (!response.ok) {
          return { ok: false, reply: `AI 接口调用失败（HTTP ${response.status}）` };
        }
        answer = (payload?.candidates?.[0]?.content?.parts ?? [])
          .map((part) => String(part.text ?? ""))
          .join("")
          .trim();
      } else {
        const endpoint = `${config.apiBaseUrl}/chat/completions`;
        const messages = [
          { role: "system", content: config.systemPrompt },
          ...history.map((turn) => ({ role: turn.role, content: turn.content })),
          { role: "user", content: userMessage },
        ];
        const response = await fetchImpl(endpoint, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${config.apiKey}`,
          },
          body: JSON.stringify({
            model: config.model,
            messages,
          }),
          signal: controller.signal,
        });
        const payload = /** @type {{ choices?: Array<{ message?: { content?: string } }>; error?: { message?: string } } | null} */ (
          await response.json().catch(() => null)
        );
        if (!response.ok) {
          return { ok: false, reply: `AI 接口调用失败（HTTP ${response.status}）` };
        }
        answer = String(payload?.choices?.[0]?.message?.content ?? "").trim();
      }

      if (!answer) {
        return { ok: false, reply: "AI 暂时没有返回内容，请换个说法再试。" };
      }

      if (config.maxHistoryTurns > 0) {
        const nextHistory = [
          ...history,
          { role: /** @type {const} */ ("user"), content: userMessage },
          { role: /** @type {const} */ ("assistant"), content: answer },
        ].slice(-(config.maxHistoryTurns * 2));
        histories.set(chatKey, nextHistory);
      }

      return { ok: true, reply: answer.slice(0, 3800) };
    } catch {
      return { ok: false, reply: "AI 接口连接超时或网络异常，请稍后再试。" };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    reply,
    clearHistory,
  };
}
