export type ProductDetailCloseTarget = {
  id?: string | null;
  slug?: string | null;
  name?: string | null;
  category?: string | null;
  metadata?: Record<string, unknown> | null;
};

export function resolveProductDetailCloseHref(options?: {
  rootCategorySlug?: string | null;
  product?: ProductDetailCloseTarget | null;
  locale?: "zh-CN" | "en";
}): string;
