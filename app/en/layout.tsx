import type { Metadata } from "next";

import { buildPageMetadata, SITE_DESCRIPTION_EN, SITE_NAME } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: `${SITE_NAME} | Instant Digital Goods, AI Plans, Gift Cards & Global SIMs`,
  description: SITE_DESCRIPTION_EN,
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
