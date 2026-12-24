import { NextResponse } from "next/server";

import { requireApiSuperAdmin } from "@/lib/admin/api-auth";
import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const auth = await requireApiSuperAdmin({ request });
  if (!auth.ok) return auth.response;

  const limit = checkRateLimit(
    "admin_write",
    getAdminRateLimitKey(auth.user.id, "mature_referral_commissions")
  );
  if (!limit.allowed) return limit.response!;

  const body = (await request.json().catch(() => null)) as {
    limit?: unknown;
  } | null;
  const rawLimit = Number(body?.limit ?? 200);
  const batchLimit = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(Math.trunc(rawLimit), 1000))
    : 200;

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return NextResponse.json({ error: "服务角色客户端未配置" }, { status: 500 });
  }

  const { data, error } = await service.rpc(
    "mature_due_referral_commissions_batch",
    {
      p_limit: batchLimit,
    }
  );

  if (error) {
    await writeAdminAuditLog({
      request,
      admin: { id: auth.user.id, email: auth.user.email },
      action: "mature_referral_commissions",
      module: "users",
      targetType: "referral_commissions",
      result: "failed",
      errorMessage: error.message,
      metadata: { batchLimit },
    });
    return NextResponse.json(
      { error: "执行到期返佣成熟失败，请稍后重试" },
      { status: 500 }
    );
  }

  await writeAdminAuditLog({
    request,
    admin: { id: auth.user.id, email: auth.user.email },
    action: "mature_referral_commissions",
    module: "users",
    targetType: "referral_commissions",
    result: "success",
    afterSummary: data,
    metadata: { batchLimit },
  });

  return NextResponse.json({ ok: true, result: data });
}
