import { NextResponse } from "next/server";

import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { runAdminLookup } from "@/lib/admin/lookup-service";
import { getServerAdminContext } from "@/lib/auth/require-admin";
import { isUuid, maskBusinessKeyword, normalizeBusinessKeyword } from "@/lib/business/business-ids";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const admin = await getServerAdminContext();
  if (!admin.ok) {
    await writeAdminAuditLog({
      request,
      action: "admin_lookup",
      module: "orders",
      targetType: "lookup",
      result: "denied",
      errorMessage: admin.message,
    });
    return NextResponse.json({ error: admin.message }, { status: admin.status });
  }

  const limit = checkRateLimit("admin_lookup", getAdminRateLimitKey(admin.user.id, "admin_lookup"));
  if (!limit.allowed) return limit.response!;

  const url = new URL(request.url);
  const q = normalizeBusinessKeyword(url.searchParams.get("q"));
  const kindParam = (url.searchParams.get("kind") ?? "").trim().toLowerCase();
  const idParam = (url.searchParams.get("id") ?? "").trim();

  const kind: "order" | "recharge" | null =
    kindParam === "order" || kindParam === "recharge" ? kindParam : null;

  if (idParam && !isUuid(idParam)) {
    return NextResponse.json({ error: "无效的记录标识" }, { status: 400 });
  }
  if (!idParam && q && q.length < 2) {
    return NextResponse.json({ error: "请输入至少 2 个字符进行查单" }, { status: 400 });
  }
  if (q.length > 100) {
    return NextResponse.json({ error: "查询关键词过长" }, { status: 400 });
  }

  const serviceClient = getSupabaseServiceRoleClient();
  if (!serviceClient) {
    return NextResponse.json({ error: "服务端数据库权限未配置，无法执行聚合查单。" }, { status: 503 });
  }

  try {
    const isSuperAdmin = admin.adminAuthorization?.admin_level === "super_admin";
    const payload = await runAdminLookup(serviceClient, {
      q,
      kind,
      id: idParam || null,
      isSuperAdmin,
    });

    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email },
      action: "admin_lookup",
      module: "orders",
      targetType: payload.selected?.kind ?? "lookup",
      targetId: payload.selected?.id ?? null,
      targetLabel:
        payload.selected?.kind === "order"
          ? payload.selected.orderNo
          : payload.selected?.kind === "recharge"
            ? payload.selected.rechargeNo
            : null,
      result: "success",
      metadata: {
        keyword: q ? maskBusinessKeyword(q) : null,
        classifiedKind: payload.classified.kind,
        candidateCount: payload.candidates.length,
      },
    });

    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (err) {
    console.error("[AdminLookup] failed", err instanceof Error ? err.message : err);
    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email },
      action: "admin_lookup",
      module: "orders",
      targetType: "lookup",
      result: "failed",
      errorMessage: "聚合查单失败",
      metadata: { keyword: q ? maskBusinessKeyword(q) : null },
    });
    return NextResponse.json({ error: "查单失败，请稍后重试。" }, { status: 500 });
  }
}
