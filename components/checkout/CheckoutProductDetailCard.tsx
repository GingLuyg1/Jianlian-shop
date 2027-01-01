"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { resolveRechargeProductFamily } from "@/lib/products/checkout-navigation";
import {
  isAppleGiftCardProduct,
  isAppleIdProduct,
  isPhysicalSimDetailCandidate,
  isSimTopupServiceProduct,
  isTigeraccOrAutoAccountProduct,
  isTravelEsimDetailProduct,
  resolveGiftCardBrand,
} from "@/lib/products/detail-matchers";
import PublicLayout from "@/components/layout/PublicLayout";
import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import { Card, CardContent } from "@/components/ui/card";
import { computeProductSalesCount } from "@/lib/supabase/public-catalog";
import CheckoutModalSkeleton from "@/components/checkout/CheckoutModalSkeleton";
import type { CheckoutLayoutHint } from "@/lib/catalog/public-product-preview";
import type { Product } from "@/lib/types";
import { cn } from "@/lib/utils";
import { sanitizePublicProductCopy } from "@/lib/products/public-copy-sanitizer";
import {
  GIFFGAFF_TOPUP_PRODUCT_ID,
  isAirMobileProduct,
  isEncMobileProduct,
  isEuropeanSimProduct,
  isGiffgaffSimProduct,
  isHahaSimProduct,
  isLucky2Product,
  isMovistarSimProduct,
  isOrangeSimProduct,
  isRakutenMobileProduct,
  isTMobileProduct,
  isUltraMobileProduct,
  isVodafoneSimProduct,
  type SkuOption,
} from "@/components/checkout/checkout-helpers";
import { hasStructuredSimDetail } from "@/lib/products/structured-sim-detail-parser";
import {
  AirMobileProductDetails,
  AppleGiftCardProductDetails,
  BrandGiftCardProductDetails,
  EncMobileProductDetails,
  EuropeanSimProductDetails,
  GiffgaffSimProductDetails,
  GmailAccountProductDetails,
  SteamAccountProductDetails,
  HahaSimProductDetails,
  Lucky2ProductDetails,
  MovistarSimProductDetails,
  MuseProductDetails,
  OneNzProductDetails,
  OrangeSimProductDetails,
  ProductDetailSkeleton,
  RakutenMobileProductDetails,
  SimTopupServiceProductDetails,
  StructuredSimProductDetails,
  TMobileProductDetails,
  TravelEsimProductDetails,
  UltraMobileProductDetails,
  VodafoneSimProductDetails,
} from "@/components/checkout/checkout-detail-registry";
import { DetailMetric, ProductArtwork } from "@/components/checkout/CheckoutProductWidgets";
import { useStorefrontLocale } from "@/lib/i18n/storefront-translator";
import { localizeReactNodeForEn } from "@/lib/i18n/localize-react-node";

