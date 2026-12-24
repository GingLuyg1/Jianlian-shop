import { toPublicProductSlug } from "@/lib/products/public-slug.mjs";

export const SIM_CARDS_SEO_TITLE =
  "国际 SIM 卡与海外话费充值卡（PIN 卡密）| 英国美国保号充值 - 简联 Jianlian";

export const SIM_CARDS_SEO_DESCRIPTION =
  "提供英国（Giffgaff、Vodafone、EE、Three、Lebara、Lyca Mobile）与美国（T-Mobile、AT&T、Verizon）等官方话费充值卡 PIN 卡密，以及香港、新西兰、西班牙、日本、新加坡等多国海外实体 SIM 卡服务，支持按国家筛选，支付后自动发放并附中文使用指引。";

export const SIM_CARDS_SEO_H1 = "SIM 卡服务";

export type SimCardsJsonLdProductItem = {
  slug: string;
  name: string;
  price: number;
  inStock: boolean;
  isPreorder?: boolean;
};

export function buildSimCardsJsonLd(input: {
  siteUrl: string;
  siteName: string;
  canonicalPath: string;
  activeCategoryName?: string | null;
  countrySlug?: string | null;
  products: SimCardsJsonLdProductItem[];
}) {
  const { siteUrl, siteName, canonicalPath, activeCategoryName, countrySlug, products } = input;
  const pageUrl = `${siteUrl}${canonicalPath.startsWith("/") ? canonicalPath : `/${canonicalPath}`}`;
  const categoryBaseUrl = `${siteUrl}/products/sim-cards`;
  const isFilteredCountry = Boolean(
    countrySlug &&
      activeCategoryName &&
      pageUrl !== categoryBaseUrl &&
      !/sim\s*卡服务/i.test(activeCategoryName)
  );

  const breadcrumbItems: Array<Record<string, unknown>> = [
    {
      "@type": "ListItem",
      position: 1,
      name: "首页",
      item: siteUrl,
    },
    {
      "@type": "ListItem",
      position: 2,
      name: "国际 SIM 卡",
      item: `${siteUrl}/products/sim-cards`,
    },
  ];
  if (isFilteredCountry && activeCategoryName) {
    breadcrumbItems.push({
      "@type": "ListItem",
      position: 3,
      name: activeCategoryName,
      item: pageUrl,
    });
  }

  const breadcrumbList = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: breadcrumbItems,
  };

  const itemListElements = products.slice(0, 100).map((item, idx) => {
    const publicSlug = toPublicProductSlug(item.slug) || item.slug;
    const availability = item.isPreorder
      ? "https://schema.org/PreOrder"
      : item.inStock
        ? "https://schema.org/InStock"
        : "https://schema.org/OutOfStock";
    return {
      "@type": "ListItem",
      position: idx + 1,
      url: `${siteUrl}/products/${encodeURIComponent(publicSlug)}`,
      item: {
        "@type": "Product",
        name: item.name,
        url: `${siteUrl}/products/${encodeURIComponent(publicSlug)}`,
        offers: {
          "@type": "Offer",
          priceCurrency: "CNY",
          price: Number(item.price ?? 0).toFixed(2),
          availability,
        },
      },
    };
  });

  const collectionPage: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: isFilteredCountry && activeCategoryName ? `${activeCategoryName} - 国际 SIM 卡` : SIM_CARDS_SEO_H1,
    description: SIM_CARDS_SEO_DESCRIPTION,
    url: pageUrl,
    isPartOf: {
      "@type": "WebSite",
      name: siteName,
      url: siteUrl,
    },
    ...(itemListElements.length > 0
      ? {
          mainEntity: {
            "@type": "ItemList",
            numberOfItems: itemListElements.length,
            itemListElement: itemListElements,
          },
        }
      : {}),
  };

  return [breadcrumbList, collectionPage];
}
