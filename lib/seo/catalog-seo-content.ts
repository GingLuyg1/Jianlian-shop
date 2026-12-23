import { toPublicProductSlug } from "@/lib/products/public-slug.mjs";

export type CoreCatalogKey =
  | "sim-cards"
  | "gift-cards"
  | "ai-membership"
  | "digital-accounts"
  | "all";

export type CatalogSeoLocale = "zh-CN" | "en";

export const HOME_SEO_TITLE_ZH =
  "海外数字商品与跨境服务平台 | 礼品卡 · AI 会员 · 国际 SIM 卡 · Apple ID | Jianlian Shop";

export const HOME_SEO_DESCRIPTION_ZH =
  "Jianlian Shop 海外数字商品与跨境服务平台，提供 Apple Gift Card、Google Play 礼品卡、Steam 充值卡、ChatGPT/Claude/Gemini AI 会员、国际 SIM 卡与海外话费 PIN、多地区 Apple ID，7×24h 自动发货并附中文指引。";

export const HOME_SEO_SUBTITLE_ZH =
  "Apple / Google Play / Steam 礼品卡 · ChatGPT / Claude / Gemini AI 会员 · 国际 SIM 卡与话费 PIN · 多地区 Apple ID，支持即时自动发货与中文指引";

export const HOME_SEO_TITLE_EN =
  "Apple & Steam Gift Cards, AI Plans, Global SIMs & Apple IDs | Jianlian Shop";

export const HOME_SEO_DESCRIPTION_EN =
  "Shop Apple, Google Play & Steam gift cards, ChatGPT/Claude/Gemini AI plans, international SIM cards & top-up PINs, and Apple IDs with 24/7 auto-delivery.";

export const HOME_SEO_SUBTITLE_EN =
  "Apple, Google Play & Steam Gift Cards · ChatGPT, Claude & Gemini AI Plans · International SIMs & Top-Up PINs · Multi-Region Apple IDs — 24/7 Instant Delivery";

const BILINGUAL_STOREFRONT_PREFIXES = [
  "/products/",
  "/api-docs",
  "/api-otp",
  "/temp-phone",
  "/tools",
  "/tutorials",
] as const;

