"use client";

import { type MouseEvent as ReactMouseEvent, type RefObject, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Radio,
  Search,
  Share2,
  Terminal,
  Wallet,
  Zap,
} from "lucide-react";

import { cn } from "@/lib/utils";
import styles from "./FlagshipHomeExperience.module.css";

export type HeroTemplateVariant = "C" | "E";

export interface HeroSmsDemo {
  regionTag: string;
  phone: string;
  latency: string;
  code: string;
  service: string;
}

interface FlagshipHeroVariantsProps {
  variant: HeroTemplateVariant;
  heroDriftRef: RefObject<HTMLDivElement>;
  animatedTotalProducts: number;
  hasLiveCounts: boolean;
  counts: {
    sim?: number;
    digital?: number;
    ai?: number;
    gift?: number;
  };
  activeSmsDemo: HeroSmsDemo;
  onNavigateClick: (event: ReactMouseEvent<HTMLAnchorElement>, href: string) => void;
}

interface CoverflowSpecimen {
  id: string;
  tabLabel: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  href: string;
  cta: string;
  accentKind: "digital" | "sim" | "ai" | "gift" | "api" | "sms";
  icons: readonly string[];
  /** 严格 4 枚等长短签，构成 2×2 严整规格铭牌，彻底杜绝 2+1 参差折行 */
  specs: readonly [string, string, string, string];
}

const COVERFLOW_SPECIMENS: readonly CoverflowSpecimen[] = [
  {
    id: "cf-apple",
    tabLabel: "数字账号",
    eyebrow: "美 · 日 · 港 · 台多区",
    title: "多地区独立 Apple ID",
    subtitle: "独立区服清晰标注，覆盖 App Store、Gmail、Telegram 与 50+ 常用海外平台。",
    href: "/products/digital-accounts?category=apple-id",
    cta: "进入数字账号",
    accentKind: "digital",
    icons: ["/assets/apple-id-icon.jpg", "/assets/digital-gmail.svg", "/assets/digital-telegram.svg"],
    specs: ["美区 US", "日区 JP", "港区 HK", "台区 TW"],
  },
  {
    id: "cf-sim",
    tabLabel: "国际 SIM 卡",
    eyebrow: "海外原生实体号段",
    title: "Giffgaff / Ultra / One NZ",
    subtitle: "英国、美国、新西兰等海外原生实体号码，境内漫游稳定接收验证短信。",
    href: "/products/sim-cards",
    cta: "选购国际 SIM",
    accentKind: "sim",
    icons: ["/assets/giffgaff-icon.svg", "/assets/ultra-mobile-icon.svg", "/assets/one-nz-card.png"],
    specs: ["英国 +44", "美国 +1", "新西兰 +64", "长期保号"],
  },
  {
    id: "cf-ai",
    tabLabel: "AI 会员",
    eyebrow: "独享成品 · 官方直充",
    title: "ChatGPT / Gemini / Claude",
    subtitle: "主流海外大模型会员订阅与官方直充服务，配套图文指南两分钟顺畅开启。",
    href: "/products/ai-membership",
    cta: "进入 AI 专区",
    accentKind: "ai",
    icons: ["/assets/ai-chatgpt-icon.jpg", "/assets/ai-gemini-icon.jpg", "/assets/ai-claude-icon.jpg"],
    specs: ["ChatGPT", "Gemini", "Claude", "Grok"],
  },
  {
    id: "cf-gift",
    tabLabel: "官方礼品卡",
    eyebrow: "多区官方储值卡密",
    title: "Apple / Steam / PSN 点卡",
    subtitle: "覆盖美日 App Store、Steam 全球钱包、主机商店与流媒体多面额官方卡密。",
    href: "/products/gift-cards",
    cta: "浏览礼品卡",
    accentKind: "gift",
    icons: [
      "/assets/apple-gift-card-icon.jpg",
      "/assets/digital-steam.png",
      "/assets/giftcard-playstation.svg",
    ],
    specs: ["App Store", "Steam", "PSN 点卡", "Switch"],
  },
  {
    id: "cf-api",
    tabLabel: "API 接码",
    eyebrow: "REST v1 开放能力",
    title: "标准化 JSON 接码接口",
    subtitle: "支持研发团队并发拉号、实时回调取码与余额查询，未收验证码不计费。",
    href: "/api-otp",
    cta: "进入 API 接码",
    accentKind: "api",
    icons: [],
    specs: ["REST v1", "JSON", "Webhook", "自动退款"],
  },
  {
    id: "cf-sms",
    tabLabel: "全球接码",
    eyebrow: "180+ 国家云端号池",
    title: "网页实时多国云端接码",
    subtitle: "无需实体卡，网页端按应用与国家实时选号，有效期内未收码自动退余额。",
    href: "/temp-phone",
    cta: "打开全球接码",
    accentKind: "sms",
    icons: [],
    specs: ["英国 +44", "美国 +1", "新加坡 +65", "未收退款"],
  },
];

