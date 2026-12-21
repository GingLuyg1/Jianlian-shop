"use client";

import dynamic from "next/dynamic";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import {
  AlertCircle,
  ArrowLeft,
  Headphones,
  PackageCheck,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";

import PublicLayout from "@/components/layout/PublicLayout";
import { useInitialSeoProduct } from "@/components/products/InitialProductContext";
import { CheckoutDialogs } from "@/components/checkout/CheckoutDialogs";
import { CheckoutMobileDrawer } from "@/components/checkout/CheckoutMobileDrawer";
import { CheckoutPurchasePanel } from "@/components/checkout/CheckoutPurchasePanel";
import { useCheckoutState } from "@/hooks/checkout/useCheckoutState";

const AirMobileProductDetails = dynamic(() => import("@/components/products/details/AirMobileProductDetails"));
const AppleGiftCardProductDetails = dynamic(() => import("@/components/products/details/AppleGiftCardProductDetails"));
const AppleIdDetails = dynamic(() => import("@/components/checkout/CheckoutInlineProductDetails").then((m) => m.AppleIdDetails));
const AntigravityVerifyPassDetails = dynamic(() =>
  import("@/components/checkout/CheckoutInlineProductDetails").then((m) => m.AntigravityVerifyPassDetails)
);
const BrandGiftCardProductDetails = dynamic(() => import("@/components/products/details/BrandGiftCardProductDetails"));
const SimTopupServiceProductDetails = dynamic(() => import("@/components/products/details/SimTopupServiceProductDetails"));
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
  isAppleGiftCardProduct,
  isAppleIdProduct,
  isSimTopupServiceProduct,
  resolveGiftCardBrand,
} from "@/lib/products/detail-matchers";
import OptionLoadingSpinner from "@/components/ui/OptionLoadingSpinner";
import { publicMainPanelHeightClassName } from "@/components/layout/public-content";
import { getPublicStockDisplay } from "@/lib/products/delivery-and-stock";
import { usePublicSettings } from "@/components/settings/SettingsProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  FRONTEND_ACTIVE_PRODUCT_STATUS,
  getDeliveryLabel,
  type PublicCategory,
  type PublicProductRow,
} from "@/lib/supabase/public-catalog";
import { cn } from "@/lib/utils";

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

function getStatusLabel(product: PublicProductRow, soldOut: boolean) {
  if (product.status === FRONTEND_ACTIVE_PRODUCT_STATUS && !soldOut) return "可购买";
  if (product.status === "sold_out" || soldOut) return "已售罄";
  return "已下架";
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
    <Card className="border-orange-100/90 bg-white/95 shadow-[0_14px_40px_-22px_rgba(133,82,43,0.2)]">
      <CardContent className="flex min-h-[420px] items-center justify-center p-8">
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
      </CardContent>
    </Card>
  );
}

