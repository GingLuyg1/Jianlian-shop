"use client";

import { useMemo } from "react";

import { usePublicCategorySnapshot } from "@/lib/catalog/public-category-snapshot";
import {
  listVisibleStorefrontPrimaryCategories,
  type VisibleStorefrontPrimaryCategoryEntry,
} from "@/lib/catalog/visible-storefront-category-routes";
export {
  findVisibleStorefrontPrimaryCategory,
  formatStorefrontCategoryNavLabel,
  isCatalogCategoryHref,
  listVisibleStorefrontPrimaryCategories,
  resolveStorefrontPrimaryCategoryHref,
} from "@/lib/catalog/visible-storefront-category-routes";

export function useVisibleStorefrontCategoryHrefs() {
  const { rows, status } = usePublicCategorySnapshot();
  const primaryCategories = useMemo<VisibleStorefrontPrimaryCategoryEntry[]>(() => {
    if (!rows) return [];
    return listVisibleStorefrontPrimaryCategories(rows);
  }, [rows]);
  const visibleHrefs = useMemo(() => {
    const visible = new Set<string>();
    primaryCategories.forEach((entry) => {
      visible.add(entry.href);
    });
    return visible;
  }, [primaryCategories]);
  return { status, visibleHrefs, primaryCategories, confirmed: rows !== null, rows };
}
