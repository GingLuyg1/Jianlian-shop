import { NextResponse } from "next/server";

import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { invalidateDashboardSummaryCache } from "@/lib/admin/dashboard-summary-cache";
import { invalidateServerCache } from "@/lib/cache/server-memory-cache";
import { adminAuthErrorResponse, getServerAdminContext } from "@/lib/auth/require-admin";
import { enforceAdminWriteGuard } from "@/lib/security/rate-limit";
import {
  markTicketMessagesRead,
  adminModifyServerTicketMessage,
  adminReplyServerTicket,
  adminUpdateServerTicket,
  getAdminTicketCountsFast,
  getTicketsStoreRevision,
  hasWarmTicketsCache,
  listAdminServerTickets,
} from "@/lib/tickets/server";

export const dynamic = "force-dynamic";

function toSafeTicketError(err: unknown, fallback: string) {
  const raw = err instanceof Error ? err.message : "";
  if (!raw || /^(?:READ_|WRITE_|TICKET_SERVICE_)/i.test(raw) || /postgres|supabase|PGRST|syntax|relation/i.test(raw)) {
    return fallback;
  }
  return raw;
}

export async function GET(request: Request) {
  const admin = await getServerAdminContext();
  if (!admin.ok) {
    return adminAuthErrorResponse(admin);
  }

  try {
    const url = new URL(request.url);
    if (url.searchParams.get("summary") === "1") {
      const counts = await getAdminTicketCountsFast();
      return NextResponse.json({ counts }, { headers: { "Cache-Control": "no-store" } });
    }
    const sinceRevRaw = url.searchParams.get("sinceRev");
    const sinceRev = sinceRevRaw ? Number(sinceRevRaw) : NaN;
    const currentRev = getTicketsStoreRevision();
    if (
      Number.isFinite(sinceRev) &&
      sinceRev > 0 &&
      sinceRev === currentRev &&
      hasWarmTicketsCache()
    ) {
      return NextResponse.json(
        { unchanged: true, revision: currentRev },
        { headers: { "Cache-Control": "no-store" } }
      );
    }
    const result = await listAdminServerTickets();
    return NextResponse.json(
      { ...result, revision: getTicketsStoreRevision() },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json({ error: toSafeTicketError(err, "读取工单列表失败") }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const admin = await getServerAdminContext();
  if (!admin.ok) {
    return adminAuthErrorResponse(admin);
  }

  const guardError = enforceAdminWriteGuard(request, admin.user.id, "ticket_reply", 16 * 1024 * 1024);
  if (guardError) return guardError;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "请求参数无效" }, { status: 400 });
  }

  try {
    const result = await adminReplyServerTicket(admin.user.id, {
      ticketId: body.ticketId,
      content: body.content,
      images: body.images,
      attachments: body.attachments,
      stickerFileName: body.stickerFileName,
      replyToMessageId: body.replyToMessageId,
    });
    void writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email ?? null },
      action: "reply_support_ticket",
      module: "users",
      targetType: "support_ticket",
      targetId: String(body.ticketId ?? ""),
      result: "success",
      afterSummary: { status: result.ticket.status },
    }).catch(() => undefined);
    invalidateDashboardSummaryCache();
    invalidateServerCache("admin_badges");
    return NextResponse.json({ ...result, revision: getTicketsStoreRevision() });
  } catch (err) {
    const raw = err instanceof Error ? err.message : "";
    const status = raw.startsWith("READ_") || raw.startsWith("WRITE_") || raw.startsWith("TICKET_SERVICE_")
      ? 500
      : 400;
    const message = toSafeTicketError(err, "发送回复失败");
    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email ?? null },
      action: "reply_support_ticket",
      module: "users",
      targetType: "support_ticket",
      targetId: String(body.ticketId ?? ""),
      result: "failed",
      errorMessage: message,
    });
    return NextResponse.json({ error: message }, { status });
  }
}

export async function PATCH(request: Request) {
  const admin = await getServerAdminContext();
  if (!admin.ok) {
    return adminAuthErrorResponse(admin);
  }

  const guardError = enforceAdminWriteGuard(request, admin.user.id, "ticket_update", 32 * 1024);
  if (guardError) return guardError;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "请求参数无效" }, { status: 400 });
  }

  try {
    const patchAction = typeof body.action === "string" ? body.action : "";
    if (patchAction === "mark_read") {
      return NextResponse.json(await markTicketMessagesRead({ role: "support", id: admin.user.id }, body.receipts));
    }
    if (patchAction === "recall_message" || patchAction === "delete_message") {
      const mode = patchAction === "recall_message" ? "recall" : "delete";
      const result = await adminModifyServerTicketMessage(admin.user.id, {
        ticketId: body.ticketId,
        messageId: body.messageId,
        mode,
      });
      void writeAdminAuditLog({
        request,
        admin: { id: admin.user.id, email: admin.user.email ?? null },
        action: mode === "recall" ? "recall_support_ticket_message" : "delete_support_ticket_message",
        module: "users",
        targetType: "support_ticket",
        targetId: String(body.ticketId ?? ""),
        result: "success",
        afterSummary: { messageId: String(body.messageId ?? ""), mode },
      }).catch(() => undefined);
      invalidateDashboardSummaryCache();
      return NextResponse.json({ ...result, revision: getTicketsStoreRevision() });
    }

    const result = await adminUpdateServerTicket(admin.user.id, {
      ticketId: body.ticketId,
      isFlagged: body.isFlagged,
      status: body.status,
    });
    void writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email ?? null },
      action: "update_support_ticket",
      module: "users",
      targetType: "support_ticket",
      targetId: String(body.ticketId ?? ""),
      result: "success",
      afterSummary: {
        status: result.ticket.status,
        isFlagged: result.ticket.isFlagged,
      },
    }).catch(() => undefined);
    invalidateDashboardSummaryCache();
    invalidateServerCache("admin_badges");
    return NextResponse.json({ ...result, revision: getTicketsStoreRevision() });
  } catch (err) {
    const raw = err instanceof Error ? err.message : "";
    const status = raw.startsWith("READ_") || raw.startsWith("WRITE_") || raw.startsWith("TICKET_SERVICE_")
      ? 500
      : 400;
    const message = toSafeTicketError(err, "更新工单状态失败");
    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email ?? null },
      action: "update_support_ticket",
      module: "users",
      targetType: "support_ticket",
      targetId: String(body.ticketId ?? ""),
      result: "failed",
      errorMessage: message,
    });
    return NextResponse.json({ error: message }, { status });
  }
}
