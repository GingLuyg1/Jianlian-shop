import {
  CATEGORY_FIELDS,
  assertCategoryParent,
  auditCatalogAction,
  jsonResponse,
  normalizeCategoryPayload,
  parseBody,
  requireCatalogAdmin,
  resolveCategoryParentForPatch,
} from "../../_shared";

import { markMediaReferenceByUrl } from "@/lib/media/media-service";
import { revalidateCategoryCache, revalidateProductCache } from "@/lib/cache/cache-tags";
import {
  inferSubcategoryRenames,
  normalizeSubcategoryKey,
  rewriteShortDescriptionSubcategoryPrefix,
  sanitizeSubcategoryRenames,
} from "@/lib/catalog/subcategory-order.mjs";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

function extractSubcategoryNamesFromDescription(desc: string | null | undefined): string[] {
  const m = String(desc ?? "").match(/\[SUBCATEGORIES:([^\]]*)\]/);
  if (!m) return [];
  return m[1]
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);
}

type RouteContext = {
  params: Promise<{ categoryId: string }>;
};

export async function PATCH(request: Request, props: RouteContext) {
  const params = await props.params;
  const admin = await requireCatalogAdmin();
  if (!admin.ok) return admin.response;

  const { data: before, error: beforeError } = await admin.supabase
    .from("categories")
    .select(CATEGORY_FIELDS)
    .eq("id", params.categoryId)
    .maybeSingle();
  if (beforeError || !before) return jsonResponse({ error: "分类不存在或已被删除" }, 404);

  const body = parseBody(await request.json().catch(() => ({})));
  const beforeDescription =
    typeof (before as { description?: unknown }).description === "string"
      ? ((before as { description: string }).description)
      : null;
  const { payload, errors } = normalizeCategoryPayload(body, true, beforeDescription);
  if (Object.keys(errors).length > 0) {
    return jsonResponse({ error: "分类信息填写不完整", errors }, 400);
  }
  if (Object.keys(payload).length === 0) {
    return jsonResponse({ error: "没有需要保存的分类变更" }, 400);
  }

  const beforeRecord = before as { level?: 1 | 2 | null; parent_id?: string | null };
  const resolvedHierarchy = resolveCategoryParentForPatch(beforeRecord, payload);
  if ((beforeRecord.level ?? 1) === 1 && resolvedHierarchy.level === 2) {
    const { count: childCount, error: childError } = await admin.supabase
      .from("categories")
      .select("id", { count: "exact", head: true })
      .eq("parent_id", params.categoryId);
    if (childError) return jsonResponse({ error: "分类层级校验失败，请稍后重试" }, 400);
    if ((childCount ?? 0) > 0) {
      return jsonResponse({ error: "该一级分类下还有子分类，不能改为二级分类" }, 400);
    }
  }

  const parentError = await assertCategoryParent(
    admin.supabase,
    { ...payload, level: resolvedHierarchy.level, parent_id: resolvedHierarchy.parent_id },
    params.categoryId
  );
  if (parentError) return jsonResponse({ error: parentError }, 400);

  const { data, error } = await admin.supabase
    .from("categories")
    .update(payload)
    .eq("id", params.categoryId)
    .select(CATEGORY_FIELDS)
    .single();
  if (error) {
    await auditCatalogAction({
      request,
      user: admin.user,
      action: "update_category",
      module: "categories",
      targetType: "category",
      targetId: params.categoryId,
      targetLabel: String((before as { name?: unknown }).name ?? ""),
      result: "failed",
      beforeSummary: before,
      afterSummary: payload,
      errorMessage: "分类保存失败",
    });
    return jsonResponse({ error: "分类保存失败，请检查分类标识是否重复" }, 400);
  }

  await markMediaReferenceByUrl(admin.supabase, (data as { icon?: string | null }).icon, "category", params.categoryId);

  // Cascade subcategory renames to products within THIS category only (never cross-category).
  const beforeSubs = extractSubcategoryNamesFromDescription(beforeDescription);
  const nextSubs = extractSubcategoryNamesFromDescription(
    typeof (data as { description?: unknown }).description === "string"
      ? (data as { description: string }).description
      : null
  );
  const explicitRenames = sanitizeSubcategoryRenames(body.subcategory_renames);
  const inferredRenames = explicitRenames.length > 0 ? [] : inferSubcategoryRenames(beforeSubs, nextSubs);
  const appliedRenames = explicitRenames.length > 0 ? explicitRenames : inferredRenames;

  let syncedProductsCount = 0;
  let failedProductsCount = 0;
  if (appliedRenames.length > 0 && resolvedHierarchy.level === 2) {
    const renameByKey = new Map<string, { from: string; to: string }>();
    for (const r of appliedRenames) {
      renameByKey.set(normalizeSubcategoryKey(r.from), r);
    }
    const writer = getSupabaseServiceRoleClient() ?? admin.supabase;
    const { data: catProducts, error: catProdErr } = await writer
      .from("products")
      .select("id,slug,short_description,metadata")
      .eq("category_id", params.categoryId)
      .limit(2000);

    if (catProdErr) {
      revalidateCategoryCache({
        id: params.categoryId,
        parentId: String((data as { parent_id?: unknown }).parent_id ?? "") || String((before as { parent_id?: unknown }).parent_id ?? ""),
      });
      await auditCatalogAction({
        request,
        user: admin.user,
        action: "update_category_cascade_subcategories",
        module: "categories",
        targetType: "category",
        targetId: params.categoryId,
        targetLabel: String((data as { name?: unknown }).name ?? ""),
        result: "failed",
        afterSummary: { appliedRenames },
        errorMessage: "读取分类下商品失败，无法同步子分类归属",
      });
      return jsonResponse(
        {
          error: "分类目录已保存，但读取该分类下商品失败，未能同步子分类归属，请稍后重试",
          category: data,
          synced_products_count: 0,
          applied_renames: appliedRenames,
        },
        500
      );
    }

    const nowIso = new Date().toISOString();
    for (const row of (catProducts ?? []) as Array<{
      id: string;
      slug?: string | null;
      short_description?: string | null;
      metadata?: Record<string, unknown> | null;
    }>) {
      const meta = row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
        ? row.metadata
        : null;
      const curSub = typeof meta?.subcategory === "string" ? meta.subcategory.trim() : "";
      if (!curSub) continue;
      const rule = renameByKey.get(normalizeSubcategoryKey(curSub));
      if (!rule) continue;
      if (curSub === rule.to) continue;

      const nextMeta: Record<string, unknown> = { ...(meta ?? {}), subcategory: rule.to };
      const nextShort = rewriteShortDescriptionSubcategoryPrefix(
        row.short_description,
        curSub,
        rule.to
      );
      const patchBody: Record<string, unknown> = {
        metadata: nextMeta,
        updated_at: nowIso,
      };
      if (nextShort !== String(row.short_description ?? "")) {
        patchBody.short_description = nextShort;
      }
      const { error: updErr } = await writer
        .from("products")
        .update(patchBody)
        .eq("id", row.id)
        .eq("category_id", params.categoryId);
      if (updErr) {
        failedProductsCount += 1;
      } else {
        syncedProductsCount += 1;
        revalidateProductCache({ id: row.id, slug: row.slug ?? undefined });
      }
    }

    if (failedProductsCount > 0) {
      revalidateCategoryCache({
        id: params.categoryId,
        parentId: String((data as { parent_id?: unknown }).parent_id ?? "") || String((before as { parent_id?: unknown }).parent_id ?? ""),
      });
      await auditCatalogAction({
        request,
        user: admin.user,
        action: "update_category_cascade_subcategories",
        module: "categories",
        targetType: "category",
        targetId: params.categoryId,
        targetLabel: String((data as { name?: unknown }).name ?? ""),
        result: "failed",
        afterSummary: { appliedRenames, syncedProductsCount, failedProductsCount },
        errorMessage: `部分商品同步失败（成功 ${syncedProductsCount}，失败 ${failedProductsCount}）`,
      });
      return jsonResponse(
        {
          error: `分类目录已保存，但有 ${failedProductsCount} 个商品同步失败（已成功 ${syncedProductsCount} 个），请重试`,
          category: data,
          synced_products_count: syncedProductsCount,
          failed_products_count: failedProductsCount,
          applied_renames: appliedRenames,
        },
        500
      );
    }
  }

  const beforeParentId = String((before as { parent_id?: unknown }).parent_id ?? "");
  const nextParentId = String((data as { parent_id?: unknown }).parent_id ?? "");
  revalidateCategoryCache({
    id: params.categoryId,
    parentId: nextParentId || beforeParentId,
  });
  if (beforeParentId && nextParentId && beforeParentId !== nextParentId) {
    revalidateCategoryCache({
      id: params.categoryId,
      parentId: beforeParentId,
    });
  }

  await auditCatalogAction({
    request,
    user: admin.user,
    action: "update_category",
    module: "categories",
    targetType: "category",
    targetId: params.categoryId,
    targetLabel: String((data as { name?: unknown }).name ?? ""),
    result: "success",
    beforeSummary: before,
    afterSummary: {
      ...(data as Record<string, unknown>),
      applied_renames: appliedRenames,
      synced_products_count: syncedProductsCount,
    },
  });

  return jsonResponse({
    category: data,
    synced_products_count: syncedProductsCount,
    applied_renames: appliedRenames,
  });
}

