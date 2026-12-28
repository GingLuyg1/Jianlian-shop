import type { MetadataRoute } from "next";

import { listSeoCategories, listSeoProductSitemapEntries, SITE_URL } from "@/lib/seo";
import { SEO_TUTORIAL_GUIDES } from "@/lib/seo-tutorials";
import { resolveBuiltInStorefrontCategoryHref } from "@/lib/catalog/visible-storefront-category-routes";
import {
  buildEffectiveCategoryVisibility,
  filterEffectivelyVisibleProducts,
} from "@/lib/catalog/effective-category-visibility.mjs";
import { toPublicProductSlug } from "@/lib/products/public-slug.mjs";

export const dynamic = "force-dynamic";

const staticRoutes: Array<{
  path: string;
  enPath?: string;
  changeFrequency: "daily" | "weekly";
  priority: number;
}> = [
  { path: "/", enPath: "/en", changeFrequency: "daily", priority: 1 },
  { path: "/products/all", enPath: "/en/products/all", changeFrequency: "daily", priority: 0.9 },
  { path: "/products/digital-accounts", enPath: "/en/products/digital-accounts", changeFrequency: "daily", priority: 0.9 },
  { path: "/products/ai-membership", enPath: "/en/products/ai-membership", changeFrequency: "daily", priority: 0.9 },
  { path: "/products/gift-cards", enPath: "/en/products/gift-cards", changeFrequency: "daily", priority: 0.85 },
  { path: "/products/sim-cards", enPath: "/en/products/sim-cards", changeFrequency: "weekly", priority: 0.8 },
  { path: "/products/esim", enPath: "/en/products/esim", changeFrequency: "daily", priority: 0.85 },
  { path: "/products/account-recharge", enPath: "/en/products/account-recharge", changeFrequency: "weekly", priority: 0.75 },
  { path: "/temp-phone", enPath: "/en/temp-phone", changeFrequency: "daily", priority: 0.85 },
  { path: "/api-otp", enPath: "/en/api-otp", changeFrequency: "daily", priority: 0.85 },
  { path: "/api-docs", enPath: "/en/api-docs", changeFrequency: "weekly", priority: 0.7 },
  { path: "/tools", enPath: "/en/tools", changeFrequency: "weekly", priority: 0.85 },
  { path: "/tutorials", enPath: "/en/tutorials", changeFrequency: "weekly", priority: 0.85 },
  { path: "/terms", changeFrequency: "weekly", priority: 0.4 },
  { path: "/refund", changeFrequency: "weekly", priority: 0.4 },
  { path: "/privacy", changeFrequency: "weekly", priority: 0.4 },
];

function buildAlternates(zhUrl: string, enUrl: string) {
  return {
    languages: {
      "zh-CN": zhUrl,
      en: enUrl,
    },
  };
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [products, categories] = await Promise.all([
    listSeoProductSitemapEntries().catch(() => []),
    listSeoCategories().catch(() => []),
  ]);

  // Walk full ancestor chain via shared visibility rules so disabled/retired roots
  // or subcategories always fail closed and never leak 404 product URLs into sitemap.xml.
  const categoryVisibility = buildEffectiveCategoryVisibility(categories);
  const activeCategoryIds = new Set<string>(
    categories.filter((c) => categoryVisibility.get(c.id) === true).map((c) => c.id)
  );
  const visibleProducts = filterEffectivelyVisibleProducts(
    products.map((product) => ({ ...product, status: "active" })),
    categories,
    ["active"]
  );

  const latestProductDate = products[0]?.updated_at
    ? new Date(products[0].updated_at)
    : new Date();

  const routes: MetadataRoute.Sitemap = [];
  const seenUrls = new Set<string>();

  const pushUnique = (entry: MetadataRoute.Sitemap[number]) => {
    if (seenUrls.has(entry.url)) return;
    seenUrls.add(entry.url);
    routes.push(entry);
  };

  const disabledBuiltInPaths = new Set<string>();
  for (const cat of categories) {
    if (cat.level !== 1 && cat.parent_id) continue;
    if (categoryVisibility.get(cat.id) !== false) continue;
    const builtInHref = resolveBuiltInStorefrontCategoryHref({
      level: 1,
      slug: cat.slug,
      name: cat.name,
    });
    if (builtInHref) disabledBuiltInPaths.add(builtInHref);
  }

  for (const item of staticRoutes) {
    if (disabledBuiltInPaths.has(item.path)) continue;
    const zhUrl = `${SITE_URL}${item.path}`;
    if (item.enPath) {
      const enUrl = `${SITE_URL}${item.enPath}`;
      const alternates = buildAlternates(zhUrl, enUrl);
      pushUnique({
        url: zhUrl,
        lastModified: latestProductDate,
        changeFrequency: item.changeFrequency,
        priority: item.priority,
        alternates,
      });
      pushUnique({
        url: enUrl,
        lastModified: latestProductDate,
        changeFrequency: item.changeFrequency,
        priority: Math.max(0.5, Number((item.priority - 0.05).toFixed(2))),
        alternates,
      });
    } else {
      pushUnique({
        url: zhUrl,
        lastModified: latestProductDate,
        changeFrequency: item.changeFrequency,
        priority: item.priority,
      });
    }
  }

  // Standalone bilingual SSR tutorial landing pages (high-intent organic search magnets)
  for (const guide of SEO_TUTORIAL_GUIDES) {
    const zhUrl = `${SITE_URL}/tutorials/${encodeURIComponent(guide.slug)}`;
    const enUrl = `${SITE_URL}/en/tutorials/${encodeURIComponent(guide.slug)}`;
    const alternates = buildAlternates(zhUrl, enUrl);
    const updated = new Date(guide.updatedAt);
    pushUnique({
      url: zhUrl,
      lastModified: updated,
      changeFrequency: "weekly",
      priority: 0.85,
      alternates,
    });
    pushUnique({
      url: enUrl,
      lastModified: updated,
      changeFrequency: "weekly",
      priority: 0.8,
      alternates,
    });
  }

  for (const category of categories) {
    if (category.level !== 1 || !activeCategoryIds.has(category.id) || !category.slug) continue;
    const builtInHref = resolveBuiltInStorefrontCategoryHref({
      level: 1,
      slug: category.slug,
      name: category.name ?? "",
    });
    if (builtInHref) continue;
    pushUnique({
      url: `${SITE_URL}/products/category/${encodeURIComponent(category.slug)}`,
      lastModified: latestProductDate,
      changeFrequency: "weekly",
      priority: 0.8,
    });
  }

  for (const product of visibleProducts) {
    const slug = toPublicProductSlug(product.slug) || product.id;
    if (!slug) continue;
    const encodedSlug = encodeURIComponent(slug);
    const zhUrl = `${SITE_URL}/products/${encodedSlug}`;
    const enUrl = `${SITE_URL}/en/products/${encodedSlug}`;
    const alternates = buildAlternates(zhUrl, enUrl);
    const lastModified = product.updated_at ? new Date(product.updated_at) : latestProductDate;

    pushUnique({
      url: zhUrl,
      lastModified,
      changeFrequency: "weekly",
      priority: 0.7,
      alternates,
    });
    pushUnique({
      url: enUrl,
      lastModified,
      changeFrequency: "weekly",
      priority: 0.65,
      alternates,
    });
  }

  return routes;
}
