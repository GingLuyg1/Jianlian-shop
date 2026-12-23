import type { Metadata } from "next";

import HomePageClient from "@/components/home/HomePageClient";
import { buildPageMetadata } from "@/lib/seo";
import {
  HOME_SEO_DESCRIPTION_ZH,
  HOME_SEO_TITLE_ZH,
} from "@/lib/seo/catalog-seo-content";

export const metadata: Metadata = {
  ...buildPageMetadata({
    title: HOME_SEO_TITLE_ZH,
    description: HOME_SEO_DESCRIPTION_ZH,
    path: "/",
    locale: "zh-CN",
    alternatePaths: { zhPath: "/", enPath: "/en" },
  }),
  title: { absolute: HOME_SEO_TITLE_ZH },
};

export default function HomePage() {
  return <HomePageClient locale="zh-CN" />;
}
