import { readSkuCategoryError } from "@/lib/products/draft-category-guard.mjs";
import { randomUUID } from "crypto";
import { NextResponse } from "next/server";

import { auditCatalogAction, requireCatalogAdmin } from "../../../catalog/_shared";
import { revalidateProductCache } from "@/lib/cache/cache-tags";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { syncSharedSkuCodeInventory, syncSkuProductSummary } from "@/lib/products/sku-summary";
import { buildCatalogSkuDiagnostics, inspectCatalogSkuSchema } from "@/lib/products/catalog-readiness.mjs";
import { readSkuLocalInventoryDiagnostics } from "@/lib/products/fulfillment-inventory-diagnostics.mjs";
import { evaluateSkuActivationReadiness, formatSkuActivationReasons, isAutomaticSkuActivation, readSkuActivationReadiness } from "@/lib/products/sku-activation-readiness.mjs";

const SKU_FIELDS = "id,product_id,sku_code,sku_title,price,original_price,stock,status,delivery_type,image_url,sort_order,metadata,created_at,updated_at";
const STATUSES = new Set(["active", "inactive", "sold_out", "draft"]);
const DELIVERY_TYPES = new Set(["manual", "automatic", "shipping"]);

function json(body: unknown, status = 200) { return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } }); }
function text(value: unknown, max = 200) { return typeof value === "string" && value.trim() && value.trim().length <= max ? value.trim() : null; }
function money(value: unknown, optional = false) { if (optional && (value === null || value === "" || value === undefined)) return null; const n = Number(value); return Number.isFinite(n) && n >= 0 ? n : undefined; }
function integer(value: unknown) { const n = Number(value); return Number.isSafeInteger(n) && n >= 0 ? n : undefined; }

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, props: RouteContext) {
  const { id } = await props.params;
  const requestId = randomUUID();
  const admin = await requireCatalogAdmin(requestId);
  if (!admin.ok) return admin.response;
  const hasServiceRole = Boolean(getSupabaseServiceRoleClient());
  const service = getSupabaseServiceRoleClient() ?? admin.supabase;
  const skuFields = (hasServiceRole ? SKU_FIELDS : SKU_FIELDS.replace(",metadata,", ",")) as typeof SKU_FIELDS;
  const productFields = (
    hasServiceRole ? "id,slug,stock,metadata,delivery_type" : "id,slug,stock,delivery_type"
  ) as "id,slug,stock,metadata,delivery_type";
  const [schemaReadiness, skuResult, productResult] = await Promise.all([
    inspectCatalogSkuSchema(service),
    service.from("product_skus").select(skuFields).eq("product_id", id).order("sort_order").order("created_at"),
    service.from("products").select(productFields).eq("id", id).maybeSingle(),
  ]);
  if (skuResult.error && schemaReadiness.ready) return json({ error: "SKU 读取失败", requestId }, 500);
  if (productResult.error || !productResult.data) return json({ error: "商品不存在", requestId }, 404);
  const skuRows = skuResult.error ? [] : skuResult.data ?? [];
  const inventoryResult = await readSkuLocalInventoryDiagnostics(service, skuRows);
  const activationReadinessBySku = Object.fromEntries(skuRows.map((sku) => [
    String(sku.id),
    evaluateSkuActivationReadiness({
      product: productResult.data,
      sku,
      localAvailableCount: inventoryResult.availableBySku[String(sku.id)] ?? 0,
      localInventoryError: inventoryResult.error,
    }),
  ]));
  return json({
    skus: skuRows,
    diagnostics: buildCatalogSkuDiagnostics(productResult.data, skuRows, schemaReadiness, activationReadinessBySku),
    requestId,
  });
}

export async function POST(request: Request, props: RouteContext) {
  const { id } = await props.params;
  const requestId = randomUUID();
  const admin = await requireCatalogAdmin(requestId);
  if (!admin.ok) return admin.response;
  const service = getSupabaseServiceRoleClient();
  if (service) {
    const schemaReadiness = await inspectCatalogSkuSchema(service);
    if (!schemaReadiness.ready) return json({ error: "SKU schema 尚未就绪，写入已安全阻止", code: "CATALOG_SKU_SCHEMA_NOT_READY", diagnostics: schemaReadiness, requestId }, 503);
  }
  if (!service) return json({ error: "SKU 保存权限不可用", requestId }, 503);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const title = text(body?.sku_title);
  const code = text(body?.sku_code);
  const price = money(body?.price);
  const originalPrice = money(body?.original_price, true);
  const stock = integer(body?.stock);
  const sortOrder = integer(body?.sort_order);
  const status = text(body?.status, 20);
  const deliveryType = body?.delivery_type === null || body?.delivery_type === "" || body?.delivery_type === undefined ? null : text(body.delivery_type, 40);
  if (!title || !code || price === undefined || originalPrice === undefined || stock === undefined || sortOrder === undefined || !status || !STATUSES.has(status) || (deliveryType !== null && !DELIVERY_TYPES.has(deliveryType))) return json({ error: "SKU 参数无效", requestId }, 400);
  const payload = { product_id: id, sku_title: title, sku_code: code, combination_key: code.toLowerCase(), price, original_price: originalPrice, stock, status, sort_order: sortOrder, delivery_type: deliveryType, image_url: text(body?.image_url, 2000), metadata: {} };
  const { data: product, error: productError } = await service.from("products").select("id,slug,category_id,delivery_type,metadata").eq("id", id).maybeSingle();
  if (productError || !product) return json({ error: "商品不存在", code: "PRODUCT_NOT_FOUND", requestId }, 404);
  const categoryError = await readSkuCategoryError(service, id, [status]);
  if (categoryError) return json({ error: categoryError, code: "SKU_CATEGORY_NOT_PUBLISHABLE", requestId }, 409);
  if (isAutomaticSkuActivation(null, status, product, payload)) {
    const readiness = await readSkuActivationReadiness(service, product, payload);
    if (!readiness.ready) return json({ error: `SKU 激活条件未满足：${formatSkuActivationReasons(readiness.reasons)}`, code: "SKU_ACTIVATION_NOT_READY", reasons: readiness.reasons, readiness, requestId }, readiness.reasons.includes("READINESS_CHECK_FAILED") ? 503 : 409);
  }
  const { data, error } = await service.from("product_skus").insert(payload).select(SKU_FIELDS).single();
  if (error || !data) return json({ error: error?.code === "23505" ? "SKU Code 已存在" : "SKU 新增失败", requestId }, error?.code === "23505" ? 409 : 500);
  await auditCatalogAction({ request, user: admin.user, action: "create_product_sku", module: "products", targetType: "product_sku", targetId: data.id, targetLabel: title, result: "success", afterSummary: data });
  try {
    await syncSkuProductSummary(service, id);
    await syncSharedSkuCodeInventory(service, [String(data.id)]);
    revalidateProductCache({ id, slug: product.slug ?? null, categoryId: product.category_id ?? null });
  }
  catch { return json({ sku: data, error: "SKU 已新增，但商品汇总失败，请刷新后重试保存该 SKU", requestId }, 500); }
  return json({ sku: data, requestId }, 201);
}
