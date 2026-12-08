"use client";

import { type CSSProperties, type MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BookOpen,
  Bot,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  CreditCard,
  Gift,
  Globe2,
  KeyRound,
  Layers,
  LayoutGrid,
  MessageCircle,
  PackageCheck,
  ShieldCheck,
  Sparkles,
  Timer,
  Wallet,
  type LucideIcon,
} from "lucide-react";

import PublicLayout from "@/components/layout/PublicLayout";
import glass from "@/components/account/AccountGlass.module.css";
import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import { fallbackCategoriesByPath, simRegionCode } from "@/lib/catalog/storefront-category-visuals";
import {
  findVisibleStorefrontPrimaryCategory,
  isCatalogCategoryHref,
  sortStorefrontCategoryItems,
  storefrontCategoryPaths,
} from "@/lib/catalog/visible-storefront-category-routes";
import { getChildCategories, normalizeText } from "@/lib/supabase/public-catalog";
import {
  DEFAULT_HOME_HERO_CAROUSEL_CONFIG,
  normalizeHomeHeroCarouselConfig,
  resolveVariantImageForViewport,
  type HeroBannerViewportTier,
  type HeroCarouselSlideConfig,
  type HomeHeroCarouselConfig,
} from "@/lib/home-hero-carousel";
import { fetchPublicSettings } from "@/lib/settings/client";
import { cn } from "@/lib/utils";
import { setRouteDocumentTitle } from "@/lib/navigation/document-title";
import { startStorefrontPageExit } from "@/lib/motion/storefront-page-transition";
import { useVisibleStorefrontCategoryHrefs } from "@/hooks/use-visible-storefront-categories";

const categoryCards = [
  {
    title: "数字 / 社媒账号",
    desc: "Apple ID / Steam / Gmail / X 等精选账号",
    href: "/products/digital-accounts",
    icon: KeyRound,
    badge: "热销",
    tags: ["Apple ID", "Steam", "Gmail"],
    active: true,
  },
  {
    title: "AI 会员充值",
    desc: "ChatGPT / Gemini 等 AI 会员订阅",
    href: "/products/ai-membership",
    icon: Bot,
    badge: "秒发",
    tags: ["ChatGPT", "Gemini"],
  },
  {
    title: "礼品卡 / 充值卡",
    desc: "Apple Gift Card / PSN / Steam 等官方卡密",
    href: "/products/gift-cards",
    icon: Gift,
    badge: "直充",
    tags: ["美区礼品卡", "Steam", "Netflix"],
  },
  {
    title: "国际 SIM 卡",
    desc: "海外原生实体卡与低月租接码通信服务",
    href: "/products/sim-cards",
    icon: CreditCard,
    badge: "原生卡",
    tags: ["Giffgaff", "Haha SIM", "One NZ"],
  },
  {
    title: "账号充值",
    desc: "账户余额实时入账，支持多渠道无忧结算",
    href: "/products/account-recharge",
    icon: Wallet,
    badge: "即时到账",
    tags: ["支付宝", "微信", "USDT"],
  },
  {
    title: "全部商品",
    desc: "全站数字资源与现货库存一站式检索筛选",
    href: "/products/all",
    icon: LayoutGrid,
    badge: "全站现货",
    tags: ["按地区", "按库存", "实时价格"],
  },
];

const hotLinks = [
  { key: "apple-id", title: "Apple ID", desc: "多地区 Apple ID 与成品账号", tag: "自动发货", match: /apple\s*id|苹果\s*id/i, href: "/products/digital-accounts?category=apple-id" },
  { key: "gmail", title: "Gmail 邮箱", desc: "精选高质量 Gmail 成品邮箱账号", tag: "自动发货", match: /gmail|谷歌邮箱/i, href: "/products/digital-accounts?category=gmail" },
  { key: "ai-sub", title: "AI 会员订阅", desc: "ChatGPT / Gemini 等 AI 会员订阅", tag: "自动发货", match: /chatgpt|openai|claude|grok|gemini/i, href: "/products/ai-membership" },
  { key: "giffgaff", title: "Giffgaff 赠5英镑", desc: "英国原生实体 SIM 卡 · 激活赠 £5 话费", tag: "现货直发", match: /giffgaff\s*赠\s*5\s*英镑|giffgaff-sim-5gbp/i, href: "/products/sim-cards?country=uk" },
];

const HOT_RANK_BADGE_CLASSES = [
  "bg-gradient-to-br from-[#c9470e] to-[#df5c1c] text-white shadow-xs",
  "bg-gradient-to-br from-[#e6732d] to-[#f18c44] text-white shadow-2xs",
  "bg-gradient-to-br from-[#f6a96c] to-[#f9bf8a] text-white",
  "bg-gradient-to-br from-[#fde1c2] to-[#ffedd8] text-[#b45318] ring-1 ring-orange-200/80",
] as const;

const highlights = [
  { title: "购买前核对", desc: "地区、规格、库存与交付说明", icon: ShieldCheck },
  { title: "按说明交付", desc: "自动或人工处理，以商品详情为准", icon: Timer },
  { title: "交付后核验", desc: "收到账号、卡密或充值结果后及时检查", icon: CheckCircle2 },
];

const DEFAULT_HERO_SLIDES = DEFAULT_HOME_HERO_CAROUSEL_CONFIG.slides;

function getViewportTier(
  width: number | null,
  isMobile: boolean,
  boxRatio: number | null
): HeroBannerViewportTier {
  if (boxRatio !== null && Number.isFinite(boxRatio) && boxRatio > 0) {
    if (boxRatio < 2.25) return "mobile";
    if (boxRatio >= 4.55) return "wide";
    return "desktop";
  }
  if (width !== null) {
    if (width < 640) return "mobile";
    if (width >= 1536) return "wide";
    return "desktop";
  }
  return isMobile ? "mobile" : "desktop";
}

