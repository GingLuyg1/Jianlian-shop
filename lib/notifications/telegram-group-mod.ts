import "server-only";

import {
  buildCaptchaCallbackData,
  generateJoinCaptcha,
  parseCaptchaCallbackData,
} from "@/lib/notifications/telegram-group-mod-core.mjs";
import { escapeTelegramHtml } from "@/lib/notifications/telegram-core.mjs";

const CAPTCHA_TIMEOUT_MS = 120_000; // 2 minutes
const DEFAULT_API_BASE = "https://api.telegram.org";

type PendingCaptcha = {
  chatId: string;
  userId: string;
  userName: string;
  answer: number;
  promptMessageId: number | null;
  expiresAt: number;
  timer: ReturnType<typeof setTimeout>;
};

const pendingCaptchas = new Map<string, PendingCaptcha>();

function captchaKey(chatId: string, userId: string) {
  return `${chatId}:${userId}`;
}

function getTelegramBaseConfig() {
  const token = String(process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  const apiBase = String(process.env.TELEGRAM_API_BASE_URL ?? DEFAULT_API_BASE).trim().replace(/\/+$/, "") || DEFAULT_API_BASE;
  return { token, apiBase };
}

export async function callTelegramBotMethod(method: string, body: Record<string, unknown>) {
  const { token, apiBase } = getTelegramBaseConfig();
  if (!token) return { ok: false, description: "Missing bot token" };
  try {
    const res = await fetch(`${apiBase}/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await res.json().catch(() => null)) as { ok?: boolean; result?: unknown; description?: string } | null;
    return data ?? { ok: false, description: `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, description: err instanceof Error ? err.message : "Network error" };
  }
}

export async function isTelegramGroupAdmin(chatId: string, userId: string): Promise<boolean> {
  const res = await callTelegramBotMethod("getChatMember", {
    chat_id: chatId,
    user_id: Number(userId),
  });
  if (!res.ok || !res.result || typeof res.result !== "object") return false;
  const status = String((res.result as { status?: unknown }).status ?? "");
  return status === "creator" || status === "administrator";
}

export async function deleteTelegramMessageSafe(chatId: string, messageId?: number | null) {
  if (!messageId) return;
  await callTelegramBotMethod("deleteMessage", {
    chat_id: chatId,
    message_id: messageId,
  }).catch(() => undefined);
}

const MUTED_PERMISSIONS = {
  can_send_messages: false,
  can_send_audios: false,
  can_send_documents: false,
  can_send_photos: false,
  can_send_videos: false,
  can_send_video_notes: false,
  can_send_voice_notes: false,
  can_send_polls: false,
  can_send_other_messages: false,
  can_add_web_page_previews: false,
};

const NORMAL_MEMBER_PERMISSIONS = {
  can_send_messages: true,
  can_send_audios: true,
  can_send_documents: true,
  can_send_photos: true,
  can_send_videos: true,
  can_send_video_notes: true,
  can_send_voice_notes: true,
  can_send_polls: false,
  can_send_other_messages: true,
  can_add_web_page_previews: false,
};

export async function handleNewGroupMembers(params: {
  chatId: string;
  joinMessageId?: number;
  members: Array<{ id?: number | string; is_bot?: boolean; first_name?: string; last_name?: string; username?: string }>;
}) {
  // Clean up noisy Telegram system "X joined the group" notice
  await deleteTelegramMessageSafe(params.chatId, params.joinMessageId);

  for (const member of params.members) {
    if (member.is_bot) continue;
    const userId = member.id !== undefined && member.id !== null ? String(member.id) : "";
    if (!userId) continue;

    const userName =
      [member.first_name, member.last_name].filter(Boolean).join(" ").trim() ||
      (member.username ? `@${member.username}` : `用户${userId.slice(-4)}`);

    // 1. Immediately mute new member until they pass verification
    await callTelegramBotMethod("restrictChatMember", {
      chat_id: params.chatId,
      user_id: Number(userId),
      permissions: MUTED_PERMISSIONS,
    });

    const challenge = generateJoinCaptcha();
    const key = captchaKey(params.chatId, userId);
    const existing = pendingCaptchas.get(key);
    if (existing) {
      clearTimeout(existing.timer);
      void deleteTelegramMessageSafe(params.chatId, existing.promptMessageId);
      pendingCaptchas.delete(key);
    }

    const sent = await callTelegramBotMethod("sendMessage", {
      chat_id: params.chatId,
      parse_mode: "HTML",
      text: [
        `👋 欢迎 <a href="tg://user?id=${escapeTelegramHtml(userId)}">${escapeTelegramHtml(userName)}</a> 加入本群！`,
        `🛡 为防广告机器人，请在 <b>2 分钟内</b> 点击下方正确答案解除禁言：`,
        `👉 <b>${escapeTelegramHtml(challenge.question)}</b>`,
      ].join("\n"),
      reply_markup: {
        inline_keyboard: [
          challenge.options.map((opt) => ({
            text: String(opt),
            callback_data: buildCaptchaCallbackData(userId, opt),
          })),
        ],
      },
    });

    const promptMessageId =
      sent.ok && sent.result && typeof sent.result === "object"
        ? Number((sent.result as { message_id?: unknown }).message_id) || null
        : null;

    const timer = setTimeout(() => {
      const current = pendingCaptchas.get(key);
      if (!current) return;
      pendingCaptchas.delete(key);
      void deleteTelegramMessageSafe(current.chatId, current.promptMessageId);
      // Kick unverified user and immediately unban so real humans can rejoin later
      void callTelegramBotMethod("banChatMember", {
        chat_id: current.chatId,
        user_id: Number(current.userId),
      }).then(() =>
        callTelegramBotMethod("unbanChatMember", {
          chat_id: current.chatId,
          user_id: Number(current.userId),
          only_if_banned: true,
        })
      );
    }, CAPTCHA_TIMEOUT_MS);

    pendingCaptchas.set(key, {
      chatId: params.chatId,
      userId,
      userName,
      answer: challenge.answer,
      promptMessageId,
      expiresAt: Date.now() + CAPTCHA_TIMEOUT_MS,
      timer,
    });
  }
}

export async function handleJoinCaptchaCallback(params: {
  callbackQueryId: string;
  chatId: string;
  fromUserId: string;
  messageId?: number;
  data?: string;
}): Promise<{ handled: boolean; result: string }> {
  const parsed = parseCaptchaCallbackData(params.data);
  if (!parsed) return { handled: false, result: "not_captcha" };

  if (parsed.userId !== params.fromUserId) {
    await callTelegramBotMethod("answerCallbackQuery", {
      callback_query_id: params.callbackQueryId,
      text: "这不是你的入群验证按钮哦～",
      show_alert: false,
    });
    return { handled: true, result: "wrong_user" };
  }

  const key = captchaKey(params.chatId, parsed.userId);
  const entry = pendingCaptchas.get(key);
  if (!entry) {
    await callTelegramBotMethod("answerCallbackQuery", {
      callback_query_id: params.callbackQueryId,
      text: "该验证已失效或已完成。",
      show_alert: false,
    });
    void deleteTelegramMessageSafe(params.chatId, params.messageId);
    return { handled: true, result: "expired" };
  }

  if (parsed.choice === entry.answer) {
    clearTimeout(entry.timer);
    pendingCaptchas.delete(key);
    await callTelegramBotMethod("restrictChatMember", {
      chat_id: params.chatId,
      user_id: Number(parsed.userId),
      permissions: NORMAL_MEMBER_PERMISSIONS,
    });
    await callTelegramBotMethod("answerCallbackQuery", {
      callback_query_id: params.callbackQueryId,
      text: "✅ 验证通过！已解除禁言，欢迎交流！",
      show_alert: false,
    });
    void deleteTelegramMessageSafe(params.chatId, entry.promptMessageId ?? params.messageId);
    return { handled: true, result: "passed" };
  }

  // Wrong answer -> kick (and unban so they can rejoin if human) & clean up prompt
  clearTimeout(entry.timer);
  pendingCaptchas.delete(key);
  await callTelegramBotMethod("answerCallbackQuery", {
    callback_query_id: params.callbackQueryId,
    text: "❌ 回答错误，已移出群组（可重新申请加群再试）。",
    show_alert: true,
  });
  void deleteTelegramMessageSafe(params.chatId, entry.promptMessageId ?? params.messageId);
  await callTelegramBotMethod("banChatMember", {
    chat_id: params.chatId,
    user_id: Number(parsed.userId),
  });
  await callTelegramBotMethod("unbanChatMember", {
    chat_id: params.chatId,
    user_id: Number(parsed.userId),
    only_if_banned: true,
  });
  return { handled: true, result: "failed_kicked" };
}

export async function executeGroupAdminModAction(params: {
  chatId: string;
  commandMessageId?: number;
  targetMessageId?: number;
  targetUserId: string;
  targetUserName: string;
  action: "dban" | "dmute" | "dwarn";
  reason?: string;
}) {
  // Always delete both the spam message and the admin command message to keep the group clean
  void deleteTelegramMessageSafe(params.chatId, params.targetMessageId);
  void deleteTelegramMessageSafe(params.chatId, params.commandMessageId);

  const reasonSuffix = params.reason ? `（原因：${escapeTelegramHtml(params.reason)}）` : "";

  if (params.action === "dban") {
    await callTelegramBotMethod("banChatMember", {
      chat_id: params.chatId,
      user_id: Number(params.targetUserId),
    });
    const notice = await callTelegramBotMethod("sendMessage", {
      chat_id: params.chatId,
      parse_mode: "HTML",
      text: `🚫 已封禁用户 <b>${escapeTelegramHtml(params.targetUserName)}</b> 并删除其消息${reasonSuffix}。`,
    });
    const mid = notice.ok && notice.result && typeof notice.result === "object"
      ? Number((notice.result as { message_id?: unknown }).message_id) || null
      : null;
    if (mid) setTimeout(() => void deleteTelegramMessageSafe(params.chatId, mid), 15_000);
    return;
  }

  if (params.action === "dmute") {
    const untilDate = Math.floor(Date.now() / 1000) + 24 * 3600;
    await callTelegramBotMethod("restrictChatMember", {
      chat_id: params.chatId,
      user_id: Number(params.targetUserId),
      permissions: MUTED_PERMISSIONS,
      until_date: untilDate,
    });
    const notice = await callTelegramBotMethod("sendMessage", {
      chat_id: params.chatId,
      parse_mode: "HTML",
      text: `🔇 已禁言 <b>${escapeTelegramHtml(params.targetUserName)}</b> 24 小时并删除其消息${reasonSuffix}。`,
    });
    const mid = notice.ok && notice.result && typeof notice.result === "object"
      ? Number((notice.result as { message_id?: unknown }).message_id) || null
      : null;
    if (mid) setTimeout(() => void deleteTelegramMessageSafe(params.chatId, mid), 15_000);
    return;
  }

  const notice = await callTelegramBotMethod("sendMessage", {
    chat_id: params.chatId,
    parse_mode: "HTML",
    text: `⚠️ 已删除 <a href="tg://user?id=${escapeTelegramHtml(params.targetUserId)}">${escapeTelegramHtml(params.targetUserName)}</a> 的违规消息并予以警告${reasonSuffix}，请遵守群规。`,
  });
  const mid = notice.ok && notice.result && typeof notice.result === "object"
    ? Number((notice.result as { message_id?: unknown }).message_id) || null
    : null;
  if (mid) setTimeout(() => void deleteTelegramMessageSafe(params.chatId, mid), 20_000);
}
