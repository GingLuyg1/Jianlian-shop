"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, usePathname } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import {
  AlertCircle,
  Check,
  Headphones,
  PackageCheck,
  RefreshCw,
  Share2,
  ShieldCheck,
  X,
} from "lucide-react";
import { toast } from "sonner";

import PublicLayout from "@/components/layout/PublicLayout";
import { useInitialSeoProduct } from "@/components/products/InitialProductContext";
import { CheckoutDialogs } from "@/components/checkout/CheckoutDialogs";
import { CheckoutMobileDrawer } from "@/components/checkout/CheckoutMobileDrawer";
import { DetailMetric, ProductArtwork } from "@/components/checkout/CheckoutProductWidgets";
import { CheckoutPurchasePanel } from "@/components/checkout/CheckoutPurchasePanel";
import modalStyles from "@/components/checkout/LiquidGlassCheckoutModal.module.css";
import { useCheckoutState } from "@/hooks/checkout/useCheckoutState";

const AirMobileProductDetails = dynamic(() => import("@/components/products/details/AirMobileProductDetails"));
const AppleGiftCardProductDetails = dynamic(() => import("@/components/products/details/AppleGiftCardProductDetails"));
const AppleIdCustomDetails = dynamic(() =>
  import("@/components/checkout/CheckoutInlineProductDetails").then((m) => m.AppleIdCustomDetails)
);
const AppleIdDetails = dynamic(() => import("@/components/checkout/CheckoutInlineProductDetails").then((m) => m.AppleIdDetails));
const AntigravityVerifyPassDetails = dynamic(() =>
  import("@/components/checkout/CheckoutInlineProductDetails").then((m) => m.AntigravityVerifyPassDetails)
);
const BrandGiftCardProductDetails = dynamic(() => import("@/components/products/details/BrandGiftCardProductDetails"));
const ClaudeManualServiceDetails = dynamic(() =>
  import("@/components/checkout/CheckoutInlineProductDetails").then((m) => m.ClaudeManualServiceDetails)
);
const EuropeanSimProductDetails = dynamic(() => import("@/components/products/details/EuropeanSimProductDetails"));
const GeminiGmailFixGuideDetails = dynamic(() =>
  import("@/components/checkout/CheckoutInlineProductDetails").then((m) => m.GeminiGmailFixGuideDetails)
);
const GeminiIosOfficialDetails = dynamic(() =>
  import("@/components/checkout/CheckoutInlineProductDetails").then((m) => m.GeminiIosOfficialDetails)
);
const GeminiPro3mWesubDetails = dynamic(() =>
  import("@/components/checkout/CheckoutInlineProductDetails").then((m) => m.GeminiPro3mWesubDetails)
);
const GeminiRechargeDetails = dynamic(() =>
  import("@/components/checkout/CheckoutInlineProductDetails").then((m) => m.GeminiRechargeDetails)
);
const GmailAccountProductDetails = dynamic(() => import("@/components/products/details/GmailAccountProductDetails"));
const SteamAccountProductDetails = dynamic(() => import("@/components/products/details/SteamAccountProductDetails"));
const GptPremadeAccountDetails = dynamic(() =>
  import("@/components/checkout/CheckoutInlineProductDetails").then((m) => m.GptPremadeAccountDetails)
);
const GptRechargeDetails = dynamic(() =>
  import("@/components/checkout/CheckoutInlineProductDetails").then((m) => m.GptRechargeDetails)
);
const GrokRechargeDetails = dynamic(() =>
  import("@/components/checkout/CheckoutInlineProductDetails").then((m) => m.GrokRechargeDetails)
);
const MuseProductDetails = dynamic(() => import("@/components/products/details/MuseProductDetails"));
const SimTopupServiceProductDetails = dynamic(() => import("@/components/products/details/SimTopupServiceProductDetails"));
const StructuredSimProductDetails = dynamic(() => import("@/components/products/details/StructuredSimProductDetails"));
const TravelEsimProductDetails = dynamic(() => import("@/components/products/details/TravelEsimProductDetails"));
const EncMobileProductDetails = dynamic(() => import("@/components/products/details/EncMobileProductDetails"));
const GiffgaffSimProductDetails = dynamic(() => import("@/components/products/details/GiffgaffSimProductDetails"));
const HahaSimProductDetails = dynamic(() => import("@/components/products/details/HahaSimProductDetails"));
const Lucky2ProductDetails = dynamic(() => import("@/components/products/details/Lucky2ProductDetails"));
const MovistarSimProductDetails = dynamic(() => import("@/components/products/details/MovistarSimProductDetails"));
const OneNzProductDetails = dynamic(() => import("@/components/products/details/OneNzProductDetails"));
const OrangeSimProductDetails = dynamic(() => import("@/components/products/details/OrangeSimProductDetails"));
const RakutenMobileProductDetails = dynamic(() => import("@/components/products/details/RakutenMobileProductDetails"));
const TMobileProductDetails = dynamic(() => import("@/components/products/details/TMobileProductDetails"));
const UltraMobileProductDetails = dynamic(() => import("@/components/products/details/UltraMobileProductDetails"));
const VodafoneSimProductDetails = dynamic(() => import("@/components/products/details/VodafoneSimProductDetails"));

