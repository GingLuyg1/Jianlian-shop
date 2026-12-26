import { resolveCheckoutCategory, resolveRechargeProductFamily } from "@/lib/products/checkout-navigation";
import { getPublicDeliveryLabel, getPublicStockDisplay, isPreorderDeliveryMode } from "@/lib/products/delivery-and-stock";
import {
  isAirMobileDetailProduct,
  isEncMobileDetailProduct,
  isEuropeanSimDetailProduct,
  isGiffgaffSimDetailProduct,
  isHahaSimDetailProduct,
  isLucky2DetailProduct,
  isMovistarSimDetailProduct,
  isOrangeSimDetailProduct,
  isPhysicalSimDetailCandidate,
  isRakutenMobileDetailProduct,
  isTMobileDetailProduct,
  isTopupOrPinCardDetailProduct,
  isTravelEsimDetailProduct,
  isUltraMobileDetailProduct,
  isVodafoneSimDetailProduct,
} from "@/lib/products/detail-matchers";
import { resolveProductBrandImageUrl } from "@/lib/products/sim-brand-presentation";
import { resolveProductImageSrc } from "@/components/products/product-ui";
import {
  computeProductSalesCount,
  type PublicProductRow,
} from "@/lib/supabase/public-catalog";
import {
  ACTIVE_PAYMENT_METHOD_OPTIONS,
  type PaymentMethodCode,
} from "@/lib/payments/payment-methods";
import type { Product } from "@/lib/types";

export type AppliedCoupon = {
  code: string;
  name: string;
  appliedDiscount: number;
  finalAmount: number;
};

export const PRICE_LABELS: Record<string, string> = {
  "gift-apple-us": "¥14.84-¥742.00",
  "gift-giffgaff-topup": "¥107.80-¥215.60",
};

export type SkuOption = {
  id: string;
  code?: string | null;
  label: string;
  rmb: number;
  stock?: number;
  status?: string;
  isDatabaseSku?: boolean;
  isCompatibilityPlaceholder?: boolean;
  isPreorder?: boolean;
};

export type LegalDocument = {
  id: string;
  document_type: string;
  version: string;
  title: string;
  content: string;
  content_hash: string;
};

export type BalanceLoadStatus = "loading" | "ready" | "error";

export type PendingBalanceOrder = {
  orderNo: string;
  requestId: string;
  customerEmail: string | null;
  skuId: string | null;
  quantity?: number | null;
  couponCode?: string | null;
  appliedCoupon?: AppliedCoupon | null;
  addonIds?: string[];
};

