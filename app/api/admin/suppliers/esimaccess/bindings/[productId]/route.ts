import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { adminAuthErrorResponse, getServerSuperAdminContext } from "@/lib/auth/require-admin";
import { syncProductDeliveryModeFromSkus } from "@/lib/products/sku-summary";
import { createEsimaccessClient } from "@/lib/providers/esimaccess/client";
import {
  ESIMACCESS_SUPPLIER_CODE,
  isValidEsimaccessPackageCode,
  parseEsimaccessFxRate,
  parsePositiveNumber,
} from "@/lib/providers/esimaccess/protocol.mjs";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ productId: string }> };

function json(body: unknown, status = 200) {
  const response = NextResponse.json(body, { status });
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}

const UNBIND_KEYS = [
  "fulfillment_source",
  "supplier",
  "supplier_product_id",
  "supplier_sku",
  "supplier_currency",
  "supplier_cost",
  "supplier_cost_currency",
  "supplier_max_unit_cost",
  "supplier_binding_status",
  "supplier_auto_purchase_enabled",
  "bitrefill_delivery_kind",
  "esim_ip_exit_risk",
  "esim_ip_exit_hint",
  "esim_data_label",
  "esim_duration_days",
] as const;

export async function POST(request: Request, context: Context) {
  const { productId } = await context.params;
  const requestId = randomUUID();
  const admin = await getServerSuperAdminContext();
  if (!admin.ok) return adminAuthErrorResponse(admin, { fallbackCode: "ESIMACCESS_ADMIN_REQUIRED", requestId });
  const limit = checkRateLimit("admin_write", getAdminRateLimitKey(admin.user.id, "esimaccess_binding_write"));
  if (!limit.allowed) return limit.response!;

  const service = getSupabaseServiceRoleClient();
  if (!service) return json({ error: "服务端商品配置权限不可用", code: "SERVICE_ROLE_UNAVAILABLE", requestId }, 503);

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "红茶 eSIM Access 绑定参数无效", code: "ESIMACCESS_BINDING_INVALID", requestId }, 400);
  }
  const input = body as Record<string, unknown>;
  const websiteSkuId = typeof input.website_sku_id === "string" && input.website_sku_id.trim() ? input.website_sku_id.trim() : null;
  const packageCode = String(input.supplier_product_id ?? input.packageCode ?? "").trim();
  const customMaxCost = parsePositiveNumber(input.supplier_max_unit_cost ?? input.maxUnitCostUsd);
  const autoPurchaseEnabled = input.supplier_auto_purchase_enabled !== false;

  if (!isValidEsimaccessPackageCode(packageCode)) {
    return json({ error: "红茶 packageCode 格式无效", code: "ESIMACCESS_PACKAGE_CODE_INVALID", requestId }, 400);
  }

  const { data: product, error: readErr } = await service
    .from("products")
    .select("id,name,metadata")
    .eq("id", productId)
    .maybeSingle();
  if (readErr || !product) return json({ error: "网站商品不存在", code: "PRODUCT_NOT_FOUND", requestId }, 404);

  let liveCostUsd: string | null = null;
  let countryCode: string | null = null;
  let ipExitRisk: string | null = null;
  let ipExitHint: string | null = null;
  let dataLabel: string | null = null;
  let durationDays: number | null = null;
  try {
    const client = createEsimaccessClient();
    const pkgs = await client.listPackages({ packageCode, fxRate: parseEsimaccessFxRate() });
    const matched = pkgs.find((p) => p.packageCode === packageCode);
    if (matched?.priceUsd) {
      liveCostUsd = matched.priceUsd;
      countryCode = matched.locationCode || null;
      ipExitRisk = matched.ipExitRisk;
      ipExitHint = matched.ipExitHint;
      dataLabel = matched.dataLabel;
      durationDays = matched.duration;
    }
  } catch {
    // Allow binding if explicitly supplying max cost
  }

  const maxCostValue = customMaxCost ?? (liveCostUsd ? Number((Number(liveCostUsd) * 1.05).toFixed(4)) : null);
  if (!maxCostValue || maxCostValue <= 0) {
    return json({ error: "未能获取实时成本，请填写有效的最高成本上限（USD）", code: "ESIMACCESS_MAX_COST_INVALID", requestId }, 400);
  }

  const bindingPatch: Record<string, unknown> = {
    fulfillment_source: "supplier",
    supplier: ESIMACCESS_SUPPLIER_CODE,
    supplier_product_id: packageCode,
    supplier_sku: packageCode,
    supplier_currency: "USD",
    ...(liveCostUsd ? { supplier_cost: liveCostUsd, supplier_cost_currency: "USD" } : {}),
    supplier_max_unit_cost: maxCostValue.toFixed(4),
    supplier_country: countryCode,
    supplier_binding_status: "bound",
    supplier_auto_purchase_enabled: autoPurchaseEnabled,
    supplier_stock_synced_at: new Date().toISOString(),
    bitrefill_delivery_kind: null,
    ...(ipExitRisk ? { esim_ip_exit_risk: ipExitRisk } : {}),
    ...(ipExitHint ? { esim_ip_exit_hint: ipExitHint } : {}),
    ...(dataLabel ? { esim_data_label: dataLabel } : {}),
    ...(durationDays !== null ? { esim_duration_days: durationDays } : {}),
  };

  if (websiteSkuId) {
    const { data: sku, error: skuErr } = await service
      .from("product_skus")
      .select("id,metadata")
      .eq("id", websiteSkuId)
      .eq("product_id", productId)
      .maybeSingle();
    if (skuErr || !sku) return json({ error: "对应网站规格（SKU）不存在", code: "SKU_NOT_FOUND", requestId }, 404);
    const mergedSkuMeta = { ...((sku.metadata as Record<string, unknown>) ?? {}), ...bindingPatch };
    const { error: updateSkuErr } = await service
      .from("product_skus")
      .update({ metadata: mergedSkuMeta, delivery_type: "automatic" })
      .eq("id", websiteSkuId)
      .eq("product_id", productId);
    if (updateSkuErr) return json({ error: updateSkuErr.message || "更新 SKU 绑定失败", code: "SKU_UPDATE_FAILED", requestId }, 500);
    await syncProductDeliveryModeFromSkus(service, productId).catch(() => undefined);
  } else {
    const mergedProdMeta = { ...((product.metadata as Record<string, unknown>) ?? {}), ...bindingPatch };
    const { error: updateProdErr } = await service
      .from("products")
      .update({ metadata: mergedProdMeta, delivery_type: "automatic" })
      .eq("id", productId);
    if (updateProdErr) return json({ error: updateProdErr.message || "更新商品绑定失败", code: "PRODUCT_UPDATE_FAILED", requestId }, 500);
  }

  await writeAdminAuditLog({
    request,
    admin: { id: admin.user.id, email: admin.user.email ?? null },
    action: "esimaccess_bind_product",
    module: "products",
    targetType: websiteSkuId ? "product_sku" : "product",
    targetId: websiteSkuId ?? productId,
    targetLabel: String(product.name ?? productId),
    result: "success",
    requestId,
    metadata: { productId, websiteSkuId, packageCode, liveCostUsd, maxUnitCostUsd: maxCostValue.toFixed(4) },
  }).catch(() => undefined);

  return json({ ok: true, binding: bindingPatch, requestId });
}

