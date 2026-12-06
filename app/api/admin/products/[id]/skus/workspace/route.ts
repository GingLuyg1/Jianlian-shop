import { readSkuCategoryError } from "@/lib/products/draft-category-guard.mjs";
import { randomUUID } from "crypto";
import { NextResponse } from "next/server";

import { auditCatalogAction, requireCatalogAdmin } from "../../../../catalog/_shared";
import { revalidateProductCache } from "@/lib/cache/cache-tags";
import { inspectCatalogSkuSchema } from "@/lib/products/catalog-readiness.mjs";
import { syncProductDeliveryModeFromSkus, syncSharedSkuCodeInventory } from "@/lib/products/sku-summary";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

const MAX_MUTATIONS = 100;
const PAYLOAD_FIELDS = new Set(["sku_title", "sku_code", "price", "original_price", "stock", "status", "delivery_type", "image_url", "sort_order"]);
const STABLE_CODES = new Set([
  "INVALID_SKU_WORKSPACE",
  "SKU_WORKSPACE_STALE",
  "SKU_OWNERSHIP_MISMATCH",
  "SKU_CODE_CONFLICT",
  "SKU_ACTIVATION_NOT_READY",
  "SKU_BATCH_LIMIT_EXCEEDED",
  "PRODUCT_NOT_FOUND",
]);

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function errorCode(error: unknown) {
  const value = error as { message?: unknown; details?: unknown } | null;
  const message = String(value?.message ?? "");
  return Array.from(STABLE_CODES).find((code) => message.includes(code)) ?? "SKU_WORKSPACE_SAVE_FAILED";
}

function safeDetails(error: unknown, code: string) {
  if (code !== "SKU_ACTIVATION_NOT_READY") return undefined;
  const raw = String((error as { details?: unknown } | null)?.details ?? "");
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return undefined;
    return parsed.map((item) => ({
      sku_id: typeof item?.sku_id === "string" ? item.sku_id : null,
      sku_code: typeof item?.sku_code === "string" ? item.sku_code : null,
      reasons: Array.isArray(item?.reasons) ? item.reasons.filter((reason: unknown) => typeof reason === "string") : [],
    }));
  } catch {
    return undefined;
  }
}

function statusFor(code: string) {
  if (code === "PRODUCT_NOT_FOUND") return 404;
  if (code === "INVALID_SKU_WORKSPACE" || code === "SKU_BATCH_LIMIT_EXCEEDED") return 400;
  if (["SKU_WORKSPACE_STALE", "SKU_OWNERSHIP_MISMATCH", "SKU_CODE_CONFLICT", "SKU_ACTIVATION_NOT_READY"].includes(code)) return 409;
  return 500;
}

function messageFor(code: string) {
  if (code === "SKU_WORKSPACE_STALE") return "SKU 已被其他操作修改，请刷新后重新确认";
  if (code === "SKU_ACTIVATION_NOT_READY") return "SKU 激活条件未满足，请处理 readiness 问题后重试";
  if (code === "SKU_CODE_CONFLICT") return "SKU Code 已存在或本次修改产生冲突";
  if (code === "SKU_OWNERSHIP_MISMATCH") return "SKU 不属于当前商品，请刷新后重试";
  if (code === "SKU_BATCH_LIMIT_EXCEEDED") return `一次最多保存 ${MAX_MUTATIONS} 个 SKU`;
  if (code === "PRODUCT_NOT_FOUND") return "商品不存在";
  if (code === "INVALID_SKU_WORKSPACE") return "SKU workspace 参数无效";
  return "SKU workspace 保存失败";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function validOperationEnvelope(value: unknown) {
  if (!isRecord(value) || !isRecord(value.payload)) return false;
  if (Object.keys(value.payload).length !== PAYLOAD_FIELDS.size
      || Object.keys(value.payload).some((key) => !PAYLOAD_FIELDS.has(key))) return false;
  if (value.type === "create") {
    return typeof value.client_id === "string"
      && Object.keys(value).length === 3
      && Object.keys(value).every((key) => ["type", "client_id", "payload"].includes(key));
  }
  if (value.type === "update") {
    return typeof value.sku_id === "string"
      && typeof value.expected_updated_at === "string"
      && Object.keys(value).length === 4
      && Object.keys(value).every((key) => ["type", "sku_id", "expected_updated_at", "payload"].includes(key));
  }
  return false;
}

function normalizePgTimestampToMicros(value: string | null | undefined): bigint | null {
  if (!value || typeof value !== "string") return null;
  const trimmed = value.trim();
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:?\d{2})$/.exec(trimmed);
  if (!match) {
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) ? BigInt(ms) * BigInt(1000) : null;
  }
  const [, datePart, timePart, fracRaw = "", tzRaw] = match;
  const tz = tzRaw === "Z" ? "Z" : tzRaw.includes(":") ? tzRaw : `${tzRaw.slice(0, 3)}:${tzRaw.slice(3)}`;
  const baseMs = Date.parse(`${datePart}T${timePart}${tz}`);
  if (!Number.isFinite(baseMs)) return null;
  const micros = Number(fracRaw.padEnd(6, "0").slice(0, 6));
  return BigInt(baseMs) * BigInt(1000) + BigInt(micros);
}

function timestampsEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  if (a === b) return true;
  const ma = normalizePgTimestampToMicros(a);
  const mb = normalizePgTimestampToMicros(b);
  return ma !== null && mb !== null && ma === mb;
}

