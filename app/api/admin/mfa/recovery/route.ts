import { NextResponse } from "next/server";

import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { executeAdminMfaRecoveryUnbind } from "@/lib/auth/admin-mfa-recovery-core.mjs";
import {
  adminAuthErrorResponse,
  assertAdminHostAllowed,
  getServerAdminContext,
} from "@/lib/auth/require-admin";
import { notifyTelegramAdminAlert } from "@/lib/notifications/telegram";
import {
  checkRateLimit,
  getAdminRateLimitKey,
  getClientIp,
  getRequestSourceKey,
  readBoundedJsonBody,
} from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

function noStoreJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

/**
 * POST /api/admin/mfa/recovery
 * Spec v1.1 §4.2 closed-loop recovery unbind (NEVER issues a bypass cookie!):
 *   1. Host guard + IP rate limit + active admin auth + user rate limit
 *   2. Atomically consume 1 unused recovery code (SHA-256)
 *   3. Delete lost TOTP factor(s) via supabaseServiceRole.auth.admin.mfa.deleteFactor
 *   4. Immediately revoke all remaining unused recovery codes for this admin
 *   5. Write admin_audit_logs (NEVER plaintext code) + send Telegram security alert
 *   6. Return nextUrl="/admin/security?setup=required" for mandatory re-enrollment
 */
export async function POST(request: Request) {
  // 0. Host isolation guard first (404 on non-ADMIN_HOST before exposing rate limit or auth)
  const hostFailure = await assertAdminHostAllowed(request);
  if (hostFailure) {
    return new NextResponse(null, { status: 404 });
  }

  // 1a. Strict IP rate limit
  const ipRate = checkRateLimit("admin_mfa_recovery_ip", getRequestSourceKey(request));
  if (!ipRate.allowed) {
    await writeAdminAuditLog({
      request,
      action: "admin_mfa_recovery_unbind",
      module: "system",
      result: "denied",
      errorCode: "RATE_LIMITED_IP",
      errorMessage: "恢复码验证触发 IP 维度频控",
    });
    return ipRate.response!;
  }

  // 1b. Active admin identity check (explicitly whitelisted for aal1 -> aal2 recovery)
  const admin = await getServerAdminContext({ request, mfaMode: "allow_recovery" });
  if (!admin.ok) {
    return adminAuthErrorResponse(admin);
  }

  // 1c. Strict per-admin-account rate limit
  const userRate = checkRateLimit(
    "admin_mfa_recovery_user",
    getAdminRateLimitKey(admin.user.id, "mfa_recovery")
  );
  if (!userRate.allowed) {
    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email ?? null },
      action: "admin_mfa_recovery_unbind",
      module: "system",
      targetType: "admin_user",
      targetId: admin.user.id,
      targetLabel: admin.user.email ?? admin.user.id,
      result: "denied",
      errorCode: "RATE_LIMITED_USER",
      errorMessage: "恢复码验证触发管理员账号维度频控",
    });
    return userRate.response!;
  }

  const parsedBody = await readBoundedJsonBody<{ recoveryCode?: unknown; code?: unknown }>(request, 4096);
  if (!parsedBody.ok) return parsedBody.response;

  const serviceClient = getSupabaseServiceRoleClient();
  if (!serviceClient) {
    return noStoreJson({ error: "服务端密钥未配置，无法执行恢复码解绑", code: "SERVICE_ROLE_MISSING" }, 500);
  }

  const submittedCode = parsedBody.data.recoveryCode ?? parsedBody.data.code;
  const clientIp = getClientIp(request);

  const outcome = await executeAdminMfaRecoveryUnbind({
    userId: admin.user.id,
    userEmail: admin.user.email ?? null,
    recoveryCode: submittedCode,

    consumeCode: async (userId, codeHash) => {
      const { data, error } = await serviceClient.rpc("consume_admin_mfa_recovery_code", {
        p_user_id: userId,
        p_code_hash: codeHash,
      });
      if (error) return { consumedId: null, error };
      return { consumedId: typeof data === "string" && data ? data : null };
    },

    listFactors: async (userId) => {
      const { data, error } = await serviceClient.auth.admin.mfa.listFactors({ userId });
      if (error) return { factors: [], error };
      return { factors: data?.factors ?? [] };
    },

    deleteFactor: async ({ id, userId }) => {
      const { error } = await serviceClient.auth.admin.mfa.deleteFactor({ id, userId });
      return { error: error ?? undefined };
    },

    revokeRemainingCodes: async (userId) => {
      const { data, error } = await serviceClient.rpc("revoke_admin_mfa_recovery_codes", {
        p_user_id: userId,
      });
      if (error) return { revokedCount: 0, error };
      return { revokedCount: Number(data ?? 0) };
    },

    writeAudit: async (entry) => {
      await writeAdminAuditLog({
        request,
        admin: { id: admin.user.id, email: admin.user.email ?? null },
        action: "admin_mfa_recovery_unbind",
        module: "system",
        targetType: "admin_user",
        targetId: admin.user.id,
        targetLabel: admin.user.email ?? admin.user.id,
        result: entry.result,
        errorCode: entry.errorCode ?? null,
        errorMessage: entry.errorMessage ?? null,
        metadata: entry.metadata ?? {},
      });
    },

    sendAlert: async ({ deletedFactorCount, revokedRemainingCount, revokeWarning, failed, reason }) => {
      await notifyTelegramAdminAlert(
        {
          severity: "critical",
          category: "管理员安全",
          title: failed
            ? "管理员恢复码解绑 TOTP 2FA 异常失败"
            : revokeWarning
              ? "管理员使用恢复码解绑 TOTP 2FA（旧恢复码撤销失败）"
              : "管理员使用恢复码解绑 TOTP 2FA",
          summary: failed
            ? `管理员已消耗 1 枚恢复码，但卸载旧 TOTP Factor 失败（${reason ?? "unknown"}），请立即核查。`
            : revokeWarning
              ? "管理员账号已使用 1 枚一次性恢复码解除原 TOTP 验证器，需立即重新绑定 2FA。注意：剩余旧恢复码撤销失败，请立即在后台重新生成恢复码。"
              : "管理员账号已使用 1 枚一次性恢复码解除原 TOTP 验证器，并已自动撤销其余所有旧恢复码，需立即重新绑定 2FA。",
          details: [
            { label: "管理员", value: admin.user.email ?? admin.user.id },
            { label: "来源 IP", value: clientIp },
            { label: "已解绑 Factor 数", value: String(deletedFactorCount) },
            {
              label: "已撤销剩余旧恢复码",
              value: revokeWarning
                ? "撤销失败（注意：剩余旧恢复码撤销失败，请立即在后台重新生成恢复码）"
                : String(revokedRemainingCount),
            },
          ],
          actionHint: revokeWarning
            ? "注意：剩余旧恢复码撤销失败，请立即在后台重新生成恢复码；如非站长本人操作，请立即停用该管理员账号并排查登录凭证！"
            : "如非站长本人操作，请立即在后台停用该管理员账号并排查登录凭证！",
        },
        serviceClient
      );
    },
  });

  if (!outcome.ok) {
    return noStoreJson({ error: outcome.error, code: outcome.code }, outcome.status);
  }

  return noStoreJson({
    ok: true,
    deletedFactorCount: outcome.deletedFactorCount,
    revokedRemainingCount: outcome.revokedRemainingCount,
    nextUrl: outcome.nextUrl,
  });
}
