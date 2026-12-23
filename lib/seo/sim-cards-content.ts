import { toPublicProductSlug } from "@/lib/products/public-slug.mjs";

export const SIM_CARDS_SEO_TITLE =
  "国际 SIM 卡与海外话费充值卡（PIN 卡密）| 英国美国保号充值 - 简联 Jianlian";

export const SIM_CARDS_SEO_DESCRIPTION =
  "提供英国（Giffgaff、Vodafone、EE、Three、Lebara、Lyca Mobile）与美国（T-Mobile、AT&T、Verizon）等官方话费充值卡 PIN 卡密，以及香港、新西兰、西班牙、日本、新加坡等多国海外实体 SIM 卡服务，支持按国家筛选，支付后自动发放并附中文使用指引。";

export const SIM_CARDS_SEO_H1 = "SIM 卡服务：国际 SIM 卡与海外话费充值";

export const SIM_CARDS_SEO_INTRO =
  "提供英国、美国等主流运营商官方话费充值卡（PIN 卡密）及多国海外实体 SIM 卡，点击左侧国家即可筛选，支付后自动发放并附中文使用指引。";

export const SIM_CARDS_SELECTION_GUIDE: ReadonlyArray<{ title: string; detail: string }> = [
  {
    title: "保号接码 vs 出行流量",
    detail: "长期注册海外账号与大陆漫游免费收短信优先选零月租/低保号门槛卡；出境上网优先看套餐流量与有效期。",
  },
  {
    title: "实体 SIM 卡 vs eSIM",
    detail: "实体三合一卡支持通用手机并由物流寄出；eSIM 需设备支持 eSIM 功能，免邮费并在下单后由平台按说明发码。",
  },
  {
    title: "话费 PIN 与空白 SIM 区别",
    detail: "话费充值卡（PIN 卡密）仅用于为已有海外号码充值续期；新开海外号码请点左侧国家选购空白/预付 SIM 卡。",
  },
  {
    title: "下单前核对运营商与币种",
    detail: "不同国家与运营商（如英国 Giffgaff/Vodafone/EE/Three/Lebara/Lyca 与美国 T-Mobile/AT&T/Verizon）及 GBP/USD 币种均不通用。",
  },
];

export const SIM_CARDS_SELECTION_GUIDE_EN: ReadonlyArray<{ title: string; detail: string }> = [
  {
    title: "Number Keeping vs. Travel Data",
    detail: "Pick low-cost / zero-monthly-fee SIMs for long-term SMS verification and roaming; choose data packs for short trips.",
  },
  {
    title: "Physical SIM vs. eSIM",
    detail: "Physical 3-in-1 SIM cards ship via courier and fit standard SIM trays; eSIM requires an eSIM-capable device and delivers digitally.",
  },
  {
    title: "Top-Up PIN vs. Blank SIM Card",
    detail: "Top-up PIN codes only recharge an existing carrier number; select a country on the left to buy a blank/prepaid SIM for a new number.",
  },
  {
    title: "Verify Carrier & Currency First",
    detail: "Carrier vouchers (UK Giffgaff/Vodafone/EE/Three/Lebara/Lyca, US T-Mobile/AT&T/Verizon) and currencies (GBP/USD) are not interchangeable.",
  },
];

export const SIM_CARDS_FAQ_ITEMS: ReadonlyArray<{ question: string; answer: string }> = [
  {
    question: "话费充值卡 PIN 与实体 SIM / eSIM 分别多久发货？",
    answer:
      "官方话费充值卡 PIN 在支付确认后系统秒级自动发卡至订单详情页与联系邮箱；实体 SIM 卡按商品详情页承诺时效（通常 48 小时内）安排物流寄出并同步运单号；eSIM 按商品说明由人工或系统发放激活码。",
  },
  {
    question: "英国、美国各运营商话费充值卡能否通用？",
    answer:
      "不能。英国不同运营商（如 Giffgaff、Vodafone、EE、Three、Lebara、Lyca Mobile）与美国不同运营商（如 T-Mobile、AT&T、Verizon）以及不同国家/币种的话费充值卡均不通用，请务必按号码归属运营商准确选购。",
  },
  {
    question: "话费充值卡 PIN 与空白实体 SIM 卡有什么区别？",
    answer:
      "话费充值卡 PIN 卡密仅用于为已有海外手机号充值话费余额、购买套餐或续期保号，不含新手机号；空白或预付实体 SIM 卡用于全新开卡并获取新的海外原生手机号码。",
  },
  {
    question: "国内插卡漫游收短信需要注意什么，为什么会扣费？",
    answer:
      "多数海外保号卡在中国大陆漫游接收短信免费，但插卡前务必先关闭手机「数据漫游」与该卡蜂窝移动数据，避免后台自动联网产生高额国际漫游流量扣费；具体保号周期请参考站内对应运营商教程。",
  },
  {
    question: "充值卡充不进去或卡片异常怎么处理，支持退换吗？",
    answer:
      "话费充值卡 PIN 属于一次性数字卡密，发放后不支持无理由退换；如遇无法充值，请先核对号码归属运营商、账户状态与官方兑换入口，切勿公开卡密，携带订单号与报错截图前往工单中心或联系在线客服核查，确属卡密本身问题将按规则换新或退款。",
  },
];

export const SIM_CARDS_FAQ_ITEMS_EN: ReadonlyArray<{ question: string; answer: string }> = [
  {
    question: "How fast are top-up PINs, physical SIMs, and eSIMs delivered?",
    answer:
      "Official carrier top-up PINs are auto-delivered instantly to your order page and email after payment. Physical SIM cards ship within the timeframe stated on the product page (typically within 48 hours) with tracking updates, while eSIM activation details follow the product page delivery schedule.",
  },
  {
    question: "Are UK or US carrier top-up PINs interchangeable across networks?",
    answer:
      "No. Top-up PINs are locked to a specific country, currency, and mobile network—for example UK Giffgaff, Vodafone, EE, Three, Lebara, Lyca Mobile and US T-Mobile, AT&T, Verizon cannot be used across different carriers.",
  },
  {
    question: "What is the difference between a top-up PIN and a blank SIM card?",
    answer:
      "A top-up PIN only adds credit or renews an existing overseas phone number and does not include a new number. A blank or prepaid physical SIM/eSIM is used to activate a brand-new overseas mobile number.",
  },
  {
    question: "How do I avoid unexpected roaming charges when receiving SMS?",
    answer:
      "Before inserting an international SIM for roaming SMS reception, turn off Data Roaming and mobile data for that SIM line so background apps do not trigger pay-as-you-go roaming data charges. Follow our carrier guides for periodic keep-alive rules.",
  },
  {
    question: "What if a top-up PIN fails to redeem, and are PINs refundable?",
    answer:
      "Top-up PINs are single-use digital vouchers and are non-refundable once delivered unless verified defective. Double-check your carrier, account status, and redemption portal first; if it still fails, keep your code private and submit your order number and error screenshot via our Ticket Center or live support.",
  },
];

export function buildSimCardsFaqPageJsonLd(locale: "zh-CN" | "en" = "zh-CN") {
  const items = locale === "en" ? SIM_CARDS_FAQ_ITEMS_EN : SIM_CARDS_FAQ_ITEMS;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    inLanguage: locale,
    mainEntity: items.map((faq) => ({
      "@type": "Question",
      name: faq.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: faq.answer,
      },
    })),
  };
}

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

  const faqPage = buildSimCardsFaqPageJsonLd("zh-CN");

  return [breadcrumbList, collectionPage, faqPage];
}
