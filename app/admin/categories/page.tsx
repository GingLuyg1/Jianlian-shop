"use client";

import Link from "next/link";
import { type FormEvent, type ReactNode, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Edit, ExternalLink, GripVertical, Layers, Loader2, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";

import AdminEmptyState from "@/components/admin/AdminEmptyState";
import AdminErrorState from "@/components/admin/AdminErrorState";
import AdminPageShell from "@/components/admin/AdminPageShell";
import AdminTableSkeleton from "@/components/admin/AdminTableSkeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { invalidatePublicCategories } from "@/lib/catalog/public-category-snapshot";
import {
  createCategory,
  deleteCategory,
  isCategoryEnabled,
  listCategoriesWithCounts,
  reorderCategories,
  setCategoryStatus,
  updateCategory,
  type AdminCategory,
  type CategoryPayload,
} from "@/lib/supabase/admin-catalog";
import { cn } from "@/lib/utils";

type CategoryForm = {
  id?: string;
  parent_id: string;
  level: 1 | 2;
  name: string;
  slug: string;
  icon: string;
  description: string;
  sort_order: string;
  is_active: boolean;
  subcategories: string[];
  rawMetadata?: Record<string, unknown> | null;
};

type FieldErrors = Record<string, string>;

function extractSubcategoriesFromCategory(category?: AdminCategory | null): string[] {
  const raw = category?.metadata?.subcategories as unknown;
  if (!Array.isArray(raw)) return [];
  const names: string[] = [];
  for (const item of raw as unknown[]) {
    if (typeof item === "string" && item.trim()) {
      names.push(item.trim());
    } else if (
      item &&
      typeof item === "object" &&
      "name" in item &&
      typeof (item as { name?: unknown }).name === "string" &&
      (item as { name: string }).name.trim()
    ) {
      names.push((item as { name: string }).name.trim());
    }
  }
  return Array.from(new Set(names));
}

function emptyCategoryForm(parentId = ""): CategoryForm {
  return {
    parent_id: parentId,
    level: parentId ? 2 : 1,
    name: "",
    slug: "",
    icon: "",
    description: "",
    sort_order: "0",
    is_active: true,
    subcategories: [],
    rawMetadata: null,
  };
}

function sortCategories(a: AdminCategory, b: AdminCategory) {
  return (a.sort_order ?? 0) - (b.sort_order ?? 0) || (a.name || "").localeCompare(b.name || "");
}

function slugify(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function parseNumber(value: string, fallback = 0) {
  const next = Number(value);
  return Number.isFinite(next) ? next : fallback;
}

function isIntegerText(value: string) {
  return /^-?\d+$/.test(value.trim());
}

function getErrorText(error: unknown, fallback = "操作失败，请稍后重试") {
  return (error as { message?: string } | null | undefined)?.message ?? fallback;
}

function getCategoryPath(categoryId: string | null, categoryMap: Map<string, AdminCategory>) {
  if (!categoryId) return "未设置";
  const category = categoryMap.get(categoryId);
  if (!category) return "未匹配分类";
  const names: string[] = [category.name];
  if (category.parent_id) {
    const parent = categoryMap.get(category.parent_id);
    if (parent) names.unshift(parent.name);
  }
  return names.join(" / ");
}

export default function AdminCategoriesPage() {
  return (
    <Suspense fallback={<AdminTableSkeleton rows={8} />}>
      <AdminCategoriesPageInner />
    </Suspense>
  );
}

function AdminCategoriesPageInner() {
  const searchParams = useSearchParams();
  const initialQueryRef = useRef<{ root: string | null; category: string | null }>({
    root: searchParams.get("root"),
    category: searchParams.get("category"),
  });
  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [categoryProductCounts, setCategoryProductCounts] = useState<Record<string, number>>({});
  const [selectedRootId, setSelectedRootId] = useState("");
  const [selectedChildId, setSelectedChildId] = useState("");
  const [loadingCategories, setLoadingCategories] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [reorderingCategories, setReorderingCategories] = useState(false);
  const [draggedCategoryId, setDraggedCategoryId] = useState<string | null>(null);
  const [dragOverCategoryId, setDragOverCategoryId] = useState<string | null>(null);
  const [categoryForm, setCategoryForm] = useState<CategoryForm | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const selectedRootIdRef = useRef(selectedRootId);
  const selectedChildIdRef = useRef(selectedChildId);
  selectedRootIdRef.current = selectedRootId;
  selectedChildIdRef.current = selectedChildId;
  const setNotice = (message: string) => {
    if (message) toast.success(message);
  };

  const categoryMap = useMemo(() => new Map(categories.map((category) => [category.id, category])), [categories]);
  const rootCategories = useMemo(
    () => categories.filter((category) => category.level === 1).sort(sortCategories),
    [categories]
  );
  const selectedRoot = selectedRootId ? categoryMap.get(selectedRootId) ?? null : null;
  const childCategories = useMemo(
    () => (selectedRootId ? categories.filter((category) => category.parent_id === selectedRootId).sort(sortCategories) : []),
    [categories, selectedRootId]
  );
  const selectedChild = useMemo(
    () => (selectedChildId ? childCategories.find((category) => category.id === selectedChildId) ?? null : null),
    [childCategories, selectedChildId]
  );
  const selectedCategory = selectedChild ?? selectedRoot;

  const loadCategories = useCallback(async (opts?: { silent?: boolean }): Promise<AdminCategory[]> => {
    if (!opts?.silent) setLoadingCategories(true);
    setError("");
    try {
      const { categories: rows, productCounts } = await listCategoriesWithCounts();
      setCategories(rows);
      setCategoryProductCounts(productCounts);
      const roots = rows.filter((row) => row.level === 1).sort(sortCategories);
      const queryRoot = initialQueryRef.current.root;
      const queryCategory = initialQueryRef.current.category;
      initialQueryRef.current = { root: null, category: null };

      const currentRoot = selectedRootIdRef.current;
      const currentChild = selectedChildIdRef.current;
      const nextRoot =
        queryRoot && roots.some((row) => row.id === queryRoot)
          ? queryRoot
          : currentRoot && roots.some((row) => row.id === currentRoot)
            ? currentRoot
            : roots[0]?.id ?? "";

      const nextChildren = nextRoot
        ? rows.filter((row) => row.parent_id === nextRoot).sort(sortCategories)
        : [];

      const nextChild =
        queryCategory && nextChildren.some((row) => row.id === queryCategory)
          ? queryCategory
          : currentChild && nextChildren.some((row) => row.id === currentChild)
            ? currentChild
            : nextChildren[0]?.id ?? "";

      setSelectedRootId(nextRoot);
      setSelectedChildId(nextChild);
      return rows;
    } catch (loadError) {
      setError(getErrorText(loadError, "分类读取失败，请稍后重试"));
      return [];
    } finally {
      if (!opts?.silent) setLoadingCategories(false);
    }
  }, []);

  useEffect(() => {
    void loadCategories();
  }, [loadCategories]);

  function updateUrl(rootId: string, childId = "") {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (rootId) params.set("root", rootId);
    if (childId) params.set("category", childId);
    const nextUrl = `/admin/categories${params.toString() ? `?${params.toString()}` : ""}`;
    window.history.replaceState(window.history.state, "", nextUrl);
  }

  function selectRoot(categoryId: string, overrideRows?: AdminCategory[]) {
    const sourceRows = overrideRows ?? categories;
    setSelectedRootId(categoryId);
    const nextChildren = sourceRows.filter((c) => c.parent_id === categoryId).sort(sortCategories);
    const firstChildId = nextChildren[0]?.id ?? "";
    setSelectedChildId(firstChildId);
    updateUrl(categoryId, firstChildId);
  }

  function selectChild(categoryId: string) {
    setSelectedChildId(categoryId);
    updateUrl(selectedRootId, categoryId);
  }

  function openCreateRoot() {
    setNotice("");
    setError("");
    setFieldErrors({});
    setCategoryForm(emptyCategoryForm());
  }

  function openCreateChild() {
    setNotice("");
    setError("");
    setFieldErrors({});
    setCategoryForm(emptyCategoryForm(selectedRootId));
  }

  function openEditCategory(category: AdminCategory) {
    setNotice("");
    setError("");
    setFieldErrors({});
    setCategoryForm({
      id: category.id,
      parent_id: category.parent_id ?? "",
      level: category.level === 1 ? 1 : 2,
      name: category.name,
      slug: category.slug,
      icon: category.icon ?? "",
      description: category.description ?? "",
      sort_order: String(category.sort_order ?? 0),
      is_active: isCategoryEnabled(category),
      subcategories: extractSubcategoriesFromCategory(category),
      rawMetadata: category.metadata ?? null,
    });
  }

  function validateCategory(form: CategoryForm) {
    const errors: FieldErrors = {};
    if (!form.name.trim()) errors.name = "分类名称不能为空";
    if (!form.slug.trim()) errors.slug = "分类标识不能为空";
    if (!/^[a-z0-9-]+$/.test(form.slug.trim())) errors.slug = "分类标识只能包含小写字母、数字和短横线";
    if (!isIntegerText(form.sort_order)) errors.sort_order = "排序必须是有效整数";
    if (form.level === 2 && !form.parent_id) errors.parent_id = "请选择所属一级分类";
    return errors;
  }

  async function submitCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!categoryForm || saving) return;
    const errors = validateCategory(categoryForm);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    const cleanSubs = Array.from(new Set(categoryForm.subcategories.map((s) => s.trim()).filter(Boolean)));
    const nextMetadata: Record<string, unknown> = {
      ...(categoryForm.rawMetadata ?? {}),
      subcategories: cleanSubs.map((name, idx) => ({
        name,
        slug: name,
        sort_order: (idx + 1) * 10,
      })),
    };

    const payload: CategoryPayload = {
      parent_id: categoryForm.level === 1 ? null : categoryForm.parent_id,
      level: categoryForm.level,
      name: categoryForm.name.trim(),
      slug: categoryForm.slug.trim().toLowerCase(),
      icon: categoryForm.icon.trim() || null,
      description: categoryForm.description.trim() || null,
      sort_order: parseNumber(categoryForm.sort_order),
      is_active: categoryForm.is_active,
      ...(categoryForm.level === 2 ? { metadata: nextMetadata } : {}),
    };

    setSaving(true);
    setNotice("");
    setError("");
    try {
      const saved = categoryForm.id ? await updateCategory(categoryForm.id, payload) : await createCategory(payload);
      setNotice(categoryForm.id ? "分类已保存" : "分类已新增");
      setCategoryForm(null);
      setCategories((prev) => {
        const index = prev.findIndex((c) => c.id === saved.id);
        if (index >= 0) {
          const next = [...prev];
          next[index] = saved;
          return next;
        }
        return [...prev, saved];
      });
      void invalidatePublicCategories().catch(() => undefined);
      const refreshedRows = await loadCategories();
      if (saved.level === 1) selectRoot(saved.id, refreshedRows.length > 0 ? refreshedRows : undefined);
      if (saved.level === 2) {
        setSelectedRootId(saved.parent_id ?? "");
        setSelectedChildId(saved.id);
        updateUrl(saved.parent_id ?? "", saved.id);
      }
    } catch (saveError) {
      toast.error(getErrorText(saveError, "分类保存失败，请检查输入内容"));
    } finally {
      setSaving(false);
    }
  }

  async function removeCategory(category: AdminCategory) {
    if (saving) return;
    const ok = window.confirm(`确认删除分类“${category.name}”？`);
    if (!ok) return;
    setSaving(true);
    setNotice("");
    setError("");
    try {
      await deleteCategory(category.id);
      setNotice("分类已删除");
      if (selectedChildId === category.id) setSelectedChildId("");
      if (selectedRootId === category.id) setSelectedRootId("");
      void invalidatePublicCategories().catch(() => undefined);
      await loadCategories();
    } catch (deleteError) {
      toast.error(getErrorText(deleteError, "分类删除失败"));
    } finally {
      setSaving(false);
    }
  }

  async function toggleCategory(category: AdminCategory) {
    if (saving) return;
    setSaving(true);
    setNotice("");
    setError("");
    try {
      await setCategoryStatus(category, !isCategoryEnabled(category));
      setNotice("分类状态已更新");
      void invalidatePublicCategories().catch(() => undefined);
      await loadCategories();
    } catch (statusError) {
      toast.error(getErrorText(statusError, "分类状态更新失败"));
    } finally {
      setSaving(false);
    }
  }

  async function moveCategory(parentId: string | null, sourceId: string, targetId: string) {
    if (reorderingCategories || loadingCategories || saving || sourceId === targetId) return;
    const siblings = (parentId === null ? rootCategories : childCategories);
    const sourceIndex = siblings.findIndex((category) => category.id === sourceId);
    const targetIndex = siblings.findIndex((category) => category.id === targetId);
    if (sourceIndex < 0 || targetIndex < 0) return;

    const nextSiblings = [...siblings];
    const [moved] = nextSiblings.splice(sourceIndex, 1);
    nextSiblings.splice(targetIndex, 0, moved);
    const optimistic = nextSiblings.map((category, index) => ({ ...category, sort_order: (index + 1) * 10 }));
    const optimisticMap = new Map(optimistic.map((category) => [category.id, category]));
    const previous = categories;
    setCategories((current) => current.map((category) => optimisticMap.get(category.id) ?? category));
    setReorderingCategories(true);
    try {
      const saved = await reorderCategories(parentId, optimistic);
      const savedMap = new Map(saved.map((category) => [category.id, category]));
      setCategories((current) => current.map((category) => savedMap.get(category.id) ?? category));
      void invalidatePublicCategories().catch(() => undefined);
      toast.success(parentId === null ? "一级分类排序已保存，前台导航同步生效" : "分类排序已保存");
    } catch (reorderError) {
      setCategories(previous);
      toast.error(getErrorText(reorderError, "分类排序保存失败，已恢复原顺序"));
    } finally {
      setDraggedCategoryId(null);
      setDragOverCategoryId(null);
      setReorderingCategories(false);
    }
  }

  function moveCategoryByKeyboard(parentId: string | null, categoryId: string, direction: -1 | 1) {
    const siblings = parentId === null ? rootCategories : childCategories;
    const index = siblings.findIndex((category) => category.id === categoryId);
    const target = siblings[index + direction];
    if (index < 0 || !target) return;
    void moveCategory(parentId, categoryId, target.id);
  }

  return (
    <AdminPageShell
      variant="v2"
      title="分类管理"
      description="维护一级分类、二级分类及归属商品；一级分类排序将实时同步至前台导航与首页。"
      actions={
        <Button size="sm" onClick={openCreateRoot}>
          <Plus className="mr-2 h-4 w-4" />
          新增一级分类
        </Button>
      }
    >
      {error ? (
        <div className="mb-3 shrink-0 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      ) : null}

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-hidden xl:grid-cols-[260px_260px_minmax(0,1fr)]">
        <CategoryColumn
          title="一级分类"
          badgeCount={rootCategories.length}
          hint="拖拽或点 ↑↓ 调序，同步前台顺序"
          loading={loadingCategories}
          emptyTitle="暂无一级分类"
          error={Boolean(error && categories.length === 0)}
          onRetry={() => void loadCategories()}
        >
          {rootCategories.map((category, index) => (
            <CategoryCard
              key={category.id}
              category={category}
              rank={index + 1}
              isFirst={index === 0}
              isLast={index === rootCategories.length - 1}
              active={selectedRootId === category.id}
              count={categories.filter((item) => item.parent_id === category.id).length}
              onClick={() => selectRoot(category.id)}
              onEdit={() => openEditCategory(category)}
              onDelete={() => removeCategory(category)}
              onToggle={() => toggleCategory(category)}
              saving={saving}
              dragging={draggedCategoryId === category.id}
              dragOver={dragOverCategoryId === category.id && draggedCategoryId !== category.id}
              reorderDisabled={reorderingCategories || loadingCategories || saving}
              onDragStart={() => setDraggedCategoryId(category.id)}
              onDragEnter={() => setDragOverCategoryId(category.id)}
              onDragLeave={() => setDragOverCategoryId((current) => (current === category.id ? null : current))}
              onDragEnd={() => {
                setDraggedCategoryId(null);
                setDragOverCategoryId(null);
              }}
              onDrop={() => {
                setDragOverCategoryId(null);
                if (draggedCategoryId) void moveCategory(null, draggedCategoryId, category.id);
              }}
              onMoveByKeyboard={(direction) => moveCategoryByKeyboard(null, category.id, direction)}
            />
          ))}
        </CategoryColumn>

        <CategoryColumn
          title="二级分类"
          badgeCount={childCategories.length}
          hint={selectedRoot ? `所属：${selectedRoot.name}` : undefined}
          loading={loadingCategories}
          emptyTitle={selectedRoot ? "暂无二级分类" : "请选择一级分类"}
          emptyDescription={selectedRoot ? "右侧将显示直接关联该一级分类的商品。" : "选择一级分类后查看二级分类。"}
          actionLabel={selectedRoot ? "新增" : undefined}
          onAction={selectedRoot ? openCreateChild : undefined}
          error={false}
          onRetry={() => void loadCategories()}
        >
          {childCategories.map((category, index) => (
            <CategoryCard
              key={category.id}
              category={category}
              rank={index + 1}
              isFirst={index === 0}
              isLast={index === childCategories.length - 1}
              active={selectedChildId === category.id}
              count={categoryProductCounts[category.id] ?? 0}
              onClick={() => selectChild(category.id)}
              onEdit={() => openEditCategory(category)}
              onDelete={() => removeCategory(category)}
              onToggle={() => toggleCategory(category)}
              saving={saving}
              dragging={draggedCategoryId === category.id}
              dragOver={dragOverCategoryId === category.id && draggedCategoryId !== category.id}
              reorderDisabled={reorderingCategories || loadingCategories || saving}
              onDragStart={() => setDraggedCategoryId(category.id)}
              onDragEnter={() => setDragOverCategoryId(category.id)}
              onDragLeave={() => setDragOverCategoryId((current) => (current === category.id ? null : current))}
              onDragEnd={() => {
                setDraggedCategoryId(null);
                setDragOverCategoryId(null);
              }}
              onDrop={() => {
                setDragOverCategoryId(null);
                if (draggedCategoryId) void moveCategory(selectedRootId, draggedCategoryId, category.id);
              }}
              onMoveByKeyboard={(direction) => moveCategoryByKeyboard(selectedRootId, category.id, direction)}
            />
          ))}
        </CategoryColumn>

        <section className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-sm">
          <div className="shrink-0 border-b border-slate-200/80 bg-slate-50/40 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="truncate text-sm font-semibold text-slate-950">
                    {selectedCategory ? selectedCategory.name : "当前分类概览"}
                  </h2>
                  {selectedCategory ? (
                    <Badge variant="outline" className={cn("text-[11px]", isCategoryEnabled(selectedCategory) ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-slate-100 text-slate-500")}>
                      {isCategoryEnabled(selectedCategory) ? "已启用" : "已停用"}
                    </Badge>
                  ) : null}
                </div>
                <div className="mt-1 flex items-center gap-1.5 truncate text-xs text-slate-500">
                  <Layers className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span className="truncate">
                    {selectedCategory ? getCategoryPath(selectedCategory.id, categoryMap) : "请在左侧选择分类"}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => void loadCategories()} disabled={loadingCategories}>
                  <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", loadingCategories && "animate-spin")} />
                  刷新
                </Button>
                {selectedCategory ? (
                  <Button size="sm" asChild>
                    <Link href={`/admin/products?categoryId=${encodeURIComponent(selectedCategory.id)}`}>
                      <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                      前往商品管理
                    </Link>
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-4">
            {selectedCategory ? (
              <div className="space-y-4 text-sm text-slate-700">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                    <div className="text-xs text-slate-500">Slug 标识</div>
                    <div className="mt-1 font-mono text-xs font-medium text-slate-900">{selectedCategory.slug}</div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                    <div className="text-xs text-slate-500">排序值</div>
                    <div className="mt-1 font-semibold text-slate-900">{selectedCategory.sort_order ?? 0}</div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                    <div className="text-xs text-slate-500">关联商品数</div>
                    <div className="mt-1 font-semibold text-slate-900">{categoryProductCounts[selectedCategory.id] ?? 0}</div>
                  </div>
                </div>
                {selectedCategory.description ? (
                  <div className="rounded-lg border border-slate-200 p-3">
                    <div className="text-xs font-medium text-slate-500">分类说明</div>
                    <p className="mt-1 text-sm text-slate-700">{selectedCategory.description}</p>
                  </div>
                ) : null}
                {extractSubcategoriesFromCategory(selectedCategory).length > 0 ? (
                  <div className="rounded-lg border border-slate-200 p-3">
                    <div className="text-xs font-medium text-slate-500">三级子标签（metadata.subcategories）</div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {extractSubcategoriesFromCategory(selectedCategory).map((sub) => (
                        <span key={sub} className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs text-slate-700">{sub}</span>
                      ))}
                    </div>
                  </div>
                ) : null}
                <div className="rounded-lg border border-amber-200/80 bg-amber-50/60 p-3 text-xs text-amber-800">
                  本页专注于一/二级分类树、排序与启停维护；商品编辑、SKU 与供应商绑定已统一收口至「商品列表」，避免重复编辑器产生配置漂移。
                </div>
              </div>
            ) : (
              <AdminEmptyState title="请选择分类" description="在左侧点击任意一级或二级分类查看结构概览与关联商品入口。" />
            )}
          </div>
        </section>
      </div>

      <CategoryDialog
        categories={rootCategories}
        form={categoryForm}
        errors={fieldErrors}
        saving={saving}
        onClose={() => !saving && setCategoryForm(null)}
        onSubmit={submitCategory}
        onUpdate={setCategoryForm}
      />
    </AdminPageShell>
  );
}

function CategoryColumn({
  actionLabel,
  badgeCount,
  children,
  emptyDescription,
  emptyTitle,
  error,
  hint,
  loading,
  onAction,
  onRetry,
  title,
}: {
  actionLabel?: string;
  badgeCount?: number;
  children: ReactNode;
  emptyDescription?: string;
  emptyTitle: string;
  error: boolean;
  hint?: string;
  loading: boolean;
  onAction?: () => void;
  onRetry: () => void;
  title: string;
}) {
  const hasChildren = Boolean(children && (!Array.isArray(children) || children.length > 0));
  return (
    <aside className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-sm">
      <div className="shrink-0 border-b border-slate-200/80 bg-slate-50/50 px-3.5 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <div className="truncate text-sm font-semibold text-slate-900">{title}</div>
            {typeof badgeCount === "number" ? (
              <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-slate-200/70 px-1.5 text-[11px] font-semibold tabular-nums text-slate-600">
                {badgeCount}
              </span>
            ) : null}
          </div>
          {onAction && actionLabel ? (
            <Button size="sm" variant="outline" className="h-7 shrink-0 px-2 text-xs" onClick={onAction}>
              <Plus className="mr-1 h-3.5 w-3.5" />
              {actionLabel}
            </Button>
          ) : null}
        </div>
        {hint ? (
          <p className="mt-1 truncate text-[11px] text-slate-500" title={hint}>
            {hint}
          </p>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
        {loading ? (
          <AdminTableSkeleton rows={7} />
        ) : error ? (
          <AdminErrorState onRetry={onRetry} />
        ) : hasChildren ? (
          <div className="space-y-2">{children}</div>
        ) : (
          <AdminEmptyState
            title={emptyTitle}
            description={emptyDescription}
            action={onAction && actionLabel ? <Button size="sm" onClick={onAction}>{actionLabel}</Button> : undefined}
          />
        )}
      </div>
    </aside>
  );
}

function CategoryCard({
  active,
  category,
  count,
  rank,
  isFirst,
  isLast,
  onClick,
  onDelete,
  onEdit,
  onToggle,
  saving,
  dragging,
  dragOver,
  reorderDisabled,
  onDragStart,
  onDragEnter,
  onDragLeave,
  onDragEnd,
  onDrop,
  onMoveByKeyboard,
}: {
  active: boolean;
  category: AdminCategory;
  count: number;
  rank: number;
  isFirst: boolean;
  isLast: boolean;
  onClick: () => void;
  onDelete: () => void;
  onEdit: () => void;
  onToggle: () => void;
  saving: boolean;
  dragging: boolean;
  dragOver: boolean;
  reorderDisabled: boolean;
  onDragStart: () => void;
  onDragEnter: () => void;
  onDragLeave: () => void;
  onDragEnd: () => void;
  onDrop: () => void;
  onMoveByKeyboard: (direction: -1 | 1) => void;
}) {
  const enabled = isCategoryEnabled(category);
  const subNames = category.level === 2 ? extractSubcategoriesFromCategory(category) : [];
  return (
    <div
      onDragOver={(event) => {
        if (!reorderDisabled) {
          event.preventDefault();
          onDragEnter();
        }
      }}
      onDragLeave={onDragLeave}
      onDrop={(event) => {
        event.preventDefault();
        onDrop();
      }}
      className={cn(
        "group rounded-lg border px-2.5 py-2 transition-all",
        active
          ? "border-blue-500/80 border-l-[3px] border-l-blue-600 bg-blue-50/60 shadow-sm"
          : "border-slate-200/90 bg-white hover:border-slate-300 hover:bg-slate-50/70",
        !enabled && !active && "opacity-75",
        dragging && "border-dashed border-blue-400 bg-blue-50/40 opacity-60",
        dragOver && "ring-2 ring-blue-500/50 border-blue-500 bg-blue-50/70"
      )}
    >
      <div className="flex min-w-0 items-start gap-1.5">
        <button
          type="button"
          draggable={!reorderDisabled}
          disabled={reorderDisabled}
          aria-label={`拖拽排序 ${category.name}；方向键可上移或下移`}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", category.id);
            onDragStart();
          }}
          onDragEnd={onDragEnd}
          onKeyDown={(event) => {
            if (event.key === "ArrowUp" || event.key === "ArrowDown") {
              event.preventDefault();
              onMoveByKeyboard(event.key === "ArrowUp" ? -1 : 1);
            }
          }}
          className="mt-0.5 shrink-0 cursor-grab rounded p-0.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-35"
        >
          <GripVertical className="h-3.5 w-3.5" />
        </button>

        <div className="min-w-0 flex-1">
          <button type="button" className="w-full text-left" onClick={onClick}>
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  className={cn(
                    "inline-flex h-4 min-w-[18px] shrink-0 items-center justify-center rounded px-1 text-[10px] font-semibold tabular-nums",
                    active ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-500"
                  )}
                >
                  {rank}
                </span>
                <span className="min-w-0 truncate text-[13px] font-semibold text-slate-900" title={category.name}>
                  {category.name}
                </span>
              </div>
              <Badge
                variant="outline"
                title={enabled ? "已启用，前台正常展示" : "已停用，前台已隐藏"}
                className={cn(
                  "shrink-0 px-1.5 py-0 text-[10px] leading-4",
                  enabled
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-slate-200 bg-slate-100 text-slate-500"
                )}
              >
                {enabled ? "启用" : "已停用"}
              </Badge>
            </div>
          </button>
          <div className="mt-1.5 flex items-center justify-between gap-1">
            <button
              type="button"
              onClick={onClick}
              className="min-w-0 truncate text-left text-[11px] text-slate-500 hover:text-slate-700"
              title={category.slug}
            >
              {category.level === 1 ? `${count} 个二级分类` : `${count} 个商品`}
            </button>
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                title="上移"
                aria-label={`上移 ${category.name}`}
                disabled={reorderDisabled || isFirst}
                onClick={() => onMoveByKeyboard(-1)}
                className="inline-flex h-5 w-5 items-center justify-center rounded border border-slate-200/90 bg-white text-slate-500 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-30"
              >
                <ArrowUp className="h-3 w-3" />
              </button>
              <button
                type="button"
                title="下移"
                aria-label={`下移 ${category.name}`}
                disabled={reorderDisabled || isLast}
                onClick={() => onMoveByKeyboard(1)}
                className="inline-flex h-5 w-5 items-center justify-center rounded border border-slate-200/90 bg-white text-slate-500 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-30"
              >
                <ArrowDown className="h-3 w-3" />
              </button>
            </div>
          </div>
          {subNames.length > 0 ? (
            <button type="button" onClick={onClick} className="mt-1.5 flex w-full flex-wrap gap-1 text-left">
              {subNames.map((subName) => (
                <span
                  key={subName}
                  className="inline-flex items-center rounded bg-blue-50/90 px-1.5 py-0.5 text-[10px] font-medium text-blue-700 ring-1 ring-inset ring-blue-200/70"
                >
                  • {subName}
                </span>
              ))}
            </button>
          ) : null}
        </div>
      </div>

      <div data-category-actions className="mt-2 flex flex-nowrap items-center gap-1.5 border-t border-slate-100 pt-2">
        <Button className="h-8 shrink-0 px-2 text-xs" variant="outline" size="sm" onClick={onEdit} disabled={saving}>
          <Edit className="mr-1 h-3 w-3" />
          编辑
        </Button>
        <Button className="h-8 shrink-0 px-2 text-xs" variant="outline" size="sm" onClick={onToggle} disabled={saving}>
          {enabled ? "停用" : "启用"}
        </Button>
        <Button
          className="h-8 shrink-0 px-2 text-xs hover:border-red-200 hover:bg-red-50 hover:text-red-600"
          variant="outline"
          size="sm"
          onClick={onDelete}
          disabled={saving}
        >
          <Trash2 className="mr-1 h-3 w-3" />
          删除
        </Button>
      </div>
    </div>
  );
}

function CategoryDialog({
  categories,
  errors,
  form,
  onClose,
  onSubmit,
  onUpdate,
  saving,
}: {
  categories: AdminCategory[];
  errors: FieldErrors;
  form: CategoryForm | null;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onUpdate: (form: CategoryForm) => void;
  saving: boolean;
}) {
  if (!form) return null;
  return (
    <ModalFrame title={form.id ? "编辑分类" : "新增分类"} onClose={onClose} saving={saving}>
      <form onSubmit={onSubmit} className="flex min-h-0 flex-col">
        <div className="grid min-h-0 gap-4 overflow-y-auto p-5 sm:grid-cols-2">
          <Field label="分类名称" error={errors.name} required>
            <Input
              value={form.name}
              placeholder="请输入分类展示名称"
              onChange={(event) => {
                const name = event.target.value;
                onUpdate({
                  ...form,
                  name,
                  slug: form.id ? form.slug : (form.slug || slugify(name)),
                });
              }}
            />
          </Field>
          <Field label="分类标识（英文唯一编号，自动生成）" error={errors.slug} required>
            <Input
              value={form.slug}
              placeholder="category-slug"
              onChange={(event) => onUpdate({ ...form, slug: event.target.value.trim().toLowerCase() })}
            />
          </Field>
          <Field label="分类级别" required>
            <select
              value={String(form.level)}
              onChange={(event) => onUpdate({ ...form, level: Number(event.target.value) as 1 | 2, parent_id: "" })}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="1">一级分类</option>
              <option value="2">二级分类</option>
            </select>
          </Field>
          {form.level === 2 ? (
            <Field label="所属一级分类" error={errors.parent_id} required>
              <select
                value={form.parent_id}
                onChange={(event) => onUpdate({ ...form, parent_id: event.target.value })}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">请选择一级分类</option>
                {categories
                  .filter((category) => category.id !== form.id)
                  .map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
              </select>
            </Field>
          ) : null}
          <Field label="启用状态">
            <select
              value={form.is_active ? "1" : "0"}
              onChange={(event) => onUpdate({ ...form, is_active: event.target.value === "1" })}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="1">启用</option>
              <option value="0">停用</option>
            </select>
          </Field>
          {form.level === 2 ? (
            <Field label="子分类目录（一行一个子分类名称，前台点击该二级分类后展开下拉目录）" className="sm:col-span-2">
              <Textarea
                rows={5}
                value={form.subcategories.join("\n")}
                placeholder={"例如：\nFacebook脸书 新号\nFacebook脸书 混合账号\nFacebook脸书 老号"}
                onChange={(event) =>
                  onUpdate({
                    ...form,
                    subcategories: event.target.value.split(/\r?\n/),
                  })
                }
              />
            </Field>
          ) : null}
        </div>
        <DialogActions saving={saving} onClose={onClose} />
      </form>
    </ModalFrame>
  );
}

function ModalFrame({
  children,
  onClose,
  saving,
  title,
  size = "max-w-3xl",
}: {
  children: ReactNode;
  onClose: () => void;
  saving: boolean;
  title: string;
  size?: string;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4 sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <div className={cn("flex max-h-[calc(100vh-48px)] w-full flex-col overflow-hidden rounded-2xl border bg-white shadow-2xl", size)}>
        <div className="flex shrink-0 items-center justify-between border-b px-5 py-4">
          <h2 className="text-base font-semibold text-slate-950">{title}</h2>
          <button type="button" className="rounded-full p-2 text-slate-400 hover:bg-slate-100" onClick={onClose} disabled={saving}>
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function DialogActions({ disableSave = false, onClose, saving }: { disableSave?: boolean; onClose: () => void; saving: boolean }) {
  return (
    <div className="flex shrink-0 justify-end gap-2 border-t px-5 py-4">
      <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
        取消
      </Button>
      <Button type="submit" disabled={saving || disableSave}>
        {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {saving ? "保存中..." : "保存"}
      </Button>
    </div>
  );
}

function Field({
  children,
  className,
  error,
  label,
  required,
}: {
  children: ReactNode;
  className?: string;
  error?: string;
  label: string;
  required?: boolean;
}) {
  return (
    <label className={cn("space-y-1.5 text-sm", className)}>
      <span className="font-medium text-slate-700">
        {label}
        {required ? <span className="ml-1 text-red-500">*</span> : null}
      </span>
      {children}
      {error ? <span className="block text-xs text-red-600">{error}</span> : null}
    </label>
  );
}
