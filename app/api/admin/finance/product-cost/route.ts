import { NextResponse } from "next/server";

import { requireApiSuperAdmin } from "@/lib/admin/api-auth";
import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import {
  applyVersionedCostToMetadata,
  extractMetadataCostCny,
  normalizeCostHistory,
  type CostEffectiveMode,
} from "@/lib/admin/metadata-cost.mjs";
import { invalidateServerCache } from "@/lib/cache/server-memory-cache";
import { enforceAdminWriteGuard } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const MAX_COST_CNY = 1_000_000;

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function asPlainObject(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return { ...(value as Record<string, unknown>) };
  }
  return {};
}

function toFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function extractCurrentCostPrice(metadata: unknown): number | null {
  const extracted = extractMetadataCostCny(metadata, { allowZero: true });
  return extracted ? extracted.costCny : null;
}

function parseCostInput(value: unknown): { ok: true; value: number | null } | { ok: false; error: string } {
  if (value === null || value === undefined || value === "") {
    return { ok: true, value: null };
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > MAX_COST_CNY) {
    return { ok: false, error: `单位成本必须是 0 到 ${MAX_COST_CNY} 之间的有效数字` };
  }
  return { ok: true, value: Number(parsed.toFixed(4)) };
}

function parseEffectiveMode(value: unknown): CostEffectiveMode {
  if (value === "future_only" || value === "retroactive" || value === "auto") {
    return value;
  }
  return "auto";
}

function applyCostToMetadata(
  metadata: unknown,
  costPriceCny: number | null,
  options: {
    effectiveMode: CostEffectiveMode;
    effectiveFrom?: string | null;
    updatedBy?: string | null;
  }
): Record<string, unknown> {
  return applyVersionedCostToMetadata(metadata, costPriceCny, options);
}

export async function GET(request: Request) {
  const admin = await requireApiSuperAdmin();
  if (!admin.ok) return admin.response;

  const url = new URL(request.url);
  const productId = (url.searchParams.get("productId") ?? "").trim();
  if (!productId) {
    return jsonResponse({ error: "缺少商品 ID" }, 400);
  }

  const service = getSupabaseServiceRoleClient() ?? admin.supabase;
  const [{ data: product, error: prodErr }, { data: skus, error: skuErr }] = await Promise.all([
    service
      .from("products")
      .select("id,name,price,status,has_skus,metadata")
      .eq("id", productId)
      .maybeSingle(),
    service
      .from("product_skus")
      .select("id,product_id,sku_title,sku_code,price,status,sort_order,metadata")
      .eq("product_id", productId)
      .order("sort_order", { ascending: true }),
  ]);

  if (prodErr) {
    return jsonResponse({ error: "商品信息读取失败" }, 500);
  }
  if (!product) {
    return jsonResponse({ error: "商品不存在或已被删除" }, 404);
  }
  if (skuErr) {
    return jsonResponse({ error: "商品规格读取失败" }, 500);
  }

  const productRow = product as {
    id: string;
    name: string;
    price: number | string | null;
    status: string | null;
    has_skus: boolean | null;
    metadata: unknown;
  };
  const skuRows = (skus ?? []) as Array<{
    id: string;
    sku_title: string | null;
    sku_code: string | null;
    price: number | string | null;
    status: string | null;
    metadata: unknown;
  }>;

  return jsonResponse({
    product: {
      id: productRow.id,
      name: productRow.name,
      price: toFiniteNumber(productRow.price) ?? 0,
      status: productRow.status ?? "active",
      hasSkus: Boolean(productRow.has_skus) || skuRows.length > 0,
      costPriceCny: extractCurrentCostPrice(productRow.metadata),
      costHistory: normalizeCostHistory(asPlainObject(productRow.metadata).cost_history),
    },
    skus: skuRows.map((sku) => ({
      id: sku.id,
      title: sku.sku_title ?? sku.sku_code ?? "默认规格",
      price: toFiniteNumber(sku.price) ?? 0,
      status: sku.status ?? "active",
      costPriceCny: extractCurrentCostPrice(sku.metadata),
      costHistory: normalizeCostHistory(asPlainObject(sku.metadata).cost_history),
    })),
  });
}

