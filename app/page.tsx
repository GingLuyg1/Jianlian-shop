"use client";

import { type CSSProperties, type MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  Bot,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Gift,
  Globe2,
  KeyRound,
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
import { cn } from "@/lib/utils";
import { setRouteDocumentTitle } from "@/lib/navigation/document-title";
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
    desc: "ChatGPT / Claude / Grok 等高阶订阅",
    href: "/products/ai-membership",
    icon: Bot,
    badge: "秒发",
    tags: ["ChatGPT", "Claude", "Grok"],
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
  { key: "steam", title: "Steam 账号", desc: "Steam 成品号与游戏账号", tag: "自动发货", match: /steam/i, href: "/products/digital-accounts?category=steam" },
  { key: "chatgpt", title: "ChatGPT Plus", desc: "Plus / Pro 等会员服务", tag: "自动发货", match: /chatgpt|openai/i, href: "/products/ai-membership?search=ChatGPT" },
  { key: "grok", title: "Grok Super", desc: "Grok 高阶会员服务", tag: "自动发货", match: /grok/i, href: "/products/ai-membership?search=Grok" },
];

const highlights = [
  { title: "购买前核对", desc: "地区、规格、库存与交付说明", icon: ShieldCheck },
  { title: "按说明交付", desc: "自动或人工处理，以商品详情为准", icon: Timer },
  { title: "交付后核验", desc: "收到账号、卡密或充值结果后及时检查", icon: CheckCircle2 },
];

const NAIFUAIR_PROMO_VARIANTS = [
  {
    id: "sunset-balcony",
    image: "/assets/banners/naifuair-hero-banner-v2-1.webp",
    width: 2048,
    height: 682,
    objectClassName: "object-[68%_38%] sm:object-[center_38%]",
    alt: "奶芙云 · NaifuAir — 高速机场 · Tk专线 · Claude环境（暮色露台版）",
  },
  {
    id: "palace-steps",
    image: "/assets/banners/naifuair-hero-banner-v2-2.webp",
    width: 2048,
    height: 686,
    objectClassName: "object-[78%_28%] sm:object-[center_26%]",
    alt: "奶芙云 · NaifuAir — 高速机场 · Tk专线 · Claude环境（圣殿长阶版）",
  },
  {
    id: "rain-field",
    image: "/assets/banners/naifuair-hero-banner-v2-3.webp",
    width: 2048,
    height: 698,
    objectClassName: "object-[75%_28%] sm:object-[center_26%]",
    alt: "奶芙云 · NaifuAir — 高速机场 · Tk专线 · Claude环境（雨境版）",
  },
] as const;

const heroSlides: Array<
  | {
      id: string;
      kind: "copy";
      title: string;
      desc: string;
      visual: "globe" | "service";
    }
  | {
      id: string;
      kind: "banner";
      title: string;
      href: string;
      badgeLabel: string;
    }
