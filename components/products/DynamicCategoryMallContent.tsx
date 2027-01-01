"use client";

import { usePathname } from "next/navigation";
import SupabaseMallContent from "@/components/products/SupabaseMallContent";
import { fallbackCategoriesByPath } from "@/lib/catalog/storefront-category-visuals";

export default function DynamicCategoryMallContent({
  slug,
  initialTitle,
}: {
  slug: string;
  initialTitle?: string;
}) {
  const pathname = usePathname();
  const isEn = pathname === "/en" || Boolean(pathname?.startsWith("/en/"));
  const localePrefix = isEn ? "/en" : "";
  const cleanSlug = slug.trim();
  const title = initialTitle?.trim() || cleanSlug || "精选分类";
  const fallbackCategories =
    fallbackCategoriesByPath[`/products/category/${cleanSlug}`] ??
    fallbackCategoriesByPath[`/products/${cleanSlug}`] ??
    [];

  return (
    <SupabaseMallContent
      locale={isEn ? "en" : "zh-CN"}
      productCategory="digital-accounts"
      routeBasePath={`${localePrefix}/products/category/${encodeURIComponent(cleanSlug)}`}
      countRouteKey={`category/${cleanSlug}`}
      primarySlugs={[cleanSlug]}
      primaryNames={initialTitle ? [initialTitle] : []}
      fallbackTitle={title}
      fallbackCategories={fallbackCategories}
    />
  );
}
