import type { Metadata } from "next";

import AiMembershipMallContent from "@/components/products/AiMembershipMallContent";
import { SITE_NAME, SITE_URL } from "@/lib/seo";
import { translateSeoTextToEnglish } from "@/lib/seo-i18n";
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
import { resolveStorefrontUsdtRate } from "@/lib/payments/storefront-usdt-rate";

export const dynamic = "force-dynamic";

type EnAiMembershipPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ searchParams }: EnAiMembershipPageProps): Promise<Metadata> {
  const params = await searchParams;
  const categoryParam = readSingleSearchParam(params?.category);
  const modalProductParam = readSingleSearchParam(params?.p) || readSingleSearchParam(params?.product);
  return buildCoreCategoryPageMetadata({
    catalogKey: "ai-membership",
    locale: "en",
    filterParam: categoryParam,
    modalProductParam,
  });
}

export default async function EnAiMembershipPage({ searchParams }: EnAiMembershipPageProps) {
  const params = await searchParams;
  const categoryParam = readSingleSearchParam(params?.category);
  const [ssrData, rateInfo] = await Promise.all([
    loadCategoryMallSsrData("ai-membership", categoryParam),
    resolveStorefrontUsdtRate().catch(() => null),
  ]);
  const jsonLdProducts = toCollectionJsonLdProducts(ssrData.products, "en", rateInfo?.rate);
  const isThinFilter =
    Boolean(categoryParam) && (!ssrData.matchedFilterParam || jsonLdProducts.length < 2);

  const canonicalPath =
    categoryParam && !isThinFilter && ssrData.activeCategory?.slug
      ? `/en/products/ai-membership?category=${encodeURIComponent(ssrData.activeCategory.slug)}`
      : "/en/products/ai-membership";

  const translatedActiveCategoryName = ssrData.activeCategory?.name
    ? translateSeoTextToEnglish(ssrData.activeCategory.name) || ssrData.activeCategory.name
    : null;
  const filteredHeadingOverride =
    categoryParam && ssrData.matchedFilterParam && translatedActiveCategoryName
      ? translatedActiveCategoryName
      : undefined;

  const jsonLd = buildCategoryCollectionJsonLd({
    catalogKey: "ai-membership",
    siteUrl: SITE_URL,
    siteName: SITE_NAME,
    canonicalPath,
    locale: "en",
    activeCategoryName: translatedActiveCategoryName,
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
        locale="en"
        initialCategories={ssrData.categories}
        initialProducts={ssrData.products}
        initialTotal={ssrData.total}
        initialSelectedCategorySlug={ssrData.activeCategory?.slug ?? ""}
        initialCategoryParam={categoryParam}
        heroH1={copy.h1En}
        filteredHeadingOverride={filteredHeadingOverride}
      />
    </>
  );
}
