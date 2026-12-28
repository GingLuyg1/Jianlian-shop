"use client";

import { type MouseEvent as ReactMouseEvent, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardList,
  Code2,
  Copy,
  Globe,
  Headphones,
  KeyRound,
  Radio,
  Search,
  Server,
  Share2,
  ShieldCheck,
  Terminal,
  Timer,
  Wallet,
  Zap,
} from "lucide-react";

import { HOME_PARTNER_PROMO_SLOTS } from "@/lib/home-showcase-projects";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { startStorefrontPageExit } from "@/lib/motion/storefront-page-transition";
import {
  HOME_SEO_SUBTITLE_EN,
  localizeStorefrontHref,
  type CatalogSeoLocale,
} from "@/lib/seo/catalog-seo-content";
import { cn } from "@/lib/utils";
import RegionFlagBadge from "@/components/ui/RegionFlagBadge";
import styles from "./FlagshipHomeExperience.module.css";

export interface MobileHomeSecondaryItem {
  id: string;
  name: string;
  targetUrl: string;
  image?: string | null;
  code?: string | null;
}

export interface MobileHomeProductCard {
  id: string;
  code: string;
  name: string;
  highlight: string;
  detail: string;
  logo: string;
  href: string;
  tags: readonly string[];
}

interface FlagshipMobileHomeProps {
  locale?: CatalogSeoLocale;
  animatedTotalProducts: number;
  hasLiveCounts: boolean;
  counts: {
    sim?: number;
    digital?: number;
    ai?: number;
    gift?: number;
  };
  simItems: readonly MobileHomeProductCard[];
  digitalItems: readonly MobileHomeProductCard[];
  aiItems: readonly MobileHomeProductCard[];
  giftItems: readonly MobileHomeProductCard[];
  activeSmsDemo: {
    regionTag: string;
    phone: string;
    latency: string;
    code: string;
    service: string;
  };
  copiedCode: boolean;
  onCopyDemoCode: () => void;
  mobileSecondaryItems: MobileHomeSecondaryItem[];
  onNavigateClick: (event: ReactMouseEvent<HTMLAnchorElement>, href: string) => void;
}

type MobileShelfTab = "sim" | "digital" | "ai" | "gift";

