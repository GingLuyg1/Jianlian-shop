import { readProductCategoryError } from "@/lib/products/draft-category-guard.mjs";
import { NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";

import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { getServerAdminContext } from "@/lib/auth/require-admin";
import type { CategoryPayload, DeliveryType, ProductPayload, ProductStatus } from "@/lib/supabase/admin-catalog";

export const PRODUCT_FIELDS =
  "id,category_id,name,slug,short_description,description,image_url,price,original_price,stock,has_skus,delivery_type,status,sort_order,metadata,updated_at,created_at";
export const CATEGORY_FIELDS =
  "id,parent_id,level,name,slug,icon,description,sort_order,is_active,updated_at,created_at";

const PRODUCT_STATUSES: ProductStatus[] = ["draft", "active", "inactive", "sold_out"];
const DELIVERY_TYPES: DeliveryType[] = ["manual", "automatic", "shipping"];
const PRODUCT_UPDATE_FIELDS = new Set([
  "name",
  "slug",
  "category_id",
  "subcategory_id",
  "short_description",
  "description",
  "image_url",
  "price",
  "original_price",
  "stock",
  "delivery_type",
  "status",
  "sort_order",
  "metadata",
]);
const PRODUCT_DATABASE_UPDATE_FIELDS = new Set([
  "name",
  "slug",
  "category_id",
  "short_description",
  "description",
  "image_url",
  "price",
  "original_price",
  "stock",
  "delivery_type",
  "status",
  "sort_order",
  "metadata",
]);

export function jsonResponse(body: unknown, status = 200) {
  const response = NextResponse.json(body, { status });
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export async function requireCatalogAdmin(requestId?: string) {
  const admin = await getServerAdminContext();
  if (!admin.ok) {
    if (admin.status === 404) {
      return { ok: false as const, response: new NextResponse(null, { status: 404 }) };
    }
    if (!requestId) {
      return {
        ok: false as const,
        response: jsonResponse(
          { error: admin.message, ...(admin.code ? { code: admin.code } : {}) },
          admin.status
        ),
      };
    }
    const code = admin.code ?? (admin.status === 401 ? "UNAUTHORIZED" : "FORBIDDEN");
    const response = jsonResponse(
      {
        success: false,
        code,
        error: { code, message: admin.status === 401 ? "请先登录" : admin.message || "权限不足", request_id: requestId },
        request_id: requestId,
      },
      admin.status
    );
    response.headers.set("X-Request-ID", requestId);
    return { ok: false as const, response };
  }
  return { ok: true as const, supabase: admin.supabase, user: admin.user };
}

export function parseBody(value: unknown) {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function cleanText(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function cleanNullableText(value: unknown) {
  const text = cleanText(value);
  return text || null;
}

function finiteNumber(value: unknown) {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : null;
}

function finiteInteger(value: unknown) {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? Math.trunc(numberValue) : null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

export function normalizeProductPayload(body: Record<string, unknown>, partial = false) {
  const payload: Partial<ProductPayload> = {};
  const errors: Record<string, string> = {};

  if (!partial || "name" in body) {
    const name = cleanText(body.name);
    if (!name) errors.name = "商品名称不能为空";
    else payload.name = name;
  }

  if (!partial || "slug" in body) {
    const slug = cleanText(body.slug).toLowerCase();
    if (!slug) errors.slug = "商品标识不能为空";
    else if (!/^[a-z0-9-]+$/.test(slug)) errors.slug = "商品标识只能包含小写字母、数字和短横线";
    else payload.slug = slug;
  }

  if (!partial || "category_id" in body) {
    const categoryId = cleanNullableText(body.category_id);
    if (!categoryId) errors.category_id = "请选择商品分类";
    else payload.category_id = categoryId;
  }

  if ("subcategory_id" in body) {
    const subcategoryId = cleanNullableText(body.subcategory_id);
    if (subcategoryId) payload.category_id = subcategoryId;
  }

  if (!partial || "short_description" in body) payload.short_description = cleanNullableText(body.short_description);
  if (!partial || "description" in body) payload.description = cleanNullableText(body.description);

  if (!partial || "image_url" in body) {
    const imageUrl = cleanNullableText(body.image_url);
    if (imageUrl?.startsWith("blob:")) errors.image_url = "商品图片不能使用临时地址，请先上传图片";
    payload.image_url = imageUrl;
  }

  if (!partial || "price" in body) {
    const price = finiteNumber(body.price);
    if (price === null) errors.price = "售价必须是有效数字";
    else if (price < 0) errors.price = "售价必须大于或等于 0";
    else payload.price = price;
  }

  if (!partial || "original_price" in body) {
    const originalPrice =
      body.original_price === null || body.original_price === "" ? null : finiteNumber(body.original_price);
    if (originalPrice !== null && originalPrice < 0) errors.original_price = "原价必须大于或等于 0";
    else payload.original_price = originalPrice;
  }

  if (!partial || "stock" in body) {
    const stock = finiteInteger(body.stock);
    if (stock === null) errors.stock = "库存必须是有效整数";
    else if (stock < 0) errors.stock = "库存必须大于或等于 0";
    else payload.stock = stock;
  }

  if (!partial || "delivery_type" in body) {
    const deliveryType = cleanText(body.delivery_type) as DeliveryType;
    if (!DELIVERY_TYPES.includes(deliveryType)) errors.delivery_type = "请选择有效交付方式";
    else payload.delivery_type = deliveryType;
  }

  if (!partial || "status" in body) {
    const status = cleanText(body.status) as ProductStatus;
    if (!PRODUCT_STATUSES.includes(status)) errors.status = "请选择有效商品状态";
    else payload.status = status;
  }

  if (!partial || "sort_order" in body) {
    const sortOrder = finiteInteger(body.sort_order);
    if (sortOrder === null) errors.sort_order = "排序必须是有效整数";
    else payload.sort_order = sortOrder;
  }

  if (!partial || "metadata" in body) payload.metadata = isPlainObject(body.metadata) ? body.metadata : {};

  if (
    payload.original_price !== undefined &&
    payload.original_price !== null &&
    payload.price !== undefined &&
    payload.original_price < payload.price
  ) {
    errors.original_price = "原价不能小于售价";
  }

  return { payload, errors };
}

export function normalizeProductUpdatePayload(body: Record<string, unknown>) {
  const filtered: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    if (PRODUCT_UPDATE_FIELDS.has(key)) filtered[key] = value;
  }
  if ("metadata.note" in body && !("metadata" in filtered)) {
    const note = cleanNullableText(body["metadata.note"]);
    filtered.metadata = note ? { note } : {};
  }

  const result = normalizeProductPayload(filtered, true);
  const databasePayload: Partial<ProductPayload> = {};
  for (const [key, value] of Object.entries(result.payload)) {
    if (PRODUCT_DATABASE_UPDATE_FIELDS.has(key) && value !== undefined) {
      (databasePayload as Record<string, unknown>)[key] = value;
    }
  }

  return { payload: databasePayload, errors: result.errors };
}

export function normalizeCategoryPayload(body: Record<string, unknown>, partial = false) {
  const payload: Partial<CategoryPayload> = {};
  const errors: Record<string, string> = {};

  if (!partial || "name" in body) {
    const name = cleanText(body.name);
    if (!name) errors.name = "分类名称不能为空";
    payload.name = name;
  }
  if (!partial || "slug" in body) {
    const slug = cleanText(body.slug).toLowerCase();
    if (!slug) errors.slug = "分类标识不能为空";
    else if (!/^[a-z0-9-]+$/.test(slug)) errors.slug = "分类标识只能包含小写字母、数字和短横线";
    payload.slug = slug;
  }
  if (!partial || "level" in body) {
    const level = finiteInteger(body.level);
    if (level !== 1 && level !== 2) errors.level = "分类层级只能是一层或二层";
    payload.level = level as 1 | 2;
  }
  if (!partial || "parent_id" in body) payload.parent_id = cleanNullableText(body.parent_id);
  if (!partial || "icon" in body) payload.icon = cleanNullableText(body.icon);
  if (!partial || "description" in body) payload.description = cleanNullableText(body.description);
  if (!partial || "sort_order" in body) {
    const sortOrder = finiteInteger(body.sort_order);
    if (sortOrder === null) errors.sort_order = "排序必须是有效整数";
    else payload.sort_order = sortOrder;
  }
  if (!partial || "is_active" in body) {
    payload.is_active = Boolean(body.is_active);
  } else if ("status" in body && (body.status === "active" || body.status === "inactive")) {
    payload.is_active = body.status === "active";
  }
  if ("metadata" in body && isPlainObject(body.metadata) && Array.isArray(body.metadata.subcategories)) {
    const subNames = body.metadata.subcategories
      .map((item: unknown) => {
        if (typeof item === "string") return item.trim();
        if (item && typeof item === "object" && "name" in item && typeof (item as { name?: unknown }).name === "string") {
          return String((item as { name: string }).name).trim();
        }
        return "";
      })
      .filter(Boolean);
    const stripped = (payload.description ?? cleanNullableText(body.description) ?? "")
      .replace(/\s*\[SUBCATEGORIES:[^\]]*\]/g, "")
      .trim();
    const tag = subNames.length > 0 ? `[SUBCATEGORIES:${subNames.join("|")}]` : "";
    payload.description = [stripped, tag].filter(Boolean).join(" ") || null;
  }

  if (payload.level === 1) payload.parent_id = null;
  if (payload.level === 2 && !payload.parent_id) errors.parent_id = "二级分类必须选择所属一级分类";
  return { payload, errors };
}

export async function assertProductCategory(supabase: SupabaseClient, categoryId: string, nextStatus = "active") {
  return readProductCategoryError(supabase, categoryId, nextStatus);
}

export function resolveCategoryParentForPatch(
  before: { level?: 1 | 2 | 3 | null; parent_id?: string | null },
  payload: Partial<CategoryPayload>
): { level: 1 | 2; parent_id: string | null } {
  const beforeLevel: 1 | 2 = before.level === 2 ? 2 : 1;
  const nextLevel: 1 | 2 = payload.level === 2 ? 2 : payload.level === 1 ? 1 : beforeLevel;
  const nextParentId =
    nextLevel === 1
      ? null
      : "parent_id" in payload
        ? (payload.parent_id ?? null)
        : (before.parent_id ?? null);
  return { level: nextLevel, parent_id: nextParentId };
}

export async function assertCategoryParent(
  supabase: SupabaseClient,
  payload: Partial<CategoryPayload>,
  categoryId?: string
) {
  if (payload.level === 1) return null;
  if (!payload.parent_id) return "二级分类必须选择所属一级分类";
  if (categoryId && payload.parent_id === categoryId) return "分类不能选择自身作为父级";
  const { data: parent, error } = await supabase
    .from("categories")
    .select("id,level")
    .eq("id", payload.parent_id)
    .maybeSingle();
  if (error || !parent) return "所属一级分类不存在";
  if ((parent as { level?: number }).level !== 1) return "二级分类只能归属一级分类";
  return null;
}

function normalizePersistedComparable(value: unknown): unknown {
  if (value === undefined || value === "") return null;
  if (typeof value === "string") {
    const text = value.trim();
    return text || null;
  }
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean" || value === null) return value;
  if (Array.isArray(value)) return value.map((item) => normalizePersistedComparable(item));
  if (isPlainObject(value)) {
    return Object.keys(value)
      .sort()
      .reduce<Record<string, unknown>>((next, key) => {
        next[key] = normalizePersistedComparable(value[key]);
        return next;
      }, {});
  }
  return value;
}

function comparableValuesMatch(left: unknown, right: unknown) {
  const normalizedLeft = normalizePersistedComparable(left);
  const normalizedRight = normalizePersistedComparable(right);
  if (typeof normalizedLeft === "number" || typeof normalizedRight === "number") {
    const leftNumber = Number(normalizedLeft);
    const rightNumber = Number(normalizedRight);
    return Number.isFinite(leftNumber) && Number.isFinite(rightNumber) && Math.abs(leftNumber - rightNumber) < 0.000001;
  }
  return JSON.stringify(normalizedLeft) === JSON.stringify(normalizedRight);
}

export function verifyPersistedProduct(row: unknown, payload: Partial<ProductPayload>) {
  if (!isPlainObject(row)) return "商品保存失败，数据库没有返回最新商品";

  const mismatchedFields = Object.keys(payload).filter((key) => {
    if (key === "subcategory_id" || key === "gallery" || key === "has_skus") return false;
    const field = key as keyof ProductPayload;
    return !comparableValuesMatch(payload[field], row[field]);
  });

  if (mismatchedFields.length > 0) return "商品保存验证失败，请刷新后重试";
  return null;
}

export async function auditCatalogAction(input: {
  request: Request;
  user: User;
  action: string;
  module: "products" | "categories";
  targetType: string;
  targetId?: string | null;
  targetLabel?: string | null;
  result: "success" | "failed";
  beforeSummary?: unknown;
  afterSummary?: unknown;
  errorMessage?: unknown;
}) {
  await writeAdminAuditLog({
    request: input.request,
    admin: { id: input.user.id, email: input.user.email ?? null },
    action: input.action,
    module: input.module,
    targetType: input.targetType,
    targetId: input.targetId ?? null,
    targetLabel: input.targetLabel ?? null,
    result: input.result,
    beforeSummary: input.beforeSummary,
    afterSummary: input.afterSummary,
    errorMessage: input.errorMessage,
  });
}
