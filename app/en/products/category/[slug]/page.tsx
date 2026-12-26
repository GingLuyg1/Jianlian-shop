import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import DynamicCategoryMallContent from "@/components/products/DynamicCategoryMallContent";
import { resolveBuiltInStorefrontCategoryHref } from "@/lib/catalog/visible-storefront-category-routes";
import { productCategoryMetadata } from "@/lib/product-category-metadata";
import { listSeoCategories } from "@/lib/seo";

export const dynamic = "force-dynamic";

async function resolveDynamicPrimaryCategory(rawSlug: string) {
  let decoded = rawSlug;
  try {
    decoded = decodeURIComponent(rawSlug).trim();
  } catch {
    decoded = rawSlug.trim();
  }
  if (!decoded) return { decoded: "", category: null, builtInHref: null };

  const categories = await listSeoCategories().catch(() => []);
  const normalized = decoded.toLowerCase();
  const matched =
    categories.find(
      (item) =>
        item.level === 1 &&
        item.is_active !== false &&
        (String(item.slug ?? "").trim().toLowerCase() === normalized ||
          String(item.id ?? "").trim().toLowerCase() === normalized)
    ) ?? null;

  const builtInHref = matched
    ? resolveBuiltInStorefrontCategoryHref({
        level: 1,
        slug: matched.slug,
        name: matched.name,
      })
    : resolveBuiltInStorefrontCategoryHref({
        level: 1,
        slug: decoded,
        name: "",
      });

  return { decoded, category: matched, builtInHref };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const { decoded, category, builtInHref } = await resolveDynamicPrimaryCategory(slug);
  const title = category?.name?.trim() || decoded || "Catalog Category";
  const description =
    category?.description?.trim() ||
    `Browse ${title} digital products and instant services on Jianlian Shop.`;
  const path = builtInHref
    ? `/en${builtInHref}`
    : `/en/products/category/${encodeURIComponent(decoded)}`;

  return productCategoryMetadata({
    title,
    description,
    path,
  });
}

export default async function EnglishDynamicCategoryPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { decoded, category, builtInHref } = await resolveDynamicPrimaryCategory(slug);

  if (!decoded) {
    notFound();
  }

  if (builtInHref) {
    redirect(`/en${builtInHref}`);
  }

  return (
    <DynamicCategoryMallContent
      slug={category?.slug || decoded}
      initialTitle={category?.name || undefined}
    />
  );
}