export async function DELETE(request: Request, props: RouteContext) {
  const params = await props.params;
  const admin = await requireCatalogAdmin();
  if (!admin.ok) return admin.response;

  const { data: before, error: beforeError } = await admin.supabase
    .from("categories")
    .select(CATEGORY_FIELDS)
    .eq("id", params.categoryId)
    .maybeSingle();
  if (beforeError || !before) return jsonResponse({ error: "分类不存在或已被删除" }, 404);

  const { count: childCount, error: childError } = await admin.supabase
    .from("categories")
    .select("id", { count: "exact", head: true })
    .eq("parent_id", params.categoryId);
  if (childError) return jsonResponse({ error: "分类删除校验失败，请稍后重试" }, 400);
  if ((childCount ?? 0) > 0) {
    return jsonResponse({ error: "该分类下还有子分类，请先移动或删除子分类" }, 400);
  }

  const { count: productCount, error: productError } = await admin.supabase
    .from("products")
    .select("id", { count: "exact", head: true })
    .eq("category_id", params.categoryId);
  if (productError) return jsonResponse({ error: "分类商品校验失败，请稍后重试" }, 400);
  if ((productCount ?? 0) > 0) {
    return jsonResponse({ error: "该分类下还有关联商品，请先移动商品后再删除" }, 400);
  }

  const { error } = await admin.supabase.from("categories").delete().eq("id", params.categoryId);
  if (error) {
    await auditCatalogAction({
      request,
      user: admin.user,
      action: "delete_category",
      module: "categories",
      targetType: "category",
      targetId: params.categoryId,
      targetLabel: String((before as { name?: unknown }).name ?? ""),
      result: "failed",
      beforeSummary: before,
      errorMessage: "分类删除失败",
    });
    return jsonResponse({ error: "分类删除失败，请稍后重试" }, 400);
  }

  await auditCatalogAction({
    request,
    user: admin.user,
    action: "delete_category",
    module: "categories",
    targetType: "category",
    targetId: params.categoryId,
    targetLabel: String((before as { name?: unknown }).name ?? ""),
    result: "success",
    beforeSummary: before,
  });

  revalidateCategoryCache({
    id: params.categoryId,
    parentId: String((before as { parent_id?: unknown }).parent_id ?? ""),
  });

  return jsonResponse({ ok: true });
}



