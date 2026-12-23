import type { Metadata } from "next";

import AiMembershipMallContent from "@/components/products/AiMembershipMallContent";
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

type AiMembershipPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ searchParams }: AiMembershipPageProps): Promise<Metadata> {
  const params = await searchParams;
  const categoryParam = readSingleSearchParam(params?.category);
  const modalProductParam = readSingleSearchParam(params?.p) || readSingleSearchParam(params?.product);
  return buildCoreCategoryPageMetadata({
    catalogKey: "ai-membership",
    locale: "zh-CN",
    filterParam: categoryParam,
    modalProductParam,
  });
}

export default async function AiMembershipPage({ searchParams }: AiMembershipPageProps) {
  const params = await searchParams;
  const categoryParam = readSingleSearchParam(params?.category);
  const ssrData = await loadCategoryMallSsrData("ai-membership", categoryParam);
  const jsonLdProducts = toCollectionJsonLdProducts(ssrData.products, "zh-CN");
  const isThinFilter =
    Boolean(categoryParam) && (!ssrData.matchedFilterParam || jsonLdProducts.length < 2);

  const canonicalPath =
    categoryParam && !isThinFilter && ssrData.activeCategory?.slug
      ? `/products/ai-membership?category=${encodeURIComponent(ssrData.activeCategory.slug)}`
      : "/products/ai-membership";

  const jsonLd = buildCategoryCollectionJsonLd({
    catalogKey: "ai-membership",
    siteUrl: SITE_URL,
    siteName: SITE_NAME,
    canonicalPath,
    locale: "zh-CN",
    activeCategoryName: ssrData.activeCategory?.name ?? null,
    filterParamValue: !isThinFilter && categoryParam ? categoryParam : null,
    products: jsonLdProducts,
  });

  const copy = CORE_CATEGORY_SEO_COPY["ai-membership"];

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
        }}
      />
      <AiMembershipMallContent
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