export default function FlagshipHeroVariants({
  variant,
  heroDriftRef,
  animatedTotalProducts,
  hasLiveCounts,
  counts,
  activeSmsDemo,
  onNavigateClick,
}: FlagshipHeroVariantsProps) {
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState("");
  const [coverIndex, setCoverIndex] = useState(0);
  const [coverPaused, setCoverPaused] = useState(false);
  const [coverUserInteracted, setCoverUserInteracted] = useState(false);
  const coverflowStageRef = useRef<HTMLDivElement | null>(null);
  const [coverflowStageWidth, setCoverflowStageWidth] = useState(0);
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

  // 实时监听 3D 轮盘展台可用宽度与视口尺寸：正常桌面大屏舒展至标准饱满比例，笔记本矮屏或展开侧栏时自动等比缩小
  useEffect(() => {
    if (variant !== "E" || typeof window === "undefined") return;
    const node = coverflowStageRef.current;
    if (!node) return;

    const updateMetrics = () => {
      const nextWidth = Math.round(node.getBoundingClientRect().width);
      if (nextWidth > 0) {
        setCoverflowStageWidth((prev) => (Math.abs(prev - nextWidth) >= 2 ? nextWidth : prev));
      }
      const vw = Math.round(window.innerWidth);
      const vh = Math.round(window.innerHeight);
      setViewportSize((prev) =>
        Math.abs(prev.width - vw) >= 2 || Math.abs(prev.height - vh) >= 2
          ? { width: vw, height: vh }
          : prev
      );
    };

    updateMetrics();
    window.addEventListener("resize", updateMetrics);
    if (typeof ResizeObserver === "undefined") {
      return () => window.removeEventListener("resize", updateMetrics);
    }

    const observer = new ResizeObserver((entries) => {
      const width = Math.round(entries[0]?.contentRect?.width ?? node.getBoundingClientRect().width);
      if (width > 0) {
        setCoverflowStageWidth((prev) => (Math.abs(prev - width) >= 2 ? width : prev));
      }
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateMetrics);
    };
  }, [variant]);

  // E 版仅在用户未手动操作且未悬停时，以舒缓的 8 秒节奏慢巡，彻底避免打断阅读
  useEffect(() => {
    if (variant !== "E" || coverPaused || coverUserInteracted || typeof window === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
    const timer = window.setInterval(() => {
      setCoverIndex((prev) => (prev + 1) % COVERFLOW_SPECIMENS.length);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [variant, coverPaused, coverUserInteracted]);

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    router.push(q ? `/products/all?keyword=${encodeURIComponent(q)}` : "/products/all");
  };

  /* =========================================================================
     模板 C（保留候选）：居中大搜索栏 × 6 大业务分类卡片展廊 × 沉稳真实状态底带
     ========================================================================= */
  if (variant === "C") {
    const galleryCategories = [
      {
        title: "数字 / 社媒账号",
        sub: "Apple ID · Gmail · Steam · Telegram",
        metric: counts.digital ? `${counts.digital} 款` : "50+ 专区",
        specNote: "美 · 日 · 港 · 台多区",
        href: "/products/digital-accounts",
        icons: ["/assets/apple-id-icon.jpg", "/assets/digital-gmail.svg", "/assets/digital-telegram.svg"],
      },
      {
        title: "国际 SIM 卡",
        sub: "Giffgaff · Ultra Mobile · One NZ",
        metric: counts.sim ? `${counts.sim} 款` : "多国原生",
        specNote: "海外原生实体号段",
        href: "/products/sim-cards",
        icons: ["/assets/giffgaff-icon.svg", "/assets/ultra-mobile-icon.svg", "/assets/one-nz-card.png"],
      },
      {
        title: "AI 会员充值",
        sub: "ChatGPT · Gemini · Claude · Grok",
        metric: counts.ai ? `${counts.ai} 款` : "主流 AI",
        specNote: "独享成品 · 官方直充",
        href: "/products/ai-membership",
        icons: ["/assets/ai-chatgpt-icon.jpg", "/assets/ai-gemini-icon.jpg", "/assets/ai-claude-icon.jpg"],
      },
      {
        title: "礼品卡 / 充值卡",
        sub: "Apple · Steam · PSN · Switch",
        metric: counts.gift ? `${counts.gift} 款` : "多面额",
        specNote: "多区官方储值卡密",
        href: "/products/gift-cards",
        icons: ["/assets/apple-gift-card-icon.jpg", "/assets/digital-steam.png", "/assets/giftcard-playstation.svg"],
      },
      {
        title: "API 接码",
        sub: "拉号 · 回调 · 余额开放能力",
        metric: "REST v1",
        specNote: "标准 JSON 开放接口",
        href: "/api-otp",
        icons: [],
        badgeIcon: Zap,
      },
      {
        title: "全球接码",
        sub: "英国 · 美国 · 新加坡等网页直收",
        metric: "180+ 国",
        specNote: "云端多国临时号码",
        href: "/temp-phone",
        icons: [],
        badgeIcon: Radio,
      },
    ];

    return (
      <div ref={heroDriftRef} className={cn("w-full space-y-7", styles.heroStagger1, styles.scrollHeroDrift)}>
        <div className="mx-auto max-w-[780px] text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/95 bg-white/80 px-4 py-1.5 text-xs font-bold text-[#7A583E] shadow-sm backdrop-blur-md">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <span>
              {hasLiveCounts
                ? `全站 ${animatedTotalProducts.toLocaleString("en-US")} 款实时现货 · 6 大专区 · 全天候自动交付`
                : "全站 6 大数字商品专区 · 全天候自动交付"}
            </span>
          </div>
          <h1 className="mt-4 text-balance text-[46px] font-black leading-[1.06] tracking-[-0.045em] text-[#17120E] xl:text-[62px]">
            全球数字商品，
            <span className={styles.heroGradientText}>一搜即得。</span>
          </h1>
          <p className="mx-auto mt-3 max-w-[560px] text-[15px] leading-7 text-[#625144]">
            多地区 Apple ID、主流 AI 会员、海外原生实体 SIM 与官方礼品卡，支持支付宝、微信与 USDT 结账。
          </p>

          <form
            onSubmit={submitSearch}
            className={cn("mx-auto mt-5 flex max-w-[660px] items-center gap-2 rounded-full p-2 pl-5", styles.heroSearchShell)}
          >
            <Search className="h-5 w-5 shrink-0 text-[#9A7A62]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜美区 Apple ID、ChatGPT Plus、Giffgaff、Steam 礼品卡..."
              className="w-full bg-transparent text-sm font-medium text-[#17120E] placeholder:text-[#9A8472] focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-gradient-to-r from-[#D96325] to-[#BC4715] px-6 text-sm font-bold text-white shadow-md transition hover:brightness-105"
            >
              <span>立即搜索</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-xs">
            <span className="text-[#8E7866]">热门直达：</span>
            {[
              { label: "美区 Apple ID", href: "/products/digital-accounts?category=apple-id" },
              { label: "ChatGPT Plus", href: "/products/ai-membership" },
              { label: "Giffgaff 英国", href: "/products/sim-cards?country=uk" },
              { label: "Apple 礼品卡", href: "/products/gift-cards" },
              { label: "全球云端接码", href: "/temp-phone" },
            ].map((chip) => (
              <Link
                key={chip.label}
                href={chip.href}
                onClick={(e) => onNavigateClick(e, chip.href)}
                className="rounded-full border border-white/95 bg-white/75 px-3 py-1 font-semibold text-[#4A3A2F] transition hover:border-[#D96325]/40 hover:bg-white hover:text-[#C24D18]"
              >
                {chip.label}
              </Link>
            ))}
          </div>
        </div>

        <div className="space-y-4">
          <div data-testid="hero-c-category-gallery" className="grid grid-cols-2 gap-3 lg:grid-cols-6">
            {galleryCategories.map((cat) => {
              const BadgeIcon = cat.badgeIcon;
              return (
                <Link
                  key={cat.title}
                  href={cat.href}
                  onClick={(e) => onNavigateClick(e, cat.href)}
                  className={cn(
                    "group flex flex-col justify-between rounded-[24px] p-4",
                    styles.bentoHeroTile
                  )}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      {cat.icons.length > 0 ? (
                        <div className="flex items-center -space-x-2">
                          {cat.icons.map((src) => (
                            <span
                              key={src}
                              className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-xl border-2 border-white bg-white p-0.5 shadow-sm"
                            >
                              <img src={src} alt={cat.title} className="h-full w-full rounded-lg object-contain" />
                            </span>
                          ))}
                        </div>
                      ) : BadgeIcon ? (
                        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FAF0E4] text-[#C24D18]">
                          <BadgeIcon className="h-4 w-4" />
                        </span>
                      ) : null}
                      <span className="shrink-0 whitespace-nowrap rounded-full bg-[#FAF2E8] px-2 py-0.5 font-mono text-[10px] font-bold text-[#9A5328]">
                        {cat.metric}
                      </span>
                    </div>
                    <h2 className="mt-3.5 text-[14.5px] font-black tracking-tight text-[#17120E] group-hover:text-[#C24D18]">
                      {cat.title}
                    </h2>
                    <p className="mt-1 line-clamp-1 text-[11px] text-[#7A685B]">{cat.sub}</p>
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#8A5E3A]/10 pt-2.5">
                    <span className="truncate text-[11.5px] font-semibold tracking-tight text-[#7A5B44] transition-colors group-hover:text-[#C24D18]">
                      {cat.specNote}
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[#B49A84] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[#C24D18]" />
                  </div>
                </Link>
              );
            })}
          </div>

          {/* 沉稳真实状态底带（去除虚假模拟播报与高频闪烁，展示真实系统服务状态） */}
          <div
            data-testid="hero-c-service-strip"
            className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] border border-white/95 bg-white/80 px-5 py-3 text-xs shadow-[inset_0_1px_0_rgba(255,255,255,0.98),0_16px_36px_-26px_rgba(72,44,20,0.22)] backdrop-blur-xl"
          >
            <div className="flex min-w-[180px] items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span className="font-bold text-[#17120E]">7×24h 自动发卡在线</span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 font-semibold text-[#5A493C]">
              {[
                { label: "自助查单", href: "/account/orders", icon: ClipboardList },
                { label: "使用教程", href: "/tutorials", icon: BookOpen },
                { label: "账户充值", href: "/products/account-recharge", icon: Wallet },
                { label: "推广返佣 3%+", href: "/promotion", icon: Share2 },
              ].map((entry) => {
                const Icon = entry.icon;
                return (
                  <Link
                    key={entry.href}
                    href={entry.href}
                    onClick={(e) => onNavigateClick(e, entry.href)}
                    className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[#4A3A2F] transition hover:bg-[#FAF1E6] hover:text-[#C24D18]"
                  >
                    <Icon className="h-3.5 w-3.5 text-[#B46538]" />
                    <span>{entry.label}</span>
                  </Link>
                );
              })}
            </div>

            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5 rounded-full border border-[#EFE3D6] bg-[#FCF9F4] px-2.5 py-1">
                <img src="/assets/alipay-icon.jpg" alt="支付宝" className="h-4 w-4 rounded object-cover" />
                <img src="/assets/wechat-pay-icon.jpg" alt="微信支付" className="h-4 w-4 rounded object-cover" />
                <img src="/assets/usdt-icon.svg" alt="USDT" className="h-4 w-4 rounded object-contain" />
              </div>
              <Link
                href="/products/all"
                onClick={(e) => onNavigateClick(e, "/products/all")}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#1C1917] px-4 py-1.5 font-bold text-white transition hover:bg-[#C24D18]"
              >
                <span>全部商品</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* =========================================================================
     模板 E（线上默认）· 3D 弧面立体藏品轮盘（优化宣传语 + 卡片右侧严格 2×2 等宽规格铭牌）
     ========================================================================= */
  const total = COVERFLOW_SPECIMENS.length;
  const stepCover = (delta: number) => {
    setCoverUserInteracted(true);
    setCoverIndex((prev) => (prev + delta + total) % total);
  };

  // 正常桌面显示器（宽 >= 1520 且高 >= 860）舒展为大气标准比例；笔记本（如 1366×768 / 1440×900）或侧栏展开时自动缩小防裁切
  const effectiveStageWidth = coverflowStageWidth > 0 ? coverflowStageWidth : 1440;
  const isLaptopCompact =
    viewportSize.width > 0
      ? viewportSize.width <= 1500 || viewportSize.height <= 850 || effectiveStageWidth < 1300
      : false;
  const widthScale = effectiveStageWidth / 1260;
  const heightScale =
    viewportSize.height > 0
      ? (viewportSize.height - (isLaptopCompact ? 340 : 410)) / 330
      : 1.14;
  const maxCardScale = isLaptopCompact ? 0.96 : 1.18;
  const cardScale = Math.max(0.72, Math.min(maxCardScale, widthScale, heightScale));
  const stageHalfUsable = Math.max(260, effectiveStageWidth / 2 - 14);
  const showOuterCoverflowPair = effectiveStageWidth >= 860;
  const sideHalf1 = 218 * 0.86 * cardScale;
  const sideHalf2 = 218 * 0.72 * cardScale;
  const tx1 = Math.max(150, Math.min(295 * cardScale, stageHalfUsable - sideHalf1));
  const tx2 = Math.max(tx1 + 72, Math.min(505 * cardScale, stageHalfUsable - sideHalf2));
  const coverflowStageHeight = Math.round(332 * Math.max(0.78, cardScale));

  return (
    <div
      ref={heroDriftRef}
      data-testid="hero-e-coverflow"
      data-hero-density={isLaptopCompact ? "laptop" : "desktop"}
      onMouseEnter={() => setCoverPaused(true)}
      onMouseLeave={() => setCoverPaused(false)}
      className={cn(
        "w-full",
        isLaptopCompact ? "space-y-4" : "space-y-7",
        styles.heroStagger1,
        styles.scrollHeroDrift
      )}
    >
        <div className="mx-auto max-w-[1080px] text-center">
          <h1 className="mx-auto inline-flex max-w-full flex-col items-stretch text-left select-none">
            {/* 上行：克制建筑感中字号 + 疏朗字距 + 右侧极细焦糖装饰线，左上起势 */}
            <span
              className={cn(
                "flex items-center gap-3.5",
                isLaptopCompact ? "pr-10 sm:pr-20 xl:pr-24" : "pr-12 sm:pr-24 xl:pr-32",
                styles.heroStaggerTop
              )}
            >
              <span
                className={cn(
                  "font-extrabold leading-none tracking-[0.12em] text-[#241B15]",
                  isLaptopCompact
                    ? "text-[24px] sm:text-[30px] xl:text-[34px]"
                    : "text-[28px] sm:text-[38px] xl:text-[44px]",
                  styles.heroStaggerTopText
                )}
              >
                全球数字服务
              </span>
              <span
                aria-hidden="true"
                className={cn(
                  "hidden h-[1.5px] shrink-0 rounded-full bg-gradient-to-r from-[#D96325]/65 to-[#D96325]/10 sm:inline-block",
                  isLaptopCompact ? "w-10 xl:w-12" : "w-12 xl:w-16"
                )}
              />
              <span
                aria-hidden="true"
                className={cn(
                  "hidden shrink-0 font-mono font-bold uppercase tracking-[0.26em] text-[#9E7B60]/85 sm:inline-block",
                  isLaptopCompact ? "text-[10px]" : "text-[11px]"
                )}
              >
                GLOBAL DIGITAL
              </span>
            </span>

            {/* 下行：近两倍超大体量焦点字号 + 紧致雕塑字距 + 右下错落收势，形成菱形视觉重心 */}
            <span
              className={cn(
                "mt-1 flex items-baseline justify-end gap-3.5 sm:mt-0.5",
                isLaptopCompact ? "pl-10 sm:pl-20 xl:pl-28" : "pl-12 sm:pl-28 xl:pl-40",
                styles.heroStaggerBottom
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "hidden shrink-0 items-center gap-1.5 font-mono font-bold uppercase tracking-[0.24em] text-[#9E7B60]/85 sm:inline-flex",
                  isLaptopCompact ? "text-[10px]" : "text-[11px]"
                )}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#D96325]/80" />
                <span>24/7 INSTANT</span>
              </span>
              <span
                className={cn(
                  "whitespace-nowrap font-black leading-[1.02] tracking-[-0.048em] drop-shadow-[0_10px_22px_rgba(184,69,20,0.14)]",
                  isLaptopCompact
                    ? "text-[48px] sm:text-[62px] xl:text-[72px]"
                    : "text-[56px] sm:text-[76px] xl:text-[90px]",
                  styles.heroGradientText,
                  styles.heroStaggerBottomText
                )}
              >
                一站直达。
              </span>
            </span>
          </h1>
          <div className={cn("flex flex-wrap items-center justify-center gap-3", isLaptopCompact ? "mt-3.5" : "mt-6")}>
            <form
              onSubmit={submitSearch}
              className={cn(
                "flex items-center gap-2 rounded-full",
                isLaptopCompact
                  ? "w-[320px] p-1.5 pl-4 sm:w-[390px]"
                  : "w-[360px] p-2 pl-5 sm:w-[470px]",
                styles.heroSearchShell
              )}
            >
              <Search className={cn("shrink-0 text-[#9A7A62]", isLaptopCompact ? "h-4 w-4" : "h-[18px] w-[18px]")} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜 Apple ID、ChatGPT、Giffgaff..."
                className={cn(
                  "w-full bg-transparent font-medium text-[#17120E] placeholder:text-[#9A8472] focus:outline-none",
                  isLaptopCompact ? "text-xs" : "text-sm"
                )}
              />
              <button
                type="submit"
                className={cn(
                  "shrink-0 whitespace-nowrap rounded-full bg-[#1C1917] font-bold text-white transition hover:bg-[#C24D18]",
                  isLaptopCompact ? "px-4 py-1.5 text-xs" : "px-5 py-2 text-sm"
                )}
              >
                搜索
              </button>
            </form>
            <Link
              href="/products/all"
              onClick={(e) => onNavigateClick(e, "/products/all")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#D96325] to-[#BC4715] font-bold text-white shadow-md transition hover:brightness-105",
                isLaptopCompact ? "h-10 px-5 text-xs" : "h-12 px-6 text-sm",
                styles.ctaShimmerBtn
              )}
            >
              <span>全部商品</span>
              <ArrowRight className={cn(isLaptopCompact ? "h-3.5 w-3.5" : "h-4 w-4")} />
            </Link>
          </div>
        </div>

        {/* 中央 3D 弧面立体藏品展台（大屏舒展饱满，笔记本与侧栏展开态自动等比缩小防裁切） */}
        <div
          ref={coverflowStageRef}
          data-coverflow-scale={cardScale.toFixed(3)}
          style={{ height: `${coverflowStageHeight}px` }}
          className={cn(
            "relative mx-auto w-full max-w-[1520px] overflow-visible transition-[height] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]",
            styles.coverflowStage
          )}
        >
          {COVERFLOW_SPECIMENS.map((item, idx) => {
            let diff = idx - coverIndex;
            if (diff > total / 2) diff -= total;
            if (diff < -total / 2) diff += total;
            const abs = Math.abs(diff);
            const visible = showOuterCoverflowPair ? abs <= 2 : abs <= 1;

            const tx = Math.round(diff === 0 ? 0 : diff > 0 ? (abs === 1 ? tx1 : tx2) : abs === 1 ? -tx1 : -tx2);
            const tz = Math.round((abs === 0 ? 64 : abs === 1 ? -70 : -165) * cardScale);
            const ry = diff === 0 ? 0 : diff > 0 ? (abs === 1 ? -22 : -34) : abs === 1 ? 22 : 34;
            const scale = Number(((abs === 0 ? 1 : abs === 1 ? 0.86 : 0.72) * cardScale).toFixed(4));
            const opacity = abs === 0 ? 1 : abs === 1 ? 0.86 : abs === 2 && showOuterCoverflowPair ? 0.5 : 0;
            const zIndex = 30 - abs * 10;

            return (
              <div
                key={item.id}
                data-testid={`coverflow-card-${item.id}`}
                data-active={diff === 0 ? "true" : "false"}
                onClick={() => {
                  if (diff !== 0) {
                    setCoverUserInteracted(true);
                    setCoverIndex(idx);
                  }
                }}
                style={{
                  width: "436px",
                  height: "296px",
                  transform: `translate(-50%, -50%) translate3d(${tx}px, 0, ${tz}px) rotateY(${ry}deg) scale(${scale})`,
                  opacity,
                  zIndex,
                  pointerEvents: visible ? "auto" : "none",
                }}
                className={cn(
                  "flex flex-col justify-between p-6 select-none",
                  styles.coverflowCard,
                  diff !== 0 && "cursor-pointer hover:opacity-100"
                )}
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FAF0E4] px-3 py-1 text-[11px] font-bold text-[#9A4B24]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#D96325]" />
                    <span>{item.eyebrow}</span>
                  </span>
                  <span className="font-mono text-[11px] font-bold text-[#9A7A62]">
                    {String(idx + 1).padStart(2, "0")} / {String(total).padStart(2, "0")}
                  </span>
                </div>

                <div className="my-2.5">
                  {item.accentKind === "api" ? (
                    <div className="rounded-2xl border border-[#E6D8C8] bg-[#FCF9F4] p-3.5 font-mono text-[11px]">
                      <div className="flex items-center justify-between text-[#8E7866]">
                        <span className="inline-flex items-center gap-1.5 font-bold text-[#17120E]">
                          <Terminal className="h-3.5 w-3.5 text-[#C24D18]" />
                          POST /v1/sms/order
                        </span>
                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">200 OK</span>
                      </div>
                      <div className="mt-2 truncate text-emerald-700">{'{ "order_id": "SMS9184", "sms_code": "682914" }'}</div>
                    </div>
                  ) : item.accentKind === "sms" ? (
                    <div className="flex items-center justify-between rounded-2xl border border-[#E6D8C8] bg-[#FCF9F4] px-4 py-3">
                      <div>
                        <div className="inline-flex items-center gap-1.5 font-mono text-xs font-extrabold text-[#17120E]">
                          <Radio className="h-3.5 w-3.5 text-emerald-600" />
                          <span>{activeSmsDemo.regionTag}</span>
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-[#7A685B]">{activeSmsDemo.service}</div>
                      </div>
                      <span className="font-mono text-2xl font-black tracking-[0.14em] text-[#C24D18]">
                        {activeSmsDemo.code}
                      </span>
                    </div>
                  ) : (
                    /* 左真标叠放（等比放大 30%）× 右严格 2×2 等宽规格铭牌（告别参差折行） */
                    <div className="flex items-center justify-between gap-3.5">
                      <div className="flex shrink-0 items-center -space-x-3">
                        {item.icons.map((src) => (
                          <span
                            key={src}
                            className="flex h-[62px] w-[62px] items-center justify-center overflow-hidden rounded-[20px] border-2 border-white bg-white p-1.5 shadow-md"
                          >
                            <img src={src} alt={item.title} className="h-[52px] w-[52px] rounded-2xl object-contain" />
                          </span>
                        ))}
                      </div>
                      <div
                        data-testid={`coverflow-specs-${item.id}`}
                        className="grid flex-1 grid-cols-2 gap-1.5"
                      >
                        {item.specs.map((spec) => (
                          <span
                            key={spec}
                            className="truncate whitespace-nowrap rounded-xl border border-[#EAE0D4] bg-[#FCF9F4] px-2 py-1 text-center text-[10.5px] font-bold text-[#4A3A2F]"
                          >
                            {spec}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  <h2 className="mt-3.5 text-xl font-black tracking-tight text-[#17120E]">{item.title}</h2>
                  <p className="mt-1 line-clamp-2 text-xs leading-5 text-[#645345]">{item.subtitle}</p>
                </div>

                <div className="flex items-center justify-between border-t border-[#8A5E3A]/10 pt-3">
                  <div className="flex items-center gap-2">
                    <img src="/assets/alipay-icon.jpg" alt="支付宝" className="h-[21px] w-[21px] rounded-[5px] object-cover" />
                    <img src="/assets/wechat-pay-icon.jpg" alt="微信支付" className="h-[21px] w-[21px] rounded-[5px] object-cover" />
                    <img src="/assets/usdt-icon.svg" alt="USDT" className="h-[21px] w-[21px] rounded-[5px] object-contain" />
                  </div>
                  {diff === 0 ? (
                    <Link
                      href={item.href}
                      onClick={(e) => onNavigateClick(e, item.href)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#1C1917] px-4 py-1.5 text-xs font-bold text-white transition hover:bg-[#C24D18]"
                    >
                      <span>{item.cta}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  ) : (
                    <span className="text-xs font-bold text-[#9A5328]">点击旋至正中 →</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* 底部 3D 轮盘导航控制器 */}
        <div className="mx-auto flex max-w-[820px] flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            aria-label="上一张藏品"
            onClick={() => stepCover(-1)}
            className={cn(
              "flex items-center justify-center rounded-full border border-white/95 bg-white/80 text-[#3C2F26] shadow-sm backdrop-blur-md transition hover:border-[#D96325]/45 hover:bg-white hover:text-[#C24D18]",
              isLaptopCompact ? "h-9 w-9" : "h-10 w-10"
            )}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <div
            className={cn(
              "inline-flex flex-wrap items-center gap-1 rounded-full border border-white/95 bg-white/75 shadow-sm backdrop-blur-xl",
              isLaptopCompact ? "p-1" : "p-1.5"
            )}
          >
            {COVERFLOW_SPECIMENS.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setCoverUserInteracted(true);
                  setCoverIndex(idx);
                }}
                className={cn(
                  "rounded-full font-bold transition-all",
                  isLaptopCompact ? "px-3.5 py-1.5 text-xs" : "px-4 py-2 text-[13px]",
                  coverIndex === idx
                    ? "bg-[#1C1917] text-white shadow-sm"
                    : "text-[#6E5C4E] hover:text-[#17120E]"
                )}
              >
                {item.tabLabel}
              </button>
            ))}
          </div>

        <button
          type="button"
          aria-label="下一张藏品"
          onClick={() => stepCover(1)}
          className={cn(
            "flex items-center justify-center rounded-full border border-white/95 bg-white/80 text-[#3C2F26] shadow-sm backdrop-blur-md transition hover:border-[#D96325]/45 hover:bg-white hover:text-[#C24D18]",
            isLaptopCompact ? "h-9 w-9" : "h-10 w-10"
          )}
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
