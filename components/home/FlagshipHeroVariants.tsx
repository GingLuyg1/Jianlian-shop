"use client";

import { type MouseEvent as ReactMouseEvent, type RefObject, useEffect, useState } from "react";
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
  Gift,
  KeyRound,
  Radio,
  Search,
  Share2,
  Smartphone,
  Sparkles,
  Terminal,
  Wallet,
  Zap,
} from "lucide-react";

import { cn } from "@/lib/utils";
import styles from "./FlagshipHomeExperience.module.css";

export type HeroTemplateVariant = "C" | "E" | "F" | "G";

export interface HeroLiveProduct {
  id: string;
  name: string;
  priceText: string;
  href: string;
}

export interface HeroSpotlightItem {
  id: string;
  tabLabel: string;
  name: string;
  badge: string;
  price: string;
  sub: string;
  delivery: string;
  eta: string;
  icon: string;
  href: string;
  recentOrder: string;
  recentTime: string;
}

export interface HeroSmsDemo {
  regionTag: string;
  phone: string;
  latency: string;
  code: string;
  service: string;
}

export interface HeroHotLink {
  key: string;
  title: string;
  href: string;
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
  spotlights: readonly HeroSpotlightItem[];
  liveProducts: readonly HeroLiveProduct[];
  activeSmsDemo: HeroSmsDemo;
  hotLinks: readonly HeroHotLink[];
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

const EDITORIAL_CURATED_BRANDS = [
  { name: "Apple ID", sub: "美 / 日 / 港 / 台", src: "/assets/apple-id-icon.jpg", href: "/products/digital-accounts?category=apple-id" },
  { name: "ChatGPT", sub: "Plus / Pro", src: "/assets/ai-chatgpt-icon.jpg", href: "/products/ai-membership" },
  { name: "Gemini", sub: "Google AI", src: "/assets/ai-gemini-icon.jpg", href: "/products/ai-membership" },
  { name: "Claude", sub: "Anthropic", src: "/assets/ai-claude-icon.jpg", href: "/products/ai-membership" },
  { name: "Steam", sub: "全球钱包", src: "/assets/digital-steam.png", href: "/products/gift-cards" },
  { name: "Gmail", sub: "国际邮箱", src: "/assets/digital-gmail.svg", href: "/products/digital-accounts?category=gmail" },
] as const;

const ACCORDION_GALLERY_ITEMS = [
  {
    id: "acc-digital",
    index: "01",
    label: "数字账号",
    title: "多地区独立数字与社媒账号",
    desc: "覆盖美区、日区、港区与台区 Apple ID，以及 Gmail、Telegram、Discord 等 50+ 海外常用平台。",
    href: "/products/digital-accounts",
    cta: "进入数字账号",
    icon: KeyRound,
    logos: ["/assets/apple-id-icon.jpg", "/assets/digital-gmail.svg", "/assets/digital-telegram.svg", "/assets/digital-discord.png"],
    specs: ["美区 / 日区 / 港区", "独立专属账密", "清晰标注区服", "50+ 细分平台"],
  },
  {
    id: "acc-sim",
    index: "02",
    label: "国际 SIM 卡",
    title: "海外原生实体号码，长期稳定持有",
    desc: "精选英国 Giffgaff、美国 Ultra Mobile 与新西兰 One NZ 原生实体卡，境内漫游稳定收短信。",
    href: "/products/sim-cards",
    cta: "选购国际 SIM",
    icon: Smartphone,
    logos: ["/assets/giffgaff-icon.svg", "/assets/ultra-mobile-icon.svg", "/assets/one-nz-card.png", "/assets/carriers/three.svg"],
    specs: ["英国 Giffgaff", "美国 PayGo", "新西兰 One NZ", "附保号图文指引"],
  },
  {
    id: "acc-ai",
    index: "03",
    label: "AI 会员",
    title: "前沿海外 AI 会员与效率订阅",
    desc: "聚合 ChatGPT、Gemini、Claude 与 Grok 等主流服务，支持独享成品与官方直充。",
    href: "/products/ai-membership",
    cta: "进入 AI 专区",
    icon: Sparkles,
    logos: ["/assets/ai-chatgpt-icon.jpg", "/assets/ai-gemini-icon.jpg", "/assets/ai-claude-icon.jpg", "/assets/ai-grok-icon.jpg"],
    specs: ["ChatGPT Plus", "Gemini 2.5 Pro", "Claude 3.7", "独享与直充可选"],
  },
  {
    id: "acc-gift",
    index: "04",
    label: "官方礼品卡",
    title: "全球多区服官方储值礼品卡",
    desc: "适用于美日 App Store、Steam 全球钱包、PlayStation、Nintendo Switch 与主流流媒体充值。",
    href: "/products/gift-cards",
    cta: "进入礼品卡",
    icon: Gift,
    logos: ["/assets/apple-gift-card-icon.jpg", "/assets/digital-steam.png", "/assets/giftcard-playstation.svg", "/assets/giftcard-nintendo.svg"],
    specs: ["Apple 官方官卡", "Steam 全球区", "PSN / Switch", "多面额按需兑换"],
  },
  {
    id: "acc-api",
    index: "05",
    label: "API 接码",
    title: "标准 REST JSON 自动化接码接口",
    desc: "面向研发团队与自动化业务系统，提供高并发拉号、实时回调与余额查询能力。",
    href: "/api-otp",
    cta: "进入 API 接码",
    icon: Zap,
    logos: [],
    specs: ["POST /v1/sms/order", "标准 JSON 响应", "Webhook 回调", "未收不扣费"],
  },
  {
    id: "acc-sms",
    index: "06",
    label: "全球接码",
    title: "180+ 国家网页云端实时接码",
    desc: "无需实体 SIM 卡与额外设备，网页端按应用与国家实时取号，未收到短信自动退回余额。",
    href: "/temp-phone",
    cta: "打开全球接码",
    icon: Radio,
    logos: [],
    specs: ["180+ 国家号池", "4 秒自动查码", "支持主流海外应用", "未收自动退余额"],
  },
] as const;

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
  const [expandedAccordionId, setExpandedAccordionId] = useState<string>(ACCORDION_GALLERY_ITEMS[0].id);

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
     模板 C（默认）：居中雕塑巨幕直搜 × 6 大业务展廊 × 沉稳真实状态底带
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
     精修模板 E · 3D 弧面立体藏品轮盘（优化宣传语 + 卡片右侧严格 2×2 等宽规格铭牌）
     ========================================================================= */
  if (variant === "E") {
    const total = COVERFLOW_SPECIMENS.length;
    const stepCover = (delta: number) => {
      setCoverUserInteracted(true);
      setCoverIndex((prev) => (prev + delta + total) % total);
    };

    return (
      <div
        ref={heroDriftRef}
        data-testid="hero-e-coverflow"
        onMouseEnter={() => setCoverPaused(true)}
        onMouseLeave={() => setCoverPaused(false)}
        className={cn("w-full space-y-5", styles.heroStagger1, styles.scrollHeroDrift)}
      >
        <div className="mx-auto max-w-[960px] text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/95 bg-white/80 px-4 py-1 text-xs font-bold text-[#7A583E] shadow-sm backdrop-blur-md">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <span>
              {hasLiveCounts
                ? `全站 ${animatedTotalProducts.toLocaleString("en-US")} 款实时现货 · 6 大专区`
                : "全站 6 大数字商品专区 · 全天候自动发卡"}
            </span>
          </div>
          <h1 className="mt-3 text-balance text-[42px] font-black leading-[1.08] tracking-[-0.044em] text-[#17120E] xl:text-[56px]">
            全球数字服务，
            <span className={cn("whitespace-nowrap", styles.heroGradientText)}>一站直达。</span>
          </h1>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
            <form
              onSubmit={submitSearch}
              className={cn("flex w-[320px] items-center gap-2 rounded-full p-1.5 pl-4 sm:w-[390px]", styles.heroSearchShell)}
            >
              <Search className="h-4 w-4 shrink-0 text-[#9A7A62]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜 Apple ID、ChatGPT、Giffgaff..."
                className="w-full bg-transparent text-xs font-medium text-[#17120E] placeholder:text-[#9A8472] focus:outline-none"
              />
              <button
                type="submit"
                className="shrink-0 whitespace-nowrap rounded-full bg-[#1C1917] px-4 py-1.5 text-xs font-bold text-white transition hover:bg-[#C24D18]"
              >
                搜索
              </button>
            </form>
            <Link
              href="/products/all"
              onClick={(e) => onNavigateClick(e, "/products/all")}
              className={cn(
                "inline-flex h-10 items-center gap-1.5 rounded-full bg-gradient-to-r from-[#D96325] to-[#BC4715] px-5 text-xs font-bold text-white shadow-md transition hover:brightness-105",
                styles.ctaShimmerBtn
              )}
            >
              <span>全部商品</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {/* 中央 3D 弧面立体藏品展台 */}
        <div className={cn("relative mx-auto h-[328px] w-full max-w-[1200px] overflow-visible", styles.coverflowStage)}>
          {COVERFLOW_SPECIMENS.map((item, idx) => {
            let diff = idx - coverIndex;
            if (diff > total / 2) diff -= total;
            if (diff < -total / 2) diff += total;
            const abs = Math.abs(diff);
            const visible = abs <= 2;

            const tx = diff === 0 ? 0 : diff > 0 ? (abs === 1 ? 295 : 515) : abs === 1 ? -295 : -515;
            const tz = abs === 0 ? 64 : abs === 1 ? -70 : -165;
            const ry = diff === 0 ? 0 : diff > 0 ? (abs === 1 ? -22 : -34) : abs === 1 ? 22 : 34;
            const scale = abs === 0 ? 1 : abs === 1 ? 0.86 : 0.72;
            const opacity = abs === 0 ? 1 : abs === 1 ? 0.86 : abs === 2 ? 0.5 : 0;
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
                    /* 左真标叠放 × 右严格 2×2 等宽规格铭牌（告别参差折行） */
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex shrink-0 items-center -space-x-2.5">
                        {item.icons.map((src) => (
                          <span
                            key={src}
                            className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-2xl border-2 border-white bg-white p-1 shadow-md"
                          >
                            <img src={src} alt={item.title} className="h-10 w-10 rounded-xl object-contain" />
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
                            className="truncate whitespace-nowrap rounded-xl border border-[#EAE0D4] bg-[#FCF9F4] px-2.5 py-1 text-center text-[10.5px] font-bold text-[#4A3A2F]"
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
                  <div className="flex items-center gap-1.5">
                    <img src="/assets/alipay-icon.jpg" alt="支付宝" className="h-4 w-4 rounded object-cover" />
                    <img src="/assets/wechat-pay-icon.jpg" alt="微信支付" className="h-4 w-4 rounded object-cover" />
                    <img src="/assets/usdt-icon.svg" alt="USDT" className="h-4 w-4 rounded object-contain" />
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
        <div className="mx-auto flex max-w-[740px] flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            aria-label="上一张藏品"
            onClick={() => stepCover(-1)}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-white/95 bg-white/80 text-[#3C2F26] shadow-sm backdrop-blur-md transition hover:border-[#D96325]/45 hover:bg-white hover:text-[#C24D18]"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <div className="inline-flex flex-wrap items-center gap-1 rounded-full border border-white/95 bg-white/75 p-1 shadow-sm backdrop-blur-xl">
            {COVERFLOW_SPECIMENS.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setCoverUserInteracted(true);
                  setCoverIndex(idx);
                }}
                className={cn(
                  "rounded-full px-3.5 py-1.5 text-xs font-bold transition-all",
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
            className="flex h-9 w-9 items-center justify-center rounded-full border border-white/95 bg-white/80 text-[#3C2F26] shadow-sm backdrop-blur-md transition hover:border-[#D96325]/45 hover:bg-white hover:text-[#C24D18]"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  /* =========================================================================
     全新静奢模板 F · 极简编辑部双栏策展画报（零自动狂动，静态即高级杂志画幅）
     ========================================================================= */
  if (variant === "F") {
    return (
      <div
        data-testid="hero-f-atelier-split"
        className="grid w-full items-center gap-10 lg:grid-cols-12 xl:gap-12"
      >
        {/* 左 5 列：静雅大留白编辑部宣言 */}
        <div ref={heroDriftRef} className={cn("space-y-6 lg:col-span-5", styles.heroStagger1, styles.scrollHeroDrift)}>
          <div className="inline-flex items-center gap-2 rounded-full border border-white/95 bg-white/80 px-3.5 py-1 text-xs font-bold text-[#7A583E] shadow-sm backdrop-blur-md">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <span>
              {hasLiveCounts
                ? `全站 ${animatedTotalProducts.toLocaleString("en-US")} 款实时现货 · 6 大专区`
                : "全站 6 大数字商品专区 · 全天候自动发卡"}
            </span>
          </div>

          <div>
            <h1 className="text-balance text-[44px] font-black leading-[1.08] tracking-[-0.044em] text-[#17120E] xl:text-[56px]">
              海外数字商品，
              <span className={cn("mt-1.5 block", styles.heroGradientText)}>从容获取。</span>
            </h1>
            <p className="mt-4 max-w-md text-[15px] leading-7 text-[#625144]">
              每一款商品清晰标注地区、规格与实时库存；覆盖多区数字账号、海外实体 SIM、前沿 AI 会员与全球接码服务。
            </p>
          </div>

          <form
            onSubmit={submitSearch}
            className={cn("flex max-w-[440px] items-center gap-2 rounded-full p-1.5 pl-4", styles.heroSearchShell)}
          >
            <Search className="h-4 w-4 shrink-0 text-[#9A7A62]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜 Apple ID、ChatGPT、Giffgaff..."
              className="w-full bg-transparent text-xs font-medium text-[#17120E] placeholder:text-[#9A8472] focus:outline-none sm:text-sm"
            />
            <button
              type="submit"
              className="shrink-0 whitespace-nowrap rounded-full bg-[#1C1917] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#C24D18]"
            >
              搜索
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/products/all"
              onClick={(e) => onNavigateClick(e, "/products/all")}
              className={cn(
                "inline-flex h-12 items-center gap-2.5 rounded-full bg-gradient-to-r from-[#D96325] to-[#BC4715] pl-6 pr-5 text-sm font-semibold text-white shadow-[0_18px_36px_-14px_rgba(188,71,21,0.72)] transition hover:-translate-y-0.5 hover:brightness-105",
                styles.ctaShimmerBtn
              )}
            >
              <span>探索全部商品</span>
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/20">
                <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </Link>
            <Link
              href="/account/orders"
              onClick={(e) => onNavigateClick(e, "/account/orders")}
              className="inline-flex h-12 items-center gap-2 rounded-full border border-white/95 bg-white/80 px-5 text-sm font-semibold text-[#241B15] shadow-sm backdrop-blur-md transition hover:bg-white"
            >
              <ClipboardList className="h-4 w-4 text-[#8C6E58]" />
              <span>自助查单</span>
            </Link>
          </div>

          <div className="flex items-center justify-between border-t border-[#8A5E3A]/15 pt-4 text-xs text-[#7A685B]">
            <span className="font-semibold">支持支付宝、微信支付与 USDT 结账</span>
            <div className="flex items-center gap-1.5">
              <img src="/assets/alipay-icon.jpg" alt="支付宝" className="h-4 w-4 rounded object-cover" />
              <img src="/assets/wechat-pay-icon.jpg" alt="微信支付" className="h-4 w-4 rounded object-cover" />
              <img src="/assets/usdt-icon.svg" alt="USDT" className="h-4 w-4 rounded object-contain" />
            </div>
          </div>
        </div>

        {/* 右 7 列：静奢非对称 3 格建筑级策展画廊（零自动轮播干扰） */}
        <div className={cn("space-y-4 lg:col-span-7", styles.heroStagger2)}>
          {/* 上通栏：全站 6 大核心品牌策展卡 */}
          <div className={cn("rounded-[30px] p-6", styles.heroConsolePrimary)}>
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-[#9A5328]">精选品牌直达</div>
                <h2 className="mt-0.5 text-lg font-black tracking-tight text-[#17120E]">
                  数字账号 · AI 会员 · 官方礼品卡
                </h2>
              </div>
              <Link
                href="/products/all"
                onClick={(e) => onNavigateClick(e, "/products/all")}
                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#FAF0E4] px-3.5 py-1.5 text-xs font-bold text-[#9A4B24] transition hover:bg-[#D96325] hover:text-white"
              >
                <span>全部目录</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="mt-5 grid grid-cols-3 gap-2.5 sm:grid-cols-6">
              {EDITORIAL_CURATED_BRANDS.map((brand) => (
                <Link
                  key={brand.name}
                  href={brand.href}
                  onClick={(e) => onNavigateClick(e, brand.href)}
                  className="group flex flex-col items-center rounded-2xl border border-[#EDE2D6] bg-[#FCF9F4] px-2 py-3 text-center transition hover:-translate-y-0.5 hover:border-[#D96325]/45 hover:bg-white hover:shadow-sm"
                >
                  <span className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-xl border border-[#EFE3D6] bg-white p-1 shadow-sm">
                    <img src={brand.src} alt={brand.name} className="h-full w-full rounded-lg object-contain" />
                  </span>
                  <span className="mt-2 w-full truncate text-xs font-extrabold text-[#17120E] group-hover:text-[#C24D18]">
                    {brand.name}
                  </span>
                  <span className="mt-0.5 w-full truncate text-[10px] text-[#8E7866]">{brand.sub}</span>
                </Link>
              ))}
            </div>
          </div>

          {/* 下双联：国际实体 SIM × 云端接码 & API */}
          <div className="grid gap-4 sm:grid-cols-2">
            <Link
              href="/products/sim-cards"
              onClick={(e) => onNavigateClick(e, "/products/sim-cards")}
              className={cn("group flex flex-col justify-between rounded-[28px] p-5", styles.bentoHeroTile)}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center -space-x-2">
                    {[
                      "/assets/giffgaff-icon.svg",
                      "/assets/ultra-mobile-icon.svg",
                      "/assets/one-nz-card.png",
                    ].map((src) => (
                      <span
                        key={src}
                        className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl border-2 border-white bg-white p-1 shadow-sm"
                      >
                        <img src={src} alt="国际 SIM" className="h-full w-full rounded-lg object-contain" />
                      </span>
                    ))}
                  </div>
                  <span className="rounded-full bg-[#FAF0E4] px-2.5 py-0.5 font-mono text-[10.5px] font-bold text-[#9A5328]">
                    {counts.sim ? `${counts.sim} 款` : "原生号段"}
                  </span>
                </div>
                <h3 className="mt-4 text-base font-black text-[#17120E] group-hover:text-[#C24D18]">
                  海外原生实体 SIM 卡
                </h3>
                <p className="mt-1 text-xs leading-5 text-[#645345]">
                  英国 Giffgaff、美国 Ultra Mobile 与新西兰 One NZ，境内漫游稳定收短信。
                </p>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-[#8A5E3A]/10 pt-3 text-xs font-bold text-[#C24D18]">
                <span>进入国际 SIM 专区</span>
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
              </div>
            </Link>

            <div className={cn("flex flex-col justify-between rounded-[28px] p-5", styles.champagneInboxSurface)}>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-emerald-600 shadow-sm">
                    <Radio className="h-5 w-5" />
                  </span>
                  <span className="rounded-full bg-white/90 px-2.5 py-0.5 font-mono text-[10.5px] font-bold text-emerald-700 ring-1 ring-emerald-200/80">
                    180+ 国家
                  </span>
                </div>
                <h3 className="mt-4 text-base font-black text-[#17120E]">
                  全球云端接码 · REST API
                </h3>
                <p className="mt-1 text-xs leading-5 text-[#645345]">
                  网页端按应用与国家实时取号，同时开放标准 JSON 接口供研发团队批量接入。
                </p>
              </div>
              <div className="mt-4 flex items-center gap-2 border-t border-[#8A5E3A]/10 pt-3 text-xs font-bold">
                <Link
                  href="/temp-phone"
                  onClick={(e) => onNavigateClick(e, "/temp-phone")}
                  className="flex-1 rounded-full bg-[#1C1917] py-2 text-center text-white transition hover:bg-[#C24D18]"
                >
                  全球接码
                </Link>
                <Link
                  href="/api-otp"
                  onClick={(e) => onNavigateClick(e, "/api-otp")}
                  className="flex-1 rounded-full border border-[#8A5E3A]/20 bg-white py-2 text-center text-[#241B15] transition hover:border-[#C24D18]/45 hover:text-[#C24D18]"
                >
                  API 接码
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* =========================================================================
     全新静奢模板 G · 宽幕水平手风琴交互展廊（平时静止如雕塑，轻触哪列即丝滑舒展）
     ========================================================================= */
  const countByAccordionId: Record<string, string> = {
    "acc-digital": counts.digital ? `${counts.digital} 款` : "50+ 专区",
    "acc-sim": counts.sim ? `${counts.sim} 款` : "原生号段",
    "acc-ai": counts.ai ? `${counts.ai} 款` : "主流服务",
    "acc-gift": counts.gift ? `${counts.gift} 款` : "官方卡密",
    "acc-api": "REST v1",
    "acc-sms": "180+ 国",
  };

  return (
    <div
      ref={heroDriftRef}
      data-testid="hero-g-accordion"
      className={cn("w-full space-y-6", styles.heroStagger1, styles.scrollHeroDrift)}
    >
      {/* 顶部极净宣言 + 紧凑直搜 */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-bold tracking-[0.12em] text-[#8E5634]">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <span>
              {hasLiveCounts
                ? `JIANLIAN SHOP · ${animatedTotalProducts.toLocaleString("en-US")} 款实时现货`
                : "JIANLIAN SHOP · 6 大数字商品专区"}
            </span>
          </div>
          <h1 className="mt-2 text-balance text-[38px] font-black leading-[1.08] tracking-[-0.042em] text-[#17120E] xl:text-[50px]">
            精选数字生态，<span className={styles.heroGradientText}>一幕尽览。</span>
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <form
            onSubmit={submitSearch}
            className={cn("flex w-[270px] items-center gap-2 rounded-full p-1.5 pl-4 sm:w-[320px]", styles.heroSearchShell)}
          >
            <Search className="h-4 w-4 shrink-0 text-[#9A7A62]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜 Apple ID、ChatGPT、Giffgaff..."
              className="w-full bg-transparent text-xs font-medium text-[#17120E] placeholder:text-[#9A8472] focus:outline-none"
            />
            <button
              type="submit"
              className="shrink-0 whitespace-nowrap rounded-full bg-[#1C1917] px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-[#C24D18]"
            >
              搜索
            </button>
          </form>
          <Link
            href="/products/all"
            onClick={(e) => onNavigateClick(e, "/products/all")}
            className={cn(
              "inline-flex h-10 items-center gap-1.5 rounded-full bg-gradient-to-r from-[#D96325] to-[#BC4715] px-5 text-xs font-bold text-white shadow-md transition hover:brightness-105",
              styles.ctaShimmerBtn
            )}
          >
            <span>全部商品</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {/* 6 柱宽幕水平手风琴交互展廊（平时静止，悬停或点击丝滑展开） */}
      <div
        data-testid="hero-g-accordion-track"
        className="flex h-[372px] w-full items-stretch gap-3"
      >
        {ACCORDION_GALLERY_ITEMS.map((pane) => {
          const expanded = expandedAccordionId === pane.id;
          const Icon = pane.icon;
          const metric = countByAccordionId[pane.id];
          return (
            <div
              key={pane.id}
              data-testid={`accordion-pane-${pane.id}`}
              data-expanded={expanded ? "true" : "false"}
              onMouseEnter={() => setExpandedAccordionId(pane.id)}
              onClick={() => setExpandedAccordionId(pane.id)}
              style={{ flexGrow: expanded ? 3.4 : 0.72, flexBasis: 0 }}
              className={cn(
                "flex min-w-[78px] cursor-pointer flex-col justify-between p-5",
                styles.accordionPane
              )}
            >
              {expanded ? (
                <div className="flex h-full min-w-[340px] flex-col justify-between">
                  <div className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-2 rounded-full bg-[#FAF0E4] px-3 py-1 text-xs font-bold text-[#9A4B24]">
                      <Icon className="h-3.5 w-3.5 text-[#C24D18]" />
                      <span>{pane.label}</span>
                    </span>
                    <span className="font-mono text-xs font-bold text-[#9A7A62]">
                      {pane.index} · {metric}
                    </span>
                  </div>

                  <div className="space-y-4">
                    {pane.logos.length > 0 ? (
                      <div className="flex items-center gap-2.5">
                        {pane.logos.map((src) => (
                          <span
                            key={src}
                            className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-2xl border border-[#EFE3D6] bg-white p-1.5 shadow-sm"
                          >
                            <img src={src} alt={pane.label} className="h-full w-full rounded-xl object-contain" />
                          </span>
                        ))}
                      </div>
                    ) : pane.id === "acc-api" ? (
                      <div className="rounded-2xl border border-[#E6D8C8] bg-[#FCF9F4] px-4 py-3 font-mono text-xs text-[#3C2F26]">
                        <span className="mr-2 rounded bg-[#FAF0E4] px-2 py-0.5 text-[10px] font-black text-[#9A4B24]">POST</span>
                        <span>/v1/sms/order</span>
                        <span className="ml-3 font-bold text-emerald-700">→ 200 OK</span>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between rounded-2xl border border-[#E6D8C8] bg-[#FCF9F4] px-4 py-3">
                        <span className="font-mono text-xs font-extrabold text-[#17120E]">
                          {activeSmsDemo.regionTag} · {activeSmsDemo.service}
                        </span>
                        <span className="font-mono text-lg font-black tracking-[0.14em] text-[#C24D18]">
                          {activeSmsDemo.code}
                        </span>
                      </div>
                    )}

                    <div>
                      <h2 className="text-2xl font-black tracking-tight text-[#17120E]">{pane.title}</h2>
                      <p className="mt-1.5 max-w-md text-xs leading-6 text-[#645345]">{pane.desc}</p>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      {pane.specs.map((spec) => (
                        <div
                          key={spec}
                          className="truncate rounded-xl border border-[#EDE2D6] bg-[#FCF9F4] px-3 py-1.5 text-[11px] font-bold text-[#4A3A2F]"
                        >
                          {spec}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-[#8A5E3A]/10 pt-3">
                    <div className="flex items-center gap-1.5">
                      <img src="/assets/alipay-icon.jpg" alt="支付宝" className="h-4 w-4 rounded object-cover" />
                      <img src="/assets/wechat-pay-icon.jpg" alt="微信支付" className="h-4 w-4 rounded object-cover" />
                      <img src="/assets/usdt-icon.svg" alt="USDT" className="h-4 w-4 rounded object-contain" />
                    </div>
                    <Link
                      href={pane.href}
                      onClick={(e) => {
                        e.stopPropagation();
                        onNavigateClick(e, pane.href);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#1C1917] px-5 py-2 text-xs font-bold text-white transition hover:bg-[#C24D18]"
                    >
                      <span>{pane.cta}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="flex h-full flex-col items-center justify-between py-1 text-center">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[#EFE3D6] bg-white p-1.5 text-[#9A5328] shadow-sm">
                    {pane.logos[0] ? (
                      <img src={pane.logos[0]} alt={pane.label} className="h-full w-full rounded-xl object-contain" />
                    ) : (
                      <Icon className="h-5 w-5" />
                    )}
                  </span>

                  <span
                    className="text-sm font-black tracking-[0.22em] text-[#3C2F26]"
                    style={{ writingMode: "vertical-rl" }}
                  >
                    {pane.label}
                  </span>

                  <span className="font-mono text-[11px] font-bold text-[#9A7A62]">{pane.index}</span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
