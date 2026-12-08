import { NextResponse } from "next/server";

import { requireApiAdmin } from "@/lib/admin/api-auth";
import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import {
  isValueAddedServiceSchemaMissing,
  normalizeRightsSummary,
  VALUE_ADDED_SERVICE_CODE_RE,
} from "@/lib/addons/value-added-service";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PATCH(request: Request, context: RouteContext) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;

  const limit = checkRateLimit("admin_write", getAdminRateLimitKey(admin.user.id, "value_added_service_update"));
  if (!limit.allowed) return limit.response!;

  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "无效的服务 ID" }, { status: 400 });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "无效的请求参数" }, { status: 400 });
  }

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };

  if (body.code !== undefined) {
    const code = String(body.code ?? "").trim().toLowerCase();
    if (!VALUE_ADDED_SERVICE_CODE_RE.test(code)) {
      return NextResponse.json({ error: "服务编码格式无效" }, { status: 400 });
    }
    patch.code = code;
  }
  if (body.name !== undefined) {
    const name = String(body.name ?? "").trim();
    if (!name || name.length > 80) {
      return NextResponse.json({ error: "服务名称不能为空且不超过 80 字" }, { status: 400 });
    }
    patch.name = name;
  }
  if (body.short_description !== undefined || body.shortDescription !== undefined) {
    patch.short_description = String(body.short_description ?? body.shortDescription ?? "").trim().slice(0, 300);
  }
  if (body.rights_summary !== undefined || body.rightsSummary !== undefined) {
    patch.rights_summary = normalizeRightsSummary(body.rights_summary ?? body.rightsSummary);
  }
  if (body.default_price !== undefined || body.defaultPrice !== undefined) {
    const p = Number(body.default_price ?? body.defaultPrice);
    if (!Number.isFinite(p) || p < 0 || p > 99999) {
      return NextResponse.json({ error: "默认售价必须在 0 ~ 99999 之间" }, { status: 400 });
    }
    patch.default_price = Number(p.toFixed(2));
  }
  if (body.warranty_days !== undefined || body.warrantyDays !== undefined) {
    const d = Number(body.warranty_days ?? body.warrantyDays);
    if (!Number.isInteger(d) || d < 0 || d > 3650) {
      return NextResponse.json({ error: "质保天数必须是 0 ~ 3650 的整数" }, { status: 400 });
    }
    patch.warranty_days = d;
  }
  if (body.replacement_limit !== undefined || body.replacementLimit !== undefined) {
    const r = Number(body.replacement_limit ?? body.replacementLimit);
    if (!Number.isInteger(r) || r < 0 || r > 100) {
      return NextResponse.json({ error: "质保补发上限必须是 0 ~ 100 的整数" }, { status: 400 });
    }
    patch.replacement_limit = r;
  }
  if (body.is_active !== undefined || body.isActive !== undefined) {
    patch.is_active = Boolean(body.is_active ?? body.isActive);
  }
  if (body.sort_order !== undefined || body.sortOrder !== undefined) {
    const s = Number(body.sort_order ?? body.sortOrder);
    if (Number.isFinite(s)) patch.sort_order = Math.trunc(s);
  }

  const client = getSupabaseServiceRoleClient() ?? admin.supabase;
  const { data: beforeRow } = await client.from("value_added_services").select("*").eq("id", id).maybeSingle();
  if (!beforeRow) {
    return NextResponse.json({ error: "增值服务模板不存在" }, { status: 404 });
  }

  const { data, error } = await client
    .from("value_added_services")
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();

  if (error) {
    if (isValueAddedServiceSchemaMissing(error)) {
      return NextResponse.json({ error: "增值服务数据表尚未初始化" }, { status: 503 });
    }
    if (error.code === "23505") {
      return NextResponse.json({ error: "服务编码已存在" }, { status: 409 });
    }
    return NextResponse.json({ error: "更新增值服务失败" }, { status: 500 });
  }

  await writeAdminAuditLog({
    request,
    admin: { id: admin.user.id, email: admin.user.email },
    action: "update_value_added_service",
    module: "products",
    targetType: "value_added_service",
    targetId: id,
    targetLabel: String(data.name ?? data.code ?? id),
    result: "success",
    beforeSummary: {
      name: beforeRow.name,
      default_price: beforeRow.default_price,
      is_active: beforeRow.is_active,
      warranty_days: beforeRow.warranty_days,
    },
    afterSummary: {
      name: data.name,
      default_price: data.default_price,
      is_active: data.is_active,
      warranty_days: data.warranty_days,
    },
  });

  return NextResponse.json({ service: data });
}

export async function DELETE(request: Request, context: RouteContext) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;

  const limit = checkRateLimit("admin_write", getAdminRateLimitKey(admin.user.id, "value_added_service_delete"));
  if (!limit.allowed) return limit.response!;

  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "无效的服务 ID" }, { status: 400 });
  }

  const client = getSupabaseServiceRoleClient() ?? admin.supabase;
  const { count: bindingCount, error: bindCheckErr } = await client
    .from("product_value_added_services")
    .select("id", { count: "exact", head: true })
    .eq("service_id", id);

  if (bindCheckErr && isValueAddedServiceSchemaMissing(bindCheckErr)) {
    return NextResponse.json({ error: "增值服务数据表尚未初始化" }, { status: 503 });
  }

  if ((bindingCount ?? 0) > 0) {
    return NextResponse.json(
      { error: `该增值服务仍绑定了 ${bindingCount} 个商品，请先在商品编辑中解绑，或直接将其设为停用。` },
      { status: 409 }
    );
  }

  const { data: deleted, error } = await client
    .from("value_added_services")
    .delete()
    .eq("id", id)
    .select("id,code,name")
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: "删除增值服务失败" }, { status: 500 });
  }
  if (!deleted) {
    return NextResponse.json({ error: "增值服务模板不存在" }, { status: 404 });
  }

  await writeAdminAuditLog({
    request,
    admin: { id: admin.user.id, email: admin.user.email },
    action: "delete_value_added_service",
    module: "products",
    targetType: "value_added_service",
    targetId: id,
    targetLabel: `${deleted.name} (${deleted.code})`,
    result: "success",
  });

  return NextResponse.json({ ok: true, id });
}