function getEnabledVariants(slide: HeroCarouselSlideConfig) {
  const enabled = slide.variants.filter((v) => v.enabled && Boolean(v.desktopImage));
  return enabled.length > 0 ? enabled : slide.variants;
}

function pickInitialVariantMap(slides: HeroCarouselSlideConfig[]) {
  const next: Record<string, number> = {};
  for (const slide of slides) {
    const pool = getEnabledVariants(slide);
    next[slide.id] =
      slide.randomizeVariant && pool.length > 1
        ? Math.floor(Math.random() * pool.length)
        : 0;
  }
  return next;
}

function MascotImage({
  src,
  alt,
  width,
  height,
  className,
}: {
  src: string;
  alt: string;
  width: number;
  height: number;
  className: string;
}) {
  const [loaded, setLoaded] = useState(false);

  return (
    <Image
      src={src}
      alt={alt}
      width={width}
      height={height}
      loading="lazy"
      decoding="async"
      fetchPriority="low"
      draggable={false}
      onLoad={() => setLoaded(true)}
      className={cn(
        className,
        "select-none pointer-events-none transition-opacity duration-300",
        loaded ? "opacity-100" : "opacity-0"
      )}
    />
  );
}

function HeroCarousel() {
  const { isMobile } = useMobileStorefront();
  const [carouselConfig, setCarouselConfig] = useState<HomeHeroCarouselConfig>(DEFAULT_HOME_HERO_CAROUSEL_CONFIG);
  const [viewportWidth, setViewportWidth] = useState<number | null>(null);
  const [boxRatio, setBoxRatio] = useState<number | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [autoplayNonce, setAutoplayNonce] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [variantIndexBySlide, setVariantIndexBySlide] = useState<Record<string, number>>({});
  const prevSlideIdRef = useRef<string | null>(null);
  const heroOuterRef = useRef<HTMLDivElement | null>(null);
  const heroSectionRef = useRef<HTMLElement | null>(null);
  const heroRectRef = useRef<DOMRect | null>(null);
  const rafRef = useRef<number | null>(null);

  const activeSlides = useMemo(() => {
    const enabled = carouselConfig.slides.filter(
      (slide) => slide.enabled && getEnabledVariants(slide).length > 0
    );
    return enabled.length > 0 ? enabled : DEFAULT_HERO_SLIDES;
  }, [carouselConfig.slides]);

  const safeActiveIndex = activeIndex % activeSlides.length;
  const hasMultipleSlides = activeSlides.length > 1;
  const visibleSlide = activeSlides[safeActiveIndex] ?? activeSlides[0];
  const isDarkSlideVisible = Boolean(visibleSlide?.showBottomScrim);
  const viewportTier = getViewportTier(viewportWidth, isMobile, boxRatio);

  const goToSlide = useCallback(
    (nextIdx: number) => {
      if (activeSlides.length <= 1) return;
      const normalized = ((nextIdx % activeSlides.length) + activeSlides.length) % activeSlides.length;
      setActiveIndex(normalized);
      setAutoplayNonce((n) => n + 1);
    },
    [activeSlides.length]
  );

  const handlePrevSlide = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.stopPropagation();
      goToSlide(safeActiveIndex - 1);
    },
    [goToSlide, safeActiveIndex]
  );

  const handleNextSlide = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.stopPropagation();
      goToSlide(safeActiveIndex + 1);
    },
    [goToSlide, safeActiveIndex]
  );

  useEffect(() => {
    let cancelled = false;
    fetchPublicSettings()
      .then((settings) => {
        if (cancelled) return;
        const normalized = normalizeHomeHeroCarouselConfig(settings.home_hero_carousel_config);
        setCarouselConfig(normalized);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const syncWidth = () => {
      setViewportWidth(window.innerWidth);
      heroRectRef.current = null;
    };
    syncWidth();
    window.addEventListener("resize", syncWidth, { passive: true });
    return () => window.removeEventListener("resize", syncWidth);
  }, []);

  useEffect(() => {
    const el = heroSectionRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const syncRatio = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setBoxRatio(rect.width / rect.height);
      }
    };
    syncRatio();
    const observer = new ResizeObserver(syncRatio);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setVariantIndexBySlide((current) => {
      const next = { ...current };
      const picked = pickInitialVariantMap(activeSlides);
      for (const slide of activeSlides) {
        if (typeof next[slide.id] !== "number") {
          next[slide.id] = picked[slide.id] ?? 0;
        }
      }
      return next;
    });
  }, [activeSlides]);

  useEffect(() => {
    const currentSlide = activeSlides[safeActiveIndex];
    const prevId = prevSlideIdRef.current;
    prevSlideIdRef.current = currentSlide?.id ?? null;
    if (!prevId || !currentSlide || prevId === currentSlide.id) return;

    const prevSlide = activeSlides.find((s) => s.id === prevId);
    if (!prevSlide || !prevSlide.randomizeVariant) return;
    const pool = getEnabledVariants(prevSlide);
    if (pool.length <= 1) return;

    setVariantIndexBySlide((current) => {
      const currIdx = current[prevId] ?? 0;
      const candidates = pool.map((_, idx) => idx).filter((idx) => idx !== currIdx);
      const nextIdx = candidates[Math.floor(Math.random() * candidates.length)] ?? 0;
      return { ...current, [prevId]: nextIdx };
    });
  }, [activeSlides, safeActiveIndex]);

  useEffect(() => {
    if (isHovered || !hasMultipleSlides) return;
    const intervalMs = Math.max(2000, carouselConfig.autoplayIntervalMs || 4500);
    const timer = window.setInterval(() => {
      setActiveIndex((current) => (current + 1) % activeSlides.length);
    }, intervalMs);

    return () => {
      window.clearInterval(timer);
    };
  }, [isHovered, hasMultipleSlides, activeSlides.length, carouselConfig.autoplayIntervalMs, autoplayNonce]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const handleMouseMove = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (isMobile) return;
      const el = heroOuterRef.current;
      if (!el) return;
      const clientX = event.clientX;
      const clientY = event.clientY;
      if (rafRef.current !== null) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        const rect = heroRectRef.current ?? (heroRectRef.current = el.getBoundingClientRect());
        if (rect.width <= 0 || rect.height <= 0) return;
        const mx = Math.max(-1, Math.min(1, ((clientX - rect.left) / rect.width) * 2 - 1));
        const my = Math.max(-1, Math.min(1, ((clientY - rect.top) / rect.height) * 2 - 1));
        el.style.setProperty("--mx", mx.toFixed(4));
        el.style.setProperty("--my", my.toFixed(4));
      });
    },
    [isMobile]
  );

  const handleMouseLeave = useCallback(() => {
    setIsHovered(false);
    heroRectRef.current = null;
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const el = heroOuterRef.current;
    if (!el) return;
    el.style.setProperty("--mx", "0");
    el.style.setProperty("--my", "0");
  }, []);

  const sectionSizeStyle = useMemo<CSSProperties | undefined>(() => {
    if (carouselConfig.sizingMode === "aspect_ratio") {
      if (viewportTier === "mobile") {
        return {
          aspectRatio: String(carouselConfig.mobileAspectRatio),
          maxHeight: "360px",
        };
      }
      return {
        aspectRatio: String(carouselConfig.desktopAspectRatio),
        maxHeight: `${carouselConfig.maxDesktopHeight}px`,
      };
    }

    const isDefaultFixedHeight =
      carouselConfig.desktopHeightLg === DEFAULT_HOME_HERO_CAROUSEL_CONFIG.desktopHeightLg &&
      carouselConfig.desktopHeightXl === DEFAULT_HOME_HERO_CAROUSEL_CONFIG.desktopHeightXl &&
      carouselConfig.desktopHeight2xl === DEFAULT_HOME_HERO_CAROUSEL_CONFIG.desktopHeight2xl &&
      carouselConfig.mobileHeight === DEFAULT_HOME_HERO_CAROUSEL_CONFIG.mobileHeight;

    if (isDefaultFixedHeight) return undefined;

    if (viewportTier === "mobile") {
      return { height: `${carouselConfig.mobileHeight}px` };
    }
    if (viewportWidth !== null) {
      if (viewportWidth >= 1536) return { height: `${carouselConfig.desktopHeight2xl}px` };
      if (viewportWidth >= 1280) return { height: `${carouselConfig.desktopHeightXl}px` };
    }
    return { height: `${carouselConfig.desktopHeightLg}px` };
  }, [carouselConfig, viewportTier, viewportWidth]);

  const mascotAnchorClassName =
    "hidden lg:flex items-start pointer-events-none select-none absolute top-0 left-[calc(25%+30px)] xl:left-[calc(26%+30px)] -translate-x-1/2";
  const mascotFishImgClassName = "h-[60px] xl:h-[66px] w-auto object-contain";

  const parallaxRootStyle: CSSProperties = {
    ["--mx" as string]: "0",
    ["--my" as string]: "0",
    perspective: "900px",
  };
  const frontParallaxStyle: CSSProperties = {
    transform:
      "translate3d(calc(var(--mx) * 3px), calc(var(--my) * 1.5px), 12px) rotateY(calc(var(--mx) * 4deg)) rotateX(calc(var(--my) * -2.5deg))",
    transition: "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)",
    willChange: "transform",
  };

  return (
    <div
      ref={heroOuterRef}
      data-testid="hero-carousel-outer"
      onMouseEnter={() => setIsHovered(true)}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={parallaxRootStyle}
      className="relative z-30 overflow-visible"
    >
      {/* 1. 内层轮播轨道容器（圆角和轮播溢出裁剪只放在内层） */}
      <section
        ref={heroSectionRef}
        style={sectionSizeStyle}
        className={cn(
          "relative overflow-hidden rounded-2xl border border-orange-100 bg-[#fff6ed] shadow-sm",
          carouselConfig.sizingMode === "fixed_height" && !sectionSizeStyle
            ? "h-[220px] sm:h-[288px] xl:h-[300px] 2xl:h-[324px]"
            : "w-full"
        )}
      >
        <div
          className="flex h-full transition-transform duration-500 ease-out"
          style={{ transform: `translate3d(-${safeActiveIndex * 100}%, 0, 0)` }}
        >
          {activeSlides.map((slide, slotIdx) => {
            const pool = getEnabledVariants(slide);
            const variantIdx = (variantIndexBySlide[slide.id] ?? 0) % pool.length;
            const activeVariant = pool[variantIdx] ?? pool[0];
            const imgSrc = resolveVariantImageForViewport(activeVariant, viewportTier);
            const focusX = viewportTier === "mobile" ? activeVariant.mobileFocusX : activeVariant.desktopFocusX;
            const focusY = viewportTier === "mobile" ? activeVariant.mobileFocusY : activeVariant.desktopFocusY;
            const useFeatherMask = activeVariant.objectFit === "contain" && Boolean(activeVariant.edgeFeather);
            const slideBoxStyle: CSSProperties = {
              backgroundColor: activeVariant.backgroundColor || "#fff6ed",
              backgroundImage: activeVariant.backgroundGradient || undefined,
            };
            const desktopOffsetX = viewportTier !== "mobile" ? Number(activeVariant.desktopOffsetX ?? 0) : 0;
            const baseScale = activeVariant.scalePercent / 100;
            // Ensure enough horizontal bleed when shifting image right/left so edges never expose blank gaps
            const safeOffsetScale =
              desktopOffsetX !== 0
                ? Math.max(baseScale, Number((1 + (Math.abs(desktopOffsetX) * 2.2) / 1100).toFixed(3)))
                : baseScale;
            const computedTransform =
              desktopOffsetX !== 0
                ? `translateX(${desktopOffsetX}px) scale(${safeOffsetScale})`
                : activeVariant.scalePercent !== 100
                  ? `scale(${baseScale})`
                  : undefined;
            const imgStyle: CSSProperties = {
              objectFit: activeVariant.objectFit,
              objectPosition: `${focusX}% ${focusY}%`,
              transform: computedTransform,
              maskImage: useFeatherMask
                ? "linear-gradient(90deg, transparent 0%, black 4%, black 96%, transparent 100%)"
                : undefined,
              WebkitMaskImage: useFeatherMask
                ? "linear-gradient(90deg, transparent 0%, black 4%, black 96%, transparent 100%)"
                : undefined,
            };

            const innerContent = (
              <>
                <img
                  src={imgSrc}
                  alt={activeVariant.alt || slide.title}
                  loading={slotIdx === 0 ? "eager" : "lazy"}
                  fetchPriority={slotIdx === 0 ? "high" : "auto"}
                  decoding="async"
                  draggable={false}
                  style={imgStyle}
                  className={cn(
                    "h-full w-full transition-transform duration-500 ease-out",
                    activeVariant.scalePercent === 100 && desktopOffsetX === 0 && "group-hover:scale-[1.015]"
                  )}
                />
                {slide.showBottomScrim ? (
                  <span className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent opacity-70 transition-opacity duration-300 group-hover:opacity-45" />
                ) : null}
                {slide.badgeLabel ? (
                  <span
                    className={cn(
                      "pointer-events-none absolute bottom-3 right-4 z-20 inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-semibold backdrop-blur-md transition-all duration-300 sm:bottom-4 sm:right-6 sm:text-xs",
                      slide.showBottomScrim
                        ? "border-white/25 bg-black/45 text-white/95 group-hover:border-white/50 group-hover:bg-black/65"
                        : "border-orange-200/80 bg-white/85 text-slate-800 shadow-sm group-hover:border-primary/40 group-hover:bg-white"
                    )}
                  >
                    <span>{slide.badgeLabel}</span>
                    <ArrowRight className="h-3 w-3 transition-transform duration-300 group-hover:translate-x-0.5" />
                  </span>
                ) : null}
              </>
            );

            const slideClassName = "group relative block h-full min-w-full w-full shrink-0 overflow-hidden";
            const slideKey = `${slide.id}-${slotIdx}`;
            const testId = slide.id === "naifuair-promo" ? "hero-promo-banner-link" : `hero-slide-${slide.id}`;

            if (!slide.href) {
              return (
                <div
                  key={slideKey}
                  data-testid={testId}
                  style={slideBoxStyle}
                  className={slideClassName}
                >
                  {innerContent}
                </div>
              );
            }

            const isInternalLink = slide.href.startsWith("/") && !slide.openInNewTab;
            if (isInternalLink) {
              return (
                <Link
                  key={slideKey}
                  href={slide.href}
                  data-testid={testId}
                  aria-label={`${slide.title}（点击前往 ${slide.href}）`}
                  style={slideBoxStyle}
                  className={slideClassName}
                >
                  {innerContent}
                </Link>
              );
            }

            return (
              <a
                key={slideKey}
                href={slide.href}
                target={slide.openInNewTab ? "_blank" : undefined}
                rel={slide.openInNewTab ? "noopener noreferrer" : undefined}
                data-testid={testId}
                aria-label={`${slide.title}（点击前往 ${slide.href}）`}
                style={slideBoxStyle}
                className={slideClassName}
              >
                {innerContent}
              </a>
            );
          })}
        </div>

        {hasMultipleSlides ? (
          <>
            <button
              type="button"
              data-testid="hero-carousel-prev"
              aria-label="上一张宣传图"
              onClick={handlePrevSlide}
              className={cn(
                "absolute left-2.5 top-1/2 z-20 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border backdrop-blur-md transition-all duration-200 active:scale-95 sm:left-4 sm:h-10 sm:w-10",
                isDarkSlideVisible
                  ? "border-white/25 bg-black/35 text-white/95 hover:border-white/50 hover:bg-black/55"
                  : "border-orange-200/80 bg-white/75 text-slate-800 shadow-sm hover:border-primary/40 hover:bg-white"
              )}
            >
              <ChevronLeft className="h-4 w-4 sm:h-5 sm:w-5" />
            </button>
            <button
              type="button"
              data-testid="hero-carousel-next"
              aria-label="下一张宣传图"
              onClick={handleNextSlide}
              className={cn(
                "absolute right-2.5 top-1/2 z-20 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border backdrop-blur-md transition-all duration-200 active:scale-95 sm:right-4 sm:h-10 sm:w-10",
                isDarkSlideVisible
                  ? "border-white/25 bg-black/35 text-white/95 hover:border-white/50 hover:bg-black/55"
                  : "border-orange-200/80 bg-white/75 text-slate-800 shadow-sm hover:border-primary/40 hover:bg-white"
              )}
            >
              <ChevronRight className="h-4 w-4 sm:h-5 sm:w-5" />
            </button>

            <div className="absolute bottom-3.5 left-6 z-20 flex gap-2">
              {activeSlides.map((slide, index) => (
                <button
                  key={slide.id}
                  type="button"
                  aria-label={`切换到第 ${index + 1} 张首页图`}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (index === safeActiveIndex) return;
                    goToSlide(index);
                  }}
                  className={cn(
                    "h-2 rounded-full transition-all",
                    index === safeActiveIndex
                      ? isDarkSlideVisible
                        ? "w-8 bg-white shadow-xs"
                        : "w-8 bg-primary shadow-xs"
                      : isDarkSlideVisible
                        ? "w-2 bg-white/45 hover:bg-white/75"
                        : "w-2 bg-primary/25 hover:bg-primary/45"
                  )}
                />
              ))}
            </div>
          </>
        ) : null}
      </section>

      {/* 2. 上边框物理接触暗影（z-20）与 DeepSeek 大肥鱼手办层（z-30，仅桌面端渲染） */}
      {!isMobile ? (
        <>
          <div
            aria-hidden="true"
            className="hidden lg:block pointer-events-none select-none absolute top-0 left-[calc(25%+30px)] xl:left-[calc(26%+30px)] -translate-x-1/2 -translate-y-1/2 z-20 h-2 w-24 bg-[#4a2e3e]/16 blur-[4px] rounded-full"
          />
          <div
            aria-hidden="true"
            data-testid="hero-mascots-front"
            className={cn(mascotAnchorClassName, "z-30")}
          >
            <div
              style={frontParallaxStyle}
              className="flex items-start drop-shadow-[2px_6px_9px_rgba(65,38,58,0.20)]"
            >
              <div className="-translate-y-[88%]">
                <MascotImage
                  src="/mascots/deepseek-sleep.png"
                  alt="DeepSeek 大肥鱼 3D 手办"
                  width={375}
                  height={260}
                  className={mascotFishImgClassName}
                />
              </div>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

export default function HomePage() {
  const router = useRouter();
  const { isMobile, mobilePreview } = useMobileStorefront();
  const [isXlDesktop, setIsXlDesktop] = useState(true);
  const {
    visibleHrefs: visibleCategoryHrefs,
    primaryCategories: visiblePrimaryCategories,
    confirmed: categoriesConfirmed,
    rows: categoryRows,
  } = useVisibleStorefrontCategoryHrefs();

  const handleHomeLinkClick = useCallback(
    (event: MouseEvent<HTMLAnchorElement>, href: string) => {
      startStorefrontPageExit(
        event,
        "/",
        href,
        () => router.push(href),
        () => router.prefetch(href)
      );
    },
    [router]
  );

  useEffect(() => {
    setRouteDocumentTitle("Jianlian Shop | 精选数字商品与海外服务");
  }, []);

  useEffect(() => {
    const syncXl = () => setIsXlDesktop(window.innerWidth >= 1280);
    syncXl();
    window.addEventListener("resize", syncXl, { passive: true });
    return () => window.removeEventListener("resize", syncXl);
  }, []);

  const baseVisibleCategoryCards = categoryCards
    .filter((item) => !isCatalogCategoryHref(item.href) || !categoriesConfirmed || visibleCategoryHrefs.has(item.href))
    .map((item) => {
      if (categoryRows && isCatalogCategoryHref(item.href)) {
        const primary = findVisibleStorefrontPrimaryCategory(item.href, categoryRows);
        if (primary) {
          const normalizedTitle = primary.name
            ? primary.name
                .replace(/国际\s*sim\s*卡|国际电话卡/gi, "国际 SIM 卡")
                .replace(/数字\s*\/\s*社媒账号/g, "数字 / 社媒账号")
                .replace(/礼品卡\s*\/\s*充值卡/g, "礼品卡 / 充值卡")
            : item.title;
          const activeChildren = getChildCategories(categoryRows, primary.id);
          if (item.href === "/products/ai-membership" && activeChildren.length > 0) {
            const activeNames = activeChildren.slice(0, 4).map((child) => child.name);
            return {
              ...item,
              title: normalizedTitle,
              tags: activeNames,
              desc: `${activeNames.join("/")}等订阅`,
            };
          }
          return { ...item, title: normalizedTitle };
        }
      }
      return item;
    });
  const existingHomeCardHrefs = new Set(baseVisibleCategoryCards.map((item) => item.href));
  const dynamicHomeCategoryCards = categoryRows
    ? visiblePrimaryCategories
        .filter((entry) => !entry.isBuiltIn && !existingHomeCardHrefs.has(entry.href))
        .map((entry) => {
          const activeChildren = getChildCategories(categoryRows, entry.category.id);
          const childNames = activeChildren.slice(0, 3).map((child) => child.name);
          return {
            title: entry.label,
            desc:
              entry.category.description?.trim() ||
              (childNames.length > 0 ? `${childNames.join(" / ")}等精选商品` : "精选专项数字商品与直达服务"),
            href: entry.href,
            icon: Layers,
            active: false,
            badge: "精选服务",
            tags: childNames.length > 0 ? childNames : ["直达专区", "现货直发"],
          };
        })
    : [];
  const visibleCategoryCards = sortStorefrontCategoryItems(
    [...baseVisibleCategoryCards, ...dynamicHomeCategoryCards],
    categoryRows
  );
  const visibleHotLinks = hotLinks
    .filter((item) => {
      const [categoryHref, rawQuery] = item.href.split("?");
      if (isCatalogCategoryHref(categoryHref) && !(!categoriesConfirmed || visibleCategoryHrefs.has(categoryHref))) {
        return false;
      }
      if (categoryRows && isCatalogCategoryHref(categoryHref) && rawQuery) {
        const params = new URLSearchParams(rawQuery);
        const childSlug = params.get("category") ?? params.get("country");
        if (childSlug) {
          const primary = findVisibleStorefrontPrimaryCategory(categoryHref, categoryRows);
          if (!primary) return false;
          const activeChildren = getChildCategories(categoryRows, primary.id);
          if (activeChildren.length > 0) {
            const normalizedTarget = normalizeText(childSlug);
            const matchedChild = activeChildren.some(
              (child) =>
                normalizeText(child.slug) === normalizedTarget ||
                normalizeText(child.name) === normalizedTarget
            );
            if (!matchedChild) return false;
          }
        }
      }
      return true;
    })
    .map((item) => {
      if (item.key === "ai-sub" && categoryRows) {
        const primary = findVisibleStorefrontPrimaryCategory("/products/ai-membership", categoryRows);
        if (primary) {
          const activeNames = getChildCategories(categoryRows, primary.id)
            .slice(0, 4)
            .map((child) => child.name);
          if (activeNames.length > 0) {
            return { ...item, desc: `${activeNames.join("/")}等订阅` };
          }
        }
      }
      return item;
    });
  const [activeMobilePrimaryIndex, setActiveMobilePrimaryIndex] = useState(0);

  const mobileCategoryTree = useMemo(() => {
    if (!categoryRows) return [];
    const tree: Array<{
      path: string;
      primaryId: string;
      primaryName: string;
      icon: LucideIcon;
      items: Array<{
        id: string;
        name: string;
        targetUrl: string;
        image?: string;
        code?: string;
      }>;
    }> = [];

    const seenPrimaryIds = new Set<string>();
    const appendPrimaryTreeEntry = (card: { href: string; title: string; icon: LucideIcon }) => {
      if (!isCatalogCategoryHref(card.href) || !visibleCategoryHrefs.has(card.href)) return;
      const primary = findVisibleStorefrontPrimaryCategory(card.href, categoryRows);
      if (!primary || seenPrimaryIds.has(primary.id)) return;
      seenPrimaryIds.add(primary.id);
      const visuals = fallbackCategoriesByPath[card.href] ?? [];
      const queryKey = card.href === "/products/sim-cards" ? "country" : "category";
      const children = getChildCategories(categoryRows, primary.id);

      const subItems =
        children.length > 0
          ? children.map((child) => {
              const normalizedSlug = normalizeText(child.slug);
              const normalizedName = normalizeText(child.name);
              const visual = visuals.find((v) => {
                const aliases = [v.slug, v.name, ...(v.aliases ?? [])].map(normalizeText);
                return aliases.some(
                  (alias) => alias === normalizedSlug || normalizedName.includes(alias) || alias.includes(normalizedName)
                );
              });
              return {
                id: child.id,
                name: child.name,
                targetUrl: `${card.href}?${queryKey}=${encodeURIComponent(child.slug)}`,
                image: visual?.image,
                code: card.href === "/products/sim-cards" ? simRegionCode(child.slug, child.name) : undefined,
              };
            })
          : [
              {
                id: primary.id,
                name: primary.name || card.title,
                targetUrl: card.href,
                image: undefined,
                code: undefined,
              },
            ];

      tree.push({
        path: card.href,
        primaryId: primary.id,
        primaryName: primary.name || card.title,
        icon: card.icon,
        items: subItems,
      });
    };

    for (const card of sortStorefrontCategoryItems(categoryCards, categoryRows)) {
      appendPrimaryTreeEntry(card);
    }
    for (const card of visibleCategoryCards) {
      appendPrimaryTreeEntry(card);
    }
    tree.sort((a, b) => {
      const catA = categoryRows.find((c) => c.id === a.primaryId);
      const catB = categoryRows.find((c) => c.id === b.primaryId);
      const orderA = Number.isFinite(Number(catA?.sort_order)) ? Number(catA?.sort_order) : Number.MAX_SAFE_INTEGER;
      const orderB = Number.isFinite(Number(catB?.sort_order)) ? Number(catB?.sort_order) : Number.MAX_SAFE_INTEGER;
      return orderA - orderB;
    });

    return tree;
  }, [categoryRows, visibleCategoryCards, visibleCategoryHrefs]);

  const mobileSecondaryItems = useMemo(() => {
    return mobileCategoryTree.flatMap((cat) => cat.items);
  }, [mobileCategoryTree]);

  const lockDesktopViewport = !isMobile && isXlDesktop;

  return (
    <PublicLayout
      mobileNavigationUntilLg
      viewportLocked={lockDesktopViewport}
      contentClassName={cn(
        "mx-auto max-w-[1540px] px-4 py-3 md:px-5 md:pt-2.5 md:!pb-[20px] pb-12",
        !lockDesktopViewport && !isMobile && "!pb-12",
        isMobile && "!px-3 !py-2.5 !pb-16"
      )}
    >
      <div className={cn("flex flex-col gap-3 md:gap-3.5", lockDesktopViewport && "xl:h-full xl:min-h-0", isMobile && "!gap-3")}>
        <div className={cn(
          "shrink-0 [&_h1]:text-xl [&_h1]:sm:text-2xl [&_h1]:lg:text-3xl [&_h1]:2xl:text-4xl [&_p]:mt-2 [&_p]:text-xs [&_p]:leading-5 [&_p]:sm:mt-2.5 [&_p]:sm:text-sm [&_p]:sm:leading-6 [&_p]:2xl:text-base [&_section>div:first-child>div]:px-5 [&_section>div:first-child>div]:py-4 [&_section>div:first-child>div]:pb-8 [&_section>div:first-child>div]:lg:px-7 [&_section>div:first-child>div]:lg:py-6 [&_section>div:last-child]:bottom-3 [&_section>div:last-child]:left-5 [&_section>div:last-child]:lg:bottom-4 [&_section>div:last-child]:lg:left-7",
          !isMobile && "lg:-mx-[15px]",
          isMobile && "[&_h1]:!text-xl [&_h1]:!leading-7 [&_p]:!mt-2 [&_p]:!text-xs [&_p]:!leading-5 [&_section]:!min-h-0 [&_section>div:first-child]:!min-h-[168px] [&_section>div:first-child>div]:!px-4 [&_section>div:first-child>div]:!py-3.5 [&_section>div:first-child>div]:!pb-9 [&_section>div:last-child]:!bottom-2.5 [&_section>div:last-child]:!left-4 [&_.hero-visual-desktop]:!hidden"
        )}>
          <HeroCarousel />
        </div>

        <section
          data-testid="home-lower-bento"
          className={cn(
            "grid items-stretch gap-3.5 xl:grid-cols-[minmax(0,1fr)_368px]",
            !isMobile && "lg:mx-auto lg:w-[calc(100%-80px)]",
            lockDesktopViewport && "xl:min-h-0 xl:flex-1",
            isMobile && "!grid-cols-1"
          )}
        >
          {isMobile && mobileSecondaryItems.length > 0 ? (
            <div data-testid="mobile-secondary-direct-grid" className="rounded-2xl border border-orange-200/80 bg-white p-3.5 shadow-sm">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-950">分类直达</h2>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    点击任意子分类直接进入对应商品列表
                  </p>
                </div>
                <span className="shrink-0 whitespace-nowrap rounded-full bg-orange-50 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                  {`共 ${mobileSecondaryItems.length} 项`}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {mobileSecondaryItems.map((item) => (
                  <Link
                    key={item.id}
                    href={item.targetUrl}
                    onClick={(event) => handleHomeLinkClick(event, item.targetUrl)}
                    className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-slate-100 bg-orange-50/25 px-2 py-2.5 text-center transition-colors hover:border-primary/30 hover:bg-orange-50/60"
                  >
                    {item.code ? (
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-xs font-bold text-primary">
                        {item.code}
                      </span>
                    ) : item.image ? (
                      <img
                        src={item.image}
                        alt={item.name}
                        className="h-8 w-8 shrink-0 rounded-lg bg-white object-cover ring-1 ring-slate-200/80"
                      />
                    ) : (
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <KeyRound className="h-4 w-4" />
                      </span>
                    )}
                    <span className="w-full truncate text-xs font-semibold text-slate-900">
                      {item.name}
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          ) : null}

          {/* 左翼旗舰暖光玻璃面板：精选商品分类（3×2 饱满矩阵）+ 快捷入口 + 融合三项质保条 */}
          <div
            data-testid="home-categories-bento"
            className={cn(
              glass.surface,
              "flex min-h-0 flex-col justify-between p-3.5 lg:p-4",
              isMobile && "!rounded-2xl !p-3.5"
            )}
          >
            {/* 顶栏：玻璃图标 + 标题 + 高频快捷胶囊 */}
            <div className="mb-2.5 flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b border-orange-100/80 pb-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className={cn(glass.icon, "h-9 w-9")}>
                  <LayoutGrid className="h-[18px] w-[18px]" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold tracking-tight text-slate-950 md:text-lg">
                      {isMobile ? "核心服务专区" : "精选商品分类"}
                    </h2>
                    <span className="hidden rounded-full border border-orange-200/80 bg-orange-50/90 px-2.5 py-0.5 text-xs font-semibold text-primary sm:inline-flex">
                      免登极速下单
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-slate-500">
                    选择类目直达实时现货列表，库存与售价以商品详情页为准
                  </p>
                </div>
              </div>

              <div className="hidden shrink-0 items-center gap-2 sm:flex">
                <Link
                  href="/account/orders"
                  onClick={(event) => handleHomeLinkClick(event, "/account/orders")}
                  className={cn(
                    glass.button,
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold text-slate-700 transition-all hover:border-orange-300 hover:bg-orange-50/80 hover:text-primary"
                  )}
                >
                  <ClipboardList className="h-3.5 w-3.5 text-primary/85" />
                  <span>订单查询</span>
                </Link>
                <Link
                  href="/tutorials"
                  onClick={(event) => handleHomeLinkClick(event, "/tutorials")}
                  className={cn(
                    glass.button,
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold text-slate-700 transition-all hover:border-orange-300 hover:bg-orange-50/80 hover:text-primary"
                  )}
                >
                  <BookOpen className="h-3.5 w-3.5 text-primary/85" />
                  <span>使用教程</span>
                </Link>
                <Link
                  href="/products/all"
                  onClick={(event) => handleHomeLinkClick(event, "/products/all")}
                  className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-[#df7334] to-[#ea580c] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm shadow-orange-900/15 transition-all hover:brightness-105"
                >
                  <span>全部商品</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>

            {/* 中部：3×2 暖玉玻璃分类矩阵，严格吃满且零空白缺角 */}
            <div
              className={cn(
                "grid min-h-0 flex-1 grid-cols-2 gap-2.5 2xl:grid-cols-3",
                !isMobile && "lg:auto-rows-fr",
                isMobile && "!grid-cols-2 !gap-2"
              )}
            >
              {visibleCategoryCards.map((category) => {
                const Icon = category.icon;
                return (
                  <Link
                    key={category.href}
                    href={category.href}
                    onClick={(event) => handleHomeLinkClick(event, category.href)}
                    className={cn(
                      "group relative flex min-h-0 flex-col justify-between overflow-hidden rounded-2xl border p-3 transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-[0_14px_28px_-18px_rgba(186,96,38,0.35)] lg:p-3.5",
                      isMobile && "!min-h-[68px] !flex-row !items-center !gap-2 !p-2.5",
                      category.active
                        ? "border-orange-200/95 bg-[radial-gradient(ellipse_at_top_right,rgba(255,221,182,0.42),transparent_58%),linear-gradient(145deg,#ffffff_0%,#fff8ef_100%)] shadow-[inset_0_1px_0_#fff]"
                        : "border-[#eedec9]/90 bg-[linear-gradient(145deg,rgba(255,255,255,0.96)_0%,rgba(255,249,241,0.82)_100%)] shadow-[inset_0_1px_0_#fff] hover:bg-[radial-gradient(ellipse_at_top_right,rgba(255,229,198,0.35),transparent_58%),linear-gradient(145deg,#ffffff_0%,#fffaf3_100%)]"
                    )}
                  >
                    <div className={cn("flex items-start justify-between gap-2", isMobile && "shrink-0")}>
                      <span
                        className={cn(
                          glass.icon,
                          "h-9 w-9 transition-transform duration-200 group-hover:scale-105 lg:h-10 lg:w-10",
                          isMobile && "!h-9 !w-9"
                        )}
                      >
                        <Icon className={cn("h-[18px] w-[18px]", isMobile && "!h-4 !w-4")} />
                      </span>
                      {!isMobile && category.badge ? (
                        <span
                          className={cn(
                            "rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset",
                            category.active
                              ? "bg-orange-500/12 text-primary ring-orange-300/70"
                              : "bg-white/90 text-slate-600 ring-orange-100 group-hover:bg-orange-50 group-hover:text-primary group-hover:ring-orange-200/80"
                          )}
                        >
                          {category.badge}
                        </span>
                      ) : null}
                    </div>

                    <div className={cn("mt-2 min-w-0", isMobile && "!mt-0 flex-1")}>
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          className={cn(
                            "truncate text-[15px] font-bold text-slate-950 transition-colors group-hover:text-primary lg:text-base",
                            isMobile && "!text-[13px]"
                          )}
                        >
                          {category.title}
                        </span>
                        <ArrowRight className="hidden h-4 w-4 shrink-0 text-primary opacity-0 transition-all duration-200 group-hover:translate-x-0.5 group-hover:opacity-100 lg:inline" />
                      </div>
                      <p className="mt-0.5 truncate text-xs leading-5 text-slate-500 lg:text-[13px]">
                        {category.desc}
                      </p>
                      {!isMobile && category.tags?.length ? (
                        <div className="mt-1.5 hidden flex-wrap items-center gap-1.5 2xl:flex">
                          {category.tags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded-md border border-orange-100/90 bg-white/85 px-2 py-0.5 text-[11px] font-medium text-slate-600"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </Link>
                );
              })}
            </div>

            {/* 底部融合三项质保条（玻璃内嵌，高度紧凑不溢出左侧栏） */}
            <div
              className={cn(
                glass.inset,
                "mt-2.5 grid shrink-0 grid-cols-1 gap-2 rounded-2xl px-3.5 py-2.5",
                mobilePreview ? "grid-cols-1 gap-2" : "sm:grid-cols-3 sm:gap-3"
              )}
            >
              {highlights.map((item, idx) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className={cn(
                      "flex items-center gap-2.5 min-w-0",
                      idx > 0 &&
                        (mobilePreview
                          ? "border-t border-orange-200/50 pt-2"
                          : "border-t border-orange-200/50 pt-2 sm:border-t-0 sm:border-l sm:border-orange-200/60 sm:pt-0 sm:pl-3")
                    )}
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white text-primary shadow-2xs ring-1 ring-orange-100/90">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-bold text-slate-900">
                        {item.title}
                      </span>
                      <span className="block truncate text-xs text-slate-500">
                        {item.desc}
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 右翼旗舰暖光玻璃面板：热门分类直达 + 底部推广返佣 & 合规声明 */}
          <div
            data-testid="home-hot-bento"
            className={cn(
              glass.surface,
              "flex min-h-0 flex-col justify-between p-3.5 lg:p-4",
              isMobile && "!rounded-2xl !p-3.5"
            )}
          >
            <div className="mb-2.5 flex shrink-0 items-center justify-between gap-2 border-b border-orange-100/80 pb-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className={cn(glass.icon, "h-9 w-9")}>
                  <Sparkles className="h-[18px] w-[18px]" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-base font-bold tracking-tight text-slate-950 md:text-lg">热门分类</h2>
                  <p className="mt-0.5 truncate text-xs text-slate-500">精选高频热门品类，点击极速直达</p>
                </div>
              </div>
            </div>

            <div
              className={cn(
                "grid min-h-0 flex-1 grid-cols-2 gap-2 xl:grid-cols-1 xl:auto-rows-fr",
                isMobile && "!grid-cols-2 !gap-2"
              )}
            >
              {visibleHotLinks.map((item, idx) => {
                const rankLabel = String(idx + 1).padStart(2, "0");
                const rankBadgeClass = HOT_RANK_BADGE_CLASSES[idx] ?? HOT_RANK_BADGE_CLASSES[HOT_RANK_BADGE_CLASSES.length - 1];
                return (
                  <Link
                    key={item.title}
                    href={item.href}
                    onClick={(event) => handleHomeLinkClick(event, item.href)}
                    className={cn(
                      glass.inset,
                      "group flex items-center justify-between gap-2.5 rounded-2xl px-3 py-2 transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:bg-white hover:shadow-[0_12px_24px_-18px_rgba(186,96,38,0.32)]",
                      isMobile && "!px-2.5 !py-2"
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        data-testid={`hot-rank-badge-${rankLabel}`}
                        className={cn(
                          "hidden h-8 w-8 shrink-0 items-center justify-center rounded-xl font-mono text-xs font-extrabold sm:flex",
                          rankBadgeClass
                        )}
                      >
                        {rankLabel}
                      </span>
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5">
                          <span className={cn("truncate text-[14px] font-bold text-slate-950 transition-colors group-hover:text-primary lg:text-[15px]", isMobile && "!text-[13px]")}>
                            {item.title}
                          </span>
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-slate-500">
                          {item.desc}
                        </span>
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <ArrowRight className="h-4 w-4 text-primary/75 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-primary" />
                    </div>
                  </Link>
                );
              })}
            </div>

            {/* 底部融合条：合规声明 + 推广返佣 3% 快捷入口（与左翼质保条底边齐平） */}
            <div className="mt-2.5 flex shrink-0 items-center justify-between gap-2.5 rounded-2xl border border-orange-200/80 bg-gradient-to-r from-[#fff6eb] via-[#fffaf3] to-[#fff1e0] px-3 py-2 text-xs text-slate-700 shadow-[inset_0_1px_0_#fff]">
              <div className="flex min-w-0 items-center gap-2">
                <ShieldCheck className="h-4 w-4 shrink-0 text-primary" />
                <span className="truncate font-medium text-slate-700">
                  仅提供合法合规数字服务
                </span>
              </div>
              <Link
                href="/promotion"
                className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-primary shadow-2xs ring-1 ring-orange-200/80 transition hover:bg-orange-50"
              >
                <span>推广返 3%</span>
                <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </div>
        </section>
      </div>
    </PublicLayout>
  );
}

