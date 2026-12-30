import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { adminAuthErrorResponse, getServerSuperAdminContext } from "@/lib/auth/require-admin";
import { syncProductDeliveryModeFromSkus } from "@/lib/products/sku-summary";
import { createXiamuidClient, getSafeXiamuidError } from "@/lib/providers/xiamuid/client";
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

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DECIMAL_4_REGEX = /^(0|[1-9][0-9]{0,11})(\.[0-9]{1,4})?$/;
const POSITIVE_INT_REGEX = /^[1-9][0-9]{0,11}$/;

const XIAMUID_UNBIND_KEYS = [
  "fulfillment_source",
  "supplier",
  "supplier_product_id",
  "supplier_sku",
  "supplier_sku_id",
  "supplier_currency",
  "supplier_cost",
  "supplier_cost_currency",
  "supplier_max_unit_cost",
  "supplier_binding_status",
  "supplier_auto_purchase_enabled",
  "supplier_stock_snapshot",
  "supplier_stock_stale",
  "supplier_stock_sync_status",
  "supplier_stock_last_success_at",
] as const;

export async function POST(request: Request, context: Context) {
  const { productId } = await context.params;
  const requestId = randomUUID();
  const admin = await getServerSuperAdminContext();
  if (!admin.ok) return adminAuthErrorResponse(admin, { fallbackCode: "XIAMUID_ADMIN_REQUIRED", requestId });
  const limit = checkRateLimit("admin_write", getAdminRateLimitKey(admin.user.id, "xiamuid_binding_write"));
  if (!limit.allowed) return limit.response!;
  if (!UUID_REGEX.test(productId)) {
    return json({ error: "网站商品 ID 格式无效", code: "PRODUCT_ID_INVALID", requestId }, 400);
  }
  const service = getSupabaseServiceRoleClient();
  if (!service) return json({ error: "服务端商品配置权限不可用", code: "SERVICE_ROLE_UNAVAILABLE", requestId }, 503);

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "下木供应链绑定参数无效", code: "XIAMUID_BINDING_INVALID", requestId }, 400);
  }
  const input = body as Record<string, unknown>;
  const websiteSkuId =
    typeof input.website_sku_id === "string" && input.website_sku_id.trim()
      ? input.website_sku_id.trim()
      : null;
  if (websiteSkuId && !UUID_REGEX.test(websiteSkuId)) {
    return json({ error: "网站 SKU ID 格式无效", code: "WEBSITE_SKU_ID_INVALID", requestId }, 400);
  }
  const supplierProductId =
    typeof input.supplier_product_id === "string" || typeof input.supplier_product_id === "number"
      ? String(input.supplier_product_id).trim()
      : "";
  const rawSupplierSkuId =
    typeof input.supplier_sku_id === "string" || typeof input.supplier_sku_id === "number"
      ? String(input.supplier_sku_id).trim()
      : typeof input.supplier_sku === "string" || typeof input.supplier_sku === "number"
        ? String(input.supplier_sku).trim()
        : "";
  const supplierSkuId = rawSupplierSkuId || null;
  const maxUnitCost =
    typeof input.supplier_max_unit_cost === "string" || typeof input.supplier_max_unit_cost === "number"
      ? String(input.supplier_max_unit_cost).trim()
      : "";
  const supplierCost =
    typeof input.supplier_cost === "string" || typeof input.supplier_cost === "number"
      ? String(input.supplier_cost).trim()
      : null;
  const autoPurchaseEnabled = input.supplier_auto_purchase_enabled === true;

  if (!POSITIVE_INT_REGEX.test(supplierProductId)) {
    return json({ error: "下木供应链商品 ID 必须为正整数", code: "XIAMUID_PRODUCT_ID_INVALID", requestId }, 400);
  }
  if (!supplierSkuId || !POSITIVE_INT_REGEX.test(supplierSkuId)) {
    return json({ error: "请填写有效的正整数下木 SKU ID（必填）", code: "XIAMUID_SKU_ID_INVALID", requestId }, 400);
  }
  if (!DECIMAL_4_REGEX.test(maxUnitCost) || Number(maxUnitCost) <= 0) {
    return json({ error: "请填写有效的正数最高成本上限（最多 4 位小数）", code: "XIAMUID_MAX_COST_INVALID", requestId }, 400);
  }
  if (supplierCost !== null && supplierCost !== "" && (!DECIMAL_4_REGEX.test(supplierCost) || Number(supplierCost) <= 0)) {
    return json({ error: "参考进价格式无效", code: "XIAMUID_COST_INVALID", requestId }, 400);
  }

  const { data: product, error: readError } = await service
    .from("products")
    .select("id,name,metadata,delivery_type")
    .eq("id", productId)
    .maybeSingle();
  if (readError || !product) return json({ error: "网站商品不存在", code: "PRODUCT_NOT_FOUND", requestId }, 404);

  // Verify live upstream product & SKU exist and are active before persisting binding.
  let liveStockSnapshot: number | null = null;
  let livePriceStr: string | null = null;
  const syncedAt = new Date().toISOString();
  try {
    const client = createXiamuidClient();
    const detail = await client.getProduct(supplierProductId);
    const variants = Array.isArray(detail.skuVariants) ? detail.skuVariants : [];
    const matchedSku = variants.find(
      (v) => String(v.id ?? "") === supplierSkuId && v.isActive !== false
    );
    if (!matchedSku) {
      return json(
        { error: `下木商品 #${supplierProductId} 中未找到有效 SKU #${supplierSkuId}`, code: "XIAMUID_SKU_NOT_FOUND", requestId },
        400
      );
    }
    const stockStatus = String(matchedSku.stockStatus ?? "").trim().toLowerCase();
    if (["out_of_stock", "sold_out", "empty", "unavailable"].includes(stockStatus)) {
      liveStockSnapshot = 0;
    } else if (stockStatus === "unlimited") {
      liveStockSnapshot = 999;
    } else if (matchedSku.stockQuantity !== null && Number.isFinite(matchedSku.stockQuantity)) {
      liveStockSnapshot = matchedSku.stockQuantity < 0 ? 999 : Math.floor(matchedSku.stockQuantity);
    } else if (Number.isSafeInteger(detail.stock) && detail.stock >= 0) {
      liveStockSnapshot = detail.stock;
    }
    if (matchedSku.price && Number(matchedSku.price) > 0) {
      livePriceStr = matchedSku.price;
    } else if (detail.price && Number(detail.price) > 0) {
      livePriceStr = detail.price;
    }
  } catch (err) {
    const safe = getSafeXiamuidError(err);
    return json(
      { error: `校验下木上游 SKU 失败：${safe.message}`, code: safe.code, requestId },
      safe.status >= 400 && safe.status < 600 ? safe.status : 502
    );
  }

  const effectiveCost = supplierCost || livePriceStr;
  const bindingPatch: Record<string, unknown> = {
    fulfillment_source: "supplier",
    supplier: "xiamuid",
    supplier_product_id: supplierProductId,
    supplier_sku: supplierSkuId || null,
    supplier_sku_id: supplierSkuId || null,
    supplier_currency: "CNY",
    ...(effectiveCost ? { supplier_cost: effectiveCost, supplier_cost_currency: "CNY" } : {}),
    supplier_max_unit_cost: maxUnitCost,
    supplier_binding_status: "configured",
    supplier_auto_purchase_enabled: autoPurchaseEnabled,
    ...(liveStockSnapshot !== null
      ? {
          supplier_stock_snapshot: liveStockSnapshot,
          supplier_stock_stale: false,
          supplier_stock_sync_status: "synced",
          supplier_stock_last_success_at: syncedAt,
        }
      : {}),
  };

  const currentMetadata =
    product.metadata && typeof product.metadata === "object" && !Array.isArray(product.metadata)
      ? (product.metadata as Record<string, unknown>)
      : {};

  let savedProduct: Record<string, unknown> | null = null;
  let savedSku: Record<string, unknown> | null = null;
  let beforeMeta: Record<string, unknown> = currentMetadata;

  if (websiteSkuId) {
    const { data: sku, error: skuErr } = await service
      .from("product_skus")
      .select("id,product_id,metadata")
      .eq("id", websiteSkuId)
      .eq("product_id", productId)
      .maybeSingle();
    if (skuErr || !sku) {
      return json({ error: "网站 SKU 不存在或不属于当前商品", code: "WEBSITE_SKU_NOT_FOUND", requestId }, 404);
    }
    const skuMeta =
      sku.metadata && typeof sku.metadata === "object" && !Array.isArray(sku.metadata)
        ? (sku.metadata as Record<string, unknown>)
        : {};
    beforeMeta = skuMeta;
    const nextSkuMeta = { ...skuMeta, ...bindingPatch, website_product_id: productId, website_sku_id: websiteSkuId };
    const skuUpdate = await service
      .from("product_skus")
      .update({
        metadata: nextSkuMeta,
        delivery_type: "automatic",
        ...(liveStockSnapshot !== null ? { stock: liveStockSnapshot } : {}),
      })
      .eq("id", websiteSkuId)
      .eq("product_id", productId)
      .select("id,product_id,sku_code,sku_title,price,original_price,stock,status,delivery_type,image_url,sort_order,metadata,updated_at")
      .single();
    if (skuUpdate.error || !skuUpdate.data) {
      return json({ error: "SKU 绑定保存失败", code: "XIAMUID_SKU_SAVE_FAILED", requestId }, 500);
    }
    savedSku = skuUpdate.data as Record<string, unknown>;
    await syncProductDeliveryModeFromSkus(service, productId).catch(() => null);
    const refreshedProd = await service
      .from("products")
      .select("id,name,stock,metadata,delivery_type")
      .eq("id", productId)
      .maybeSingle();
    savedProduct = (refreshedProd.data as Record<string, unknown>) ?? (product as Record<string, unknown>);
  } else {
    const nextProductMeta = { ...currentMetadata, ...bindingPatch, website_product_id: productId };
    const prodUpdate = await service
      .from("products")
      .update({
        metadata: nextProductMeta,
        delivery_type: "automatic",
        ...(liveStockSnapshot !== null ? { stock: liveStockSnapshot } : {}),
      })
      .eq("id", productId)
      .select("id,name,stock,metadata,delivery_type")
      .single();
    if (prodUpdate.error || !prodUpdate.data) {
      return json({ error: "商品绑定保存失败", code: "XIAMUID_PRODUCT_SAVE_FAILED", requestId }, 500);
    }
    savedProduct = prodUpdate.data as Record<string, unknown>;
  }

  await writeAdminAuditLog({
    request,
    admin: { id: admin.user.id, email: admin.user.email },
    action: "bind_xiamuid_supplier",
    module: "products",
    targetType: websiteSkuId ? "product_sku" : "product",
    targetId: websiteSkuId ?? productId,
    targetLabel: String(product.name ?? ""),
    result: "success",
    beforeSummary: {
      fulfillment_source: beforeMeta.fulfillment_source ?? null,
      supplier: beforeMeta.supplier ?? null,
      supplier_product_id: beforeMeta.supplier_product_id ?? null,
      supplier_sku_id: beforeMeta.supplier_sku_id ?? beforeMeta.supplier_sku ?? null,
      supplier_max_unit_cost: beforeMeta.supplier_max_unit_cost ?? null,
      supplier_auto_purchase_enabled: beforeMeta.supplier_auto_purchase_enabled ?? null,
    },
    afterSummary: {
      fulfillment_source: "supplier",
      supplier: "xiamuid",
      supplier_product_id: supplierProductId,
      supplier_sku_id: supplierSkuId,
      supplier_max_unit_cost: maxUnitCost,
      supplier_auto_purchase_enabled: autoPurchaseEnabled,
    },
  });

  return json({ product: savedProduct, sku: savedSku, requestId });
}

