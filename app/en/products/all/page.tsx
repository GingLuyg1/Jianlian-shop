import type { Metadata } from "next";

import AllProductsContent from "@/components/products/AllProductsContent";
import { SITE_NAME, SITE_URL } from "@/lib/seo";
import {
  buildCategoryCollectionJsonLd,
  CORE_CATEGORY_SEO_COPY,
} from "@/lib/seo/catalog-seo-content";
import {
  buildAllProductsPageMetadata,
  readSingleSearchParam,
  toCollectionJsonLdProducts,
} from "@/lib/seo/catalog-page-helpers";
import { loadAllProductsSsrData } from "@/lib/seo/catalog-ssr";
import { resolveStorefrontUsdtRate } from "@/lib/payments/storefront-usdt-rate";

export const dynamic = "force-dynamic";

type EnAllProductsPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ searchParams }: EnAllProductsPageProps): Promise<Metadata> {
  const params = await searchParams;
  const keyword = readSingleSearchParam(params?.keyword) || readSingleSearchParam(params?.q);
  const rawPage = Number(readSingleSearchParam(params?.page) || 1);
  const page = Number.isFinite(rawPage) && rawPage > 1 ? Math.trunc(rawPage) : 1;
  const modalProductParam = readSingleSearchParam(params?.p) || readSingleSearchParam(params?.product);
  const hasFilterParam = Boolean(
    readSingleSearchParam(params?.category) ||
      readSingleSearchParam(params?.subcategory) ||
      readSingleSearchParam(params?.sort) ||
      readSingleSearchParam(params?.inStock)
  );
  return buildAllProductsPageMetadata({ locale: "en", keyword, page, modalProductParam, hasFilterParam });
}

export default async function EnAllProductsPage({ searchParams }: EnAllProductsPageProps) {
  const params = await searchParams;
  const keyword = readSingleSearchParam(params?.keyword) || readSingleSearchParam(params?.q);
  const rawPage = Number(readSingleSearchParam(params?.page) || 1);
  const page = Number.isFinite(rawPage) && rawPage > 1 ? Math.trunc(rawPage) : 1;
  const [ssrData, rateInfo] = await Promise.all([
    loadAllProductsSsrData(page, 48),
    resolveStorefrontUsdtRate().catch(() => null),
  ]);
  const ssrProducts = keyword ? [] : ssrData.products;
  const jsonLdProducts = keyword ? [] : toCollectionJsonLdProducts(ssrProducts, "en", rateInfo?.rate);
  const copy = CORE_CATEGORY_SEO_COPY.all;

  const jsonLd = buildCategoryCollectionJsonLd({
    catalogKey: "all",
    siteUrl: SITE_URL,
    siteName: SITE_NAME,
    canonicalPath: "/en/products/all",
    locale: "en",
    products: jsonLdProducts,
  });

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
        }}
      />
      <AllProductsContent
        locale="en"
        initialCategories={ssrData.categories}
        initialProducts={ssrProducts}
        initialTotal={keyword ? 0 : ssrData.total}
        initialTotalPages={keyword ? 1 : ssrData.totalPages}
        initialPage={ssrData.page}
        initialKeyword={keyword}
        heroH1={copy.h1En}
      />
    </>
  );
}
