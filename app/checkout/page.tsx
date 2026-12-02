"use client";

import {
  type ComponentType,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  Suspense,
} from "react";
import dynamic from "next/dynamic";
import { createPortal } from "react-dom";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { resolveCheckoutCategory, resolveRechargeProductFamily, safeProductReturnTo } from "@/lib/products/checkout-navigation";
import { getPublicDeliveryLabel, getPublicStockDisplay, isPreorderDeliveryMode } from "@/lib/products/delivery-and-stock";
import { findCheckoutSkuOption, mergeCheckoutSkuOptions } from "@/lib/products/checkout-sku-options.mjs";
import { resolveProductImageSrc } from "@/components/products/product-ui";
import { usePublicAuthProfile } from "@/components/auth/AuthProfileProvider";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { createSafeUuid, safeSessionStorageGet, safeSessionStorageRemove, safeSessionStorageSet } from "@/lib/browser/safe-storage";
import { pushModalDocumentTitle, setRouteDocumentTitle } from "@/lib/navigation/document-title";
import { fetchWithTimeout } from "@/lib/network/fetch-with-timeout";
import { fetchCurrentLegalDocuments } from "@/lib/legal/client-legal-cache";
import ChatGptRechargeMethodComparison from "@/components/products/ChatGptRechargeMethodComparison";
import MuseInviteCodeInput from "@/components/checkout/MuseInviteCodeInput";
import { isMuseInviteBoostProduct } from "@/components/products/details/MuseProductDetails";
import TurnstileWidget from "@/components/security/TurnstileWidget";
import {
  expectedSiteFeeRateForChannel,
  isOnlineCnyGrossOverLimit,
  isOnlineFiatChannel,
} from "@/lib/payments/online-payment-policy.mjs";

const resolvedDetailModules = new Map<string, ComponentType<any>>();

function wrapPreloadableDetail<P extends object>(
  key: string,
  loader: () => Promise<{ default: ComponentType<P> }>,
  DynamicComp: ComponentType<P>
) {
  const preload = () =>
    resolvedDetailModules.has(key)
      ? Promise.resolve()
      : loader()
          .then((mod) => {
            resolvedDetailModules.set(key, mod.default);
          })
          .catch(() => undefined);
  function DetailRenderer(props: P) {
    const SyncComp = resolvedDetailModules.get(key) as ComponentType<P> | undefined;
    if (SyncComp) return <SyncComp {...props} />;
    return <DynamicComp {...props} />;
  }
  return Object.assign(DetailRenderer, { preload });
}

const AirMobileProductDetails = wrapPreloadableDetail(
  "air-mobile",
  () => import("@/components/products/details/AirMobileProductDetails"),
  dynamic(() => import("@/components/products/details/AirMobileProductDetails"))
);
const EncMobileProductDetails = wrapPreloadableDetail(
  "enc-mobile",
  () => import("@/components/products/details/EncMobileProductDetails"),
  dynamic(() => import("@/components/products/details/EncMobileProductDetails"))
);
const EuropeanSimProductDetails = wrapPreloadableDetail(
  "european-sim",
  () => import("@/components/products/details/EuropeanSimProductDetails"),
  dynamic(() => import("@/components/products/details/EuropeanSimProductDetails"))
);
const OrangeSimProductDetails = wrapPreloadableDetail(
  "orange-sim",
  () => import("@/components/products/details/OrangeSimProductDetails"),
  dynamic(() => import("@/components/products/details/OrangeSimProductDetails"))
);
const VodafoneSimProductDetails = wrapPreloadableDetail(
  "vodafone-sim",
  () => import("@/components/products/details/VodafoneSimProductDetails"),
  dynamic(() => import("@/components/products/details/VodafoneSimProductDetails"))
);
const MovistarSimProductDetails = wrapPreloadableDetail(
  "movistar-sim",
  () => import("@/components/products/details/MovistarSimProductDetails"),
  dynamic(() => import("@/components/products/details/MovistarSimProductDetails"))
);
const GiffgaffSimProductDetails = wrapPreloadableDetail(
  "giffgaff-sim",
  () => import("@/components/products/details/GiffgaffSimProductDetails"),
  dynamic(() => import("@/components/products/details/GiffgaffSimProductDetails"))
);
const MuseProductDetails = wrapPreloadableDetail(
  "muse-product",
  () => import("@/components/products/details/MuseProductDetails"),
  dynamic(() => import("@/components/products/details/MuseProductDetails"))
);
const HahaSimProductDetails = wrapPreloadableDetail(
  "haha-sim",
  () => import("@/components/products/details/HahaSimProductDetails"),
  dynamic(() => import("@/components/products/details/HahaSimProductDetails"))
);
const Lucky2ProductDetails = wrapPreloadableDetail(
  "lucky2",
  () => import("@/components/products/details/Lucky2ProductDetails"),
  dynamic(() => import("@/components/products/details/Lucky2ProductDetails"))
);
const OneNzProductDetails = wrapPreloadableDetail(
  "one-nz",
  () => import("@/components/products/details/OneNzProductDetails"),
  dynamic(() => import("@/components/products/details/OneNzProductDetails"))
);
const RakutenMobileProductDetails = wrapPreloadableDetail(
  "rakuten-mobile",
  () => import("@/components/products/details/RakutenMobileProductDetails"),
  dynamic(() => import("@/components/products/details/RakutenMobileProductDetails"))
);
const UltraMobileProductDetails = wrapPreloadableDetail(
  "ultra-mobile",
  () => import("@/components/products/details/UltraMobileProductDetails"),
  dynamic(() => import("@/components/products/details/UltraMobileProductDetails"))
);
const TMobileProductDetails = wrapPreloadableDetail(
  "t-mobile",
  () => import("@/components/products/details/TMobileProductDetails"),
  dynamic(() => import("@/components/products/details/TMobileProductDetails"))
);
import { isAppleGiftCardProduct } from "@/components/products/details/AppleGiftCardProductDetails";
const AppleGiftCardProductDetails = wrapPreloadableDetail(
  "apple-gift-card",
  () => import("@/components/products/details/AppleGiftCardProductDetails"),
  dynamic(() => import("@/components/products/details/AppleGiftCardProductDetails"), {
    loading: () => <InlineDetailLoadingCard />,
  })
);
import { resolveGiftCardBrand } from "@/components/products/details/gift-card-brand-catalog";
const BrandGiftCardProductDetails = wrapPreloadableDetail(
  "brand-gift-card",
  () => import("@/components/products/details/BrandGiftCardProductDetails"),
  dynamic(() => import("@/components/products/details/BrandGiftCardProductDetails"), {
    loading: () => <InlineDetailLoadingCard />,
  })
);
import { isSimTopupServiceProduct } from "@/components/products/details/SimTopupServiceProductDetails";
const SimTopupServiceProductDetails = wrapPreloadableDetail(
  "sim-topup-service",
  () => import("@/components/products/details/SimTopupServiceProductDetails"),
  dynamic(() => import("@/components/products/details/SimTopupServiceProductDetails"), {
    loading: () => <InlineDetailLoadingCard />,
  })
);
import Link from "next/link";
import {
  ArrowLeft,
  CreditCard,
  Gift,
  HelpCircle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Clock3,
  Download,
  ExternalLink,
  Globe,
  KeyRound,
  MessageCircle,
  Minus,
  Bot,
  ChevronDown,
  Plus,
  RefreshCcw,
  Share2,
  ShieldAlert,
  Truck,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Target,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import PublicLayout from "@/components/layout/PublicLayout";
import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import { usePublicSettings } from "@/components/settings/SettingsProvider";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { MarqueePlaceholderInput } from "@/components/ui/MarqueePlaceholderInput";
import {
  computeProductSalesCount,
  getErrorText,
  getPublicProductDetail,
  type PublicProductRow,
  type PublicProductSkuRow,
} from "@/lib/supabase/public-catalog";
import {
  DEFAULT_PAYMENT_METHOD,
  getPaymentMethodOption,
  PAYMENT_METHOD_OPTIONS,
  type PaymentMethodCode,
} from "@/lib/payments/payment-methods";
import type { PaymentChannel, PaymentSubmitForm } from "@/lib/payments/channel-types";
import { submitPaymentForm } from "@/lib/payments/submit-payment-form.mjs";
import { openPublicSupport } from "@/lib/support/open-public-support";
import ExternalCashierFeeSummary from "@/components/payments/ExternalCashierFeeSummary";
import { useCheckoutModal } from "@/components/checkout/CheckoutModalContext";
import CheckoutModalSkeleton from "@/components/checkout/CheckoutModalSkeleton";
import modalStyles from "@/components/checkout/LiquidGlassCheckoutModal.module.css";
import { Product } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ACCOUNT_BALANCE_UPDATED_EVENT } from "@/lib/account/balance-events";
import { peekPublicProductPreview, peekPublicProductPreviewFromStorage } from "@/lib/catalog/public-product-preview";
import { loadPublicRechargeChannels, peekPublicRechargeChannels } from "@/lib/catalog/public-recharge-channels";
import { refreshPublicCategories } from "@/lib/catalog/public-category-snapshot";
import {
  classifyCheckoutOrderResponse,
  classifyRetainedCheckoutOrder,
  createCheckoutSubmissionGuard,
  evaluateCheckoutBalance,
  formatCnyFromCents,
  getBalanceSubmissionBlockReason,
  parseAccountAssetsBalance,
  parseRetainedCheckoutOrder,
} from "@/lib/checkout/balance-flow.mjs";

const PRICE_LABELS: Record<string, string> = {
  "gift-apple-us": "¥14.84-¥742.00",
  "gift-giffgaff-topup": "¥107.80-¥215.60",
};

type SkuOption = {
  id: string;
  code?: string | null;
  label: string;
  rmb: number;
  stock?: number;
  status?: string;
  isDatabaseSku?: boolean;
  isCompatibilityPlaceholder?: boolean;
};

type LegalDocument = {
  id: string;
  document_type: string;
  version: string;
  title: string;
  content: string;
  content_hash: string;
};

type BalanceLoadStatus = "loading" | "ready" | "error";

type PendingBalanceOrder = {
  orderNo: string;
  requestId: string;
  customerEmail: string | null;
  skuId: string | null;
};