export async function DELETE(request: Request, context: Context) {
  const { productId } = await context.params;
  const requestId = randomUUID();
  const admin = await getServerSuperAdminContext();
  if (!admin.ok) return adminAuthErrorResponse(admin, { fallbackCode: "XIAMUID_ADMIN_REQUIRED", requestId });
  const limit = checkRateLimit("admin_write", getAdminRateLimitKey(admin.user.id, "xiamuid_binding_write"));
  if (!limit.allowed) return limit.response!;
  if (!UUID_REGEX.test(productId)) {
    return json({ error: "网站商品 ID 格式无效", code: "PRODUCT_ID_INVALID", requestId }, 400);
  }
  const service = getSupabaseServiceRoleClient();
  if (!service) return json({ error: "服务端商品配置权限不可用", code: "SERVICE_ROLE_UNAVAILABLE", requestId }, 503);

  const url = new URL(request.url);
  const websiteSkuId = url.searchParams.get("website_sku_id")?.trim() || null;
  if (websiteSkuId && !UUID_REGEX.test(websiteSkuId)) {
    return json({ error: "网站 SKU ID 格式无效", code: "WEBSITE_SKU_ID_INVALID", requestId }, 400);
  }

  const { data: product, error: readError } = await service
    .from("products")
    .select("id,name,metadata")
    .eq("id", productId)
    .maybeSingle();
  if (readError || !product) return json({ error: "网站商品不存在", code: "PRODUCT_NOT_FOUND", requestId }, 404);

  let savedSku: Record<string, unknown> | null = null;
  let savedProduct: Record<string, unknown> | null = null;
  if (websiteSkuId) {
    const { data: sku, error: skuErr } = await service
      .from("product_skus")
      .select("id,metadata")
      .eq("id", websiteSkuId)
      .eq("product_id", productId)
      .maybeSingle();
    if (skuErr || !sku) {
      return json({ error: "网站 SKU 不存在或不属于当前商品", code: "WEBSITE_SKU_NOT_FOUND", requestId }, 404);
    }
    const currentSkuMeta =
      sku.metadata && typeof sku.metadata === "object" && !Array.isArray(sku.metadata)
        ? (sku.metadata as Record<string, unknown>)
        : {};
    if (currentSkuMeta.supplier !== "xiamuid") {
      return json({ error: "当前 SKU 未绑定下木供应链，已拒绝误解绑", code: "XIAMUID_NOT_BOUND", requestId }, 409);
    }
    const nextSkuMeta = { ...currentSkuMeta };
    for (const k of XIAMUID_UNBIND_KEYS) delete nextSkuMeta[k];
    const skuUpdate = await service
      .from("product_skus")
      .update({ metadata: nextSkuMeta, delivery_type: "manual" })
      .eq("id", websiteSkuId)
      .eq("product_id", productId)
      .select("id,product_id,sku_code,sku_title,price,original_price,stock,status,delivery_type,image_url,sort_order,metadata,updated_at")
      .single();
    if (skuUpdate.error || !skuUpdate.data) {
      return json({ error: "解除 SKU 绑定失败", code: "XIAMUID_SKU_UNBIND_FAILED", requestId }, 500);
    }
    savedSku = skuUpdate.data as Record<string, unknown>;
    await syncProductDeliveryModeFromSkus(service, productId).catch(() => null);
    const refreshedProd = await service
      .from("products")
      .select("id,name,stock,metadata,delivery_type")
      .eq("id", productId)
      .maybeSingle();
    savedProduct = (refreshedProd.data as Record<string, unknown>) ?? null;
  } else {
    const currentProdMeta =
      product.metadata && typeof product.metadata === "object" && !Array.isArray(product.metadata)
        ? (product.metadata as Record<string, unknown>)
        : {};
    if (currentProdMeta.supplier !== "xiamuid") {
      return json({ error: "当前商品未绑定下木供应链，已拒绝误解绑", code: "XIAMUID_NOT_BOUND", requestId }, 409);
    }
    const nextProdMeta = { ...currentProdMeta };
    for (const k of XIAMUID_UNBIND_KEYS) delete nextProdMeta[k];
    const prodUpdate = await service
      .from("products")
      .update({ metadata: nextProdMeta, delivery_type: "manual" })
      .eq("id", productId)
      .select("id,name,stock,metadata,delivery_type")
      .single();
    if (prodUpdate.error || !prodUpdate.data) {
      return json({ error: "解除商品绑定失败", code: "XIAMUID_PRODUCT_UNBIND_FAILED", requestId }, 500);
    }
    savedProduct = prodUpdate.data as Record<string, unknown>;
  }

  await writeAdminAuditLog({
    request,
    admin: { id: admin.user.id, email: admin.user.email },
    action: "unbind_xiamuid_supplier",
    module: "products",
    targetType: websiteSkuId ? "product_sku" : "product",
    targetId: websiteSkuId ?? productId,
    targetLabel: String(product.name ?? ""),
    result: "success",
    afterSummary: { website_sku_id: websiteSkuId, supplier: "xiamuid", unbound: true },
  });

  return json({ product: savedProduct, sku: savedSku, requestId });
}
