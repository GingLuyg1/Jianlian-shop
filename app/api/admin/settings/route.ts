import { NextResponse } from "next/server";

import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { getServerAdminContext, getServerSuperAdminContext } from "@/lib/auth/require-admin";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";
import {
  readAdminSettings,
  saveAdminSettings,
} from "@/lib/settings/server";
import type { AdminSiteSettings } from "@/lib/settings/types";
import { revalidateSiteSettingsCache } from "@/lib/cache/cache-tags";
import {
  broadcastTelegramAnnouncement,
  getTelegramBotRuntimeStatus,
  invalidateTelegramNotificationConfigCache,
} from "@/lib/notifications/telegram";
import { invalidateTelegramAiKnowledgeCache } from "@/lib/notifications/telegram-ai";

export const dynamic = "force-dynamic";

export async function GET() {
  const admin = await getServerAdminContext();
  if (!admin.ok) {
    return NextResponse.json({ error: admin.message }, { status: admin.status });
  }

  const result = await readAdminSettings(admin.supabase);
  return NextResponse.json({
    ...result,
    telegramRuntime: getTelegramBotRuntimeStatus(),
    currentAdmin: {
      userId: admin.user.id,
      adminLevel: admin.adminAuthorization?.admin_level ?? null,
      isSuperAdmin:
        admin.adminAuthorization?.status === "active" &&
        admin.adminAuthorization?.admin_level === "super_admin",
    },
  });
}

export async function PATCH(request: Request) {
  const admin = await getServerSuperAdminContext();
  if (!admin.ok) {
    await writeAdminAuditLog({
      request,
      action: "update_settings",
      module: "settings",
      targetType: "site_settings",
      result: "denied",
      errorMessage: admin.message,
    });
    return NextResponse.json({ error: admin.message }, { status: admin.status });
  }

  const limit = checkRateLimit("admin_write", getAdminRateLimitKey(admin.user.id, "site_settings_patch"));
  if (!limit.allowed) return limit.response!;

  const body = (await request.json().catch(() => null)) as
    | { settings?: Partial<AdminSiteSettings> }
    | null;

  if (!body?.settings || typeof body.settings !== "object") {
    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email },
      action: "update_settings",
      module: "settings",
      targetType: "site_settings",
      result: "failed",
      errorCode: "invalid_settings_payload",
      errorMessage: "缺少要保存的配置",
    });
    return NextResponse.json({ error: "缺少要保存的配置" }, { status: 400 });
  }

  const beforeResult = await readAdminSettings(admin.supabase);
  const previousAnnouncement = String(beforeResult.settings?.top_announcement ?? "").trim();

  const saved = await saveAdminSettings(admin.supabase, admin.user.id, body.settings);
  if (!saved.ok) {
    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email },
      action: "update_settings",
      module: "settings",
      targetType: "site_settings",
      result: "failed",
      errorMessage: saved.error,
      afterSummary: {
        changed_keys: Object.keys(body.settings),
      },
    });
    return NextResponse.json({ error: saved.error }, { status: 400 });
  }

  const result = await readAdminSettings(admin.supabase);
  revalidateSiteSettingsCache();
  invalidateTelegramNotificationConfigCache();
  invalidateTelegramAiKnowledgeCache();
  const nextAnnouncement =
    typeof body.settings.top_announcement === "string"
      ? body.settings.top_announcement.trim()
      : "";
  if (nextAnnouncement && nextAnnouncement !== previousAnnouncement) {
    void broadcastTelegramAnnouncement({
      title: "站点公告更新",
      content: nextAnnouncement,
      announcementType: "important",
    }).catch(() => undefined);
  }
  const audit = await writeAdminAuditLog({
    request,
    admin: { id: admin.user.id, email: admin.user.email },
    action: "update_settings",
    module: "settings",
    targetType: "site_settings",
    result: "success",
    afterSummary: {
      changed_keys: Object.keys(body.settings),
    },
  });
  if (!audit.ok) {
    console.error("[Admin Settings] audit log write failed");
  }

  return NextResponse.json({
    ...result,
    telegramRuntime: getTelegramBotRuntimeStatus(),
    message: "系统设置已保存",
    ...(audit.ok ? {} : { auditWarning: "设置已保存，但审计日志写入失败。" }),
  });
}
