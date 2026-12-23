import type { Metadata } from "next";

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

export default function EnglishSectionLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <div lang="en">{children}</div>;
}
