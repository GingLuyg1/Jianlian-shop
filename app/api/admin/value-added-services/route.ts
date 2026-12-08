import { NextResponse } from "next/server";

import { requireApiAdmin } from "@/lib/admin/api-auth";
import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import {
  isValueAddedServiceSchemaMissing,
  normalizeRightsSummary,
  VALUE_ADDED_SERVICE_CODE_RE,
  type AdminValueAddedServiceTemplate,
} from "@/lib/addons/value-added-service";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

function normalizeTemplateRow(row: Record<string, unknown>, boundCount = 0): AdminValueAddedServiceTemplate & { bound_product_count: number } {
  return {
    id: String(row.id),
    code: String(row.code ?? ""),
    name: String(row.name ?? ""),
    short_description: String(row.short_description ?? ""),
    rights_summary: normalizeRightsSummary(row.rights_summary),
    default_price: Number(Number(row.default_price ?? 0).toFixed(2)),
    warranty_days: Math.max(0, Math.trunc(Number(row.warranty_days ?? 0) || 0)),
    replacement_limit: Math.max(0, Math.trunc(Number(row.replacement_limit ?? 0) || 0)),
    is_active: row.is_active !== false,
    sort_order: Math.trunc(Number(row.sort_order ?? 100) || 100),
    metadata:
      row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
        ? (row.metadata as Record<string, unknown>)
        : {},
    created_at: String(row.created_at ?? ""),
    updated_at: String(row.updated_at ?? ""),
    bound_product_count: boundCount,
  };
}

export async function GET() {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;

  const client = getSupabaseServiceRoleClient() ?? admin.supabase;
  const [{ data: services, error: servicesError }, { data: bindings, error: bindingsError }] = await Promise.all([
    client
      .from("value_added_services")
      .select("id,code,name,short_description,rights_summary,default_price,warranty_days,replacement_limit,is_active,sort_order,metadata,created_at,updated_at")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true }),
    client
      .from("product_value_added_services")
      .select("service_id,enabled"),
  ]);

  if (servicesError) {
    if (isValueAddedServiceSchemaMissing(servicesError)) {
      return NextResponse.json({
        services: [],
        schemaReady: false,
        message: "增值服务数据表尚未执行 Migration，请先在 Supabase SQL Editor 执行最新 Migration。",
      });
    }
    return NextResponse.json({ error: "增值服务列表加载失败" }, { status: 500 });
  }

  const boundCountMap = new Map<string, number>();
  if (!bindingsError && Array.isArray(bindings)) {
    for (const row of bindings as Array<{ service_id?: string; enabled?: boolean }>) {
      if (row.service_id && row.enabled !== false) {
        boundCountMap.set(row.service_id, (boundCountMap.get(row.service_id) ?? 0) + 1);
      }
    }
  }

  return NextResponse.json({
    schemaReady: true,
    services: ((services ?? []) as Array<Record<string, unknown>>).map((row) =>
      normalizeTemplateRow(row, boundCountMap.get(String(row.id)) ?? 0)
    ),
  });
}

export async function POST(request: Request) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;

  const limit = checkRateLimit("admin_write", getAdminRateLimitKey(admin.user.id, "value_added_service_create"));
  if (!limit.allowed) return limit.response!;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "无效的请求参数" }, { status: 400 });
  }

  const code = String(body.code ?? "").trim().toLowerCase();
  const name = String(body.name ?? "").trim();
  const shortDescription = String(body.short_description ?? body.shortDescription ?? "").trim().slice(0, 300);
  const rightsSummary = normalizeRightsSummary(body.rights_summary ?? body.rightsSummary);
  const defaultPriceRaw = Number(body.default_price ?? body.defaultPrice ?? 0);
  const warrantyDaysRaw = Number(body.warranty_days ?? body.warrantyDays ?? 0);
  const replacementLimitRaw = Number(body.replacement_limit ?? body.replacementLimit ?? 0);
  const sortOrderRaw = Number(body.sort_order ?? body.sortOrder ?? 100);
  const isActive = body.is_active !== false && body.isActive !== false;

  if (!VALUE_ADDED_SERVICE_CODE_RE.test(code)) {
    return NextResponse.json(
      { error: "服务编码仅允许小写字母、数字、连字符和下划线（2~64位）", code: "INVALID_SERVICE_CODE" },
      { status: 400 }
    );
  }
  if (!name || name.length > 80) {
    return NextResponse.json({ error: "服务名称不能为空且不超过 80 字" }, { status: 400 });
  }
  if (!Number.isFinite(defaultPriceRaw) || defaultPriceRaw < 0 || defaultPriceRaw > 99999) {
    return NextResponse.json({ error: "默认售价必须是 0 ~ 99999 之间的有效金额" }, { status: 400 });
  }
  if (!Number.isInteger(warrantyDaysRaw) || warrantyDaysRaw < 0 || warrantyDaysRaw > 3650) {
    return NextResponse.json({ error: "质保天数必须是 0 ~ 3650 之间的整数" }, { status: 400 });
  }
  if (!Number.isInteger(replacementLimitRaw) || replacementLimitRaw < 0 || replacementLimitRaw > 100) {
    return NextResponse.json({ error: "质保补发次数上限必须是 0 ~ 100 之间的整数" }, { status: 400 });
  }
  const sortOrder = Number.isFinite(sortOrderRaw) ? Math.trunc(sortOrderRaw) : 100;
  const defaultPrice = Number(defaultPriceRaw.toFixed(2));

  const client = getSupabaseServiceRoleClient() ?? admin.supabase;
  const { data, error } = await client
    .from("value_added_services")
    .insert({
      code,
      name,
      short_description: shortDescription,
      rights_summary: rightsSummary,
      default_price: defaultPrice,
      warranty_days: warrantyDaysRaw,
      replacement_limit: replacementLimitRaw,
      is_active: isActive,
      sort_order: sortOrder,
      metadata:
        body.metadata && typeof body.metadata === "object" && !Array.isArray(body.metadata)
          ? body.metadata
          : {},
    })
    .select("*")
    .single();

  if (error) {
    if (isValueAddedServiceSchemaMissing(error)) {
      return NextResponse.json(
        { error: "增值服务数据表尚未初始化，请先执行数据库 Migration" },
        { status: 503 }
      );
    }
    if (error.code === "23505") {
      return NextResponse.json({ error: "服务编码已存在，请更换编码", code: "DUPLICATE_SERVICE_CODE" }, { status: 409 });
    }
    return NextResponse.json({ error: "创建增值服务失败" }, { status: 500 });
  }

  await writeAdminAuditLog({
    request,
    admin: { id: admin.user.id, email: admin.user.email },
    action: "create_value_added_service",
    module: "products",
    targetType: "value_added_service",
    targetId: String(data.id),
    targetLabel: `${name} (${code})`,
    result: "success",
    afterSummary: { code, name, default_price: defaultPrice, warranty_days: warrantyDaysRaw, is_active: isActive },
  });

  return NextResponse.json({ service: normalizeTemplateRow(data as Record<string, unknown>, 0) }, { status: 201 });
}