const AntigravityVerifyPassDetails = dynamic(
  () => import("@/components/checkout/CheckoutInlineProductDetails").then((m) => m.AntigravityVerifyPassDetails),
  { loading: () => <ProductDetailSkeleton /> }
);
const AppleIdCustomDetails = dynamic(
  () => import("@/components/checkout/CheckoutInlineProductDetails").then((m) => m.AppleIdCustomDetails),
  { loading: () => <ProductDetailSkeleton /> }
);
const AppleIdDetails = dynamic(
  () => import("@/components/checkout/CheckoutInlineProductDetails").then((m) => m.AppleIdDetails),
  { loading: () => <ProductDetailSkeleton /> }
);
const ClaudeManualServiceDetails = dynamic(
  () => import("@/components/checkout/CheckoutInlineProductDetails").then((m) => m.ClaudeManualServiceDetails),
  { loading: () => <ProductDetailSkeleton /> }
);
const GeminiGmailFixGuideDetails = dynamic(
  () => import("@/components/checkout/CheckoutInlineProductDetails").then((m) => m.GeminiGmailFixGuideDetails),
  { loading: () => <ProductDetailSkeleton /> }
);
const GeminiIosOfficialDetails = dynamic(
  () => import("@/components/checkout/CheckoutInlineProductDetails").then((m) => m.GeminiIosOfficialDetails),
  { loading: () => <ProductDetailSkeleton /> }
);
const GeminiPro3mWesubDetails = dynamic(
  () => import("@/components/checkout/CheckoutInlineProductDetails").then((m) => m.GeminiPro3mWesubDetails),
  { loading: () => <ProductDetailSkeleton /> }
);
const GeminiRechargeDetails = dynamic(
  () => import("@/components/checkout/CheckoutInlineProductDetails").then((m) => m.GeminiRechargeDetails),
  { loading: () => <ProductDetailSkeleton /> }
);
const GptPremadeAccountDetails = dynamic(
  () => import("@/components/checkout/CheckoutInlineProductDetails").then((m) => m.GptPremadeAccountDetails),
  { loading: () => <ProductDetailSkeleton /> }
);
const GptRechargeDetails = dynamic(
  () => import("@/components/checkout/CheckoutInlineProductDetails").then((m) => m.GptRechargeDetails),
  { loading: () => <ProductDetailSkeleton /> }
);
const GrokRechargeDetails = dynamic(
  () => import("@/components/checkout/CheckoutInlineProductDetails").then((m) => m.GrokRechargeDetails),
  { loading: () => <ProductDetailSkeleton /> }
);

export function CheckoutLoadingShell({
  isModal = false,
  productId,
  productName,
  layoutHint,
  onClose,
}: {
  isModal?: boolean;
  productId?: string | null;
  productName?: string | null;
  layoutHint?: Partial<CheckoutLayoutHint> | null;
  onClose?: () => void;
} = {}) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  const inner = (
    <CheckoutModalSkeleton
      isModal={isModal}
      productId={productId}
      productName={productName}
      layoutHint={layoutHint}
      onClose={onClose}
      testId="checkout-progressive-loading"
    />
  );
  if (isModal) return inner;
  return localizeReactNodeForEn(__jlIsEn, ((
    <PublicLayout mobileNavigationUntilLg viewportLocked contentClassName="mx-auto max-w-[1520px] py-3 lg:mt-0 lg:overflow-hidden">
      {inner}
    </PublicLayout>
  )));
}

