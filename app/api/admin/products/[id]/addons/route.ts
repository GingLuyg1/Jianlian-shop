import { NextResponse } from "next/server";

import { requireApiAdmin } from "@/lib/admin/api-auth";
import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import {
  isValueAddedServiceSchemaMissing,
  normalizeRightsSummary,
} from "@/lib/addons/value-added-service";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_request: Request, context: RouteContext) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;

  const { id: productId } = await context.params;
  if (!UUID_RE.test(productId)) {
    return NextResponse.json({ error: "无效的商品 ID" }, { status: 400 });
  }

  const client = getSupabaseServiceRoleClient() ?? admin.supabase;
  const [{ data: services, error: servicesErr }, { data: bindings, error: bindingsErr }] = await Promise.all([
    client
      .from("value_added_services")
      .select("id,code,name,short_description,rights_summary,default_price,warranty_days,replacement_limit,is_active,sort_order")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true }),
    client
      .from("product_value_added_services")
      .select("id,product_id,service_id,enabled,override_price,sort_order")
      .eq("product_id", productId)
      .order("sort_order", { ascending: true }),
  ]);

  if (servicesErr || bindingsErr) {
    if (isValueAddedServiceSchemaMissing(servicesErr) || isValueAddedServiceSchemaMissing(bindingsErr)) {
      return NextResponse.json({
        schemaReady: false,
        templates: [],
        bindings: [],
      });
    }
    return NextResponse.json({ error: "读取商品增值服务绑定失败" }, { status: 500 });
  }

  return NextResponse.json({
    schemaReady: true,
    templates: ((services ?? []) as Array<Record<string, unknown>>).map((row) => ({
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
    })),
    bindings: ((bindings ?? []) as Array<Record<string, unknown>>).map((row) => ({
      id: String(row.id),
      product_id: String(row.product_id),
      service_id: String(row.service_id),
      enabled: row.enabled !== false,
      override_price:
        row.override_price === null || row.override_price === undefined
          ? null
          : Number(Number(row.override_price).toFixed(2)),
      sort_order: Math.trunc(Number(row.sort_order ?? 100) || 100),
    })),
  });
}

type BindingInputItem = {
  service_id?: string;
  serviceId?: string;
  enabled?: boolean;
  override_price?: number | string | null;
  overridePrice?: number | string | null;
  sort_order?: number;
  sortOrder?: number;
};

export async function PUT(request: Request, context: RouteContext) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;

  const limit = checkRateLimit("admin_write", getAdminRateLimitKey(admin.user.id, "product_addons_save"));
  if (!limit.allowed) return limit.response!;

  const { id: productId } = await context.params;
  if (!UUID_RE.test(productId)) {
    return NextResponse.json({ error: "无效的商品 ID" }, { status: 400 });
  }

  const body = (await request.json().catch(() => null)) as { bindings?: BindingInputItem[] } | null;
  if (!body || !Array.isArray(body.bindings)) {
    return NextResponse.json({ error: "bindings 参数必须为数组" }, { status: 400 });
  }

  const normalizedRows: Array<{
    product_id: string;
    service_id: string;
    enabled: boolean;
    override_price: number | null;
    sort_order: number;
    updated_at: string;
  }> = [];
  const seen = new Set<string>();
  const nowIso = new Date().toISOString();

  for (let i = 0; i < body.bindings.length; i++) {
    const item = body.bindings[i];
    const serviceId = String(item?.service_id ?? item?.serviceId ?? "").trim().toLowerCase();
    if (!UUID_RE.test(serviceId)) {
      return NextResponse.json({ error: `第 ${i + 1} 项 service_id 格式无效` }, { status: 400 });
    }
    if (seen.has(serviceId)) continue;
    seen.add(serviceId);

    const rawOverride = item?.override_price ?? item?.overridePrice;
    let overridePrice: number | null = null;
    if (rawOverride !== undefined && rawOverride !== null && String(rawOverride).trim() !== "") {
      const n = Number(rawOverride);
      if (!Number.isFinite(n) || n < 0 || n > 99999) {
        return NextResponse.json({ error: "覆盖价格必须在 0 ~ 99999 之间" }, { status: 400 });
      }
      overridePrice = Number(n.toFixed(2));
    }

    const rawSort = Number(item?.sort_order ?? item?.sortOrder ?? (i + 1) * 10);
    normalizedRows.push({
      product_id: productId,
      service_id: serviceId,
      enabled: item?.enabled !== false,
      override_price: overridePrice,
      sort_order: Number.isFinite(rawSort) ? Math.trunc(rawSort) : (i + 1) * 10,
      updated_at: nowIso,
    });
  }

  const client = getSupabaseServiceRoleClient() ?? admin.supabase;
  const { data: productRow } = await client
    .from("products")
    .select("id,name")
    .eq("id", productId)
    .maybeSingle();
  if (!productRow) {
    return NextResponse.json({ error: "商品不存在" }, { status: 404 });
  }

  const { error: deleteErr } = await client
    .from("product_value_added_services")
    .delete()
    .eq("product_id", productId);

  if (deleteErr) {
    if (isValueAddedServiceSchemaMissing(deleteErr)) {
      return NextResponse.json({ error: "增值服务数据表尚未初始化，请先执行数据库 Migration" }, { status: 503 });
    }
    return NextResponse.json({ error: "保存商品增值服务绑定失败" }, { status: 500 });
  }

  if (normalizedRows.length > 0) {
    const { error: insertErr } = await client
      .from("product_value_added_services")
      .insert(normalizedRows);

    if (insertErr) {
      return NextResponse.json({ error: "写入商品增值服务绑定失败，请确认服务模板存在" }, { status: 400 });
    }
  }

  await writeAdminAuditLog({
    request,
    admin: { id: admin.user.id, email: admin.user.email },
    action: "update_product_value_added_services",
    module: "products",
    targetType: "product",
    targetId: productId,
    targetLabel: String(productRow.name ?? productId),
    result: "success",
    afterSummary: {
      bound_count: normalizedRows.length,
      service_ids: normalizedRows.map((r) => r.service_id),
    },
  });

  return NextResponse.json({
    ok: true,
    bindings: normalizedRows.map(({ product_id, service_id, enabled, override_price, sort_order }) => ({
      product_id,
      service_id,
      enabled,
      override_price,
      sort_order,
    })),
  });
}
