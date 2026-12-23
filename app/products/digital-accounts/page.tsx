import type { Metadata } from "next";

import DigitalAccountsMallContent from "@/components/products/DigitalAccountsMallContent";
import { SITE_NAME, SITE_URL } from "@/lib/seo";
import {
  buildCategoryCollectionJsonLd,
  CORE_CATEGORY_SEO_COPY,
} from "@/lib/seo/catalog-seo-content";
import {
  buildCoreCategoryPageMetadata,
  readSingleSearchParam,
  toCollectionJsonLdProducts,
} from "@/lib/seo/catalog-page-helpers";
import { loadCategoryMallSsrData } from "@/lib/seo/catalog-ssr";

export const dynamic = "force-dynamic";

type DigitalAccountsPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ searchParams }: DigitalAccountsPageProps): Promise<Metadata> {
  const params = await searchParams;
  const categoryParam = readSingleSearchParam(params?.category);
  return buildCoreCategoryPageMetadata({
    catalogKey: "digital-accounts",
    locale: "zh-CN",
    filterParam: categoryParam,
  });
}

export default async function DigitalAccountsPage({ searchParams }: DigitalAccountsPageProps) {
  const params = await searchParams;
  const categoryParam = readSingleSearchParam(params?.category);
  const ssrData = await loadCategoryMallSsrData("digital-accounts", categoryParam);
  const jsonLdProducts = toCollectionJsonLdProducts(ssrData.products, "zh-CN");
  const isThinFilter =
    Boolean(categoryParam) && (!ssrData.matchedFilterParam || jsonLdProducts.length < 2);

  const canonicalPath =
    categoryParam && !isThinFilter && ssrData.activeCategory?.slug
      ? `/products/digital-accounts?category=${encodeURIComponent(ssrData.activeCategory.slug)}`
      : "/products/digital-accounts";

  const jsonLd = buildCategoryCollectionJsonLd({
    catalogKey: "digital-accounts",
    siteUrl: SITE_URL,
    siteName: SITE_NAME,
    canonicalPath,
    locale: "zh-CN",
    activeCategoryName: ssrData.activeCategory?.name ?? null,
    filterParamValue: !isThinFilter && categoryParam ? categoryParam : null,
    products: jsonLdProducts,
  });

  const copy = CORE_CATEGORY_SEO_COPY["digital-accounts"];

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
        }}
      />
      <DigitalAccountsMallContent
        initialCategories={ssrData.categories}
        initialProducts={ssrData.products}
        initialTotal={ssrData.total}
        initialSelectedCategorySlug={ssrData.activeCategory?.slug ?? ""}
        initialCategoryParam={categoryParam}
        heroH1={copy.h1Zh}
        heroIntro={copy.introZh}
      />
    </>
  );
}
