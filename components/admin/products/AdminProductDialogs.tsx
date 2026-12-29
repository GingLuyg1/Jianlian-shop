"use client";

import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import { Loader2, RefreshCw, X } from "lucide-react";
import glass from "@/components/admin/v2/AdminPremiumGlass.module.css";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import AdminProductSkuManager, { type ProductSkuManagerHandle } from "@/components/admin/products/AdminProductSkuManager";
import { AdminProductAddonsBindingSection } from "@/components/admin/products/AdminProductAddonsBindingSection";
import { SubcategoryOrderEditor } from "@/components/admin/categories/SubcategoryOrderEditor";
import {
  isCategoryEnabled,
  type AdminCategory,
  type AdminProduct,
  type AdminProductSku,
  type DeliveryType,
  type ProductStatus,
} from "@/lib/supabase/admin-catalog";
import { cn } from "@/lib/utils";
import {
  extractSubcategoriesFromCategory,
  getEnabledChildren,
  hasChildren,
  slugify,
  sortCategories,
  toBaseDeliveryType,
  type CategoryFormState,
  type FieldErrors,
  type ProductFormState,
} from "@/components/admin/products/admin-products-helpers";

const AdminProductImagePicker = dynamic(
  () => import("@/components/admin/products/AdminProductImagePicker"),
  { ssr: false }
);