import type { Product } from "@/lib/types";
import {
  resolveProductPageDetailComponentKey,
} from "@/lib/products/detail-matchers";
import OptionLoadingSpinner from "@/components/ui/OptionLoadingSpinner";
import {
  getPublicStockDisplay,
  isPreorderDeliveryMode,
  resolvePublicDeliveryCopy,
} from "@/lib/products/delivery-and-stock";
import { resolveProductDetailCloseHref } from "@/lib/products/product-detail-close-href.mjs";
import { toPublicMerchantSku } from "@/lib/products/public-slug.mjs";
import { usePublicSettings } from "@/components/settings/SettingsProvider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  FRONTEND_ACTIVE_PRODUCT_STATUS,
  getDeliveryLabel,
  type PublicCategory,
  type PublicProductRow,
} from "@/lib/supabase/public-catalog";
import { cn } from "@/lib/utils";
import { resolveProductImageSrc } from "@/components/products/product-ui";
import { useStorefrontLocale } from "@/lib/i18n/storefront-translator";
import { localizeReactNodeForEn } from "@/lib/i18n/localize-react-node";

const PRODUCT_IMAGE_FALLBACK = "/assets/jianlian-brand-logo-v2.png";

function setProductImageFallback(image: HTMLImageElement) {
  if (image.src.endsWith(PRODUCT_IMAGE_FALLBACK)) return;
  image.src = PRODUCT_IMAGE_FALLBACK;
}

function getCategoryPath(categories: PublicCategory[], categoryId: string | null) {
  if (!categoryId) return "未分类";

  const byId = new Map(categories.map((category) => [category.id, category]));
  const path: PublicCategory[] = [];
  const seen = new Set<string>();
  let current = byId.get(categoryId) ?? null;

  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    path.unshift(current);
    current = current.parent_id ? byId.get(current.parent_id) ?? null : null;
  }

  return path.length > 0 ? path.map((category) => category.name).join(" / ") : "未分类";
}

function getRootCategorySlug(categories: PublicCategory[], categoryId: string | null): string | null {
  if (!categoryId) return null;
  const byId = new Map(categories.map((category) => [category.id, category]));
  const seen = new Set<string>();
  let current = byId.get(categoryId) ?? null;
  let root: PublicCategory | null = current;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    root = current;
    current = current.parent_id ? byId.get(current.parent_id) ?? null : null;
  }
  return root?.slug ? String(root.slug).trim().toLowerCase() : null;
}

function formatPrice(symbol: string, value: number | null | undefined) {
  const numeric = Number(value ?? 0);
  return `${symbol}${Number.isFinite(numeric) ? numeric.toFixed(2) : "0.00"}`;
}

function getStockLabel(stock: number, soldOut: boolean, metadata?: unknown, deliveryType?: string | null) {
  const display = getPublicStockDisplay(stock, { deliveryType, metadata });
  if (display.code === "preorder") return display.label;
  if (soldOut) return "暂无库存";
  return display.label;
}

