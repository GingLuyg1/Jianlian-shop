import {
  isCategoryEnabled,
  type AdminCategory,
  type AdminProduct,
  type DeliveryType,
  type ProductStatus,
} from "@/lib/supabase/admin-catalog";

export const DEFAULT_PRODUCT_PAGE_SIZE = 20;
export const PRODUCT_PAGE_SIZE_OPTIONS = [20, 50, 100];
export const SLUG_PATTERN = /^[a-z0-9-]+$/;
export const PRODUCT_FALLBACK_IMAGE = "/assets/jianlian-brand-logo-v2.png";
export const NON_PRODUCT_CATEGORY_SLUGS = new Set(["account-recharge", "account-balance", "promotion"]);
export const HORIZONTAL_TEXT_CLASS =
  "whitespace-nowrap break-keep [writing-mode:horizontal-tb] [word-orientation:mixed]";

export const productStatusLabel: Record<ProductStatus, string> = {
  draft: "草稿",
  active: "已上架",
  inactive: "已下架",
  sold_out: "已售罄",
};

export const productStatusClass: Record<ProductStatus, string> = {
  draft: "border-slate-200 bg-slate-50 text-slate-600",
  active: "border-green-200 bg-green-50 text-green-700",
  inactive: "border-slate-200 bg-slate-50 text-slate-500",
  sold_out: "border-orange-200 bg-orange-50 text-orange-700",
};

import {
  EXTENDED_DELIVERY_LABELS,
  EXTENDED_DELIVERY_OPTIONS,
  getExtendedDeliveryLabel,
  resolveExtendedDeliveryMode,
  toBaseDeliveryType,
  withDeliveryModeMetadata,
  type ExtendedDeliveryMode,
} from "@/lib/products/delivery-and-stock";
export {
  EXTENDED_DELIVERY_LABELS,
  EXTENDED_DELIVERY_OPTIONS,
  getExtendedDeliveryLabel,
  resolveExtendedDeliveryMode,
  toBaseDeliveryType,
  withDeliveryModeMetadata,
  type ExtendedDeliveryMode,
};

export const deliveryLabel: Record<DeliveryType, string> = {
  manual: "人工处理",
  automatic: "自动发货",
  shipping: "物流发货",
};

export type ProductFormState = {
  id?: string;
  name: string;
  slug: string;
  primaryCategoryId: string;
  category_id: string;
  subcategory: string;
  short_description: string;
  description: string;
  image_url: string;
  price: string;
  original_price: string;
  stock: string;
  delivery_type: DeliveryType;
  delivery_mode: ExtendedDeliveryMode;
  status: ProductStatus;
  sort_order: string;
  metadata_note: string;
  metadata_base?: Record<string, unknown> | null;
};

export type CategoryFormState = {
  id?: string;
  parent_id: string;
  level: "1" | "2";
  name: string;
  slug: string;
  icon: string;
  description: string;
  sort_order: string;
  is_active: boolean;
  subcategories: string[];
  rawMetadata?: Record<string, unknown> | null;
};

