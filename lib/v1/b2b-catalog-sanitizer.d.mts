import type { SerializedB2bOrderForm } from "./manual-order-form.mjs";

export type B2bDeliveryType = "automatic" | "manual" | "shipping";

export type B2bSkuRecord = {
  id: string;
  sku_code: string | null;
  sku_title: string;
  price: number;
  stock: number;
  status: string;
  sort_order: number;
};

export type B2bProductRecord = {
  id: string;
  name: string;
  slug: string;
  price: number;
  original_price: number | null;
  currency: "CNY";
  stock: number;
  status: string;
  delivery_type: B2bDeliveryType;
  has_skus: boolean;
  image_url: string | null;
  description: string | null;
  order_form: SerializedB2bOrderForm | null;
  skus?: B2bSkuRecord[];
};

export type B2bLogisticsRecord = {
  carrier: string | null;
  tracking_no: string | null;
  shipped_at: string | null;
  shipping_note: string | null;
};

export function hasUpstreamSlugPrefix(rawIdentifier: unknown): boolean;
export function isB2bHiddenCatalogProduct(
  product: { slug?: unknown; metadata?: unknown } | null | undefined
): boolean;
export function normalizeB2bDeliveryType(raw: unknown): B2bDeliveryType;
export function sanitizeB2bSlug(rawSlug: unknown): string;
export function sanitizeB2bSkuCode(rawCode: unknown): string | null;
export function sanitizeB2bText(rawText: unknown): string | null;
export function sanitizeB2bDeliveryContent(rawContent: unknown): string | null;
export function sanitizeB2bImageUrl(
  rawUrl: unknown,
  siteOrigin?: string,
  fallbackContext?: {
    name?: unknown;
    slug?: unknown;
    categoryPath?: unknown;
  } | null
): string | null;
export function serializeB2bSku(row: Record<string, unknown>): B2bSkuRecord;
export function serializeB2bProduct(
  row: Record<string, unknown>,
  options?: {
    siteOrigin?: string;
    skus?: Array<Record<string, unknown>>;
    includeSkus?: boolean;
    aggregatePriceFromActiveSkus?: boolean;
    categoryPath?: string;
  }
): B2bProductRecord;
export function matchesB2bProductIdentifier(
  row: { id?: unknown; slug?: unknown } | null | undefined,
  rawIdentifier: unknown
): boolean;
export function sanitizeB2bLogistics(shippingAddress: unknown): B2bLogisticsRecord | null;
