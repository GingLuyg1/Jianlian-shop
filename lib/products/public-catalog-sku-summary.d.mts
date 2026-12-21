export type PublicCatalogSkuSummaryProduct = {
  slug?: string | null;
  has_skus?: boolean | null;
  price?: number | string | null;
  stock?: number | string | null;
  status?: string | null;
};

export type PublicCatalogSkuSummaryOption = {
  sku_code?: string | null;
  price?: number | string | null;
  stock?: number | string | null;
  status?: string | null;
};

export function derivePublicCatalogSkuSummary(
  product: PublicCatalogSkuSummaryProduct,
  skuOptions: PublicCatalogSkuSummaryOption[],
): {
  productHasSkus: boolean;
  minPrice: number;
  maxPrice: number;
  effectiveStock: number;
};

export function resolveMatchedSlugSkuPrice(
  product: PublicCatalogSkuSummaryProduct,
  skuOptions: PublicCatalogSkuSummaryOption[],
): number | null;