export function ProductDetailCard({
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
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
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

  return localizeReactNodeForEn(__jlIsEn, ((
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
            {isModal ? (
              <h2 className="text-xl font-bold leading-snug sm:text-2xl">{product.name}</h2>
            ) : (
              <h1 className="text-xl font-bold leading-snug sm:text-2xl">{product.name}</h1>
            )}
            <p className="mt-2 w-full text-sm leading-relaxed text-muted-foreground sm:mt-3">
              {sanitizePublicProductCopy(product.description)}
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
                      ? "grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)_minmax(0,1fr)] gap-2 p-2.5 sm:grid-cols-3 sm:p-5"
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
                    value={product.deliveryLabel === "物流发货" ? "下单48小时内物流发货" : product.deliveryLabel}
                  />
                </div>
              );
            })()}
          </div>
        </div>

        <div data-testid="checkout-detail-section" className="mt-5 sm:mt-6">
        {loading && !product.description && !product.detail ? (
          <ProductDetailSkeleton />
        ) : !isTigeraccOrAutoAccountProduct(product) &&
          ((product.name.toLowerCase().includes("gemini") &&
            (product.name.includes("正价渠道") || product.name.includes("正规卡付") || product.name.includes("48小时内人工发货"))) ||
          /^gemini-(plus|pro|ultra-x5|ultra-x20)-ios-official$/.test(String(product.metadata?.slug ?? product.slug ?? ""))) &&
          family === "gemini" ? (
          <GeminiIosOfficialDetails product={product} />
        ) : !isTigeraccOrAutoAccountProduct(product) && family === "gemini" && (product.name.includes("3个月") && product.name.toLowerCase().includes("gemini") || String(product.metadata?.slug ?? "").includes("gemini-ai-pro-3m-wesub")) ? (
          <GeminiPro3mWesubDetails product={product} />
        ) : !isTigeraccOrAutoAccountProduct(product) && (String(product.metadata?.slug ?? product.slug ?? "").toLowerCase() === "antigravity-24h-qr-pass" || (family === "gemini" && (product.name.includes("反重力") || product.name.toLowerCase().includes("antigravity")))) ? (
          <AntigravityVerifyPassDetails product={product} />
        ) : !isTigeraccOrAutoAccountProduct(product) && (String(product.metadata?.slug ?? product.slug ?? "").toLowerCase() === "gemini-gmail-fix-guide" || (family === "gemini" && product.name.includes("无法使用Gemini"))) ? (
          <GeminiGmailFixGuideDetails product={product} />
        ) : family === "chatgpt" ? (
          product.name.includes("成品") || product.id === "946a345e-c0a1-4a6b-a172-f994c6af2194" ? (
            <GptPremadeAccountDetails product={product} />
          ) : (
            <GptRechargeDetails product={product} />
          )
        ) : family === "grok" ? (
          <GrokRechargeDetails product={product} />
        ) : family === "claude" ? (
          <ClaudeManualServiceDetails product={product} />
        ) : family === "gemini" ? (
          <GeminiRechargeDetails product={product} />
        ) : family === "muse" ? (
          <MuseProductDetails product={product} />
        ) : !isTigeraccOrAutoAccountProduct(product) && isTravelEsimDetailProduct(product) ? (
          <TravelEsimProductDetails product={product} skuOptions={skuOptions} />
        ) : !isTigeraccOrAutoAccountProduct(product) && (product.id === GIFFGAFF_TOPUP_PRODUCT_ID || isSimTopupServiceProduct(product)) ? (
          <GiffgaffTopupDetails product={product} skuOptions={skuOptions} />
        ) : isAppleGiftCardProduct(product) ? (
          <AppleGiftCardDetails product={product} skuOptions={skuOptions} />
        ) : resolveGiftCardBrand(product) ? (
          <BrandGiftCardDetails product={product} skuOptions={skuOptions} />
        ) : isAppleIdProduct(product) ? (
          product.name.includes("定制") || String(product.metadata?.slug ?? "").includes("apple-id-custom") ? (
            <AppleIdCustomDetails product={product} />
          ) : (
            <AppleIdDetails product={product} />
          )
        ) : isPhysicalSimDetailCandidate(product) && hasStructuredSimDetail(product.detail || product.description) ? (
          <StructuredSimProductDetails product={product} skuOptions={skuOptions} />
        ) : product.id === "sim-nz-001" || (isPhysicalSimDetailCandidate(product) && product.name.toLowerCase().includes("one nz")) ? (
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
        ) : (() => {
            const catSlug = String(product.metadata?.categorySlug ?? "").trim().toLowerCase();
            const slugLower = String(product.metadata?.slug ?? product.slug ?? "").trim().toLowerCase();
            const nameLower = String(product.name ?? "").toLowerCase();
            const isCustom = nameLower.includes("定制") || slugLower.includes("custom");
            const isApiOtp = slugLower === "api-otp-gmail-service" || nameLower.includes("接码");
            return !isTigeraccOrAutoAccountProduct(product) && !isCustom && !isApiOtp && (
              catSlug === "gmail" ||
              String(product.categoryLabel ?? "").includes("Gmail 邮箱")
            );
          })() ? (
          <GmailAccountProductDetails product={product} />
        ) : (() => {
            const catSlug = String(product.metadata?.categorySlug ?? "").trim().toLowerCase();
            const slugLower = String(product.metadata?.slug ?? product.slug ?? "").trim().toLowerCase();
            const nameLower = String(product.name ?? "").toLowerCase();
            const isCustom = nameLower.includes("定制") || slugLower.includes("custom");
            const isSteamGiftCardOrKey = /礼品卡|充值卡|gift\s*card|\bkey\b/i.test(`${nameLower} ${slugLower}`);
            return !isTigeraccOrAutoAccountProduct(product) && !isCustom && !isSteamGiftCardOrKey && (
              catSlug === "steam" ||
              slugLower.startsWith("steam-")
            );
          })() ? (
          <SteamAccountProductDetails product={product} />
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
  )));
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
