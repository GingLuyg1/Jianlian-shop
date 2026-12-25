import { randomUUID } from "crypto";
import { NextResponse } from "next/server";

import { requireApiSuperAdmin } from "@/lib/admin/api-auth";
import { getAuditErrorMessage, writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { isSyntheticGuestEmail } from "@/lib/admin/guest-email";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const ACCOUNT_STATUSES = new Set(["active", "restricted", "suspended", "disabled"]);
const RISK_STATUSES = new Set(["normal", "watch", "high_risk", "blocked"]);
const ADJUSTMENT_TYPES = new Set(["increase", "decrease", "compensation", "refund", "correction", "other"]);
const DIRECTIONS = new Set(["credit", "debit"]);

type RouteContext = { params: Promise<{ userId: string }> };

type ActionBody = {
  action?: string;
  nextStatus?: string;
  nextRiskStatus?: string;
  adjustmentType?: string;
  direction?: string;
  amount?: number | string;
  reason?: string;
  requestId?: string;
};

function json(body: unknown, init?: ResponseInit) {
  return NextResponse.json(body, init);
}

async function requireSuperAdmin() {
  const admin = await requireApiSuperAdmin();
  if (!admin.ok) return admin;
  return admin;
}

export async function POST(request: Request, context: RouteContext) {
  const admin = await requireSuperAdmin();
  if (!admin.ok) return admin.response;
  const limit = checkRateLimit("admin_write", getAdminRateLimitKey(admin.user.id, "user_actions"));
  if (!limit.allowed) return limit.response!;
  const body = (await request.json().catch(() => null)) as ActionBody | null;
  if (!body) return json({ error: "请求参数不正确。" }, { status: 400 });

  const userId = (await context.params).userId;
  if (!isUuid(userId)) return json({ error: "用户编号格式无效。" }, { status: 400 });
  const action = String(body.action ?? "").trim();
  const reason = String(body.reason ?? "").trim();
  const clientRequestId = typeof body.requestId === "string" ? body.requestId.trim() : "";
  if (action === "adjust_balance" && !clientRequestId) {
    return json({ error: "余额调账必须提供有效的幂等请求编号（requestId）。" }, { status: 400 });
  }
  const requestId = clientRequestId || randomUUID();

  if (!reason) return json({ error: "请填写操作原因。" }, { status: 400 });
  if (!requestId || requestId.length > 160) return json({ error: "缺少有效的请求编号。" }, { status: 400 });

  try {
    if (action === "update_account_status") {
      const nextStatus = String(body.nextStatus ?? "").trim();
      if (!ACCOUNT_STATUSES.has(nextStatus)) return json({ error: "账户状态不合法。" }, { status: 400 });
      const before = await loadProfile(admin.supabase, userId);
      const { data, error } = await admin.supabase.rpc("super_admin_update_user_account_status", {
        p_user_id: userId,
        p_next_status: nextStatus,
        p_reason: reason,
        p_request_id: requestId,
      });
      if (error) throw error;
      const after = await loadProfile(admin.supabase, userId);
      const audit = await writeAdminAuditLog({
        request,
        admin: { id: admin.user.id, email: admin.user.email },
        action: "update_user_account_status",
        module: "users",
        targetType: "user",
        targetId: userId,
        targetLabel: after?.email ?? before?.email ?? null,
        requestId,
        result: "success",
        beforeSummary: before,
        afterSummary: after,
        metadata: { rpc: data },
      });
      if (!audit.ok) return json({ error: "账户状态已处理，但审计日志写入失败，请联系技术处理。" }, { status: 500 });
      return json({ ok: true, result: data, profile: after });
    }

    if (action === "update_risk_status") {
      const nextRiskStatus = String(body.nextRiskStatus ?? "").trim();
      if (!RISK_STATUSES.has(nextRiskStatus)) return json({ error: "风险状态不合法。" }, { status: 400 });
      const before = await loadProfile(admin.supabase, userId);
      const { data, error } = await admin.supabase.rpc("super_admin_update_user_risk_status", {
        p_user_id: userId,
        p_next_status: nextRiskStatus,
        p_reason: reason,
        p_request_id: requestId,
      });
      if (error) throw error;
      const after = await loadProfile(admin.supabase, userId);
      const audit = await writeAdminAuditLog({
        request,
        admin: { id: admin.user.id, email: admin.user.email },
        action: "update_user_risk_status",
        module: "users",
        targetType: "user",
        targetId: userId,
        targetLabel: after?.email ?? before?.email ?? null,
        requestId,
        result: "success",
        beforeSummary: before,
        afterSummary: after,
        metadata: { rpc: data },
      });
      if (!audit.ok) return json({ error: "风险状态已处理，但审计日志写入失败，请联系技术处理。" }, { status: 500 });
      return json({ ok: true, result: data, profile: after });
    }

    if (action === "adjust_balance") {
      const adjustmentType = String(body.adjustmentType ?? "").trim();
      const direction = String(body.direction ?? "").trim();
      const amount = Number(body.amount);
      if (!ADJUSTMENT_TYPES.has(adjustmentType)) return json({ error: "调整类型不合法。" }, { status: 400 });
      if (!DIRECTIONS.has(direction)) return json({ error: "调整方向不合法。" }, { status: 400 });
      if (!Number.isFinite(amount) || amount <= 0) return json({ error: "调整金额必须大于 0。" }, { status: 400 });
      const before = await loadProfile(admin.supabase, userId);
      const { data, error } = await admin.supabase.rpc("super_admin_adjust_user_balance", {
        p_user_id: userId,
        p_adjustment_type: adjustmentType,
        p_direction: direction,
        p_amount: amount,
        p_reason: reason,
        p_request_id: requestId,
      });
      if (error) throw error;
      const after = await loadProfile(admin.supabase, userId);
      const audit = await writeAdminAuditLog({
        request,
        admin: { id: admin.user.id, email: admin.user.email },
        action: "adjust_user_balance",
        module: "users",
        targetType: "user",
        targetId: userId,
        targetLabel: after?.email ?? before?.email ?? null,
        requestId,
        result: "success",
        beforeSummary: { balance: before?.balance ?? null },
        afterSummary: { balance: after?.balance ?? null, adjustmentType, direction, amount },
        metadata: { rpc: data },
      });
      if (!audit.ok) return json({ error: "余额调整已处理，但审计日志写入失败，请联系技术处理。" }, { status: 500 });
      return json({ ok: true, result: data, profile: after });
    }

    if (action === "merge_same_email_guests") {
      if (reason.length < 2) {
        return json({ error: "请填写至少 2 个字的操作原因。" }, { status: 400 });
      }
      const service = getSupabaseServiceRoleClient();
      if (!service) {
        return json({ error: "服务端密钥未配置，无法执行游客账号合并。" }, { status: 503 });
      }
      const authRes = await service.auth.admin.getUserById(userId);
      const authUser = !authRes.error ? authRes.data.user : null;
      if (!authUser) {
        return json({ error: "未找到对应的认证账号，无法合并。" }, { status: 400 });
      }
      const verifiedEmail = String(authUser.email ?? "").trim().toLowerCase();
      const emailConfirmedAt = String(authUser.email_confirmed_at ?? "").trim();
      if (authUser.is_anonymous || !verifiedEmail || isSyntheticGuestEmail(verifiedEmail)) {
        return json({ error: "目标账号为游客或匿名账号，不支持作为合并目标。" }, { status: 400 });
      }
      if (!emailConfirmedAt) {
        return json({ error: "目标账号邮箱尚未完成验证，出于资金安全暂不允许合并。" }, { status: 400 });
      }
      const targetProfile = await loadProfile(service, userId);
      if (!targetProfile) {
        return json({ error: "目标用户资料不存在。" }, { status: 404 });
      }
      if (String(targetProfile.role ?? "") !== "user") {
        return json({ error: "仅支持将同邮箱游客合并至普通注册用户。" }, { status: 400 });
      }
      if (String(targetProfile.account_status ?? "") === "disabled") {
        return json({ error: "目标账号已禁用，不支持合并。" }, { status: 400 });
      }

      const { data: rpcData, error: rpcError } = await service.rpc("merge_same_email_guests_into_registered", {
        p_registered_user_id: userId,
        p_verified_email: verifiedEmail,
      });
      if (rpcError) throw rpcError;

      const payload = (rpcData ?? {}) as Record<string, unknown>;
      const mergedGuests = Number(payload.merged_guests ?? 0) || 0;
      const movedOrders = Number(payload.moved_orders ?? 0) || 0;
      const partiallyClearedGuests = Number(payload.partially_cleared_guests ?? 0) || 0;
      const skippedWithBalance = Array.isArray(payload.skipped_with_balance) ? payload.skipped_with_balance.length : 0;
      const skippedMixedEmail = Array.isArray(payload.skipped_mixed_email) ? payload.skipped_mixed_email.length : 0;
      const skippedUnpaidOnly = Array.isArray(payload.skipped_unpaid_only) ? payload.skipped_unpaid_only.length : 0;

      const audit = await writeAdminAuditLog({
        request,
        admin: { id: admin.user.id, email: admin.user.email },
        action: "user.merge_same_email_guests",
        module: "users",
        targetType: "user",
        targetId: userId,
        targetLabel: verifiedEmail,
        requestId,
        result: "success",
        metadata: {
          reason,
          mergedGuests,
          movedOrders,
          partiallyClearedGuests,
          skippedWithBalance,
          skippedMixedEmail,
          skippedUnpaidOnly,
        },
      });
      if (!audit.ok) {
        return json({ error: "合并已执行，但审计日志写入失败，请联系技术处理。" }, { status: 500 });
      }

      return json({
        ok: true,
        result: {
          mergedGuests,
          movedOrders,
          partiallyClearedGuests,
          skippedWithBalance,
          skippedMixedEmail,
          skippedUnpaidOnly,
        },
      });
    }

    return json({ error: "不支持的用户管理操作。" }, { status: 400 });
  } catch (error) {
    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email },
      action: action || "unknown_user_action",
      module: "users",
      targetType: "user",
      targetId: userId,
      requestId,
      result: "failed",
      errorMessage: error,
      metadata: { action },
    });
    return json(
      { error: toChineseError(error) },
      { status: isUserManagementCompatibilityError(error) ? 503 : 400 }
    );
  }
}