export async function DELETE(request: Request, context: Context) {
  const { productId } = await context.params;
  const requestId = randomUUID();
  const admin = await getServerSuperAdminContext();
  if (!admin.ok) return adminAuthErrorResponse(admin, { fallbackCode: "ESIMACCESS_ADMIN_REQUIRED", requestId });
  const limit = checkRateLimit("admin_write", getAdminRateLimitKey(admin.user.id, "esimaccess_binding_write"));
  if (!limit.allowed) return limit.response!;

  const service = getSupabaseServiceRoleClient();
  if (!service) return json({ error: "服务端商品配置权限不可用", code: "SERVICE_ROLE_UNAVAILABLE", requestId }, 503);

  const url = new URL(request.url);
  const websiteSkuId = url.searchParams.get("skuId")?.trim() || null;

  const stripKeys = (meta: Record<string, unknown>) => {
    const next = { ...meta };
    for (const k of UNBIND_KEYS) delete next[k];
    return next;
  };

  if (websiteSkuId) {
    const { data: sku } = await service
      .from("product_skus")
      .select("id,metadata")
      .eq("id", websiteSkuId)
      .eq("product_id", productId)
      .maybeSingle();
    if (!sku) return json({ error: "SKU 不存在", code: "SKU_NOT_FOUND", requestId }, 404);
    const { error } = await service
      .from("product_skus")
      .update({ metadata: stripKeys((sku.metadata as Record<string, unknown>) ?? {}) })
      .eq("id", websiteSkuId)
      .eq("product_id", productId);
    if (error) return json({ error: error.message || "解绑失败", code: "SKU_UNBIND_FAILED", requestId }, 500);
  } else {
    const { data: prod } = await service.from("products").select("id,metadata").eq("id", productId).maybeSingle();
    if (!prod) return json({ error: "商品不存在", code: "PRODUCT_NOT_FOUND", requestId }, 404);
    const { error } = await service
      .from("products")
      .update({ metadata: stripKeys((prod.metadata as Record<string, unknown>) ?? {}) })
      .eq("id", productId);
    if (error) return json({ error: error.message || "解绑失败", code: "PRODUCT_UNBIND_FAILED", requestId }, 500);
  }

  await writeAdminAuditLog({
    request,
    admin: { id: admin.user.id, email: admin.user.email ?? null },
    action: "esimaccess_unbind_product",
    module: "products",
    targetType: websiteSkuId ? "product_sku" : "product",
    targetId: websiteSkuId ?? productId,
    result: "success",
    requestId,
    metadata: { productId, websiteSkuId },
  }).catch(() => undefined);

  return json({ ok: true, requestId });
}
