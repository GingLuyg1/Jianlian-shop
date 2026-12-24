import { NextResponse } from "next/server";

import { requireApiSuperAdmin } from "@/lib/admin/api-auth";
import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mapReferralRiskError(raw: string): string {
  if (raw.includes("REFERRAL_NOT_FOUND")) return "未找到对应的推广关系记录";
  if (raw.includes("INVALID_REFERRAL_RISK_FLAG")) return "风控状态参数无效";
  if (raw.includes("admin_update_referral_risk_and_recalc")) return "返佣风控数据库函数尚未初始化";
  return "更新推广关系风控状态失败，请稍后重试";
}

export async function POST(
  request: Request,
  context: { params: Promise<{ referralId: string }> }
) {
  const auth = await requireApiSuperAdmin({ request });
  if (!auth.ok) return auth.response;

  const limit = checkRateLimit(
    "admin_write",
    getAdminRateLimitKey(auth.user.id, "update_referral_risk")
  );
  if (!limit.allowed) return limit.response!;

  const { referralId } = await context.params;
  if (!referralId || !UUID_RE.test(referralId)) {
    return NextResponse.json({ error: "邀请关系 ID 无效" }, { status: 400 });
  }

  const body = (await request.json().catch(() => null)) as {
    riskFlag?: unknown;
    riskReason?: unknown;
    cancelUnwithdrawn?: unknown;
  } | null;

  const riskFlag = String(body?.riskFlag ?? "").trim().toLowerCase();
  if (riskFlag !== "clean" && riskFlag !== "manual_blocked") {
    return NextResponse.json(
      { error: "riskFlag 仅支持 clean 或 manual_blocked" },
      { status: 400 }
    );
  }

  const riskReason =
    typeof body?.riskReason === "string"
      ? body.riskReason.trim().slice(0, 200)
      : null;
  const cancelUnwithdrawn = body?.cancelUnwithdrawn !== false;

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return NextResponse.json({ error: "服务角色客户端未配置" }, { status: 500 });
  }

  const { data, error } = await service.rpc(
    "admin_update_referral_risk_and_recalc",
    {
      p_referral_id: referralId,
      p_risk_flag: riskFlag,
      p_risk_reason: riskReason,
      p_cancel_unwithdrawn: cancelUnwithdrawn,
    }
  );

  if (error) {
    await writeAdminAuditLog({
      request,
      admin: { id: auth.user.id, email: auth.user.email },
      action: "update_referral_risk",
      module: "users",
      targetType: "referral",
      targetId: referralId,
      result: "failed",
      errorMessage: error.message,
      metadata: { riskFlag, cancelUnwithdrawn },
    });
    return NextResponse.json(
      { error: mapReferralRiskError(error.message ?? "") },
      { status: 400 }
    );
  }

  await writeAdminAuditLog({
    request,
    admin: { id: auth.user.id, email: auth.user.email },
    action: "update_referral_risk",
    module: "users",
    targetType: "referral",
    targetId: referralId,
    result: "success",
    afterSummary: data,
    metadata: { riskFlag, riskReason, cancelUnwithdrawn },
  });

  return NextResponse.json({ ok: true, result: data });
}