async function loadProfile(supabase: any, userId: string) {
  const { data } = await supabase
    .from("profiles")
    .select("id,email,display_name,role,balance,account_status,risk_status,status_reason,risk_reason,updated_at")
    .eq("id", userId)
    .maybeSingle();
  return data ?? null;
}

function toChineseError(error: unknown) {
  const message = getAuditErrorMessage(error, "操作失败，请稍后重试。");
  if (/permission|policy|unauthorized|forbidden|无后台|无权/i.test(message)) return "无权限执行该操作。";
  if (isUserManagementCompatibilityError(error)) {
    return "用户管理 RPC 兼容合同尚未就绪，请执行对应兼容 Migration 后重试。";
  }
  if (/not found|不存在/i.test(message)) return "用户不存在或数据未初始化。";
  if (/小于 0/.test(message)) return "扣减后余额不能小于 0。";
  if (/金额必须大于 0|amount must be greater/i.test(message)) return "调整金额必须大于 0。";
  return "操作失败，请稍后重试。";
}

function isUserManagementCompatibilityError(error: unknown) {
  const message = getAuditErrorMessage(error, "");
  return /account_status|risk_status|super_admin_(?:update_user|adjust_user_balance)|admin_update_user|admin_adjust_user_balance|schema cache|PGRST|42883|42P01/i.test(message);
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}