> = [
  {
    id: "global-digital",
    kind: "copy",
    title: "轻松连接全球数字生活",
    desc: "提供 AI 会员、精选数字账号与全球礼品卡等优质数字服务。下单前请核对商品说明，收到账户和卡密后请第一时间检查。",
    visual: "globe",
  },
  {
    id: "naifuair-promo",
    kind: "banner",
    title: "奶芙云 · NaifuAir — 高速机场 · Tk专线 · Claude环境",
    href: "https://naifuair.com",
    badgeLabel: "访问 naifuair.com",
  },
  {
    id: "delivery-service",
    kind: "copy",
    title: "一站式数字商品交付服务",
    desc: "常用数字商品入口集中展示，按类目快速筛选。补货、批量购买或不确定商品是否适合时，请先联系在线客服确认。",
    visual: "service",
  },
];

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
  const [activeIndex, setActiveIndex] = useState(0);
  const [isMoving, setIsMoving] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [promoVariantIndex, setPromoVariantIndex] = useState(0);
  const prevActiveIndexRef = useRef(0);
  const heroOuterRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const nextIndex = (activeIndex + 1) % heroSlides.length;
  const orderedSlides = [heroSlides[activeIndex], heroSlides[nextIndex]];
  const visibleIndex = isMoving ? nextIndex : activeIndex;
  const isBannerVisible = heroSlides[visibleIndex]?.kind === "banner";
  const activePromoVariant = NAIFUAIR_PROMO_VARIANTS[promoVariantIndex] ?? NAIFUAIR_PROMO_VARIANTS[0];

  useEffect(() => {
    setPromoVariantIndex(Math.floor(Math.random() * NAIFUAIR_PROMO_VARIANTS.length));
  }, []);

  useEffect(() => {
    const prevSlide = heroSlides[prevActiveIndexRef.current];
    const currSlide = heroSlides[activeIndex];
    prevActiveIndexRef.current = activeIndex;
    if (prevSlide?.kind === "banner" && currSlide?.kind !== "banner") {
      setPromoVariantIndex((current) => {
        if (NAIFUAIR_PROMO_VARIANTS.length <= 1) return current;
        const candidates = NAIFUAIR_PROMO_VARIANTS.map((_, idx) => idx).filter((idx) => idx !== current);
        return candidates[Math.floor(Math.random() * candidates.length)] ?? 0;
      });
    }
  }, [activeIndex]);

  useEffect(() => {
    if (isHovered) return;
    let moveTimer: number | null = null;
    const timer = window.setInterval(() => {
      setIsMoving(true);
      moveTimer = window.setTimeout(() => {
        setActiveIndex((current) => (current + 1) % heroSlides.length);
        setIsMoving(false);
      }, 720);
    }, 4500);

    return () => {
      window.clearInterval(timer);
      if (moveTimer !== null) window.clearTimeout(moveTimer);
    };
  }, [isHovered]);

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
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        const rect = el.getBoundingClientRect();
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
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const el = heroOuterRef.current;
    if (!el) return;
    el.style.setProperty("--mx", "0");
    el.style.setProperty("--my", "0");
  }, []);

  const mascotAnchorClassName =
    "hidden lg:flex items-start pointer-events-none select-none absolute top-0 left-[25%] xl:left-[26%] -translate-x-1/2";
  const mascotGirlImgClassName = "h-[108px] xl:h-[118px] w-auto object-contain";
  const mascotFishImgClassName = "h-[60px] xl:h-[66px] w-auto object-contain";

  const parallaxRootStyle: CSSProperties = {
    ["--mx" as string]: "0",
    ["--my" as string]: "0",
    perspective: "900px",
  };
  const backParallaxStyle: CSSProperties = {
    transform: "translate3d(calc(var(--mx) * -3px), calc(var(--my) * -1.5px), -14px)",
    transition: "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)",
    willChange: "transform",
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
      {/* 1. 后景虚层（仅桌面端展示，模拟透过半透明玻璃看到的裙摆与尾巴景深） */}
      {!isMobile ? (
        <div
          aria-hidden="true"
          data-testid="hero-mascots-back"
          className={cn(mascotAnchorClassName, "z-[12] opacity-35 blur-[2px] saturate-90")}
        >
          <div style={backParallaxStyle} className="flex items-start">
            <div className="flex items-end -space-x-2 -translate-y-[58%]">
              <MascotImage
                src="/mascots/gemini-back.png"
                alt=""
                width={284}
                height={380}
                className={mascotGirlImgClassName}
              />
              <MascotImage
                src="/mascots/chatgpt-back.png"
                alt=""
                width={278}
                height={380}
                className={mascotGirlImgClassName}
              />
            </div>
            {/* 占位与前景大肥鱼宽度对齐，保证前后两层坐标严格同心 */}
            <div className="ml-1 w-[86px] xl:w-[95px] shrink-0" aria-hidden="true" />
          </div>
        </div>
      ) : null}

      {/* 2. 内层轮播轨道容器（圆角和轮播溢出裁剪只放在内层） */}
      <section className="relative overflow-hidden rounded-2xl border border-orange-100 bg-[#fff6ed] shadow-sm h-[258px] xl:h-[270px] 2xl:h-[294px]">
        <div
          className={cn(
            "flex h-full w-[200%]",
            isMoving && "transition-transform duration-700 ease-out"
          )}
          style={{ transform: isMoving ? "translateX(-50%)" : "translateX(0)" }}
        >
          {orderedSlides.map((slide) =>
            slide.kind === "banner" ? (
              <a
                key={slide.id}
                href={slide.href}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="hero-promo-banner-link"
                aria-label={`${slide.title}（点击前往 ${slide.href}）`}
                className="group relative block h-full w-1/2 shrink-0 overflow-hidden bg-[#11151d]"
              >
                <img
                  src={activePromoVariant.image}
                  alt={activePromoVariant.alt}
                  width={activePromoVariant.width}
                  height={activePromoVariant.height}
                  loading="eager"
                  decoding="async"
                  draggable={false}
                  className={cn(
                    "h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.02]",
                    activePromoVariant.objectClassName
                  )}
                />
                <span className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent opacity-70 transition-opacity duration-300 group-hover:opacity-45" />
                <span className="pointer-events-none absolute bottom-3 right-4 z-20 inline-flex items-center gap-1 rounded-full border border-white/25 bg-black/45 px-3 py-1 text-[11px] font-semibold text-white/95 backdrop-blur-md transition-all duration-300 group-hover:border-white/50 group-hover:bg-black/65 sm:bottom-4 sm:right-6 sm:text-xs">
                  <span>{slide.badgeLabel}</span>
                  <ArrowRight className="h-3 w-3 transition-transform duration-300 group-hover:translate-x-0.5" />
                </span>
              </a>
            ) : (
              <div
                key={slide.id}
                className="relative h-full w-1/2 shrink-0 overflow-hidden px-6 py-5 2xl:px-8 2xl:py-7"
              >
                <div className="relative z-[15] flex h-full max-w-4xl flex-col justify-center pb-4 lg:max-w-[55%] lg:pb-0 lg:pt-2">
                  <h1 className="max-w-3xl text-xl font-bold leading-tight tracking-tight text-slate-950 sm:text-2xl lg:text-3xl 2xl:text-4xl">
                    {slide.title}
                  </h1>
                  <p className="mt-2 max-w-2xl text-xs leading-5 text-muted-foreground sm:mt-2.5 sm:text-sm sm:leading-6 2xl:text-base">
                    {slide.desc}
                  </p>
                  <div className="mt-3 2xl:mt-5 flex flex-wrap items-center gap-2 text-xs 2xl:text-sm font-medium text-primary">
                    <Link
                      href="/products/all"
                      className="inline-flex items-center gap-1 rounded-full bg-primary px-3.5 py-1 2xl:px-4 2xl:py-1.5 font-semibold text-white shadow-sm transition-colors hover:bg-primary/90"
                    >
                      浏览全部商品
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                    <span className="rounded-full bg-white px-3 py-1 2xl:px-4 2xl:py-1.5 shadow-sm">
                      安全合规
                    </span>
                    <span className="rounded-full bg-white px-3 py-1 2xl:px-4 2xl:py-1.5 shadow-sm">
                      快速交付
                    </span>
                    <span className="rounded-full bg-white px-3 py-1 2xl:px-4 2xl:py-1.5 shadow-sm">
                      专业售后
                    </span>
                  </div>
                </div>

                <HeroVisual type={slide.visual} />
              </div>
            )
          )}
        </div>

        <div className="absolute bottom-3.5 left-6 z-20 flex gap-2">
          {heroSlides.map((slide, index) => (
            <button
              key={slide.id}
              type="button"
              aria-label={`切换到第 ${index + 1} 张首页图`}
              onClick={() => {
                if (index === activeIndex || isMoving) return;
                setActiveIndex(index);
              }}
              className={cn(
                "h-2 rounded-full transition-all",
                index === visibleIndex
                  ? isBannerVisible
                    ? "w-8 bg-white shadow-xs"
                    : "w-8 bg-primary"
                  : isBannerVisible
                  ? "w-2 bg-white/45 hover:bg-white/75"
                  : "w-2 bg-primary/25 hover:bg-primary/45"
              )}
            />
          ))}
        </div>
      </section>

      {/* 3. 上边框物理接触暗影（z-20）与前景 3D 盲盒手办天团层（z-30，仅桌面端渲染） */}
      {!isMobile ? (
        <>
          <div
            aria-hidden="true"
            className="hidden lg:block pointer-events-none select-none absolute top-0 left-[25%] xl:left-[26%] -translate-x-1/2 -translate-y-1/2 z-20 h-2 w-52 bg-[#4a2e3e]/14 blur-[4px] rounded-full"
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
              <div className="flex items-end -space-x-2 -translate-y-[58%]">
                <MascotImage
                  src="/mascots/gemini-front.png"
                  alt="Gemini 娘 3D 手办"
                  width={284}
                  height={380}
                  className={mascotGirlImgClassName}
                />
                <MascotImage
                  src="/mascots/chatgpt-front.png"
                  alt="GPT 娘 3D 手办"
                  width={278}
                  height={380}
                  className={mascotGirlImgClassName}
                />
              </div>
              <div className="ml-1 -translate-y-[88%]">
                <MascotImage
                  src="/mascots/deepseek-sleep.png"
                  alt="钢盆睡觉大肥鱼 3D 手办"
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

function HeroVisual({ type }: { type: string }) {
  if (type === "service") {
    const steps = [
      { title: "选择类目", desc: "按类目进入商品列表" },
      { title: "核对说明", desc: "查看地区、库存和售后" },
      { title: "提交订单", desc: "填写接收信息并提交" },
      { title: "检查交付", desc: "发货后及时核验内容" },
    ];

    return (
      <div className="hero-visual-desktop absolute inset-y-0 right-0 hidden w-[48%] lg:block">
        <div className="absolute right-14 top-1/2 w-[390px] -translate-y-1/2 rounded-2xl border border-orange-100 bg-white/85 p-4 shadow-[0_28px_80px_rgba(214,106,44,0.16)] backdrop-blur">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <PackageCheck className="h-6 w-6" />
            </span>
            <div>
              <div className="text-lg font-bold text-slate-950">
                商品交付流程
              </div>
              <div className="text-sm text-muted-foreground">
                先确认说明，再提交订单
              </div>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2.5">
            {steps.map((item, index) => (
              <div
                key={item.title}
                className="rounded-xl bg-orange-50 px-3 py-3 shadow-[inset_0_0_0_1px_rgba(221,113,47,0.06)]"
              >
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-sm font-bold text-primary">
                    {index + 1}
                  </span>
                  <span className="font-semibold text-slate-900">
                    {item.title}
                  </span>
                </div>
                <div className="mt-2 text-xs leading-5 text-muted-foreground">
                  {item.desc}
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="absolute right-8 top-12 h-28 w-28 rounded-full bg-orange-200/30 blur-2xl" />
        <div className="absolute bottom-10 right-80 h-24 w-24 rounded-full bg-primary/15 blur-2xl" />
      </div>
    );
  }

  return (
    <div className="hero-visual-desktop absolute inset-y-0 right-0 hidden w-[50%] lg:block">
      <div className="absolute right-16 top-1/2 h-72 w-72 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.92)_0%,rgba(255,208,161,0.7)_42%,rgba(255,255,255,0)_72%)]" />
      <div className="absolute right-20 top-1/2 h-56 w-56 -translate-y-1/2 rounded-full border border-orange-200/70" />
      <div className="absolute right-8 top-[43%] h-28 w-[390px] rotate-12 rounded-full border border-orange-300/50" />
      <div className="absolute right-8 top-[51%] h-28 w-[390px] -rotate-12 rounded-full border border-orange-300/40" />
      <Globe2
        className="absolute right-[140px] top-1/2 h-28 w-28 -translate-y-1/2 text-orange-300/80"
        strokeWidth={1.15}
      />
      <span className="absolute right-24 top-16 h-2 w-2 rounded-full bg-primary" />
      <span className="absolute right-80 bottom-16 h-2 w-2 rounded-full bg-primary" />
    </div>
  );
}

export default function HomePage() {
  const { isMobile } = useMobileStorefront();
  const { visibleHrefs: visibleCategoryHrefs, confirmed: categoriesConfirmed, rows: categoryRows } = useVisibleStorefrontCategoryHrefs();

  useEffect(() => {
    setRouteDocumentTitle("Jianlian Shop | 精选数字商品与海外服务");
  }, []);

  const visibleCategoryCards = sortStorefrontCategoryItems(
    categoryCards
      .filter((item) => !isCatalogCategoryHref(item.href) || !categoriesConfirmed || visibleCategoryHrefs.has(item.href))
      .map((item) => {
        if (categoryRows && isCatalogCategoryHref(item.href)) {
          const primary = findVisibleStorefrontPrimaryCategory(item.href, categoryRows);
          if (primary?.name) {
            const normalizedTitle = primary.name
              .replace(/国际\s*sim\s*卡|国际电话卡/gi, "国际 SIM 卡")
              .replace(/数字\s*\/\s*社媒账号/g, "数字 / 社媒账号")
              .replace(/礼品卡\s*\/\s*充值卡/g, "礼品卡 / 充值卡");
            return { ...item, title: normalizedTitle };
          }
        }
        return item;
      }),
    categoryRows
  );
  const visibleHotLinks = hotLinks.filter((item) => {
    const categoryHref = item.href.split("?")[0];
    return !isCatalogCategoryHref(categoryHref) || visibleCategoryHrefs.has(categoryHref);
  });
  const [hotMinPrices, setHotMinPrices] = useState<Record<string, number>>({});
  useEffect(() => {
    let cancelled = false;
    fetch("/api/catalog/products?page=1&pageSize=200&inStockOnly=1")
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: {
        data?: { products?: Array<{ name?: string | null; min_price?: number | string | null; price?: number | string | null }> };
        items?: Array<{ name?: string | null; min_price?: number | string | null; price?: number | string | null }>;
      } | null) => {
        const list = payload?.data?.products ?? payload?.items ?? [];
        if (cancelled || !list.length) return;
        const mins: Record<string, number> = {};
        for (const p of list) {
          const name = String(p.name ?? "");
          const price = Number(p.min_price ?? p.price ?? 0);
          if (!Number.isFinite(price) || price <= 0) continue;
          for (const hot of hotLinks) {
            if (hot.match.test(name) && (mins[hot.key] === undefined || price < mins[hot.key])) {
              mins[hot.key] = price;
            }
          }
        }
        if (Object.keys(mins).length > 0) setHotMinPrices(mins);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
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

    for (const card of sortStorefrontCategoryItems(categoryCards, categoryRows)) {
      if (!isCatalogCategoryHref(card.href) || !visibleCategoryHrefs.has(card.href)) continue;
      const primary = findVisibleStorefrontPrimaryCategory(card.href, categoryRows);
      if (!primary) continue;
      const visuals = fallbackCategoriesByPath[card.href] ?? [];
      const queryKey = card.href === "/products/sim-cards" ? "country" : "category";
      const children = getChildCategories(categoryRows, primary.id);
      if (children.length === 0) continue;

      const subItems = children.map((child) => {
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
      });

      tree.push({
        path: card.href,
        primaryId: primary.id,
        primaryName: primary.name || card.title,
        icon: card.icon,
        items: subItems,
      });
    }

    return tree;
  }, [categoryRows, visibleCategoryHrefs]);

  const mobileSecondaryItems = useMemo(() => {
    return mobileCategoryTree.flatMap((cat) => cat.items);
  }, [mobileCategoryTree]);

  return (
    <PublicLayout
      mobileNavigationUntilLg
      viewportLocked={!isMobile}
      contentClassName={cn(
        "mx-auto max-w-[1540px] px-4 py-3 md:px-5 md:pt-2.5 md:!pb-[20px] pb-12",
        isMobile && "!px-3 !py-2.5 !pb-16"
      )}
    >
      <div className={cn("flex flex-col gap-3 md:gap-3.5", !isMobile && "lg:h-full lg:min-h-0", isMobile && "!gap-3")}>
        <div className={cn(
          "shrink-0 [&_h1]:text-xl [&_h1]:sm:text-2xl [&_h1]:lg:text-3xl [&_h1]:2xl:text-4xl [&_p]:mt-2 [&_p]:text-xs [&_p]:leading-5 [&_p]:sm:mt-2.5 [&_p]:sm:text-sm [&_p]:sm:leading-6 [&_p]:2xl:text-base [&_section>div:first-child>div]:px-5 [&_section>div:first-child>div]:py-4 [&_section>div:first-child>div]:pb-8 [&_section>div:first-child>div]:lg:px-7 [&_section>div:first-child>div]:lg:py-6 [&_section>div:last-child]:bottom-3 [&_section>div:last-child]:left-5 [&_section>div:last-child]:lg:bottom-4 [&_section>div:last-child]:lg:left-7",
          isMobile && "[&_h1]:!text-xl [&_h1]:!leading-7 [&_p]:!mt-2 [&_p]:!text-xs [&_p]:!leading-5 [&_section]:!min-h-0 [&_section>div:first-child]:!min-h-[168px] [&_section>div:first-child>div]:!px-4 [&_section>div:first-child>div]:!py-3.5 [&_section>div:first-child>div]:!pb-9 [&_section>div:last-child]:!bottom-2.5 [&_section>div:last-child]:!left-4 [&_.hero-visual-desktop]:!hidden"
        )}>
          <HeroCarousel />
        </div>

        <section
          data-testid="home-lower-bento"
          className={cn(
            "grid items-stretch gap-3.5 xl:grid-cols-[minmax(0,1fr)_368px]",
            !isMobile && "lg:min-h-0 lg:flex-1",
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
                <span className="rounded-full bg-orange-50 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                  共 {mobileSecondaryItems.length} 项
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {mobileSecondaryItems.map((item) => (
                  <Link
                    key={item.id}
                    href={item.targetUrl}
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
              "flex min-h-0 flex-col justify-between p-4 lg:p-5",
              isMobile && "!rounded-2xl !p-3.5"
            )}
          >
            {/* 顶栏：玻璃图标 + 标题 + 高频快捷胶囊 */}
            <div className="mb-3.5 flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b border-orange-100/80 pb-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className={cn(glass.icon, "h-10 w-10")}>
                  <LayoutGrid className="h-5 w-5" />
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
                "grid min-h-0 flex-1 grid-cols-2 gap-3 2xl:grid-cols-3",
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
                    className={cn(
                      "group relative flex min-h-0 flex-col justify-between overflow-hidden rounded-2xl border p-3.5 transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-[0_14px_28px_-18px_rgba(186,96,38,0.35)] lg:p-4",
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
                          "h-10 w-10 transition-transform duration-200 group-hover:scale-105 lg:h-11 lg:w-11",
                          isMobile && "!h-9 !w-9"
                        )}
                      >
                        <Icon className={cn("h-5 w-5", isMobile && "!h-4 !w-4")} />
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

                    <div className={cn("mt-2.5 min-w-0", isMobile && "!mt-0 flex-1")}>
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
                      <p className="mt-1 truncate text-xs leading-5 text-slate-500 lg:text-[13px]">
                        {category.desc}
                      </p>
                      {!isMobile && category.tags?.length ? (
                        <div className="mt-2 hidden flex-wrap items-center gap-1.5 2xl:flex">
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
                "mt-3.5 grid shrink-0 gap-2 rounded-2xl px-3.5 py-2.5 sm:grid-cols-3",
                isMobile && "!grid-cols-1 !gap-2"
              )}
            >
              {highlights.map((item, idx) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className={cn(
                      "flex items-center gap-2.5 min-w-0",
                      idx > 0 && "sm:border-l sm:border-orange-200/60 sm:pl-3"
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

          {/* 右翼旗舰暖光玻璃面板：热门爆款直达 + 底部推广返佣 & 合规声明 */}
          <div
            data-testid="home-hot-bento"
            className={cn(
              glass.surface,
              "flex min-h-0 flex-col justify-between p-4 lg:p-5",
              isMobile && "!rounded-2xl !p-3.5"
            )}
          >
            <div className="mb-3.5 flex shrink-0 items-center justify-between gap-2 border-b border-orange-100/80 pb-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className={cn(glass.icon, "h-10 w-10")}>
                  <Sparkles className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-base font-bold tracking-tight text-slate-950 md:text-lg">热门入口</h2>
                  <p className="mt-0.5 truncate text-xs text-slate-500">实时同步热门品类最低现货价</p>
                </div>
              </div>
              <span className="shrink-0 rounded-full border border-emerald-200/80 bg-emerald-50/90 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                7×24h 自动发
              </span>
            </div>

            <div
              className={cn(
                "grid min-h-0 flex-1 grid-cols-2 gap-2.5 xl:grid-cols-1 xl:auto-rows-fr",
                isMobile && "!grid-cols-2 !gap-2"
              )}
            >
              {visibleHotLinks.map((item, idx) => {
                const minPrice = hotMinPrices[item.key];
                const rankLabel = String(idx + 1).padStart(2, "0");
                return (
                  <Link
                    key={item.title}
                    href={item.href}
                    className={cn(
                      glass.inset,
                      "group flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:bg-white hover:shadow-[0_12px_24px_-18px_rgba(186,96,38,0.32)]",
                      isMobile && "!px-2.5 !py-2"
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={cn(
                          "hidden h-8 w-8 shrink-0 items-center justify-center rounded-xl font-mono text-xs font-extrabold sm:flex",
                          idx < 2
                            ? "bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-xs"
                            : "bg-orange-100/85 text-primary ring-1 ring-orange-200/70"
                        )}
                      >
                        {rankLabel}
                      </span>
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5">
                          <span className={cn("truncate text-[15px] font-bold text-slate-950 transition-colors group-hover:text-primary", isMobile && "!text-[13px]")}>
                            {item.title}
                          </span>
                          <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200/70">
                            {item.tag}
                          </span>
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-slate-500">
                          {item.desc}
                        </span>
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {minPrice !== undefined ? (
                        <span className="rounded-lg bg-orange-50/90 px-2 py-1 text-xs font-extrabold tabular-nums text-primary ring-1 ring-inset ring-orange-200/70">
                          ¥{minPrice % 1 === 0 ? minPrice.toFixed(0) : minPrice.toFixed(2)} 起
                        </span>
                      ) : null}
                      <ArrowRight className="h-4 w-4 text-primary/75 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-primary" />
                    </div>
                  </Link>
                );
              })}
            </div>

            {/* 底部融合条：合规声明 + 推广返佣 3% 快捷入口（与左翼质保条底边齐平） */}
            <div className="mt-3.5 flex shrink-0 items-center justify-between gap-2.5 rounded-2xl border border-orange-200/80 bg-gradient-to-r from-[#fff6eb] via-[#fffaf3] to-[#fff1e0] px-3.5 py-2.5 text-xs text-slate-700 shadow-[inset_0_1px_0_#fff]">
              <div className="flex min-w-0 items-center gap-2">
                <ShieldCheck className="h-4 w-4 shrink-0 text-primary" />
                <span className="truncate font-medium text-slate-700">
                  仅提供合法合规数字服务
                </span>
              </div>
              <Link
                href="/promotion"
                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-primary shadow-2xs ring-1 ring-orange-200/80 transition hover:bg-orange-50"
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

