export const interactiveButtonClass =
  "transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35 focus-visible:ring-offset-2";

export const mallContentClassName =
  "max-w-none px-4 md:px-6 py-3 lg:overflow-hidden";

export const mallShellClassName =
  "grid min-h-0 grid-cols-1 items-stretch gap-3 lg:mx-auto lg:h-[calc(100dvh-84px)] lg:w-full xl:w-[calc(100%-130px)] lg:max-w-[1680px] lg:gap-3.5 xl:gap-4 lg:overflow-hidden lg:grid-cols-[208px_minmax(0,1fr)] xl:grid-cols-[243px_minmax(0,1fr)]";

export const categoryListScrollClassName =
  "min-h-0 flex-1 flex gap-2 overflow-x-auto px-1 py-1 sidebar-scroll lg:scroll-fade-y lg:block lg:space-y-2.5 lg:overflow-x-hidden lg:overflow-y-auto";

export const categoryPanelInnerClassName =
  "flex h-full min-h-0 flex-col rounded-xl bg-transparent";

export const productPanelContentClassName =
  "flex h-full min-h-0 flex-col lg:overflow-hidden p-3 sm:p-4";

export const shopNoticeClassName =
  "mb-4 rounded-lg border border-primary/15 bg-primary/5 px-5 py-9 text-sm text-primary";

export const compactSearchWrapperClassName =
  "flex w-full gap-3 md:w-[520px]";

export const compactSearchInputClassName =
  "h-10 sm:h-11 rounded-lg border-[#ead9cc] bg-[#fffaf6] pl-10 sm:pl-11 text-xs sm:text-base text-[#6f5a4d] placeholder:text-[#8a6f60] focus-visible:ring-primary/25";

export const compactSearchButtonClassName =
  "h-10 sm:h-11 w-16 sm:w-[104px] shrink-0 rounded-lg bg-[#df7334] text-xs sm:text-base font-medium hover:bg-[#d7672a]";

export const productListFiveRowsClassName =
  "scroll-fade-y h-[470px] min-h-0 w-full shrink-0 space-y-2.5 overflow-y-auto px-1.5 py-1 pr-2 sidebar-scroll";

export const compactProductRowClassName =
  "w-full rounded-xl border border-slate-100/80 bg-white/70 px-3.5 py-[11px] text-left xl:px-5 md:h-[84px] md:py-0";

export const productSupportTextClassName =
  "mt-3 shrink-0 text-sm text-muted-foreground";

import {
  resolveProductBrandImageUrl,
  type SimBrandTarget,
} from "@/lib/products/sim-brand-presentation";

export const productImageFallbackSrc = "/assets/jianlian-brand-logo-v2.png";

export function resolveProductImageSrc(url?: string | null, target?: SimBrandTarget | null): string {
  const brandResolved = resolveProductBrandImageUrl(url, target);
  if (!brandResolved) return productImageFallbackSrc;
  if (brandResolved === "/assets/jianlian-brand-logo.png") {
    return productImageFallbackSrc;
  }
  if (brandResolved === "/assets/giftcard-apple.svg" || brandResolved === "/assets/apple-gift-card-icon.svg") {
    return "/assets/apple-gift-card-icon.jpg";
  }
  if (brandResolved === "/assets/giftcard-google-play.png" || brandResolved === "/assets/giftcard-google-play.svg") {
    return "/assets/giftcard-google-play-v2.png";
  }
  if (brandResolved === "/assets/giftcard-netflix.png" || brandResolved === "/assets/giftcard-netflix.svg") {
    return "/assets/giftcard-netflix-v2.png";
  }
  return brandResolved;
}

export function setProductImageFallback(image: HTMLImageElement) {
  if (image.dataset.fallbackApplied === "true") return;
  image.dataset.fallbackApplied = "true";
  image.src = productImageFallbackSrc;
}
