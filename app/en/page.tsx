import type { Metadata } from "next";

import HomePage from "@/app/page";
import { buildPageMetadata } from "@/lib/seo";
import {
  HOME_SEO_DESCRIPTION_EN,
  HOME_SEO_TITLE_EN,
} from "@/lib/seo/catalog-seo-content";

export const metadata: Metadata = buildPageMetadata({
  title: HOME_SEO_TITLE_EN,
  description: HOME_SEO_DESCRIPTION_EN,
  path: "/en",
  locale: "en",
  alternatePaths: { zhPath: "/", enPath: "/en" },
});

export default function EnglishHomePage() {
  return <HomePage />;
}
