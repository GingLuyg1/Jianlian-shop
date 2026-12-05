import { NextResponse } from "next/server";

import {
  buildTelegramMenuHtml,
  queryAllSupplierBalancesForTelegram,
  queryPendingTicketsForTelegram,
  queryTodaySummaryForTelegram,
  queryUsdtStatusForTelegram,
} from "@/lib/notifications/telegram-bot-ops";
import {
  getAuthorizedTelegramAdminIds,
  sendTelegramDirectReply,
} from "@/lib/notifications/telegram";
import { escapeTelegramHtml } from "@/lib/notifications/telegram-core.mjs";
import {
  isAuthorizedTelegramAdmin,
  parseAdminTelegramCommand,
  TELEGRAM_ADMIN_KEYBOARD,
  verifyTelegramWebhookSecret,
} from "@/lib/notifications/telegram-webhook-core.mjs";
import { checkRateLimit, getRequestSourceKey, readBoundedJsonBody } from "@/lib/security/rate-limit";
import { adminReplyServerTicket, adminUpdateServerTicket } from "@/lib/tickets/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type TelegramUpdateMessage = {
  message_id?: number;
  text?: string;
  caption?: string;
  chat?: { id?: number | string; type?: string };
  from?: { id?: number | string; is_bot?: boolean };
  reply_to_message?: { text?: string; caption?: string };
};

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

  const parsed = await readBoundedJsonBody<{ message?: TelegramUpdateMessage; edited_message?: TelegramUpdateMessage }>(
    request,
    256 * 1024
  );
  if (!parsed.ok) return parsed.response;

  const msg = parsed.data?.message;
  if (!msg || typeof msg !== "object" || msg.from?.is_bot === true) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const chatId = msg.chat?.id !== undefined && msg.chat?.id !== null ? String(msg.chat.id) : "";
  const fromId = msg.from?.id !== undefined && msg.from?.id !== null ? String(msg.from.id) : "";
  const chatType = typeof msg.chat?.type === "string" ? msg.chat.type : "";
  const messageId = typeof msg.message_id === "number" ? msg.message_id : undefined;

  const allowedAdminIds = await getAuthorizedTelegramAdminIds();
  if (!isAuthorizedTelegramAdmin({ chatType, chatId, fromId, allowedAdminIds })) {
    // Silently ignore non-admin or non-private messages so Telegram never retries and leaks nothing.
    return NextResponse.json({ ok: true, ignored: true });
  }

  const text = typeof msg.text === "string" ? msg.text : typeof msg.caption === "string" ? msg.caption : "";
  const replyToText =
    typeof msg.reply_to_message?.text === "string"
      ? msg.reply_to_message.text
      : typeof msg.reply_to_message?.caption === "string"
        ? msg.reply_to_message.caption
        : "";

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

    await sendTelegramDirectReply({
      chatId,
      replyToMessageId: messageId,
      replyMarkup: TELEGRAM_ADMIN_KEYBOARD,
      html: [
        "🤔 没识别到这个指令，你可以：",
        "• 直接点下方快捷按钮（待处理工单 / 上游余额 / USDT 检查 / 今日概况）",
        "• 或 <b>回复（Reply）</b> 任意一条客户工单消息直接答复客户",
        "• 或发送 <code>回复 GD-工单号 内容</code> 指定工单回复",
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
