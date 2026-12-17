import { randomUUID } from "crypto";
import { NextResponse } from "next/server";

import { requireApiSuperAdmin } from "@/lib/admin/api-auth";
import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { validateAdminModulePermissionsInput } from "@/lib/admin/admin-module-permissions.mjs";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

type AdminUserBody = {
  userId?: string;
  adminLevel?: "admin" | "super_admin";
  status?: "active" | "disabled";
  permissions?: Record<string, unknown>;
  reason?: string;
};

function json(body: unknown, init?: ResponseInit) {
  const response = NextResponse.json(body, init);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export async function GET() {
  const admin = await requireApiSuperAdmin();
  if (!admin.ok) return admin.response;

  const { data, error } = await admin.supabase
    .from("admin_users")
    .select("user_id,admin_level,status,permissions,created_by,updated_by,created_at,updated_at,reason")
    .order("created_at", { ascending: true });

  if (error) return json({ error: "管理员授权列表读取失败" }, { status: 500 });
  const rows = data ?? [];
  const profileMap = new Map<string, { email: string | null; display_name: string | null }>();
  const userIds = Array.from(new Set(rows.map((row) => String(row.user_id ?? "")).filter(Boolean)));
  if (userIds.length > 0) {
    const service = getSupabaseServiceRoleClient();
    const reader = service ?? admin.supabase;
    const { data: profiles } = await reader
      .from("profiles")
      .select("id,email,display_name")
      .in("id", userIds);
    for (const profile of profiles ?? []) {
      profileMap.set(String(profile.id), {
        email: profile.email ? String(profile.email) : null,
        display_name: profile.display_name ? String(profile.display_name) : null,
      });
    }
  }

  return json({
    adminUsers: rows.map((row) => {
      const profile = profileMap.get(String(row.user_id ?? ""));
      return {
        ...row,
        email: profile?.email ?? null,
        display_name: profile?.display_name ?? null,
      };
    }),
  });
}

export async function POST(request: Request) {
  const admin = await requireApiSuperAdmin();
  if (!admin.ok) return admin.response;
  const limit = checkRateLimit("admin_write", getAdminRateLimitKey(admin.user.id, "admin_users_write"));
  if (!limit.allowed) return limit.response!;
  const body = (await request.json().catch(() => null)) as AdminUserBody | null;
  const userId = String(body?.userId ?? "").trim();
  const reason = String(body?.reason ?? "").trim();
  const requestId = randomUUID();

  if (!userId) return json({ error: "缺少用户 ID" }, { status: 400 });
  if (!reason) return json({ error: "请填写管理员授权原因" }, { status: 400 });
  if (body?.adminLevel && !["admin", "super_admin"].includes(body.adminLevel)) {
    return json({ error: "管理员级别不合法" }, { status: 400 });
  }
  if (body?.status && !["active", "disabled"].includes(body.status)) {
    return json({ error: "管理员状态不合法" }, { status: 400 });
  }
  const permissionCheck = validateAdminModulePermissionsInput(body?.permissions);
  if (!permissionCheck.ok) return json({ error: permissionCheck.error }, { status: 400 });

  const { data, error } = await admin.supabase.rpc("manage_admin_user", {
    p_target_user_id: userId,
    p_admin_level: body?.adminLevel ?? "admin",
    p_status: body?.status ?? "active",
    p_permissions: permissionCheck.value,
    p_reason: reason,
  });
  if (error) {
    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email },
      action: "admin_authorization_create",
      module: "users",
      targetType: "admin_user",
      targetId: userId,
      requestId,
      result: "failed",
      errorCode: error.code,
      errorMessage: error,
    });
    return json({ error: "管理员授权失败", request_id: requestId }, { status: 400 });
  }

  const audit = await writeAdminAuditLog({
    request,
    admin: { id: admin.user.id, email: admin.user.email },
    action: "admin_authorization_create",
    module: "users",
    targetType: "admin_user",
    targetId: userId,
    requestId,
    result: "success",
    afterSummary: data,
    metadata: { reason },
  });
  return json({ adminUser: data, request_id: requestId, warning_code: audit.ok ? null : "GENERAL_AUDIT_WRITE_FAILED" });
}
