"use client";

import type { ReactNode } from "react";
import SupabaseMallContent from "./SupabaseMallContent";
import { fallbackCategoriesByPath } from "@/lib/catalog/storefront-category-visuals";
import type { PublicCatalogProductRow, PublicCategory } from "@/lib/supabase/public-catalog";

export interface AiMembershipMallContentProps {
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

export default function AiMembershipMallContent({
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
}: AiMembershipMallContentProps = {}) {
  return (
    <SupabaseMallContent
      locale={locale}
      fallbackCategories={fallbackCategoriesByPath["/products/ai-membership"]}
      fallbackTitle="AI会员充值"
      primaryNames={["AI", "会员"]}
      primarySlugs={["ai-membership", "ai-member", "ai-recharge"]}
      productCategory="ai-membership"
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