function createCheckoutClientRequestId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `checkout-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

const REQUIRED_AGREEMENT_TYPES = ["terms_of_service", "refund_policy", "digital_delivery_policy", "purchase_notice"];
const ORDER_ENABLED_PAYMENT_METHODS = new Set<PaymentMethodCode>(["balance", "usdt_bep20", "usdt_trc20", "alipay", "alipay_invoice", "wechat_pay"]);
const CHECKOUT_PAYMENT_OPTIONS = PAYMENT_METHOD_OPTIONS.filter((option) => option.code !== "binance_pay")
  .sort((a, b) => Number(a.code === "usdt_trc20") - Number(b.code === "usdt_trc20"));
const AGREEMENT_LABELS: Record<string, string> = {
  terms_of_service: "用户协议",
  refund_policy: "退款政策",
  digital_delivery_policy: "数字商品交付规则",
  purchase_notice: "商品购买须知",
};

const SKU_OPTIONS_BY_PRODUCT_ID: Record<string, SkuOption[]> = {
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

const GPT_RECHARGE_PRODUCT_ID = "ai-gpt-cdk-tr-plus-1m";
const GROK_RECHARGE_PRODUCT_ID = "ai-grok-cdk-in-super-1m";
const GIFFGAFF_TOPUP_PRODUCT_ID = "gift-giffgaff-topup";

type ProductMatchTarget = {
  id?: string;
  name?: string;
  slug?: string | null;
  category?: string | null;
  metadata?: Record<string, unknown> | null;
};

function isTopupOrPinCardProduct(product: ProductMatchTarget) {
  const name = (product.name || "").toLowerCase();
  const slug = (product.slug || "").toLowerCase();
  const id = (product.id || "").toLowerCase();
  const categorySlug = String(product.metadata?.categorySlug ?? "").trim().toLowerCase();
  const categoryId = String(product.metadata?.categoryId ?? "").trim();
  return (
    product.category === "gift-cards" ||
    categoryId === "94319387-0291-4e58-b9fd-e25fbdfbfaf1" ||
    categorySlug === "balance" ||
    slug.startsWith("bitrefill-") ||
    slug.includes("topup") ||
    slug.includes("-pin-") ||
    slug.endsWith("-pin") ||
    id.includes("topup") ||
    id === GIFFGAFF_TOPUP_PRODUCT_ID ||
    id === "e00553bf-a2da-48c7-9bdc-9b897b18b2fd" ||
    id === "5e4025b0-9a14-4827-87a2-f7f3e0e79734" ||
    id === "b2878f67-344a-40e4-af59-b32b6db21d29" ||
    /话费充值|充值卡|pin\s*卡密|礼品卡|sim\s*卡服务/i.test(name)
  );
}

function isPhysicalSimCardProduct(product: ProductMatchTarget) {
  if (isTopupOrPinCardProduct(product)) return false;
  const cat = String(product.category ?? "").trim().toLowerCase();
  if (cat && !["sim-cards", "sim", "phone-cards"].includes(cat)) return false;
  const name = (product.name || "").toLowerCase();
  const slug = (product.slug || "").toLowerCase();
  if (
    /outlook|hotmail|gmail|facebook|instagram|twitter|tiktok|telegram|apple\s*id|chatgpt|claude|gemini|grok|muse|邮箱|微软|社媒|账号|成品号|会员|礼品卡/i.test(
      `${name} ${slug}`
    )
  ) {
    return false;
  }
  return true;
}

function isGiffgaffSimProduct(product: ProductMatchTarget) {
  if (!isPhysicalSimCardProduct(product)) return false;
  const name = (product.name || "").toLowerCase();
  const slug = (product.slug || "").toLowerCase();
  const id = (product.id || "").toLowerCase();
  return (
    name.includes("giffgaff") ||
    slug.includes("giffgaff") ||
    id === "3b973a67-20ad-4f91-a538-4f9a83b3d560" ||
    id === "5ed6a9c7-d9e2-4cb1-8161-fd5f8a4b192d" ||
    id === "8c4776d9-17e3-40af-a1e0-0101f55516dc" ||
    slug === "sim-001" ||
    slug === "sim-002" ||
    slug === "sim-003"
  );
}

function isHahaSimProduct(product: ProductMatchTarget) {
  if (!isPhysicalSimCardProduct(product)) return false;
  const name = (product.name || "").toLowerCase();
  const slug = (product.slug || "").toLowerCase();
  return name.includes("haha") || slug.includes("haha");
}

function isTMobileProduct(product: ProductMatchTarget) {
  if (!isPhysicalSimCardProduct(product)) return false;
  const name = (product.name || "").toLowerCase();
  const slug = (product.slug || "").toLowerCase();
  return (
    (name.includes("t-mobile") || slug.includes("t-mobile") || slug.includes("tmobile")) &&
    !name.includes("ultra") &&
    !slug.includes("ultra")
  );
}

function isUltraMobileProduct(product: ProductMatchTarget) {
  if (!isPhysicalSimCardProduct(product)) return false;
  const name = (product.name || "").toLowerCase();
  const slug = (product.slug || "").toLowerCase();
  return name.includes("ultra") || slug.includes("ultra");
}

function isLucky2Product(product: ProductMatchTarget) {
  if (!isPhysicalSimCardProduct(product)) return false;
  const name = (product.name || "").toLowerCase();
  const slug = (product.slug || "").toLowerCase();
  return name.includes("lucky") || slug.includes("lucky");
}

function isAirMobileProduct(product: ProductMatchTarget) {
  if (!isPhysicalSimCardProduct(product)) return false;
  const name = (product.name || "").toLowerCase();
  const slug = (product.slug || "").toLowerCase();
  return name.includes("air mobile") || slug.includes("air-mobile");
}

function isEncMobileProduct(product: ProductMatchTarget) {
  if (!isPhysicalSimCardProduct(product)) return false;
  const name = (product.name || "").toLowerCase();
  const slug = (product.slug || "").toLowerCase();
  return (name.includes("enc") || slug.includes("enc")) && !name.includes("air") && !slug.includes("air");
}

function isOrangeSimProduct(product: ProductMatchTarget) {
  if (!isPhysicalSimCardProduct(product)) return false;
  const name = (product.name || "").toLowerCase();
  const slug = (product.slug || "").toLowerCase();
  return name.includes("orange") || slug.includes("orange");
}

function isVodafoneSimProduct(product: ProductMatchTarget) {
  if (!isPhysicalSimCardProduct(product)) return false;
  const name = (product.name || "").toLowerCase();
  const slug = (product.slug || "").toLowerCase();
  return name.includes("vodafone") || slug.includes("vodafone");
}

function isMovistarSimProduct(product: ProductMatchTarget) {
  if (!isPhysicalSimCardProduct(product)) return false;
  const name = (product.name || "").toLowerCase();
  const slug = (product.slug || "").toLowerCase();
  return name.includes("movistar") || slug.includes("movistar");
}

function isEuropeanSimProduct(product: ProductMatchTarget) {
  if (!isPhysicalSimCardProduct(product)) return false;
  const name = (product.name || "").toLowerCase();
  const slug = (product.slug || "").toLowerCase();
  return (
    name.includes("orange") ||
    slug.includes("orange") ||
    name.includes("vodafone") ||
    slug.includes("vodafone") ||
    name.includes("movistar") ||
    slug.includes("movistar") ||
    name.includes("欧洲") ||
    slug.includes("european") ||
    slug.includes("eu-sim")
  );
}

function isRakutenMobileProduct(product: ProductMatchTarget) {
  if (!isPhysicalSimCardProduct(product)) return false;
  const name = (product.name || "").toLowerCase();
  const slug = (product.slug || "").toLowerCase();
  return name.includes("rakuten") || slug.includes("rakuten") || name.includes("乐天");
}
const CLAUDE_RECHARGE_PRODUCT_IDS = [
  "ai-claude-cdk-ng-pro-1m",
  "ai-claude-cdk-ng-max-5x-1m",
  "ai-claude-cdk-ng-max-20x-1m",
];
const GEMINI_RECHARGE_PRODUCT_IDS = [
  "ai-gemini-google-one-pro-pixel",
  "ai-gemini-google-one-pro-pixel-1y",
];

function mapCheckoutProduct(row: PublicProductRow): Product {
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

function preloadProductDetailChunk(product: Product): Promise<void> {
  const family = resolveRechargeProductFamily(product);
  if (family === "chatgpt" || family === "grok" || family === "claude" || family === "gemini") {
    return Promise.resolve();
  }
  if (family === "muse") {
    return MuseProductDetails.preload();
  }
  if (product.id === GIFFGAFF_TOPUP_PRODUCT_ID || isSimTopupServiceProduct(product)) {
    return SimTopupServiceProductDetails.preload();
  }
  if (isAppleGiftCardProduct(product)) {
    return AppleGiftCardProductDetails.preload();
  }
  if (resolveGiftCardBrand(product)) {
    return BrandGiftCardProductDetails.preload();
  }
  if (product.id.startsWith("dig-apple-id-")) return Promise.resolve();
  if (product.id === "sim-nz-001" || product.name.toLowerCase().includes("one nz")) return OneNzProductDetails.preload();
  if (isGiffgaffSimProduct(product)) return GiffgaffSimProductDetails.preload();
  if (isHahaSimProduct(product)) return HahaSimProductDetails.preload();
  if (isLucky2Product(product)) return Lucky2ProductDetails.preload();
  if (isTMobileProduct(product)) return TMobileProductDetails.preload();
  if (isUltraMobileProduct(product)) return UltraMobileProductDetails.preload();
  if (isAirMobileProduct(product)) return AirMobileProductDetails.preload();
  if (isEncMobileProduct(product)) return EncMobileProductDetails.preload();
  if (isOrangeSimProduct(product)) return OrangeSimProductDetails.preload();
  if (isVodafoneSimProduct(product)) return VodafoneSimProductDetails.preload();
  if (isMovistarSimProduct(product)) return MovistarSimProductDetails.preload();
  if (isEuropeanSimProduct(product)) return EuropeanSimProductDetails.preload();
  if (isRakutenMobileProduct(product)) return RakutenMobileProductDetails.preload();
  return Promise.resolve();
}

function ModalAwareCheckoutLoadingShell() {
  const modalCtx = useCheckoutModal();
  return <CheckoutLoadingShell isModal={Boolean(modalCtx?.isModal)} />;
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={<ModalAwareCheckoutLoadingShell />}>
      <CheckoutPageContent />
    </Suspense>
  );
}

function CheckoutPageContent() {
  const modalCtx = useCheckoutModal();
  const isModal = Boolean(modalCtx?.isModal);
  const { isMobile, previewWidth } = useMobileStorefront();
  const [mobileOrderDrawerOpen, setMobileOrderDrawerOpen] = useState(false);
  const [portalMounted, setPortalMounted] = useState(false);
  const searchParams = useSearchParams();
  const router = useRouter();
  const { settings } = usePublicSettings();
  const productId = isModal
    ? (modalCtx?.productId ?? "")
    : (searchParams.get("p") || searchParams.get("product") || "");
  const requestedSkuId = isModal ? "" : (searchParams.get("sku") ?? "");

  useEffect(() => {
    setPortalMounted(true);
  }, []);

  useEffect(() => {
    setMobileOrderDrawerOpen(false);
  }, [productId]);

  const [email, setEmail] = useState("");
  const [museInviteCode, setMuseInviteCode] = useState("");
  const [museInviteCodeTouched, setMuseInviteCodeTouched] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [shippingRegion, setShippingRegion] = useState("");
  const [shippingAddress, setShippingAddress] = useState("");
  const [customerNote, setCustomerNote] = useState("");
  const [quantity, setQuantity] = useState(() => {
    const rawQty = Number(searchParams.get("qty") || searchParams.get("quantity") || 1);
    return Number.isFinite(rawQty) && rawQty >= 1 ? Math.floor(rawQty) : 1;
  });
  const [quantityDraft, setQuantityDraft] = useState(() => {
    const rawQty = Number(searchParams.get("qty") || searchParams.get("quantity") || 1);
    return String(Number.isFinite(rawQty) && rawQty >= 1 ? Math.floor(rawQty) : 1);
  });
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodCode>("alipay");
  const [hasSelectedPaymentMethod, setHasSelectedPaymentMethod] = useState(true);
  const userPickedPaymentRef = useRef(false);
  const [balanceShortfallNotice, setBalanceShortfallNotice] = useState(false);
  const [paymentChannels, setPaymentChannels] = useState<PaymentChannel[]>(() => peekPublicRechargeChannels() ?? []);
  const [paymentDropdownOpen, setPaymentDropdownOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(true);
  const [couponCode, setCouponCode] = useState(() => (searchParams.get("coupon") || "").trim().toUpperCase());
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    name: string;
    appliedDiscount: number;
    finalAmount: number;
  } | null>(null);
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState("");
  const [termsOpen, setTermsOpen] = useState(false);
  const [legalDocuments, setLegalDocuments] = useState<LegalDocument[]>([]);
  const [legalLoading, setLegalLoading] = useState(true);
  const [legalError, setLegalError] = useState("");
  const { user: authUser, authReady: publicAuthReady, balance: publicAuthBalance } = usePublicAuthProfile();
  const [selectedSkuId, setSelectedSkuId] = useState("");
  const [productRow, setProductRow] = useState<PublicProductRow | null>(null);
  const [productSkus, setProductSkus] = useState<PublicProductSkuRow[]>([]);
  const [productLoading, setProductLoading] = useState(true);
  const [detailReady, setDetailReady] = useState(false);
  const [storedReturnTo, setStoredReturnTo] = useState<string | null>(null);
  const [submitLoading, setSubmitLoading] = useState(false);
  const [error, setError] = useState("");
  const [balanceStatus, setBalanceStatus] = useState<BalanceLoadStatus>("loading");
  const [availableBalance, setAvailableBalance] = useState<number | null>(null);
  const availableBalanceRef = useRef<number | null>(null);
  availableBalanceRef.current = availableBalance;
  const publicAuthBalanceRef = useRef<number>(publicAuthBalance);
  publicAuthBalanceRef.current = publicAuthBalance;
  const authUserId = authUser?.id ?? null;
  const isGuestSession = isGuestAuthUser(authUser);
  const isGuestUser = !authUser || isGuestSession;
  const authUserEmail = !isGuestSession
    ? (authUser?.email ?? null)
    : (typeof authUser?.user_metadata?.contact_email === "string"
        ? authUser.user_metadata.contact_email
        : null);
  const [balanceError, setBalanceError] = useState("");
  const [balanceRequiresLogin, setBalanceRequiresLogin] = useState(false);
  const [pendingBalanceOrder, setPendingBalanceOrder] = useState<PendingBalanceOrder | null>(null);
  const [balanceDialogOpen, setBalanceDialogOpen] = useState(false);
  const [amountLimitDialogOpen, setAmountLimitDialogOpen] = useState(false);
  const [guestTurnstileEnabled, setGuestTurnstileEnabled] = useState(false);
  const [guestTurnstileSiteKey, setGuestTurnstileSiteKey] = useState("");
  const [guestTurnstileToken, setGuestTurnstileToken] = useState("");
  const [guestTurnstileResetSignal, setGuestTurnstileResetSignal] = useState(0);
  const needsGuestTurnstile =
    publicAuthReady &&
    !authUserId &&
    paymentMethod !== "balance" &&
    guestTurnstileEnabled &&
    Boolean(guestTurnstileSiteKey);

  useEffect(() => {
    if (!publicAuthReady || authUserId) return;
    let active = true;
    void fetch("/api/auth/turnstile", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: { turnstileEnabled?: boolean; turnstileSiteKey?: string } | null) => {
        if (!active || !payload) return;
        setGuestTurnstileEnabled(Boolean(payload.turnstileEnabled));
        setGuestTurnstileSiteKey(String(payload.turnstileSiteKey ?? ""));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [publicAuthReady, authUserId]);
  const paymentDropdownRef = useRef<HTMLDivElement | null>(null);
  const clientRequestIdRef = useRef("");
  const lastConfigFingerprintRef = useRef("");
  const balanceRequestVersionRef = useRef(0);
  const lastBalanceFetchAtRef = useRef(0);
  const navigatingOutRef = useRef(false);
  const submissionGuardRef = useRef(createCheckoutSubmissionGuard());

  const checkoutSessionKey = useMemo(
    () => `jianlian:checkout-balance:${productId || "unknown"}`,
    [productId]
  );

  useEffect(() => {
    setStoredReturnTo(safeProductReturnTo(safeSessionStorageGet("checkout_return_to")));
    const cached = peekPublicProductPreview(productId);
    if (cached) setProductRow((current) => current ?? cached);
  }, [productId]);

  useEffect(() => {
    const onPageShow = () => {
      if (navigatingOutRef.current) {
        navigatingOutRef.current = false;
        submissionGuardRef.current.finish();
        setSubmitLoading(false);
      }
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  const loadAccountBalance = useCallback(async (force = false) => {
    if (publicAuthReady && (!authUserId || isGuestSession)) {
      setAvailableBalance(null);
      setBalanceStatus("error");
      setBalanceRequiresLogin(true);
      setBalanceError("余额支付需先登录；游客可直接选支付宝/微信/USDT下单");
      return;
    }
    const now = Date.now();
    if (!force && now - lastBalanceFetchAtRef.current < 15_000 && availableBalanceRef.current !== null) {
      return;
    }
    lastBalanceFetchAtRef.current = now;
    const requestVersion = balanceRequestVersionRef.current + 1;
    balanceRequestVersionRef.current = requestVersion;
    if (availableBalanceRef.current === null) {
      setBalanceStatus("loading");
    }
    setBalanceError("");
    setBalanceRequiresLogin(false);

    try {
      const response = await fetchWithTimeout("/api/account/assets?lite=1", { cache: "no-store" });
      const payload = await response.json().catch(() => null) as unknown;
      if (requestVersion !== balanceRequestVersionRef.current) return;
      if (!response.ok) {
        setAvailableBalance(null);
        setBalanceStatus("error");
        setBalanceRequiresLogin(response.status === 401);
        setBalanceError(response.status === 401 ? "请先登录后查看账户余额" : "账户余额读取失败，请重新加载");
        return;
      }

      const parsed = parseAccountAssetsBalance(payload);
      const profileEmail =
        payload && typeof payload === "object" && "profile" in payload && payload.profile && typeof payload.profile === "object" && "email" in payload.profile
          ? String((payload.profile as { email?: unknown }).email ?? "").trim()
          : "";
      if (profileEmail) {
        setEmail((current) => current.trim() ? current : profileEmail);
      }
      if (parsed.kind !== "ready") {
        setAvailableBalance(null);
        setBalanceStatus("error");
        setBalanceError("账户余额暂时无法确认，请重新加载");
        return;
      }
      setAvailableBalance(parsed.balance);
      setBalanceStatus("ready");
    } catch {
      if (requestVersion !== balanceRequestVersionRef.current) return;
      setAvailableBalance(null);
      setBalanceStatus("error");
      setBalanceRequiresLogin(false);
      setBalanceError("账户余额读取失败，请重新加载");
    }
  }, [authUserId, isGuestSession, publicAuthReady]);

  useEffect(() => {
    if (!paymentDropdownOpen || isMobile) return;

    function handlePointerDown(event: MouseEvent) {
      const target = event.target;
      if (target instanceof Node && !paymentDropdownRef.current?.contains(target)) {
        setPaymentDropdownOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setPaymentDropdownOpen(false);
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [paymentDropdownOpen, isMobile]);

  useEffect(() => {
    let active = true;
    clientRequestIdRef.current = createCheckoutClientRequestId();
    setPendingBalanceOrder(null);
    try {
      const raw = safeSessionStorageGet(checkoutSessionKey);
      const stored = raw ? parseRetainedCheckoutOrder(JSON.parse(raw)) : null;
      if (!stored) return;
      clientRequestIdRef.current = stored.requestId;
      setPendingBalanceOrder(stored);
      if (stored.skuId) setSelectedSkuId(stored.skuId);
      if (stored.customerEmail) setEmail(stored.customerEmail);
      setPaymentMethod("balance");

      void (async () => {
        try {
          const response = await fetchWithTimeout(`/api/orders/${encodeURIComponent(stored.orderNo)}`, { cache: "no-store" });
          const payload = await response.json().catch(() => null) as unknown;
          if (!active || !response.ok) return;
          const retained = classifyRetainedCheckoutOrder(payload, stored.orderNo);
          if (retained.kind === "terminal") {
            safeSessionStorageRemove(checkoutSessionKey);
            setPendingBalanceOrder(null);
            clientRequestIdRef.current = createCheckoutClientRequestId();
            return;
          }
          if (retained.kind !== "payable") return;
          const restoredOrder = { ...stored, customerEmail: retained.customerEmail ?? stored.customerEmail };
          if (restoredOrder.customerEmail) setEmail(restoredOrder.customerEmail);
          setPendingBalanceOrder(restoredOrder);
          safeSessionStorageSet(checkoutSessionKey, JSON.stringify(restoredOrder));
        } catch {
          // Keep the retained order locked to its original request identity. A failed
          // read must not create a replacement order or overwrite its contact data.
        }
      })();
    } catch {
      safeSessionStorageRemove(checkoutSessionKey);
    }

    return () => {
      active = false;
    };
  }, [checkoutSessionKey]);

  useEffect(() => {
    if (!publicAuthReady) return;
    if (authUserEmail) {
      setEmail((current) => (current.trim() ? current : authUserEmail));
    }
    if (!authUserId || isGuestSession) {
      setAvailableBalance(null);
      setBalanceStatus("error");
      setBalanceRequiresLogin(true);
      setBalanceError("余额支付需先登录；游客可直接选支付宝/微信/USDT下单");
      return;
    }
    if (Number.isFinite(publicAuthBalanceRef.current)) {
      setAvailableBalance((prev) => (prev === null ? publicAuthBalanceRef.current : prev));
      setBalanceStatus("ready");
    }
    void loadAccountBalance(true);
    const refreshBalanceOnFocus = () => void loadAccountBalance(false);
    const refreshBalanceForce = () => void loadAccountBalance(true);
    window.addEventListener("focus", refreshBalanceOnFocus);
    window.addEventListener(ACCOUNT_BALANCE_UPDATED_EVENT, refreshBalanceForce);
    return () => {
      window.removeEventListener("focus", refreshBalanceOnFocus);
      window.removeEventListener(ACCOUNT_BALANCE_UPDATED_EVENT, refreshBalanceForce);
      balanceRequestVersionRef.current += 1;
    };
  }, [authUserEmail, authUserId, isGuestSession, loadAccountBalance, publicAuthReady]);

  useEffect(() => {
    let active = true;

    async function loadProduct() {
      const cachedPreview = peekPublicProductPreview(productId) || peekPublicProductPreviewFromStorage(productId);
      setDetailReady(false);
      setProductLoading(true);
      setError("");
      if (cachedPreview) {
        setProductRow(cachedPreview);
      }
      setProductSkus([]);

      try {
        if (!productId.trim()) {
          setProductRow(null);
          setProductSkus([]);
          setError("缺少商品参数，请返回商品列表重新选择。");
          return;
        }

        const categoriesRead = refreshPublicCategories().catch(() => []);
        const detail = await getPublicProductDetail(productId);
        if (!active) return;
        if (detail?.product) {
          // 同步预加载对应详情子组件 chunk，避免弹窗先显示一次再二次闪出内联加载框
          await Promise.race([
            preloadProductDetailChunk(mapCheckoutProduct(detail.product)),
            new Promise<void>((resolve) => window.setTimeout(resolve, 1200)),
          ]);
          if (!active) return;
        }
        setProductRow(detail?.product ?? null);
        setProductSkus(detail?.skus ?? []);
        setSelectedSkuId((current) => requestedSkuId || current);
        // Breadcrumb enrichment cannot hold the validated product/form hostage.
        void categoriesRead.then((categories) => {
          if (!active || !detail?.product.category_id) return;
          const path: string[] = [];
          const visited = new Set<string>();
          let category = categories.find((item) => item.id === detail.product.category_id);
          while (category && !visited.has(category.id)) {
            visited.add(category.id);
            path.unshift(category.slug);
            category = categories.find((item) => item.id === category?.parent_id);
          }
          if (path.length) {
            setProductRow((current) => {
              if (!current || current.id !== detail.product.id) return current;
              if (current.metadata?.category_slug === path[0] && current.metadata?.category_path === path.join("/")) {
                return current;
              }
              return { ...current, metadata: { ...current.metadata, category_slug: path[0], category_path: path.join("/") } };
            });
          }
        });
      } catch (loadError) {
        if (!active) return;
        setError(getErrorText(loadError, "商品读取失败，请返回商品列表重试"));
        setProductRow(null);
        setProductSkus([]);
      } finally {
        if (active) {
          setProductLoading(false);
          setDetailReady(true);
        }
      }
    }

    loadProduct();

    return () => {
      active = false;
    };
  }, [productId, requestedSkuId]);

  useEffect(() => {
    let active = true;
    async function loadLegalDocuments() {
      setLegalLoading(true);
      setLegalError("");
      try {
        const docs = await fetchCurrentLegalDocuments();
        if (!active) return;
        setLegalDocuments(docs as LegalDocument[]);
      } catch (loadError) {
        if (!active) return;
        setLegalError(getErrorText(loadError, "协议读取失败，请稍后重试"));
        setLegalDocuments([]);
      } finally {
        if (active) setLegalLoading(false);
      }
    }
    void loadLegalDocuments();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const load = () => void loadPublicRechargeChannels()
      .then((channels) => { if (active) setPaymentChannels(channels); })
      .catch(() => { if (active) setPaymentChannels([]); });
    const revalidate = () => { if (document.visibilityState === "visible") load(); };
    load();
    window.addEventListener("focus", revalidate);
    document.addEventListener("visibilitychange", revalidate);
    return () => {
      active = false;
      window.removeEventListener("focus", revalidate);
      document.removeEventListener("visibilitychange", revalidate);
    };
  }, []);

  const product = useMemo(
    () => {
      if (!productRow) return null;
      const normalizedPid = productId.toLowerCase();
      const isMatched =
        productRow.id === productId ||
        productRow.slug === productId ||
        (normalizedPid === "sim-001" && productRow.slug === "giffgaff-sim-blank") ||
        (normalizedPid === "sim-002" && productRow.slug === "giffgaff-sim-5gbp") ||
        (normalizedPid === "sim-003" && productRow.slug === "giffgaff-sim-active-15gbp");
      return isMatched ? mapCheckoutProduct(productRow) : null;
    },
    [productRow, productId]
  );

  useEffect(() => {
    if (typeof document === "undefined" || !product?.name) return;
    const nextTitle = `${product.name} | Jianlian Shop`;
    if (isModal) {
      return pushModalDocumentTitle(nextTitle);
    }
    setRouteDocumentTitle(nextTitle);
  }, [isModal, product?.name]);

  const databaseSkuOptions: SkuOption[] = productSkus.map((sku) => ({
    id: sku.id,
    code: sku.sku_code,
    label: sku.sku_title || sku.sku_code || sku.id,
    rmb: Number(sku.price ?? productRow?.price ?? 0),
    stock: Number(sku.stock ?? 0),
    status: sku.status,
    isDatabaseSku: true,
  }));
  const skuOptions = product
    ? mergeCheckoutSkuOptions(
        databaseSkuOptions,
        SKU_OPTIONS_BY_PRODUCT_ID[product.id] ?? [],
        { productHasSkus: productRow?.has_skus === true },
      )
    : [];
  const selectedSku =
    findCheckoutSkuOption(skuOptions, selectedSkuId) ??
    skuOptions.find(
      (sku) =>
        sku.status === "active" &&
        Number(sku.stock ?? 0) > 0 &&
        productRow?.slug &&
        String(sku.code ?? "").trim().toLowerCase() === productRow.slug.trim().toLowerCase()
    ) ??
    skuOptions.find((sku) => sku.status === "active" && Number(sku.stock ?? 0) > 0) ??
    skuOptions[0];
  const hasSku = skuOptions.length > 0;
  const selectedDatabaseSkuId = selectedSku?.isDatabaseSku ? selectedSku.id : null;
  const effectiveStock = selectedSku?.isCompatibilityPlaceholder
    ? 0
    : selectedSku?.isDatabaseSku
      ? Number(selectedSku.stock ?? 0)
      : Number(product?.stock ?? 0);

  const isMuseBoostOrder = isMuseInviteBoostProduct(product);
  const maxOrderQuantity = Math.max(
    1,
    Math.min(Math.max(effectiveStock || 1, 1), isMuseBoostOrder ? 30 : 999)
  );

  useEffect(() => {
    setQuantity((current) => {
      const clamped = Math.max(1, Math.min(maxOrderQuantity, current));
      setQuantityDraft(String(clamped));
      return clamped;
    });
  }, [maxOrderQuantity]);

  const applyQuantityChange = useCallback(
    (nextVal: number, notifyCap = false) => {
      const safeInt = Number.isFinite(nextVal) ? Math.floor(nextVal) : 1;
      if (notifyCap && isMuseBoostOrder && safeInt > 30) {
        toast.warning("Muse 自动助力单笔上限 30 件，已自动调整为 30 件");
      } else if (notifyCap && safeInt > maxOrderQuantity) {
        toast.warning(`当前最多可购买 ${maxOrderQuantity} 件`);
      }
      const clamped = Math.max(1, Math.min(maxOrderQuantity, safeInt));
      setQuantity(clamped);
      setQuantityDraft(String(clamped));
    },
    [isMuseBoostOrder, maxOrderQuantity]
  );
  const requiredAgreementDocs = REQUIRED_AGREEMENT_TYPES.map((type) => legalDocuments.find((doc) => doc.document_type === type));
  const agreementsReady = requiredAgreementDocs.every(Boolean);
  const agreementPayload = requiredAgreementDocs.filter(Boolean).map((doc) => ({ document_type: doc!.document_type, document_version_id: doc!.id, content_hash: doc!.content_hash }));
  const selectedDatabaseSkuRow = selectedDatabaseSkuId
    ? productSkus.find((sku) => sku.id === selectedDatabaseSkuId) ?? null
    : productSkus[0] ?? null;
  const rawEffectiveDeliveryType = String(
    selectedDatabaseSkuRow?.delivery_type || productRow?.delivery_type || ""
  ).trim().toLowerCase();
  const isExplicitNonShippingDelivery = ["automatic", "manual", "card", "account", "digital"].includes(rawEffectiveDeliveryType);
  const isExplicitShippingDelivery = ["shipping", "physical"].includes(String(productRow?.delivery_type ?? "").trim().toLowerCase())
    || ["shipping", "physical"].includes(rawEffectiveDeliveryType);
  const isAutomaticDelivery = rawEffectiveDeliveryType === "automatic";
  const isSimProduct = Boolean(
    !isExplicitNonShippingDelivery &&
    (
      (product?.category && ["sim-cards", "sim", "phone-cards"].includes(String(product.category))) ||
      (product?.slug &&
        !product.slug.includes("virtual") &&
        !product.slug.includes("gift") &&
        !product.slug.includes("topup") &&
        (product.slug.includes("sim") || product.slug.includes("mobile") || product.slug.includes("giffgaff") || product.slug.includes("lucky2") || product.slug.includes("t-mobile") || product.slug.includes("one-nz") || product.slug.includes("haha") || product.slug.includes("european"))) ||
      (product?.name && (product.name.toLowerCase().includes("sim") || product.name.toLowerCase().includes("mobile")))
    )
  );
  const isShippingProduct = isExplicitShippingDelivery || (!isExplicitNonShippingDelivery && isSimProduct);
  const effectiveDeliveryLabel = getPublicDeliveryLabel(
    rawEffectiveDeliveryType,
    productRow?.metadata ?? product?.metadata
  );
  const effectiveStockDisplay = getPublicStockDisplay(effectiveStock, {
    deliveryType: rawEffectiveDeliveryType,
    metadata: productRow?.metadata ?? product?.metadata,
  });
  const displayProduct = useMemo(
    (): Product | null =>
      product
        ? {
            ...product,
            deliveryLabel: effectiveDeliveryLabel,
            stock: effectiveStock,
            stockLabel: effectiveStockDisplay.label,
            stockStatus:
              effectiveStockDisplay.code === "out"
                ? "out-of-stock"
                : effectiveStockDisplay.code === "tight"
                  ? "low-stock"
                  : "in-stock",
          }
        : null,
    [product, effectiveDeliveryLabel, effectiveStock, effectiveStockDisplay]
  );
  const selectedPaymentChannel = paymentChannels.find((channel) =>
    getPaymentMethodOption(paymentMethod)?.channelCodes.includes(channel.code)) ?? null;
  const selectedPaymentUnavailable = !ORDER_ENABLED_PAYMENT_METHODS.has(paymentMethod)
    || (paymentMethod !== "balance" && selectedPaymentChannel?.enabled !== true);
  const isPurchasable = !productLoading && Boolean(product) && productRow?.status === "active" && (!hasSku || Boolean(selectedSku)) && (!selectedSku?.status || selectedSku.status === "active") && effectiveStock > 0;
  const unavailableMessage =
    productRow?.status === "sold_out" || effectiveStock <= 0
      ? "该商品已售罄"
      : productRow?.status && productRow.status !== "active"
        ? "该商品目前不可购买"
        : "";
  const unitPrice = product ? (hasSku ? selectedSku?.rmb ?? product.price : product.price) : 0;
  const orderAmount = unitPrice * quantity;
  const effectiveOrderAmount = appliedCoupon ? appliedCoupon.finalAmount : orderAmount;
  const paymentMaximum = selectedPaymentChannel?.maximumAmount;
  const paymentOverLimit = isOnlineFiatChannel(paymentMethod)
    ? isOnlineCnyGrossOverLimit(
        effectiveOrderAmount,
        selectedPaymentChannel?.feeRate ?? expectedSiteFeeRateForChannel(paymentMethod)
      )
    : selectedPaymentChannel?.currency === "CNY"
      && typeof paymentMaximum === "number"
      && Number.isFinite(paymentMaximum)
      && effectiveOrderAmount > paymentMaximum;
  const priceLabel = product ? getPriceLabel(product, selectedSku) : "";
  const balanceSummary = useMemo(
    () => evaluateCheckoutBalance(effectiveOrderAmount, availableBalance),
    [availableBalance, effectiveOrderAmount]
  );

  const pickDefaultThirdPartyMethod = useCallback((): PaymentMethodCode => {
    const preference: PaymentMethodCode[] = ["wechat_pay", "alipay", "usdt_bep20", "usdt_trc20"];
    for (const code of preference) {
      if (!ORDER_ENABLED_PAYMENT_METHODS.has(code)) continue;
      const option = getPaymentMethodOption(code);
      if (option && paymentChannels.some((ch) => option.channelCodes.includes(ch.code) && ch.enabled)) {
        return code;
      }
    }
    return "alipay";
  }, [paymentChannels]);

  useEffect(() => {
    if (userPickedPaymentRef.current || pendingBalanceOrder) return;
    if (!publicAuthReady) return;

    if (isGuestUser) {
      const nextThirdParty = pickDefaultThirdPartyMethod();
      setPaymentMethod(nextThirdParty);
      setHasSelectedPaymentMethod(true);
      setBalanceShortfallNotice(false);
      return;
    }

    if (balanceStatus === "ready" && balanceSummary.kind === "ready") {
      if (balanceSummary.sufficient) {
        setPaymentMethod("balance");
        setHasSelectedPaymentMethod(true);
        setBalanceShortfallNotice(false);
      } else {
        const nextThirdParty = pickDefaultThirdPartyMethod();
        setPaymentMethod(nextThirdParty);
        setHasSelectedPaymentMethod(true);
        setBalanceShortfallNotice(true);
      }
    }
  }, [
    balanceStatus,
    balanceSummary,
    isGuestUser,
    pendingBalanceOrder,
    pickDefaultThirdPartyMethod,
    publicAuthReady,
  ]);

  useEffect(() => {
    setAppliedCoupon(null);
    setCouponError("");
  }, [productId, selectedSku?.id, quantity]);

  const handleApplyCoupon = async () => {
    const trimmed = couponCode.trim().toUpperCase();
    if (!trimmed) {
      setCouponError("请输入优惠券码");
      return;
    }
    if (orderAmount <= 0) return;
    setCouponLoading(true);
    setCouponError("");
    try {
      const response = await fetchWithTimeout("/api/coupons/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: trimmed, orderAmount }),
      });
      const payload = (await response.json().catch(() => null)) as {
        valid?: boolean;
        error?: string;
        coupon?: { code: string; name: string; appliedDiscount: number; finalAmount: number };
      } | null;
      if (!response.ok || !payload?.valid || !payload.coupon) {
        setAppliedCoupon(null);
        setCouponError(payload?.error || "优惠券不可用");
        return;
      }
      setCouponCode(payload.coupon.code);
      setAppliedCoupon(payload.coupon);
      setCouponError("");
      toast.success(`已使用优惠券，立减 ¥${payload.coupon.appliedDiscount.toFixed(2)}`);
    } catch {
      setAppliedCoupon(null);
      setCouponError("优惠券校验失败，请稍后重试");
    } finally {
      setCouponLoading(false);
    }
  };
  const balanceSubmissionBlockReason = hasSelectedPaymentMethod
    ? getBalanceSubmissionBlockReason({
        paymentMethod,
        balanceStatus,
        balanceSummary,
      })
    : null;
  const orderConfigurationLocked = productLoading || submitLoading || Boolean(pendingBalanceOrder);
  const submitButtonLabel = submitLoading
    ? "正在提交订单..."
    : pendingBalanceOrder
      ? "继续支付原订单"
      : !isPurchasable
        ? "暂无库存"
        : !hasSelectedPaymentMethod
          ? "提交订单"
          : balanceSubmissionBlockReason === "BALANCE_INSUFFICIENT"
            ? "余额不足"
            : balanceSubmissionBlockReason === "BALANCE_LOADING"
              ? "正在核对余额..."
              : balanceSubmissionBlockReason
                ? "余额未确认"
                : "提交订单";
  const amountLabel = useMemo(() => {
    if (!product) return "";
    return `¥${effectiveOrderAmount.toFixed(2)}`;
  }, [effectiveOrderAmount, product]);
  const currentCheckoutUrl = useMemo(() => {
    const params = new URLSearchParams();
    params.set("product", productId);
    const originalReturnTo = isModal ? (modalCtx?.returnTo ?? null) : searchParams.get("returnTo");
    if (originalReturnTo) params.set("returnTo", originalReturnTo);
    if (selectedSku?.id) params.set("sku", selectedSku.id);
    if (quantity > 1) params.set("qty", String(quantity));
    const activeCoupon = appliedCoupon?.code || couponCode.trim().toUpperCase();
    if (activeCoupon) params.set("coupon", activeCoupon);
    return `/checkout?${params.toString()}`;
  }, [appliedCoupon?.code, couponCode, productId, quantity, searchParams, selectedSku?.id]);
  const rechargeReturnTo = useMemo(() => {
    const shortfallAmount =
      balanceSummary.kind === "ready" && balanceSummary.shortfallCents > 0
        ? formatCnyFromCents(balanceSummary.shortfallCents)
        : effectiveOrderAmount > 0
          ? effectiveOrderAmount.toFixed(2)
          : "";
    return `/products/account-recharge?returnTo=${encodeURIComponent(currentCheckoutUrl)}${
      shortfallAmount ? `&amount=${encodeURIComponent(shortfallAmount)}` : ""
    }`;
  }, [balanceSummary, currentCheckoutUrl, effectiveOrderAmount]);

  const modalBackdropLocked = submitLoading || Boolean(pendingBalanceOrder);
  useEffect(() => {
    if (!isModal || !modalCtx?.onLockBackdropChange) return;
    modalCtx.onLockBackdropChange(modalBackdropLocked);
  }, [isModal, modalBackdropLocked, modalCtx]);

  if (productLoading || !detailReady) {
    return (
      <CheckoutLoadingShell
        isModal={isModal}
        productName={productRow?.name}
        onClose={modalCtx?.onClose}
      />
    );
  }

  if (!product || !productRow) {
    const notFoundCard = (
      <Card>
        <CardContent className="py-20 text-center">
          <h2 className="text-lg font-semibold">商品未找到</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {error || "请返回商品页重新选择。"}
          </p>
        </CardContent>
      </Card>
    );
    if (isModal) return notFoundCard;
    return (
      <PublicLayout mobileNavigationUntilLg contentClassName="max-w-none px-4 py-5 sm:px-5 lg:mt-0 lg:px-6">
        {notFoundCard}
      </PublicLayout>
    );
  }

  const handleSelectPaymentMethod = (nextMethod: PaymentMethodCode) => {
    userPickedPaymentRef.current = true;
    setHasSelectedPaymentMethod(true);
    setPaymentMethod(nextMethod);
    if (nextMethod === "balance") {
      void loadAccountBalance(false);
    }
    if (pendingBalanceOrder && nextMethod !== "balance") {
      window.sessionStorage.removeItem(checkoutSessionKey);
      setPendingBalanceOrder(null);
      clientRequestIdRef.current = createCheckoutClientRequestId();
    }
  };

  const handleSubmit = async () => {
    if (productLoading) return;
    if (!productRow || submitLoading || submissionGuardRef.current.isActive()) return;

    if (hasSku && !selectedSku) {
      toast.warning("请选择 SKU");
      return;
    }

    if (!isPurchasable) {
      toast.error("该商品暂无库存");
      return;
    }

    if (!hasSelectedPaymentMethod && !pendingBalanceOrder) {
      toast.warning("请先选择支付方式");
      setPaymentDropdownOpen(true);
      return;
    }

    if (legalLoading || legalError || !agreementsReady) {
      toast.error(legalError || "协议版本未准备好，请刷新后重试");
      return;
    }

    if (!confirmed) {
      toast.warning("请先阅读并确认订单协议");
      return;
    }

    if (selectedPaymentUnavailable) {
      toast.warning("该支付方式暂未开放，请选择余额支付。");
      return;
    }

    if (paymentOverLimit) {
      setAmountLimitDialogOpen(true);
      return;
    }

    if (balanceSubmissionBlockReason) {
      if (balanceSubmissionBlockReason === "BALANCE_INSUFFICIENT" && balanceSummary.kind === "ready") {
        setBalanceDialogOpen(true);
      } else if (balanceSubmissionBlockReason === "BALANCE_LOADING") {
        toast.info("正在读取账户余额，请稍候");
      } else {
        toast.error(balanceError || "账户余额暂时无法确认，请重新加载");
      }
      return;
    }

    if (!email.trim()) {
      toast.warning("请填写联系邮箱");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      toast.warning("请填写有效的联系邮箱");
      return;
    }

    const requiresMuseInviteCode = isMuseInviteBoostProduct(product);
    const cleanedMuseCode = museInviteCode.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
    if (requiresMuseInviteCode && cleanedMuseCode.length !== 6) {
      setMuseInviteCodeTouched(true);
      toast.warning("请填写完整的 6 位 Muse 邀请码");
      return;
    }
    if (requiresMuseInviteCode && quantity > 30) {
      applyQuantityChange(30, true);
      return;
    }

    if (isGuestUser && paymentMethod === "balance") {
      toast.warning("余额支付需先登录；游客可直接选择支付宝 / 微信支付 / USDT 下单");
      return;
    }

    if (isShippingProduct && (!customerName.trim() || !customerPhone.trim() || !shippingRegion.trim() || !shippingAddress.trim())) {
      toast.warning("请完整填写收件人、联系电话、省市区和详细地址");
      return;
    }

    if (isShippingProduct && !isValidContactPhone(customerPhone)) {
      toast.warning("请输入有效的联系电话");
      return;
    }

    if (needsGuestTurnstile && !guestTurnstileToken) {
      toast.warning("请先完成下方 Cloudflare 安全验证后再提交订单");
      return;
    }

    if (!submissionGuardRef.current.tryStart()) return;
    setSubmitLoading(true);

    try {
      if (!authUserId && paymentMethod !== "balance") {
        const guestRes = await fetchWithTimeout("/api/auth/guest-session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: email.trim(),
            turnstileToken: guestTurnstileToken || undefined,
          }),
        });
        const guestPayload = (await guestRes.json().catch(() => null)) as { error?: string } | null;
        if (!guestRes.ok) {
          if (needsGuestTurnstile) {
            setGuestTurnstileToken("");
            setGuestTurnstileResetSignal((v) => v + 1);
          }
          throw new Error(guestPayload?.error || "游客下单通道初始化失败，请稍后重试或登录购买");
        }
      }
      const activeCouponCode = appliedCoupon?.code ?? (couponCode.trim() ? couponCode.trim().toUpperCase() : "");
      const configFingerprint = `${productRow.id}:${selectedDatabaseSkuId ?? ""}:${quantity}:${paymentMethod}:${activeCouponCode}`;
      if (!pendingBalanceOrder && lastConfigFingerprintRef.current && lastConfigFingerprintRef.current !== configFingerprint) {
        clientRequestIdRef.current = createCheckoutClientRequestId();
      }
      lastConfigFingerprintRef.current = configFingerprint;
      if (!clientRequestIdRef.current) {
        clientRequestIdRef.current = createSafeUuid();
      }
      safeSessionStorageSet(
        checkoutSessionKey,
        JSON.stringify({
          requestId: clientRequestIdRef.current,
          orderNo: pendingBalanceOrder?.orderNo ?? null,
          customerEmail: (pendingBalanceOrder?.customerEmail ?? email.trim()) || null,
          skuId: pendingBalanceOrder?.skuId ?? selectedDatabaseSkuId,
        })
      );

      const response = await fetchWithTimeout("/api/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          product_id: productRow.id,
          quantity,
          sku_id: selectedDatabaseSkuId,
          payment_method: paymentMethod,
          ...(activeCouponCode ? { coupon_code: activeCouponCode } : {}),
          client_request_id: clientRequestIdRef.current,
          customer_email: email,
          customer_name: customerName,
          ...(isShippingProduct ? { customer_phone: customerPhone.trim() } : {}),
          shipping_address: isShippingProduct
            ? {
                recipient: customerName.trim(),
                phone: customerPhone.trim(),
                region: shippingRegion.trim(),
                address: shippingAddress.trim(),
              }
            : null,
          agreement_version_ids: agreementPayload,
          agreements: agreementPayload,
          customer_note: [
            hasSku ? `SKU：${selectedSku.label}` : "",
            requiresMuseInviteCode ? `Muse 邀请码：${cleanedMuseCode}` : "",
            isShippingProduct
              ? `收货地址：${shippingRegion.trim() === shippingAddress.trim() ? shippingAddress.trim() : `${shippingRegion.trim()} ${shippingAddress.trim()}`.trim()}`
              : "",
            customerNote,
          ]
            .filter(Boolean)
            .join("\n"),
        }),
      });

      const result = (await response.json().catch(() => null)) as
        | {
            order?: { order_no?: string };
            order_no?: string | null;
            error?: string;
            code?: string;
            request_id?: string;
            warning_code?: string;
            paymentSession?: { paymentType?: string; paymentUrl?: string; submitForm?: PaymentSubmitForm };
          }
        | null;

      const orderNo = result?.order?.order_no ?? result?.order_no ?? null;
      const responseClassification = classifyCheckoutOrderResponse(response.status, result);

      if (!response.ok) {
        const message = result?.error ?? "订单创建失败，请稍后重试";
        if (response.status === 401) {
          navigatingOutRef.current = true;
          router.push(`/login?redirect=${encodeURIComponent(currentCheckoutUrl)}`);
          return;
        }
        if (responseClassification.kind === "balance_insufficient_existing_order") {
          const requestId = responseClassification.requestId ?? clientRequestIdRef.current;
          const existingOrder = {
            orderNo: responseClassification.orderNo,
            requestId,
            customerEmail: email.trim() || null,
            skuId: selectedDatabaseSkuId,
          };
          clientRequestIdRef.current = requestId;
          setPendingBalanceOrder(existingOrder);
          setPaymentDropdownOpen(false);
          setPaymentMethod("balance");
          safeSessionStorageSet(checkoutSessionKey, JSON.stringify(existingOrder));
          setBalanceDialogOpen(true);
          void loadAccountBalance(true);
          return;
        }
        if (responseClassification.kind === "existing_order_payment_error" && paymentMethod === "balance") {
          const requestId = responseClassification.requestId ?? clientRequestIdRef.current;
          const existingOrder = {
            orderNo: responseClassification.orderNo,
            requestId,
            customerEmail: email.trim() || null,
            skuId: selectedDatabaseSkuId,
          };
          clientRequestIdRef.current = requestId;
          setPendingBalanceOrder(existingOrder);
          setPaymentDropdownOpen(false);
          setPaymentMethod("balance");
          safeSessionStorageSet(checkoutSessionKey, JSON.stringify(existingOrder));
          toast.error(message);
          return;
        }
        // Once the API confirms an order number, the idempotent order exists.
        // Continue with that order instead of inviting a second submission.
        if (orderNo) {
          navigatingOutRef.current = true;
          router.push(`/payment?order=${encodeURIComponent(orderNo)}`);
          safeSessionStorageRemove(checkoutSessionKey);
          setPendingBalanceOrder(null);
          return;
        }
        throw new Error(message);
      }

      if (!orderNo) throw new Error("订单创建失败，请稍后重试");

      safeSessionStorageRemove(checkoutSessionKey);
      setPendingBalanceOrder(null);
      navigatingOutRef.current = true;
      if (result?.paymentSession?.submitForm
        && submitPaymentForm(result.paymentSession.submitForm)) return;
      if (
        result?.paymentSession?.paymentType === "redirect"
        && result.paymentSession.paymentUrl
      ) {
        window.location.assign(result.paymentSession.paymentUrl);
        return;
      }
      router.push(`/payment?order=${encodeURIComponent(orderNo)}`);
    } catch (submitError) {
      navigatingOutRef.current = false;
      const submitMessage =
        submitError instanceof Error && submitError.message.trim()
          ? submitError.message.trim()
          : getErrorText(submitError, "订单创建失败，请稍后重试");
      toast.error(submitMessage);
    } finally {
      if (!navigatingOutRef.current) {
        submissionGuardRef.current.finish();
        setSubmitLoading(false);
      }
    }
  };

  const modalActionRow = isModal && (modalCtx?.onShare || modalCtx?.onClose) ? (
    <div data-testid="checkout-modal-right-actions" className="flex w-full shrink-0 items-center justify-between gap-2">
      {modalCtx?.onShare ? (
        <button
          type="button"
          onClick={modalCtx.onShare}
          data-testid="checkout-share-button"
          className={modalStyles.shareActionBtn}
          aria-label="分享商品链接"
        >
          {modalCtx.shareCopied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-600" />
              <span className="text-emerald-700">已复制链接</span>
            </>
          ) : (
            <>
              <Share2 className="h-3.5 w-3.5" />
              <span>分享商品</span>
            </>
          )}
        </button>
      ) : (
        <span />
      )}
      {modalCtx?.onClose ? (
        <button
          type="button"
          onClick={modalCtx.onClose}
          className={modalStyles.closeCircle}
          aria-label="关闭弹窗"
          title="关闭并返回列表"
        >
          <X className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  ) : null;

  const purchaseCardNode = (
    <Card
      id="checkout-purchase-card"
      data-testid="checkout-purchase-panel"
      className={cn(
        "scroll-mt-32 h-auto min-h-0 overflow-hidden !rounded-[26px]",
        isModal ? "lg:flex-1" : "lg:h-full",
        isMobile && "!rounded-none !border-0 !bg-transparent !shadow-none"
      )}
    >
      <CardContent className={cn("flex h-full min-h-0 flex-col bg-white p-4", isMobile && "!bg-transparent !p-1")}>
            <div className="flex min-h-0 flex-1 flex-col gap-3 lg:overflow-hidden">
              {hasSku && skuOptions.length > 1 ? (
                <div
                  data-testid="checkout-sku-scroll"
                  className="min-h-0 flex-initial overflow-y-auto pr-1 sidebar-scroll"
                >
                  <SkuSelector
                    options={skuOptions}
                    selectedSkuId={selectedSku.id}
                    onSelectSku={setSelectedSkuId}
                    disabled={orderConfigurationLocked}
                  />
                </div>
              ) : null}

              <div className={cn("flex shrink-0 flex-col gap-3", !(hasSku && skuOptions.length > 1) && "min-h-0 lg:overflow-y-auto sidebar-scroll")}>
                <div className="shrink-0">
                  <label className="mb-1 block text-xs font-medium">
                    <span className="text-red-500">*</span>联系邮箱
                    {isShippingProduct && (
                      <span className="ml-1 text-[11px] font-normal text-muted-foreground">
                        （用于接收订单及物流发货单号）
                      </span>
                    )}
                  </label>
                  <MarqueePlaceholderInput
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder={
                      isShippingProduct
                        ? "请输入接收物流通知的邮箱"
                        : "请输入接收卡密的邮箱"
                    }
                    className="h-9 rounded-xl border-slate-200/90 bg-slate-50 text-base md:text-sm"
                    overlayClassName="text-xs md:text-sm"
                    disabled={orderConfigurationLocked}
                  />
                </div>

                {isMuseInviteBoostProduct(product) ? (
                  <MuseInviteCodeInput
                    value={museInviteCode}
                    onChange={(nextCode) => setMuseInviteCode(nextCode)}
                    disabled={orderConfigurationLocked}
                    error={museInviteCodeTouched}
                    onBlurComplete={() => setMuseInviteCodeTouched(true)}
                  />
                ) : null}

                <div className="shrink-0">
                  <label htmlFor="checkout-coupon" className="mb-1 block text-xs font-medium">优惠券</label>
                  <div className="flex items-center gap-1.5">
                    <MarqueePlaceholderInput
                      id="checkout-coupon"
                      value={couponCode}
                      onChange={(event) => {
                        setCouponCode(event.target.value);
                        if (appliedCoupon) setAppliedCoupon(null);
                        if (couponError) setCouponError("");
                      }}
                      maxLength={40}
                      autoComplete="off"
                      placeholder="请输入优惠券码"
                      disabled={orderConfigurationLocked || couponLoading}
                      wrapperClassName="flex-1"
                      className="h-9 rounded-xl border-slate-200/90 bg-slate-50 text-base md:text-sm"
                      overlayClassName="text-xs md:text-sm"
                    />
                    {appliedCoupon ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-9 shrink-0 rounded-xl px-2.5 text-xs"
                        disabled={orderConfigurationLocked}
                        onClick={() => {
                          setAppliedCoupon(null);
                          setCouponCode("");
                          setCouponError("");
                        }}
                      >
                        取消
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-9 shrink-0 rounded-xl px-3 text-xs"
                        disabled={orderConfigurationLocked || couponLoading || !couponCode.trim()}
                        onClick={() => void handleApplyCoupon()}
                      >
                        {couponLoading ? "核验中" : "使用"}
                      </Button>
                    )}
                  </div>
                  {appliedCoupon ? (
                    <p className="mt-1 text-[11px] font-medium text-emerald-700">
                      已使用 {appliedCoupon.name}，立减 ¥{appliedCoupon.appliedDiscount.toFixed(2)}（原价 ¥{orderAmount.toFixed(2)} → 实付 ¥{appliedCoupon.finalAmount.toFixed(2)}）
                    </p>
                  ) : couponError ? (
                    <p className="mt-1 text-[11px] text-red-600">{couponError}</p>
                  ) : null}
                </div>

                <div className="shrink-0">
                  <label className="mb-1 block text-xs font-medium">
                    提交信息或备注
                  </label>
                  <MarqueePlaceholderInput
                    value={customerNote}
                    onChange={(event) => setCustomerNote(event.target.value)}
                    placeholder={settings.default_order_note_hint}
                    className="h-9 rounded-xl border-slate-200/90 bg-slate-50 text-base md:text-sm"
                    overlayClassName="text-xs md:text-sm"
                  />
                </div>

                {isShippingProduct ? (
                  <div className="grid shrink-0 grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium">
                        <span className="text-red-500">*</span>收件人姓名
                      </label>
                      <Input
                        value={customerName}
                        onChange={(event) => setCustomerName(event.target.value)}
                        placeholder="收件人姓名"
                        className="h-9 w-full rounded-xl border-slate-200/90 bg-slate-50 px-2.5 text-base md:text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium">
                        <span className="text-red-500">*</span>联系电话
                      </label>
                      <Input
                        value={customerPhone}
                        onChange={(event) => setCustomerPhone(event.target.value)}
                        placeholder="联系电话"
                        inputMode="tel"
                        autoComplete="tel"
                        className="h-9 w-full rounded-xl border-slate-200/90 bg-slate-50 px-2.5 text-base md:text-sm"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-medium">
                        <span className="text-red-500">*</span>详细地址
                      </label>
                      <Input
                        value={shippingAddress}
                        onChange={(event) => {
                          const nextAddress = event.target.value;
                          setShippingAddress(nextAddress);
                          setShippingRegion(nextAddress);
                        }}
                        placeholder="请输入省市区街道门牌等详细收货地址"
                        className="h-9 w-full rounded-xl border-slate-200/90 bg-slate-50 text-base md:text-sm"
                      />
                    </div>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="mt-auto flex shrink-0 flex-col gap-2.5 pt-3">
              <div className="shrink-0 border-t border-border pt-3">
                <div className="mb-1 text-xs font-medium text-muted-foreground">
                  支付方式
                </div>
                <PaymentMethodSelect
                  open={paymentDropdownOpen}
                  selected={paymentMethod}
                  rootRef={paymentDropdownRef}
                  onOpenChange={setPaymentDropdownOpen}
                  onSelect={handleSelectPaymentMethod}
                  channels={paymentChannels}
                  rechargeHref={rechargeReturnTo}
                  isGuestUser={isGuestUser}
                  availableBalance={availableBalance}
                  balanceInsufficient={!isGuestUser && balanceSummary.kind === "ready" && !balanceSummary.sufficient}
                  disabled={productLoading || submitLoading}
                />
                {selectedPaymentUnavailable ? (
                  <p className="mt-1.5 text-xs text-amber-700">
                    该支付方式暂未开放，不会生成二维码、钱包地址或假支付结果。
                  </p>
                ) : null}
                {selectedPaymentChannel?.providerExternalFeeDisclosure ? (
                  <div className="sr-only" aria-hidden="true">
                    {selectedPaymentChannel.providerExternalFeeDisclosure}
                    <ExternalCashierFeeSummary principal={orderAmount} provider={selectedPaymentChannel.provider} currency={selectedPaymentChannel.currency} />
                  </div>
                ) : null}
                {paymentMethod === "balance" && balanceStatus === "error" ? (
                  <div className="mt-1.5 flex items-center justify-between gap-3 text-xs text-red-700">
                    <span>{balanceError}</span>
                    <button type="button" className="shrink-0 font-medium underline" onClick={() => balanceRequiresLogin ? router.push(`/login?redirect=${encodeURIComponent(currentCheckoutUrl)}`) : void loadAccountBalance()}>
                      {balanceRequiresLogin ? "去登录" : "重新加载"}
                    </button>
                  </div>
                ) : null}
              </div>

              <div id="checkout-submit-feedback" aria-live="polite" className="shrink-0">
                {pendingBalanceOrder ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] leading-4 text-amber-800">
                    原订单 {pendingBalanceOrder.orderNo} 已保留；余额充足后将继续处理该订单，不会创建第二个订单。
                  </div>
                ) : null}
                {needsGuestTurnstile ? (
                  <div className="mt-1.5 rounded-xl border border-orange-100/90 bg-orange-50/40 px-2.5 py-2">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-600">
                      <span>游客安全校验（Cloudflare）</span>
                      {guestTurnstileToken ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200/80">
                          ✓ 已通过
                          <button
                            type="button"
                            onClick={() => {
                              setGuestTurnstileToken("");
                              setGuestTurnstileResetSignal((v) => v + 1);
                            }}
                            className="ml-0.5 text-emerald-600 underline hover:text-emerald-800"
                          >
                            重验
                          </button>
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-400">自动核验中</span>
                      )}
                    </div>
                    <div className={guestTurnstileToken ? "hidden" : "mt-1.5"}>
                      <TurnstileWidget
                        siteKey={guestTurnstileSiteKey}
                        resetSignal={guestTurnstileResetSignal}
                        onVerify={(token) => setGuestTurnstileToken(token)}
                        onExpire={() => setGuestTurnstileToken("")}
                      />
                    </div>
                  </div>
                ) : null}
              </div>

              <div className="shrink-0 border-t border-border pt-2.5">
                {isMuseBoostOrder ? (
                  <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-500">
                    <span>支持点击数字手动输入件数</span>
                    <span className="font-medium text-orange-600">单笔上限 30 件</span>
                  </div>
                ) : null}
                <div data-testid="checkout-submit-controls" className="grid grid-cols-[110px_minmax(0,1fr)] items-center gap-2">
                  <div className="flex h-10 items-center rounded-full border border-border bg-white">
                    <button
                      type="button"
                      className="flex h-10 w-8 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-40"
                      onClick={() => applyQuantityChange(quantity - 1)}
                      disabled={orderConfigurationLocked || quantity <= 1}
                      aria-label="减少购买数量"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      aria-label="购买数量"
                      data-testid="checkout-quantity-input"
                      value={quantityDraft}
                      disabled={orderConfigurationLocked}
                      onFocus={(event) => event.currentTarget.select()}
                      onChange={(event) => {
                        const digits = event.target.value.replace(/[^0-9]/g, "").slice(0, 3);
                        setQuantityDraft(digits);
                        if (digits) {
                          const parsed = Number(digits);
                          if (Number.isFinite(parsed) && parsed >= 1) {
                            setQuantity(Math.min(maxOrderQuantity, Math.floor(parsed)));
                          }
                        }
                      }}
                      onBlur={() => {
                        const parsed = Number(quantityDraft);
                        applyQuantityChange(Number.isFinite(parsed) && parsed >= 1 ? parsed : 1, true);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          const parsed = Number(quantityDraft);
                          applyQuantityChange(Number.isFinite(parsed) && parsed >= 1 ? parsed : 1, true);
                          event.currentTarget.blur();
                        }
                      }}
                      className="h-8 w-[46px] min-w-0 border-0 bg-transparent text-center text-sm font-semibold tabular-nums text-foreground outline-none focus:rounded-md focus:bg-orange-50/70"
                    />
                    <button
                      type="button"
                      className="flex h-10 w-8 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-40"
                      onClick={() => applyQuantityChange(quantity + 1, true)}
                      disabled={orderConfigurationLocked || quantity >= maxOrderQuantity}
                      aria-label="增加购买数量"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>

                  <Button
                    type="button"
                    className="h-10 min-w-0 rounded-full px-3 text-sm font-semibold"
                    onClick={handleSubmit}
                    disabled={productLoading || submitLoading || (Boolean(balanceSubmissionBlockReason) && balanceSubmissionBlockReason !== "BALANCE_INSUFFICIENT")}
                    aria-describedby="checkout-submit-feedback"
                  >
                    <span className="min-w-0 truncate">{submitButtonLabel}</span>
                    <span className="mx-2 h-4 w-px shrink-0 bg-white/50" />
                    <span className="shrink-0 text-base font-semibold tabular-nums">{amountLabel}</span>
                  </Button>
                </div>
              </div>

              <div className="flex min-w-0 shrink-0 items-start gap-2 border-t border-border pt-2.5 text-[11px] leading-4">
                <input
                  id="checkout-agreement-confirmation"
                  type="checkbox"
                  checked={confirmed}
                  onChange={(event) => setConfirmed(event.target.checked)}
                  aria-label="确认已阅读并同意当前订单协议"
                  className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                />
                <div className="min-w-0">
                  <span className="block">我已阅读并同意用户协议、退款政策、</span>
                  <span>交付规则与购买须知，确认订单无误。</span>{" "}
                  <button
                    type="button"
                    className="inline whitespace-nowrap font-medium text-primary underline-offset-4 transition-colors hover:text-primary/80 hover:underline"
                    onClick={() => setTermsOpen(true)}
                  >
                    查看协议
                  </button>
                </div>
              </div>
            </div>
          </CardContent>
          </Card>
  );

  const checkoutBody = (
    <>
      {isModal ? <div className="mb-2.5 flex w-full lg:hidden">{modalActionRow}</div> : null}
      <div
        key={product.id}
        data-testid="checkout-layout"
        className={cn(
          "grid min-h-0 grid-cols-1 gap-3.5 lg:gap-4 lg:grid-cols-[minmax(0,1fr)_var(--checkout-purchase-width)]",
          isModal ? "lg:h-full [--checkout-purchase-width:clamp(320px,calc(28%-20px),372px)]" : "lg:h-[calc(100dvh-84px)]",
          isMobile && "!grid-cols-1 !h-auto !pb-20",
          modalStyles.contentEnter
        )}
      >
        <ProductDetailCard
          product={displayProduct ?? product}
          skuOptions={skuOptions}
          loading={productLoading}
          priceLabel={priceLabel}
          isModal={isModal}
          closeHref={
            safeProductReturnTo(isModal ? modalCtx?.returnTo : searchParams.get("returnTo")) ??
            storedReturnTo ??
            getProductListHref(product)
          }
        />

        {!isMobile ? (
          <div className={cn("flex min-h-0 flex-col", isModal ? "gap-2.5 lg:h-full" : "lg:h-full")}>
            {isModal ? <div className="hidden w-full lg:flex">{modalActionRow}</div> : null}
            {purchaseCardNode}
          </div>
        ) : null}
      </div>

      {isMobile && typeof document !== "undefined"
        ? createPortal(
            <>
              <div
                data-testid="mobile-checkout-sticky-bar"
                style={{ maxWidth: previewWidth ? `${previewWidth >= 412 && previewWidth < 1024 ? Math.round(previewWidth / 1.2) : previewWidth}px` : undefined }}
                className="fixed bottom-0 left-0 right-0 z-[84] mx-auto border-t border-orange-200/85 bg-white/95 px-3.5 py-2.5 pb-[max(10px,env(safe-area-inset-bottom))] shadow-[0_-10px_28px_rgba(92,50,18,0.12)] backdrop-blur-md"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-[19px] font-extrabold leading-none tabular-nums text-primary">
                        {amountLabel}
                      </span>
                      {quantity > 1 ? (
                        <span className="text-[11px] font-semibold text-muted-foreground">
                          ×{quantity}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-1 truncate text-[11px] font-medium text-slate-500">
                      {hasSku && selectedSku
                        ? `已选：${selectedSku.label}`
                        : (displayProduct ?? product).deliveryLabel}
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid="mobile-checkout-open-drawer-btn"
                    onClick={() => setMobileOrderDrawerOpen(true)}
                    disabled={productLoading || (displayProduct ?? product).stockStatus === "out-of-stock"}
                    className={cn(
                      "inline-flex h-10 shrink-0 items-center justify-center rounded-full px-5 text-sm font-bold text-white shadow-[0_6px_16px_rgba(216,88,20,0.28)] transition-all active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-55",
                      (displayProduct ?? product).stockStatus === "out-of-stock"
                        ? "bg-slate-400 shadow-none"
                        : "bg-gradient-to-r from-[#eb6f24] to-[#d85814]"
                    )}
                  >
                    {(displayProduct ?? product).stockStatus === "out-of-stock"
                      ? "暂无库存"
                      : hasSku && skuOptions.length > 1
                        ? "选规格 / 下单"
                        : "立即下单"}
                  </button>
                </div>
              </div>

              <div
                aria-hidden={!mobileOrderDrawerOpen}
                onClick={() => {
                  if (!submitLoading) setMobileOrderDrawerOpen(false);
                }}
                className={cn(
                  "fixed inset-0 z-[86] bg-slate-950/45 backdrop-blur-[3px] transition-opacity duration-200",
                  mobileOrderDrawerOpen ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
                )}
              />

              <div
                data-testid="mobile-checkout-drawer"
                role="dialog"
                aria-modal={mobileOrderDrawerOpen}
                aria-label="选择规格与下单"
                style={{ maxWidth: previewWidth ? `${previewWidth >= 412 && previewWidth < 1024 ? Math.round(previewWidth / 1.2) : previewWidth}px` : undefined }}
                className={cn(
                  "fixed bottom-0 left-0 right-0 z-[87] mx-auto flex max-h-[calc(84dvh/var(--mobile-zoom,1))] flex-col overflow-hidden rounded-t-[24px] border-t border-orange-200/80 bg-[#fffdfa] shadow-[0_-18px_48px_rgba(15,23,42,0.24)] transition-transform duration-240 ease-out",
                  mobileOrderDrawerOpen ? "pointer-events-auto translate-y-0" : "pointer-events-none translate-y-full"
                )}
              >
                <div className="flex shrink-0 flex-col border-b border-orange-100/90 bg-gradient-to-r from-[#fff8ef] via-white to-[#fffaf4] px-4 pb-2.5 pt-2">
                  <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-orange-200/90" aria-hidden="true" />
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-bold text-slate-900">
                        {(displayProduct ?? product).name}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2">
                        <span className="text-base font-extrabold tabular-nums text-primary">
                          {amountLabel}
                        </span>
                        {hasSku && selectedSku ? (
                          <span className="max-w-[200px] truncate rounded-full border border-orange-200/80 bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-orange-800">
                            {selectedSku.label}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMobileOrderDrawerOpen(false)}
                      aria-label="收起下单抽屉"
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-orange-200/75 bg-white text-slate-600 shadow-xs transition-colors active:scale-95"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain touch-pan-y px-3 pb-[max(20px,env(safe-area-inset-bottom))] pt-2.5 [-webkit-overflow-scrolling:touch]">
                  {purchaseCardNode}
                </div>
              </div>
            </>,
            document.body
          )
        : null}

      <TermsDialog open={termsOpen} onOpenChange={setTermsOpen} documents={legalDocuments} error={legalError} loading={legalLoading} />
      <Dialog open={balanceDialogOpen} onOpenChange={setBalanceDialogOpen}>
        <DialogContent overlayClassName="z-[94]" className="z-[95] max-w-sm">
          <DialogHeader>
            <DialogTitle>账户余额不足</DialogTitle>
          </DialogHeader>
          {balanceSummary.kind === "ready" ? (
            <div className="space-y-2 rounded-xl border border-orange-100 bg-orange-50/60 p-4 text-sm">
              <div className="flex justify-between gap-4"><span className="text-muted-foreground">当前余额</span><strong>¥{formatCnyFromCents(balanceSummary.balanceCents)}</strong></div>
              <div className="flex justify-between gap-4"><span className="text-muted-foreground">本次支付</span><strong>¥{orderAmount.toFixed(2)}</strong></div>
              <div className="flex justify-between gap-4 border-t border-orange-100 pt-2 text-orange-700"><span>还需充值</span><strong>¥{formatCnyFromCents(balanceSummary.shortfallCents)}</strong></div>
            </div>
          ) : null}
          {pendingBalanceOrder ? <p className="text-xs leading-5 text-amber-800">订单 {pendingBalanceOrder.orderNo} 已保留，充值返回后将继续使用原订单。</p> : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setBalanceDialogOpen(false)}>取消</Button>
            <Button type="button" onClick={() => router.push(rechargeReturnTo)}>去充值</Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={amountLimitDialogOpen} onOpenChange={setAmountLimitDialogOpen}>
        <DialogContent overlayClassName="z-[94]" className="z-[95] max-w-md">
          <DialogHeader>
            <DialogTitle>单笔支付金额超过 ¥500</DialogTitle>
          </DialogHeader>
          <p className="text-sm leading-6 text-muted-foreground">
            微信、支付宝及支付宝开票单笔上限为 ¥500（含手续费）。当前订单金额已超出限额，请拆单支付，或切换为余额支付 / USDT 支付。
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setAmountLimitDialogOpen(false)}>取消</Button>
            <Button type="button" variant="outline" onClick={() => { setAmountLimitDialogOpen(false); openPublicSupport(); }}>联系客服</Button>
            <Button type="button" variant="outline" onClick={() => { setPaymentMethod("balance"); setAmountLimitDialogOpen(false); }}>使用余额支付</Button>
            <Button type="button" onClick={() => router.push("/products/account-recharge")}>去充值</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );

  if (isModal) {
    return checkoutBody;
  }

  return (
    <PublicLayout mobileNavigationUntilLg viewportLocked={!isMobile} contentClassName={cn("mx-auto max-w-[1520px] py-3 lg:mt-0 lg:overflow-hidden [--checkout-purchase-width:clamp(307px,calc(24vw-33px),339px)]", isMobile && "!h-auto !overflow-visible")}>
      {checkoutBody}
    </PublicLayout>
  );
}

function isValidContactPhone(value: string) {
  const normalized = value.trim();
  const digitCount = normalized.replace(/\D/g, "").length;
  return (
    normalized.length <= 30 &&
    digitCount >= 6 &&
    digitCount <= 20 &&
    /^\+?[0-9][0-9()\s-]*$/.test(normalized)
  );
}

const THIRD_PARTY_CARD_METHODS: Array<{
  code: PaymentMethodCode;
  shortLabel: string;
  feeTag: string;
  isFree: boolean;
  fullRow?: boolean;
}> = [
  { code: "wechat_pay", shortLabel: "微信支付", feeTag: "（3%手续费）", isFree: false },
  { code: "alipay", shortLabel: "支付宝", feeTag: "（3%手续费）", isFree: false },
  { code: "alipay_invoice", shortLabel: "支付宝开票", feeTag: "（8%手续费）", isFree: false, fullRow: true },
  { code: "usdt_bep20", shortLabel: "USDT · BSC", feeTag: "（无手续费）", isFree: true },
  { code: "usdt_trc20", shortLabel: "USDT · TRC", feeTag: "（无手续费）", isFree: true },
];

function getPaymentMethodDisplayMeta(
  code: PaymentMethodCode,
  availableBalance: number | null
): { label: string; feeTag: string; isFree: boolean } {
  if (code === "balance") {
    return {
      label: "余额支付",
      feeTag: availableBalance !== null ? `（可用 ¥${availableBalance.toFixed(2)} · 无手续费）` : "（无手续费）",
      isFree: true,
    };
  }
  const found = THIRD_PARTY_CARD_METHODS.find((item) => item.code === code);
  if (found) return { label: found.shortLabel, feeTag: found.feeTag, isFree: found.isFree };
  const fallback = getPaymentMethodOption(code);
  return { label: fallback?.label ?? "支付方式", feeTag: "", isFree: false };
}

function PaymentMethodSelect({
  open,
  rootRef,
  selected,
  onOpenChange,
  onSelect,
  channels,
  rechargeHref,
  isGuestUser = false,
  availableBalance = null,
  balanceInsufficient = false,
  disabled,
}: {
  open: boolean;
  rootRef: RefObject<HTMLDivElement>;
  selected: PaymentMethodCode;
  onOpenChange: (open: boolean) => void;
  onSelect: (method: PaymentMethodCode) => void;
  channels: PaymentChannel[];
  rechargeHref?: string;
  isGuestUser?: boolean;
  availableBalance?: number | null;
  balanceInsufficient?: boolean;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [hoveredMethod, setHoveredMethod] = useState<PaymentMethodCode | null>(null);
  const selectedMeta = getPaymentMethodDisplayMeta(selected, availableBalance);

  useEffect(() => {
    if (!open) setHoveredMethod(null);
  }, [open]);

  const isMethodAvailable = (code: PaymentMethodCode) => {
    if (code === "balance") return !isGuestUser;
    const option = getPaymentMethodOption(code);
    return Boolean(
      option &&
        ORDER_ENABLED_PAYMENT_METHODS.has(code) &&
        channels.some((channel) => option.channelCodes.includes(channel.code) && channel.enabled)
    );
  };

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (disabled) return;
    if (event.key === "Escape" && open) {
      event.preventDefault();
      onOpenChange(false);
    }
  }

  return (
    <div ref={rootRef} className="relative z-30" onKeyDown={handleKeyDown}>
      <button
        type="button"
        role="combobox"
        data-testid="checkout-payment-trigger"
        className={cn(
          "flex h-12 min-h-[48px] w-full items-center justify-between gap-2.5 rounded-2xl border px-3 py-2 text-left text-sm transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-primary/20",
          open
            ? "border-primary/50 bg-white shadow-sm ring-2 ring-primary/10"
            : "border-[#ead9cc] bg-[#fffaf6] hover:border-primary/40 hover:bg-white"
        )}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls="checkout-payment-method-options"
        onClick={() => onOpenChange(!open)}
        disabled={disabled}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <PaymentMethodIcon method={selected} />
          <span className="flex min-w-0 items-baseline gap-0.5 truncate">
            <span className="truncate font-semibold text-slate-900">{selectedMeta.label}</span>
            {selectedMeta.feeTag ? (
              <span
                className={cn(
                  "shrink-0 text-[11px] font-medium",
                  selectedMeta.isFree ? "text-emerald-600" : "text-slate-500"
                )}
              >
                {selectedMeta.feeTag}
              </span>
            ) : null}
          </span>
        </span>
        <span
          aria-hidden="true"
          className={cn(
            "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-500 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
            open && "rotate-180 text-primary"
          )}
        >
          <svg viewBox="0 0 12 12" className="h-3 w-3 fill-current">
            <path d="M2.2 4.1a.75.75 0 0 1 1.06 0L6 6.84l2.74-2.74a.75.75 0 1 1 1.06 1.06l-3.27 3.27a.75.75 0 0 1-1.06 0L2.2 5.16a.75.75 0 0 1 0-1.06Z" />
          </svg>
        </span>
      </button>

      {/* 细腻平滑展开与回收的支付方式面板 */}
      <div
        id="checkout-payment-method-options"
        role="listbox"
        aria-hidden={!open}
        className={cn(
          "grid transition-[grid-template-rows,opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] origin-top",
          open
            ? "mt-2 grid-rows-[1fr] opacity-100 translate-y-0 scale-100 pointer-events-auto"
            : "mt-0 grid-rows-[0fr] opacity-0 -translate-y-1 scale-[0.985] pointer-events-none"
        )}
      >
        <div className="overflow-hidden">
          <div
            onMouseLeave={() => setHoveredMethod(null)}
            className="rounded-2xl border border-[#ead9cc]/90 bg-[#fffdfb] p-2 shadow-sm"
          >
            {!isGuestUser ? (() => {
              const balanceActive = selected === "balance";
              const balancePreselected = hoveredMethod === "balance" && !balanceActive;
              return (
                <button
                  type="button"
                  role="option"
                  aria-selected={balanceActive}
                  data-preselected={balancePreselected ? "true" : undefined}
                  tabIndex={open ? 0 : -1}
                  onMouseEnter={() => setHoveredMethod("balance")}
                  onFocus={() => setHoveredMethod("balance")}
                  onBlur={() => setHoveredMethod((curr) => (curr === "balance" ? null : curr))}
                  onClick={() => {
                    onSelect("balance");
                    onOpenChange(false);
                  }}
                  className={cn(
                    "group mb-2 flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition-all duration-200 ease-out active:scale-[0.99]",
                    balanceActive
                      ? "border-primary bg-orange-50/90 shadow-xs ring-1 ring-primary/20"
                      : balancePreselected
                        ? "-translate-y-[1px] border-primary/70 bg-gradient-to-r from-orange-50/95 via-orange-50/75 to-amber-50/55 shadow-[0_6px_16px_-10px_rgba(234,88,12,0.45)] ring-2 ring-primary/20"
                        : "border-slate-200/80 bg-white hover:border-primary/60 hover:bg-orange-50/60"
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className={cn("transition-transform duration-200", balancePreselected && "scale-105")}>
                      <PaymentMethodIcon method="balance" />
                    </span>
                    <span className="min-w-0">
                      <span className="flex items-center gap-1 text-xs font-semibold">
                        <span className={cn("transition-colors", (balanceActive || balancePreselected) ? "text-primary" : "text-slate-900")}>
                          余额支付
                        </span>
                        <span className="font-medium text-emerald-600">（无手续费）</span>
                      </span>
                      <span className="mt-0.5 block text-[11px] text-slate-500">
                        {availableBalance !== null
                          ? `当前可用 ¥${availableBalance.toFixed(2)}${balanceInsufficient ? " · 余额不足" : ""}`
                          : "点击核对账户余额"}
                      </span>
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span
                      role="link"
                      tabIndex={open ? 0 : -1}
                      onClick={(event) => {
                        event.stopPropagation();
                        onOpenChange(false);
                        router.push(rechargeHref || "/products/account-recharge");
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          event.stopPropagation();
                          onOpenChange(false);
                          router.push(rechargeHref || "/products/account-recharge");
                        }
                      }}
                      className="shrink-0 cursor-pointer rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 text-[11px] font-semibold text-primary transition hover:border-orange-300 hover:bg-orange-100"
                    >
                      去充值
                    </span>
                    <span
                      aria-hidden="true"
                      className={cn(
                        "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-all duration-200",
                        balanceActive
                          ? "border-primary bg-primary text-white shadow-2xs"
                          : balancePreselected
                            ? "scale-105 border-primary/80 bg-white ring-2 ring-primary/15"
                            : "border-slate-300/80 bg-white/80"
                      )}
                    >
                      {balanceActive ? (
                        <Check className="h-2.5 w-2.5" strokeWidth={3} />
                      ) : balancePreselected ? (
                        <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                      ) : null}
                    </span>
                  </span>
                </button>
              );
            })() : null}

            <div data-testid="checkout-payment-cards" className="grid grid-cols-2 gap-2">
              {THIRD_PARTY_CARD_METHODS.map((card) => {
                const active = selected === card.code;
                const unavailable = !isMethodAvailable(card.code);
                const preselected = !unavailable && hoveredMethod === card.code && !active;
                return (
                  <button
                    key={card.code}
                    id={`checkout-payment-method-${card.code}`}
                    type="button"
                    role="option"
                    aria-selected={active}
                    aria-disabled={unavailable}
                    data-preselected={preselected ? "true" : undefined}
                    disabled={unavailable}
                    tabIndex={open && !unavailable ? 0 : -1}
                    onMouseEnter={() => {
                      if (!unavailable) setHoveredMethod(card.code);
                    }}
                    onFocus={() => {
                      if (!unavailable) setHoveredMethod(card.code);
                    }}
                    onBlur={() => setHoveredMethod((curr) => (curr === card.code ? null : curr))}
                    onClick={() => {
                      if (unavailable) return;
                      onSelect(card.code);
                      onOpenChange(false);
                    }}
                    className={cn(
                      "group relative flex flex-col justify-between rounded-xl border px-2.5 py-2 text-left transition-all duration-200 ease-out active:scale-[0.985]",
                      card.fullRow && "col-span-2",
                      active
                        ? "border-primary bg-orange-50/90 shadow-xs ring-1 ring-primary/20"
                        : preselected
                          ? "-translate-y-[1px] border-primary/70 bg-gradient-to-br from-orange-50/95 via-orange-50/75 to-amber-50/55 shadow-[0_6px_16px_-10px_rgba(234,88,12,0.45)] ring-2 ring-primary/20"
                          : "border-slate-200/85 bg-white hover:border-primary/60 hover:bg-orange-50/60",
                      unavailable && "cursor-not-allowed border-slate-200/60 bg-slate-50/70 opacity-60 hover:translate-y-0 hover:border-slate-200/60 hover:bg-slate-50/70 hover:shadow-none hover:ring-0"
                    )}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className={cn("transition-transform duration-200", preselected && "scale-105")}>
                          <PaymentMethodIcon method={card.code} />
                        </span>
                        <span
                          className={cn(
                            "truncate text-xs font-semibold transition-colors",
                            (active || preselected) ? "text-primary" : "text-slate-900"
                          )}
                        >
                          {card.shortLabel}
                        </span>
                      </span>
                      {!unavailable ? (
                        <span
                          aria-hidden="true"
                          className={cn(
                            "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-all duration-200",
                            active
                              ? "border-primary bg-primary text-white shadow-2xs"
                              : preselected
                                ? "scale-105 border-primary/80 bg-white ring-2 ring-primary/15"
                                : "border-slate-300/75 bg-white/80"
                          )}
                        >
                          {active ? (
                            <Check className="h-2.5 w-2.5" strokeWidth={3} />
                          ) : preselected ? (
                            <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                          ) : null}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-1">
                      <span
                        className={cn(
                          "truncate text-[10px] font-medium",
                          unavailable
                            ? "text-amber-700"
                            : card.isFree
                              ? "text-emerald-600"
                              : preselected
                                ? "text-orange-700/80"
                                : "text-slate-500"
                        )}
                      >
                        {unavailable ? "暂未开放" : card.feeTag}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function PaymentMethodIcon({ method }: { method: PaymentMethodCode }) {
  if (method === "wechat_pay") {
    return (
      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#07C160]/12 text-[#07C160]">
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden="true">
          <path d="M9.5 4C5.36 4 2 6.86 2 10.4c0 2.02 1.1 3.82 2.82 4.99l-.71 2.13 2.47-1.24c.9.25 1.88.39 2.92.39.3 0 .59-.02.88-.05a5.88 5.88 0 0 1-.28-1.78c0-3.28 3.07-5.94 6.86-5.94.28 0 .56.02.83.05C16.92 6.08 13.56 4 9.5 4Zm-2.6 4.9a1.05 1.05 0 1 1 0-2.1 1.05 1.05 0 0 1 0 2.1Zm5.2 0a1.05 1.05 0 1 1 0-2.1 1.05 1.05 0 0 1 0 2.1ZM22 14.84c0-2.86-2.76-5.19-6.16-5.19-3.4 0-6.16 2.33-6.16 5.19 0 2.86 2.76 5.19 6.16 5.19.76 0 1.48-.12 2.15-.33l1.95.98-.56-1.69c1.59-.96 2.62-2.47 2.62-4.15Zm-8.21-.82a.88.88 0 1 1 0-1.76.88.88 0 0 1 0 1.76Zm4.1 0a.88.88 0 1 1 0-1.76.88.88 0 0 1 0 1.76Z" />
        </svg>
      </span>
    );
  }
  if (method === "alipay" || method === "alipay_invoice") {
    return (
      <span className="relative inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#1677FF]/12 text-[#1677FF]">
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden="true">
          <path d="M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm7.85 4.2h-1.7v1.7H7.3v1.35h3.85v1.3H7.8v1.3h6.35c-.5 1.15-1.26 2.15-2.16 2.94-1.36-.56-2.76-.88-3.83-.68-1.15.22-1.91 1.02-1.83 1.97.08.97.97 1.69 2.28 1.69 1.62 0 3.16-.83 4.39-2.09 1.72.77 3.85 1.64 5.7 2.09V16.6c-1.48-.36-3.18-.97-4.5-1.52.89-1.08 1.62-2.36 2.1-3.53h-1.62v-1.3h2.97V8.9h-3.8V7.2Zm-3.85 9.1c.73-.1 1.56.11 2.34.43-.84.71-1.78 1.14-2.67 1.14-.7 0-1.13-.29-1.15-.69-.02-.43.47-.75 1.48-.88Z" />
        </svg>
        {method === "alipay_invoice" ? (
          <span className="absolute -bottom-1 -right-1 flex h-2.5 w-2.5 items-center justify-center rounded-full bg-orange-500 text-[7px] font-bold leading-none text-white ring-1 ring-white">
            票
          </span>
        ) : null}
      </span>
    );
  }
  if (method === "usdt_bep20") {
    return (
      <span className="relative inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#26A17B]/12 text-[#26A17B]">
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden="true">
          <path d="M12 2L4.5 6.3v11.4L12 22l7.5-4.3V6.3L12 2Zm3.9 7.1h-2.8v1.65c1.94.13 3.4.55 3.4 1.06 0 .52-1.46.94-3.4 1.07V17h-2.2v-4.12c-1.94-.13-3.4-.55-3.4-1.07 0-.51 1.46-.93 3.4-1.06V9.1H8.1V7.2h7.8v1.9Z" />
        </svg>
        <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-[#F0B90B] ring-1 ring-white" />
      </span>
    );
  }
  if (method === "usdt_trc20") {
    return (
      <span className="relative inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#26A17B]/12 text-[#26A17B]">
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden="true">
          <path d="M12 2L4.5 6.3v11.4L12 22l7.5-4.3V6.3L12 2Zm3.9 7.1h-2.8v1.65c1.94.13 3.4.55 3.4 1.06 0 .52-1.46.94-3.4 1.07V17h-2.2v-4.12c-1.94-.13-3.4-.55-3.4-1.07 0-.51 1.46-.93 3.4-1.06V9.1H8.1V7.2h7.8v1.9Z" />
        </svg>
        <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-[#EF0027] ring-1 ring-white" />
      </span>
    );
  }
  if (method === "balance") {
    return (
      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-orange-500/12 text-primary">
        <Wallet className="h-3.5 w-3.5" />
      </span>
    );
  }
  return (
    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-600">
      <CreditCard className="h-3.5 w-3.5" />
    </span>
  );
}

function TermsDialog({
  open,
  onOpenChange,
  documents,
  loading,
  error,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  documents: LegalDocument[];
  loading: boolean;
  error: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent overlayClassName="z-[94]" className="z-[95] max-h-[86vh] max-w-3xl overflow-hidden p-0">
        <DialogHeader className="border-b border-border bg-slate-50 px-6 py-5 text-left">
          <DialogTitle className="flex items-center gap-2 text-xl font-bold">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-base">⚠️</span>
            当前下单协议版本
          </DialogTitle>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            请在下单前阅读当前生效的协议版本。订单创建后会保存本次确认的协议版本和内容摘要。
          </p>
        </DialogHeader>

        <div className="max-h-[calc(86vh-120px)] space-y-5 overflow-y-auto px-6 py-5 text-sm leading-7">
          {loading ? <div className="rounded-xl border bg-slate-50 p-4 text-muted-foreground">正在读取当前协议版本...</div> : null}
          {error ? <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">{error}</div> : null}
          {!loading && !error && documents.length ? documents.map((doc) => (
            <section key={doc.id} className="rounded-xl border border-border bg-white p-4">
              <h3 className="mb-1 font-semibold text-foreground">{AGREEMENT_LABELS[doc.document_type] ?? doc.title} v{doc.version}</h3>
              <div className="mb-2 font-mono text-xs text-muted-foreground">Hash: {doc.content_hash.slice(0, 16)}...</div>
              <p className="whitespace-pre-wrap text-muted-foreground">{doc.content}</p>
            </section>
          )) : null}
          {!loading && !error && !documents.length ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-800">当前没有可用协议版本，请联系管理员。</div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
function InlineDetailLoadingCard() {
  return (
    <div
      role="status"
      aria-label="商品详情加载中"
      className={cn("mt-6 space-y-4", modalStyles.loadingBoxEnter)}
    >
      <div className="catalog-placeholder h-28 w-full rounded-2xl border border-orange-100/70" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((idx) => (
          <div
            key={idx}
            className="catalog-placeholder h-24 rounded-2xl border border-orange-100/70"
            style={{ animationDelay: `${(idx + 1) * 50}ms` }}
          />
        ))}
      </div>
    </div>
  );
}

function ProductDetailSkeleton() {
  return <InlineDetailLoadingCard />;
}

function CheckoutLoadingShell({
  isModal = false,
  productName,
  onClose,
}: {
  isModal?: boolean;
  productName?: string | null;
  onClose?: () => void;
} = {}) {
  const inner = (
    <CheckoutModalSkeleton
      isModal={isModal}
      productName={productName}
      onClose={onClose}
      testId="checkout-progressive-loading"
    />
  );
  if (isModal) return inner;
  return (
    <PublicLayout mobileNavigationUntilLg viewportLocked contentClassName="mx-auto max-w-[1520px] py-3 lg:mt-0 lg:overflow-hidden">
      {inner}
    </PublicLayout>
  );
}

function ProductDetailCard({
  product,
  skuOptions,
  loading = false,
  priceLabel,
  closeHref,
  isModal = false,
}: {
  product: Product;
  skuOptions?: SkuOption[];
  loading?: boolean;
  priceLabel: string;
  closeHref: string;
  isModal?: boolean;
}) {
  const router = useRouter();
  const { isMobile } = useMobileStorefront();
  const family = resolveRechargeProductFamily(product);
  const detailScrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollEdges, setScrollEdges] = useState({ top: false, bottom: false });

  useEffect(() => {
    const el = detailScrollRef.current;
    if (!el || isMobile) {
      setScrollEdges({ top: false, bottom: false });
      return;
    }
    const updateEdges = () => {
      const top = el.scrollTop > 8;
      const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 8;
      setScrollEdges((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }));
    };
    updateEdges();
    el.addEventListener("scroll", updateEdges, { passive: true });
    const ro = new ResizeObserver(updateEdges);
    ro.observe(el);
    const contentEl = el.firstElementChild;
    if (contentEl) ro.observe(contentEl);
    return () => {
      el.removeEventListener("scroll", updateEdges);
      ro.disconnect();
    };
  }, [product.id, loading, isMobile, isModal]);

  return (
    <Card data-testid="checkout-product-detail" className={cn("relative h-auto min-h-0 overflow-hidden rounded-b-none lg:h-full", isModal && "!border-0 !bg-transparent !shadow-none !rounded-t-[18px] !rounded-b-none")}>
      {!isModal ? (
        <button
          type="button"
          data-route-loading="true"
          className="absolute right-3 top-3 z-30 inline-flex h-8 items-center gap-1.5 rounded-full border border-orange-200/80 bg-white/95 px-3 text-xs font-semibold text-slate-700 shadow-sm transition-all hover:border-primary/40 hover:bg-orange-50/80 hover:text-primary active:scale-95 sm:right-4 sm:top-4 sm:h-9 sm:px-3.5 sm:text-[13px]"
          onClick={() => {
            // 点击一次立即退出返回分类列表页面，触发顶部横条加载动画
            if (typeof window !== "undefined") {
              window.dispatchEvent(new CustomEvent("jianlian:start-top-loading"));
            }
            router.push(closeHref);
          }}
          aria-label="返回列表"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>返回列表</span>
        </button>
      ) : null}
      {!isMobile ? (
        <div
          aria-hidden="true"
          data-testid="checkout-detail-scroll-fade-top"
          className={cn(
            "pointer-events-none absolute inset-x-0 top-0 z-20 hidden h-10 rounded-t-[18px] transition-opacity duration-300 ease-out lg:block",
            isModal
              ? "bg-transparent"
              : "bg-gradient-to-b from-[#fffdfa] via-[#fffdfa]/85 to-transparent",
            scrollEdges.top ? "opacity-100" : "opacity-0"
          )}
        />
      ) : null}
      <CardContent
        ref={detailScrollRef}
        data-scroll-fade-top={scrollEdges.top ? "true" : "false"}
        data-scroll-fade-bottom={scrollEdges.bottom ? "true" : "false"}
        className={cn(
          "h-auto p-4 sm:p-6 lg:h-full lg:overflow-y-auto lg:[scrollbar-gutter:stable_both-edges] sidebar-scroll",
          !isMobile && "detail-scroll-fade",
          isModal && "!p-2 sm:!p-3 lg:!pt-4 lg:!pb-3 lg:!pl-3.5 lg:!pr-3",
          isMobile && "!h-auto !overflow-visible !p-1",
          loading && "flex flex-col"
        )}
      >
        <div data-testid="checkout-product-detail-content" className={cn("mx-auto w-full max-w-[1040px]", loading && "flex min-h-0 flex-1 flex-col")}>
        {!isModal ? (
          <div className="mb-3 pr-24 shrink-0 text-xs font-medium text-muted-foreground sm:mb-5 sm:text-sm">
            {product.categoryLabel}
          </div>
        ) : null}

        <div className={cn("grid shrink-0 gap-4 sm:gap-6 lg:grid-cols-[220px_minmax(0,1fr)] lg:items-center", isMobile && "!grid-cols-1 !gap-3.5")}>
          <div className="relative mx-auto aspect-square w-full max-w-[160px] self-center overflow-visible sm:max-w-[220px]">
            <ProductArtwork product={product} />
          </div>

          <div className="min-w-0">
            <h1 className="text-xl font-bold leading-snug sm:text-2xl">{product.name}</h1>
            <p className="mt-2 w-full text-sm leading-relaxed text-muted-foreground sm:mt-3">
              {product.description}
            </p>

            {(() => {
              const categorySlug = String(product.metadata?.categorySlug ?? "").trim().toLowerCase();
              const categoryId = String(product.metadata?.categoryId ?? "").trim();
              const hideProductSales =
                product.category === "gift-cards" ||
                categoryId === "94319387-0291-4e58-b9fd-e25fbdfbfaf1" ||
                categorySlug === "balance" ||
                /礼品卡|充值卡|话费充值|sim\s*卡服务|gift-?card|recharge-?card|itunes/i.test(
                  `${product.categoryLabel ?? ""} ${categorySlug} ${product.name ?? ""} ${product.slug ?? ""}`
                );
              return (
                <div
                  className={cn(
                    "mt-3.5 grid w-full rounded-xl border border-border bg-white sm:mt-5 sm:gap-4 sm:p-5",
                    hideProductSales
                      ? "grid-cols-3 gap-2 p-2.5 sm:p-5"
                      : isMobile
                        ? "grid-cols-2 gap-2.5 p-3"
                        : "grid-cols-2 gap-3 p-3.5"
                  )}
                >
                  {!hideProductSales ? (
                    <DetailMetric
                      label="商品销量"
                      value={`已售 ${computeProductSalesCount({
                        id: product.id,
                        name: product.name,
                        price: product.price,
                        explicitSales: Number(product.metadata?.salesCount ?? 0),
                      })} 件`}
                    />
                  ) : null}
                  <DetailMetric label="商品单价" value={priceLabel} highlight />
                  <DetailMetric
                    label="商品库存"
                    value={product.stockLabel}
                    success={product.stockStatus === "in-stock"}
                    danger={product.stockStatus === "out-of-stock"}
                  />
                  <DetailMetric
                    label="商品发货方式"
                    value={product.deliveryLabel === "物流发货" ? "下单24小时内物流发货" : product.deliveryLabel}
                  />
                </div>
              );
            })()}
          </div>
        </div>

        {loading && !product.description && !product.detail ? (
          <ProductDetailSkeleton />
        ) : family === "chatgpt" ? (
          product.name.includes("成品") || product.id === "946a345e-c0a1-4a6b-a172-f994c6af2194" ? (
            <GptPremadeAccountDetails product={product} />
          ) : (
            <GptRechargeDetails product={product} />
          )
        ) : family === "grok" ? (
          <GrokRechargeDetails product={product} />
        ) : family === "claude" ? (
          <ClaudeRechargeDetails product={product} />
        ) : family === "gemini" ? (
          <GeminiRechargeDetails product={product} />
        ) : family === "muse" ? (
          <MuseProductDetails product={product} />
        ) : product.id === GIFFGAFF_TOPUP_PRODUCT_ID || isSimTopupServiceProduct(product) ? (
          <GiffgaffTopupDetails product={product} skuOptions={skuOptions} />
        ) : isAppleGiftCardProduct(product) ? (
          <AppleGiftCardDetails product={product} skuOptions={skuOptions} />
        ) : resolveGiftCardBrand(product) ? (
          <BrandGiftCardDetails product={product} skuOptions={skuOptions} />
        ) : product.id.startsWith("dig-apple-id-") ? (
          <AppleIdDetails product={product} />
        ) : product.id === "sim-nz-001" || product.name.toLowerCase().includes("one nz") ? (
          <OneNzProductDetails product={product} />
        ) : isGiffgaffSimProduct(product) ? (
          <GiffgaffSimProductDetails product={product} />
        ) : isHahaSimProduct(product) ? (
          <HahaSimProductDetails product={product} />
        ) : isLucky2Product(product) ? (
          <Lucky2ProductDetails product={product} />
        ) : isTMobileProduct(product) ? (
          <TMobileProductDetails product={product} />
        ) : isUltraMobileProduct(product) ? (
          <UltraMobileProductDetails product={product} />
        ) : isAirMobileProduct(product) ? (
          <AirMobileProductDetails product={product} />
        ) : isEncMobileProduct(product) ? (
          <EncMobileProductDetails product={product} />
        ) : isOrangeSimProduct(product) ? (
          <OrangeSimProductDetails product={product} />
        ) : isVodafoneSimProduct(product) ? (
          <VodafoneSimProductDetails product={product} />
        ) : isMovistarSimProduct(product) ? (
          <MovistarSimProductDetails product={product} />
        ) : isEuropeanSimProduct(product) ? (
          <EuropeanSimProductDetails product={product} />
        ) : isRakutenMobileProduct(product) ? (
          <RakutenMobileProductDetails product={product} />
        ) : (
          <div className="mt-8 w-full">
            <h2 className="mb-3 text-base font-semibold">商品详情</h2>
            {product.deliveryMethod === "hybrid" ? (
              <div className="mb-3 rounded-xl border border-amber-200/80 bg-amber-50/80 px-3.5 py-2.5 text-xs font-medium leading-5 text-amber-900">
                本商品为【人工发货】商品，支付成功后客服将在工作时段内按说明为您人工处理并交付，无需等待自动发卡。
              </div>
            ) : null}
            <p className="whitespace-pre-line text-sm leading-7 text-muted-foreground">
              {(() => {
                const rawDetail = product.detail || product.description || "";
                if (product.deliveryMethod === "hybrid") {
                  return rawDetail
                    .replace(/自动发货/g, "人工发货")
                    .replace(/自动交付/g, "人工交付")
                    .replace(/下单即得账号密码信息/g, "下单支付后由客服人工处理并交付账号信息");
                }
                return rawDetail;
              })()}
            </p>
            <div className="mt-4 space-y-2 text-sm font-medium text-red-500">
              <p>请仔细阅读商品说明后再下单。</p>
              <p>卡密/账号/兑换类商品属于一次性商品，售出后不支持无理由退换。</p>
              <p>商品当前库存显示为 0 时，仅展示价格和套餐信息，暂不可购买。</p>
            </div>
          </div>
        )}
        </div>
      </CardContent>
      {!isMobile ? (
        <div
          aria-hidden="true"
          data-testid="checkout-detail-scroll-fade-bottom"
          className={cn(
            "pointer-events-none absolute inset-x-0 bottom-0 z-20 hidden h-12 rounded-b-[18px] transition-opacity duration-300 ease-out lg:block",
            isModal
              ? "bg-transparent"
              : "bg-gradient-to-t from-[#fffdfa] via-[#fffdfa]/88 to-transparent",
            scrollEdges.bottom ? "opacity-100" : "opacity-0"
          )}
        />
      ) : null}
    </Card>
  );
}

function AppleGiftCardDetails({
  product,
  skuOptions,
}: {
  product: Product;
  skuOptions?: SkuOption[];
}) {
  const skus = useMemo(
    () =>
      (skuOptions ?? []).map((option) => ({
        sku_title: option.label,
        sku_code: option.code ?? option.id,
        price: option.rmb,
      })),
    [skuOptions]
  );

  return <AppleGiftCardProductDetails product={product} skus={skus} />;
}

function BrandGiftCardDetails({
  product,
  skuOptions,
}: {
  product: Product;
  skuOptions?: SkuOption[];
}) {
  const skus = useMemo(
    () =>
      (skuOptions ?? []).map((option) => ({
        sku_title: option.label,
        sku_code: option.code ?? option.id,
        price: option.rmb,
      })),
    [skuOptions]
  );

  return <BrandGiftCardProductDetails product={product} skus={skus} />;
}

function GiffgaffTopupDetails({
  product,
  skuOptions,
}: {
  product: Product;
  skuOptions?: SkuOption[];
}) {
  const skus = useMemo(
    () =>
      (skuOptions ?? []).map((option) => ({
        sku_title: option.label,
        sku_code: option.code ?? option.id,
        price: option.rmb,
      })),
    [skuOptions]
  );

  return <SimTopupServiceProductDetails product={product} skus={skus} />;
}

function AppleIdDetails({ product }: { product: Product }) {
  const highlights = [
    {
      icon: ShieldCheck,
      title: "独享成品账号",
      text: "账号独立交付，适合 App Store 海外区应用和游戏下载使用。",
    },
    {
      icon: RefreshCcw,
      title: "带密保可改密",
      text: "交付后可通过密保信息验证身份，建议第一时间修改密码。",
    },
    {
      icon: Smartphone,
      title: "App Store 使用",
      text: "仅建议在 App Store 登录下载，不要登录 iCloud 或设备设置。",
    },
    {
      icon: CheckCircle2,
      title: "账号信息齐全",
      text: "按商品交付账号、密码、密保答案等必要登录信息。",
    },
    {
      icon: Clock3,
      title: "24 小时售后",
      text: "收到账号后请第一时间检查，售后期为商品发货后 24 小时内。",
    },
    {
      icon: Target,
      title: "合规用途",
      text: "仅限合法电商拓客和正常应用下载场景，不提供违法用途支持。",
    },
  ];

  const rules = [
    ["商品内容", `${product.name}，带密保可改密，独享账号。`],
    ["适用场景", "用于 App Store 下载对应地区上架的海外 App 或游戏。"],
    ["交付信息", "发货后请核对账号、密码、密保答案、生日等信息是否完整可用。"],
    ["重要限制", "不要在“设置 / iCloud / 查找”中登录，避免触发设备锁或账号异常。"],
    ["售后期限", "账号类商品售后期为商品发货后 24 小时内，超时请按页面说明处理。"],
  ];

  const steps = [
    ["第一步：下单并接收账号", "选择对应地区 Apple ID 商品，完成下单后获取账号交付信息。"],
    ["第二步：先检查账号信息", "收到后第一时间核对账号、密码、密保答案和生日信息，确认能正常验证。"],
    [
      "第三步：建议先修改密码",
      <>
        打开{" "}
        <a
          href="https://appleid.apple.com/"
          target="_blank"
          rel="noreferrer"
          className="font-semibold text-sky-700 underline underline-offset-4 hover:text-sky-600"
        >
          appleid.apple.com
        </a>
        ，使用密保问题、答案和生日验证后修改为自己的新密码。
      </>,
    ],
    ["第四步：只在 App Store 登录", "打开 App Store，点击右上角头像登录账号；不要在系统设置或 iCloud 登录。"],
    ["第五步：下载目标 App", "搜索并下载需要的海外 App 或游戏。付费或订阅类 App 需自行充值或绑定支付方式。"],
  ];

  const notices = [
    "登录时如出现“升级账号安全性”等提示，请选择其他选项或暂不升级，避免绑定到非本人设备。",
    "已安装 App 若提示需要原 ID 更新，可卸载后使用当前账号重新下载。",
    "搜索不到 App 时，请先确认该 App 是否在当前账号地区上架。",
    "账号或密码错误时，请确认是在 App Store 内登录，并检查复制内容是否包含空格。",
    "用户登录 iCloud、频繁切换地区/设备、批量改密或违规使用导致的异常，不在售后范围内。",
  ];

  const faqs = [
    ["可以登录 iCloud 吗？", "不可以。该商品仅建议用于 App Store 下载，登录 iCloud 或“查找”可能导致设备锁或账号异常。"],
    ["可以修改密码吗？", "可以，建议收到账号后第一时间通过 appleid.apple.com 使用密保信息修改密码。"],
    ["是否独享？", "Apple ID 商品为独享账号，交付后请尽快检查并按说明修改密码。"],
    ["为什么老 App 要原 ID 更新？", "App 会绑定首次下载时使用的 Apple ID，遇到这种情况可卸载后用当前账号重新下载。"],
  ];

  return (
    <div className="mt-8 w-full space-y-5">
      <section className="overflow-hidden rounded-2xl border border-sky-200 bg-white">
        <div className="relative bg-gradient-to-br from-sky-500 via-blue-600 to-blue-900 px-6 py-8 text-white">
          <div className="inline-flex rounded-full border border-white/30 bg-white/15 px-3 py-1 text-xs font-semibold">
            海外 App Store | 即买即用
          </div>
          <h2 className="mt-4 text-3xl font-black tracking-tight">
            Apple ID 独享成品账号
          </h2>
          <p className="mt-2 text-base font-semibold text-sky-100">
            带密保可改密，适合海外 App / 游戏下载
          </p>
          <p className="mt-4 max-w-3xl text-sm leading-7 text-sky-50/90">
            本商品面向 App Store 下载使用场景。下单前请确认目标 App 在对应地区上架，收到账号后请第一时间检查并按说明使用。
          </p>
        </div>

        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          {highlights.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-xl border border-sky-100 bg-sky-50/50 p-4 text-center"
              >
                <Icon className="mx-auto h-7 w-7 text-sky-700" />
                <div className="mt-2 text-sm font-semibold text-slate-950">
                  {item.title}
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  {item.text}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      <section className="rounded-2xl border border-sky-200 bg-white p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <ShieldCheck className="h-5 w-5 text-sky-700" />
          商品说明与交付规则
        </h3>
        <div className="mt-4 space-y-3">
          {rules.map(([label, text]) => (
            <div
              key={String(label)}
              className="rounded-xl border border-sky-100 bg-sky-50/30 px-4 py-3 text-sm leading-6"
            >
              <span className="font-semibold text-slate-950">{label}：</span>
              <span className="text-slate-600">{text}</span>
            </div>
          ))}
          <div className="rounded-xl bg-amber-50 px-4 py-3 text-sm font-medium leading-6 text-amber-800">
            温馨提示：请勿用于共享账号、二次转售、违规注册或任何违法用途。
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-sky-200 bg-white p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <CheckCircle2 className="h-5 w-5 text-sky-700" />
          使用方法
        </h3>
        <div className="mt-4 space-y-3">
          {steps.map(([title, text]) => (
            <div
              key={String(title)}
              className="rounded-xl border border-sky-100 bg-sky-50/30 px-4 py-3"
            >
              <div className="text-sm font-semibold text-slate-950">
                {title}
              </div>
              <p className="mt-1 text-sm leading-6 text-slate-600">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-rose-200 bg-rose-50/60 p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-rose-700">
          <Clock3 className="h-5 w-5" />
          售后与风险提示
        </h3>
        <ul className="mt-3 space-y-2 text-sm leading-6 text-slate-700">
          {notices.map((item) => (
            <li key={item} className="flex gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-2xl border border-sky-200 bg-white p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <Target className="h-5 w-5 text-sky-700" />
          快速 FAQ
        </h3>
        <div className="mt-4 space-y-3">
          {faqs.map(([question, answer]) => (
            <details
              key={question}
              className="rounded-xl border border-sky-100 bg-sky-50/30 px-4 py-3"
            >
              <summary className="cursor-pointer text-sm font-semibold text-slate-950">
                {question}
              </summary>
              <p className="mt-2 text-sm leading-6 text-slate-600">{answer}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}

function GptPremadeAccountDetails({ product }: { product: Product }) {
  const accountHighlights = [
    {
      icon: Sparkles,
      title: "Plus 尊享权益",
      desc: "包含 GPT-4o / GPT-4 / o1 全模型使用权，DALL-E 3 绘图、高级数据分析及联网搜索能力。",
    },
    {
      icon: ShieldCheck,
      title: "官方纯正成品号",
      desc: "质保 1 天（稳定批次部分已存活 20 天+），纯正一手海外家宽独享注册，发货即用。",
    },
    {
      icon: Zap,
      title: "独立独享交付",
      desc: "交付独享账号、密码以及配套邮箱，一人一号，可自行绑定手机号与修改密码。",
    },
    {
      icon: Clock3,
      title: "自动秒级发货",
      desc: "下单后系统自动分配卡密账号并展示在订单页面，无需繁琐等待人工发货。",
    },
  ];

  const specs = [
    ["商品名称", product.name],
    ["账号规格", "ChatGPT Plus 官方订阅独享成品号（含配套邮箱及初始登录凭证）"],
    ["质保服务", "首发激活质保 24 小时（部分批次已稳定存活 20 天以上；正常使用不滥用 API 可长久续费）"],
    ["交付格式", "账号/邮箱 ---- 密码 ---- 2FA 动态密钥 ---- 辅助邮箱密码"],
    ["网络环境要求", "必须使用正规、纯净的海外节点（如美区、新加坡、日本等住宅或正规代理），切忌香港/大陆/频繁变动节点"],
    ["推荐配置", "配合指纹浏览器独立环境或无痕浏览器窗口使用，杜绝多账号共用同一浏览器缓存导致风控关联"],
  ];

  return (
    <div className="mt-8 w-full space-y-6">
      {/* 1. 第一栏：产品介绍和特点 */}
      <section className="relative overflow-hidden rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-emerald-500/10 via-emerald-500/5 to-teal-500/10 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-100/80 px-3 py-1 text-xs font-semibold text-emerald-800">
            <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
            官方独享 · 独立成品
          </span>
          <span className="text-xs font-semibold text-emerald-700">
            {product.deliveryMethod === "hybrid" ? "人工发货" : "自动发货"} · 质保 24 小时
          </span>
        </div>
        <h2 className="mt-3 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
          {product.name}
        </h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          已开通 ChatGPT Plus 会员服务，独享账号直接上手使用。纯手工家宽环境注册，无共享风险，支持修改密码与长期保号。
        </p>

        {/* 亮点卡片网格 */}
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {accountHighlights.map((item, idx) => {
            const Icon = item.icon;
            return (
              <div key={idx} className="flex items-start gap-3 rounded-xl border border-white/80 bg-white/70 p-3.5 shadow-sm backdrop-blur-sm">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-600">
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900">{item.title}</div>
                  <div className="mt-0.5 text-xs leading-5 text-slate-500">{item.desc}</div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 2. 第二栏：商品详细规格与交付标准 */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6">
        <h3 className="text-base font-bold text-slate-900">商品详细规格与交付标准</h3>
        <div className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-100 text-xs sm:text-sm">
          {specs.map(([label, value], i) => (
            <div key={i} className="flex flex-col gap-1 p-3.5 sm:flex-row sm:items-center sm:gap-4">
              <span className="w-28 shrink-0 font-semibold text-slate-500">{label}</span>
              <span className="font-medium text-slate-800">{value}</span>
            </div>
          ))}
        </div>
      </section>

      {/* 3. 第三栏：发货格式说明 */}
      <section className="rounded-2xl border border-emerald-200/90 bg-gradient-to-br from-emerald-50 via-teal-50/40 to-white p-5 shadow-sm sm:p-6">
        <div className="flex items-center gap-2 text-emerald-800">
          <KeyRound className="h-5 w-5 text-emerald-600" />
          <h3 className="text-base font-bold text-slate-900">独享交付标准与发货格式说明</h3>
        </div>
        <p className="mt-1 text-xs text-slate-600 sm:text-sm">
          下单完成后，系统自动生成卡密。标准发货内容包含 4 段关键信息（以四个横杠 ---- 分隔）：
        </p>

        <div className="mt-3 overflow-x-auto rounded-xl border border-emerald-200 bg-white/95 p-3.5 font-mono text-xs text-slate-800 shadow-inner">
          <div className="text-slate-400">// 独享成品号标准交付格式</div>
          <div className="mt-1 font-semibold text-emerald-700">
            user_example@gmail.com ---- Passwd1234 ---- 3H5HRIM7SZHRFSJ22YMHO ---- EmailPasswd
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 sm:grid-cols-4">
            <div>① 账号/登录邮箱</div>
            <div>② 登录初始密码</div>
            <div>③ 2FA 动态安全密钥</div>
            <div>④ 辅助邮箱初始密码</div>
          </div>
        </div>

        <div className="mt-3.5 flex flex-wrap items-center gap-3 text-xs text-emerald-800">
          <span className="inline-flex items-center gap-1 font-medium">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            一人一号独立独享
          </span>
          <span className="inline-flex items-center gap-1 font-medium">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            支持修改密码与改绑 2FA
          </span>
          <span className="inline-flex items-center gap-1 font-medium">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            绝无二次销售或共享合租
          </span>
          <a
            href="/tools?tool=2fa"
            target="_blank"
            rel="noopener noreferrer"
            className="ml-auto inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-white px-2.5 py-0.5 font-semibold text-emerald-700 transition hover:border-emerald-300 hover:bg-emerald-50"
          >
            打开本站 2FA 解码工具 →
          </a>
        </div>
      </section>

      {/* 4. 第四栏：质保服务 */}
      <section className="rounded-2xl border border-sky-200/90 bg-gradient-to-br from-sky-50 via-blue-50/40 to-white p-5 shadow-sm sm:p-6">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-sky-600" />
          <h3 className="text-base font-bold text-slate-900">24 小时首发包换服务承诺</h3>
        </div>
        <p className="mt-1 text-xs text-slate-600 sm:text-sm">
          本站所售成品号均为正规纯净一手注册，为您提供放心的售后质保保障：
        </p>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-sky-100 bg-white/90 p-3.5 shadow-2xs">
            <div className="text-xs font-bold text-sky-900">密码/账号异常包换</div>
            <div className="mt-1 text-xs leading-5 text-slate-500">
              收号 24 小时内首次登录若提示密码错误或邮箱不存在，联系客服即刻换新。
            </div>
          </div>
          <div className="rounded-xl border border-sky-100 bg-white/90 p-3.5 shadow-2xs">
            <div className="text-xs font-bold text-sky-900">2FA 验证码异常包换</div>
            <div className="mt-1 text-xs leading-5 text-slate-500">
              若提供的 2FA 密钥计算验证码无法通过系统校验，质保期内无条件更换新凭证。
            </div>
          </div>
          <div className="rounded-xl border border-sky-100 bg-white/90 p-3.5 shadow-2xs">
            <div className="text-xs font-bold text-sky-900">首次登录风控包换</div>
            <div className="mt-1 text-xs leading-5 text-slate-500">
              在合规海外网络环境下，若首登发现账号在交付前已被官方注销，补发全新账号。
            </div>
          </div>
        </div>
      </section>

      {/* 5. 第五栏：教程直达引导横幅 (简单清爽，查阅教程) */}
      <ChatGptGuideHeroBanner actionText="查阅教程" />

      {/* 6. 第六栏：注意事项 */}
      <section className="rounded-2xl border border-amber-200/80 bg-amber-50/40 p-5 shadow-sm sm:p-6">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-5 w-5 text-amber-600" />
          <h3 className="text-base font-bold text-slate-900">注意事项</h3>
        </div>
        <p className="mt-1 text-xs text-slate-600 sm:text-sm">
          OpenAI 封号 99% 源于「黑名单节点 IP 污染」与「多账号同一浏览器指纹混用」，请严格遵守以下防封规范：
        </p>

        <div className="mt-4 space-y-3">
          <div className="rounded-xl border border-amber-100 bg-white/90 p-3.5 text-xs sm:text-sm">
            <strong className="text-amber-900">1. 节点纯净度是生命线：</strong>
            <span className="text-slate-600">
              绝不使用公共免费节点或高风险共享数据中心节点。推荐美、日、新等合规优质住宅或正规独享节点，切忌短时间内在不同国家地区频繁跳跃漂移！
            </span>
          </div>
          <div className="rounded-xl border border-amber-100 bg-white/90 p-3.5 text-xs sm:text-sm">
            <strong className="text-amber-900">2. 指纹浏览器独立环境隔离：</strong>
            <span className="text-slate-600">
              严禁在同一普通浏览器窗口下同时登录多个账号！推荐使用防关联指纹浏览器（如 AdsPower、Hubstudio）或 Chrome 独立 Profile 专属配置独立使用。
            </span>
          </div>
          <div className="rounded-xl border border-amber-100 bg-white/90 p-3.5 text-xs sm:text-sm">
            <strong className="text-amber-900">3. 新号前 24 小时平稳过渡：</strong>
            <span className="text-slate-600">
              首次登录后建议先进行常规轻量提问（正常对话 2-3 轮），切忌刚拿到就立即挂载高并发批量自动化脚本或尝试极端敏感提问。
            </span>
          </div>
          <div className="rounded-xl border border-amber-100 bg-white/90 p-3.5 text-xs sm:text-sm">
            <strong className="text-amber-900">4. 遇抽检接码使用实体 SIM 卡：</strong>
            <span className="text-slate-600">
              若遇到 OpenAI 官方抽检短信验证，切勿使用公共免费临时虚拟接码平台。可搭配本站真实海外实体 SIM 卡（如英国 giffgaff、新西兰 One NZ）0 月租高信誉接码。
            </span>
            <div className="mt-2.5 flex flex-wrap items-center gap-2 pt-1">
              <a
                href="https://chatgpt.com/zh-Hans-CN/download/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-slate-800"
              >
                <Download className="h-3 w-3" />
                <span>官方客户端下载</span>
              </a>
              <Link
                href="/products/sim-cards"
                className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-amber-600"
              >
                <Smartphone className="h-3 w-3" />
                <span>选购国际 SIM 卡接码</span>
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 7. 第七栏：成品号常见疑问与售后速查 (FAQ) */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6">
        <h3 className="text-base font-bold text-slate-900">成品号常见疑问与售后速查 (FAQ)</h3>
        <div className="mt-4 space-y-3 text-xs leading-6 text-slate-600 sm:text-sm">
          <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3.5">
            <div className="font-bold text-slate-900">Q: 账号是永久的吗？能改成我自己的邮箱吗？</div>
            <div className="mt-1 text-slate-600">
              交付的是独立独享账号与配套邮箱。OpenAI 官方目前不支持直接更改主登录邮箱，但您可以完全修改登录密码、绑定个人独享 2FA 密钥以及绑定您自己的手机号，实现 100% 独享安全控制权。
            </div>
          </div>
          <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3.5">
            <div className="font-bold text-slate-900">Q: 为什么有时打开页面提示 "Access denied" (403)？</div>
            <div className="mt-1 text-slate-600">
              这是 OpenAI 安全防护系统对您当前网络出口 IP 的临时拦截，与账号本身无关。请切换至纯净稳定的海外网络环境，或开启浏览器无痕窗口重新刷新即可正常访问。
            </div>
          </div>
          <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3.5">
            <div className="font-bold text-slate-900">Q: Plus 质保到期后，下个月还能继续充值续费吗？</div>
            <div className="mt-1 text-slate-600">
              完全可以！到期后可在本站选购「ChatGPT 会员充值」卡密或使用正规海外卡直接续费，所有历史会话、自定义 GPTs 及配置均完整保留。
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function ChatGptGuideHeroBanner({
  title = "需要 ChatGPT 详细图文操作与保号指引？",
  subtitle = "含首登验码、修改密码、2FA 密钥换绑、剔除陌生设备及全套防封养号核心指南",
  actionText = "查阅教程",
}: {
  title?: string;
  subtitle?: string;
  actionText?: string;
}) {
  return (
    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-slate-950 via-slate-900 to-slate-900 p-5 text-white shadow-md sm:p-6 border border-slate-800">
      <div className="absolute -right-12 -top-12 h-44 w-44 rounded-full bg-primary/20 blur-3xl pointer-events-none" />
      <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/20 border border-primary/30 text-primary">
            <BookOpen className="h-5 w-5" />
          </div>
          <div>
            <h4 className="text-base font-bold text-white sm:text-lg">{title}</h4>
            <p className="mt-1 text-xs text-slate-300 sm:text-sm">{subtitle}</p>
          </div>
        </div>
        <Link
          href="/tutorials?topic=chatgpt-guide"
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-primary/90 sm:text-sm"
        >
          <span>{actionText}</span>
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </div>
  );
}

function GptRechargeDetails({ product }: { product: Product }) {
  const steps = [
    {
      num: "1",
      title: "提取专属 CDK 卡密",
      desc: "下单完成后，在订单详情页面或您填写的接收邮箱中复制专属充值兑换卡密。",
    },
    {
      num: "2",
      title: "打开兑换站验证卡密",
      desc: "访问自助兑换系统，在「充值提交」输入框粘贴卡密，先点击【验证 CDK】确认卡密状态。",
      link: {
        text: "访问卡密兑换站",
        url: "https://cdk-card.dajuai.us/",
      },
    },
    {
      num: "3",
      title: "获取 Session 提交充值",
      desc: (
        <>
          网页端登录你的免费版 ChatGPT 账号后，打开{" "}
          <a
            href="https://chatgpt.com/api/auth/session"
            target="_blank"
            rel="noopener noreferrer"
            className="font-bold text-primary underline underline-offset-2 hover:opacity-85"
          >
            获取 Session
          </a>
          ，复制页面返回的全部 JSON（也可只复制 accessToken），粘贴到兑换站并确认提交。
        </>
      ),
    },
    {
      num: "4",
      title: "处理开通会员",
      desc: "系统全自动充值处理，一般 1-3 分钟内即刻生效，登录 Chat GPT 刷新即可点亮会员权益。",
    },
  ];

  return (
    <div className="mt-8 w-full space-y-5">
      {/* 头部品牌横幅：服务亮点与商品说明与交付规则 */}
      <section className="relative overflow-hidden rounded-2xl border border-orange-200/90 bg-gradient-to-br from-orange-500/10 via-amber-500/5 to-orange-500/10 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-300 bg-orange-100/80 px-3 py-1 text-xs font-semibold text-orange-800">
            <Zap className="h-3.5 w-3.5 text-orange-600" />
            服务亮点 · 官方直充自动开通
          </span>
          <span className="text-xs font-semibold text-orange-700">商品说明与交付规则 · 极速兑换</span>
        </div>
        <h2 className="mt-3 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
          {product.name}
        </h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          {product.description || "全自动卡密充值，支持个人免费号升级续费。正规官方渠道结算，畅享 GPT-4o / o1 全模型高速算力与高级数据分析。"}
        </p>
      </section>

      {/* 充值方式对比 */}
      <ChatGptRechargeMethodComparison />

      {/* 兑换流程 4 步（使用方法） */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-500 text-white">
            <Zap className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">🧾 4 步极简自助充值兑换流程（使用方法）</h3>
            <p className="text-xs text-slate-500">直连自动兑换站，卡密验证后 1-3 分钟全自动开通</p>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {steps.map((st) => (
            <div key={st.num} className="flex items-start gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-4">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-xs font-bold text-white shadow-2xs">
                {st.num}
              </span>
              <div className="min-w-0 flex-1">
                <h4 className="text-xs font-bold text-slate-900 sm:text-sm">{st.title}</h4>
                <div className="mt-1 text-xs leading-5 text-slate-600">{st.desc}</div>
                {st.link ? (
                  <a
                    href={st.link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary underline underline-offset-2 hover:opacity-80"
                  >
                    <span>{st.link.text}</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 下单前自检清单（适用场景） */}
      <section className="rounded-2xl border border-amber-200/90 bg-gradient-to-br from-amber-50/60 via-orange-50/30 to-white p-5 shadow-sm sm:p-6">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-5 w-5 text-amber-600" />
          <h3 className="text-base font-bold text-slate-900">✅ 使用范围与适用场景（下单前请自检）</h3>
        </div>
        <p className="mt-1 text-xs text-rose-600 font-semibold sm:text-sm">
          不满足条件请不要提交，本商品不可覆盖已有订阅：
        </p>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-emerald-200/80 bg-white/95 p-4 shadow-2xs">
            <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800 sm:text-sm">
              <span className="text-emerald-600 font-black">✔</span>
              <span>仅限免费版账号</span>
            </div>
            <p className="mt-1.5 text-xs leading-5 text-slate-600">
              当前必须是没有任何订阅的免费版 ChatGPT 账号，或卡付充值到期的账号（免费账号均可正常开通；iOS 全区充值可覆盖，卡付不可覆盖）。
            </p>
          </div>

          <div className="rounded-xl border border-rose-200/80 bg-white/95 p-4 shadow-2xs">
            <div className="flex items-center gap-1.5 text-xs font-bold text-rose-800 sm:text-sm">
              <span className="text-rose-600 font-black">✘</span>
              <span>不可覆盖已有订阅</span>
            </div>
            <p className="mt-1.5 text-xs leading-5 text-slate-600">
              账号当前已有 Go、Plus、Pro 或其他有效订阅，不能用本商品覆盖或升级。提交了也不会按覆盖处理。
            </p>
          </div>
        </div>
      </section>

      {/* 教程直达横幅 */}
      <ChatGptGuideHeroBanner
        title="需要账户保号与使用环境配置指导？"
        subtitle="查阅 ChatGPT 账号安全防封、海外节点选择、多设备登录与保号指南"
        actionText="查阅教程"
      />

      {/* 常见问题 FAQ */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-center gap-2">
          <HelpCircle className="h-5 w-5 text-orange-500" />
          <h3 className="text-base font-bold text-slate-900">❓ 常见问题 FAQ</h3>
        </div>
        <div className="mt-4 space-y-3">
          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
            <h4 className="text-xs font-bold text-slate-900 sm:text-sm">▼ Q1：怎么完成充值？</h4>
            <p className="mt-1.5 text-xs leading-5 text-slate-600 sm:text-sm">
              打开兑换站{" "}
              <a
                href="https://cdk-card.dajuai.us/"
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-primary underline underline-offset-2 hover:opacity-85"
              >
                https://cdk-card.dajuai.us/
              </a>
              ，先验证 CDK，再提交 Session。Session 获取方式：网页登录 ChatGPT 后访问{" "}
              <a
                href="https://chatgpt.com/api/auth/session"
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-primary underline underline-offset-2 hover:opacity-85"
              >
                https://chatgpt.com/api/auth/session
              </a>
              ，复制返回的全部 JSON 或 accessToken。
            </p>
          </div>

          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
            <h4 className="text-xs font-bold text-slate-900 sm:text-sm">▼ Q2：有账单可以查吗？</h4>
            <p className="mt-1.5 text-xs leading-5 text-slate-600 sm:text-sm">
              有。正规卡充，带官方账单。可在 GPT 官网下载：左下角头像 → 设置 → 账单 → 查看。
            </p>
          </div>

          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
            <h4 className="text-xs font-bold text-slate-900 sm:text-sm">▼ Q3：质保多久？掉订阅怎么处理？</h4>
            <p className="mt-1.5 text-xs leading-5 text-slate-600 sm:text-sm">
              充值成功后质保30日订阅。质保期内掉订阅，按剩余天数退赔。
            </p>
          </div>

          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
            <h4 className="text-xs font-bold text-slate-900 sm:text-sm">▼ Q4：充值未到账怎么办？</h4>
            <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-xs leading-5 text-slate-600 sm:text-sm">
              <li>网页版刷新网页，查看右下角头像下方有没有出现相应权益</li>
              <li>在 Jianlian.shop 我的订单里查询充值订单卡密，到兑换站查询充值账号是否有误</li>
              <li>自查左下角头像 → 设置 → 账单 → 查看。有没有相对应的充值记录</li>
              <li>自查后没有请联系人工客服，协助查询</li>
            </ol>
          </div>
        </div>
      </section>

      {/* 售后与注意事项 */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6">
        <h3 className="text-base font-bold text-slate-900">售后与注意事项（售后保障与温馨提示）</h3>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-xs leading-6 text-slate-600 sm:text-sm">
          <li>卡密为一次性官方兑换凭证，发货后请尽快前往兑换站完成充值。</li>
          <li>充值前请仔细核对兑换站输入的账号邮箱，避免误充至其他账号。</li>
          <li>如遇兑换站提示卡密异常或账号充值超时，请保留订单详情随时联系在线客服优先排查处理。</li>
        </ul>
      </section>
    </div>
  );
}

function GrokRechargeDetails({ product }: { product: Product }) {
  const highlights = [
    {
      icon: Zap,
      title: "自动充值，稳定到账",
      text: "下单后进入 Grok 充值地址自助兑换，系统自动完成 Grok Super 充值。",
    },
    {
      icon: Sparkles,
      title: "Grok Super 充值",
      text: "印度区 iOS Grok Super 充值 30 刀，支持安卓、iOS 和网页端使用。",
    },
    {
      icon: Smartphone,
      title: "安卓 / iOS 通用",
      text: "同一账号可在安卓、iOS、网页端登录查看 Super 状态。",
    },
    {
      icon: CheckCircle2,
      title: "卡密永久有效",
      text: "未使用卡密永久有效，不会过期；兑换成功后按 Grok Super 规则生效。",
    },
    {
      icon: RefreshCcw,
      title: "支持提前续费",
      text: "无需等会员到期，可提前续费，会覆盖剩余时间并继续累计。",
    },
    {
      icon: Target,
      title: "30 天保障",
      text: "质保 30 天不掉订阅，掉订阅按天退差价。",
    },
  ];

  const rules = [
    ["商品内容", `${product.name}，印度区 iOS 充值，安卓 / iOS 通用。`],
    [
      "充值地址",
      <RechargeLink key="grok-recharge-link" href="https://aikkcc.com/" />,
    ],
    ["发货模式", "购买后获得充值卡密，未使用卡密永久有效，不会过期。"],
    ["到账说明", "充值完成后通常会自动到账；如长时间未到账，请先核对账号信息，再联系在线客服处理。"],
  ];

  const steps = [
    ["第一步：下单购买", `选择 ${product.name} 商品并完成下单。`],
    [
      "第二步：打开充值页面",
      <>
        访问充值地址{" "}
        <RechargeLink href="https://aikkcc.com/" /> 进入 Grok 兑换页面。
      </>,
    ],
    ["第三步：自助兑换", "在兑换页面填写卡密和 Grok 账号充值信息，确认无误后提交。"],
    ["第四步：等待到账", "提交后系统自动完成充值，到 Grok 官网或 App 查看 Super 状态。"],
  ];

  const troubleshooting = [
    "如未到账，请先核对 Grok 账号信息是否填写正确。",
    "必要时退出账号后重新登录，再查看 Grok Super 状态。",
    "常见封号原因包括：批量注册的 3.5 账号、账号共享、频繁更换 IP、敏感问题、翻译敏感话术等，封号通常不是充值本身导致。",
  ];

  return (
    <div className="mt-8 w-full space-y-5">
      <section className="rounded-2xl border border-sky-200 bg-sky-50/70 p-5">
        <div className="inline-flex rounded-full border border-sky-200 bg-white px-3 py-1 text-xs font-semibold text-sky-700">
          Grok Super | CDK 自动充值
        </div>
        <h2 className="mt-3 text-2xl font-bold text-slate-950">
          {product.name}
        </h2>
        <p className="mt-2 max-w-3xl text-sm leading-7 text-slate-600">
          面向已有账号的 Grok Super 自动充值服务。下单后在 Grok 充值页面自助兑换即可自动到账，支持安卓、iOS 和网页端使用。
        </p>
      </section>

      <section className="overflow-hidden rounded-2xl border border-sky-200 bg-white">
        <div className="bg-sky-700 px-5 py-4 text-center text-white">
          <div className="text-xs font-semibold uppercase tracking-wide text-sky-100">
            Service Highlights
          </div>
          <div className="mt-1 text-lg font-bold">自动充值，稳定到账</div>
        </div>
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          {highlights.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-xl border border-sky-100 bg-sky-50/40 p-4 text-center"
              >
                <Icon className="mx-auto h-7 w-7 text-sky-700" />
                <div className="mt-2 text-sm font-semibold text-slate-950">
                  {item.title}
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  {item.text}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      <section className="rounded-2xl border border-sky-200 bg-white p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <ShieldCheck className="h-5 w-5 text-sky-700" />
          商品说明与交付规则
        </h3>
        <div className="mt-4 space-y-3">
          {rules.map(([label, text]) => (
            <div
              key={String(label)}
              className="rounded-xl border border-sky-100 bg-sky-50/30 px-4 py-3 text-sm leading-6"
            >
              <span className="font-semibold text-slate-950">{label}：</span>
              <span className="text-slate-600">{text}</span>
            </div>
          ))}
          <div className="rounded-xl bg-sky-50 px-4 py-3 text-sm font-medium leading-6 text-sky-800">
            温馨提示：充值成功后请及时登录账号查看 Grok Super 状态。
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-sky-200 bg-white p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <CheckCircle2 className="h-5 w-5 text-sky-700" />
          使用方法
        </h3>
        <div className="mt-4 space-y-3">
          {steps.map(([title, text]) => (
            <div
              key={String(title)}
              className="rounded-xl border border-sky-100 bg-sky-50/30 px-4 py-3"
            >
              <div className="text-sm font-semibold text-slate-950">
                {title}
              </div>
              <p className="mt-1 text-sm leading-6 text-slate-600">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-rose-200 bg-rose-50/60 p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-rose-700">
          <Clock3 className="h-5 w-5" />
          售后与注意事项
        </h3>
        <ul className="mt-3 space-y-2 text-sm leading-6 text-slate-700">
          {troubleshooting.map((item) => (
            <li key={item} className="flex gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function ClaudeRechargeDetails({ product }: { product: Product }) {
  const isMaxPlan = product.id.includes("max");
  const planLabel = product.id.includes("20x")
    ? "Claude Max X20"
    : product.id.includes("5x")
      ? "Claude Max X5"
      : "Claude Pro";

  const highlights = [
    {
      icon: Zap,
      title: "CDK 自助兑换",
      text: "下单后获得充值卡密，进入 Claude 充值页面按提示自助兑换。",
    },
    {
      icon: Sparkles,
      title: `${planLabel} 套餐`,
      text: isMaxPlan
        ? "适合高频使用和更高额度需求，按所选 Max 套餐开通。"
        : "适合日常 Claude Pro 使用，支持常规对话、写作和办公场景。",
    },
    {
      icon: Smartphone,
      title: "安卓 / iOS 通用",
      text: "安卓、iOS、网页端账号均可使用，兑换成功后登录账号查看会员状态。",
    },
    {
      icon: CheckCircle2,
      title: "卡密永久有效",
      text: "未使用卡密永久有效，不会过期；兑换成功后按会员周期生效。",
    },
    {
      icon: RefreshCcw,
      title: "支持提前续费",
      text: "无需等会员到期，可提前续费，剩余时间按平台规则覆盖或累计。",
    },
    {
      icon: Target,
      title: "30 天保障",
      text: "质保 30 天不掉订阅，掉订阅按天退差价。",
    },
  ];

  const rules = [
    ["商品内容", `${product.name}，适用于 Claude 会员充值。`],
    [
      "充值地址",
      <RechargeLink key="claude-recharge-link" href="https://aikkcc.com/" />,
    ],
    ["发货模式", "购买后获得充值卡密，未使用卡密永久有效，不会过期。"],
    ["到账说明", "兑换提交后通常会自动处理到账；如长时间未到账，请先核对账号信息，再联系在线客服。"],
    ["适用说明", `${planLabel} 为一次性 CDK 充值商品，售出后不支持无理由退换。`],
  ];

  const steps = [
    ["第一步：下单购买", `选择 ${product.name} 商品并完成下单。`],
    [
      "第二步：打开充值页面",
      <>
        访问充值地址{" "}
        <RechargeLink href="https://aikkcc.com/" /> 进入 Claude 兑换页面。
      </>,
    ],
    ["第三步：自助兑换", "在兑换页面填写卡密和 Claude 账号充值信息，确认无误后提交。"],
    ["第四步：等待到账", `提交后系统自动处理充值，到 Claude 官网或 App 查看 ${planLabel} 状态。`],
  ];

  const troubleshooting = [
    "如未到账，请先核对 Claude 账号信息是否填写正确。",
    "必要时退出账号后重新登录，再查看 Claude 会员状态。",
    "账号共享、频繁更换 IP、敏感问题、异常注册或违规使用导致的账号限制，通常不属于充值本身问题。",
  ];

  return (
    <div className="mt-8 w-full space-y-5">
      <section className="rounded-2xl border border-orange-200 bg-orange-50/70 p-5">
        <div className="inline-flex rounded-full border border-orange-200 bg-white px-3 py-1 text-xs font-semibold text-orange-700">
          Claude | CDK 自动充值
        </div>
        <h2 className="mt-3 text-2xl font-bold text-slate-950">
          {product.name}
        </h2>
        <p className="mt-2 max-w-3xl text-sm leading-7 text-slate-600">
          面向已有账号的 Claude 会员 CDK 充值服务。下单后在充值页面自助兑换，支持安卓、iOS 和网页端使用。
          请按页面提示填写账号信息，提交前仔细核对。
        </p>
      </section>

      <section className="overflow-hidden rounded-2xl border border-orange-200 bg-white">
        <div className="bg-orange-600 px-5 py-4 text-center text-white">
          <div className="text-xs font-semibold uppercase tracking-wide text-orange-100">
            Service Highlights
          </div>
          <div className="mt-1 text-lg font-bold">自助兑换，稳定到账</div>
        </div>
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          {highlights.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-xl border border-orange-100 bg-orange-50/40 p-4 text-center"
              >
                <Icon className="mx-auto h-7 w-7 text-orange-700" />
                <div className="mt-2 text-sm font-semibold text-slate-950">
                  {item.title}
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  {item.text}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      <section className="rounded-2xl border border-orange-200 bg-white p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <ShieldCheck className="h-5 w-5 text-orange-700" />
          商品说明与交付规则
        </h3>
        <div className="mt-4 space-y-3">
          {rules.map(([label, text]) => (
            <div
              key={String(label)}
              className="rounded-xl border border-orange-100 bg-orange-50/30 px-4 py-3 text-sm leading-6"
            >
              <span className="font-semibold text-slate-950">{label}：</span>
              <span className="text-slate-600">{text}</span>
            </div>
          ))}
          <div className="rounded-xl bg-orange-50 px-4 py-3 text-sm font-medium leading-6 text-orange-800">
            温馨提示：充值成功后请及时登录账号查看 Claude 会员状态和订阅到期时间。
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-orange-200 bg-white p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <CheckCircle2 className="h-5 w-5 text-orange-700" />
          使用方法
        </h3>
        <div className="mt-4 space-y-3">
          {steps.map(([title, text]) => (
            <div
              key={String(title)}
              className="rounded-xl border border-orange-100 bg-orange-50/30 px-4 py-3"
            >
              <div className="text-sm font-semibold text-slate-950">
                {title}
              </div>
              <p className="mt-1 text-sm leading-6 text-slate-600">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-rose-200 bg-rose-50/60 p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-rose-700">
          <Clock3 className="h-5 w-5" />
          售后与注意事项
        </h3>
        <ul className="mt-3 space-y-2 text-sm leading-6 text-slate-700">
          {troubleshooting.map((item) => (
            <li key={item} className="flex gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function renderTextWithLinks(text: string) {
  const parts = text.split(/(https?:\/\/[^\s，。、）)]+)/g);
  return parts.map((part, idx) =>
    /^https?:\/\//.test(part) ? (
      <a
        key={idx}
        href={part}
        target="_blank"
        rel="noopener noreferrer"
        className="font-semibold text-primary underline underline-offset-4 break-all hover:text-primary/80"
      >
        {part}
      </a>
    ) : (
      <span key={idx}>{part}</span>
    )
  );
}

function GeminiCustomDetailSections({ detailText }: { detailText: string }) {
  const blocks = detailText
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);

  return (
    <div className="space-y-4">
      {blocks.map((block, index) => {
        const lines = block.split("\n").map((line) => line.trim()).filter(Boolean);
        const firstLine = lines[0] ?? "";
        const headingMatch = firstLine.match(/^【(.+?)】$/);
        const heading = headingMatch ? headingMatch[1] : null;
        const bodyLines = heading ? lines.slice(1) : lines;
        const isHighlightBox = heading && /兑换|使用地址|教程/.test(heading);
        const isWarningBox = heading && /必读|须知|售后|注意/.test(heading);

        return (
          <section
            key={index}
            className={cn(
              "rounded-2xl border p-5",
              isHighlightBox
                ? "border-orange-200 bg-orange-50/60"
                : isWarningBox
                  ? "border-rose-200/80 bg-rose-50/40"
                  : "border-slate-200/90 bg-white"
            )}
          >
            {heading ? (
              <h3
                className={cn(
                  "mb-3 flex items-center gap-2 text-base font-bold",
                  isHighlightBox
                    ? "text-orange-900"
                    : isWarningBox
                      ? "text-rose-700"
                      : "text-slate-900"
                )}
              >
                {isHighlightBox ? (
                  <Zap className="h-4 w-4 text-primary" />
                ) : isWarningBox ? (
                  <ShieldAlert className="h-4 w-4 text-rose-600" />
                ) : (
                  <ShieldCheck className="h-4 w-4 text-indigo-600" />
                )}
                {heading}
              </h3>
            ) : null}
            <div className="space-y-2 text-sm leading-7 text-slate-700">
              {bodyLines.map((line, lineIdx) => (
                <p key={lineIdx}>{renderTextWithLinks(line)}</p>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function GeminiGoogleTutorialFooter() {
  return (
    <section className="mt-6 rounded-2xl border border-blue-200/90 bg-gradient-to-r from-blue-50/90 via-indigo-50/55 to-blue-50/90 p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-xs">
            <BookOpen className="h-4.5 w-4.5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              需要 Google 账号改区、绑卡或扫码降级短信教程？
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              点击前往站内 Google 使用教程中心查看完整图文指引。
            </p>
          </div>
        </div>
        <Link
          href="/tutorials?topic=google-region"
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-blue-700"
        >
          <span>查看 Google 教程</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </section>
  );
}

function GeminiRechargeDetails({ product }: { product: Product }) {
  const isLegacyPixelTemplate = GEMINI_RECHARGE_PRODUCT_IDS.includes(product.id);
  const customDetail = (product.detail || "").trim();

  if (!isLegacyPixelTemplate && customDetail) {
    return (
      <div className="mt-8 w-full space-y-5">
        <GeminiCustomDetailSections detailText={customDetail} />
        <GeminiGoogleTutorialFooter />
      </div>
    );
  }

  const isYearAccount = product.id.includes("1y");
  const planLabel = isYearAccount
    ? "Google One Pro 一年高权重成品号"
    : "Google One Pro Pixel 开通";

  const highlights = [
    {
      icon: Zap,
      title: "自助激活",
      text: "下单后按商品交付信息进入激活网站，自助完成 Google One Pro 激活。",
    },
    {
      icon: Sparkles,
      title: planLabel,
      text: isYearAccount
        ? "适合需要一年期账号权益的用户，按成品号信息交付使用。"
        : "适合 Google One Pro / Gemini 相关权益使用，按 Pixel 开通规则处理。",
    },
    {
      icon: Smartphone,
      title: "多端使用",
      text: "激活后按 Google 账号规则在网页端、安卓和 iOS 端查看对应权益。",
    },
    {
      icon: CheckCircle2,
      title: "按库存发货",
      text: "库存以页面显示为准，库存为 0 或不确定时请先联系在线客服确认。",
    },
    {
      icon: RefreshCcw,
      title: "下单前核对",
      text: "购买前请确认商品类型、账号要求和使用地区，避免买错规格。",
    },
    {
      icon: Target,
      title: "售后核验",
      text: "收到交付信息后请第一时间检查，售后期按商品说明处理。",
    },
  ];

  const rules = [
    ["商品内容", `${product.name}，适用于 Gemini / Google One Pro 相关权益。`],
    [
      "激活网站",
      <RechargeLink key="gemini-recharge-link" href="https://aikkcc.com/" />,
    ],
    [
      "发货模式",
      isYearAccount
        ? "购买后按成品号信息交付，请收到后第一时间核验账号状态。"
        : "购买后按商品说明交付激活信息，请进入激活网站自助处理。",
    ],
    [
      "使用说明",
      "激活前请仔细核对 Google 账号、地区和商品规格；提交错误信息可能影响到账或使用。",
    ],
    [
      "售后说明",
      "数字权益/账号类商品属于一次性商品，非商品问题售出后不支持无理由退换。",
    ],
  ];

  const steps = [
    ["第一步：下单购买", `选择 ${product.name} 商品并完成下单。`],
    [
      "第二步：打开激活网站",
      <>
        访问激活网站{" "}
        <RechargeLink href="https://aikkcc.com/" /> 进入自助激活页面。
      </>,
    ],
    [
      "第三步：填写信息",
      "按页面提示填写交付信息、账号信息或卡密信息，提交前确认无误。",
    ],
    [
      "第四步：核验权益",
      "激活完成后登录对应 Google / Gemini 页面查看 Google One Pro 或 Gemini 权益状态。",
    ],
  ];

  const troubleshooting = [
    "如未生效，请先核对账号、地区和提交信息是否正确。",
    "必要时退出账号后重新登录，再查看 Google One Pro / Gemini 权益状态。",
    "账号异常、频繁更换 IP、地区不匹配、共享账号或违规使用导致的限制，通常不属于商品本身问题。",
  ];

  return (
    <div className="mt-8 w-full space-y-5">
      <section className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-5">
        <div className="inline-flex rounded-full border border-indigo-200 bg-white px-3 py-1 text-xs font-semibold text-indigo-700">
          Gemini | Google One Pro 自助激活
        </div>
        <h2 className="mt-3 text-2xl font-bold text-slate-950">
          {product.name}
        </h2>
        <p className="mt-2 max-w-3xl text-sm leading-7 text-slate-600">
          面向 Gemini / Google One Pro 相关权益的自助激活商品。下单后根据交付信息进入激活网站处理，
          请在提交前仔细核对账号、地区和商品规格。
        </p>
      </section>

      <section className="overflow-hidden rounded-2xl border border-indigo-200 bg-white">
        <div className="bg-indigo-700 px-5 py-4 text-center text-white">
          <div className="text-xs font-semibold uppercase tracking-wide text-indigo-100">
            Service Highlights
          </div>
          <div className="mt-1 text-lg font-bold">自助激活，按说明交付</div>
        </div>
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          {highlights.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-4 text-center"
              >
                <Icon className="mx-auto h-7 w-7 text-indigo-700" />
                <div className="mt-2 text-sm font-semibold text-slate-950">
                  {item.title}
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  {item.text}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      <section className="rounded-2xl border border-indigo-200 bg-white p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <ShieldCheck className="h-5 w-5 text-indigo-700" />
          商品说明与交付规则
        </h3>
        <div className="mt-4 space-y-3">
          {rules.map(([label, text]) => (
            <div
              key={String(label)}
              className="rounded-xl border border-indigo-100 bg-indigo-50/30 px-4 py-3 text-sm leading-6"
            >
              <span className="font-semibold text-slate-950">{label}：</span>
              <span className="text-slate-600">{text}</span>
            </div>
          ))}
          <div className="rounded-xl bg-indigo-50 px-4 py-3 text-sm font-medium leading-6 text-indigo-800">
            温馨提示：激活完成后请及时登录账号查看 Gemini / Google One Pro 权益状态。
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-indigo-200 bg-white p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-950">
          <CheckCircle2 className="h-5 w-5 text-indigo-700" />
          使用方法
        </h3>
        <div className="mt-4 space-y-3">
          {steps.map(([title, text]) => (
            <div
              key={String(title)}
              className="rounded-xl border border-indigo-100 bg-indigo-50/30 px-4 py-3"
            >
              <div className="text-sm font-semibold text-slate-950">
                {title}
              </div>
              <p className="mt-1 text-sm leading-6 text-slate-600">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-rose-200 bg-rose-50/60 p-5">
        <h3 className="flex items-center gap-2 text-base font-bold text-rose-700">
          <Clock3 className="h-5 w-5" />
          售后与注意事项
        </h3>
        <ul className="mt-3 space-y-2 text-sm leading-6 text-slate-700">
          {troubleshooting.map((item) => (
            <li key={item} className="flex gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </section>

      <GeminiGoogleTutorialFooter />
    </div>
  );
}

function RechargeLink({ href }: { href: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="font-semibold text-primary underline underline-offset-4 transition-colors hover:text-primary/80"
    >
      aikkcc.com
    </a>
  );
}

function SkuSelector({
  options,
  selectedSkuId,
  onSelectSku,
  disabled,
}: {
  options: SkuOption[];
  selectedSkuId: string;
  onSelectSku: (skuId: string) => void;
  disabled?: boolean;
}) {
  if (options.length <= 1) return null;

  return (
    <div>
      <div className="grid grid-cols-2 gap-2.5">
        {options.map((sku) => {
          const selected = selectedSkuId === sku.id;

          return (
            <button
              type="button"
              key={sku.id}
              onClick={() => onSelectSku(sku.id)}
              disabled={disabled || sku.status !== "active" || Number(sku.stock ?? 0) <= 0}
              className={cn(
                "min-w-0 rounded-xl border bg-white px-2.5 py-2 text-center transition-colors disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400 disabled:opacity-70",
                selected
                  ? "border-primary bg-primary/5"
                  : "border-border hover:border-primary/30"
              )}
            >
              <div className="truncate text-sm font-bold text-foreground">
                {sku.label}
              </div>
              <div className="mt-0.5 break-words text-xs font-bold leading-tight text-slate-950">
                ¥{sku.rmb.toFixed(2)}
              </div>
              {sku.status !== "active" || Number(sku.stock ?? 0) <= 0 ? <div className="mt-0.5 text-[11px] text-slate-500">已售罄</div> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function resolveArtworkGlowColor(product: Product): string {
  const token = `${product.name ?? ""} ${product.id ?? ""} ${String(product.metadata?.slug ?? "")}`.toLowerCase();
  if (token.includes("t-mobile") || token.includes("tmobile")) return "rgba(226, 0, 116, 0.34)";
  if (token.includes("vodafone") || token.includes("rakuten") || token.includes("verizon")) return "rgba(230, 0, 0, 0.30)";
  if (token.includes("gpt") || token.includes("openai") || token.includes("giffgaff")) return "rgba(16, 163, 127, 0.30)";
  if (token.includes("claude")) return "rgba(217, 119, 87, 0.34)";
  if (token.includes("gemini") || token.includes("telegram") || token.includes("apple") || token.includes("itunes") || token.includes("movistar")) {
    return "rgba(37, 99, 235, 0.30)";
  }
  if (token.includes("ultra") || token.includes("grok")) return "rgba(124, 58, 237, 0.32)";
  return "rgba(234, 88, 12, 0.28)";
}

function ProductArtwork({ product }: { product: Product }) {
  const imageSrc = getProductImage(product);
  const stageRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef(0);
  const introStartTimerRef = useRef<number | null>(null);
  const introEndTimerRef = useRef<number | null>(null);
  const userInteractingRef = useRef(false);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, active: false, pressed: false, autoIntro: false });
  const glowColor = resolveArtworkGlowColor(product);

  const clearIntroTimers = useCallback(() => {
    if (introStartTimerRef.current !== null) {
      window.clearTimeout(introStartTimerRef.current);
      introStartTimerRef.current = null;
    }
    if (introEndTimerRef.current !== null) {
      window.clearTimeout(introEndTimerRef.current);
      introEndTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    userInteractingRef.current = false;
    clearIntroTimers();
    if (typeof window === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;

    // 加载完成后自动执行一次「左侧中部靠右按压 -> 柔和回正」入场示范动画
    introStartTimerRef.current = window.setTimeout(() => {
      introStartTimerRef.current = null;
      if (userInteractingRef.current) return;
      setTilt({
        rx: 0,
        ry: -4.8,
        active: true,
        pressed: true,
        autoIntro: true,
      });
      introEndTimerRef.current = window.setTimeout(() => {
        introEndTimerRef.current = null;
        if (userInteractingRef.current) return;
        setTilt({ rx: 0, ry: 0, active: false, pressed: false, autoIntro: false });
      }, 440);
    }, 220);

    return () => {
      clearIntroTimers();
      if (frameRef.current) {
        cancelAnimationFrame(frameRef.current);
        frameRef.current = 0;
      }
    };
  }, [clearIntroTimers, product.id]);

  const updateTiltFromClient = (clientX: number, clientY: number, pressed?: boolean) => {
    const el = stageRef.current;
    if (!el) return;
    userInteractingRef.current = true;
    clearIntroTimers();
    const rect = el.getBoundingClientRect();
    const px = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
    const py = Math.min(1, Math.max(0, (clientY - rect.top) / Math.max(1, rect.height)));
    const ry = (px - 0.5) * 20;
    const rx = (0.5 - py) * 20;
    if (frameRef.current) cancelAnimationFrame(frameRef.current);
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0;
      setTilt((prev) => ({
        rx,
        ry,
        active: true,
        pressed: pressed !== undefined ? pressed : prev.pressed,
        autoIntro: false,
      }));
    });
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" && !tilt.pressed) return;
    updateTiltFromClient(event.clientX, event.clientY);
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    updateTiltFromClient(event.clientX, event.clientY, true);
  };

  const handlePointerUp = () => {
    setTilt((prev) =>
      prev.active ? { ...prev, pressed: false, autoIntro: false } : { rx: 0, ry: 0, active: false, pressed: false, autoIntro: false }
    );
  };

  const handlePointerLeave = () => {
    userInteractingRef.current = false;
    if (frameRef.current) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
    }
    setTilt({ rx: 0, ry: 0, active: false, pressed: false, autoIntro: false });
  };

  const Icon = getProductFallbackIcon(product);
  const pressScale = tilt.pressed ? 0.958 : tilt.active ? 0.985 : 1;
  const pressGain = tilt.pressed ? 1.45 : 1.15;
  const effectiveRx = tilt.rx * pressGain;
  const effectiveRy = tilt.ry * pressGain;

  return (
    <div
      ref={stageRef}
      data-testid="product-artwork-stage"
      data-tilting={tilt.active ? "true" : undefined}
      data-auto-intro={tilt.autoIntro ? "true" : undefined}
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerLeave}
      onPointerLeave={handlePointerLeave}
      onDragStart={(event) => event.preventDefault()}
      onContextMenu={(event) => event.preventDefault()}
      className="product-artwork-pop group/art relative h-full w-full cursor-pointer select-none [-webkit-touch-callout:none] [perspective:580px]"
    >
      {/* Subtle ambient glow backdrop */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-[12%] -z-0 rounded-full blur-2xl transition-all duration-300 ease-out"
        style={{
          background: `radial-gradient(closest-side, ${glowColor}, transparent 75%)`,
          opacity: tilt.pressed ? 0.38 : tilt.active ? 0.72 : 0.52,
          transform: tilt.pressed ? "scale(0.92)" : tilt.active ? "scale(1.02)" : "scale(1)",
        }}
      />

      {/* Recharge-card-style 4-edge depressible 3D icon badge (decoupled from entrance keyframes so transform is never locked) */}
      <div
        className="relative z-10 h-full w-full overflow-hidden rounded-[25%] bg-transparent ring-1 ring-inset ring-black/[0.08]"
        style={{
          transformOrigin: "center",
          transform: tilt.active
            ? `perspective(580px) rotateX(${effectiveRx.toFixed(2)}deg) rotateY(${effectiveRy.toFixed(2)}deg) scale(${pressScale})`
            : "perspective(580px) rotateX(0deg) rotateY(0deg) scale(1)",
          boxShadow: tilt.pressed
            ? "0 5px 12px -6px rgba(15,23,42,0.32), 0 2px 5px -3px rgba(15,23,42,0.20)"
            : tilt.active
              ? "0 13px 24px -12px rgba(15,23,42,0.34), 0 5px 12px -6px rgba(15,23,42,0.20)"
              : "0 20px 34px -18px rgba(15,23,42,0.30), 0 8px 16px -10px rgba(15,23,42,0.16)",
          transition: tilt.autoIntro
            ? "transform 360ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 340ms ease-out"
            : tilt.active
              ? "transform 130ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 150ms ease-out"
              : "transform 520ms cubic-bezier(0.22, 1.08, 0.36, 1), box-shadow 340ms ease-out",
          willChange: "transform",
        }}
      >
        {imageSrc ? (
          <img
            src={imageSrc}
            alt={product.name}
            draggable={false}
            fetchPriority="high"
            decoding="async"
            onDragStart={(event) => event.preventDefault()}
            onContextMenu={(event) => event.preventDefault()}
            className="pointer-events-none h-full w-full scale-[1.03] select-none object-cover [-webkit-touch-callout:none] [-webkit-user-drag:none]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-orange-50 via-white to-amber-50">
            <Icon className="h-20 w-20 text-primary drop-shadow-sm" />
          </div>
        )}

        {/* Top-left glossy film reflection overlay */}
        <span
          aria-hidden="true"
          data-testid="product-artwork-gloss-film"
          className="pointer-events-none absolute -inset-[12%] z-20"
          style={{
            background:
              "linear-gradient(135deg, rgba(255,255,255,0.48) 0%, rgba(255,255,255,0.25) 22%, rgba(255,255,255,0.10) 41%, rgba(255,255,255,0.01) 49%, rgba(255,255,255,0) 62%, rgba(15,23,42,0.08) 100%)",
            transform: tilt.active
              ? `translate3d(${(-effectiveRy * 0.9).toFixed(1)}px, ${(effectiveRx * 0.9).toFixed(1)}px, 0)`
              : "translate3d(0px, 0px, 0)",
            transition: tilt.autoIntro
              ? "transform 360ms cubic-bezier(0.22, 1, 0.36, 1)"
              : "transform 180ms ease-out",
          }}
        />
        {/* Crisp top-left glass film bevel rim */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-30 rounded-[25%]"
          style={{
            boxShadow:
              "inset 1.5px 1.5px 1px rgba(255,255,255,0.62), inset -1px -1px 2px rgba(15,23,42,0.12)",
          }}
        />
      </div>
    </div>
  );
}

function DetailMetric({
  label,
  value,
  badge,
  highlight,
  success,
  danger,
}: {
  label: string;
  value: string;
  badge?: string;
  highlight?: boolean;
  success?: boolean;
  danger?: boolean;
}) {
  return (
    <div className="min-w-0">
      <div className="truncate text-[11px] text-muted-foreground sm:text-sm">{label}</div>
      <div
        className={[
          "mt-1 flex flex-wrap items-center gap-1 text-xs font-semibold leading-tight sm:mt-2 sm:gap-1.5 sm:text-sm",
          highlight ? "font-bold text-slate-950" : "",
          success ? "text-green-600" : "",
          danger ? "text-red-500" : "",
        ].join(" ")}
      >
        <span className="truncate">{value}</span>
        {badge ? (
          <span className="inline-flex items-center rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-primary">
            {badge}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function getProductImage(product: Product) {
  const customImg = product.image || (product as any).imageUrl || (product as any).image_url;
  if (customImg && typeof customImg === "string" && customImg.trim()) {
    return resolveProductImageSrc(customImg.trim());
  }
  const name = product.name.toLowerCase();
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
    return "/assets/digital-steam.jpg";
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
  if (product.category === "gift-cards") return "/assets/apple-gift-card-icon.jpg";
  if (name.includes("ultra")) return "/assets/ultra-mobile-icon.svg";
  if (name.includes("one nz") || name.includes("onenz") || product.id === "sim-nz-001") return "/assets/one-nz-card.png";
  if (product.category === "sim-cards") return "/assets/giffgaff-icon.svg";
  return null;
}

function getProductFallbackIcon(product: Product) {
  if (product.category === "gift-cards") return Gift;
  if (product.category === "digital-accounts") return KeyRound;
  if (product.category === "ai-membership") return Bot;
  if (product.category === "sms-code") return MessageCircle;
  if (product.category === "account-recharge") return Wallet;
  return CreditCard;
}

function getPriceLabel(product: Product, selectedSku?: SkuOption) {
  if (selectedSku) {
    return `¥${selectedSku.rmb.toFixed(2)}`;
  }

  return PRICE_LABELS[product.id] ?? `¥${product.price.toFixed(2)}`;
}

function getProductListHref(product: Product) {
  if (product.category === "gift-cards") {
    const category = product.id === "gift-giffgaff-topup" ? "giffgaff" : "apple";
    return `/products/gift-cards?category=${category}`;
  }
  if (product.category === "ai-membership") {
    const family = resolveRechargeProductFamily(product);
    return family === "other" ? "/products/ai-membership" : `/products/ai-membership?category=${family}`;
  }
  if (product.category === "sms-code") {
    return `/products/sms-code?country=${getSmsCountryByProductId(product.id)}`;
  }
  if (product.category === "sim-cards") return "/products/sim-cards";
  return `/products/${product.category}`;
}

function getSmsCountryByProductId(productId: string) {
  return productId.replace("sms-code-", "") || "us";
}

function getAiCategoryByProductId(productId: string) {
  if (productId.includes("claude")) return "claude";
  if (productId.includes("gemini")) return "gemini";
  if (productId.includes("grok")) return "grok";
  return "chatgpt";
}





