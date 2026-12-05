import { NextResponse } from "next/server";

import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { getServerSuperAdminContext } from "@/lib/auth/require-admin";
import { sendTelegramTestNotification } from "@/lib/notifications/telegram";
import { isValidTelegramChatId, normalizeTelegramChatId } from "@/lib/notifications/telegram-core.mjs";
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

  const body = (await request.json().catch(() => null)) as { chatId?: unknown } | null;
  const chatIdOverride = normalizeTelegramChatId(typeof body?.chatId === "string" ? body.chatId : "");
  if (chatIdOverride && !isValidTelegramChatId(chatIdOverride)) {
    return NextResponse.json(
      { error: "Telegram Chat ID 格式不正确（请填写数字 ID、@公开群/频道名或 https://t.me/公开名）" },
      { status: 400 }
    );
  }

  const result = await sendTelegramTestNotification({
    chatIdOverride: chatIdOverride || null,
    operatorEmail: admin.user.email ?? null,
    client: getSupabaseServiceRoleClient() ?? admin.supabase,
  });

  await writeAdminAuditLog({
    request,
    admin: { id: admin.user.id, email: admin.user.email },
    action: "telegram_test_notification",
    module: "settings",
    targetType: "telegram_bot",
    result: result.ok ? "success" : "failed",
    errorMessage: result.ok ? null : (result.error ?? "测试推送失败"),
    metadata: {
      transportMode: result.transportMode,
      chatIdMasked: result.chatIdMasked,
    },
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: result.error ?? "Telegram 测试消息发送失败，请检查 Bot Token、Chat ID 与网络连通性。",
        transportMode: result.transportMode,
      },
      { status: result.skipped ? 400 : 502 }
    );
  }

  return NextResponse.json({
    ok: true,
    message: `测试消息已发送至 ${result.chatIdMasked || "已配置的 Chat ID"}`,
    chatIdMasked: result.chatIdMasked,
    transportMode: result.transportMode,
  });
}
