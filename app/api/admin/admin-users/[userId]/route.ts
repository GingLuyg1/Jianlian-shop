import { randomUUID } from "crypto";
import { NextResponse } from "next/server";

import { requireApiSuperAdmin } from "@/lib/admin/api-auth";
import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { validateAdminModulePermissionsInput } from "@/lib/admin/admin-module-permissions.mjs";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ userId: string }> };
type PatchBody = {
  adminLevel?: "admin" | "super_admin";
  status?: "active" | "disabled";
  permissions?: Record<string, unknown>;
  reason?: string;
};

export async function PATCH(request: Request, context: RouteContext) {
  const { userId } = await context.params;
  const admin = await requireApiSuperAdmin();
  if (!admin.ok) return admin.response;
  const limit = checkRateLimit("admin_write", getAdminRateLimitKey(admin.user.id, "admin_users_patch"));
  if (!limit.allowed) return limit.response!;
  const body = (await request.json().catch(() => null)) as PatchBody | null;
  const reason = String(body?.reason ?? "").trim();
  const requestId = randomUUID();
  if (!reason) return NextResponse.json({ error: "请填写管理员变更原因" }, { status: 400 });
  let nextPermissions: Record<string, boolean> | null = null;
  if (body?.permissions !== undefined && body?.permissions !== null) {
    const permissionCheck = validateAdminModulePermissionsInput(body.permissions);
    if (!permissionCheck.ok) return NextResponse.json({ error: permissionCheck.error, request_id: requestId }, { status: 400 });
    nextPermissions = permissionCheck.value;
  }

  const { data, error } = await admin.supabase.rpc("manage_admin_user", {
    p_target_user_id: userId,
    p_admin_level: body?.adminLevel ?? null,
    p_status: body?.status ?? null,
    p_permissions: nextPermissions,
    p_reason: reason,
  });
  if (error) {
    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email },
      action: "admin_authorization_update",
      module: "users",
      targetType: "admin_user",
      targetId: userId,
      requestId,
      result: "failed",
      errorCode: error.code,
      errorMessage: error,
    });
    const conflict = /LAST_ACTIVE_SUPER_ADMIN_REQUIRED|SELF_DEMOTION/i.test(error.message);
    return NextResponse.json(
      { error: conflict ? "不能禁用或降级最后一个超级管理员" : "管理员授权更新失败", request_id: requestId },
      { status: conflict ? 409 : 400 }
    );
  }

  // Defense-in-depth: also sync profiles.role via service role in case DB
  // migration has not been applied yet.
  const nextStatus =
    data && typeof data === "object" && "status" in (data as Record<string, unknown>)
      ? String((data as Record<string, unknown>).status ?? "")
      : body?.status ?? "";
  if (nextStatus === "disabled" || nextStatus === "active") {
    const service = getSupabaseServiceRoleClient();
    if (service) {
      await service
        .from("profiles")
        .update({ role: nextStatus === "active" ? "admin" : "user" })
        .eq("id", userId);
    }
  }

  const audit = await writeAdminAuditLog({
    request,
    admin: { id: admin.user.id, email: admin.user.email },
    action: "admin_authorization_update",
    module: "users",
    targetType: "admin_user",
    targetId: userId,
    requestId,
    result: "success",
    afterSummary: data,
    metadata: { reason },
  });
  return NextResponse.json({ adminUser: data, request_id: requestId, warning_code: audit.ok ? null : "GENERAL_AUDIT_WRITE_FAILED" });
}
