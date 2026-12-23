import type { Metadata } from "next";

import GiftCardsMallContent from "@/components/products/GiftCardsMallContent";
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

type GiftCardsPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ searchParams }: GiftCardsPageProps): Promise<Metadata> {
  const params = await searchParams;
  const categoryParam = readSingleSearchParam(params?.category);
  const modalProductParam = readSingleSearchParam(params?.p) || readSingleSearchParam(params?.product);
  return buildCoreCategoryPageMetadata({
    catalogKey: "gift-cards",
    locale: "zh-CN",
    filterParam: categoryParam,
    modalProductParam,
  });
}

export default async function GiftCardsPage({ searchParams }: GiftCardsPageProps) {
  const params = await searchParams;
  const categoryParam = readSingleSearchParam(params?.category);
  const ssrData = await loadCategoryMallSsrData("gift-cards", categoryParam);
  const jsonLdProducts = toCollectionJsonLdProducts(ssrData.products, "zh-CN");
  const isThinFilter =
    Boolean(categoryParam) && (!ssrData.matchedFilterParam || jsonLdProducts.length < 2);

  const canonicalPath =
    categoryParam && !isThinFilter && ssrData.activeCategory?.slug
      ? `/products/gift-cards?category=${encodeURIComponent(ssrData.activeCategory.slug)}`
      : "/products/gift-cards";

  const jsonLd = buildCategoryCollectionJsonLd({
    catalogKey: "gift-cards",
    siteUrl: SITE_URL,
    siteName: SITE_NAME,
    canonicalPath,
    locale: "zh-CN",
    activeCategoryName: ssrData.activeCategory?.name ?? null,
    filterParamValue: !isThinFilter && categoryParam ? categoryParam : null,
    products: jsonLdProducts,
  });

  const copy = CORE_CATEGORY_SEO_COPY["gift-cards"];

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
        }}
      />
      <GiftCardsMallContent
        initialCategories={ssrData.categories}
        initialProducts={ssrData.products}
        initialTotal={ssrData.total}
        initialSelectedCategorySlug={ssrData.activeCategory?.slug ?? ""}
        initialCategoryParam={categoryParam}
        heroH1={copy.h1Zh}
      />
    </>
  );
}