function ProductDetailContent() {
  const params = useParams();
  const router = useRouter();
  const { settings } = usePublicSettings();
  const routeId = params?.id;
  const productIdentifier = Array.isArray(routeId) ? routeId[0] : (routeId ?? "");
  const initialSeo = useInitialSeoProduct();
  const localizedSummary = initialSeo.localizedSummary ?? null;
  const isEnSsr = localizedSummary?.locale === "en";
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
    setPaymentMethod,
    paymentLimitProfile,
    riskDialogState,
    paymentChannels,
    isGuestUser,
  } = checkout;

  const status = productReadStatus || initialStatus;
  const detailScrollRef = useRef<HTMLDivElement | null>(null);
  const [detailScrollEdges, setDetailScrollEdges] = useState({ top: false, bottom: false });

  useEffect(() => {
    const el = detailScrollRef.current;
    if (!el) {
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
    return () => {
      el.removeEventListener("scroll", updateEdges);
      ro.disconnect();
    };
  }, [product?.id, status]);

  const rawCategoryPath = useMemo(
    () => getCategoryPath(categories, product?.category_id ?? null),
    [categories, product?.category_id]
  );
  const categoryPath = isEnSsr
    ? localizedSummary?.categoryPath || (rawCategoryPath === "未分类" ? "Digital Goods" : rawCategoryPath)
    : rawCategoryPath;

  const originalPrice = selectedSkuRow ? selectedSkuRow.original_price : product?.original_price ?? null;
  const deliveryType = rawEffectiveDeliveryType || selectedSkuRow?.delivery_type || product?.delivery_type || "manual";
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
      "Instant automated digital delivery on Jianlian Shop. Contact live support before ordering if you have any questions."
    : product?.description ||
      product?.short_description ||
      "该商品暂未填写详细说明，下单前如需确认更多信息，请联系在线客服。";
  const displayPriceText =
    isEnSsr && !selectedSkuRow && localizedSummary?.priceText
      ? localizedSummary.priceText
      : formatPrice(settings.currency_symbol, unitPrice);
  const displayStockBadgeText = isEnSsr
    ? productSoldOut
      ? "Out of Stock"
      : isPreorderItem
        ? "Pre-Order"
        : `In Stock: ${effectiveStock}`
    : `${getStockLabel(effectiveStock, productSoldOut, selectedSkuRow?.metadata ?? product?.metadata, deliveryType)}：${effectiveStock}`;
  const displayDeliveryLabel = isEnSsr
    ? deliveryType === "shipping"
      ? "Ships within 24h"
      : deliveryType === "automatic"
        ? "Instant Auto-Delivery"
        : "Manual Fulfillment"
    : deliveryType === "shipping"
      ? "下单24小时内物流发货"
      : getDeliveryLabel(deliveryType, product?.metadata);
  const displayStatusBadgeText = isEnSsr
    ? product?.status === FRONTEND_ACTIVE_PRODUCT_STATUS && !productSoldOut
      ? "Available"
      : product?.status === "sold_out" || productSoldOut
        ? "Out of Stock"
        : "Unavailable"
    : product
      ? getStatusLabel(product, productSoldOut)
      : "";

  const purchasePanelNode = checkoutProduct ? (
    <CheckoutPurchasePanel
      checkout={checkout}
      product={checkoutProduct}
      testId="product-detail-purchase-card"
      headerSlot={
        !isMobile ? (
          <div className="flex items-center justify-between gap-3 border-b border-orange-100/80 pb-2.5">
            <div className="text-base font-bold text-slate-900">
              {isEnSsr ? "Order Summary" : "商品购买"}
            </div>
            <button
              type="button"
              onClick={() => router.push(isEnSsr ? "/en" : "/")}
              className="shrink-0 text-sm text-muted-foreground hover:text-primary"
            >
              {isEnSsr ? "Home" : "返回首页"}
            </button>
          </div>
        ) : null
      }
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
    <PublicLayout contentClassName="max-w-none px-4 py-3 md:px-6">
      <div
        data-testid="product-detail-shell"
        lang={isEnSsr ? "en" : "zh-CN"}
        className="mx-auto w-full max-w-[1668px] overflow-visible"
      >
        {status === "loading" ? (
          <ProductDetailLoadingCard isEn={isEnSsr} />
        ) : status === "read_failed" ? (
          <StateCard
            title={isEnSsr ? "Failed to Load Product" : "商品读取失败"}
            description={readError || (isEnSsr ? "Unable to load product details. Please try again." : "商品读取失败，请重试")}
            tone="error"
            isEn={isEnSsr}
            onRetry={reloadProduct}
          />
        ) : status === "not_found" || !product ? (
          <StateCard
            title={isEnSsr ? "Product Not Found" : "商品不存在"}
            description={isEnSsr ? "This product may have been removed or the link is no longer valid." : "当前商品可能已删除，或链接已失效。"}
            tone="warning"
            isEn={isEnSsr}
          />
        ) : (
          <div
            data-testid="product-detail-grid"
            className={cn(
              `page-turn-enter grid gap-5 overflow-visible md:min-h-0 md:overflow-hidden lg:grid-cols-[minmax(0,1fr)_386px] lg:items-stretch ${publicMainPanelHeightClassName}`,
              isMobile && "pb-20"
            )}
          >
            <div className="relative min-h-0 min-w-0 md:h-full md:overflow-hidden">
              <div
                aria-hidden="true"
                data-testid="product-detail-scroll-fade-top"
                className={cn(
                  "pointer-events-none absolute inset-x-0 top-0 z-20 hidden h-10 bg-gradient-to-b from-[#fcf8f3] via-[#fcf8f3]/85 to-transparent transition-opacity duration-300 ease-out md:block",
                  detailScrollEdges.top ? "opacity-100" : "opacity-0"
                )}
              />
              <div
                ref={detailScrollRef}
                data-testid="product-detail-left"
                data-scroll-fade-top={detailScrollEdges.top ? "true" : "false"}
                data-scroll-fade-bottom={detailScrollEdges.bottom ? "true" : "false"}
                className="detail-scroll-fade min-h-0 min-w-0 space-y-5 overflow-visible px-1 sidebar-scroll md:h-full md:overflow-x-hidden md:overflow-y-auto md:[scrollbar-gutter:stable_both-edges]"
              >
                <button
                  type="button"
                  onClick={() => router.back()}
                  className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-primary"
                >
                  <ArrowLeft className="h-4 w-4" />
                  {isEnSsr ? "Back" : "返回上一页"}
                </button>

                <Card>
                  <CardContent className="grid gap-4 p-4 sm:grid-cols-[240px_minmax(0,1fr)] sm:gap-5 sm:p-5">
                    <div className="mx-auto aspect-square w-full max-w-[180px] overflow-hidden rounded-2xl border border-orange-100 bg-white sm:mx-0 sm:max-w-none">
                      <img
                        src={selectedSkuRow?.image_url || product.image_url || PRODUCT_IMAGE_FALLBACK}
                        alt={displayTitle}
                        fetchPriority="high"
                        className="h-full w-full object-cover"
                        onError={(event) => setProductImageFallback(event.currentTarget)}
                      />
                    </div>

                    <div className="min-w-0">
                      <div className="mb-2 text-xs text-muted-foreground">{categoryPath}</div>
                      <h1 className="break-words text-2xl font-black leading-tight text-slate-950">
                        {displayTitle}
                      </h1>
                      {displayShortDescription ? (
                        <p className="mt-3 text-sm leading-6 text-muted-foreground">
                          {displayShortDescription}
                        </p>
                      ) : null}

                      <div className="mt-5 flex flex-wrap items-center gap-3">
                        <span className="text-3xl font-black text-primary">
                          {displayPriceText}
                        </span>
                        {!isEnSsr && settings.show_original_price && originalPrice ? (
                          <span className="text-sm text-muted-foreground line-through">
                            {formatPrice(settings.currency_symbol, originalPrice)}
                          </span>
                        ) : null}
                        {settings.show_stock ? (
                          <Badge
                            variant="outline"
                            className={cn(
                              productSoldOut
                                ? "border-slate-200 bg-slate-50 text-slate-500"
                                : "border-green-200 bg-green-50 text-green-700"
                            )}
                          >
                            {displayStockBadgeText}
                          </Badge>
                        ) : null}
                        <Badge variant="outline" className="border-orange-200 bg-orange-50 font-semibold text-primary">
                          {displayDeliveryLabel}
                        </Badge>
                        <Badge variant="outline" className="border-orange-200 bg-white text-primary">
                          {displayStatusBadgeText}
                        </Badge>
                      </div>

                      {productInactive ? (
                        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">
                          {isEnSsr
                            ? "This product is currently unavailable for purchase."
                            : "商品已下架，暂不支持购买。"}
                        </div>
                      ) : productSoldOut ? (
                        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
                          {isEnSsr
                            ? "Currently out of stock. You can review product details, but ordering is temporarily disabled."
                            : "商品已售罄，可查看详情但暂不支持下单。"}
                        </div>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>

                {isSimTopupServiceProduct(product) ? (
                  <SimTopupServiceProductDetails product={product} skus={skus} />
                ) : ((product.name.toLowerCase().includes("giffgaff") || (product.slug || "").includes("giffgaff") || (product.slug || "").startsWith("sim-00")) &&
                  !product.name.includes("充值") &&
                  !(product.slug || "").includes("topup")) ? (
                  <GiffgaffSimProductDetails product={product} />
                ) : (product.name.toLowerCase().includes("one nz") || (product.slug || "").includes("one-nz") || (product.slug || "") === "sim-one-nz" || (product.slug || "") === "sim-nz-001") ? (
                  <OneNzProductDetails product={product} />
                ) : (product.name.toLowerCase().includes("haha") || (product.slug || "").includes("haha") || (product.slug || "") === "sim-haha") ? (
                  <HahaSimProductDetails product={product} />
                ) : (product.name.toLowerCase().includes("lucky") || (product.slug || "").includes("lucky")) ? (
                  <Lucky2ProductDetails product={product} />
                ) : (product.name.toLowerCase().includes("t-mobile") || (product.slug || "").includes("t-mobile")) ? (
                  <TMobileProductDetails product={product} />
                ) : (product.name.toLowerCase().includes("ultra") || (product.slug || "").includes("ultra")) ? (
                  <UltraMobileProductDetails product={product} />
                ) : (product.name.toLowerCase().includes("air mobile") || (product.slug || "").includes("air-mobile")) ? (
                  <AirMobileProductDetails product={product} />
                ) : (product.name.toLowerCase().includes("enc") || (product.slug || "").includes("enc")) ? (
                  <EncMobileProductDetails product={product} />
                ) : (product.name.toLowerCase().includes("orange") || (product.slug || "").includes("orange")) ? (
                  <OrangeSimProductDetails product={product} />
                ) : (product.name.toLowerCase().includes("vodafone") || (product.slug || "").includes("vodafone")) ? (
                  <VodafoneSimProductDetails product={product} />
                ) : (product.name.toLowerCase().includes("movistar") || (product.slug || "").includes("movistar")) ? (
                  <MovistarSimProductDetails product={product} />
                ) : (product.name.toLowerCase().includes("rakuten") || (product.slug || "").includes("rakuten") || product.name.includes("乐天")) ? (
                  <RakutenMobileProductDetails product={product} />
                ) : (product.name.includes("反重力") || product.name.toLowerCase().includes("antigravity") || (product.slug || "").includes("antigravity-24h-qr-pass")) ? (
                  <AntigravityVerifyPassDetails product={product as unknown as Product} />
                ) : isAppleGiftCardProduct(product) ? (
                  <AppleGiftCardProductDetails product={product} skus={skus} />
                ) : isAppleIdProduct(product) ? (
                  <AppleIdDetails product={product as unknown as Product} />
                ) : resolveGiftCardBrand(product) ? (
                  <BrandGiftCardProductDetails product={product} skus={skus} />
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
              <div
                aria-hidden="true"
                data-testid="product-detail-scroll-fade-bottom"
                className={cn(
                  "pointer-events-none absolute inset-x-0 bottom-0 z-20 hidden h-12 bg-gradient-to-t from-[#fcf8f3] via-[#fcf8f3]/88 to-transparent transition-opacity duration-300 ease-out md:block",
                  detailScrollEdges.bottom ? "opacity-100" : "opacity-0"
                )}
              />
            </div>

            <aside
              className={cn(
                "flex min-h-0 min-w-0 overflow-visible md:h-full md:overflow-hidden",
                isMobile && "hidden"
              )}
            >
              {purchasePanelNode}
            </aside>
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
        setPaymentMethod={setPaymentMethod}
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
  const product = initialSeo.product;
  if (!product) {
    return <ProductDetailLoadingCard />;
  }

  const summary = initialSeo.localizedSummary;
  const isEn = summary?.locale === "en";
  const displayName = summary?.name || product.name;
  const categoryPath = summary?.categoryPath || getCategoryPath(initialSeo.categories, product.category_id ?? null);
  const displayPrice = summary?.priceText || formatPrice("¥", product.price);
  const displayDescription = summary?.description || product.description || "";
  const skuCode = product.slug || product.id;
  const stock = Number(product.stock ?? 0);
  const soldOut = product.status === "sold_out" || stock <= 0;
  const deliveryText = isEn
    ? product.delivery_type === "automatic"
      ? "Instant Auto-Delivery"
      : product.delivery_type === "shipping"
        ? "Physical Shipping"
        : "Manual Fulfillment"
    : getDeliveryLabel(product.delivery_type);
  const stockText = isEn
    ? soldOut
      ? "Out of Stock"
      : `${stock} In Stock`
    : getStockLabel(stock, soldOut, product.metadata, product.delivery_type);

  return (
    <div lang={isEn ? "en" : "zh-CN"} className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_386px] lg:items-start">
      <div className="space-y-5">
        <Card>
          <CardContent className="grid gap-4 p-4 sm:grid-cols-[240px_minmax(0,1fr)] sm:gap-5 sm:p-5">
            <div className="mx-auto aspect-square w-full max-w-[180px] overflow-hidden rounded-2xl border border-orange-100 bg-white sm:mx-0 sm:max-w-none">
              <img
                src={product.image_url || PRODUCT_IMAGE_FALLBACK}
                alt={displayName}
                fetchPriority="high"
                className="h-full w-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <div className="mb-2 text-xs text-muted-foreground">
                {categoryPath} · {isEn ? `SKU: ${skuCode}` : `编号：${skuCode}`}
              </div>
              <h1 className="break-words text-2xl font-black leading-tight text-slate-950">
                {displayName}
              </h1>
              {!isEn && product.short_description ? (
                <p className="mt-3 text-sm leading-6 text-muted-foreground">
                  {product.short_description}
                </p>
              ) : null}
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <span className="text-3xl font-black text-primary">
                  {displayPrice}
                </span>
                {!isEn && product.original_price ? (
                  <span className="text-sm text-muted-foreground line-through">
                    {formatPrice("¥", product.original_price)}
                  </span>
                ) : null}
                <Badge
                  variant="outline"
                  className={cn(
                    soldOut
                      ? "border-slate-200 bg-slate-50 text-slate-500"
                      : "border-green-200 bg-green-50 text-green-700"
                  )}
                >
                  {stockText}
                </Badge>
                <Badge variant="outline" className="border-orange-200 bg-orange-50 text-primary">
                  {deliveryText}
                </Badge>
              </div>
              <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
                <InfoItem
                  icon={PackageCheck}
                  title={isEn ? "Delivery" : "交付方式"}
                  desc={deliveryText}
                />
                <InfoItem
                  icon={ShieldCheck}
                  title={isEn ? "Protected Order" : "安全保障"}
                  desc={isEn ? "Order & delivery records saved automatically after payment" : "支付成功后自动留存订单与交付记录"}
                />
                <InfoItem
                  icon={Headphones}
                  title={isEn ? "Live Support" : "售后支持"}
                  desc={isEn ? "Contact live support anytime with your Order No." : "遇到问题凭订单编号联系在线客服"}
                />
              </div>
            </div>
          </CardContent>
        </Card>
        {displayDescription ? (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">{isEn ? "Product Details" : "商品说明"}</CardTitle>
            </CardHeader>
            <CardContent className="whitespace-pre-line text-sm leading-7 text-slate-700">
              {displayDescription}
            </CardContent>
          </Card>
        ) : null}
      </div>
      <Card className="border-orange-100/90 bg-white/95">
        <CardContent className="space-y-3 p-5">
          <div className="text-base font-bold text-slate-900">{isEn ? "Order Summary" : "商品购买"}</div>
          <div className="text-2xl font-black text-primary">{displayPrice}</div>
          <div className="text-xs text-muted-foreground">
            {soldOut
              ? isEn
                ? "Currently out of stock. You can review full product specifications on this page."
                : "当前暂缺货，可先查看商品说明"
              : isEn
                ? product.delivery_type === "shipping"
                  ? "Supports USDT (BEP20 / TRC20), Alipay & WeChat Pay. Physical SIM ships within 48 hours."
                  : "Supports USDT (BEP20 / TRC20), Alipay & WeChat Pay with instant automated fulfillment."
                : product.delivery_type === "shipping"
                  ? "实体卡下单后 48 小时内寄出，支持支付宝 / 微信 / USDT"
                  : "支持支付宝 / 微信 / USDT（BEP20 / TRC20）自动发货"}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default function ProductDetailPage() {
  return (
    <Suspense
      fallback={
        <PublicLayout contentClassName="max-w-none px-4 py-3 md:px-6">
          <div className="mx-auto w-full max-w-[1668px]">
            <ProductDetailSsrFallback />
          </div>
        </PublicLayout>
      }
    >
      <ProductDetailContent />
    </Suspense>
  );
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
    <Card>
      <CardContent className="p-8 text-center">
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
      </CardContent>
    </Card>
  );
}
