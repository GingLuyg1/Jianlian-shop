import type { Metadata } from "next";

import SimCardsMallContent from "@/components/products/SimCardsMallContent";
import SimCardsSeoFooterSection from "@/components/products/SimCardsSeoFooterSection";
import { SITE_NAME, SITE_URL } from "@/lib/seo";
import { translateSeoTextToEnglish } from "@/lib/seo-i18n";
import {
  buildCategoryCollectionJsonLd,
  CORE_CATEGORY_SEO_COPY,
} from "@/lib/seo/catalog-seo-content";
import { buildSimCardsFaqPageJsonLd } from "@/lib/seo/sim-cards-content";
import {
  buildCoreCategoryPageMetadata,
  readSingleSearchParam,
  toCollectionJsonLdProducts,
} from "@/lib/seo/catalog-page-helpers";
import { loadCategoryMallSsrData } from "@/lib/seo/catalog-ssr";
import { resolveStorefrontUsdtRate } from "@/lib/payments/storefront-usdt-rate";

export const dynamic = "force-dynamic";

type EnSimCardsPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ searchParams }: EnSimCardsPageProps): Promise<Metadata> {
  const params = await searchParams;
  const countryParam = readSingleSearchParam(params?.country);
  const modalProductParam = readSingleSearchParam(params?.p) || readSingleSearchParam(params?.product);
  return buildCoreCategoryPageMetadata({
    catalogKey: "sim-cards",
    locale: "en",
    filterParam: countryParam,
    modalProductParam,
  });
}

export default async function EnSimCardsPage({ searchParams }: EnSimCardsPageProps) {
  const params = await searchParams;
  const countryParam = readSingleSearchParam(params?.country);
  const [ssrData, rateInfo] = await Promise.all([
    loadCategoryMallSsrData("sim-cards", countryParam),
    resolveStorefrontUsdtRate().catch(() => null),
  ]);
  const jsonLdProducts = toCollectionJsonLdProducts(ssrData.products, "en", rateInfo?.rate);
  const isThinFilter =
    Boolean(countryParam) && (!ssrData.matchedFilterParam || jsonLdProducts.length < 2);

  const canonicalPath =
    countryParam && !isThinFilter && ssrData.activeCategory?.slug
      ? `/en/products/sim-cards?country=${encodeURIComponent(ssrData.activeCategory.slug)}`
      : "/en/products/sim-cards";

  const translatedActiveCategoryName = ssrData.activeCategory?.name
    ? translateSeoTextToEnglish(ssrData.activeCategory.name) || ssrData.activeCategory.name
    : null;
  const filteredHeadingOverride =
    countryParam && ssrData.matchedFilterParam && translatedActiveCategoryName
      ? translatedActiveCategoryName
      : undefined;

  const jsonLd = [
    ...buildCategoryCollectionJsonLd({
      catalogKey: "sim-cards",
      siteUrl: SITE_URL,
      siteName: SITE_NAME,
      canonicalPath,
      locale: "en",
      activeCategoryName: translatedActiveCategoryName,
      filterParamValue: !isThinFilter && countryParam ? countryParam : null,
      products: jsonLdProducts,
    }),
    buildSimCardsFaqPageJsonLd("en"),
  ];

  const copy = CORE_CATEGORY_SEO_COPY["sim-cards"];

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
        }}
      />
      <SimCardsMallContent
        locale="en"
        initialCategories={ssrData.categories}
        initialProducts={ssrData.products}
        initialTotal={ssrData.total}
        initialSelectedCategorySlug={ssrData.activeCategory?.slug ?? ""}
        initialCountryParam={countryParam}
        heroH1={copy.h1En}
        filteredHeadingOverride={filteredHeadingOverride}
        bottomSeoNode={<SimCardsSeoFooterSection locale="en" />}
      />
    </>
  );
}
