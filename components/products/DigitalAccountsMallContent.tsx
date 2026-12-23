"use client";

import type { ReactNode } from "react";
import SupabaseMallContent from "./SupabaseMallContent";
import { fallbackCategoriesByPath } from "@/lib/catalog/storefront-category-visuals";
import type { PublicCatalogProductRow, PublicCategory } from "@/lib/supabase/public-catalog";

export interface DigitalAccountsMallContentProps {
  locale?: "zh-CN" | "en";
  initialCategories?: PublicCategory[];
  initialProducts?: PublicCatalogProductRow[];
  initialTotal?: number;
  initialSelectedCategorySlug?: string;
  initialCategoryParam?: string;
  heroH1?: string;
  filteredHeadingOverride?: string;
  heroIntro?: string;
  bottomSeoNode?: ReactNode;
}

export default function DigitalAccountsMallContent({
  locale,
  initialCategories,
  initialProducts,
  initialTotal,
  initialSelectedCategorySlug,
  initialCategoryParam,
  heroH1,
  filteredHeadingOverride,
  heroIntro,
  bottomSeoNode,
}: DigitalAccountsMallContentProps = {}) {
  return (
    <SupabaseMallContent
      locale={locale}
      fallbackCategories={fallbackCategoriesByPath["/products/digital-accounts"]}
      fallbackTitle="数字 / 社媒账号"
      primaryNames={["数字账号", "数字 / 社媒账号", "数字/社媒账号", "社媒账号", "数字"]}
      primarySlugs={["digital-accounts", "digital-account"]}
      productCategory="digital-accounts"
      initialCategories={initialCategories}
      initialProducts={initialProducts}
      initialTotal={initialTotal}
      initialSelectedCategorySlug={initialSelectedCategorySlug}
      initialQueryParamValue={initialCategoryParam}
      defaultHeadingOverride={heroH1}
      filteredHeadingOverride={filteredHeadingOverride}
      defaultIntroText={heroIntro}
      bottomSeoNode={bottomSeoNode}
    />
  );
}
