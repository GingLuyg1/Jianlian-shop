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
import { revalidateCategoryCache } from "@/lib/cache/cache-tags";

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
    afterSummary: data,
  });

  return jsonResponse({ category: data });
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