export function localizeStorefrontHref(href: string, locale?: CatalogSeoLocale): string {
  if (locale !== "en") return href;
  if (!href.startsWith("/") || href.startsWith("/en/") || href === "/en") return href;
  const [rawPath, query] = href.split("?");
  if (rawPath === "/") {
    return query ? `/en?${query}` : "/en";
  }
  if (rawPath.startsWith("/products/category/") || rawPath === "/products/sms-code") {
    return href;
  }
  const hasEnRoute = BILINGUAL_STOREFRONT_PREFIXES.some(
    (prefix) => rawPath === prefix || rawPath.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`)
  );
  if (!hasEnRoute) return href;
  return `/en${href}`;
}

export type CategorySeoCopy = {
  path: string;
  enPath: string;
  queryParam?: "country" | "category";
  breadcrumbNameZh: string;
  breadcrumbNameEn: string;
  titleZh: string;
  descriptionZh: string;
  h1Zh: string;
  introZh?: string;
  titleEn: string;
  descriptionEn: string;
  h1En: string;
  introEn?: string;
};

export const CORE_CATEGORY_SEO_COPY: Record<CoreCatalogKey, CategorySeoCopy> = {
  "sim-cards": {
    path: "/products/sim-cards",
    enPath: "/en/products/sim-cards",
    queryParam: "country",
    breadcrumbNameZh: "国际 SIM 卡",
    breadcrumbNameEn: "International SIM Cards",
    titleZh: "国际 SIM 卡与海外话费充值卡（PIN 卡密）| 英国美国保号充值 - 简联 Jianlian",
    descriptionZh:
      "提供英国（Giffgaff、Vodafone、EE、Three、Lebara、Lyca Mobile）与美国（T-Mobile、AT&T、Verizon）等官方话费充值卡 PIN 卡密，以及香港、新西兰、西班牙、日本、新加坡等多国海外实体 SIM 卡服务，支持按国家筛选，支付后自动发放并附中文使用指引。",
    h1Zh: "SIM 卡服务：国际 SIM 卡与海外话费充值",
    titleEn:
      "International SIM Cards & Overseas Top-Up PINs | UK Giffgaff & US Carriers - Jianlian Shop",
    descriptionEn:
      "Official UK (Giffgaff, Vodafone, EE, Three, Lebara) & US (T-Mobile, AT&T, Verizon) top-up PINs plus international physical SIM cards with instant delivery.",
    h1En: "International SIM Cards & Overseas Mobile Top-Up PINs",
  },
  "gift-cards": {
    path: "/products/gift-cards",
    enPath: "/en/products/gift-cards",
    queryParam: "category",
    breadcrumbNameZh: "礼品卡 / 充值卡",
    breadcrumbNameEn: "Gift Cards & Top-Up PINs",
    titleZh:
      "海外礼品卡与官方充值卡 PIN 卡密 | Apple / Google Play / Steam / PSN 即时发卡 - 简联 Jianlian",
    descriptionZh:
      "提供 Apple Gift Card（美区/日区/港台等）、Google Play 礼品卡、Steam 充值卡及 PlayStation、Xbox、Nintendo、Roblox 等官方礼品卡 PIN 卡密，7×24h 即时自动发卡并附中文兑换指引。",
    h1Zh: "礼品卡与充值卡：Apple / Google Play / Steam 官方卡密",
    introZh:
      "涵盖美/日/港台 Apple Gift Card、Google Play、Steam、PlayStation、Xbox、Nintendo 与 Roblox 官方礼品卡 PIN 卡密，支付后自动发货并附中文兑换指引。",
    titleEn:
      "Apple, Google Play, Steam & PSN Gift Cards | Instant PINs - Jianlian Shop",
    descriptionEn:
      "Buy Apple Gift Cards (US/JP/HK/TW), Google Play, Steam, PlayStation, Xbox, Nintendo eShop & Roblox official PIN codes with 24/7 instant auto-delivery.",
    h1En: "Global Gift Cards: Apple, Google Play, Steam & Console PINs",
    introEn:
      "Official multi-region PIN codes for Apple Gift Card, Google Play, Steam, PlayStation, Xbox, Nintendo eShop, and Roblox with instant automated delivery.",
  },
  "ai-membership": {
    path: "/products/ai-membership",
    enPath: "/en/products/ai-membership",
    queryParam: "category",
    breadcrumbNameZh: "AI 会员充值",
    breadcrumbNameEn: "AI Memberships",
    titleZh:
      "ChatGPT Plus / Claude / Gemini AI 会员充值与独享账号 - 简联 Jianlian",
    descriptionZh:
      "提供 ChatGPT Plus / Pro、Claude Pro、Gemini Advanced、Midjourney、Cursor 与 Grok 等海外 AI 会员代充及独享账号服务，支持支付宝、微信与 USDT，支付后自动发货并附中文指引。",
    h1Zh: "AI 会员充值：ChatGPT / Claude / Gemini 代充与账号",
    introZh:
      "覆盖 ChatGPT Plus、Claude Pro、Gemini Advanced、Midjourney 与 Cursor 等海外 AI 会员代充及独享账号，无需海外银行卡，附中文使用指引。",
    titleEn:
      "AI Memberships & Subscriptions | ChatGPT Plus, Claude Pro, Gemini, Midjourney & Cursor - Jianlian Shop",
    descriptionEn:
      "Get ChatGPT Plus, Claude Pro, Gemini Advanced, Midjourney, Cursor & Grok AI memberships and accounts via Alipay, WeChat Pay or USDT with fast delivery.",
    h1En: "AI Memberships: ChatGPT Plus, Claude Pro, Gemini & Cursor",
    introEn:
      "Private AI accounts and official subscription top-ups for ChatGPT Plus, Claude Pro, Gemini Advanced, Midjourney, and Cursor with guided onboarding.",
  },
  "digital-accounts": {
    path: "/products/digital-accounts",
    enPath: "/en/products/digital-accounts",
    queryParam: "category",
    breadcrumbNameZh: "数字 / 社媒账号",
    breadcrumbNameEn: "Digital Accounts",
    titleZh:
      "海外数字账号与美区 Apple ID | 社媒、邮箱、开发与跨境电商合规账号 - 简联 Jianlian",
    descriptionZh:
      "提供美区/日区/港区 Apple ID、Gmail、Outlook、Steam、Telegram、Discord、GitHub 等海外社媒、邮箱、开发与跨境电商合规数字账号，独立纯净，7×24h 自动发卡并附中文指引。",
    h1Zh: "数字与社媒账号：美区 Apple ID 与海外合规账号",
    introZh:
      "精选美区/日区/港区 Apple ID 及海外社媒、邮箱、开发与跨境电商合规数字账号，独立纯净，支付后自动发货并附中文指引。",
    titleEn:
      "Verified Digital Accounts & US Apple IDs | Overseas Email, Social & Dev Accounts - Jianlian Shop",
    descriptionEn:
      "Shop dedicated US/JP/HK Apple IDs, Gmail, Outlook, Telegram, GitHub & cross-border compliant digital accounts with 24/7 automated instant delivery.",
    h1En: "Digital Accounts: US Apple ID, Overseas Email & Social Accounts",
    introEn:
      "Clean, dedicated US/JP/HK Apple IDs plus overseas email, social, developer, and cross-border digital accounts with instant automated delivery.",
  },
  all: {
    path: "/products/all",
    enPath: "/en/products/all",
    breadcrumbNameZh: "全部商品",
    breadcrumbNameEn: "All Products",
    titleZh:
      "全部在售海外数字商品目录 | 礼品卡 · AI 会员 · 国际 SIM 卡 · 数字账号 - 简联 Jianlian",
    descriptionZh:
      "浏览简联 Jianlian 全部在售海外数字商品总览：Apple/Google Play/Steam 礼品卡、ChatGPT/Claude/Gemini AI 会员、国际 SIM 卡与海外话费 PIN、美区 Apple ID 与数字账号，一站式自动发货目录。",
    h1Zh: "全部在售海外数字商品目录",
    introZh:
      "一站式自动发货目录 · 覆盖官方礼品卡、AI 会员、国际 SIM 卡与话费 PIN、海外数字账号，有库存与预约发货置顶",
    titleEn:
      "All Digital Products Catalog | Gift Cards, AI Memberships, Global SIMs & Accounts - Jianlian Shop",
    descriptionEn:
      "Browse all in-stock digital products: Apple/Google Play/Steam gift cards, ChatGPT/Claude/Gemini AI plans, global SIMs & top-up PINs, and Apple IDs.",
    h1En: "All Overseas Digital Products Catalog",
    introEn:
      "One-stop automated delivery catalog covering official gift cards, AI memberships, international SIM & top-up PINs, and verified digital accounts.",
  },
};

export function buildFilteredCategoryMetadataCopy(input: {
  catalogKey: Exclude<CoreCatalogKey, "all">;
  categoryName: string;
  locale: CatalogSeoLocale;
  translateText?: (text: string) => string;
}): { title: string; description: string } {
  const { catalogKey, categoryName, locale, translateText } = input;
  const displayName =
    locale === "en" && translateText ? translateText(categoryName) || categoryName : categoryName;

  if (locale === "en") {
    const suffixMap: Record<Exclude<CoreCatalogKey, "all">, string> = {
      "sim-cards": "International SIM & Mobile Top-Up",
      "gift-cards": "Official Gift Cards & Top-Up PINs",
      "ai-membership": "AI Membership & Account Service",
      "digital-accounts": "Verified Overseas Digital Accounts",
    };
    return {
      title: `${displayName} - ${suffixMap[catalogKey]} | Jianlian Shop`,
      description: `Browse ${displayName} under ${suffixMap[catalogKey]} on Jianlian Shop with transparent pricing, real-time stock, and automated instant delivery.`,
    };
  }

  if (catalogKey === "sim-cards") {
    return {
      title: `${displayName} - 国际 SIM 卡与海外话费充值 | 简联 Jianlian`,
      description: `提供${displayName}相关海外实体 SIM 卡与话费充值服务，支持中国大陆漫游收短信、透明售价与中文激活保号指引。`,
    };
  }
  if (catalogKey === "gift-cards") {
    const cleanName = displayName.replace(/\s*(?:官方)?(?:礼品卡|充值卡)\s*$/u, "").trim() || displayName;
    return {
      title: `${cleanName} 官方礼品卡与充值卡 PIN 卡密 | 简联 Jianlian`,
      description: `提供 ${cleanName} 官方礼品卡与充值卡 PIN 卡密，多区服多面额现货可选，支付后即时自动发卡并附中文兑换指引。`,
    };
  }
  if (catalogKey === "ai-membership") {
    return {
      title: `${displayName} - 海外 AI 会员代充与独享账号 | 简联 Jianlian`,
      description: `提供${displayName}海外 AI 会员代充与独享成品账号服务，支持支付宝、微信与 USDT，支付后自动发货并附中文使用指引。`,
    };
  }
  return {
    title: `${displayName} - 海外合规数字账号自动发货 | 简联 Jianlian`,
    description: `提供${displayName}相关海外独立纯净数字账号，规格与库存透明可见，支付后即时自动发卡并附中文使用指引。`,
  };
}

export type CollectionJsonLdProductItem = {
  slug: string;
  name: string;
  price: number;
  inStock: boolean;
  isPreorder?: boolean;
};

export function buildCategoryCollectionJsonLd(input: {
  catalogKey: CoreCatalogKey;
  siteUrl: string;
  siteName: string;
  canonicalPath: string;
  locale?: CatalogSeoLocale;
  activeCategoryName?: string | null;
  filterParamValue?: string | null;
  products: CollectionJsonLdProductItem[];
  currency?: "CNY" | "USD";
  translateText?: (text: string) => string;
}) {
  const {
    catalogKey,
    siteUrl,
    siteName,
    canonicalPath,
    locale = "zh-CN",
    activeCategoryName,
    filterParamValue,
    products,
    currency = locale === "en" ? "USD" : "CNY",
    translateText,
  } = input;
  const copy = CORE_CATEGORY_SEO_COPY[catalogKey];
  const isEn = locale === "en";
  const pathPrefix = isEn ? "/en" : "";
  const categoryBasePath = isEn ? copy.enPath : copy.path;
  const pageUrl = `${siteUrl}${canonicalPath.startsWith("/") ? canonicalPath : `/${canonicalPath}`}`;
  const categoryBaseUrl = `${siteUrl}${categoryBasePath}`;
  const isFilteredChild = Boolean(
    filterParamValue &&
      activeCategoryName &&
      pageUrl !== categoryBaseUrl &&
      !(catalogKey === "sim-cards" && /sim\s*卡服务/i.test(activeCategoryName))
  );
  const localizedChildName =
    isEn && activeCategoryName && translateText
      ? translateText(activeCategoryName) || activeCategoryName
      : activeCategoryName;

  const breadcrumbItems: Array<Record<string, unknown>> = [
    {
      "@type": "ListItem",
      position: 1,
      name: isEn ? "Home" : "首页",
      item: isEn ? `${siteUrl}/en` : siteUrl,
    },
    {
      "@type": "ListItem",
      position: 2,
      name: isEn ? copy.breadcrumbNameEn : copy.breadcrumbNameZh,
      item: categoryBaseUrl,
    },
  ];

  if (isFilteredChild && localizedChildName) {
    breadcrumbItems.push({
      "@type": "ListItem",
      position: 3,
      name: localizedChildName,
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
    const itemUrl = `${siteUrl}${pathPrefix}/products/${encodeURIComponent(publicSlug)}`;
    const displayName =
      isEn && translateText ? translateText(item.name) || item.name : item.name;
    const availability = item.isPreorder
      ? "https://schema.org/PreOrder"
      : item.inStock
        ? "https://schema.org/InStock"
        : "https://schema.org/OutOfStock";
    return {
      "@type": "ListItem",
      position: idx + 1,
      url: itemUrl,
      item: {
        "@type": "Product",
        name: displayName,
        url: itemUrl,
        offers: {
          "@type": "Offer",
          priceCurrency: currency,
          price: Number(item.price ?? 0).toFixed(2),
          availability,
        },
      },
    };
  });

  const collectionName =
    isFilteredChild && localizedChildName
      ? `${localizedChildName} - ${isEn ? copy.breadcrumbNameEn : copy.breadcrumbNameZh}`
      : isEn
        ? copy.h1En
        : copy.h1Zh;

  const collectionDescription = isEn ? copy.descriptionEn : copy.descriptionZh;

  const collectionPage: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: collectionName,
    description: collectionDescription,
    url: pageUrl,
    inLanguage: locale,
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
