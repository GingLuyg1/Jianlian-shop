import type { Metadata } from "next";

import { buildPageMetadata, type SeoLocale } from "@/lib/seo";

const BILINGUAL_CATEGORY_PATHS = new Set([
  "/products/all",
  "/products/ai-membership",
  "/products/digital-accounts",
  "/products/gift-cards",
  "/products/sim-cards",
  "/products/account-recharge",
]);

export function productCategoryMetadata(input: {
  title: string;
  description: string;
  path: string;
  locale?: SeoLocale;
}): Metadata {
  const locale: SeoLocale = input.locale === "en" ? "en" : "zh-CN";
  const zhPath = input.path.startsWith("/en/") ? input.path.slice(3) : input.path;
  const alternatePaths = BILINGUAL_CATEGORY_PATHS.has(zhPath)
    ? { zhPath, enPath: `/en${zhPath}` }
    : undefined;

  return buildPageMetadata({
    title: input.title,
    description: input.description,
    path: locale === "en" && !input.path.startsWith("/en") ? `/en${zhPath}` : input.path,
    locale,
    alternatePaths,
  });
}
