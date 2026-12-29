import type { Metadata } from "next";

import HomePageClient from "@/components/home/HomePageClient";
import {
  buildPageMetadata,
  homeFaqJsonLd,
  homeItemListJsonLd,
} from "@/lib/seo";
import {
  HOME_SEO_DESCRIPTION_EN,
  HOME_SEO_TITLE_EN,
} from "@/lib/seo/catalog-seo-content";

export const metadata: Metadata = {
  ...buildPageMetadata({
    title: HOME_SEO_TITLE_EN,
    description: HOME_SEO_DESCRIPTION_EN,
    path: "/en",
    locale: "en",
    alternatePaths: { zhPath: "/", enPath: "/en" },
  }),
  title: { absolute: HOME_SEO_TITLE_EN },
};

export default function EnglishHomePage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify([homeItemListJsonLd("en"), homeFaqJsonLd("en")]).replace(/</g, "\\u003c"),
        }}
      />
      <HomePageClient locale="en" />
    </>
  );
}
