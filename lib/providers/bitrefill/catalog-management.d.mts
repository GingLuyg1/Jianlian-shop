export type CatalogProduct = {
  id: string;
  name: string;
  country: string;
  currency: string;
  category: string;
  categories: string[];
  available: boolean;
  stockQuantity: null;
  recipientType?: string;
  externalLinkWarning?: boolean;
  externalLinkSignals?: string[];
  packages: {
    packageId: string;
    faceValue: string | number | null;
    valueLabel: string | null;
    catalogPrice: number | null;
    trustedCost: null;
  }[];
  range: { min: number; max: number; step: number } | null;
};

export type CatalogPage = {
  products: CatalogProduct[];
  page: number;
  pageSize: number;
  total: number;
  hasMore: boolean;
  categories: string[];
  checkedAt: string;
  truncated: boolean;
  source: string;
  trustedLiveCost: false;
  realPurchaseEnabled: false;
};

export type CatalogQueryParams = {
  country?: string;
  q?: string;
  page?: number | string;
  pageSize?: number | string;
  category?: string;
  stock?: string;
  includeInternational?: boolean | "true" | "false";
};

export type NormalizedCatalogQuery = {
  country: string;
  query: string;
  page: number;
  pageSize: number;
  category: string;
  stock: "all" | "available" | "unavailable";
  includeInternational: boolean;
};

export type RawCatalogSourceProduct = {
  id: string;
  name: string;
  country: string;
  currency: string;
  type?: string | null;
  categories?: string[];
  inStock?: boolean;
  recipientType?: string;
  externalLinkWarning?: boolean;
  externalLinkSignals?: string[];
  packages: Array<{
    packageId: string;
    value: string | number | null;
    valueLabel?: string | null;
    price?: number | null;
  }>;
  range?: { min: number; max: number; step: number } | null;
};

export class BitrefillCatalogError extends Error {
  code: string;
  status: number;
  constructor(code: string, status?: number);
}

export function catalogQuery(params?: CatalogQueryParams): NormalizedCatalogQuery;
export function catalogProduct(product: RawCatalogSourceProduct): CatalogProduct;
export function createBitrefillCatalogManager(
  client: unknown,
  options?: { now?: () => number; ttlMs?: number; maxPages?: number }
): {
  list(params?: CatalogQueryParams): Promise<CatalogPage>;
  detail(id: string): Promise<{ product: CatalogProduct; checkedAt: string; source: string; fingerprint: string }>;
};
