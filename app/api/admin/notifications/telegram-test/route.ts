import { NextResponse } from "next/server";

import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { getServerSuperAdminContext } from "@/lib/auth/require-admin";
import { sendTelegramTestNotification } from "@/lib/notifications/telegram";
import {
  isValidTelegramChatId,
  isValidTelegramChatIdList,
  normalizeTelegramChatId,
} from "@/lib/notifications/telegram-core.mjs";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const admin = await getServerSuperAdminContext();
  if (!admin.ok) {
    return NextResponse.json({ error: admin.message }, { status: admin.status });
  }

  const limit = checkRateLimit("admin_write", getAdminRateLimitKey(admin.user.id, "telegram_test_push"));
  if (!limit.allowed) return limit.response!;

  const body = (await request.json().catch(() => null)) as {
    target?: unknown;
    chatId?: unknown;
    broadcastChatIds?: unknown;
  } | null;

  const target = body?.target === "broadcast" ? "broadcast" : "admin";
  const chatIdOverride = normalizeTelegramChatId(typeof body?.chatId === "string" ? body.chatId : "");
  const broadcastChatIdsOverride = typeof body?.broadcastChatIds === "string" ? body.broadcastChatIds.trim() : "";

  if (target === "admin" && chatIdOverride && !isValidTelegramChatId(chatIdOverride)) {
    return NextResponse.json(
      { error: "管理员 Chat ID 格式不正确（请填写你的个人数字 ID 或私密管理群 -100... ID）" },
      { status: 400 }
    );
  }
  if (target === "broadcast" && broadcastChatIdsOverride && !isValidTelegramChatIdList(broadcastChatIdsOverride)) {
    return NextResponse.json(
      { error: "客户群组/频道 ID 列表格式不正确（请用逗号或换行分隔多个 -100... ID 或 @公开群/频道名）" },
      { status: 400 }
    );
  }

  const result = await sendTelegramTestNotification({
    target,
    chatIdOverride: chatIdOverride || null,
    broadcastChatIdsOverride: broadcastChatIdsOverride || null,
    operatorEmail: admin.user.email ?? null,
    client: getSupabaseServiceRoleClient() ?? admin.supabase,
  });

  await writeAdminAuditLog({
    request,
    admin: { id: admin.user.id, email: admin.user.email },
    action: target === "broadcast" ? "telegram_test_broadcast" : "telegram_test_notification",
    module: "settings",
    targetType: "telegram_bot",
    result: result.ok ? "success" : "failed",
    errorMessage: result.ok ? null : (result.error ?? "测试推送失败"),
    metadata: {
      target,
      transportMode: result.transportMode,
      chatIdMasked: result.chatIdMasked,
    },
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: result.error ?? "Telegram 测试消息发送失败，请检查 Bot Token、Chat ID 与机器人管理员权限。",
        transportMode: result.transportMode,
      },
      { status: result.skipped ? 400 : 502 }
    );
  }

  return NextResponse.json({
    ok: true,
    message:
      target === "broadcast"
        ? `测试公告已广播至 ${result.chatIdMasked || "客户群组/频道"}`
        : `测试消息已发送至管理员 ${result.chatIdMasked || "Chat ID"}`,
    chatIdMasked: result.chatIdMasked,
    transportMode: result.transportMode,
  });
}
