import test from "node:test";
import assert from "node:assert/strict";

import { createAiChatResponder, loadAiChatConfig } from "../src/ai-chat.mjs";
import {
  classifyIncomingMessage,
  createTelegramApiClient,
  handleTelegramUpdate,
  verifySharedSecret,
} from "../src/bot.mjs";
import { createBotServer } from "../src/server.mjs";

test("verifySharedSecret fails closed when empty and matches constant-time", () => {
  assert.equal(verifySharedSecret("", ""), false);
  assert.equal(verifySharedSecret("abc", ""), false);
  assert.equal(verifySharedSecret("abc", "abd"), false);
  assert.equal(verifySharedSecret("secret-123", "secret-123"), true);
});

test("classifyIncomingMessage respects group mention/reply/ask boundaries", () => {
  assert.deepEqual(
    classifyIncomingMessage({ text: "大家好", chatType: "supergroup", botUsername: "jianlian_bot" }),
    { kind: "ignore" }
  );
  assert.deepEqual(
    classifyIncomingMessage({ text: "@jianlian_bot 帮我查一下", chatType: "supergroup", botUsername: "jianlian_bot" }),
    { kind: "ai", prompt: "帮我查一下" }
  );
  assert.deepEqual(
    classifyIncomingMessage({ text: "/ask 今天天气", chatType: "supergroup", botUsername: "jianlian_bot" }),
    { kind: "ai", prompt: "今天天气" }
  );
  assert.deepEqual(
    classifyIncomingMessage({ text: "/chatid@jianlian_bot", chatType: "supergroup", botUsername: "jianlian_bot" }),
    { kind: "command", command: "chatid" }
  );
  assert.deepEqual(
    classifyIncomingMessage({ text: "/chatid@other_bot", chatType: "supergroup", botUsername: "jianlian_bot" }),
    { kind: "ignore" }
  );
  assert.deepEqual(
    classifyIncomingMessage({ text: "继续解释一下", chatType: "supergroup", botUsername: "jianlian_bot", replyToBot: true }),
    { kind: "ai", prompt: "继续解释一下" }
  );
  assert.deepEqual(
    classifyIncomingMessage({ text: "私聊直接问", chatType: "private", botUsername: "jianlian_bot" }),
    { kind: "ai", prompt: "私聊直接问" }
  );
});

test("handleTelegramUpdate replies with chat_id for /chatid and calls AI chat on @mention", async () => {
  /** @type {Array<{ url: string; body: Record<string, unknown> }>} */
  const calls = [];
  /** @type {typeof fetch} */
  const mockFetch = async (url, init) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    calls.push({ url: String(url), body });
    if (String(url).includes("/chat/completions")) {
      return new Response(
        JSON.stringify({ choices: [{ message: { content: "这是来自 AI 的群聊回复" } }] }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  const api = createTelegramApiClient({ botToken: "12345:TEST_TOKEN", fetchImpl: mockFetch });
  const aiConfig = loadAiChatConfig({
    AI_CHAT_ENABLED: "true",
    AI_PROVIDER: "openai",
    AI_API_KEY: "test-key",
    AI_COOLDOWN_MS: "0",
  });
  const aiChat = createAiChatResponder(aiConfig, { fetchImpl: mockFetch });

  const chatIdResult = await handleTelegramUpdate({
    update: {
      message: {
        message_id: 10,
        text: "/chatid",
        chat: { id: -10099887766, type: "supergroup", title: "Jianlian 运维群" },
        from: { id: 42, is_bot: false, first_name: "Admin" },
      },
    },
    api,
    botUsername: "jianlian_bot",
    allowedChatIds: new Set(),
    aiChat,
  });

  assert.equal(chatIdResult.handled, true);
  assert.equal(chatIdResult.action, "chatid");
  assert.match(String(calls[0].body.text), /-10099887766/);

  const aiResult = await handleTelegramUpdate({
    update: {
      message: {
        message_id: 11,
        text: "@jianlian_bot 你好",
        chat: { id: -10099887766, type: "supergroup", title: "Jianlian 运维群" },
        from: { id: 42, is_bot: false, first_name: "Admin" },
      },
    },
    api,
    botUsername: "jianlian_bot",
    allowedChatIds: new Set(["-10099887766"]),
    aiChat,
  });

  assert.equal(aiResult.handled, true);
  assert.equal(aiResult.action, "ai");
  assert.equal(calls.length, 3);
  assert.equal(calls[2].body.text, "这是来自 AI 的群聊回复");
});

test("HTTP server protects /notify with relay secret and forwards message", async () => {
  /** @type {Array<Record<string, unknown>>} */
  const telegramCalls = [];
  /** @type {typeof fetch} */
  const mockFetch = async (_url, init) => {
    telegramCalls.push(JSON.parse(String(init?.body ?? "{}")));
    return new Response(JSON.stringify({ ok: true, result: { message_id: 99 } }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  const botServer = createBotServer(
    {
      TELEGRAM_BOT_TOKEN: "12345:TEST_TOKEN",
      TELEGRAM_ADMIN_CHAT_ID: "-100111222333",
      TELEGRAM_BOT_RELAY_SECRET: "relay-secret-xyz",
      TELEGRAM_BOT_MODE: "notify_only",
    },
    { fetchImpl: mockFetch }
  );

  await new Promise((resolve) => botServer.server.listen(0, "127.0.0.1", resolve));
  const address = botServer.server.address();
  assert.ok(address && typeof address === "object");
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const unauthorized = await fetch(`${baseUrl}/notify`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-telegram-relay-secret": "wrong" },
      body: JSON.stringify({ text: "hello" }),
    });
    assert.equal(unauthorized.status, 401);

    const authorized = await fetch(`${baseUrl}/notify`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-telegram-relay-secret": "relay-secret-xyz" },
      body: JSON.stringify({ text: "<b>新订单</b>", parse_mode: "HTML" }),
    });
    assert.equal(authorized.status, 200);
    assert.equal(telegramCalls.length, 1);
    assert.equal(telegramCalls[0].chat_id, "-100111222333");
    assert.equal(telegramCalls[0].text, "<b>新订单</b>");
  } finally {
    botServer.server.close();
  }
});
