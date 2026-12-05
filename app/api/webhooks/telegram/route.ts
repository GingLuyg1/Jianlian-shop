import { NextResponse } from "next/server";

import {
  clearAdminAiHistory,
  getResolvedTelegramAiConfig,
  loadTelegramAiAndModSettings,
  maybeReplyGroupCustomerSupportAi,
  replyAdminPrivateAi,
} from "@/lib/notifications/telegram-ai";
import {
  isClearAiHistoryCommand,
  matchFixedKeywordReply,
} from "@/lib/notifications/telegram-ai-core.mjs";
import {
  buildTelegramMenuHtml,
  exportTelegramAiLogsToAdmin,
  queryAiQuotaForTelegram,
  queryAllSupplierBalancesForTelegram,
  queryPendingTicketsForTelegram,
  queryTodaySummaryForTelegram,
  queryUsdtStatusForTelegram,
} from "@/lib/notifications/telegram-bot-ops";
import {
  buildRetryInlineKeyboard,
  buildTelegramControlPanelPayload,
  cancelPendingRetryConfirmation,
  prepareRetryOrderConfirmationForTelegram,
  queryOrderDetailForTelegram,
  runSiteAnomalyCheckForTelegram,
  safeRetryOrderDeliveryFromTelegram,
  toggleTelegramBooleanSetting,
} from "@/lib/notifications/telegram-ops-monitor";
import {
  callTelegramBotMethod,
  deleteTelegramMessageSafe,
  executeGroupAdminModAction,
  handleJoinCaptchaCallback,
  handleNewGroupMembers,
  isTelegramGroupAdmin,
} from "@/lib/notifications/telegram-group-mod";
import {
  detectGroupSpam,
  isCallAdminMessage,
  parseAdminModCommand,
  parseControlToggleCallbackData,
  parseRetryCancelCallbackData,
  parseRetryConfirmCallbackData,
  parseRetryDeliveryCallbackData,
} from "@/lib/notifications/telegram-group-mod-core.mjs";
import {
  getAuthorizedTelegramAdminIds,
  sendTelegramDirectReply,
} from "@/lib/notifications/telegram";
import { escapeTelegramHtml, truncateTelegramText } from "@/lib/notifications/telegram-core.mjs";
import {
  isAuthorizedTelegramAdmin,
  parseAdminTelegramCommand,
  TELEGRAM_ADMIN_KEYBOARD,
  verifyTelegramWebhookSecret,
} from "@/lib/notifications/telegram-webhook-core.mjs";
import { checkRateLimit, getRequestSourceKey, readBoundedJsonBody } from "@/lib/security/rate-limit";
import { adminReplyServerTicket, adminUpdateServerTicket } from "@/lib/tickets/server";

const FIXED_REPLY_COOLDOWN_MS = 60_000;
const SECURITY_ALERT_COOLDOWN_MS = 10 * 60_000;
const fixedReplyCooldowns = new Map<string, number>();
const securityAlertCooldowns = new Map<string, number>();

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type TelegramUser = {
  id?: number | string;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
};

type TelegramUpdateMessage = {
  message_id?: number;
  text?: string;
  caption?: string;
  chat?: { id?: number | string; type?: string; title?: string };
  from?: TelegramUser;
  new_chat_members?: TelegramUser[];
  left_chat_member?: TelegramUser;
  reply_to_message?: {
    message_id?: number;
    text?: string;
    caption?: string;
    from?: TelegramUser;
  };
};

type TelegramCallbackQuery = {
  id?: string;
  from?: TelegramUser;
  data?: string;
  message?: {
    message_id?: number;
    chat?: { id?: number | string; type?: string };
  };
};

function displayTelegramUserName(user?: TelegramUser): string {
  if (!user) return "群友";
  const full = [user.first_name, user.last_name].filter(Boolean).join(" ").trim();
  if (full) return full;
  if (user.username) return `@${user.username}`;
  return user.id ? `用户${String(user.id).slice(-4)}` : "群友";
}