export function extractSubcategoriesFromCategory(category?: AdminCategory | null): string[] {
  const raw = category?.metadata?.subcategories as unknown;
  if (!Array.isArray(raw)) return [];
  const names: string[] = [];
  for (const item of raw as unknown[]) {
    if (typeof item === "string" && item.trim()) names.push(item.trim());
    else if (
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

export function extractSubcategoryFromShortDescription(shortDesc?: string | null): { subcategory: string; cleanShortDescription: string } {
  const raw = String(shortDesc ?? "").trim();
  const match = raw.match(/^【([^】]{1,40})】\s*(.*)$/);
  if (match) {
    return { subcategory: match[1].trim(), cleanShortDescription: match[2].trim() };
  }
  return { subcategory: "", cleanShortDescription: raw };
}

export type FieldErrors = Record<string, string>;

export type ConfirmAction =
  | { type: "close-product" }
  | { type: "close-category" }
  | { type: "delete-product"; id: string }
  | { type: "delete-category"; category: AdminCategory }
  | null;

export type ProductSortBy = "sort_order" | "updated_at";

export function emptyProductForm(): ProductFormState {
  return {
    name: "",
    slug: "",
    primaryCategoryId: "",
    category_id: "",
    subcategory: "",
    short_description: "",
    description: "",
    image_url: "",
    price: "",
    original_price: "",
    stock: "0",
    delivery_type: "manual",
    delivery_mode: "manual",
    status: "draft",
    sort_order: "0",
    metadata_note: "",
    metadata_base: null,
  };
}

export function emptyCategoryForm(): CategoryFormState {
  return {
    parent_id: "",
    level: "1",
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

export function getErrorText(error: unknown, fallback = "操作失败，请稍后重试") {
  if (typeof error === "string" && error.trim()) return error.trim();
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  if (error && typeof error === "object") {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message.trim();
    const nested = (error as { error?: unknown }).error;
    if (typeof nested === "string" && nested.trim()) return nested.trim();
    if (nested && typeof nested === "object") {
      const nestedMessage = (nested as { message?: unknown }).message;
      if (typeof nestedMessage === "string" && nestedMessage.trim()) return nestedMessage.trim();
    }
  }
  return fallback;
}

export function parseNumber(value: string, fallback = 0) {
  const next = Number(value);
  return Number.isFinite(next) ? next : fallback;
}

export function isIntegerText(value: string) {
  return /^-?\d+$/.test(value.trim());
}

export function slugify(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function isValidImagePath(value: string) {
  if (!value.trim()) return true;
  if (value.startsWith("/")) return true;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}


export function formatAdminDate(value: string | null | undefined) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  const pad = (next: number) => String(next).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}


export function sortCategories(a: AdminCategory, b: AdminCategory) {
  return a.sort_order - b.sort_order || a.name.localeCompare(b.name);
}

export function getEnabledChildren(categories: AdminCategory[], parentId: string) {
  return categories
    .filter((category) => category.parent_id === parentId && isCategoryEnabled(category))
    .sort(sortCategories);
}

export function hasChildren(categories: AdminCategory[], id: string) {
  return categories.some((category) => category.parent_id === id);
}

export function getLeafCategoryIds(categories: AdminCategory[], parentId: string): string[] {
  const children = getEnabledChildren(categories, parentId);
  if (children.length === 0) return [parentId];
  return children.flatMap((child) => getLeafCategoryIds(categories, child.id));
}

export function getCategoryPath(categoryId: string | null, categoryMap: Map<string, AdminCategory>) {
  if (!categoryId) return "未设置";
  const category = categoryMap.get(categoryId);
  if (!category) return "未匹配分类";
  const names: string[] = [];
  const visited = new Set<string>();
  let current: AdminCategory | undefined = category;
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    names.unshift(current.name);
    current = current.parent_id ? categoryMap.get(current.parent_id) : undefined;
  }
  return names.join(" / ");
}

export function toProductForm(
  product: AdminProduct,
  categoryMap: Map<string, AdminCategory>,
  categories: AdminCategory[]
): ProductFormState {
  const category = product.category_id ? categoryMap.get(product.category_id) : null;
  const parent = category?.parent_id ? categoryMap.get(category.parent_id) : null;
  const primaryCategoryId =
    category?.level === 1 ? category.id : parent?.level === 1 ? parent.id : "";
  const parsedShort = extractSubcategoryFromShortDescription(product.short_description);
  const metaSub = product.metadata && typeof product.metadata.subcategory === "string" ? product.metadata.subcategory.trim() : "";

  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    primaryCategoryId,
    category_id: category?.level === 1 ? "" : product.category_id ?? "",
    subcategory: parsedShort.subcategory || metaSub,
    short_description: parsedShort.cleanShortDescription,
    description: product.description ?? "",
    image_url: product.image_url ?? "",
    price: String(product.price ?? ""),
    original_price:
      product.original_price === null || product.original_price === undefined
        ? ""
        : String(product.original_price),
    stock: String(product.stock ?? 0),
    delivery_type: product.delivery_type,
    delivery_mode: resolveExtendedDeliveryMode(product.delivery_type, product.metadata),
    status: product.status,
    sort_order: String(product.sort_order ?? 0),
    metadata_note:
      product.metadata && typeof product.metadata.note === "string"
        ? product.metadata.note
        : "",
    metadata_base:
      product.metadata && typeof product.metadata === "object" && !Array.isArray(product.metadata)
        ? product.metadata
        : null,
  };
}

export function toCategoryForm(category: AdminCategory): CategoryFormState {
  return {
    id: category.id,
    parent_id: category.parent_id ?? "",
    level: category.level === 1 ? "1" : "2",
    name: category.name,
    slug: category.slug,
    icon: category.icon ?? "",
    description: category.description ?? "",
    sort_order: String(category.sort_order ?? 0),
    is_active: isCategoryEnabled(category),
    subcategories: extractSubcategoriesFromCategory(category),
    rawMetadata: category.metadata ?? null,
  };
}

export function normalizeOptionalText(value: string | null | undefined) {
  const next = (value ?? "").trim();
  return next || null;
}

export function normalizeFormNumber(value: string | number | null | undefined, fallback = 0) {
  if (value === null || value === undefined || value === "") return fallback;
  const next = Number(value);
  return Number.isFinite(next) ? next : fallback;
}

export function normalizeOptionalFormNumber(value: string | number | null | undefined) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const next = Number(value);
  return Number.isFinite(next) ? next : null;
}

export function normalizeProductFormValues(form: ProductFormState) {
  return {
    id: form.id ?? null,
    name: form.name.trim(),
    slug: form.slug.trim().toLowerCase(),
    primaryCategoryId: form.primaryCategoryId || null,
    category_id: form.category_id || null,
    subcategory: normalizeOptionalText(form.subcategory),
    short_description: normalizeOptionalText(form.short_description),
    description: normalizeOptionalText(form.description),
    image_url: normalizeOptionalText(form.image_url),
    price: normalizeFormNumber(form.price),
    original_price: normalizeOptionalFormNumber(form.original_price),
    stock: Math.max(0, Math.trunc(normalizeFormNumber(form.stock))),
    delivery_type: toBaseDeliveryType(form.delivery_mode || form.delivery_type),
    delivery_mode: form.delivery_mode || form.delivery_type,
    status: form.status,
    sort_order: Math.trunc(normalizeFormNumber(form.sort_order)),
    metadata_note: normalizeOptionalText(form.metadata_note),
  };
}

export function normalizeCategoryFormValues(form: CategoryFormState) {
  return {
    id: form.id ?? null,
    parent_id: form.parent_id || null,
    level: form.level,
    name: form.name.trim(),
    slug: form.slug.trim().toLowerCase(),
    icon: normalizeOptionalText(form.icon),
    description: normalizeOptionalText(form.description),
    sort_order: Math.trunc(normalizeFormNumber(form.sort_order)),
    is_active: Boolean(form.is_active),
    subcategories: form.subcategories.map((s) => s.trim()).filter(Boolean).join("|"),
  };
}

export function hasChanged<T extends Record<string, unknown>>(current: T, initial: T) {
  return Object.keys(current).some((key) => current[key] !== initial[key]);
}

export function isProductDirty(form: ProductFormState, initialForm: ProductFormState | null = null) {
  const current = normalizeProductFormValues(form);
  const initial = normalizeProductFormValues(initialForm ?? emptyProductForm());
  return hasChanged(current, initial);
}

export function isCategoryDirty(form: CategoryFormState, initialForm: CategoryFormState | null = null) {
  const current = normalizeCategoryFormValues(form);
  const initial = normalizeCategoryFormValues(initialForm ?? emptyCategoryForm());
  return hasChanged(current, initial);
}