export async function POST(request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const requestId = randomUUID();
  const admin = await requireCatalogAdmin(requestId);
  if (!admin.ok) return admin.response;
  const service = getSupabaseServiceRoleClient();
  if (!service) return json({ error: "SKU 保存权限不可用", code: "SKU_WORKSPACE_SAVE_UNAVAILABLE", requestId }, 503);
  const schemaReadiness = await inspectCatalogSkuSchema(service);
  if (!schemaReadiness.ready) {
    return json({ error: "SKU schema 尚未就绪，写入已安全阻止", code: "CATALOG_SKU_SCHEMA_NOT_READY", diagnostics: schemaReadiness, requestId }, 503);
  }

  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || Array.isArray(body) || Object.keys(body).some((key) => key !== "operations")
      || !Array.isArray(body.operations) || body.operations.length === 0
      || body.operations.some((operation) => !validOperationEnvelope(operation))) {
    return json({ error: "SKU workspace 参数无效", code: "INVALID_SKU_WORKSPACE", requestId }, 400);
  }
  if (body.operations.length > MAX_MUTATIONS) {
    return json({ error: `一次最多保存 ${MAX_MUTATIONS} 个 SKU`, code: "SKU_BATCH_LIMIT_EXCEEDED", requestId }, 400);
  }

  const categoryError = await readSkuCategoryError(service, params.id, body.operations.map((operation: unknown) => isRecord(operation) && isRecord(operation.payload) ? operation.payload.status : null));
  if (categoryError) return json({ error: categoryError, code: "SKU_CATEGORY_NOT_PUBLISHABLE", requestId }, 409);

  // Fast read-only optimistic lock preflight before calling the RPC:
  // PostgreSQL SQLSTATE 40001 (serialization_failure) triggers up to ~128s automatic retries in PostgREST,
  // which exceeds Nginx's 60s timeout and leaves the admin dialog stuck in "保存中..." until 504.
  const updateOps = body.operations.filter(
    (op): op is { type: "update"; sku_id: string; expected_updated_at: string; payload: Record<string, unknown> } =>
      isRecord(op) && op.type === "update" && typeof op.sku_id === "string" && typeof op.expected_updated_at === "string"
  );
  if (updateOps.length > 0) {
    const { data: existingSkus, error: preReadError } = await service
      .from("product_skus")
      .select("id,updated_at")
      .eq("product_id", params.id)
      .in("id", updateOps.map((op) => op.sku_id));
    if (!preReadError && Array.isArray(existingSkus)) {
      const existingById = new Map(
        (existingSkus as Array<{ id?: unknown; updated_at?: unknown }>).map((row) => [
          String(row.id ?? ""),
          row.updated_at ? String(row.updated_at) : null,
        ])
      );
      for (const op of updateOps) {
        if (!existingById.has(op.sku_id)) {
          return json({ error: messageFor("SKU_OWNERSHIP_MISMATCH"), code: "SKU_OWNERSHIP_MISMATCH", requestId }, 409);
        }
        if (!timestampsEqual(existingById.get(op.sku_id), op.expected_updated_at)) {
          return json({ error: messageFor("SKU_WORKSPACE_STALE"), code: "SKU_WORKSPACE_STALE", requestId }, 409);
        }
      }
    }
  }

  const { data, error } = await service.rpc("admin_save_product_sku_workspace", {
    p_product_id: params.id,
    p_operations: body.operations,
  });
  if (error || !data || typeof data !== "object") {
    const code = errorCode(error);
    const details = safeDetails(error, code);
    console.error("[AdminSkuWorkspace] RPC save failed", {
      requestId,
      productId: params.id,
      code,
      pgCode: (error as { code?: unknown } | null)?.code ?? null,
      operationCount: body.operations.length,
    });
    await auditCatalogAction({
      request,
      user: admin.user,
      action: "save_product_sku_workspace",
      module: "products",
      targetType: "product_sku_workspace",
      targetId: params.id,
      result: "failed",
      afterSummary: { operation_count: body.operations.length, code },
      errorMessage: code,
    });
    return json({ error: messageFor(code), code, ...(details ? { blocked_items: details } : {}), requestId }, statusFor(code));
  }

  const result = data as Record<string, unknown>;
  const savedSkus = Array.isArray(result.skus) ? (result.skus as Array<{ id?: unknown }>) : [];
  if (savedSkus.length > 0) {
    await syncSharedSkuCodeInventory(
      service,
      savedSkus.map((item) => String(item?.id ?? "")).filter(Boolean)
    );
    await syncProductDeliveryModeFromSkus(service, params.id).catch(() => null);
  }
  const { data: productForCache } = await service
    .from("products")
    .select("id,slug,category_id")
    .eq("id", params.id)
    .maybeSingle();
  if (productForCache) {
    revalidateProductCache({
      id: params.id,
      slug: String(productForCache.slug ?? ""),
      categoryId: String(productForCache.category_id ?? ""),
    });
  }
  await auditCatalogAction({
    request,
    user: admin.user,
    action: "save_product_sku_workspace",
    module: "products",
    targetType: "product_sku_workspace",
    targetId: params.id,
    result: "success",
    afterSummary: {
      created_count: Number(result.created_count ?? 0),
      updated_count: Number(result.updated_count ?? 0),
      no_change_count: Number(result.no_change_count ?? 0),
    },
  });
  return json({ ...result, requestId });
}
