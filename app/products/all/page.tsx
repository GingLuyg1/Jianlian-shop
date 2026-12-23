import type { Metadata } from "next";

import AllProductsContent from "@/components/products/AllProductsContent";
import { buildPageMetadata, SITE_NAME, SITE_URL } from "@/lib/seo";
import {
  buildCategoryCollectionJsonLd,
  CORE_CATEGORY_SEO_COPY,
} from "@/lib/seo/catalog-seo-content";
import {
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
  const copy = CORE_CATEGORY_SEO_COPY.all;
  const hasQueryFilter = Boolean(keyword) || page > 1;

  const base = buildPageMetadata({
    title: copy.titleZh,
    description: copy.descriptionZh,
    path: "/products/all",
    alternatePaths: { zhPath: "/products/all", enPath: "/en/products/all" },
    noIndex: Boolean(keyword),
  });

  return {
    ...base,
    title: { absolute: copy.titleZh },
    robots: hasQueryFilter ? { index: false, follow: true } : { index: true, follow: true },
    openGraph: base.openGraph ? { ...base.openGraph, title: copy.titleZh } : undefined,
    twitter: base.twitter ? { ...base.twitter, title: copy.titleZh } : undefined,
  };
}

export default async function AllProductsPage({ searchParams }: AllProductsPageProps) {
  const params = await searchParams;
  const keyword = readSingleSearchParam(params?.keyword) || readSingleSearchParam(params?.q);
  const rawPage = Number(readSingleSearchParam(params?.page) || 1);
  const page = Number.isFinite(rawPage) && rawPage > 1 ? Math.trunc(rawPage) : 1;
  const ssrData = await loadAllProductsSsrData(page, 48);
  const jsonLdProducts = toCollectionJsonLdProducts(ssrData.products, "zh-CN");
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
        initialCategories={ssrData.categories}
        initialProducts={ssrData.products}
        initialTotal={ssrData.total}
        initialTotalPages={ssrData.totalPages}
        initialPage={ssrData.page}
        initialKeyword={keyword}
        heroH1={copy.h1Zh}
        heroIntro={copy.introZh}
      />
    </>
  );
}