export default function FlagshipMobileHome({
  locale = "zh-CN",
  animatedTotalProducts,
  hasLiveCounts,
  counts,
  simItems,
  digitalItems,
  aiItems,
  giftItems,
  activeSmsDemo,
  copiedCode,
  onCopyDemoCode,
  mobileSecondaryItems,
  onNavigateClick,
}: FlagshipMobileHomeProps) {
  const isEn = locale === "en";
  const allProductsHref = localizeStorefrontHref("/products/all", locale);
  const homePath = isEn ? "/en" : "/";
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState("");
  const [shelfTab, setShelfTab] = useState<MobileShelfTab>("sim");
  const [otpTab, setOtpTab] = useState<"sms" | "api">("sms");

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    const targetHref = q ? `${allProductsHref}?keyword=${encodeURIComponent(q)}` : allProductsHref;
    const synthetic = {
      button: 0,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      preventDefault() {},
    };
    const handled = startStorefrontPageExit(
      synthetic,
      homePath,
      targetHref,
      () => router.push(targetHref),
      () => router.prefetch(targetHref)
    );
    if (!handled) {
      router.push(targetHref);
    }
  };

  const sixCoreCategories = useMemo(
    () => [
      {
        title: "数字 / 社媒账号",
        spec: "美 · 日 · 港 · 台多区",
        metric: counts.digital ? `${counts.digital} 款` : "50+ 专区",
        href: localizeStorefrontHref("/products/digital-accounts", locale),
        icons: ["/assets/apple-id-icon.jpg", "/assets/digital-gmail.svg", "/assets/digital-telegram.svg"],
      },
      {
        title: "国际 SIM 卡",
        spec: "海外原生实体号段",
        metric: counts.sim ? `${counts.sim} 款` : "多国原号",
        href: localizeStorefrontHref("/products/sim-cards", locale),
        icons: ["/assets/giffgaff-icon.svg", "/assets/ultra-mobile-icon.svg", "/assets/one-nz-card.png"],
      },
      {
        title: "AI 会员充值",
        spec: "独享成品 · 官方直充",
        metric: counts.ai ? `${counts.ai} 款` : "主流 AI",
        href: localizeStorefrontHref("/products/ai-membership", locale),
        icons: ["/assets/ai-chatgpt-icon.jpg", "/assets/ai-gemini-icon.jpg", "/assets/ai-claude-icon.jpg"],
      },
      {
        title: "礼品卡 / 充值卡",
        spec: "多区官方储值卡密",
        metric: counts.gift ? `${counts.gift} 款` : "多面额",
        href: localizeStorefrontHref("/products/gift-cards", locale),
        icons: ["/assets/apple-gift-card-icon.jpg", "/assets/digital-steam.png", "/assets/giftcard-playstation.svg"],
      },
      {
        title: "API 接码",
        spec: "标准 JSON 开放接口",
        metric: "REST v1",
        href: localizeStorefrontHref("/api-otp", locale),
        icons: [],
        badgeIcon: Zap,
      },
      {
        title: "全球接码",
        spec: "云端多国临时号码",
        metric: "180+ 国",
        href: localizeStorefrontHref("/temp-phone", locale),
        icons: [],
        badgeIcon: Radio,
      },
    ],
    [counts.ai, counts.digital, counts.gift, counts.sim, locale]
  );

  const activeShelfItems = useMemo(() => {
    if (shelfTab === "sim") return simItems;
    if (shelfTab === "digital") return digitalItems;
    if (shelfTab === "ai") return aiItems;
    return giftItems;
  }, [aiItems, digitalItems, giftItems, shelfTab, simItems]);

  const activeShelfHref = localizeStorefrontHref(
    shelfTab === "sim"
      ? "/products/sim-cards"
      : shelfTab === "digital"
        ? "/products/digital-accounts"
        : shelfTab === "ai"
          ? "/products/ai-membership"
          : "/products/gift-cards",
    locale
  );

  const mobileRootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
    if (reducedMotion || document.documentElement.dataset.perfTier === "lite") return;
    const root = mobileRootRef.current;
    if (!root) return;
    const cards = Array.from(root.querySelectorAll<HTMLElement>('[data-mobile-scroll-scale="true"]'));
    if (cards.length === 0) return;

    let rafId = 0;
    const syncScale = () => {
      rafId = 0;
      if (document.documentElement.dataset.storefrontNavigating === "true") return;
      if (document.documentElement.dataset.perfTier === "lite") return;
      const vh = window.innerHeight || 720;
      const focusY = vh * 0.52;
      const values = new Float32Array(cards.length);
      for (let i = 0; i < cards.length; i += 1) {
        const rect = cards[i].getBoundingClientRect();
        const span = Math.max(vh * 0.68, rect.height * 0.9);
        const absD = Math.min(1, Math.abs(rect.top + rect.height * 0.5 - focusY) / span);
        values[i] = absD * absD * (3 - 2 * absD);
      }
      for (let i = 0; i < cards.length; i += 1) {
        const ease = values[i];
        const scale = 1 - ease * 0.055;
        const opacity = 1 - ease * 0.14;
        cards[i].style.transform = `scale(${scale.toFixed(4)})`;
        cards[i].style.opacity = opacity.toFixed(4);
      }
    };
    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(syncScale);
    };
    syncScale();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div
      ref={mobileRootRef}
      data-testid="flagship-home-mobile"
      className="w-full space-y-5 overflow-x-clip bg-transparent px-3 pb-10 pt-3 text-[#241B15]"
    >
      {/* 1. 手机端高定通透首屏：无厚重外框，直连搜索 + 热门词 + 主次操作 */}
      <section data-testid="mobile-flagship-hero" className="space-y-4 px-1 pt-1">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-white/90 bg-white/75 px-3 py-1 text-[11px] font-bold text-[#8A5432] shadow-sm backdrop-blur-md">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          <span>
            {hasLiveCounts
              ? isEn
                ? `${animatedTotalProducts.toLocaleString("en-US")} live items · Auto delivery`
                : `全站 ${animatedTotalProducts.toLocaleString("en-US")} 款实时现货 · 自动交付`
              : isEn
                ? "Jianlian Shop · 6 Digital Categories"
                : "Jianlian Shop · 6 大数字商品专区"}
          </span>
        </div>

        <div>
          <h1 className="text-[30px] font-black leading-[1.1] tracking-[-0.04em] text-[#17120E]">
            {isEn ? "Global Digital Goods," : "全球数字商品，"}
            <span className={cn("mt-0.5 block", styles.heroGradientText)}>
              {isEn ? "Instant Delivery." : "一搜即得。"}
            </span>
          </h1>
          <p className="mt-2 text-[13px] leading-6 text-[#645345]">
            {isEn
              ? HOME_SEO_SUBTITLE_EN
              : "多地区 Apple ID、主流 AI 会员、海外原生实体 SIM 与官方礼品卡，支持支付宝、微信与 USDT。"}
          </p>
        </div>

        {/* 手机端液态玻璃全局搜索栏 */}
        <form
          onSubmit={submitSearch}
          data-testid="mobile-hero-search-form"
          className={cn("flex items-center gap-2 rounded-2xl p-1.5 pl-3.5", styles.heroSearchShell)}
        >
          <Search className="h-4 w-4 shrink-0 text-[#9A7A62]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={isEn ? "Search Apple ID, ChatGPT, Giffgaff..." : "搜 Apple ID、ChatGPT、Giffgaff..."}
            className="min-w-0 flex-1 bg-transparent text-[13px] font-medium text-[#17120E] placeholder:text-[#9A8472] focus:outline-none"
          />
          <button
            type="submit"
            className="shrink-0 whitespace-nowrap rounded-xl bg-gradient-to-r from-[#D96325] to-[#BC4715] px-3.5 py-2 text-xs font-bold text-white shadow-sm active:scale-95"
          >
            {isEn ? "Search" : "搜索"}
          </button>
        </form>

        {/* 横向滑动热门直达词 */}
        <div className="-mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {[
            { label: isEn ? "US Apple ID" : "美区 Apple ID", href: localizeStorefrontHref("/products/digital-accounts?category=apple-id", locale) },
            { label: "ChatGPT Plus", href: localizeStorefrontHref("/products/ai-membership", locale) },
            { label: isEn ? "UK Giffgaff" : "Giffgaff 英国", href: localizeStorefrontHref("/products/sim-cards?country=uk", locale) },
            { label: isEn ? "Apple Gift Card" : "Apple 礼品卡", href: localizeStorefrontHref("/products/gift-cards", locale) },
            { label: isEn ? "Global SMS" : "全球接码", href: localizeStorefrontHref("/temp-phone", locale) },
          ].map((chip) => (
            <Link
              key={chip.label}
              href={chip.href}
              onClick={(e) => onNavigateClick(e, chip.href)}
              className="shrink-0 whitespace-nowrap rounded-full border border-white/90 bg-white/75 px-3 py-1.5 text-[11.5px] font-semibold text-[#4A3A2F] shadow-sm active:scale-95"
            >
              {chip.label}
            </Link>
          ))}
        </div>

        {/* 主次转化按钮 */}
        <div className="flex items-center gap-2.5 pt-0.5">
          <Link
            href={allProductsHref}
            onClick={(e) => onNavigateClick(e, allProductsHref)}
            className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-gradient-to-r from-[#D96325] to-[#BC4715] px-4 text-[13px] font-bold text-white shadow-[0_14px_28px_-14px_rgba(188,71,21,0.7)] active:scale-[0.98]"
          >
            <span>{isEn ? "Browse All Products" : "浏览全部商品"}</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/account/orders"
            onClick={(e) => onNavigateClick(e, "/account/orders")}
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-2xl border border-white/95 bg-white/80 px-4 text-[13px] font-semibold text-[#241B15] shadow-sm active:scale-[0.98]"
          >
            <ClipboardList className="h-4 w-4 text-[#8C6E58]" />
            <span>查单</span>
          </Link>
        </div>
      </section>

      {/* 2. 6 大核心业务真标瓷卡网格 */}
      <section
        data-testid="home-categories-bento"
        className="space-y-3"
      >
        <div className="flex items-center justify-between px-1">
          <h2 className="text-base font-black tracking-tight text-[#17120E]">全站 6 大专区</h2>
          <Link
            href={allProductsHref}
            onClick={(e) => onNavigateClick(e, allProductsHref)}
            className="inline-flex items-center gap-0.5 text-xs font-bold text-[#C24D18]"
          >
            <span>全部目录</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          {sixCoreCategories.map((cat) => {
            const BadgeIcon = cat.badgeIcon;
            return (
              <Link
                key={cat.title}
                href={cat.href}
                onClick={(e) => onNavigateClick(e, cat.href)}
                className={cn(
                  "flex flex-col justify-between rounded-[22px] p-3.5 active:scale-[0.98]",
                  styles.porcelainCard
                )}
              >
                <div>
                  <div className="flex items-center justify-between gap-1.5">
                    {cat.icons.length > 0 ? (
                      <div className="flex items-center -space-x-2">
                        {cat.icons.map((src) => (
                          <span
                            key={src}
                            className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-lg border-2 border-white bg-white p-0.5 shadow-sm"
                          >
                            <img src={src} alt={cat.title} className="h-full w-full rounded object-contain" />
                          </span>
                        ))}
                      </div>
                    ) : BadgeIcon ? (
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#FAF0E4] text-[#C24D18]">
                        <BadgeIcon className="h-4 w-4" />
                      </span>
                    ) : null}
                    <span className="rounded-full bg-[#FAF2E8] px-2 py-0.5 font-mono text-[9.5px] font-bold text-[#9A5328]">
                      {cat.metric}
                    </span>
                  </div>
                  <div className="mt-3 text-[13.5px] font-black text-[#17120E]">{cat.title}</div>
                  <div className="mt-0.5 truncate text-[11px] font-medium text-[#7A685B]">{cat.spec}</div>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* 3. 手机端精选商品横滑画廊（4 类切换 + Snap 滑动浏览真实真标商品） */}
      <section data-testid="mobile-featured-swipe-gallery" className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-base font-black tracking-tight text-[#17120E]">热选单品速览</h2>
          <Link
            href={activeShelfHref}
            onClick={(e) => onNavigateClick(e, activeShelfHref)}
            className="text-xs font-bold text-[#C24D18]"
          >
            查看本类 →
          </Link>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto px-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {(
            [
              { id: "sim", label: "国际 SIM" },
              { id: "digital", label: "数字账号" },
              { id: "ai", label: "AI 会员" },
              { id: "gift", label: "官方礼品卡" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setShelfTab(tab.id)}
              className={cn(
                "shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-bold transition",
                shelfTab === tab.id
                  ? "bg-[#1C1917] text-white shadow-sm"
                  : "border border-white/90 bg-white/75 text-[#625144]"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div
          key={shelfTab}
          className={cn(
            "-mx-3 flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-3 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
            styles.syncDetailEnter
          )}
        >
          {activeShelfItems.slice(0, 6).map((item) => {
            const localizedItemHref = localizeStorefrontHref(item.href, locale);
            return (
            <Link
              key={item.id}
              href={localizedItemHref}
              onClick={(e) => onNavigateClick(e, localizedItemHref)}
              className={cn(
                "flex w-[252px] shrink-0 snap-start flex-col justify-between rounded-[24px] p-4 active:scale-[0.98]",
                styles.porcelainCard
              )}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[#EFE3D6] bg-white p-1 shadow-sm">
                    <img src={item.logo} alt={item.name} className="h-full w-full rounded-xl object-contain" />
                  </span>
                  <span className="rounded-full bg-[#FAF0E4] px-2.5 py-0.5 font-mono text-[10px] font-bold text-[#9A4B24]">
                    {item.code}
                  </span>
                </div>
                <div className="mt-3 text-[15px] font-black text-[#17120E]">{item.name}</div>
                <div className="mt-0.5 text-[11.5px] font-bold text-[#C24D18]">{item.highlight}</div>
                <p className="mt-1.5 line-clamp-2 text-[11.5px] leading-5 text-[#645345]">{item.detail}</p>
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-[#EFE4D7] pt-2.5 text-xs font-bold text-[#17120E]">
                <span className="truncate text-[11px] font-medium text-[#7A685B]">{item.tags.slice(0, 2).join(" · ")}</span>
                <span className="inline-flex shrink-0 items-center gap-0.5 text-[#C24D18]">
                  <span>选购</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </span>
              </div>
            </Link>
            );
          })}
        </div>
      </section>

      {/* 4. 手机端全球接码 × REST API 晨雾香槟暖瓷卡片 */}
      <section data-mobile-scroll-scale="true" data-testid="mobile-otp-workspace" className={cn("rounded-[26px] p-4", styles.champagneInboxSurface)}>
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-black text-[#17120E]">
            {otpTab === "sms" ? (
              <Radio className="h-4 w-4 text-emerald-600" />
            ) : (
              <Terminal className="h-4 w-4 text-[#C24D18]" />
            )}
            <span>{otpTab === "sms" ? "全球接码 · 180+ 国" : "REST API 接码"}</span>
          </div>
          <div className="flex items-center gap-1 rounded-full bg-white/85 p-0.5 ring-1 ring-[#E6D8C8]">
            <button
              type="button"
              onClick={() => setOtpTab("sms")}
              className={cn(
                "rounded-full px-2.5 py-1 text-[11px] font-bold transition",
                otpTab === "sms" ? "bg-[#1C1917] text-white" : "text-[#6E5C4E]"
              )}
            >
              全球接码
            </button>
            <button
              type="button"
              onClick={() => setOtpTab("api")}
              className={cn(
                "rounded-full px-2.5 py-1 text-[11px] font-bold transition",
                otpTab === "api" ? "bg-[#1C1917] text-white" : "text-[#6E5C4E]"
              )}
            >
              API 接口
            </button>
          </div>
        </div>

        {otpTab === "sms" ? (
          <div className="mt-3 space-y-3">
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#E6D8C8] bg-white px-3.5 py-3 shadow-sm">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="rounded bg-[#FAF0E4] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#9A4B24]">
                    {activeSmsDemo.regionTag}
                  </span>
                  <span className="truncate font-mono text-[11px] font-bold text-[#17120E]">{activeSmsDemo.phone}</span>
                </div>
                <div className="mt-1 text-[11px] text-[#7A685B]">{activeSmsDemo.service} · {activeSmsDemo.latency}</div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="font-mono text-lg font-black tracking-[0.12em] text-[#C24D18]">{activeSmsDemo.code}</span>
                <button
                  type="button"
                  onClick={onCopyDemoCode}
                  aria-label="复制演示验证码"
                  className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#E6D8C8] bg-[#FCF9F4] text-[#3C2F26]"
                >
                  {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
            <Link
              href={localizeStorefrontHref("/temp-phone", locale)}
              onClick={(e) => onNavigateClick(e, localizeStorefrontHref("/temp-phone", locale))}
              className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-[#1C1917] text-xs font-bold text-white"
            >
              <span>打开全球网页接码</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        ) : (
          <div className="mt-3 space-y-3">
            <div className="rounded-2xl border border-[#E6D8C8] bg-white p-3 font-mono text-[11px] leading-5 shadow-sm">
              <div className="flex items-center gap-2">
                <span className="rounded bg-[#FAF0E4] px-1.5 py-0.5 text-[10px] font-black text-[#9A4B24]">POST</span>
                <span className="truncate font-bold text-[#17120E]">/api/v1/temp-phone/orders</span>
              </div>
              <div className="mt-1.5 truncate text-[#645345]">{'{ "product": "telegram", "country": "england" }'}</div>
              <div className="mt-1 truncate font-semibold text-emerald-700">{'→ 200 OK · "order_no": "TP2026122801"'}</div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Link
                href={localizeStorefrontHref("/temp-phone", locale)}
                onClick={(e) => onNavigateClick(e, localizeStorefrontHref("/temp-phone", locale))}
                className="flex h-10 items-center justify-center rounded-xl bg-[#1C1917] text-xs font-bold text-white"
              >
                打开手机接码
              </Link>
              <Link
                href={localizeStorefrontHref("/api-docs", locale)}
                onClick={(e) => onNavigateClick(e, localizeStorefrontHref("/api-docs", locale))}
                className="flex h-10 items-center justify-center rounded-xl border border-[#E6D8C8] bg-white text-xs font-bold text-[#241B15]"
              >
                接口文档
              </Link>
            </div>
          </div>
        )}
      </section>

      {/* 5. 高频子专区直达（保留真实后台分类同步） */}
      {mobileSecondaryItems.length > 0 ? (
        <section
          data-mobile-scroll-scale="true"
          data-testid="mobile-secondary-direct-grid"
          className={cn("rounded-[24px] p-4", styles.porcelainCard)}
        >
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[15px] font-black text-[#17120E]">热门专区直达</h2>
            <span className="font-mono text-[11px] font-bold text-[#9A5328]">{mobileSecondaryItems.length} 项</span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {mobileSecondaryItems.map((item) => (
              <Link
                key={item.id}
                href={item.targetUrl}
                onClick={(e) => onNavigateClick(e, item.targetUrl)}
                className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#EDE3D7] bg-white/95 px-2 py-2.5 text-center active:scale-[0.98]"
              >
                {item.code ? (
                  <RegionFlagBadge code={item.code} label={item.name} size="md" />
                ) : item.image ? (
                  <img
                    src={item.image}
                    alt={item.name}
                    className="h-8 w-8 rounded-xl bg-white object-contain ring-1 ring-black/5"
                  />
                ) : (
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FAF1E6] text-[#B85327]">
                    <KeyRound className="h-4 w-4" />
                  </span>
                )}
                <span className="w-full truncate text-[11px] font-bold text-[#241B15]">{item.name}</span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* 6. 推广返佣、余额预存与 API 接口（对齐桌面端第 3 屏顺序） */}
      <section className="space-y-3">
        <h2 className="px-1 text-base font-black tracking-tight text-[#17120E]">
          推广返佣、余额预存与 API 接口。
        </h2>
        <div className="-mx-3 flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-3 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <Link
            href="/promotion"
            onClick={(e) => onNavigateClick(e, "/promotion")}
            className={cn("flex w-[240px] shrink-0 snap-start flex-col justify-between rounded-[24px] p-4", styles.porcelainCard)}
          >
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FAF0E4] px-2.5 py-0.5 text-[11px] font-bold text-[#9A4B24]">
                <Share2 className="h-3 w-3 text-[#C85A26]" />
                <span>推广返佣</span>
              </span>
              <div className="mt-3 text-4xl font-black tracking-tight text-[#C24D18]">3%+</div>
              <p className="mt-1.5 text-xs leading-5 text-[#645345]">邀请好友下单，成单后分成自动计入账户。</p>
            </div>
            <div className="mt-4 text-xs font-extrabold text-[#17120E]">进入推广中心 →</div>
          </Link>

          <Link
            href={localizeStorefrontHref("/products/account-recharge", locale)}
            onClick={(e) => onNavigateClick(e, localizeStorefrontHref("/products/account-recharge", locale))}
            className={cn("flex w-[240px] shrink-0 snap-start flex-col justify-between rounded-[24px] p-4", styles.porcelainCard)}
          >
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                <Wallet className="h-3 w-3" />
                <span>账户余额</span>
              </span>
              <div className="mt-3 text-lg font-black text-[#17120E]">预存秒付 · 便捷结账</div>
              <p className="mt-1.5 text-xs leading-5 text-[#645345]">支持支付宝、微信与 USDT 充值入账。</p>
            </div>
            <div className="mt-4 text-xs font-extrabold text-[#C24D18]">前往账户充值 →</div>
          </Link>

          <Link
            href={localizeStorefrontHref("/api-docs", locale)}
            onClick={(e) => onNavigateClick(e, localizeStorefrontHref("/api-docs", locale))}
            className={cn("flex w-[240px] shrink-0 snap-start flex-col justify-between rounded-[24px] p-4 text-white", styles.graphiteCleanSurface)}
          >
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                <Code2 className="h-3 w-3" />
                <span>开发者 API</span>
              </span>
              <div className="mt-3 text-lg font-black">标准 REST 接口</div>
              <p className="mt-1.5 text-xs leading-5 text-zinc-400">详尽接口文档，支持自动化业务与批量对接。</p>
            </div>
            <div className="mt-4 text-xs font-bold text-white">查看接口文档 →</div>
          </Link>
        </div>

        {/* 快捷服务双列入口 */}
        <div className="grid grid-cols-2 gap-2">
          {[
            { label: "使用指南", href: localizeStorefrontHref("/tutorials", locale), icon: BookOpen },
            { label: "订单追踪", href: "/account/orders", icon: ClipboardList },
          ].map((entry) => {
            const Icon = entry.icon;
            return (
              <Link
                key={entry.href}
                href={entry.href}
                onClick={(e) => onNavigateClick(e, entry.href)}
                className={cn("flex items-center gap-2.5 rounded-2xl px-3.5 py-3 text-xs font-bold text-[#17120E]", styles.porcelainCard)}
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FAF2E8] text-[#B45328]">
                  <Icon className="h-4 w-4" />
                </span>
                <span>{entry.label}</span>
              </Link>
            );
          })}
        </div>
      </section>

      {/* 7. 关联生态项目（对齐桌面端第 4 屏倒数第二页） */}
      <section data-testid="mobile-partner-ad-slots" className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-base font-black tracking-tight text-[#17120E]">Xilu Hub</h2>
          <span className="text-[11px] font-bold text-[#8E725C]">Weave Tok × 奶芙云</span>
        </div>
        <div className="space-y-3">
          {HOME_PARTNER_PROMO_SLOTS.map((slot) => {
            const isTokenRelay = slot.visualKind === "token-relay";
            return (
              <article
                key={slot.id}
                data-mobile-scroll-scale="true"
                data-testid={`mobile-partner-slot-${slot.id}`}
                className={cn("overflow-hidden rounded-[24px] p-3.5", styles.porcelainCard)}
              >
                {/* 宽幅 3D 艺术视觉头图（整块可点击直达官网） */}
                {slot.href ? (
                  <a
                    href={slot.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${slot.ctaLabel}（${slot.domainLabel || slot.badge}）`}
                    className="block rounded-[18px]"
                  >
                    <div
                      className={cn(
                        "relative h-[142px] w-full overflow-hidden rounded-[18px] border",
                        isTokenRelay
                          ? "border-[#8A5E3A]/14 bg-[#F6EFE6]"
                          : "border-[#8D74BA]/16 bg-[#F6F1F8]"
                      )}
                    >
                      {slot.coverImage ? (
                        <img
                          src={slot.coverImage}
                          alt={slot.title}
                          className="absolute inset-0 z-0 h-full w-full object-cover object-right"
                        />
                      ) : null}
                      <div
                        className="pointer-events-none absolute inset-0 z-[1]"
                        style={{
                          background: isTokenRelay
                            ? "linear-gradient(96deg, rgba(251,247,241,0.95) 0%, rgba(251,247,241,0.82) 38%, rgba(251,247,241,0.12) 58%, rgba(251,247,241,0) 74%)"
                            : "linear-gradient(96deg, rgba(251,248,245,0.95) 0%, rgba(251,248,245,0.82) 38%, rgba(248,244,252,0.12) 58%, rgba(248,244,252,0) 74%)",
                        }}
                      />
                      <span className="absolute right-2.5 top-2.5 z-10 inline-flex items-center gap-1 rounded-full border border-white/90 bg-white/90 px-2.5 py-0.5 font-mono text-[10px] font-bold text-[#2D241E]">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        <span>{slot.domainLabel || slot.badge}</span>
                      </span>
                      <div className="relative z-10 flex h-full max-w-[66%] flex-col justify-between p-3.5">
                        <span className="inline-flex w-fit items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-[#9A4B24] ring-1 ring-[#E5CCB2]">
                          {isTokenRelay ? (
                            <Server className="h-2.5 w-2.5 text-[#C85A26]" />
                          ) : (
                            <Globe className="h-2.5 w-2.5 text-[#7B61C9]" />
                          )}
                          <span>{slot.slotTag}</span>
                        </span>
                        <div>
                          <h3 className="text-[19px] font-black leading-tight text-[#17120E]">{slot.title}</h3>
                          {slot.tagline ? (
                            <div className="mt-0.5 text-[10.5px] font-bold text-[#8B5532]">{slot.tagline}</div>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </a>
                ) : null}

                {slot.metrics && slot.metrics.length > 0 ? (
                  <div className="mt-3 grid grid-cols-3 gap-1.5">
                    {slot.metrics.map((metric) => (
                      <div
                        key={metric.label}
                        className="rounded-xl border border-[#EDE2D6] bg-[#FCF9F4] px-2.5 py-1.5 text-center"
                      >
                        <div className="font-mono text-xs font-black text-[#17120E]">{metric.value}</div>
                        <div className="truncate text-[10px] font-semibold text-[#7A685B]">{metric.label}</div>
                      </div>
                    ))}
                  </div>
                ) : null}

                <p className="mt-2.5 text-xs leading-5 text-[#5E4E41]">{slot.subtitle}</p>

                <div className="mt-3 space-y-2.5 border-t border-[#EFE4D7] pt-3">
                  <div className="flex flex-wrap gap-1.5">
                    {(slot.clients ?? slot.highlights).slice(0, 4).map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full bg-[#FCF9F4] px-2 py-0.5 font-mono text-[10px] font-bold text-[#5E4D40] ring-1 ring-[#EDE2D6]"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                  {slot.href ? (
                    <a
                      href={slot.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`${slot.ctaLabel}（${slot.domainLabel || slot.badge}）`}
                      className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-[#1C1917] px-4 text-xs font-bold text-white active:scale-[0.99]"
                    >
                      <span>{slot.ctaLabel}</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openPublicSupport()}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#C24D18]"
                    >
                      <span>{slot.ctaLabel}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* 8. 手机端服务保障与官方支付收官 */}
      <section className={cn("rounded-[26px] p-4", styles.porcelainCard)}>
        <div className="grid grid-cols-3 gap-2 text-center">
          {[
            { title: "规格透明", sub: "库存清晰标注", icon: ShieldCheck },
            { title: "自动交付", sub: "7×24h 极速", icon: Timer },
            { title: "售后在线", sub: "人工随时协助", icon: CheckCircle2 },
          ].map((g) => {
            const Icon = g.icon;
            return (
              <div key={g.title} className="rounded-2xl bg-[#FCF9F4] px-2 py-3 ring-1 ring-[#EDE2D6]">
                <span className="mx-auto flex h-8 w-8 items-center justify-center rounded-xl bg-white text-[#C24D18] shadow-sm">
                  <Icon className="h-4 w-4" />
                </span>
                <div className="mt-2 text-xs font-black text-[#17120E]">{g.title}</div>
                <div className="mt-0.5 text-[10px] text-[#7A685B]">{g.sub}</div>
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex items-center justify-between gap-2 rounded-2xl bg-[#FAF4EC]/90 px-3.5 py-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#5A493C]">
            <span>支持</span>
            <img src="/assets/alipay-icon.jpg" alt="支付宝" className="h-5 w-5 rounded object-cover" />
            <img src="/assets/wechat-pay-icon.jpg" alt="微信支付" className="h-5 w-5 rounded object-cover" />
            <img src="/assets/usdt-icon.svg" alt="USDT" className="h-5 w-5 rounded object-contain" />
          </div>
          <button
            type="button"
            onClick={() => openPublicSupport()}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#1C1917] px-3.5 py-1.5 text-xs font-bold text-white"
          >
            <Headphones className="h-3.5 w-3.5" />
            <span>联系客服</span>
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFE4D7] pt-3.5 text-[11px] text-[#7A6A5E]">
          <span>© 2026 Jianlian.shop</span>
          <div className="flex items-center gap-3">
            <Link href="/terms" className="hover:text-[#241B15]">用户协议</Link>
            <Link href="/refund" className="hover:text-[#241B15]">退款政策</Link>
            <Link href="/privacy" className="hover:text-[#241B15]">隐私政策</Link>
            <button type="button" onClick={() => openPublicSupport()} className="font-semibold text-[#B45328]">
              联系我们
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
