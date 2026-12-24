import { NextResponse } from "next/server";

import { requireApiSuperAdmin } from "@/lib/admin/api-auth";
import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const ALLOWED_ACTIONS = new Set([
  "resolved",
  "waived",
  "deduct_promotion_balance",
]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mapClawbackError(raw: string): { message: string; status: number } {
  if (raw.includes("COMMISSION_NOT_FOUND")) return { message: "未找到对应的返佣记录", status: 404 };
  if (raw.includes("CLAWBACK_NOT_PENDING_REVIEW")) return { message: "该返佣记录当前不处于待追回审核状态或已结清", status: 409 };
  if (raw.includes("INSUFFICIENT_PROMOTION_BALANCE") || raw.includes("INSUFFICIENT_AVAILABLE_COMMISSIONS")) {
    return { message: "该推广人当前可转余额不足，无法执行全额抵扣", status: 409 };
  }
  if (raw.includes("INVALID_CLAWBACK_ACTION")) return { message: "追回处置动作参数无效", status: 400 };
  if (raw.includes("admin_resolve_referral_clawback")) return { message: "返佣追回数据库函数尚未初始化", status: 503 };
  return { message: "处理返佣追回失败，请稍后重试", status: 500 };
}

export async function POST(
  request: Request,
  context: { params: Promise<{ commissionId: string }> }
) {
  const auth = await requireApiSuperAdmin({ request });
  if (!auth.ok) return auth.response;

  const limit = checkRateLimit(
    "admin_write",
    getAdminRateLimitKey(auth.user.id, "resolve_referral_clawback")
  );
  if (!limit.allowed) return limit.response!;

  const { commissionId } = await context.params;
  if (!commissionId || !UUID_RE.test(commissionId)) {
    return NextResponse.json({ error: "返佣记录 ID 无效" }, { status: 400 });
  }

  const body = (await request.json().catch(() => null)) as {
    action?: unknown;
    note?: unknown;
  } | null;

  const action = String(body?.action ?? "").trim().toLowerCase();
  if (!ALLOWED_ACTIONS.has(action)) {
    return NextResponse.json(
      { error: "action 仅支持 resolved / waived / deduct_promotion_balance" },
      { status: 400 }
    );
  }

  const note =
    typeof body?.note === "string" ? body.note.trim().slice(0, 300) : null;

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return NextResponse.json({ error: "服务角色客户端未配置" }, { status: 500 });
  }

  const { data, error } = await service.rpc(
    "admin_resolve_referral_clawback",
    {
      p_commission_id: commissionId,
      p_action: action,
      p_operator_id: auth.user.id,
      p_note: note,
    }
  );

  if (error) {
    await writeAdminAuditLog({
      request,
      admin: { id: auth.user.id, email: auth.user.email },
      action: "resolve_referral_clawback",
      module: "users",
      targetType: "referral_commission",
      targetId: commissionId,
      result: "failed",
      errorMessage: error.message,
      metadata: { action, note },
    });
    const mapped = mapClawbackError(error.message ?? "");
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }

  await writeAdminAuditLog({
    request,
    admin: { id: auth.user.id, email: auth.user.email },
    action: "resolve_referral_clawback",
    module: "users",
    targetType: "referral_commission",
    targetId: commissionId,
    result: "success",
    afterSummary: data,
    metadata: { action, note },
  });

  return NextResponse.json({ ok: true, result: data });
}