export async function POST(request: Request) {
  const expectedSecret = String(process.env.TELEGRAM_WEBHOOK_SECRET ?? "").trim();
  if (!expectedSecret) {
    return NextResponse.json({ ok: false, error: "Webhook secret not configured" }, { status: 503 });
  }

  const providedSecret = request.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (!verifyTelegramWebhookSecret(providedSecret, expectedSecret)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const rateLimit = checkRateLimit("payment_callback", `telegram_webhook:${getRequestSourceKey(request)}`);
  if (!rateLimit.allowed) return rateLimit.response!;

  const parsed = await readBoundedJsonBody<{
    message?: TelegramUpdateMessage;
    edited_message?: TelegramUpdateMessage;
    callback_query?: TelegramCallbackQuery;
  }>(request, 256 * 1024);
  if (!parsed.ok) return parsed.response;

  // Branch 0: Inline keyboard button clicks (admin controls, safe order retry, join verification captcha)
  const cb = parsed.data?.callback_query;
  if (cb && typeof cb === "object" && cb.id && cb.from?.id !== undefined) {
    const cbChatId = cb.message?.chat?.id !== undefined ? String(cb.message.chat.id) : "";
    const cbChatType = typeof cb.message?.chat?.type === "string" ? cb.message.chat.type : "";
    const cbFromId = String(cb.from.id);

    // 0a. Admin mobile control panel toggle (`tgctl:<settingKey>`)
    const toggleCb = parseControlToggleCallbackData(cb.data);
    if (toggleCb) {
      const allowedAdminIds = await getAuthorizedTelegramAdminIds();
      if (!isAuthorizedTelegramAdmin({ chatType: cbChatType, chatId: cbChatId, fromId: cbFromId, allowedAdminIds })) {
        await callTelegramBotMethod("answerCallbackQuery", {
          callback_query_id: String(cb.id),
          text: "仅限管理员私聊操作",
          show_alert: true,
        });
        return NextResponse.json({ ok: true, handled: "tgctl_denied" });
      }
      const toggled = await toggleTelegramBooleanSetting(toggleCb.settingKey);
      await callTelegramBotMethod("answerCallbackQuery", {
        callback_query_id: String(cb.id),
        text: toggled.ok
          ? `${toggled.label} 已${toggled.nextValue ? "开启 ✅" : "关闭 ⭕"}`
          : (toggled.error || "切换失败"),
        show_alert: false,
      });
      if (toggled.ok && cb.message?.message_id) {
        const refreshed = await buildTelegramControlPanelPayload(true);
        await callTelegramBotMethod("editMessageText", {
          chat_id: cbChatId,
          message_id: cb.message.message_id,
          parse_mode: "HTML",
          text: refreshed.html,
          reply_markup: refreshed.replyMarkup,
        });
      }
      return NextResponse.json({ ok: true, handled: "tgctl_toggled", key: toggleCb.settingKey });
    }

    // 0b. Admin safe retry delivery Step 1 -> opens 60s two-step confirmation card (never delivers on first tap!)
    const retryCb = parseRetryDeliveryCallbackData(cb.data);
    if (retryCb) {
      const allowedAdminIds = await getAuthorizedTelegramAdminIds();
      if (!isAuthorizedTelegramAdmin({ chatType: cbChatType, chatId: cbChatId, fromId: cbFromId, allowedAdminIds })) {
        await callTelegramBotMethod("answerCallbackQuery", {
          callback_query_id: String(cb.id),
          text: "仅限管理员私聊操作",
          show_alert: true,
        });
        return NextResponse.json({ ok: true, handled: "tgretry_denied" });
      }
      await callTelegramBotMethod("answerCallbackQuery", {
        callback_query_id: String(cb.id),
        text: "正在进行安全预检...",
        show_alert: false,
      });
      const confirmCard = await prepareRetryOrderConfirmationForTelegram(retryCb.orderId);
      await sendTelegramDirectReply({
        chatId: cbChatId,
        html: confirmCard.html,
        replyMarkup: confirmCard.replyMarkup ?? TELEGRAM_ADMIN_KEYBOARD,
      });
      return NextResponse.json({ ok: true, handled: "tgretry_confirm_prompted", precheckOk: confirmCard.ok });
    }

    // 0c. Admin safe retry delivery Step 2 -> executes only with valid single-use 60s nonce
    const retryOkCb = parseRetryConfirmCallbackData(cb.data);
    if (retryOkCb) {
      const allowedAdminIds = await getAuthorizedTelegramAdminIds();
      if (!isAuthorizedTelegramAdmin({ chatType: cbChatType, chatId: cbChatId, fromId: cbFromId, allowedAdminIds })) {
        await callTelegramBotMethod("answerCallbackQuery", {
          callback_query_id: String(cb.id),
          text: "仅限管理员私聊操作",
          show_alert: true,
        });
        return NextResponse.json({ ok: true, handled: "tgretry_ok_denied" });
      }
      await callTelegramBotMethod("answerCallbackQuery", {
        callback_query_id: String(cb.id),
        text: "正在严格复核并执行发货...",
        show_alert: false,
      });
      const retryResult = await safeRetryOrderDeliveryFromTelegram(retryOkCb.orderId, {
        nonce: retryOkCb.nonce,
        adminTelegramId: cbFromId,
      });
      if (cb.message?.message_id) {
        await callTelegramBotMethod("editMessageText", {
          chat_id: cbChatId,
          message_id: cb.message.message_id,
          parse_mode: "HTML",
          text: escapeTelegramHtml(retryResult.message),
        });
      } else {
        await sendTelegramDirectReply({
          chatId: cbChatId,
          replyMarkup: TELEGRAM_ADMIN_KEYBOARD,
          html: escapeTelegramHtml(retryResult.message),
        });
      }
      return NextResponse.json({ ok: true, handled: "tgretry_executed", retryOk: retryResult.ok });
    }

    // 0d. Admin safe retry delivery Cancel button
    const retryNoCb = parseRetryCancelCallbackData(cb.data);
    if (retryNoCb) {
      const allowedAdminIds = await getAuthorizedTelegramAdminIds();
      if (!isAuthorizedTelegramAdmin({ chatType: cbChatType, chatId: cbChatId, fromId: cbFromId, allowedAdminIds })) {
        await callTelegramBotMethod("answerCallbackQuery", {
          callback_query_id: String(cb.id),
          text: "仅限管理员私聊操作",
          show_alert: true,
        });
        return NextResponse.json({ ok: true, handled: "tgretry_no_denied" });
      }
      cancelPendingRetryConfirmation(retryNoCb.orderId);
      await callTelegramBotMethod("answerCallbackQuery", {
        callback_query_id: String(cb.id),
        text: "已取消本次重试发货",
        show_alert: false,
      });
      if (cb.message?.message_id) {
        await callTelegramBotMethod("editMessageText", {
          chat_id: cbChatId,
          message_id: cb.message.message_id,
          parse_mode: "HTML",
          text: "❎ 已取消本次重试自动发货操作。",
        });
      }
      return NextResponse.json({ ok: true, handled: "tgretry_cancelled" });
    }

    // 0e. Group join verification captcha
    const cbResult = await handleJoinCaptchaCallback({
      callbackQueryId: String(cb.id),
      chatId: cbChatId,
      fromUserId: cbFromId,
      messageId: cb.message?.message_id,
      data: cb.data,
    });
    return NextResponse.json({ ok: true, handled: cbResult.handled ? `captcha_${cbResult.result}` : "cb_ignored" });
  }

  const msg = parsed.data?.message;
  if (!msg || typeof msg !== "object" || msg.from?.is_bot === true) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const chatId = msg.chat?.id !== undefined && msg.chat?.id !== null ? String(msg.chat.id) : "";
  const fromId = msg.from?.id !== undefined && msg.from?.id !== null ? String(msg.from.id) : "";
  const chatType = typeof msg.chat?.type === "string" ? msg.chat.type : "";
  const messageId = typeof msg.message_id === "number" ? msg.message_id : undefined;
  const text = typeof msg.text === "string" ? msg.text : typeof msg.caption === "string" ? msg.caption : "";

  const allowedAdminIds = await getAuthorizedTelegramAdminIds();

  // Branch 1: Allowed customer group moderation + 0-cost fixed keyword replies + smart customer support AI
  if (chatType === "group" || chatType === "supergroup") {
    const [aiCfg, modSettings] = await Promise.all([
      getResolvedTelegramAiConfig(),
      loadTelegramAiAndModSettings(),
    ]);
    const isAllowedGroup = aiCfg.allowedGroupIds.includes(chatId);
    if (!isAllowedGroup) {
      return NextResponse.json({ ok: true, ignored: true, reason: "group_not_allowed" });
    }

    // 1a. New member join verification captcha
    if (Array.isArray(msg.new_chat_members) && msg.new_chat_members.length > 0) {
      if (modSettings.groupCaptchaEnabled) {
        await handleNewGroupMembers({
          chatId,
          joinMessageId: messageId,
          members: msg.new_chat_members,
        });
        return NextResponse.json({ ok: true, handled: "group_join_captcha" });
      }
      if (modSettings.groupCleanServiceMsgEnabled) {
        void deleteTelegramMessageSafe(chatId, messageId);
      }
      return NextResponse.json({ ok: true, ignored: true, reason: "captcha_disabled" });
    }

    // 1b. Clean up noisy "user left the group" system notices
    if (msg.left_chat_member) {
      if (modSettings.groupCleanServiceMsgEnabled) {
        void deleteTelegramMessageSafe(chatId, messageId);
      }
      return NextResponse.json({ ok: true, handled: "group_left_cleaned" });
    }

    const senderName = displayTelegramUserName(msg.from);

    // 1c. Admin quick moderation commands in group (/dban, /dmute, /dwarn)
    const modCmd = parseAdminModCommand(text);
    if (modCmd && msg.reply_to_message?.from?.id !== undefined) {
      const senderIsAdmin =
        allowedAdminIds.includes(fromId) || (fromId ? await isTelegramGroupAdmin(chatId, fromId) : false);
      if (senderIsAdmin && !msg.reply_to_message.from.is_bot) {
        await executeGroupAdminModAction({
          chatId,
          commandMessageId: messageId,
          targetMessageId: msg.reply_to_message.message_id,
          targetUserId: String(msg.reply_to_message.from.id),
          targetUserName: displayTelegramUserName(msg.reply_to_message.from),
          action: modCmd.action,
          reason: modCmd.reason,
        });
        return NextResponse.json({ ok: true, handled: `group_mod_${modCmd.action}` });
      }
    }

    // 1d. Anti-spam external link / spam ad deletion (never delete group admins' messages)
    if (modSettings.groupAntiSpamEnabled && text.trim()) {
      const spam = detectGroupSpam(text, modSettings.groupSpamKeywords);
      if (spam.isSpam) {
        const senderIsAdmin =
          allowedAdminIds.includes(fromId) || (fromId ? await isTelegramGroupAdmin(chatId, fromId) : false);
        if (!senderIsAdmin) {
          void deleteTelegramMessageSafe(chatId, messageId);
          const warn = await callTelegramBotMethod("sendMessage", {
            chat_id: chatId,
            parse_mode: "HTML",
            text: `🛡 <b>${escapeTelegramHtml(senderName)}</b>，本群禁止发送外部推广链接或垃圾广告，消息已自动清理。`,
          });
          const warnId = warn.ok && warn.result && typeof warn.result === "object"
            ? Number((warn.result as { message_id?: unknown }).message_id) || null
            : null;
          if (warnId) setTimeout(() => void deleteTelegramMessageSafe(chatId, warnId), 15_000);
          return NextResponse.json({ ok: true, handled: "group_anti_spam_deleted", reason: spam.reason });
        }
      }
    }

    // 1e. Call group admin notification -> privately ping the site owner
    if (
      modSettings.groupCallAdminEnabled &&
      isCallAdminMessage(text) &&
      allowedAdminIds.length > 0 &&
      !allowedAdminIds.includes(fromId)
    ) {
      const groupTitle = msg.chat?.title || "客户交流群";
      await sendTelegramDirectReply({
        chatId: allowedAdminIds[0],
        html: [
          `🔔 <b>【${escapeTelegramHtml(groupTitle)}】群友呼叫管理员</b>`,
          `• 群友：${escapeTelegramHtml(senderName)}${msg.from?.username ? ` (@${escapeTelegramHtml(msg.from.username)})` : ""}`,
          `• 原话：${escapeTelegramHtml(truncateTelegramText(text, 300))}`,
        ].join("\n"),
      }).catch(() => undefined);
    }

    // 1f. 0-cost fixed keyword auto-reply (runs BEFORE AI, consumes zero API quota)
    if (modSettings.groupFixedReplies && text.trim()) {
      const fixedMatch = matchFixedKeywordReply(text, modSettings.groupFixedReplies);
      if (fixedMatch.matched && fixedMatch.reply) {
        const cooldownKey = `${chatId}:${fixedMatch.keyword ?? ""}`;
        const lastSent = fixedReplyCooldowns.get(cooldownKey) ?? 0;
        const nowMs = Date.now();
        if (nowMs - lastSent >= FIXED_REPLY_COOLDOWN_MS) {
          fixedReplyCooldowns.set(cooldownKey, nowMs);
          await sendTelegramDirectReply({
            chatId,
            replyToMessageId: messageId,
            html: escapeTelegramHtml(fixedMatch.reply),
          }).catch(() => undefined);
          return NextResponse.json({ ok: true, handled: "group_fixed_keyword_reply", keyword: fixedMatch.keyword });
        }
      }
    }

    // 1g. Cooldown-controlled AI customer support
    const replyFrom = msg.reply_to_message?.from;
    const replyToBot = Boolean(
      replyFrom?.is_bot &&
      aiCfg.botUsername &&
      String(replyFrom?.username ?? "").toLowerCase() === aiCfg.botUsername.toLowerCase()
    );

    const groupResult = await maybeReplyGroupCustomerSupportAi({
      chatType,
      chatId,
      text,
      senderName,
      replyToBot,
    });

    // Notify admin privately (with 10m per-user cooldown) when prompt-injection or unsafe AI output is intercepted
    if (groupResult.securityAlert && allowedAdminIds.length > 0 && !allowedAdminIds.includes(fromId)) {
      const alertKey = `${chatId}:${fromId}:${groupResult.securityAlert.kind}`;
      const nowMs = Date.now();
      const lastAlert = securityAlertCooldowns.get(alertKey) ?? 0;
      if (nowMs - lastAlert >= SECURITY_ALERT_COOLDOWN_MS) {
        securityAlertCooldowns.set(alertKey, nowMs);
        const groupTitle = msg.chat?.title || "客户交流群";
        const alertTitle =
          groupResult.securityAlert.kind === "prompt_injection"
            ? "🛡 拦截到群内疑似「破甲/提示词注入」攻击（0 AI 消耗）"
            : "🛡 拦截到异常 AI 输出并已替换为官方安全话术";
        void sendTelegramDirectReply({
          chatId: allowedAdminIds[0],
          html: [
            `<b>${alertTitle}</b>`,
            `• 群组：${escapeTelegramHtml(groupTitle)}`,
            `• 触发人：${escapeTelegramHtml(senderName)}${msg.from?.username ? ` (@${escapeTelegramHtml(msg.from.username)})` : ""}`,
            `• 命中规则：<code>${escapeTelegramHtml(groupResult.securityAlert.detail)}</code>`,
            `• 原消息：${escapeTelegramHtml(truncateTelegramText(text, 240))}`,
          ].join("\n"),
        }).catch(() => undefined);
      }
    }

    if (groupResult.handled && groupResult.reply) {
      await sendTelegramDirectReply({
        chatId,
        replyToMessageId: messageId,
        html: escapeTelegramHtml(groupResult.reply),
      }).catch(() => undefined);
      return NextResponse.json({ ok: true, handled: "group_ai_support", reason: groupResult.reason });
    }
    return NextResponse.json({ ok: true, ignored: true, reason: groupResult.reason });
  }

  // Branch 2: Admin private DM (business buttons, two-way tickets, AI quota, CSV export, private AI)
  if (!isAuthorizedTelegramAdmin({ chatType, chatId, fromId, allowedAdminIds })) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const replyToText =
    typeof msg.reply_to_message?.text === "string"
      ? msg.reply_to_message.text
      : typeof msg.reply_to_message?.caption === "string"
        ? msg.reply_to_message.caption
        : "";

  if (isClearAiHistoryCommand(text)) {
    clearAdminAiHistory(chatId);
    await sendTelegramDirectReply({
      chatId,
      replyToMessageId: messageId,
      replyMarkup: TELEGRAM_ADMIN_KEYBOARD,
      html: "🧹 已清空私聊 AI 对话记忆，现在可以开始新的话题。",
    });
    return NextResponse.json({ ok: true, handled: "ai_clear" });
  }

  const command = parseAdminTelegramCommand({ text, replyToText });

  try {
    if (command.kind === "menu") {
      await sendTelegramDirectReply({
        chatId,
        html: buildTelegramMenuHtml(),
        replyMarkup: TELEGRAM_ADMIN_KEYBOARD,
      });
      return NextResponse.json({ ok: true, handled: "menu" });
    }

    if (command.kind === "tickets") {
      const html = await queryPendingTicketsForTelegram();
      await sendTelegramDirectReply({
        chatId,
        html,
        replyMarkup: TELEGRAM_ADMIN_KEYBOARD,
      });
      return NextResponse.json({ ok: true, handled: "tickets" });
    }

    if (command.kind === "balances") {
      const html = await queryAllSupplierBalancesForTelegram();
      await sendTelegramDirectReply({
        chatId,
        html,
        replyMarkup: TELEGRAM_ADMIN_KEYBOARD,
      });
      return NextResponse.json({ ok: true, handled: "balances" });
    }

    if (command.kind === "usdt") {
      const html = await queryUsdtStatusForTelegram();
      await sendTelegramDirectReply({
        chatId,
        html,
        replyMarkup: TELEGRAM_ADMIN_KEYBOARD,
      });
      return NextResponse.json({ ok: true, handled: "usdt" });
    }

    if (command.kind === "today") {
      const html = await queryTodaySummaryForTelegram();
      await sendTelegramDirectReply({
        chatId,
        html,
        replyMarkup: TELEGRAM_ADMIN_KEYBOARD,
      });
      return NextResponse.json({ ok: true, handled: "today" });
    }

    if (command.kind === "ai_quota") {
      const html = await queryAiQuotaForTelegram();
      await sendTelegramDirectReply({
        chatId,
        html,
        replyMarkup: TELEGRAM_ADMIN_KEYBOARD,
      });
      return NextResponse.json({ ok: true, handled: "ai_quota" });
    }

    if (command.kind === "export_logs") {
      const res = await exportTelegramAiLogsToAdmin(chatId);
      if (res.message) {
        await sendTelegramDirectReply({
          chatId,
          replyToMessageId: messageId,
          replyMarkup: TELEGRAM_ADMIN_KEYBOARD,
          html: escapeTelegramHtml(res.message),
        });
      }
      return NextResponse.json({ ok: true, handled: "export_logs" });
    }

    if (command.kind === "anomaly_check") {
      const check = await runSiteAnomalyCheckForTelegram({ withAiDiagnosis: true });
      await sendTelegramDirectReply({
        chatId,
        html: check.html,
        replyMarkup: buildRetryInlineKeyboard(check.retryCandidates) ?? TELEGRAM_ADMIN_KEYBOARD,
      });
      return NextResponse.json({ ok: true, handled: "anomaly_check", hasAnomaly: check.hasAnomaly });
    }

    if (command.kind === "controls") {
      const panel = await buildTelegramControlPanelPayload(true);
      await sendTelegramDirectReply({
        chatId,
        html: panel.html,
        replyMarkup: panel.replyMarkup,
      });
      return NextResponse.json({ ok: true, handled: "controls" });
    }

    if (command.kind === "order_lookup") {
      const detail = await queryOrderDetailForTelegram(command.orderNo);
      const inlineRetry =
        detail.retryOrderId && detail.retryOrderNo
          ? buildRetryInlineKeyboard([{ orderId: detail.retryOrderId, orderNo: detail.retryOrderNo }])
          : undefined;
      await sendTelegramDirectReply({
        chatId,
        replyToMessageId: messageId,
        html: detail.html,
        replyMarkup: inlineRetry ?? TELEGRAM_ADMIN_KEYBOARD,
      });
      return NextResponse.json({ ok: true, handled: "order_lookup", orderNo: command.orderNo });
    }

    if (command.kind === "ticket_reply") {
      const result = await adminReplyServerTicket("", {
        ticketId: command.ticketId,
        content: command.content,
      });
      await sendTelegramDirectReply({
        chatId,
        replyToMessageId: messageId,
        replyMarkup: TELEGRAM_ADMIN_KEYBOARD,
        html: [
          `✅ <b>已回复客户工单</b>`,
          `• 工单号：<code>${escapeTelegramHtml(result.ticket.id)}</code>`,
          `• 标题：${escapeTelegramHtml(result.ticket.title)}`,
          `• 状态：已标记为「已完成」并向客户显示未读答复`,
        ].join("\n"),
      });
      return NextResponse.json({ ok: true, handled: "ticket_reply", ticketId: result.ticket.id });
    }

    if (command.kind === "ticket_close") {
      const result = await adminUpdateServerTicket("", {
        ticketId: command.ticketId,
        status: "completed",
      });
      await sendTelegramDirectReply({
        chatId,
        replyToMessageId: messageId,
        replyMarkup: TELEGRAM_ADMIN_KEYBOARD,
        html: `✅ 工单 <code>${escapeTelegramHtml(result.ticket.id)}</code> 已标记为「已完成」。`,
      });
      return NextResponse.json({ ok: true, handled: "ticket_close", ticketId: result.ticket.id });
    }

    // Fallback for admin private messages: route to private AI assistant if enabled
    const aiCfg = await getResolvedTelegramAiConfig();
    if (aiCfg.privateEnabled && text.trim()) {
      const aiResult = await replyAdminPrivateAi(chatId, text.trim());
      await sendTelegramDirectReply({
        chatId,
        replyToMessageId: messageId,
        replyMarkup: TELEGRAM_ADMIN_KEYBOARD,
        html: escapeTelegramHtml(aiResult.reply),
      });
      return NextResponse.json({ ok: true, handled: "admin_private_ai", aiOk: aiResult.ok });
    }

    await sendTelegramDirectReply({
      chatId,
      replyToMessageId: messageId,
      replyMarkup: TELEGRAM_ADMIN_KEYBOARD,
      html: [
        "🤔 没识别到这个指令（当前私聊 AI 助理已关闭），你可以：",
        "• 直接点下方快捷按钮（待处理工单 / 上游余额 / USDT 检查 / 异常体检 / 今日概况 / AI 额度 / 功能开关 / 导出记录）",
        "• 直接发订单号（如 <code>JL202612050001</code>）查单并重试发货",
        "• 或 <b>回复（Reply）</b> 任意一条客户工单消息直接答复客户",
      ].join("\n"),
    });
    return NextResponse.json({ ok: true, handled: "help_fallback" });
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : "操作失败，请稍后重试";
    await sendTelegramDirectReply({
      chatId,
      replyToMessageId: messageId,
      replyMarkup: TELEGRAM_ADMIN_KEYBOARD,
      html: `⚠️ 操作未完成：${escapeTelegramHtml(errMsg)}`,
    }).catch(() => undefined);
    return NextResponse.json({ ok: true, handled: "error_reported" });
  }
}