export function ProductFormDialog({
  onSkuDirty,
  product,
  skuRefreshKey,
  categories,
  errors,
  form,
  isDirty,
  isSaving,
  onClose,
  submitError,
  onSubmit,
  onUpdate,
  onSupplierBinding,
}: {
  onSkuDirty: () => void;
  product: AdminProduct | null;
  skuRefreshKey: number;
  categories: AdminCategory[];
  errors: FieldErrors;
  form: ProductFormState | null;
  isDirty: boolean;
  isSaving: boolean;
  onClose: () => void;
  submitError: string;
  onSubmit: (event: FormEvent<HTMLFormElement>, saveSkus?: (product: AdminProduct) => Promise<void>) => void;
  onUpdate: (form: ProductFormState) => void;
  onSupplierBinding: (product: AdminProduct, sku: AdminProductSku) => void;
}) {
  const rootCategories = categories.filter((category) => category.level === 1 && isCategoryEnabled(category)).sort(sortCategories);
  const secondaryCategories = form?.primaryCategoryId
    ? getEnabledChildren(categories, form.primaryCategoryId)
    : [];
  const selectedImage = form?.image_url.trim();
  const [imagePickerOpen, setImagePickerOpen] = useState(false);
  const skuManagerRef = useRef<ProductSkuManagerHandle>(null);

  return (
    <>
    <ModalFrame
      open={Boolean(form)}
      title={form?.id ? "编辑商品" : "新增商品"}
      size="max-w-6xl"
      isSaving={isSaving}
      onClose={onClose}
    >
      {form && (
        <form onSubmit={async (event) => {
          event.preventDefault();
          if (!skuManagerRef.current?.validate()) return;
          if (!await skuManagerRef.current.prepareSave()) return;
          onSubmit(event, (savedProduct) => skuManagerRef.current!.saveAll(savedProduct));
        }} className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {submitError && (
            <div className="mx-6 mt-4 shrink-0 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              <p className="font-semibold">商品保存失败</p>
              <p className="mt-1">{submitError}</p>
            </div>
          )}
          {Object.keys(errors).length > 0 && (
            <div className="mx-6 mt-4 shrink-0 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              请检查表单中标红的内容后再保存。
            </div>
          )}
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto bg-slate-50/60 px-4 py-5 sm:px-6 md:grid-cols-2">
            <FormSection title="基础信息" className="md:col-span-2">
              <div className="grid gap-3 md:grid-cols-[minmax(0,1.3fr)_180px_minmax(0,1.5fr)] items-end">
                <Field label="标题" required error={errors.name}>
                  <Input
                    value={form.name}
                    placeholder="商品展示标题"
                    onChange={(event) => {
                      const name = event.target.value;
                      onUpdate({
                        ...form,
                        name,
                        slug: form.slug || slugify(name),
                      });
                    }}
                  />
                </Field>
                <Field label="商品网址标识 (Slug)" required error={errors.slug}>
                  <Input
                    value={form.slug}
                    onChange={(event) => onUpdate({ ...form, slug: event.target.value.trim().toLowerCase() })}
                  />
                </Field>
                <Field label="商品图片" error={errors.image_url}>
                  <div className="flex items-center gap-1.5">
                    <Input
                      className="min-w-0 flex-1 text-xs"
                      value={form.image_url}
                      onChange={(event) => onUpdate({ ...form, image_url: event.target.value })}
                      placeholder="图片链接 /assets/..."
                    />
                    <Button type="button" variant="outline" size="sm" className="h-9 shrink-0 px-2.5 text-xs" onClick={() => setImagePickerOpen(true)}>
                      媒体库
                    </Button>
                    <img
                      src={selectedImage || "/assets/jianlian-brand-logo-v2.png"}
                      alt=""
                      className="h-9 w-9 shrink-0 rounded-lg border object-cover"
                      onError={(event) => {
                        event.currentTarget.src = "/assets/jianlian-brand-logo-v2.png";
                      }}
                    />
                  </div>
                </Field>
              </div>
            </FormSection>

            <FormSection title="商品分类 *" className="md:col-span-2">
              <div className="grid gap-3 md:grid-cols-3">
                <Field label="一级分类" required error={errors.primaryCategoryId}>
                  <NativeSelect
                    value={form.primaryCategoryId}
                    onChange={(value) => onUpdate({ ...form, primaryCategoryId: value, category_id: "", subcategory: "" })}
                  >
                    <option value="">请选择一级分类</option>
                    {rootCategories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field label="二级分类" required={secondaryCategories.length > 0} error={errors.category_id}>
                  <NativeSelect
                    value={form.category_id}
                    disabled={!form.primaryCategoryId || secondaryCategories.length === 0}
                    onChange={(value) => onUpdate({ ...form, category_id: value, subcategory: "" })}
                  >
                    <option value="">
                      {!form.primaryCategoryId
                        ? "请先选择一级分类"
                        : secondaryCategories.length === 0
                          ? "该一级分类暂无可用二级分类"
                          : "请选择二级分类"}
                    </option>
                    {secondaryCategories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field label="所属子分类（选填）">
                  {(() => {
                    const selectedSec = secondaryCategories.find((c) => c.id === form.category_id);
                    const baseOptions = extractSubcategoriesFromCategory(selectedSec);
                    const subOptions =
                      form.subcategory && !baseOptions.includes(form.subcategory)
                        ? [form.subcategory, ...baseOptions]
                        : baseOptions;
                    return (
                      <NativeSelect
                        value={form.subcategory}
                        disabled={!form.category_id || subOptions.length === 0}
                        onChange={(value) => onUpdate({ ...form, subcategory: value })}
                      >
                        <option value="">
                          {!form.category_id
                            ? "请先选择二级分类"
                            : subOptions.length === 0
                              ? "当前二级分类暂无子分类"
                              : "不指定子分类"}
                        </option>
                        {subOptions.map((subName) => (
                          <option key={subName} value={subName}>
                            {subName}
                          </option>
                        ))}
                      </NativeSelect>
                    );
                  })()}
                </Field>
              </div>
            </FormSection>

            <FormSection
              title="价格、库存与交付规格"
              description="在规格行设置交付方式和规格状态。商品上架或下架请在列表操作。"
              className="md:col-span-2"
              action={
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs text-slate-600 hover:text-slate-900"
                  onClick={() => {
                    skuManagerRef.current?.reload?.();
                  }}
                >
                  <RefreshCw className="mr-1 h-3 w-3" />
                  刷新
                </Button>
              }
            >
              <AdminProductSkuManager ref={skuManagerRef} product={product} productSlug={form.slug} refreshKey={skuRefreshKey}
                defaults={{ price: form.price, original_price: form.original_price, stock: form.stock, delivery_type: form.delivery_type, delivery_mode: form.delivery_mode, status: form.status }}
                onSummary={(summary) => {
                  onSkuDirty();
                  const nextMode = summary.delivery_mode ?? form.delivery_mode;
                  onUpdate({
                    ...form,
                    price: String(summary.price ?? form.price),
                    stock: String(summary.stock),
                    delivery_type: summary.delivery_type ?? toBaseDeliveryType(nextMode),
                    delivery_mode: nextMode,
                  });
                }}
                onSupplierBinding={onSupplierBinding} />
            </FormSection>

            <FormSection
              title="商品级增值服务（可选开关）"
              description="按商品灵活绑定人工协助、延长质保或资料包服务；前台默认关闭、仅单件生效、不参与退款与推广返佣。"
              className="md:col-span-2"
            >
              <AdminProductAddonsBindingSection productId={product?.id ?? form.id ?? null} />
            </FormSection>

          </div>
          <DialogActions disableSave={!isDirty} isSaving={isSaving} saveLabel="保存商品" onCancel={onClose} />
        </form>
      )}
    </ModalFrame>
    {form && imagePickerOpen && <AdminProductImagePicker onClose={() => setImagePickerOpen(false)} onSelect={url => {
      onUpdate({ ...form, image_url: url });
      setImagePickerOpen(false);
    }} />}
    </>
  );
}

export function CategoryFormDialog({
  categories,
  errors,
  form,
  isDirty,
  isSaving,
  onClose,
  onSubmit,
  onUpdate,
}: {
  categories: AdminCategory[];
  errors: FieldErrors;
  form: CategoryFormState | null;
  isDirty: boolean;
  isSaving: boolean;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onUpdate: (form: CategoryFormState) => void;
}) {
  const rootCategories = categories
    .filter((category) => category.level === 1 && category.id !== form?.id)
    .sort(sortCategories);

  return (
    <ModalFrame
      open={Boolean(form)}
      title={form?.id ? "编辑分类" : "新增分类"}
      isSaving={isSaving}
      onClose={onClose}
      size="max-w-3xl"
    >
      {form && (
        <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {Object.keys(errors).length > 0 && (
            <div className="mx-6 mt-4 shrink-0 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              请检查分类表单中标红的内容。
            </div>
          )}
          <div className="grid min-h-0 flex-1 gap-5 overflow-y-auto px-6 py-5 md:grid-cols-2">
            <Field label="分类名称" required error={errors.name}>
              <Input
                value={form.name}
                onChange={(event) => {
                  const name = event.target.value;
                  onUpdate({ ...form, name, slug: form.slug || slugify(name) });
                }}
              />
            </Field>
            <Field label="slug" required error={errors.slug}>
              <Input
                value={form.slug}
                onChange={(event) => onUpdate({ ...form, slug: event.target.value.trim().toLowerCase() })}
              />
            </Field>
            <Field label="分类级别" required>
              <NativeSelect
                value={form.level}
                onChange={(value) =>
                  onUpdate({
                    ...form,
                    level: value as "1" | "2",
                    parent_id: "",
                  })
                }
              >
                <option value="1">一级分类</option>
                <option value="2">二级分类</option>
              </NativeSelect>
            </Field>
            {form.level === "2" && (
              <Field label="所属一级分类" required error={errors.parent_id}>
                <NativeSelect value={form.parent_id} onChange={(value) => onUpdate({ ...form, parent_id: value })}>
                  <option value="">请选择一级分类</option>
                  {rootCategories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            )}
            <Field label="图标">
              <Input value={form.icon} onChange={(event) => onUpdate({ ...form, icon: event.target.value })} />
            </Field>
            <Field label="排序" required error={errors.sort_order}>
              <Input type="number" step="1" value={form.sort_order} onChange={(event) => onUpdate({ ...form, sort_order: event.target.value })} />
            </Field>
            <Field label="启用状态">
              <NativeSelect
                value={form.is_active ? "true" : "false"}
                onChange={(value) => onUpdate({ ...form, is_active: value === "true" })}
              >
                <option value="true">启用</option>
                <option value="false">停用</option>
              </NativeSelect>
            </Field>
            <Field label="描述" className="md:col-span-2">
              <Textarea rows={3} value={form.description} onChange={(event) => onUpdate({ ...form, description: event.target.value })} />
            </Field>
            {form.level === "2" && (
              <Field label="子分类目录（前台点击该二级分类后按此顺序展开下拉目录）" error={errors.subcategories} className="md:col-span-2">
                <SubcategoryOrderEditor
                  value={form.subcategories}
                  disabled={isSaving}
                  onChange={(subcategories) => onUpdate({ ...form, subcategories })}
                />
              </Field>
            )}
          </div>
          <DialogActions disableSave={!isDirty} isSaving={isSaving} saveLabel="保存分类" onCancel={onClose} />
        </form>
      )}
    </ModalFrame>
  );
}

function ModalFrame({
  children,
  isSaving,
  onClose,
  open,
  size = "max-w-5xl",
  title,
}: {
  children: ReactNode;
  isSaving: boolean;
  onClose: () => void;
  open: boolean;
  size?: string;
  title: string;
}) {
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div
      className={cn(
        glass.modalBackdrop,
        "fixed inset-0 z-[45] flex items-center justify-center bg-slate-950/35 p-3 backdrop-blur-[6px] sm:p-6"
      )}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSaving) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !isSaving) onClose();
      }}
      tabIndex={-1}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          glass.modalPanel,
          "relative flex max-h-[calc(100dvh-24px)] w-full flex-col overflow-hidden rounded-[24px] border border-white/90 bg-white/95 shadow-[0_28px_72px_-20px_rgba(24,38,72,0.34)] sm:max-h-[calc(100dvh-48px)]",
          size
        )}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200/80 bg-gradient-to-b from-white to-slate-50/80 px-6 py-4">
          <h2 className="text-lg font-semibold text-slate-950">{title}</h2>
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="rounded-full p-2 text-slate-400 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-700 disabled:pointer-events-none disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
}

