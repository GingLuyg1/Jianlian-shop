"use client";

import SupabaseMallContent from "@/components/products/SupabaseMallContent";

export default function DynamicCategoryMallContent({
  slug,
  initialTitle,
}: {
  slug: string;
  initialTitle?: string;
}) {
  const cleanSlug = slug.trim();
  const title = initialTitle?.trim() || cleanSlug || "精选分类";

  return (
    <SupabaseMallContent
      productCategory="digital-accounts"
      routeBasePath={`/products/category/${encodeURIComponent(cleanSlug)}`}
      countRouteKey={`category/${cleanSlug}`}
      primarySlugs={[cleanSlug]}
      primaryNames={initialTitle ? [initialTitle] : []}
      fallbackTitle={title}
      fallbackCategories={[]}
    />
  );
}
