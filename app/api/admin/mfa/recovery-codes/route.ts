import { NextResponse } from "next/server";

import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import {
  ADMIN_MFA_RECOVERY_CODE_COUNT,
  generateRecoveryCodeSet,
} from "@/lib/auth/admin-mfa-recovery-core.mjs";
import { getAdminMfaAssuranceLevel, getServerAdminContext } from "@/lib/auth/require-admin";
import {
  checkRateLimit,
  getAdminRateLimitKey,
  getRequestSourceKey,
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
 * POST /api/admin/mfa/recovery-codes
 * Generates (or regenerates) 8 one-time recovery codes for the authenticated admin.
 * Strictly requires:
 *   1. Valid ADMIN_HOST (404 otherwise) & active admin authorization
 *   2. At least one verified TOTP factor
 *   3. Current session assurance level === "aal2" (regardless of ADMIN_REQUIRE_2FA)
 * Stores ONLY SHA-256 hashes via atomic RPC replace_admin_mfa_recovery_codes.
 */
export async function POST(request: Request) {
  const admin = await getServerAdminContext({ request, mfaMode: "allow_enroll" });
  if (!admin.ok) {
    if (admin.status === 404) {
      return new NextResponse(null, { status: 404 });
    }
    return noStoreJson(
      { error: admin.message, ...(admin.code ? { code: admin.code } : {}) },
      admin.status
    );
  }

  const ipRate = checkRateLimit("admin_mfa_codes_generate", getRequestSourceKey(request));
  if (!ipRate.allowed) return ipRate.response!;
  const userRate = checkRateLimit(
    "admin_mfa_codes_generate",
    getAdminRateLimitKey(admin.user.id, "mfa_codes_generate")
  );
  if (!userRate.allowed) return userRate.response!;

  const [aal, factorsResult] = await Promise.all([
    getAdminMfaAssuranceLevel(admin.supabase),
    admin.supabase.auth.mfa.listFactors(),
  ]);

  if (factorsResult.error || aal.error) {
    return noStoreJson({ error: "无法核验当前 2FA 状态，请刷新后重试", code: "MFA_STATUS_UNAVAILABLE" }, 503);
  }

  const verifiedTotpFactors = (factorsResult.data?.totp ?? []).filter((f) => f.status === "verified");
  if (verifiedTotpFactors.length === 0) {
    return noStoreJson(
      { error: "请先完成 TOTP 验证器绑定后再生成一次性恢复码", code: "TOTP_NOT_ENROLLED" },
      400
    );
  }

  // Strictly require aal2 for generating or regenerating recovery codes.
  if (aal.currentLevel !== "aal2") {
    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email ?? null },
      action: "admin_mfa_generate_recovery_codes",
      module: "system",
      targetType: "admin_user",
      targetId: admin.user.id,
      targetLabel: admin.user.email ?? admin.user.id,
      result: "denied",
      errorCode: "MFA_REQUIRED",
      errorMessage: "生成或重生成恢复码需要完成 aal2 验证",
    });
    return noStoreJson(
      { error: "生成或重生成恢复码前必须先通过两步验证（aal2）", code: "MFA_REQUIRED" },
      403
    );
  }

  const serviceClient = getSupabaseServiceRoleClient();
  if (!serviceClient) {
    return noStoreJson({ error: "服务端密钥未配置，无法保存恢复码", code: "SERVICE_ROLE_MISSING" }, 500);
  }

  const { codes, hashes } = generateRecoveryCodeSet(ADMIN_MFA_RECOVERY_CODE_COUNT);
  const { error: rpcError } = await serviceClient.rpc("replace_admin_mfa_recovery_codes", {
    p_user_id: admin.user.id,
    p_code_hashes: hashes,
  });

  if (rpcError) {
    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email ?? null },
      action: "admin_mfa_generate_recovery_codes",
      module: "system",
      targetType: "admin_user",
      targetId: admin.user.id,
      targetLabel: admin.user.email ?? admin.user.id,
      result: "failed",
      errorCode: "RECOVERY_CODES_SAVE_FAILED",
      errorMessage: "保存恢复码哈希失败",
    });
    return noStoreJson(
      { error: "保存恢复码失败，请确认数据库迁移 admin_mfa_recovery_codes 已执行", code: "RECOVERY_CODES_SAVE_FAILED" },
      500
    );
  }

  await writeAdminAuditLog({
    request,
    admin: { id: admin.user.id, email: admin.user.email ?? null },
    action: "admin_mfa_generate_recovery_codes",
    module: "system",
    targetType: "admin_user",
    targetId: admin.user.id,
    targetLabel: admin.user.email ?? admin.user.id,
    result: "success",
    metadata: {
      generatedCount: codes.length,
    },
  });

  return noStoreJson({
    ok: true,
    codes,
    count: codes.length,
    generatedAt: new Date().toISOString(),
  });
}
