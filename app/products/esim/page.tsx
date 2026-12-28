import type { Metadata } from "next";

import EsimMallContent from "@/components/products/EsimMallContent";
import { ESIM_ZONE_FAQS } from "@/lib/products/esim-catalog.mjs";
import { buildPageMetadata, SITE_NAME, SITE_URL } from "@/lib/seo";
import {
  buildCategoryCollectionJsonLd,
  CORE_CATEGORY_SEO_COPY,
} from "@/lib/seo/catalog-seo-content";
import {
  buildModalProductOverrideMetadata,
  readSingleSearchParam,
  toCollectionJsonLdProducts,
} from "@/lib/seo/catalog-page-helpers";
import { loadEsimZoneSsrData } from "@/lib/seo/catalog-ssr";

export const dynamic = "force-dynamic";

type EsimPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ searchParams }: EsimPageProps): Promise<Metadata> {
  const params = await searchParams;
  const modalProductParam = readSingleSearchParam(params?.p) || readSingleSearchParam(params?.product);
  const modalMeta = await buildModalProductOverrideMetadata(modalProductParam, "zh-CN");
  if (modalMeta) return modalMeta;

  const sceneParam = readSingleSearchParam(params?.scene);
  const countryParam = readSingleSearchParam(params?.country);
  const hasFilter = Boolean(sceneParam || countryParam);
  const copy = CORE_CATEGORY_SEO_COPY.esim;

  return buildPageMetadata({
    title: copy.titleZh,
    description: copy.descriptionZh,
    path: copy.path,
    locale: "zh-CN",
    alternatePaths: { zhPath: copy.path, enPath: copy.enPath },
    noIndex: hasFilter,
  });
}

export default async function EsimPage({ searchParams }: EsimPageProps) {
  const params = await searchParams;
  const sceneParam = readSingleSearchParam(params?.scene);
  const countryParam = readSingleSearchParam(params?.country);
  const ssrData = await loadEsimZoneSsrData();
  const copy = CORE_CATEGORY_SEO_COPY.esim;
  const jsonLdProducts = toCollectionJsonLdProducts(ssrData.products, "zh-CN");

  const collectionJsonLd = buildCategoryCollectionJsonLd({
    catalogKey: "esim",
    siteUrl: SITE_URL,
    siteName: SITE_NAME,
    canonicalPath: copy.path,
    locale: "zh-CN",
    products: jsonLdProducts,
  });

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: ESIM_ZONE_FAQS.map((item) => ({
      "@type": "Question",
      name: item.qZh,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.aZh,
      },
    })),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify([collectionJsonLd, faqJsonLd]).replace(/</g, "\\u003c"),
        }}
      />
      <EsimMallContent
        locale="zh-CN"
        initialProducts={ssrData.products}
        initialSceneParam={sceneParam}
        initialCountryParam={countryParam}
        heroH1={copy.h1Zh}
        heroIntro={copy.introZh}
      />
    </>
  );
}
