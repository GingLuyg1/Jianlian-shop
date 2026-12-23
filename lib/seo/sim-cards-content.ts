export const SIM_CARDS_SEO_TITLE =
  "国际 SIM 卡与海外话费充值卡（PIN 卡密）| 英国美国保号充值 - 简联 Jianlian";

export const SIM_CARDS_SEO_DESCRIPTION =
  "提供英国（Giffgaff、Vodafone、EE、Three、Lebara、Lyca Mobile）与美国（T-Mobile、AT&T、Verizon）等官方话费充值卡 PIN 卡密，以及香港、新西兰、西班牙、日本、新加坡等多国海外实体 SIM 卡服务，支持按国家筛选，支付后自动发放并附中文使用指引。";

import { toPublicProductSlug } from "@/lib/products/public-slug.mjs";

export const SIM_CARDS_SEO_H1 = "SIM 卡服务：国际 SIM 卡与海外话费充值";

export const SIM_CARDS_SEO_INTRO =
  "提供英国、美国等主流运营商官方话费充值卡（PIN 卡密）及多国海外实体 SIM 卡，点击左侧国家即可筛选，支付后自动发放并附中文使用指引。";

export const SIM_CARDS_SELECTION_GUIDE: ReadonlyArray<{ title: string; detail: string }> = [
  {
    title: "已有海外号码续费",
    detail: "优先选择本页对应运营商的官方话费充值卡（PIN 卡密），付款后自助充值即可续期保号。",
  },
  {
    title: "无号码需新开卡",
    detail: "点击左侧对应国家（如英国、美国、香港、新西兰、西班牙、日本、新加坡等）选购实体 SIM 卡。",
  },
  {
    title: "下单前核对信息",
    detail: "请确认目标运营商、所属国家与充值币种（GBP / USD），避免跨运营商或跨地区误购。",
  },
];

export const SIM_CARDS_FAQ_ITEMS: ReadonlyArray<{ question: string; answer: string }> = [
  {
    question: "充值卡 PIN 付款后多久发货？",
    answer:
      "支付确认后系统自动发放官方 PIN 卡密至您的订单详情页与下单联系邮箱，并同步附带中文使用指引。",
  },
  {
    question: "英国各运营商充值卡能否通用？",
    answer:
      "不能。英国不同运营商（如 Giffgaff、Vodafone、EE、Three、Lebara、Lyca Mobile）及不同国家/币种的话费充值卡均不通用，请按号码所属运营商准确选购。",
  },
  {
    question: "PIN 卡密与空白 SIM 卡有什么区别？",
    answer:
      "话费充值卡 PIN 卡密仅用于为已有海外号码充值话费余额或续期保号；空白实体 SIM 卡用于全新开卡并获取新的海外原生手机号码。",
  },
  {
    question: "充值卡充不进去怎么办？",
    answer:
      "请先核对号码所属国家、运营商、账户状态与官方充值入口，切勿在公开场合透露完整卡密；确认无误仍无法入账时，请携带订单号与报错截图提交工单或联系在线客服排查。",
  },
  {
    question: "数字卡密是否支持无理由退换？",
    answer:
      "话费充值卡 PIN 属于一次性数字卡密商品，发放后通常不支持无理由退换；如经平台核实确属卡密本身有效性问题，将按售后规则为您换新或退款处理。",
  },
];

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