export async function POST(request: Request) {
  const admin = await requireApiSuperAdmin();
  if (!admin.ok) return admin.response;

  const guardError = enforceAdminWriteGuard(request, admin.user.id, "finance_product_cost", 64 * 1024);
  if (guardError) return guardError;

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return jsonResponse({ error: "服务端商品成本写入权限不可用" }, 503);
  }

  const body = (await request.json().catch(() => null)) as {
    productId?: unknown;
    costPriceCny?: unknown;
    applyToAllSkus?: unknown;
    skuIds?: unknown;
    skuUpdates?: unknown;
    effectiveMode?: unknown;
    effectiveFrom?: unknown;
  } | null;

  if (!body || typeof body !== "object") {
    return jsonResponse({ error: "请求参数格式错误" }, 400);
  }

  const effectiveMode = parseEffectiveMode(body.effectiveMode);
  const effectiveFrom =
    typeof body.effectiveFrom === "string" && !Number.isNaN(Date.parse(body.effectiveFrom))
      ? new Date(body.effectiveFrom).toISOString()
      : new Date().toISOString();
  const costVersionOptions = {
    effectiveMode,
    effectiveFrom,
    updatedBy: admin.user.email ?? admin.user.id ?? null,
  };

  const productId = typeof body.productId === "string" ? body.productId.trim() : "";
  if (!productId) {
    return jsonResponse({ error: "缺少商品 ID" }, 400);
  }

  const hasSkuUpdates = Array.isArray(body.skuUpdates) && body.skuUpdates.length > 0;
  const parsedSkuUpdates: Array<{ skuId: string; costPriceCny: number | null }> = [];
  if (hasSkuUpdates) {
    if ((body.skuUpdates as unknown[]).length > 100) {
      return jsonResponse({ error: "单次最多更新 100 个规格成本" }, 400);
    }
    for (const raw of body.skuUpdates as unknown[]) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return jsonResponse({ error: "规格成本项格式错误" }, 400);
      }
      const item = raw as Record<string, unknown>;
      const skuId = typeof item.skuId === "string" ? item.skuId.trim() : "";
      if (!skuId) {
        return jsonResponse({ error: "规格成本项缺少 skuId" }, 400);
      }
      const parsed = parseCostInput(item.costPriceCny);
      if (!parsed.ok) {
        return jsonResponse({ error: parsed.error }, 400);
      }
      parsedSkuUpdates.push({ skuId, costPriceCny: parsed.value });
    }
  }

  let unifiedCostPrice: number | null | undefined = undefined;
  if ("costPriceCny" in body) {
    const parsed = parseCostInput(body.costPriceCny);
    if (!parsed.ok) {
      return jsonResponse({ error: parsed.error }, 400);
    }
    unifiedCostPrice = parsed.value;
  }

  if (!hasSkuUpdates && unifiedCostPrice === undefined) {
    return jsonResponse({ error: "请提供要写入的成本价" }, 400);
  }

  const [{ data: product, error: prodErr }, { data: existingSkus, error: skuErr }] = await Promise.all([
    service
      .from("products")
      .select("id,name,metadata")
      .eq("id", productId)
      .maybeSingle(),
    service
      .from("product_skus")
      .select("id,sku_title,metadata")
      .eq("product_id", productId),
  ]);

  if (prodErr) {
    return jsonResponse({ error: "商品信息查询失败" }, 500);
  }
  if (!product) {
    return jsonResponse({ error: "目标商品不存在或已被删除" }, 404);
  }
  if (skuErr) {
    return jsonResponse({ error: "商品规格查询失败" }, 500);
  }

  const productRow = product as { id: string; name: string; metadata: unknown };
  const skuRows = (existingSkus ?? []) as Array<{ id: string; sku_title: string | null; metadata: unknown }>;
  const skuMap = new Map(skuRows.map((row) => [row.id, row]));

  const beforeProductCost = extractCurrentCostPrice(productRow.metadata);
  const beforeSkuCosts = Object.fromEntries(
    skuRows.map((row) => [row.id, extractCurrentCostPrice(row.metadata)])
  );

  // Validate and prepare SKU metadata updates BEFORE mutating products so invalid SKU IDs never leave partial writes.
  const targetSkuMutations: Array<{ id: string; nextMeta: Record<string, unknown>; costPriceCny: number | null }> = [];
  if (hasSkuUpdates) {
    for (const patch of parsedSkuUpdates) {
      const existing = skuMap.get(patch.skuId);
      if (!existing) {
        return jsonResponse({ error: "包含不属于该商品的规格 ID" }, 400);
      }
      targetSkuMutations.push({
        id: existing.id,
        nextMeta: applyCostToMetadata(existing.metadata, patch.costPriceCny, costVersionOptions),
        costPriceCny: patch.costPriceCny,
      });
    }
  } else if (unifiedCostPrice !== undefined && skuRows.length > 0) {
    const applyToAllSkus = body.applyToAllSkus !== false;
    const requestedSkuIds = Array.isArray(body.skuIds)
      ? new Set(body.skuIds.filter((v): v is string => typeof v === "string" && v.trim().length > 0))
      : null;

    const skusToUpdate = applyToAllSkus
      ? skuRows
      : requestedSkuIds && requestedSkuIds.size > 0
        ? skuRows.filter((row) => requestedSkuIds.has(row.id))
        : skuRows.length === 1
          ? skuRows
          : [];

    for (const row of skusToUpdate) {
      targetSkuMutations.push({
        id: row.id,
        nextMeta: applyCostToMetadata(row.metadata, unifiedCostPrice, costVersionOptions),
        costPriceCny: unifiedCostPrice,
      });
    }
  }

  // Determine product-level cost fallback
  let nextProductCost: number | null;
  if (unifiedCostPrice !== undefined) {
    nextProductCost = unifiedCostPrice;
  } else {
    const firstNonNull = parsedSkuUpdates.find((item) => item.costPriceCny !== null)?.costPriceCny ?? null;
    nextProductCost = firstNonNull;
  }

  const nextProductMetadata = applyCostToMetadata(
    productRow.metadata,
    nextProductCost,
    costVersionOptions
  );
  const { error: updateProdErr } = await service
    .from("products")
    .update({ metadata: nextProductMetadata })
    .eq("id", productId);

  if (updateProdErr) {
    return jsonResponse({ error: "商品主成本写入失败，请重试" }, 500);
  }

  let updatedSkuCount = 0;
  const failedSkuIds: string[] = [];
  await Promise.all(
    targetSkuMutations.map(async (mutation) => {
      const { error: updErr } = await service
        .from("product_skus")
        .update({ metadata: mutation.nextMeta })
        .eq("id", mutation.id)
        .eq("product_id", productId);
      if (updErr) {
        failedSkuIds.push(mutation.id);
      } else {
        updatedSkuCount += 1;
      }
    })
  );

  invalidateServerCache(["dashboard", "dashboard_series"]);

  await writeAdminAuditLog({
    request,
    admin: { id: admin.user.id, email: admin.user.email ?? null },
    action: "finance.product_cost.update",
    module: "products",
    targetType: "product",
    targetId: productRow.id,
    targetLabel: productRow.name,
    result: failedSkuIds.length === 0 ? "success" : "failed",
    beforeSummary: {
      product_cost_cny: beforeProductCost,
      sku_costs: beforeSkuCosts,
    },
    afterSummary: {
      product_cost_cny: nextProductCost,
      effective_mode: effectiveMode,
      effective_from: effectiveFrom,
      updated_sku_count: updatedSkuCount,
      failed_sku_count: failedSkuIds.length,
    },
    errorMessage: failedSkuIds.length > 0 ? `部分规格成本更新失败(${failedSkuIds.length})` : undefined,
  });

  if (failedSkuIds.length > 0) {
    return jsonResponse(
      {
        error: "商品主成本已保存，但部分规格同步失败，请重试",
        productId: productRow.id,
        costPriceCny: nextProductCost,
        updatedSkuCount,
      },
      500
    );
  }

  return jsonResponse({
    ok: true,
    productId: productRow.id,
    productName: productRow.name,
    costPriceCny: nextProductCost,
    effectiveMode,
    effectiveFrom,
    updatedSkuCount,
  });
}