async function copyShareUrl(value: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = value;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function InfoItem({
  icon: Icon,
  title,
  desc,
}: {
  icon: LucideIcon;
  title: string;
  desc: string;
}) {
  return (
    <div className="rounded-xl border border-orange-100 bg-orange-50/40 p-4">
      <Icon className="h-5 w-5 text-primary" />
      <div className="mt-2 font-semibold text-slate-900">{title}</div>
      <div className="mt-1 text-xs leading-5 text-muted-foreground">{desc}</div>
    </div>
  );
}

function ProductDetailLoadingCard({ isEn = false }: { isEn?: boolean }) {
  return (
    <div
      data-testid="product-detail-modal-card"
      className="mx-auto w-full max-w-[1220px] rounded-[24px] border border-slate-200/80 bg-white shadow-[0_24px_80px_rgba(15,23,42,0.12)] lg:rounded-[28px]"
    >
      <div className="flex min-h-[420px] items-center justify-center p-8">
        <div className="flex flex-col items-center gap-3.5 rounded-2xl border border-orange-100/90 bg-white/95 px-9 py-7 shadow-[0_16px_40px_-18px_rgba(169,103,52,0.28)]">
          <OptionLoadingSpinner active size="lg" />
          <div className="text-center">
            <div className="text-sm font-bold text-slate-800">
              {isEn ? "Loading product details" : "正在加载商品详情"}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {isEn ? "Syncing live stock and specifications..." : "同步最新库存与规格信息，请稍候..."}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ProductDetailContent() {
  const params = useParams();
  const pathname = usePathname();
  const { settings } = usePublicSettings();
  const routeId = params?.id;
  const productIdentifier = Array.isArray(routeId) ? routeId[0] : (routeId ?? "");
  const initialSeo = useInitialSeoProduct();
  const localizedSummary = initialSeo.localizedSummary ?? null;
  const isEnRoute = pathname === "/en" || Boolean(pathname?.startsWith("/en/"));
  const isEnSsr = localizedSummary?.locale === "en";
  const isEnLocale = isEnSsr || isEnRoute;
  const initialStatus = initialSeo.product ? "ready" : "loading";

  const checkout = useCheckoutState({
    productId: productIdentifier,
    initialProduct: initialSeo.product,
    initialSkus: initialSeo.skus,
    initialCategories: initialSeo.categories,
    checkoutPath: productIdentifier
      ? `${isEnSsr ? "/en" : ""}/products/${encodeURIComponent(productIdentifier)}`
      : undefined,
  });

  const {
    productRow: product,
    productSkus: skus,
    selectedDatabaseSkuRow: selectedSkuRow,
    skuError,
    categories,
    productReadStatus,
    productLoading,
    reloadProduct,
    error: readError,
    isMobile,
    previewWidth,
    mobileOrderDrawerOpen,
    setMobileOrderDrawerOpen,
    portalMounted,
    submitLoading,
    product: checkoutProduct,
    displayProduct,
    hasSku,
    skuOptions,
    selectedSku,
    quantity,
    unitPrice,
    effectiveStock,
    rawEffectiveDeliveryType,
    isPreorderItem,
    amountLabel,
    termsOpen,
    setTermsOpen,
    legalDocuments,
    legalError,
    legalLoading,
    balanceDialogOpen,
    setBalanceDialogOpen,
    balanceSummary,
    effectiveOrderAmount,
    pendingBalanceOrder,
    rechargeReturnTo,
    amountLimitDialogOpen,
    setAmountLimitDialogOpen,
    bitrefillBulkDialogOpen,
    setBitrefillBulkDialogOpen,
    handleSelectPaymentMethod,
    paymentLimitProfile,
    riskDialogState,
    paymentChannels,
    isGuestUser,
  } = checkout;

  const status = productReadStatus || initialStatus;
  const detailScrollRef = useRef<HTMLDivElement | null>(null);
  const [detailScrollEdges, setDetailScrollEdges] = useState({ top: false, bottom: false });
  const [isShortDesktopViewport, setIsShortDesktopViewport] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const shareTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-height: 760px)");
    const sync = () => setIsShortDesktopViewport(mq.matches);
    sync();
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", sync);
      return () => mq.removeEventListener("change", sync);
    }
    mq.addListener(sync);
    return () => mq.removeListener(sync);
  }, []);

  const lockDesktopViewport = !isMobile && !isShortDesktopViewport;

  useEffect(() => {
    return () => {
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
    };
  }, []);

  const handleShareProduct = useCallback(async () => {
    if (typeof window === "undefined") return;
    const ok = await copyShareUrl(window.location.href);
    if (ok) {
      setShareCopied(true);
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = window.setTimeout(() => {
        shareTimerRef.current = null;
        setShareCopied(false);
      }, 2200);
      toast.success(isEnLocale ? "Product link copied" : "已复制商品分享链接");
    } else {
      toast.error(isEnLocale ? "Copy failed, please copy from address bar" : "复制失败，请手动复制浏览器地址栏链接");
    }
  }, [isEnLocale]);

  useEffect(() => {
    const el = detailScrollRef.current;
    if (!el || !lockDesktopViewport) {
      setDetailScrollEdges({ top: false, bottom: false });
      return;
    }
    const updateEdges = () => {
      const top = el.scrollTop > 8;
      const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 8;
      setDetailScrollEdges((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }));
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
  }, [product?.id, status, lockDesktopViewport]);

  const rawCategoryPath = useMemo(
    () => getCategoryPath(categories, product?.category_id ?? null),
    [categories, product?.category_id]
  );

  const deliveryType = rawEffectiveDeliveryType || selectedSkuRow?.delivery_type || product?.delivery_type || "manual";
  const deliveryCopy = resolvePublicDeliveryCopy({
    deliveryType,
    metadata: selectedSkuRow?.metadata ?? product?.metadata,
  });
  const rootCategorySlug = useMemo(
    () => getRootCategorySlug(categories, product?.category_id ?? null),
    [categories, product?.category_id]
  );
  const detailComponentKey = useMemo(
    () =>
      product
        ? resolveProductPageDetailComponentKey({
            id: product.id,
            slug: product.slug,
            name: product.name,
            category: rootCategorySlug,
            category_id: product.category_id,
            categoryLabel: rawCategoryPath,
            description: product.description,
            metadata: product.metadata,
          })
        : "generic",
    [product, rawCategoryPath, rootCategorySlug]
  );
  const productInactive = Boolean(
    product && product.status !== FRONTEND_ACTIVE_PRODUCT_STATUS && product.status !== "sold_out"
  );
  const productSoldOut = Boolean(
    product &&
      (product.status === "sold_out" ||
        (selectedSkuRow?.status && selectedSkuRow.status !== "active") ||
        (!isPreorderItem && effectiveStock <= 0))
  );
  const displayTitle = isEnSsr && localizedSummary?.name ? localizedSummary.name : (product?.name ?? "");
  const displayShortDescription = isEnSsr
    ? localizedSummary?.shortDescription || ""
    : (product?.short_description ?? "");
  const displayDescription = isEnSsr
    ? localizedSummary?.description ||
      localizedSummary?.shortDescription ||
      deliveryCopy.fallbackDescriptionEn
    : product?.description ||
      product?.short_description ||
      "该商品暂未填写详细说明，下单前如需确认更多信息，请联系在线客服。";
  const displayPriceText =
    isEnSsr && !selectedSkuRow && localizedSummary?.priceText
      ? localizedSummary.priceText
      : formatPrice(settings.currency_symbol, unitPrice);
  const displayStockMetricText = isEnSsr
    ? productSoldOut
      ? "Out of Stock"
      : isPreorderItem
        ? "Pre-Order"
        : "In Stock"
    : settings.show_stock
      ? getStockLabel(effectiveStock, productSoldOut, selectedSkuRow?.metadata ?? product?.metadata, deliveryType)
      : productSoldOut
        ? "暂无库存"
        : isPreorderItem
          ? "预售"
          : "现货";
  const displayDeliveryLabel = isEnSsr
    ? deliveryCopy.badgeEn
    : deliveryType === "shipping"
      ? "下单48小时内物流发货"
      : getDeliveryLabel(deliveryType, selectedSkuRow?.metadata ?? product?.metadata);
  const artworkProduct = displayProduct ?? checkoutProduct;
  const publicMerchantSku = product ? toPublicMerchantSku(product.slug, product.id) : "";
  const closeCategoryHref = useMemo(
    () =>
      resolveProductDetailCloseHref({
        rootCategorySlug,
        product: product
          ? {
              id: product.id,
              slug: product.slug,
              name: product.name,
              category: checkoutProduct?.category ?? null,
              metadata: product.metadata,
            }
          : null,
        locale: isEnLocale ? "en" : "zh-CN",
      }),
    [checkoutProduct?.category, isEnLocale, product, rootCategorySlug]
  );

  const detailActionRow = (
    <div
      data-testid="product-detail-right-actions"
      className="flex w-full shrink-0 items-center justify-between gap-2"
    >
      <button
        type="button"
        onClick={() => void handleShareProduct()}
        data-testid="product-detail-share-button"
        className={modalStyles.shareActionBtn}
        aria-label={isEnLocale ? "Share product link" : "分享商品链接"}
      >
        {shareCopied ? (
          <>
            <Check className="h-3.5 w-3.5 text-emerald-600" />
            <span className="text-emerald-700">{isEnLocale ? "Link Copied" : "已复制链接"}</span>
          </>
        ) : (
          <>
            <Share2 className="h-3.5 w-3.5" />
            <span>{isEnLocale ? "Share" : "分享商品"}</span>
          </>
        )}
      </button>
      <Link
        href={closeCategoryHref}
        data-testid="product-detail-close-button"
        className={modalStyles.closeCircle}
        aria-label={isEnLocale ? "Close and return to category" : "关闭并返回分类列表"}
        title={isEnLocale ? "Close and return to category" : "关闭并返回分类列表"}
      >
        <X className="h-4 w-4" />
      </Link>
    </div>
  );

  const purchasePanelNode = checkoutProduct ? (
    <CheckoutPurchasePanel
      checkout={checkout}
      product={checkoutProduct}
      testId="product-detail-purchase-card"
      noticeSlot={
        skuError ? (
          <div className="rounded-xl border border-amber-100 bg-amber-50 px-3 py-2 text-xs text-amber-700">
            {skuError}
          </div>
        ) : null
      }
    />
  ) : null;

  return (
    <PublicLayout
      drawerSidebar
      mobileNavigationUntilLg
      viewportLocked={lockDesktopViewport}
      mobileFooterBottomInset
      contentClassName={cn(
        "max-w-none px-3 py-2.5 sm:px-4 lg:flex lg:min-h-0 lg:items-center lg:justify-center lg:px-6 lg:py-2.5",
        lockDesktopViewport ? "lg:h-full" : "lg:h-auto lg:overflow-visible lg:pb-10",
        isMobile && "!h-auto !overflow-visible"
      )}
    >
      <div
        data-testid="product-detail-shell"
        lang={isEnLocale ? "en" : "zh-CN"}
        className={cn(
          "mx-auto flex w-full min-h-0 flex-1 items-center justify-center overflow-visible",
          lockDesktopViewport ? "lg:h-full" : "lg:h-auto",
          isMobile && "block pb-2"
        )}
      >
        {status === "loading" ? (
          <ProductDetailLoadingCard isEn={isEnLocale} />
        ) : status === "read_failed" ? (
          <StateCard
            title={isEnLocale ? "Failed to Load Product" : "商品读取失败"}
            description={readError || (isEnLocale ? "Unable to load product details. Please try again." : "商品读取失败，请重试")}
            tone="error"
            isEn={isEnLocale}
            onRetry={reloadProduct}
          />
        ) : status === "not_found" || !product ? (
          <StateCard
            title={isEnLocale ? "Product Not Found" : "商品不存在"}
            description={isEnLocale ? "This product may have been removed or the link is no longer valid." : "当前商品可能已删除，或链接已失效。"}
            tone="warning"
            isEn={isEnLocale}
          />
        ) : (
          <div
            data-testid="product-detail-modal-card"
            className={cn(
              modalStyles.standaloneModalCard,
              "mx-auto w-full max-w-[1220px] rounded-[24px] border border-slate-200/80 bg-white shadow-[0_24px_80px_rgba(15,23,42,0.12)] lg:rounded-[28px]",
              lockDesktopViewport
                ? "lg:h-[min(calc(100dvh-96px),860px)] lg:max-h-[calc(100dvh-96px)] lg:overflow-hidden"
                : "lg:h-auto lg:min-h-[600px] lg:overflow-visible",
              isMobile && "overflow-visible rounded-[22px] shadow-[0_16px_44px_rgba(15,23,42,0.08)]"
            )}
          >
            <div
              data-testid="product-detail-grid"
              className={cn(
                "page-turn-enter grid grid-cols-1 overflow-visible lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_372px] lg:items-stretch",
                lockDesktopViewport ? "lg:h-full lg:overflow-hidden" : "lg:h-auto lg:overflow-visible",
                isMobile && "pb-2"
              )}
            >
              <div
                className={cn(
                  "relative min-h-0 min-w-0 bg-white",
                  lockDesktopViewport ? "lg:h-full lg:overflow-hidden" : "lg:h-auto lg:overflow-visible"
                )}
              >
                <div
                  aria-hidden="true"
                  data-testid="product-detail-scroll-fade-top"
                  className={cn(
                    "pointer-events-none absolute inset-x-0 top-0 z-20 hidden h-10 bg-gradient-to-b from-white via-white/90 to-transparent transition-opacity duration-300 ease-out lg:block",
                    detailScrollEdges.top ? "opacity-100" : "opacity-0"
                  )}
                />
                <div
                  ref={detailScrollRef}
                  data-testid="product-detail-left"
                  data-scroll-fade-top={detailScrollEdges.top ? "true" : "false"}
                  data-scroll-fade-bottom={detailScrollEdges.bottom ? "true" : "false"}
                  className={cn(
                    modalStyles.standaloneLeftContainer,
                    "detail-scroll-fade min-h-0 min-w-0 overflow-visible px-4 py-4 sm:px-6 sm:py-5 sidebar-scroll lg:px-7 lg:py-6",
                    lockDesktopViewport
                      ? "lg:h-full lg:overflow-x-hidden lg:overflow-y-auto lg:[scrollbar-gutter:stable_both-edges]"
                      : "lg:h-auto lg:overflow-visible"
                  )}
                >
                  <div className="min-w-0 space-y-5">
                    <div className={cn("mb-1 flex w-full", !isMobile && "lg:hidden")}>
                      {detailActionRow}
                    </div>

                    <div
                      data-testid="product-detail-summary-header"
                      data-product-sku={publicMerchantSku}
                      className={cn(
                        modalStyles.standaloneSummaryHeader,
                        isMobile && "!grid-cols-1 !gap-3.5"
                      )}
                    >
                      <div
                        className={cn(
                          modalStyles.standaloneArtworkWrap,
                          "relative mx-auto aspect-square w-full self-center overflow-visible"
                        )}
                      >
                        {artworkProduct ? (
                          <ProductArtwork product={artworkProduct} />
                        ) : (
                          <div className="h-full w-full overflow-hidden rounded-[25%] bg-white ring-1 ring-inset ring-black/[0.08] shadow-md">
                            <img
                              src={resolveProductImageSrc(selectedSkuRow?.image_url || product.image_url, product)}
                              alt={displayTitle}
                              fetchPriority="high"
                              className="h-full w-full object-cover"
                              onError={(event) => setProductImageFallback(event.currentTarget)}
                            />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0">
                        <h1 className="break-words text-xl font-bold leading-snug text-slate-950 sm:text-2xl">
                          {displayTitle}
                        </h1>
                        {displayShortDescription ? (
                          <p className="mt-2 w-full text-sm leading-relaxed text-muted-foreground sm:mt-2.5">
                            {displayShortDescription}
                          </p>
                        ) : null}

                        <div
                          data-testid="product-detail-metrics-bar"
                          className={cn(
                            modalStyles.standaloneMetricsBar,
                            "mt-3.5 grid w-full grid-cols-[minmax(0,0.9fr)_minmax(0,0.85fr)_minmax(0,1.25fr)] gap-2 rounded-xl border border-slate-200/90 bg-white p-2.5 sm:mt-4 sm:gap-3.5 sm:p-4"
                          )}
                        >
                          <DetailMetric
                            label={isEnSsr ? "Unit Price" : "商品单价"}
                            value={displayPriceText}
                            highlight
                          />
                          <DetailMetric
                            label={isEnSsr ? "Stock" : "商品库存"}
                            value={displayStockMetricText}
                            success={!productSoldOut}
                            danger={productSoldOut}
                          />
                          <DetailMetric
                            label={isEnSsr ? "Delivery" : "商品发货方式"}
                            value={displayDeliveryLabel}
                          />
                        </div>

                        {productInactive ? (
                          <div className="mt-3.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">
                            {isEnSsr
                              ? "This product is currently unavailable for purchase."
                              : "商品已下架，暂不支持购买。"}
                          </div>
                        ) : productSoldOut ? (
                          <div className="mt-3.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
                            {isEnSsr
                              ? "Currently out of stock. You can review product details, but ordering is temporarily disabled."
                              : "商品已售罄，可查看详情但暂不支持下单。"}
                          </div>
                        ) : null}
                      </div>
                    </div>

                    <div
                      data-testid="product-detail-body"
                      className={cn("min-w-0 space-y-5", modalStyles.standaloneDetailSurface)}
                    >
                      {detailComponentKey === "gemini-ios-official" ? (
                        <GeminiIosOfficialDetails product={checkoutProduct ?? (product as unknown as Product)} />
                      ) : detailComponentKey === "gemini-pro-3m-wesub" ? (
                        <GeminiPro3mWesubDetails product={checkoutProduct ?? (product as unknown as Product)} />
                      ) : detailComponentKey === "antigravity" ? (
                        <AntigravityVerifyPassDetails product={checkoutProduct ?? (product as unknown as Product)} />
                      ) : detailComponentKey === "gemini-gmail-fix-guide" ? (
                        <GeminiGmailFixGuideDetails product={checkoutProduct ?? (product as unknown as Product)} />
                      ) : detailComponentKey === "gpt-premade" ? (
                        <GptPremadeAccountDetails product={checkoutProduct ?? (product as unknown as Product)} />
                      ) : detailComponentKey === "gpt-recharge" ? (
                        <GptRechargeDetails product={checkoutProduct ?? (product as unknown as Product)} />
                      ) : detailComponentKey === "grok-recharge" ? (
                        <GrokRechargeDetails product={checkoutProduct ?? (product as unknown as Product)} />
                      ) : detailComponentKey === "claude-manual" ? (
                        <ClaudeManualServiceDetails product={checkoutProduct ?? (product as unknown as Product)} />
                      ) : detailComponentKey === "gemini-recharge" ? (
                        <GeminiRechargeDetails product={checkoutProduct ?? (product as unknown as Product)} />
                      ) : detailComponentKey === "muse" ? (
                        <MuseProductDetails product={checkoutProduct ?? (product as unknown as Product)} />
                      ) : detailComponentKey === "travel-esim" ? (
                        <TravelEsimProductDetails product={product} skus={skus} />
                      ) : detailComponentKey === "sim-topup" ? (
                        <SimTopupServiceProductDetails product={product} skus={skus} />
                      ) : detailComponentKey === "apple-gift-card" ? (
                        <AppleGiftCardProductDetails product={product} skus={skus} />
                      ) : detailComponentKey === "brand-gift-card" ? (
                        <BrandGiftCardProductDetails product={product} skus={skus} />
                      ) : detailComponentKey === "apple-id-custom" ? (
                        <AppleIdCustomDetails product={checkoutProduct ?? (product as unknown as Product)} />
                      ) : detailComponentKey === "apple-id" ? (
                        <AppleIdDetails product={checkoutProduct ?? (product as unknown as Product)} />
                      ) : detailComponentKey === "structured-sim" ? (
                        <StructuredSimProductDetails
                          product={checkoutProduct ?? (product as unknown as Product)}
                          skuOptions={checkout.skuOptions}
                        />
                      ) : detailComponentKey === "giffgaff-sim" ? (
                        <GiffgaffSimProductDetails product={product} />
                      ) : detailComponentKey === "one-nz" ? (
                        <OneNzProductDetails product={product} />
                      ) : detailComponentKey === "haha-sim" ? (
                        <HahaSimProductDetails product={product} />
                      ) : detailComponentKey === "lucky2" ? (
                        <Lucky2ProductDetails product={product} />
                      ) : detailComponentKey === "t-mobile" ? (
                        <TMobileProductDetails product={product} />
                      ) : detailComponentKey === "ultra-mobile" ? (
                        <UltraMobileProductDetails product={product} />
                      ) : detailComponentKey === "air-mobile" ? (
                        <AirMobileProductDetails product={product} />
                      ) : detailComponentKey === "enc-mobile" ? (
                        <EncMobileProductDetails product={product} />
                      ) : detailComponentKey === "orange-sim" ? (
                        <OrangeSimProductDetails product={product} />
                      ) : detailComponentKey === "vodafone-sim" ? (
                        <VodafoneSimProductDetails product={product} />
                      ) : detailComponentKey === "movistar-sim" ? (
                        <MovistarSimProductDetails product={product} />
                      ) : detailComponentKey === "european-sim" ? (
                        <EuropeanSimProductDetails product={product} />
                      ) : detailComponentKey === "rakuten-mobile" ? (
                        <RakutenMobileProductDetails product={product} />
                      ) : detailComponentKey === "gmail-account" ? (
                        <GmailAccountProductDetails product={checkoutProduct ?? (product as unknown as Product)} />
                      ) : detailComponentKey === "steam-account" ? (
                        <SteamAccountProductDetails product={checkoutProduct ?? (product as unknown as Product)} />
                      ) : (
                        <>
                          <Card>
                            <CardHeader>
                              <CardTitle className="text-base">
                                {isEnSsr ? "Product Details" : "商品说明"}
                              </CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-4 text-sm leading-7 text-muted-foreground">
                              <p>{displayDescription}</p>

                              <div className="grid gap-3 sm:grid-cols-3">
                                <InfoItem
                                  icon={ShieldCheck}
                                  title={isEnSsr ? "Verified & Compliant" : "安全合规"}
                                  desc={
                                    isEnSsr
                                      ? "Please verify product specifications before ordering. Non-defective digital items are non-refundable."
                                      : "下单前请核对商品用途，非商品问题不支持退换。"
                                  }
                                />
                                <InfoItem
                                  icon={PackageCheck}
                                  title={isEnSsr ? "Delivery Method" : "交付方式"}
                                  desc={displayDeliveryLabel}
                                />
                                <InfoItem
                                  icon={Headphones}
                                  title={isEnSsr ? "Live Support" : "售后支持"}
                                  desc={
                                    isEnSsr
                                      ? "Contact live support before ordering if you need assistance."
                                      : "有疑问请先联系在线客服确认。"
                                  }
                                />
                              </div>
                            </CardContent>
                          </Card>

                          <Card className="rounded-b-none">
                            <CardHeader>
                              <CardTitle className="text-base">
                                {isEnSsr ? "Purchase Notes" : "购买须知"}
                              </CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-3 text-sm leading-7 text-muted-foreground">
                              {isEnSsr ? (
                                <>
                                  <p>1. Please confirm the product title, SKU option, stock status, and delivery method before checkout.</p>
                                  <p>2. Accounts, redemption codes, and digital items are single-use goods and cannot be refunded once delivered unless defective.</p>
                                  <p>3. Final stock, pricing, and SKU availability are validated server-side when creating your order.</p>
                                </>
                              ) : (
                                <>
                                  <p>1. 下单前请确认商品名称、规格、库存状态和交付方式。</p>
                                  <p>2. 账号、卡密和数字交付类商品属于一次性商品，售出后不支持无理由退换。</p>
                                  <p>3. 商品库存、价格和 SKU 状态以服务端创建订单时重新校验结果为准。</p>
                                </>
                              )}
                            </CardContent>
                          </Card>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <div
                  aria-hidden="true"
                  data-testid="product-detail-scroll-fade-bottom"
                  className={cn(
                    "pointer-events-none absolute inset-x-0 bottom-0 z-20 hidden h-12 bg-gradient-to-t from-white via-white/90 to-transparent transition-opacity duration-300 ease-out lg:block",
                    detailScrollEdges.bottom ? "opacity-100" : "opacity-0"
                  )}
                />
              </div>

              <aside
                data-testid="product-detail-right-pane"
                className={cn(
                  "flex min-h-0 min-w-0 flex-col gap-2.5 border-slate-200/75 bg-[#f8f6f3]/90 p-3.5 sidebar-scroll lg:border-l lg:p-4",
                  lockDesktopViewport
                    ? "lg:h-full lg:overflow-x-hidden lg:overflow-y-auto"
                    : "lg:h-auto lg:overflow-visible",
                  isMobile && "hidden"
                )}
              >
                <div className="hidden w-full shrink-0 lg:flex">{detailActionRow}</div>
                <div className="flex min-h-0 flex-1 flex-col">{purchasePanelNode}</div>
              </aside>
            </div>
          </div>
        )}
      </div>

      {portalMounted && status === "ready" && displayProduct && purchasePanelNode ? (
        <CheckoutMobileDrawer
          isMobile={isMobile}
          previewWidth={previewWidth}
          mobileOrderDrawerOpen={mobileOrderDrawerOpen}
          setMobileOrderDrawerOpen={setMobileOrderDrawerOpen}
          submitLoading={submitLoading}
          productLoading={productLoading}
          displayProduct={displayProduct}
          amountLabel={amountLabel}
          quantity={quantity}
          hasSku={hasSku}
          selectedSku={selectedSku}
          skuOptions={skuOptions}
          purchaseCardNode={purchasePanelNode}
        />
      ) : null}

      <CheckoutDialogs
        termsOpen={termsOpen}
        setTermsOpen={setTermsOpen}
        legalDocuments={legalDocuments}
        legalError={legalError}
        legalLoading={legalLoading}
        balanceDialogOpen={balanceDialogOpen}
        setBalanceDialogOpen={setBalanceDialogOpen}
        balanceSummary={balanceSummary}
        effectiveOrderAmount={effectiveOrderAmount}
        pendingBalanceOrder={pendingBalanceOrder}
        rechargeReturnTo={rechargeReturnTo}
        amountLimitDialogOpen={amountLimitDialogOpen}
        setAmountLimitDialogOpen={setAmountLimitDialogOpen}
        bitrefillBulkDialogOpen={bitrefillBulkDialogOpen}
        setBitrefillBulkDialogOpen={setBitrefillBulkDialogOpen}
        setPaymentMethod={handleSelectPaymentMethod}
        riskDialogState={riskDialogState}
        paymentLimitProfile={paymentLimitProfile}
        paymentChannels={paymentChannels}
        isGuestUser={isGuestUser}
      />
    </PublicLayout>
  );
}

function ProductDetailSsrFallback() {
  const initialSeo = useInitialSeoProduct();
  const pathname = usePathname();
  const isEnRoute = pathname === "/en" || Boolean(pathname?.startsWith("/en/"));
  const product = initialSeo.product;
  if (!product) {
    return <ProductDetailLoadingCard isEn={isEnRoute} />;
  }

  const summary = initialSeo.localizedSummary;
  const isEn = summary?.locale === "en" || isEnRoute;
  const displayName = summary?.name || product.name;
  const displayShortDesc = isEn ? summary?.shortDescription || "" : product.short_description || "";
  const displayPrice = summary?.priceText || formatPrice("¥", product.price);
  const displayDescription = summary?.description || product.description || "";
  const skuCode = toPublicMerchantSku(product.slug, product.id);
  const stock = Number(product.stock ?? 0);
  const isPreorder = isPreorderDeliveryMode(product.delivery_type, product.metadata);
  const soldOut = product.status === "sold_out" || (!isPreorder && stock <= 0);
  const fallbackDeliveryCopy = resolvePublicDeliveryCopy({
    deliveryType: product.delivery_type,
    metadata: product.metadata,
  });
  const deliveryText = isEn
    ? fallbackDeliveryCopy.badgeEn
    : product.delivery_type === "shipping"
      ? "下单48小时内物流发货"
      : getDeliveryLabel(product.delivery_type, product.metadata);
  const stockText = isEn
    ? soldOut
      ? "Out of Stock"
      : isPreorder
        ? "Pre-Order"
        : "In Stock"
    : getStockLabel(stock, soldOut, product.metadata, product.delivery_type);
  const rootCategorySlug = getRootCategorySlug(initialSeo.categories, product.category_id ?? null);
  const closeCategoryHref = resolveProductDetailCloseHref({
    rootCategorySlug,
    product: {
      id: product.id,
      slug: product.slug,
      name: product.name,
      metadata: product.metadata,
    },
    locale: isEn ? "en" : "zh-CN",
  });

  return (
    <div
      lang={isEn ? "en" : "zh-CN"}
      data-product-sku={skuCode}
      data-testid="product-detail-modal-card"
      className={cn(
        modalStyles.standaloneModalCard,
        "mx-auto w-full max-w-[1220px] overflow-hidden rounded-[24px] border border-slate-200/80 bg-white shadow-[0_24px_80px_rgba(15,23,42,0.12)] lg:h-[min(calc(100dvh-96px),860px)] lg:max-h-[calc(100dvh-96px)] lg:rounded-[28px]"
      )}
    >
      <div className="grid grid-cols-1 lg:h-full lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_372px] lg:items-stretch">
        <div
          className={cn(
            modalStyles.standaloneLeftContainer,
            "min-w-0 space-y-5 bg-white px-4 py-4 sm:px-6 sm:py-5 lg:h-full lg:overflow-y-auto lg:px-7 lg:py-6"
          )}
        >
          <div className={modalStyles.standaloneSummaryHeader}>
            <div
              className={cn(
                modalStyles.standaloneArtworkWrap,
                "mx-auto aspect-square w-full overflow-hidden rounded-[25%] bg-white ring-1 ring-inset ring-black/[0.08] shadow-md"
              )}
            >
              <img
                src={resolveProductImageSrc(product.image_url, product)}
                alt={displayName}
                fetchPriority="high"
                className="h-full w-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <h1 className="break-words text-xl font-bold leading-snug text-slate-950 sm:text-2xl">
                {displayName}
              </h1>
              {displayShortDesc ? (
                <p className="mt-2 w-full text-sm leading-relaxed text-muted-foreground sm:mt-2.5">
                  {displayShortDesc}
                </p>
              ) : null}
              <div
                className={cn(
                  modalStyles.standaloneMetricsBar,
                  "mt-3.5 grid w-full grid-cols-[minmax(0,0.9fr)_minmax(0,0.85fr)_minmax(0,1.25fr)] gap-2 rounded-xl border border-slate-200/90 bg-white p-2.5 sm:mt-4 sm:gap-3.5 sm:p-4"
                )}
              >
                <DetailMetric
                  label={isEn ? "Unit Price" : "商品单价"}
                  value={displayPrice}
                  highlight
                />
                <DetailMetric
                  label={isEn ? "Stock" : "商品库存"}
                  value={stockText}
                  success={!soldOut}
                  danger={soldOut}
                />
                <DetailMetric
                  label={isEn ? "Delivery" : "商品发货方式"}
                  value={deliveryText}
                />
              </div>
            </div>
          </div>
          {displayDescription ? (
            <Card className="border-slate-200/80 shadow-none">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">{isEn ? "Product Details" : "商品说明"}</CardTitle>
              </CardHeader>
              <CardContent className="whitespace-pre-line text-sm leading-7 text-slate-700">
                {displayDescription}
              </CardContent>
            </Card>
          ) : null}
        </div>
        <aside className="flex flex-col gap-3 border-t border-slate-200/75 bg-[#f8f6f3]/90 p-4 lg:h-full lg:overflow-y-auto lg:border-l lg:border-t-0">
          <div className="flex items-center justify-end">
            <Link
              href={closeCategoryHref}
              className={modalStyles.closeCircle}
              aria-label={isEn ? "Close and return to category" : "关闭并返回分类列表"}
            >
              <X className="h-4 w-4" />
            </Link>
          </div>
          <Card className="rounded-[24px] border-slate-200/80 bg-white">
            <CardContent className="space-y-3 p-5">
              <div className="text-base font-bold text-slate-900">{isEn ? "Order Summary" : "商品购买"}</div>
              <div className="text-2xl font-black text-primary">{displayPrice}</div>
              <div className="text-xs text-muted-foreground">
                {soldOut
                  ? isEn
                    ? "Currently out of stock. You can review full product specifications on this page."
                    : "当前暂缺货，可先查看商品说明"
                  : isEn
                    ? fallbackDeliveryCopy.purchaseCardNoteEn
                    : fallbackDeliveryCopy.purchaseCardNoteZh}
              </div>
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}

export default function ProductDetailPage() {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  return localizeReactNodeForEn(__jlIsEn, ((
    <Suspense
      fallback={
        <PublicLayout
          drawerSidebar
          mobileNavigationUntilLg
          mobileFooterBottomInset
          contentClassName="max-w-none px-3 py-2.5 sm:px-4 lg:flex lg:h-full lg:min-h-0 lg:items-center lg:justify-center lg:px-6 lg:py-2.5"
        >
          <div className="mx-auto flex w-full min-h-0 flex-1 items-center justify-center">
            <ProductDetailSsrFallback />
          </div>
        </PublicLayout>
      }
    >
      <ProductDetailContent />
    </Suspense>
  )));
}

function StateCard({
  title,
  description,
  tone,
  isEn = false,
  onRetry,
}: {
  title: string;
  description: string;
  tone: "error" | "warning";
  isEn?: boolean;
  onRetry?: () => void;
}) {
  return (
    <div
      data-testid="product-detail-modal-card"
      className="mx-auto w-full max-w-[1220px] rounded-[24px] border border-slate-200/80 bg-white shadow-[0_24px_80px_rgba(15,23,42,0.12)] lg:rounded-[28px]"
    >
      <div className="p-8 text-center">
        <AlertCircle
          className={cn("mx-auto h-10 w-10", tone === "error" ? "text-red-500" : "text-amber-500")}
        />
        <h1 className="mt-4 text-lg font-bold">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{description}</p>
        <div className="mt-5 flex justify-center gap-3">
          {onRetry ? (
            <Button onClick={onRetry}>
              <RefreshCw className="mr-2 h-4 w-4" />
              {isEn ? "Reload" : "重新加载"}
            </Button>
          ) : null}
          <Button variant="outline" onClick={() => window.location.assign(isEn ? "/en" : "/")}>
            {isEn ? "Home" : "返回首页"}
          </Button>
        </div>
      </div>
    </div>
  );
}
