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

export const dynamic = "force-dynamic";

type AllProductsPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ searchParams }: AllProductsPageProps): Promise<Metadata> {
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
  return buildAllProductsPageMetadata({ locale: "zh-CN", keyword, page, modalProductParam, hasFilterParam });
}

export default async function AllProductsPage({ searchParams }: AllProductsPageProps) {
  const params = await searchParams;
  const keyword = readSingleSearchParam(params?.keyword) || readSingleSearchParam(params?.q);
  const rawPage = Number(readSingleSearchParam(params?.page) || 1);
  const page = Number.isFinite(rawPage) && rawPage > 1 ? Math.trunc(rawPage) : 1;
  const ssrData = await loadAllProductsSsrData(page, 48);
  const ssrProducts = keyword ? [] : ssrData.products;
  const jsonLdProducts = keyword ? [] : toCollectionJsonLdProducts(ssrProducts, "zh-CN");
  const copy = CORE_CATEGORY_SEO_COPY.all;

  const jsonLd = buildCategoryCollectionJsonLd({
    catalogKey: "all",
    siteUrl: SITE_URL,
    siteName: SITE_NAME,
    canonicalPath: "/products/all",
    locale: "zh-CN",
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
        locale="zh-CN"
        initialCategories={ssrData.categories}
        initialProducts={ssrProducts}
        initialTotal={keyword ? 0 : ssrData.total}
        initialTotalPages={keyword ? 1 : ssrData.totalPages}
        initialPage={ssrData.page}
        initialKeyword={keyword}
        heroH1={copy.h1Zh}
      />
    </>
  );
}
