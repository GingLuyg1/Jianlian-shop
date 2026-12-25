"use client";

import type { ComponentType } from "react";
import dynamic from "next/dynamic";
import { resolveRechargeProductFamily } from "@/lib/products/checkout-navigation";
import {
  isAppleGiftCardProduct,
  isSimTopupServiceProduct,
  isTravelEsimDetailProduct,
  resolveGiftCardBrand,
} from "@/lib/products/detail-matchers";
import modalStyles from "@/components/checkout/LiquidGlassCheckoutModal.module.css";
import type { Product } from "@/lib/types";
import { cn } from "@/lib/utils";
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
} from "@/components/checkout/checkout-helpers";

export function InlineDetailLoadingCard() {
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

export function ProductDetailSkeleton() {
  return <InlineDetailLoadingCard />;
}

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

export const AirMobileProductDetails = wrapPreloadableDetail(
  "air-mobile",
  () => import("@/components/products/details/AirMobileProductDetails"),
  dynamic(() => import("@/components/products/details/AirMobileProductDetails"))
);
export const EncMobileProductDetails = wrapPreloadableDetail(
  "enc-mobile",
  () => import("@/components/products/details/EncMobileProductDetails"),
  dynamic(() => import("@/components/products/details/EncMobileProductDetails"))
);
export const EuropeanSimProductDetails = wrapPreloadableDetail(
  "european-sim",
  () => import("@/components/products/details/EuropeanSimProductDetails"),
  dynamic(() => import("@/components/products/details/EuropeanSimProductDetails"))
);
export const OrangeSimProductDetails = wrapPreloadableDetail(
  "orange-sim",
  () => import("@/components/products/details/OrangeSimProductDetails"),
  dynamic(() => import("@/components/products/details/OrangeSimProductDetails"))
);
export const VodafoneSimProductDetails = wrapPreloadableDetail(
  "vodafone-sim",
  () => import("@/components/products/details/VodafoneSimProductDetails"),
  dynamic(() => import("@/components/products/details/VodafoneSimProductDetails"))
);
export const MovistarSimProductDetails = wrapPreloadableDetail(
  "movistar-sim",
  () => import("@/components/products/details/MovistarSimProductDetails"),
  dynamic(() => import("@/components/products/details/MovistarSimProductDetails"))
);
export const GiffgaffSimProductDetails = wrapPreloadableDetail(
  "giffgaff-sim",
  () => import("@/components/products/details/GiffgaffSimProductDetails"),
  dynamic(() => import("@/components/products/details/GiffgaffSimProductDetails"))
);
export const MuseProductDetails = wrapPreloadableDetail(
  "muse-product",
  () => import("@/components/products/details/MuseProductDetails"),
  dynamic(() => import("@/components/products/details/MuseProductDetails"))
);
export const HahaSimProductDetails = wrapPreloadableDetail(
  "haha-sim",
  () => import("@/components/products/details/HahaSimProductDetails"),
  dynamic(() => import("@/components/products/details/HahaSimProductDetails"))
);
export const Lucky2ProductDetails = wrapPreloadableDetail(
  "lucky2",
  () => import("@/components/products/details/Lucky2ProductDetails"),
  dynamic(() => import("@/components/products/details/Lucky2ProductDetails"))
);
export const OneNzProductDetails = wrapPreloadableDetail(
  "one-nz",
  () => import("@/components/products/details/OneNzProductDetails"),
  dynamic(() => import("@/components/products/details/OneNzProductDetails"))
);
export const RakutenMobileProductDetails = wrapPreloadableDetail(
  "rakuten-mobile",
  () => import("@/components/products/details/RakutenMobileProductDetails"),
  dynamic(() => import("@/components/products/details/RakutenMobileProductDetails"))
);
export const StructuredSimProductDetails = wrapPreloadableDetail(
  "structured-sim",
  () => import("@/components/products/details/StructuredSimProductDetails"),
  dynamic(() => import("@/components/products/details/StructuredSimProductDetails"))
);
export const UltraMobileProductDetails = wrapPreloadableDetail(
  "ultra-mobile",
  () => import("@/components/products/details/UltraMobileProductDetails"),
  dynamic(() => import("@/components/products/details/UltraMobileProductDetails"))
);
export const TMobileProductDetails = wrapPreloadableDetail(
  "t-mobile",
  () => import("@/components/products/details/TMobileProductDetails"),
  dynamic(() => import("@/components/products/details/TMobileProductDetails"))
);
export const AppleGiftCardProductDetails = wrapPreloadableDetail(
  "apple-gift-card",
  () => import("@/components/products/details/AppleGiftCardProductDetails"),
  dynamic(() => import("@/components/products/details/AppleGiftCardProductDetails"), {
    loading: () => <InlineDetailLoadingCard />,
  })
);
export const BrandGiftCardProductDetails = wrapPreloadableDetail(
  "brand-gift-card",
  () => import("@/components/products/details/BrandGiftCardProductDetails"),
  dynamic(() => import("@/components/products/details/BrandGiftCardProductDetails"), {
    loading: () => <InlineDetailLoadingCard />,
  })
);
export const SimTopupServiceProductDetails = wrapPreloadableDetail(
  "sim-topup-service",
  () => import("@/components/products/details/SimTopupServiceProductDetails"),
  dynamic(() => import("@/components/products/details/SimTopupServiceProductDetails"), {
    loading: () => <InlineDetailLoadingCard />,
  })
);
export const TravelEsimProductDetails = wrapPreloadableDetail(
  "travel-esim",
  () => import("@/components/products/details/TravelEsimProductDetails"),
  dynamic(() => import("@/components/products/details/TravelEsimProductDetails"), {
    loading: () => <InlineDetailLoadingCard />,
  })
);
export const GmailAccountProductDetails = wrapPreloadableDetail(
  "gmail-account",
  () => import("@/components/products/details/GmailAccountProductDetails"),
  dynamic(() => import("@/components/products/details/GmailAccountProductDetails"), {
    loading: () => <InlineDetailLoadingCard />,
  })
);
export const SteamAccountProductDetails = wrapPreloadableDetail(
  "steam-account",
  () => import("@/components/products/details/SteamAccountProductDetails"),
  dynamic(() => import("@/components/products/details/SteamAccountProductDetails"), {
    loading: () => <InlineDetailLoadingCard />,
  })
);

export function preloadProductDetailChunk(product: Product): Promise<void> {
  const family = resolveRechargeProductFamily(product);
  if (family === "chatgpt" || family === "grok" || family === "claude" || family === "gemini") {
    return Promise.resolve();
  }
  if (family === "muse") {
    return MuseProductDetails.preload();
  }
  if (isTravelEsimDetailProduct(product)) {
    return TravelEsimProductDetails.preload();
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
  const steamName = String(product.name ?? "").toLowerCase();
  const steamSlug = String(product.slug ?? "").toLowerCase();
  const isSteamGiftCardOrKey = /礼品卡|充值卡|gift\s*card|\bkey\b/i.test(`${steamName} ${steamSlug}`);
  if (
    !isSteamGiftCardOrKey &&
    (String(product.metadata?.categorySlug ?? "").toLowerCase() === "steam" || steamSlug.startsWith("steam-"))
  ) {
    return SteamAccountProductDetails.preload();
  }
  return Promise.resolve();
}
