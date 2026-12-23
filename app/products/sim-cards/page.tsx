import type { Metadata } from "next";

import SimCardsMallContent from "@/components/products/SimCardsMallContent";
import SimCardsSeoFooterSection from "@/components/products/SimCardsSeoFooterSection";
import { isPreorderDeliveryMode } from "@/lib/products/delivery-and-stock";
import { buildPageMetadata, SITE_NAME, SITE_URL } from "@/lib/seo";
import { buildModalProductOverrideMetadata } from "@/lib/seo/catalog-page-helpers";
import { loadSimCardsSsrData } from "@/lib/seo/catalog-ssr";
import {
  buildSimCardsJsonLd,
  SIM_CARDS_SEO_DESCRIPTION,
  SIM_CARDS_SEO_H1,
  SIM_CARDS_SEO_TITLE,
} from "@/lib/seo/sim-cards-content";

export const dynamic = "force-dynamic";

type SimCardsPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function readSingleParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return String(value[0] ?? "").trim();
  return String(value ?? "").trim();
}

export async function generateMetadata({ searchParams }: SimCardsPageProps): Promise<Metadata> {
  const params = await searchParams;
  const modalProductParam = readSingleParam(params?.p) || readSingleParam(params?.product);
  if (modalProductParam) {
    const productMeta = await buildModalProductOverrideMetadata(modalProductParam, "zh-CN");
    if (productMeta) return productMeta;
  }
  const countryParam = readSingleParam(params?.country);
  const ssrData = countryParam ? await loadSimCardsSsrData(countryParam) : null;

  const isFilteredCountry = Boolean(countryParam);
  const activeCount = ssrData?.products.filter((p) => p.status === "active").length ?? 0;
  const isThinCountryFilter =
    isFilteredCountry && (!ssrData?.matchedCountryParam || activeCount < 2);

  if (!isFilteredCountry || isThinCountryFilter) {
    const base = buildPageMetadata({
      title: SIM_CARDS_SEO_TITLE,
      description: SIM_CARDS_SEO_DESCRIPTION,
      path: "/products/sim-cards",
      alternatePaths: { zhPath: "/products/sim-cards", enPath: "/en/products/sim-cards" },
      noIndex: isThinCountryFilter,
    });
    return {
      ...base,
      title: { absolute: SIM_CARDS_SEO_TITLE },
      robots: isThinCountryFilter
        ? { index: false, follow: true }
        : { index: true, follow: true },
      openGraph: base.openGraph
        ? { ...base.openGraph, title: SIM_CARDS_SEO_TITLE }
        : undefined,
      twitter: base.twitter
        ? { ...base.twitter, title: SIM_CARDS_SEO_TITLE }
        : undefined,
    };
  }

  const categoryName = ssrData?.activeCategory?.name || countryParam;
  const encodedCountrySlug = encodeURIComponent(ssrData?.activeCategory?.slug || countryParam);
  const canonicalPath = `/products/sim-cards?country=${encodedCountrySlug}`;
  const countryTitle = `${categoryName} - 国际 SIM 卡与海外话费充值 | 简联 Jianlian`;
  const countryDescription = `提供${categoryName}相关海外实体 SIM 卡与话费充值服务，支持中国大陆漫游收短信、透明售价与中文激活保号指引。`;
  const base = buildPageMetadata({
    title: countryTitle,
    description: countryDescription,
    path: canonicalPath,
    alternatePaths: {
      zhPath: canonicalPath,
      enPath: `/en/products/sim-cards?country=${encodedCountrySlug}`,
    },
  });

  return {
    ...base,
    title: { absolute: countryTitle },
    openGraph: base.openGraph ? { ...base.openGraph, title: countryTitle } : undefined,
    twitter: base.twitter ? { ...base.twitter, title: countryTitle } : undefined,
  };
}

export default async function SimCardsPage({ searchParams }: SimCardsPageProps) {
  const params = await searchParams;
  const countryParam = readSingleParam(params?.country);
  const ssrData = await loadSimCardsSsrData(countryParam);
  const activeProducts = ssrData.products.filter((p) => p.status === "active");
  const isThinCountryFilter =
    Boolean(countryParam) && (!ssrData.matchedCountryParam || activeProducts.length < 2);

  const canonicalPath =
    countryParam && !isThinCountryFilter && ssrData.activeCategory?.slug
      ? `/products/sim-cards?country=${encodeURIComponent(ssrData.activeCategory.slug)}`
      : "/products/sim-cards";

  const jsonLd = buildSimCardsJsonLd({
    siteUrl: SITE_URL,
    siteName: SITE_NAME,
    canonicalPath,
    activeCategoryName: ssrData.activeCategory?.name ?? null,
    countrySlug: !isThinCountryFilter && countryParam ? countryParam : null,
    products: activeProducts.map((item) => {
      const deliveryMode =
        typeof item.metadata?.delivery_mode === "string"
          ? item.metadata.delivery_mode
          : item.delivery_type;
      const isPreorder = isPreorderDeliveryMode(deliveryMode, item.metadata);
      return {
        slug: item.slug || item.id,
        name: item.name,
        price: Number(item.price ?? item.min_price ?? 0),
        inStock: isPreorder || Number(item.effective_stock ?? item.stock ?? 0) > 0,
        isPreorder,
      };
    }),
  });

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
        }}
      />
      <SimCardsMallContent
        initialCategories={ssrData.categories}
        initialProducts={ssrData.products}
        initialTotal={ssrData.total}
        initialSelectedCategorySlug={ssrData.activeCategory?.slug ?? ""}
        initialCountryParam={countryParam}
        heroH1={SIM_CARDS_SEO_H1}
        bottomSeoNode={<SimCardsSeoFooterSection locale="zh-CN" />}
      />
    </>
  );
}
