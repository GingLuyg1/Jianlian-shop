import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { invalidateServerCache } from "@/lib/cache/server-memory-cache";
import { notifyTelegramNewTicket, notifyTelegramTicketReply } from "@/lib/notifications/telegram";
import { checkRateLimit, getUserRateLimitKey, readBoundedJsonBody } from "@/lib/security/rate-limit";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { assertUserBusinessAllowed, isAccountRestrictionError } from "@/lib/users/account-guard";
import {
  appendUserServerTicketReply,
  createUserServerTicket,
  getTicketsStoreRevision,
  listUserServerTickets,
  markTicketMessagesRead,
  modifyUserServerTicketMessage,
} from "@/lib/tickets/server";

export const dynamic = "force-dynamic";

async function getAuthenticatedUser() {
  if (!hasSupabaseServerConfig()) {
    return { ok: false as const, status: 500, error: "Supabase 环境变量未配置" };
  }
  const supabase = getSupabaseServerClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    return { ok: false as const, status: 401, error: "请先登录账号后再查看或提交工单" };
  }
  if (isGuestAuthUser(user)) {
    return { ok: false as const, status: 403, error: "游客账号不支持工单功能，请先登录正式账号或联系在线客服" };
  }
  return { ok: true as const, user, supabase };
}

export async function GET(request: Request) {
  const auth = await getAuthenticatedUser();
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.error, tickets: [], counts: { processing: 0, completed: 0, flagged: 0, unread: 0, total: 0 } },
      { status: auth.status }
    );
  }

  try {
    const url = new URL(request.url);
    const sinceRevRaw = url.searchParams.get("sinceRev");
    const sinceRev = sinceRevRaw ? Number(sinceRevRaw) : NaN;
    const result = await listUserServerTickets({ id: auth.user.id, email: auth.user.email });
    const currentRev = getTicketsStoreRevision();
    if (Number.isFinite(sinceRev) && sinceRev > 0 && sinceRev === currentRev) {
      return NextResponse.json(
        { unchanged: true, revision: currentRev },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      { ...result, revision: getTicketsStoreRevision() },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json({ error: "读取工单失败，请稍后重试" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await getAuthenticatedUser();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const parsed = await readBoundedJsonBody<Record<string, unknown>>(request, 8 * 1024 * 1024);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "请求参数无效" }, { status: 400 });
  }

  const action = typeof body.action === "string" ? body.action : "create";

  // Separate rate limits by action: live chat messages/recalls/deletes and read sync
  // must NEVER share the strict 5-minute new-ticket creation bucket.
  if (action === "mark_read") {
    const readRate = checkRateLimit("ticket_read_sync", getUserRateLimitKey(auth.user.id, "ticket_read_sync"));
    if (!readRate.allowed) return readRate.response!;
  } else {
    try {
      await assertUserBusinessAllowed(auth.supabase, auth.user.id, "generic");
    } catch (guardError) {
      if (isAccountRestrictionError(guardError)) {
        return NextResponse.json({ error: guardError.message, code: guardError.code }, { status: guardError.status });
      }
      return NextResponse.json({ error: "账户状态校验失败，请稍后重试" }, { status: 500 });
    }

    const isMessageAction = action === "reply" || action === "recall_message" || action === "delete_message";
    const policy = isMessageAction ? "ticket_message" : "ticket_write";
    const rateLimit = checkRateLimit(policy, getUserRateLimitKey(auth.user.id, policy));
    if (!rateLimit.allowed) return rateLimit.response!;
  }

  const userInfo = { id: auth.user.id, email: auth.user.email };

  try {
    if (action === "reply") {
      const result = await appendUserServerTicketReply(userInfo, {
        ticketId: body.ticketId,
        content: body.content,
        images: body.images,
        attachments: body.attachments,
        replyToMessageId: body.replyToMessageId,
      });
      const latestMsg = result.ticket.messages[result.ticket.messages.length - 1];
      void notifyTelegramTicketReply({
        ticketId: result.ticket.id,
        title: result.ticket.title,
        orderNo: result.ticket.orderNo ?? null,
        customerEmail: result.ticket.email,
        content: latestMsg?.content || (typeof body.content === "string" ? body.content : "（客户发送了附件）"),
      }).catch(() => undefined);
      invalidateServerCache("admin_badges");
      return NextResponse.json({ ...result, revision: getTicketsStoreRevision() });
    }

    if (action === "mark_read") {
      return NextResponse.json(await markTicketMessagesRead({ role: "user", ...userInfo }, body.receipts));
    }

    if (action === "recall_message" || action === "delete_message") {
      const result = await modifyUserServerTicketMessage(userInfo, {
        ticketId: body.ticketId,
        messageId: body.messageId,
        mode: action === "recall_message" ? "recall" : "delete",
      });
      return NextResponse.json({ ...result, revision: getTicketsStoreRevision() });
    }

    const result = await createUserServerTicket(userInfo, {
      type: body.type,
      priority: body.priority,
      orderNo: body.orderNo,
      email: body.email,
      title: body.title,
      description: body.description,
      images: body.images,
      attachments: body.attachments,
      channel: body.channel,
    });
    void notifyTelegramNewTicket({
      ticketId: result.ticket.id,
      title: result.ticket.title,
      ticketType: result.ticket.type,
      priority: result.ticket.priority,
      orderNo: result.ticket.orderNo ?? null,
      customerEmail: result.ticket.email,
      description: result.ticket.description,
    }).catch(() => undefined);
    invalidateServerCache("admin_badges");
    return NextResponse.json({ ...result, revision: getTicketsStoreRevision() }, { status: 201 });
  } catch (err) {
    const raw = err instanceof Error ? err.message : "";
    const isInternal = raw.startsWith("READ_") || raw.startsWith("WRITE_") || raw.startsWith("TICKET_SERVICE_");
    const status = isInternal ? 500 : 400;
    const safeMessage = isInternal ? "工单服务暂时不可用，请稍后重试" : (raw || "提交失败，请稍后重试");
    return NextResponse.json({ error: safeMessage }, { status });
  }
}
