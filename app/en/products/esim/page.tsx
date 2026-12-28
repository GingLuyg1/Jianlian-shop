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
import { resolveStorefrontUsdtRate } from "@/lib/payments/storefront-usdt-rate";
import { translateSeoTextToEnglish } from "@/lib/seo-i18n";

export const dynamic = "force-dynamic";

type EnEsimPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ searchParams }: EnEsimPageProps): Promise<Metadata> {
  const params = await searchParams;
  const modalProductParam = readSingleSearchParam(params?.p) || readSingleSearchParam(params?.product);
  const modalMeta = await buildModalProductOverrideMetadata(modalProductParam, "en");
  if (modalMeta) return modalMeta;

  const sceneParam = readSingleSearchParam(params?.scene);
  const countryParam = readSingleSearchParam(params?.country);
  const hasFilter = Boolean(sceneParam || countryParam);
  const copy = CORE_CATEGORY_SEO_COPY.esim;

  return buildPageMetadata({
    title: copy.titleEn,
    description: copy.descriptionEn,
    path: copy.enPath,
    locale: "en",
    alternatePaths: { zhPath: copy.path, enPath: copy.enPath },
    noIndex: hasFilter,
  });
}

export default async function EnEsimPage({ searchParams }: EnEsimPageProps) {
  const params = await searchParams;
  const sceneParam = readSingleSearchParam(params?.scene);
  const countryParam = readSingleSearchParam(params?.country);
  const [ssrData, rateInfo] = await Promise.all([
    loadEsimZoneSsrData(),
    resolveStorefrontUsdtRate().catch(() => null),
  ]);
  const copy = CORE_CATEGORY_SEO_COPY.esim;
  const jsonLdProducts = toCollectionJsonLdProducts(ssrData.products, "en", rateInfo?.rate);
  const translatedNamesById: Record<string, string> = {};
  for (const product of ssrData.products) {
    const translated = translateSeoTextToEnglish(product.name);
    if (translated && translated !== product.name) {
      translatedNamesById[product.id] = translated;
    }
  }

  const collectionJsonLd = buildCategoryCollectionJsonLd({
    catalogKey: "esim",
    siteUrl: SITE_URL,
    siteName: SITE_NAME,
    canonicalPath: copy.enPath,
    locale: "en",
    products: jsonLdProducts,
  });

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: ESIM_ZONE_FAQS.map((item) => ({
      "@type": "Question",
      name: item.qEn,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.aEn,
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
        locale="en"
        initialProducts={ssrData.products}
        initialSceneParam={sceneParam}
        initialCountryParam={countryParam}
        heroH1={copy.h1En}
        heroIntro={copy.introEn}
        usdtRate={rateInfo?.rate ?? null}
        translatedNamesById={translatedNamesById}
      />
    </>
  );
}
