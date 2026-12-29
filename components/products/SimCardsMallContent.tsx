"use client";

import type { ReactNode } from "react";
import SupabaseMallContent from "./SupabaseMallContent";
import { fallbackCategoriesByPath } from "@/lib/catalog/storefront-category-visuals";
import type { PublicCatalogProductRow, PublicCategory } from "@/lib/supabase/public-catalog";

export interface SimCardsMallContentProps {
  locale?: "zh-CN" | "en";
  initialCategories?: PublicCategory[];
  initialProducts?: PublicCatalogProductRow[];
  initialTotal?: number;
  initialSelectedCategorySlug?: string;
  initialCountryParam?: string;
  heroH1?: string;
  filteredHeadingOverride?: string;
  heroIntro?: string;
  bottomSeoNode?: ReactNode;
}

export default function SimCardsMallContent({
  locale,
  initialCategories,
  initialProducts,
  initialTotal,
  initialSelectedCategorySlug,
  initialCountryParam,
  heroH1,
  filteredHeadingOverride,
  heroIntro,
  bottomSeoNode,
}: SimCardsMallContentProps) {
  return (
    <SupabaseMallContent
      locale={locale}
      fallbackCategories={fallbackCategoriesByPath["/products/sim-cards"]}
      fallbackTitle="国际通讯卡"
      primaryNames={["国际通讯卡", "国际 SIM 卡", "国际电话卡", "电话卡", "国际Sim卡", "Sim卡"]}
      primarySlugs={["sim-cards", "phone-cards", "international-phone-cards"]}
      productCategory="sim-cards"
      queryParam="country"
      initialCategories={initialCategories}
      initialProducts={initialProducts}
      initialTotal={initialTotal}
      initialSelectedCategorySlug={initialSelectedCategorySlug}
      initialQueryParamValue={initialCountryParam}
      defaultHeadingOverride={heroH1}
      filteredHeadingOverride={filteredHeadingOverride}
      defaultIntroText={heroIntro}
      bottomSeoNode={bottomSeoNode}
    />
  );
}