function DialogActions({
  disableSave = false,
  isSaving,
  onCancel,
  saveLabel,
}: {
  disableSave?: boolean;
  isSaving: boolean;
  onCancel: () => void;
  saveLabel: string;
}) {
  return (
    <div className="flex shrink-0 justify-end gap-2 border-t border-slate-200/80 bg-white/95 px-6 py-3.5">
      <Button type="button" variant="outline" disabled={isSaving} onClick={onCancel}>
        取消
      </Button>
      <Button type="submit" disabled={isSaving || disableSave}>
        {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {isSaving ? "保存中..." : saveLabel}
      </Button>
    </div>
  );
}

export function CategoryTreeNode({
  category,
  categories,
  depth,
  onDelete,
  onEdit,
  onToggleStatus,
}: {
  category: AdminCategory;
  categories: AdminCategory[];
  depth: number;
  onDelete: (category: AdminCategory) => void;
  onEdit: (category: AdminCategory) => void;
  onToggleStatus: (category: AdminCategory) => void;
}) {
  const children = categories
    .filter((candidate) => candidate.parent_id === category.id)
    .sort(sortCategories);
  const enabled = isCategoryEnabled(category);

  return (
    <div className={cn(depth > 0 && "ml-5 border-l border-slate-200 pl-4")}>
      <div className="flex flex-col gap-3 rounded-xl border bg-white p-4 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-slate-950">{category.name}</span>
            <Badge variant="outline">L{category.level}</Badge>
            <Badge
              variant="outline"
              className={
                enabled
                  ? "border-green-200 bg-green-50 text-green-700"
                  : "border-slate-200 bg-slate-50 text-slate-500"
              }
            >
              {enabled ? "启用" : "停用"}
            </Badge>
            <span className="text-xs text-slate-400">sort_order: {category.sort_order}</span>
          </div>
          <p className="mt-1 truncate text-sm text-slate-500">
            slug: {category.slug}
            {category.icon ? ` · icon: ${category.icon}` : ""}
          </p>
          {category.description && <p className="mt-1 text-sm text-slate-500">{category.description}</p>}
          {category.level === 2 && extractSubcategoriesFromCategory(category).length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {extractSubcategoriesFromCategory(category).map((subName) => (
                <span
                  key={subName}
                  className="inline-flex items-center rounded-md bg-orange-50 px-2 py-0.5 text-xs font-medium text-orange-800 ring-1 ring-inset ring-orange-200/80"
                >
                  • {subName}
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="flex shrink-0 gap-1">
          <Button variant="ghost" size="sm" onClick={() => onEdit(category)}>
            编辑
          </Button>
          <Button variant="ghost" size="sm" onClick={() => onToggleStatus(category)}>
            {enabled ? "停用" : "启用"}
          </Button>
          <Button variant="ghost" size="sm" className="text-red-600" onClick={() => onDelete(category)}>
            删除
          </Button>
        </div>
      </div>
      {children.length > 0 && (
        <div className="mt-3 space-y-3">
          {children.map((child) => (
            <CategoryTreeNode
              key={child.id}
              category={child}
              categories={categories}
              depth={depth + 1}
              onDelete={onDelete}
              onEdit={onEdit}
              onToggleStatus={onToggleStatus}
            />
          ))}
        </div>
      )}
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
    <div className={cn("space-y-2", className)}>
      <Label className="text-xs font-medium text-slate-600">
        {label}
        {required && <span className="ml-1 text-red-500">*</span>}
      </Label>
      {children}
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

function FormSection({
  children,
  className,
  title,
  action,
  description,
}: {
  children: ReactNode;
  className?: string;
  title: string;
  action?: ReactNode;
  description?: ReactNode;
}) {
  return (
    <section className={cn("rounded-xl border border-slate-200 bg-slate-50/40 p-4", className)}>
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          {description && <p className="mt-0.5 text-xs text-slate-500">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function NativeSelect({
  children,
  className,
  disabled,
  onChange,
  value,
}: {
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
  value: string;
}) {
  return (
    <select
      className={cn(
        "relative h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus:relative focus:z-20 focus-visible:relative focus-visible:z-20 focus-visible:outline-none focus:border-primary disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      disabled={disabled}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {children}
    </select>
  );
}

