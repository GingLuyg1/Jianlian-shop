import type { Metadata } from "next";

import HomePage from "@/app/page";
import { buildPageMetadata, SITE_DESCRIPTION_EN, SITE_NAME } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: `${SITE_NAME} | Buy AI Subscriptions, Gift Cards, Apple IDs & eSIM with USDT`,
  description: SITE_DESCRIPTION_EN,
  path: "/en",
  locale: "en",
  alternatePaths: { zhPath: "/", enPath: "/en" },
});

export default function EnglishHomePage() {
  return <HomePage />;
}