export function createCheckoutClientRequestId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `checkout-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export const REQUIRED_AGREEMENT_TYPES = ["terms_of_service", "refund_policy", "digital_delivery_policy", "purchase_notice"];
export const ORDER_ENABLED_PAYMENT_METHODS = new Set<PaymentMethodCode>(["balance", "usdt_bep20", "usdt_trc20", "alipay", "alipay_invoice", "wechat_pay"]);
export const CHECKOUT_PAYMENT_OPTIONS = [...ACTIVE_PAYMENT_METHOD_OPTIONS]
  .sort((a, b) => Number(a.code === "usdt_trc20") - Number(b.code === "usdt_trc20"));
export const AGREEMENT_LABELS: Record<string, string> = {
  terms_of_service: "用户协议",
  refund_policy: "退款政策",
  digital_delivery_policy: "数字商品交付规则",
  purchase_notice: "商品购买须知",
};

export const SKU_OPTIONS_BY_PRODUCT_ID: Record<string, SkuOption[]> = {
  "gift-apple-us": [2, 3, 4, 5, 10, 15, 20, 25, 50, 100].map((usd) => ({
    id: `${usd}-usd`,
    code: `${usd}-usd`,
    label: `${usd} USD`,
    rmb: usd * 7 * 1.06,
  })),
  "gift-giffgaff-topup": [
    { id: "10-gbp", code: "10-gbp", label: "10英镑", rmb: 14 * 7 * 1.1 },
    { id: "15-gbp", code: "15-gbp", label: "15英镑", rmb: 21 * 7 * 1.1 },
    { id: "20-gbp", code: "20-gbp", label: "20英镑", rmb: 28 * 7 * 1.1 },
  ],
};

export const GPT_RECHARGE_PRODUCT_ID = "ai-gpt-cdk-tr-plus-1m";
export const GROK_RECHARGE_PRODUCT_ID = "ai-grok-cdk-in-super-1m";
export const GIFFGAFF_TOPUP_PRODUCT_ID = "gift-giffgaff-topup";

export type ProductMatchTarget = {
  id?: string;
  name?: string;
  slug?: string | null;
  category?: string | null;
  metadata?: Record<string, unknown> | null;
};

export function isTopupOrPinCardProduct(product: ProductMatchTarget) {
  return isTopupOrPinCardDetailProduct(product);
}

export function isPhysicalSimCardProduct(product: ProductMatchTarget) {
  return isPhysicalSimDetailCandidate(product);
}

export function isGiffgaffSimProduct(product: ProductMatchTarget) {
  return isGiffgaffSimDetailProduct(product);
}

export function isHahaSimProduct(product: ProductMatchTarget) {
  return isHahaSimDetailProduct(product);
}

export function isTMobileProduct(product: ProductMatchTarget) {
  return isTMobileDetailProduct(product);
}

export function isUltraMobileProduct(product: ProductMatchTarget) {
  return isUltraMobileDetailProduct(product);
}

export function isLucky2Product(product: ProductMatchTarget) {
  return isLucky2DetailProduct(product);
}

export function isAirMobileProduct(product: ProductMatchTarget) {
  return isAirMobileDetailProduct(product);
}

export function isEncMobileProduct(product: ProductMatchTarget) {
  return isEncMobileDetailProduct(product);
}

export function isOrangeSimProduct(product: ProductMatchTarget) {
  return isOrangeSimDetailProduct(product);
}

export function isVodafoneSimProduct(product: ProductMatchTarget) {
  return isVodafoneSimDetailProduct(product);
}

export function isMovistarSimProduct(product: ProductMatchTarget) {
  return isMovistarSimDetailProduct(product);
}

export function isEuropeanSimProduct(product: ProductMatchTarget) {
  return isEuropeanSimDetailProduct(product);
}

export function isRakutenMobileProduct(product: ProductMatchTarget) {
  return isRakutenMobileDetailProduct(product);
}
export const CLAUDE_RECHARGE_PRODUCT_IDS = [
  "ai-claude-cdk-ng-pro-1m",
  "ai-claude-cdk-ng-max-5x-1m",
  "ai-claude-cdk-ng-max-20x-1m",
];
export const GEMINI_RECHARGE_PRODUCT_IDS = [
  "ai-gemini-google-one-pro-pixel",
  "ai-gemini-google-one-pro-pixel-1y",
];

export function mapCheckoutProduct(row: PublicProductRow): Product {
  const stock = Number(row.stock ?? 0);
  const explicitSales = Number(
    row.sales_count ??
    row.metadata?.sales_count ??
    row.metadata?.sales_boost ??
    row.metadata?.salesCount ??
    0
  );
  const salesCount = computeProductSalesCount({
    id: row.id,
    slug: row.slug,
    name: row.name,
    price: Number(row.price ?? 0),
    explicitSales: explicitSales > 0 ? explicitSales : null,
  });

  return {
    id: row.slug || row.id,
    slug: row.slug,
    name: row.name,
    category: resolveCheckoutCategory(row),
    categoryLabel: "商品详情",
    description: row.short_description ?? row.description ?? "",
    price: Number(row.price ?? 0),
    image: row.image_url || undefined,
    imageUrl: row.image_url,
    originalPrice: row.original_price,
    stock,
    sortOrder: row.sort_order,
    metadata: {
      ...(row.metadata ?? {}),
      ...(row.category_id ? { categoryId: row.category_id } : {}),
      salesCount,
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    currency: "CNY",
    stockStatus: (() => {
      const sd = getPublicStockDisplay(stock, { deliveryType: row.delivery_type, metadata: row.metadata });
      return sd.code === "out" ? "out-of-stock" : sd.code === "tight" ? "low-stock" : "in-stock";
    })(),
    stockLabel: getPublicStockDisplay(stock, { deliveryType: row.delivery_type, metadata: row.metadata }).label,
    processingTime: isPreorderDeliveryMode(row.delivery_type, row.metadata)
      ? "预约发货"
      : row.delivery_type === "automatic"
        ? "自动发货"
        : "联系客服确认",
    deliveryMethod:
      row.delivery_type === "shipping"
        ? "physical"
        : row.delivery_type === "manual"
          ? "hybrid"
          : "digital",
    deliveryLabel: getPublicDeliveryLabel(row.delivery_type, row.metadata),
    productType: row.delivery_type === "shipping" ? "physical" : "digital",
    listingStatus: "active",
    detail: row.description ?? row.short_description ?? "",
  };
}

export function isValidContactPhone(value: string) {
  const normalized = value.trim();
  const digitCount = normalized.replace(/\D/g, "").length;
  return (
    normalized.length <= 30 &&
    digitCount >= 6 &&
    digitCount <= 20 &&
    /^\+?[0-9][0-9()\s-]*$/.test(normalized)
  );
}

export function getProductImage(product: Product) {
  const customImg = product.image || (product as any).imageUrl || (product as any).image_url;
  const brandImg = resolveProductBrandImageUrl(
    typeof customImg === "string" ? customImg.trim() : null,
    product
  );
  if (brandImg) {
    return resolveProductImageSrc(brandImg, product);
  }
  const name = product.name.toLowerCase();
  const slugLower = String(product.slug ?? product.id ?? "").toLowerCase();
  if (isTravelEsimDetailProduct(product)) {
    return "/assets/travel-esim-card.svg";
  }
  const isGiftCardOpenAi =
    (product.category === "gift-cards" || slugLower.startsWith("bitrefill-openai") || slugLower.startsWith("openai-gift")) &&
    (name.includes("openai") || name.includes("chatgpt") || slugLower.includes("openai"));
  if (isGiftCardOpenAi) {
    return "/assets/giftcard-openai.svg";
  }
  if (
    product.id === GPT_RECHARGE_PRODUCT_ID ||
    product.id === "ai-001" ||
    name.includes("chatgpt")
  ) {
    return "/assets/ai-chatgpt-icon.jpg";
  }
  if (CLAUDE_RECHARGE_PRODUCT_IDS.includes(product.id) || name.includes("claude")) {
    return "/assets/ai-claude-icon.jpg";
  }
  if (GEMINI_RECHARGE_PRODUCT_IDS.includes(product.id) || name.includes("gemini")) {
    return "/assets/ai-gemini-icon.jpg";
  }
  if (product.id === GROK_RECHARGE_PRODUCT_ID || name.includes("grok")) {
    return "/assets/ai-grok-icon.jpg";
  }
  if (name.includes("giffgaff")) return "/assets/giffgaff-icon.svg";
  if (product.id.startsWith("dig-apple-id-")) return "/assets/digital-apple-id.svg";
  if (product.id.startsWith("dig-steam-") || name.includes("steam")) {
    return "/assets/digital-steam.svg";
  }
  if (product.id.startsWith("dig-gmail-") || name.includes("gmail")) {
    return "/assets/digital-gmail.svg";
  }
  if (product.id.startsWith("dig-outlook-") || name.includes("outlook")) {
    return "/assets/digital-outlook.svg";
  }
  if (product.id.startsWith("dig-telegram-") || name.includes("telegram")) {
    return "/assets/digital-telegram.svg";
  }
  if (product.id.startsWith("dig-whatsapp-") || name.includes("whatsapp")) {
    return "/assets/digital-whatsapp.svg";
  }
  if (product.id.startsWith("dig-tiktok-") || name.includes("tiktok")) {
    return "/assets/digital-tiktok.svg";
  }
  if (product.id.startsWith("dig-x-") || name === "x") return "/assets/digital-x.svg";
  if (product.id.startsWith("dig-instagram-") || name.includes("instagram")) {
    return "/assets/digital-instagram.svg";
  }
  if (product.id.startsWith("dig-facebook-") || name.includes("facebook")) {
    return "/assets/digital-facebook.svg";
  }
  if (product.id.startsWith("dig-youtube-") || name.includes("youtube")) {
    return "/assets/digital-youtube.svg";
  }
  if (product.id.startsWith("dig-twitch-") || name.includes("twitch")) {
    return "/assets/digital-twitch.svg";
  }
  if (name.includes("playstation") || name.includes("psn")) return "/assets/giftcard-playstation.svg";
  if (name.includes("xbox") || name.includes("game pass")) return "/assets/giftcard-xbox.svg";
  if (name.includes("nintendo") || name.includes("任天堂")) return "/assets/giftcard-nintendo.svg";
  if (name.includes("amazon") || name.includes("亚马逊")) return "/assets/giftcard-amazon.svg";
  if (name.includes("airbnb") || name.includes("爱彼迎")) return "/assets/giftcard-airbnb.svg";
  if (name.includes("minecraft") || name.includes("我的世界")) return "/assets/giftcard-minecraft.svg";
  if (name.includes("blizzard") || name.includes("战网") || name.includes("暴雪")) return "/assets/giftcard-blizzard.svg";
  if (name.includes("google play")) return "/assets/giftcard-google-play-v2.png";
  if (name.includes("netflix") || name.includes("奈飞")) return "/assets/giftcard-netflix-v2.png";
  if (name.includes("roblox") || name.includes("罗布乐思") || slugLower.includes("roblox")) return "/assets/giftcard-roblox.svg";
  if (name.includes("valorant") || name.includes("无畏契约") || name.includes("瓦罗兰特") || name.includes("拳头") || slugLower.includes("valorant") || slugLower.includes("riot")) return "/assets/giftcard-valorant.svg";
  if (/\buber\b|uber\s*eats|优步/.test(name) || slugLower.startsWith("uber") || slugLower.includes("-uber")) return "/assets/giftcard-uber.svg";
  if (name.includes("doordash") || name.includes("多达") || slugLower.includes("doordash")) return "/assets/giftcard-doordash.svg";
  if (name.includes("walmart") || name.includes("沃尔玛") || slugLower.includes("walmart")) return "/assets/giftcard-walmart.svg";
  if (name.includes("shopee") || name.includes("虾皮") || slugLower.includes("shopee")) return "/assets/giftcard-shopee.svg";
  if (name.includes("nordvpn") || name.includes("nord vpn") || slugLower.includes("nordvpn")) return "/assets/giftcard-nordvpn.svg";
  if (name.includes("flightgift") || name.includes("flight gift") || slugLower.includes("flightgift")) return "/assets/giftcard-flightgift.svg";
  if (name.includes("discord") || slugLower.includes("discord")) return "/assets/digital-discord.png";
  if (product.category === "gift-cards") {
    if (name.includes("apple") || name.includes("苹果") || name.includes("itunes") || name.includes("app store") || slugLower.includes("apple") || slugLower.includes("itunes")) {
      return "/assets/apple-gift-card-icon.jpg";
    }
    return "/assets/jianlian-brand-logo-v2.png";
  }
  if (name.includes("telekom") || slugLower.includes("telekom")) return "/assets/carriers/telekom.svg";
  if (/(?:^|[\s_-])o2(?:$|[\s_-])/.test(`${name} ${slugLower}`)) return "/assets/carriers/o2.svg";
  if (name.includes("amaysim") || slugLower.includes("amaysim")) return "/assets/carriers/amaysim.svg";
  if (name.includes("kena") || slugLower.includes("kena")) return "/assets/carriers/kena-mobile.webp";
  if (name.includes("ultra") && name.includes("橙卡")) return "/assets/carriers/ultra-mobile-orange.webp";
  if (name.includes("ultra")) return "/assets/ultra-mobile-icon.svg";
  if (name.includes("z&m")) return "/assets/carriers/zm-mobile.webp";
  if (name.includes("lebara")) return "/assets/carriers/lebara.webp";
  if (name.includes("ctexcel")) return "/assets/carriers/ctexcel.webp";
  if (name.includes("lyca")) return "/assets/carriers/lycamobile.webp";
  if (name.includes("boom")) return "/assets/carriers/boom-mobile.webp";
  if (name.includes("redpocket") || name.includes("red pocket") || name.includes("红包卡")) return "/assets/carriers/red-pocket.webp";
  if (name.includes("mint")) return "/assets/carriers/mint-mobile.webp";
  if (name.includes("quetal")) return "/assets/carriers/quetal-movil.webp";
  if (name.includes("白t")) return "/assets/carriers/t-mobile-white.webp";
  if (name.includes("verizon")) return "/assets/carriers/verizon.webp";
  if (name.includes("top-x") || name.includes("topsim")) return "/assets/carriers/topsim.webp";
  if (name.includes("nck")) return "/assets/carriers/nck.webp";
  if (name.includes("红白")) return "/assets/carriers/usa-red-white.webp";
  if (name.includes("原生住宅ip")) return "/assets/carriers/usa-sim.webp";
  if (name.includes("one nz") || name.includes("onenz") || product.id === "sim-nz-001") return "/assets/one-nz-card.png";
  return null;
}

export function getPriceLabel(product: Product, selectedSku?: SkuOption) {
  if (selectedSku) {
    return `¥${selectedSku.rmb.toFixed(2)}`;
  }

  return PRICE_LABELS[product.id] ?? `¥${product.price.toFixed(2)}`;
}

export function getProductListHref(product: Product) {
  if (product.category === "gift-cards") {
    const category = product.id === "gift-giffgaff-topup" ? "giffgaff" : "apple";
    return `/products/gift-cards?category=${category}`;
  }
  if (product.category === "ai-membership") {
    const family = resolveRechargeProductFamily(product);
    return family === "other" ? "/products/ai-membership" : `/products/ai-membership?category=${family}`;
  }
  if (product.category === "sms-code") {
    return "/products/all";
  }
  if (product.category === "sim-cards") return "/products/sim-cards";
  return `/products/${product.category}`;
}

export function getSmsCountryByProductId(productId: string) {
  return productId.replace("sms-code-", "") || "us";
}

export function getAiCategoryByProductId(productId: string) {
  if (productId.includes("claude")) return "claude";
  if (productId.includes("gemini")) return "gemini";
  if (productId.includes("grok")) return "grok";
  return "chatgpt";
}
