"use client";

import type { ReactNode } from "react";
import SupabaseMallContent from "./SupabaseMallContent";
import { fallbackCategoriesByPath } from "@/lib/catalog/storefront-category-visuals";
import type { PublicCatalogProductRow, PublicCategory } from "@/lib/supabase/public-catalog";

export interface GiftCardsMallContentProps {
  initialCategories?: PublicCategory[];
  initialProducts?: PublicCatalogProductRow[];
  initialTotal?: number;
  initialSelectedCategorySlug?: string;
  initialCategoryParam?: string;
  heroH1?: string;
  heroIntro?: string;
  bottomSeoNode?: ReactNode;
}

export default function GiftCardsMallContent({
  initialCategories,
  initialProducts,
  initialTotal,
  initialSelectedCategorySlug,
  initialCategoryParam,
  heroH1,
  heroIntro,
  bottomSeoNode,
}: GiftCardsMallContentProps = {}) {
  return (
    <SupabaseMallContent
      fallbackCategories={fallbackCategoriesByPath["/products/gift-cards"]}
      fallbackTitle="礼品卡 / 充值卡"
      primaryNames={["礼品卡", "充值卡"]}
      primarySlugs={["gift-cards", "gift-card", "recharge-card"]}
      productCategory="gift-cards"
      hideSales
      initialCategories={initialCategories}
      initialProducts={initialProducts}
      initialTotal={initialTotal}
      initialSelectedCategorySlug={initialSelectedCategorySlug}
      initialQueryParamValue={initialCategoryParam}
      defaultHeadingOverride={heroH1}
      defaultIntroText={heroIntro}
      bottomSeoNode={bottomSeoNode}
    />
  );
}
