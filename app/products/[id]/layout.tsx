import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";

import { InitialProductProvider } from "@/components/products/InitialProductContext";
import {
  buildPageMetadata,
  getSeoProduct,
  listSeoCategories,
  productBreadcrumbJsonLd,
  productJsonLd,
  type SeoCategory,
  type SeoProduct,
  SITE_NAME,
} from "@/lib/seo";
import type { PublicCategory, PublicProductRow } from "@/lib/supabase/public-catalog";

function pickPublicProductMetadata(raw: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const safe: Record<string, unknown> = {};
  for (const key of [
    "preorder",
    "is_preorder",
    "fulfillment_mode",
    "delivery_mode",
    "subcategory",
    "badge",
    "region",
    "country",
    "sales_boost",
  ]) {
    if (key in raw) safe[key] = raw[key];
  }
  return Object.keys(safe).length > 0 ? safe : null;
}

function toInitialPublicProduct(product: SeoProduct): PublicProductRow {
  return {
    id: product.id,
    category_id: product.category_id,
    name: product.name,
    slug: product.slug,
    short_description: product.short_description,
    description: product.description,
    image_url: product.image_url,
    price: Number(product.price ?? 0),
    original_price: product.original_price !== null ? Number(product.original_price) : null,
    stock: Number(product.effective_stock ?? product.stock ?? 0),
    has_skus: Boolean(product.has_skus),
    delivery_type: String(product.delivery_type || "manual"),
    status: product.status,
    sort_order: 0,
    metadata: pickPublicProductMetadata(product.metadata),
    created_at: null,
    updated_at: product.updated_at,
  };
}

function toInitialPublicCategories(categories: SeoCategory[]): PublicCategory[] {
  return categories.map((c) => ({
    id: c.id,
    parent_id: c.parent_id,
    level: (c.level === 1 || c.level === 2 || c.level === 3 ? c.level : 1) as 1 | 2 | 3,
    name: c.name,
    slug: c.slug,
    icon: null,
    description: c.description,
    sort_order: 0,
    is_active: c.is_active,
    updated_at: c.updated_at,
  }));
}

type ProductRouteProps = {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
};

type ProductRouteContext = {
  params: Promise<{ id: string }>;
};

function isIndexableProduct(status: string) {
  return status === "active" || status === "sold_out";
}

function safeDecodeSegment(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export async function generateMetadata(props: ProductRouteContext): Promise<Metadata> {
  const params = await props.params;
  const decodedId = safeDecodeSegment(params.id);
  const product = await getSeoProduct(decodedId).catch(() => null);
  if (!product || !isIndexableProduct(product.status)) {
    return buildPageMetadata({
      title: "商品不存在",
      description: "商品不存在或已下架。",
      path: `/products/${encodeURIComponent(decodedId)}`,
      noIndex: true,
    });
  }

  const title = `${product.name}${product.status === "sold_out" ? "（已售罄）" : ""}`;
  const description =
    product.short_description || product.description || `${product.name} | ${SITE_NAME} 数字商品服务`;

  const canonicalSlug = product.slug || product.id;
  return buildPageMetadata({
    title,
    description,
    path: `/products/${encodeURIComponent(canonicalSlug)}`,
    image: product.image_url,
    // Keep temporarily sold_out products indexable (JSON-LD already marks OutOfStock)
    // so Google does not de-index established product URLs or inflate GSC noindex warnings.
    noIndex: false,
  });
}

export default async function ProductDetailLayout(props: ProductRouteProps) {
  const params = await props.params;
  const decodedId = safeDecodeSegment(params.id);

  const {
    children
  } = props;

  const [product, categories] = await Promise.all([
    getSeoProduct(decodedId).catch(() => null),
    listSeoCategories().catch(() => []),
  ]);
  if (!product || !isIndexableProduct(product.status)) notFound();

  // Consolidate UUID URLs onto the canonical slug URL with 308 permanent redirect
  // to eliminate duplicate URL pairs in Google Search Console.
  if (product.slug && decodedId !== product.slug && decodedId.toLowerCase() === product.id.toLowerCase()) {
    permanentRedirect(`/products/${encodeURIComponent(product.slug)}`);
  }

  let categoryPath = "";
  let primaryBreadcrumb: { name: string; path: string } | null = null;
  if (product.category_id && categories.length > 0) {
    const byId = new Map(categories.map((c) => [c.id, c]));
    const chain: SeoCategory[] = [];
    let cursor = byId.get(product.category_id) ?? null;
    const seen = new Set<string>();
    while (cursor && !seen.has(cursor.id)) {
      seen.add(cursor.id);
      chain.unshift(cursor);
      cursor = cursor.parent_id ? byId.get(cursor.parent_id) ?? null : null;
    }
    if (chain.length > 0) {
      categoryPath = chain.map((c) => c.name).join(" / ");
      const rootSlug = chain[0].slug;
      const rootPathMap: Record<string, string> = {
        "digital-accounts": "/products/digital-accounts",
        "ai-membership": "/products/ai-membership",
        "gift-cards": "/products/gift-cards",
        "sim-cards": "/products/sim-cards",
        "account-recharge": "/products/account-recharge",
      };
      if (rootSlug && rootPathMap[rootSlug]) {
        primaryBreadcrumb = { name: chain[0].name, path: rootPathMap[rootSlug] };
      }
    }
  }

  const initialProduct = toInitialPublicProduct(product);
  const initialCategories = toInitialPublicCategories(categories);

  return (
    <InitialProductProvider product={initialProduct} categories={initialCategories}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify([
            productJsonLd(product, categoryPath),
            productBreadcrumbJsonLd(product, primaryBreadcrumb),
          ]).replace(/</g, "\\u003c"),
        }}
      />
      {children}
    </InitialProductProvider>
  );
}
