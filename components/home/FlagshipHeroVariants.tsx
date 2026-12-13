"use client";

import { type MouseEvent as ReactMouseEvent, type RefObject, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Gift,
  KeyRound,
  Radio,
  Search,
  Share2,
  Smartphone,
  Sparkles,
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

const STREAM_GALLERY_ROW_1 = [
  { id: "sg-1", name: "美区 Apple ID", sub: "无密保可改密 · 自动秒发", price: "¥7.80", tag: "现货", icon: "/assets/apple-id-icon.jpg", href: "/products/digital-accounts?category=apple-id" },
  { id: "sg-2", name: "ChatGPT Plus", sub: "GPT-4o / o3 完整配额", price: "¥70.00", tag: "热销", icon: "/assets/ai-chatgpt-icon.jpg", href: "/products/ai-membership" },
  { id: "sg-3", name: "Giffgaff 英国", sub: "激活赠 £5 · 顺丰包邮", price: "¥68.00", tag: "原生卡", icon: "/assets/giffgaff-icon.svg", href: "/products/sim-cards?country=uk" },
  { id: "sg-4", name: "Apple 官方礼品卡", sub: "美 / 日区多面额秒发", price: "多面额", tag: "官卡", icon: "/assets/apple-gift-card-icon.jpg", href: "/products/gift-cards" },
  { id: "sg-5", name: "Gemini 2.5 Pro", sub: "Google AI 超长上下文", price: "多档期", tag: "AI", icon: "/assets/ai-gemini-icon.jpg", href: "/products/ai-membership" },
  { id: "sg-6", name: "Gmail 多年老号", sub: "高权重独立纯净邮箱", price: "¥21.45", tag: "老号", icon: "/assets/digital-gmail.svg", href: "/products/digital-accounts?category=gmail" },
] as const;

const STREAM_GALLERY_ROW_2 = [
  { id: "sg-7", name: "Ultra Mobile 美国", sub: "PayGo 经典长期保号", price: "现货", tag: "美原生", icon: "/assets/ultra-mobile-icon.svg", href: "/products/sim-cards?country=us" },
  { id: "sg-8", name: "Claude 3.7 Pro", sub: "开发者工程编码首选", price: "多档期", tag: "AI", icon: "/assets/ai-claude-icon.jpg", href: "/products/ai-membership" },
  { id: "sg-9", name: "Steam 全球钱包", sub: "美 / 港 / 全球区直兑", price: "多面额", tag: "秒发", icon: "/assets/digital-steam.png", href: "/products/gift-cards" },
  { id: "sg-10", name: "One NZ 新西兰", sub: "纯净号段 · 免费收码", price: "现货", tag: "实体号", icon: "/assets/one-nz-card.png", href: "/products/sim-cards?country=nz" },
  { id: "sg-11", name: "PlayStation 储值卡", sub: "港 / 美 / 日服主机点卡", price: "多面额", tag: "官卡", icon: "/assets/giftcard-playstation.svg", href: "/products/gift-cards" },
  { id: "sg-12", name: "Telegram 海外号", sub: "原生注册 · 附登录指引", price: "现货", tag: "社媒", icon: "/assets/digital-telegram.svg", href: "/products/digital-accounts?category=telegram" },
] as const;

const BUYER_SCENARIOS = [
  {
    id: "appstore",
    label: "外区 App 下载",
    headline: "一步到位配齐外区 Apple 账号与余额",
    desc: "下载海外热门软件与订阅应用内购，免绑海外银行卡，下单数秒自动交付。",
    ctaLabel: "进入 Apple ID 专区",
    ctaHref: "/products/digital-accounts?category=apple-id",
    picks: [
      { name: "美区 / 日区 Apple ID", sub: "无密保可改密 · 独立专属", price: "¥7.80 起", icon: "/assets/apple-id-icon.jpg", href: "/products/digital-accounts?category=apple-id" },
      { name: "Apple 官方礼品卡", sub: "美区 / 日区余额直接兑换", price: "多面额", icon: "/assets/apple-gift-card-icon.jpg", href: "/products/gift-cards" },
    ],
  },
  {
    id: "ai-work",
    label: "前沿 AI 订阅",
    headline: "ChatGPT、Gemini 与 Claude 即买即用",
    desc: "独享成品号与官方代充任选，配套站内图文指引，2 分钟顺畅开启高效工作流。",
    ctaLabel: "进入 AI 会员专区",
    ctaHref: "/products/ai-membership",
    picks: [
      { name: "ChatGPT Plus / Pro", sub: "GPT-4o / o3 深度推理", price: "¥70.00 起", icon: "/assets/ai-chatgpt-icon.jpg", href: "/products/ai-membership" },
      { name: "Gemini / Claude Pro", sub: "长上下文与编程工程首选", price: "多档期", icon: "/assets/ai-gemini-icon.jpg", href: "/products/ai-membership" },
    ],
  },
  {
    id: "overseas-sim",
    label: "海外长期保号",
    headline: "英国 / 美国 / 新西兰原生实体卡顺丰直发",
    desc: "非虚拟号段，大陆漫游免费收验证码短信，广泛适配银行、社媒与 AI 平台长期绑定。",
    ctaLabel: "选购国际 SIM 卡",
    ctaHref: "/products/sim-cards",
    picks: [
      { name: "Giffgaff 英国原生", sub: "激活赠 £5 · 顺丰包邮", price: "¥68.00", icon: "/assets/giffgaff-icon.svg", href: "/products/sim-cards?country=uk" },
      { name: "Ultra Mobile / One NZ", sub: "美 / 新西兰纯净实体号", price: "现货直发", icon: "/assets/ultra-mobile-icon.svg", href: "/products/sim-cards" },
    ],
  },
  {
    id: "gaming-topup",
    label: "游戏影音储值",
    headline: "Steam、PSN、Switch 与流媒体官方卡密",
    desc: "覆盖主流主机与影音平台多区官方储值卡，全天候 7×24h 自动发卡即兑即用。",
    ctaLabel: "浏览官方礼品卡",
    ctaHref: "/products/gift-cards",
    picks: [
      { name: "Steam 全球钱包储值", sub: "美 / 港 / 全球区即兑", price: "多面额", icon: "/assets/digital-steam.png", href: "/products/gift-cards" },
      { name: "PSN / Nintendo eShop", sub: "主机商店正版点卡秒发", price: "多面额", icon: "/assets/giftcard-playstation.svg", href: "/products/gift-cards" },
    ],
  },
] as const;

function inferHeroProductIcon(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes("giffgaff")) return "/assets/giffgaff-icon.svg";
  if (lower.includes("ultra")) return "/assets/ultra-mobile-icon.svg";
  if (lower.includes("one nz")) return "/assets/one-nz-card.png";
  if (lower.includes("chatgpt") || lower.includes("plus") || lower.includes("openai")) return "/assets/ai-chatgpt-icon.jpg";
  if (lower.includes("gemini")) return "/assets/ai-gemini-icon.jpg";
  if (lower.includes("claude")) return "/assets/ai-claude-icon.jpg";
  if (lower.includes("muse")) return "/assets/ai-muse-icon.png";
  if (lower.includes("gmail")) return "/assets/digital-gmail.svg";
  if (lower.includes("steam")) return "/assets/digital-steam.png";
  if (lower.includes("telegram")) return "/assets/digital-telegram.svg";
  if (lower.includes("礼品卡") || lower.includes("gift")) return "/assets/apple-gift-card-icon.jpg";
  return "/assets/apple-id-icon.jpg";
}

export default function FlagshipHeroVariants({
  variant,
  heroDriftRef,
  animatedTotalProducts,
  hasLiveCounts,
  counts,
  spotlights,
  liveProducts,
  activeSmsDemo,
  onNavigateClick,
}: FlagshipHeroVariantsProps) {
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState("");
  const [pulseIndex, setPulseIndex] = useState(0);
  const [atelierIndex, setAtelierIndex] = useState(0);
  const [scenarioId, setScenarioId] = useState<(typeof BUYER_SCENARIOS)[number]["id"]>(BUYER_SCENARIOS[0].id);

  // 首屏底部实时交付播报温和轮替（遵守 prefers-reduced-motion）
  useEffect(() => {
    if (typeof window === "undefined" || spotlights.length <= 1) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
    const timer = window.setInterval(() => {
      setPulseIndex((prev) => (prev + 1) % spotlights.length);
    }, 3600);
    return () => window.clearInterval(timer);
  }, [spotlights.length]);

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    router.push(q ? `/products/all?keyword=${encodeURIComponent(q)}` : "/products/all");
  };

  const activePulse = spotlights[pulseIndex % spotlights.length] ?? spotlights[0];

  /* =========================================================================
     模板 C（默认）：居中雕塑巨幕直搜 × 跨屏 6 类高清悬浮展廊 × 精修三段均衡服务与履约底带
     ========================================================================= */
  if (variant === "C") {
    const galleryCategories = [
      {
        title: "数字 / 社媒账号",
        sub: "美/日/港 Apple ID · Gmail · Steam",
        metric: counts.digital ? `${counts.digital} 款` : "50+ 专区",
        price: "¥7.80 起",
        href: "/products/digital-accounts",
        icons: ["/assets/apple-id-icon.jpg", "/assets/digital-gmail.svg", "/assets/digital-telegram.svg"],
      },
      {
        title: "国际 SIM 卡",
        sub: "Giffgaff · Ultra Mobile · One NZ",
        metric: counts.sim ? `${counts.sim} 款` : "多国原生",
        price: "¥68 起",
        href: "/products/sim-cards",
        icons: ["/assets/giffgaff-icon.svg", "/assets/ultra-mobile-icon.svg", "/assets/one-nz-card.png"],
      },
      {
        title: "AI 会员充值",
        sub: "ChatGPT · Gemini · Claude · Grok",
        metric: counts.ai ? `${counts.ai} 款` : "主流 AI",
        price: "即买即用",
        href: "/products/ai-membership",
        icons: ["/assets/ai-chatgpt-icon.jpg", "/assets/ai-gemini-icon.jpg", "/assets/ai-claude-icon.jpg"],
      },
      {
        title: "礼品卡 / 充值卡",
        sub: "Apple · Steam · PSN · Switch",
        metric: counts.gift ? `${counts.gift} 款` : "多面额",
        price: "付款秒发",
        href: "/products/gift-cards",
        icons: ["/assets/apple-gift-card-icon.jpg", "/assets/digital-steam.png", "/assets/giftcard-playstation.svg"],
      },
      {
        title: "API 接码",
        sub: "高并发 REST 接口 · 未收不扣费",
        metric: "REST v1",
        price: "毫秒响应",
        href: "/api-otp",
        icons: [],
        badgeIcon: Zap,
      },
      {
        title: "全球接码",
        sub: `${activeSmsDemo.regionTag} · ${activeSmsDemo.latency}`,
        metric: "180+ 国",
        price: activeSmsDemo.code,
        href: "/temp-phone",
        icons: [],
        badgeIcon: Radio,
      },
    ];

    return (
      <div ref={heroDriftRef} className={cn("w-full space-y-7", styles.heroStagger1, styles.scrollHeroDrift)}>
        {/* 上半部：居中雕塑大标 + 液态玻璃直搜盒 + 热门快捷词 */}
        <div className="mx-auto max-w-[780px] text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/95 bg-white/80 px-4 py-1.5 text-xs font-bold text-[#7A583E] shadow-sm backdrop-blur-md">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <span>
              {hasLiveCounts
                ? `全站 ${animatedTotalProducts.toLocaleString("en-US")} 款实时现货 · 6 大专区 · 7×24h 自动交付`
                : "全站 6 大数字商品专区 · 7×24h 自动交付"}
            </span>
          </div>
          <h1 className="mt-4 text-balance text-[46px] font-black leading-[1.06] tracking-[-0.045em] text-[#17120E] xl:text-[62px]">
            全球数字商品，
            <span className={styles.heroGradientText}>一搜即得。</span>
          </h1>
          <p className="mx-auto mt-3 max-w-[560px] text-[15px] leading-7 text-[#625144]">
            多地区 Apple ID、主流 AI 会员、海外原生实体 SIM 与官方礼品卡，支持支付宝、微信与 USDT 即时结账。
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
              className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-r from-[#D96325] to-[#BC4715] px-6 text-sm font-bold text-white shadow-md transition hover:brightness-105"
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

        {/* 下半部：跨屏 6 大业务高清展廊 + 精修均衡三段式实时履约与快捷服务底带 */}
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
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
                      <span className="rounded-full bg-[#FAF2E8] px-2 py-0.5 font-mono text-[10px] font-bold text-[#9A5328]">
                        {cat.metric}
                      </span>
                    </div>
                    <h2 className="mt-3.5 text-[14.5px] font-black tracking-tight text-[#17120E] group-hover:text-[#C24D18]">
                      {cat.title}
                    </h2>
                    <p className="mt-1 line-clamp-1 text-[11px] text-[#7A685B]">{cat.sub}</p>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-[#8A5E3A]/10 pt-2.5">
                    <span className="font-mono text-xs font-extrabold text-[#C24D18]">{cat.price}</span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-[#B49A84] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[#C24D18]" />
                  </div>
                </Link>
              );
            })}
          </div>

          {/* 精修底带：左实时交付动态脉冲 × 中四项互补高频服务 × 右精炼支付与全站直达（零空洞、饱满对称） */}
          <div
            data-testid="hero-c-service-strip"
            className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] border border-white/95 bg-white/80 px-5 py-3 text-xs shadow-[inset_0_1px_0_rgba(255,255,255,0.98),0_16px_36px_-26px_rgba(72,44,20,0.22)] backdrop-blur-xl"
          >
            {/* 左：实时自动交付脉搏 */}
            <div className="flex min-w-[240px] items-center gap-2.5">
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-65" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
              </span>
              {activePulse ? (
                <div key={activePulse.id} className={cn("flex items-center gap-2 truncate", styles.liveFeedEnter)}>
                  <span className="font-bold text-[#17120E]">{activePulse.recentOrder}</span>
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[10.5px] font-bold text-emerald-700">
                    {activePulse.recentTime}
                  </span>
                </div>
              ) : null}
            </div>

            {/* 中：4 项互补高频服务直达 */}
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

            {/* 右：精简支付标识 + 浏览全部 */}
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
     全新重构模板 E · 高定双栏橱窗 × 建筑感两阶互动展台
     左：杂志级雕塑排版 + 无框实时库存大数字柱
     右：上层左轨选品大画幅主展台 × 下层实盘热销流动微窗 + 暖瓷全球接码
     ========================================================================= */
  if (variant === "E") {
    const activeAtelier = spotlights[atelierIndex % spotlights.length] ?? spotlights[0];

    return (
      <div className="grid w-full items-center gap-10 lg:grid-cols-12 xl:gap-12">
        {/* 左 5 列：大气高定杂志排版 */}
        <div ref={heroDriftRef} className={cn("space-y-6 lg:col-span-5", styles.heroStagger1, styles.scrollHeroDrift)}>
          <div className="inline-flex items-center gap-2 rounded-full border border-white/95 bg-white/80 px-3.5 py-1 text-xs font-bold text-[#8E5634] shadow-sm">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <span>
              {hasLiveCounts
                ? `全站 ${animatedTotalProducts.toLocaleString("en-US")} 款实时现货 · 自动发卡`
                : "Jianlian Shop · 7×24h 自动发卡"}
            </span>
          </div>

          <div>
            <h1 className="text-balance text-[48px] font-black leading-[1.04] tracking-[-0.045em] text-[#17120E] xl:text-[60px]">
              全球数字商品，
              <span className={cn("mt-1.5 block", styles.heroGradientText)}>即买即用。</span>
            </h1>
            <p className="mt-4 max-w-md text-[15px] leading-7 text-[#625144]">
              多地区 Apple ID、主流 AI 会员、海外原生实体号码与官方礼品卡，规格透明，付款数秒自动交付。
            </p>
          </div>

          {/* 无外框实时库存大数字横栏 */}
          <div className="grid grid-cols-4 gap-3 border-y border-[#8A5E3A]/15 py-4">
            {[
              { num: counts.digital ?? 780, label: "数字账号", href: "/products/digital-accounts" },
              { num: counts.sim ?? 175, label: "国际 SIM", href: "/products/sim-cards" },
              { num: counts.gift ?? 249, label: "官方礼品卡", href: "/products/gift-cards" },
              { num: counts.ai ?? 21, label: "AI 会员", href: "/products/ai-membership" },
            ].map((stat) => (
              <Link
                key={stat.label}
                href={stat.href}
                onClick={(e) => onNavigateClick(e, stat.href)}
                className="group block"
              >
                <div className="font-mono text-2xl font-black tracking-tight text-[#17120E] transition-colors group-hover:text-[#C24D18] xl:text-3xl">
                  {stat.num}
                </div>
                <div className="mt-0.5 text-[11px] font-semibold text-[#7A685B]">{stat.label}</div>
              </Link>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/products/all"
              onClick={(e) => onNavigateClick(e, "/products/all")}
              className={cn(
                "inline-flex h-12 items-center gap-2.5 rounded-full bg-gradient-to-r from-[#D96325] to-[#BC4715] pl-7 pr-5 text-sm font-semibold text-white shadow-[0_18px_36px_-14px_rgba(188,71,21,0.7)] transition hover:-translate-y-0.5 hover:brightness-105",
                styles.ctaShimmerBtn
              )}
            >
              <span>浏览全部商品</span>
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/20">
                <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </Link>
            <Link
              href="/account/orders"
              onClick={(e) => onNavigateClick(e, "/account/orders")}
              className="inline-flex h-12 items-center gap-2 rounded-full border border-white/95 bg-white/85 px-6 text-sm font-semibold text-[#241B15] shadow-sm transition hover:bg-white"
            >
              <ClipboardList className="h-4 w-4 text-[#8C6E58]" />
              <span>订单查询</span>
            </Link>
          </div>

          <div className="flex items-center gap-2.5 text-xs font-semibold text-[#7A685B]">
            <span>全站支持</span>
            <img src="/assets/alipay-icon.jpg" alt="支付宝" className="h-5 w-5 rounded object-cover" />
            <img src="/assets/wechat-pay-icon.jpg" alt="微信支付" className="h-5 w-5 rounded object-cover" />
            <img src="/assets/usdt-icon.svg" alt="USDT" className="h-5 w-5 rounded object-contain" />
            <span className="text-[#C8B8A8]">·</span>
            <Link href="/tutorials" onClick={(e) => onNavigateClick(e, "/tutorials")} className="font-bold text-[#C24D18] hover:underline">
              查看图文指南 →
            </Link>
          </div>
        </div>

        {/* 右 7 列：两阶高定建筑感互动展台 */}
        <div className={cn("space-y-4 lg:col-span-7", styles.heroStagger2)}>
          {/* 上阶：左轨 4 品牌直选 × 右大画幅聚焦主卡 */}
          <div className={cn("grid gap-4 rounded-[32px] p-4 sm:grid-cols-12 xl:p-5", styles.heroConsolePrimary)}>
            <div className="flex flex-row gap-2 overflow-x-auto sm:col-span-4 sm:flex-col sm:justify-between">
              {spotlights.map((item, idx) => {
                const selected = idx === atelierIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setAtelierIndex(idx)}
                    className={cn(
                      "flex shrink-0 items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition-all",
                      selected
                        ? "border-[#D96325]/45 bg-white shadow-sm"
                        : "border-transparent bg-[#FAF4EC]/75 text-[#6E5C4E] hover:bg-white/90"
                    )}
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#EFE3D6] bg-white p-0.5">
                      <img src={item.icon} alt={item.name} className="h-full w-full rounded-lg object-contain" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-extrabold text-[#17120E]">{item.tabLabel}</div>
                      <div className="truncate font-mono text-[10.5px] font-bold text-[#C24D18]">{item.price}</div>
                    </div>
                  </button>
                );
              })}
            </div>

            {activeAtelier ? (
              <div
                key={activeAtelier.id}
                className={cn(
                  "flex flex-col justify-between rounded-[24px] border border-[#EDE2D6] bg-white p-5 shadow-sm sm:col-span-8",
                  styles.syncDetailEnter
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3.5">
                    <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[#EDE2D6] bg-[#FCF9F4] p-1.5 shadow-sm">
                      <img src={activeAtelier.icon} alt={activeAtelier.name} className="h-full w-full rounded-xl object-contain" />
                    </span>
                    <div>
                      <span className="inline-flex rounded-full bg-[#FAF0E4] px-2.5 py-0.5 text-[10.5px] font-extrabold text-[#9A4B24]">
                        {activeAtelier.badge}
                      </span>
                      <h2 className="mt-1 text-xl font-black tracking-tight text-[#17120E]">{activeAtelier.name}</h2>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-2xl font-black text-[#C24D18]">{activeAtelier.price}</div>
                    <div className="text-[11px] font-semibold text-emerald-700">{activeAtelier.eta}</div>
                  </div>
                </div>

                <p className="my-4 text-xs leading-6 text-[#625144]">{activeAtelier.sub}</p>

                <div className="flex items-center justify-between border-t border-[#EFE4D7] pt-3.5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>{activeAtelier.recentOrder}</span>
                  </span>
                  <Link
                    href={activeAtelier.href}
                    onClick={(e) => onNavigateClick(e, activeAtelier.href)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#D96325] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#C24D18]"
                  >
                    <span>前往选购</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            ) : null}
          </div>

          {/* 下阶：左实盘热销速览 × 右晨雾香槟实时接码微窗 */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className={cn("flex flex-col justify-between rounded-[26px] p-4", styles.bentoHeroTile)}>
              <div className="flex items-center justify-between text-xs">
                <span className="font-extrabold text-[#17120E]">热销实盘直达</span>
                <Link href="/products/all" onClick={(e) => onNavigateClick(e, "/products/all")} className="font-bold text-[#C24D18] hover:underline">
                  全部 →
                </Link>
              </div>
              <div className="mt-3 space-y-2">
                {liveProducts.slice(0, 3).map((p) => (
                  <Link
                    key={p.id}
                    href={p.href}
                    onClick={(e) => onNavigateClick(e, p.href)}
                    className="group flex items-center justify-between gap-2 rounded-xl border border-[#EDE2D6] bg-[#FCF9F4] px-3 py-2 transition hover:border-[#D96325]/45 hover:bg-white"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <img src={inferHeroProductIcon(p.name)} alt={p.name} className="h-5 w-5 shrink-0 rounded object-contain" />
                      <span className="truncate text-xs font-bold text-[#17120E] group-hover:text-[#C24D18]">{p.name}</span>
                    </div>
                    <span className="shrink-0 font-mono text-xs font-extrabold text-[#C24D18]">{p.priceText}</span>
                  </Link>
                ))}
              </div>
            </div>

            <Link
              href="/temp-phone"
              onClick={(e) => onNavigateClick(e, "/temp-phone")}
              className={cn("group flex flex-col justify-between rounded-[26px] p-4 transition hover:-translate-y-0.5", styles.champagneInboxSurface)}
            >
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-extrabold text-[#17120E]">
                  <Radio className="h-4 w-4 text-emerald-600" />
                  <span>全球接码 · 180+ 国</span>
                </span>
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-700">
                  {activeSmsDemo.latency}
                </span>
              </div>
              <div className="my-3 rounded-2xl border border-[#E6D8C8] bg-white px-3.5 py-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="rounded bg-[#FAF0E4] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#9A4B24]">
                    {activeSmsDemo.regionTag}
                  </span>
                  <span className="font-mono text-lg font-black tracking-[0.14em] text-[#C24D18]">
                    {activeSmsDemo.code}
                  </span>
                </div>
                <div className="mt-1.5 truncate font-mono text-[11px] text-[#6E5C4E]">
                  {activeSmsDemo.phone} · {activeSmsDemo.service}
                </div>
              </div>
              <div className="flex items-center justify-between text-[11px] font-bold text-[#C24D18]">
                <span>网页即开即收 · 未收不扣费</span>
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
              </div>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  /* =========================================================================
     全新重构模板 F · 极净雕塑巨幕 × 无框双排实盘商品流动长廊
     彻底打破盒格局限：上极净聚焦行动区 × 下两排错向流动的高清大号商品实体瓷卡
     ========================================================================= */
  if (variant === "F") {
    return (
      <div ref={heroDriftRef} className={cn("w-full space-y-6", styles.heroStagger1, styles.scrollHeroDrift)}>
        {/* 上半屏：极净雕塑宣言 + 搜索直达 + 主次按钮 */}
        <div className="mx-auto max-w-[820px] text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/95 bg-white/80 px-4 py-1.5 text-xs font-bold text-[#7A583E] shadow-sm">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <span>
              {hasLiveCounts
                ? `Jianlian Shop · ${animatedTotalProducts.toLocaleString("en-US")} 款全球数字商品实时现货`
                : "Jianlian Shop · 7×24h 自动化数字商品交付"}
            </span>
          </div>

          <h1 className="mt-4 text-balance text-[46px] font-black leading-[1.05] tracking-[-0.045em] text-[#17120E] xl:text-[62px]">
            全球数字商品，
            <span className={styles.heroGradientText}>即买即用。</span>
          </h1>

          <div className="mx-auto mt-5 flex max-w-[680px] flex-wrap items-center justify-center gap-2.5">
            <form
              onSubmit={submitSearch}
              className={cn("flex min-w-[280px] flex-1 items-center gap-2 rounded-full p-1.5 pl-4", styles.heroSearchShell)}
            >
              <Search className="h-4 w-4 shrink-0 text-[#9A7A62]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜 Apple ID、ChatGPT、Giffgaff、礼品卡..."
                className="w-full bg-transparent text-xs font-medium text-[#17120E] placeholder:text-[#9A8472] focus:outline-none sm:text-sm"
              />
              <button
                type="submit"
                className="shrink-0 whitespace-nowrap rounded-full bg-[#1C1917] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#C24D18]"
              >
                搜索
              </button>
            </form>
            <Link
              href="/products/all"
              onClick={(e) => onNavigateClick(e, "/products/all")}
              className={cn(
                "inline-flex h-11 items-center gap-2 rounded-full bg-gradient-to-r from-[#D96325] to-[#BC4715] px-6 text-sm font-bold text-white shadow-md transition hover:brightness-105",
                styles.ctaShimmerBtn
              )}
            >
              <span>浏览全部商品</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/account/orders"
              onClick={(e) => onNavigateClick(e, "/account/orders")}
              className="inline-flex h-11 items-center gap-1.5 rounded-full border border-white/95 bg-white/85 px-5 text-sm font-semibold text-[#241B15] shadow-sm transition hover:bg-white"
            >
              <ClipboardList className="h-4 w-4 text-[#8C6E58]" />
              <span>查单</span>
            </Link>
          </div>
        </div>

        {/* 下半屏：无外框双排错向流动实体商品长廊（全宽呼吸感 + 悬停即停 + 点即直达） */}
        <div className="space-y-1 py-2">
          <div className={styles.closingReelViewport}>
            <div className={styles.closingRowRTL}>
              {[...STREAM_GALLERY_ROW_1, ...STREAM_GALLERY_ROW_1].map((item, idx) => (
                <Link
                  key={`${item.id}-${idx}`}
                  href={item.href}
                  onClick={(e) => onNavigateClick(e, item.href)}
                  className={cn(
                    "group flex w-[286px] shrink-0 items-center justify-between gap-3.5 rounded-[24px] px-4 py-3.5",
                    styles.closingBrandTileLarge
                  )}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[#EFE3D6] bg-white p-1 shadow-sm">
                      <img src={item.icon} alt={item.name} className="h-full w-full rounded-xl object-contain" />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-black text-[#17120E] group-hover:text-[#C24D18]">{item.name}</div>
                      <div className="mt-0.5 truncate text-[11px] text-[#7A685B]">{item.sub}</div>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-mono text-sm font-black text-[#C24D18]">{item.price}</div>
                    <div className="mt-0.5 rounded-full bg-[#FAF0E4] px-2 py-0.5 text-[9.5px] font-bold text-[#9A4B24]">
                      {item.tag}
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </div>

          <div className={styles.closingReelViewport}>
            <div className={styles.closingRowLTR}>
              {[...STREAM_GALLERY_ROW_2, ...STREAM_GALLERY_ROW_2].map((item, idx) => (
                <Link
                  key={`${item.id}-${idx}`}
                  href={item.href}
                  onClick={(e) => onNavigateClick(e, item.href)}
                  className={cn(
                    "group flex w-[286px] shrink-0 items-center justify-between gap-3.5 rounded-[24px] px-4 py-3.5",
                    styles.closingBrandTileLarge
                  )}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[#EFE3D6] bg-white p-1 shadow-sm">
                      <img src={item.icon} alt={item.name} className="h-full w-full rounded-xl object-contain" />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-black text-[#17120E] group-hover:text-[#C24D18]">{item.name}</div>
                      <div className="mt-0.5 truncate text-[11px] text-[#7A685B]">{item.sub}</div>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-mono text-sm font-black text-[#C24D18]">{item.price}</div>
                    <div className="mt-0.5 rounded-full bg-[#FAF0E4] px-2 py-0.5 text-[9.5px] font-bold text-[#9A4B24]">
                      {item.tag}
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </div>

        {/* 底部极简无框信任汇总行 */}
        <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs font-semibold text-[#6E5C4E]">
          <span className="inline-flex items-center gap-1.5 text-[#17120E]">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <span>7×24h 自动发卡交付</span>
          </span>
          <span className="inline-flex items-center gap-2">
            <span>支持</span>
            <img src="/assets/alipay-icon.jpg" alt="支付宝" className="h-4 w-4 rounded object-cover" />
            <img src="/assets/wechat-pay-icon.jpg" alt="微信支付" className="h-4 w-4 rounded object-cover" />
            <img src="/assets/usdt-icon.svg" alt="USDT" className="h-4 w-4 rounded object-contain" />
          </span>
          <Link href="/temp-phone" onClick={(e) => onNavigateClick(e, "/temp-phone")} className="font-bold text-[#C24D18] hover:underline">
            180+ 国全球接码 →
          </Link>
        </div>
      </div>
    );
  }

  /* =========================================================================
     全新重构模板 G · 买手级按场景选品台 × 不对称三列高定展陈（5 + 4 + 3）
     打破死板分类罗列：先帮买家按使用目的直接配齐推荐组合，中列 6 类速达，右列实时接码与信任背书
     ========================================================================= */
  const activeScenario = BUYER_SCENARIOS.find((s) => s.id === scenarioId) ?? BUYER_SCENARIOS[0];

  return (
    <div ref={heroDriftRef} className={cn("w-full space-y-6", styles.heroStagger1, styles.scrollHeroDrift)}>
      {/* 顶部通栏：左雕塑主标 × 右精简搜索与全站按钮 */}
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-bold text-[#8E5634]">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <span>
              {hasLiveCounts
                ? `Jianlian Shop · ${animatedTotalProducts.toLocaleString("en-US")} 款现货实时可购`
                : "Jianlian Shop · 全球数字商品服务"}
            </span>
          </div>
          <h1 className="mt-2 text-balance text-[42px] font-black leading-[1.06] tracking-[-0.042em] text-[#17120E] xl:text-[54px]">
            全球数字商品，<span className={styles.heroGradientText}>按需一站配齐。</span>
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <form
            onSubmit={submitSearch}
            className={cn("flex w-[270px] items-center gap-2 rounded-full p-1.5 pl-4 sm:w-[310px]", styles.heroSearchShell)}
          >
            <Search className="h-4 w-4 shrink-0 text-[#9A7A62]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜 Apple ID / ChatGPT / SIM..."
              className="w-full bg-transparent text-xs font-medium text-[#17120E] focus:outline-none"
            />
            <button type="submit" className="shrink-0 whitespace-nowrap rounded-full bg-[#1C1917] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#C24D18]">
              搜索
            </button>
          </form>
          <Link
            href="/products/all"
            onClick={(e) => onNavigateClick(e, "/products/all")}
            className={cn(
              "inline-flex h-11 items-center gap-1.5 rounded-full bg-gradient-to-r from-[#D96325] to-[#BC4715] px-5 text-sm font-bold text-white shadow-md transition hover:brightness-105",
              styles.ctaShimmerBtn
            )}
          >
            <span>全部商品</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>

      {/* 主体 5 + 4 + 3 不对称高定建筑三列 */}
      <div className="grid items-stretch gap-4 lg:grid-cols-12">
        {/* 左 5 列：按真实使用场景一键配齐推荐 */}
        <div className={cn("flex flex-col justify-between rounded-[30px] p-5 xl:p-6 lg:col-span-5", styles.heroConsolePrimary)}>
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              {BUYER_SCENARIOS.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => setScenarioId(sc.id)}
                  className={cn(
                    "rounded-full px-3 py-1.5 text-xs font-bold transition",
                    scenarioId === sc.id
                      ? "bg-[#1C1917] text-white shadow-sm"
                      : "bg-[#FAF2E8] text-[#6E5C4E] hover:bg-white hover:text-[#17120E]"
                  )}
                >
                  {sc.label}
                </button>
              ))}
            </div>

            <div key={activeScenario.id} className={cn("mt-5 space-y-4", styles.syncDetailEnter)}>
              <div>
                <h2 className="text-xl font-black tracking-tight text-[#17120E]">{activeScenario.headline}</h2>
                <p className="mt-1.5 text-xs leading-5 text-[#645345]">{activeScenario.desc}</p>
              </div>

              <div className="space-y-2.5">
                {activeScenario.picks.map((pick) => (
                  <Link
                    key={pick.name}
                    href={pick.href}
                    onClick={(e) => onNavigateClick(e, pick.href)}
                    className="group flex items-center justify-between gap-3 rounded-2xl border border-[#EDE2D6] bg-white p-3.5 shadow-sm transition hover:-translate-y-0.5 hover:border-[#D96325]/45"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#EFE3D6] bg-[#FCF9F4] p-1">
                        <img src={pick.icon} alt={pick.name} className="h-full w-full rounded-lg object-contain" />
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-extrabold text-[#17120E] group-hover:text-[#C24D18]">{pick.name}</div>
                        <div className="mt-0.5 truncate text-[11px] text-[#7A685B]">{pick.sub}</div>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-sm font-black text-[#C24D18]">{pick.price}</span>
                  </Link>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-5 flex items-center justify-between border-t border-[#8A5E3A]/10 pt-3.5 text-xs">
            <span className="font-semibold text-[#7A685B]">搭配购买更省心</span>
            <Link
              href={activeScenario.ctaHref}
              onClick={(e) => onNavigateClick(e, activeScenario.ctaHref)}
              className="inline-flex items-center gap-1 font-extrabold text-[#C24D18] hover:underline"
            >
              <span>{activeScenario.ctaLabel}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {/* 中 4 列：全站 6 大核心专区极净纵列目录 */}
        <div className={cn("flex flex-col justify-between rounded-[30px] p-5 lg:col-span-4", styles.bentoHeroTile)}>
          <div className="mb-3 flex items-center justify-between">
            <span className="text-sm font-black text-[#17120E]">全站 6 大专区</span>
            <span className="font-mono text-[11px] font-bold text-[#9A7A62]">直达货架</span>
          </div>
          <div className="space-y-2">
            {[
              { label: "数字 / 社媒账号", meta: counts.digital ? `${counts.digital} 款` : "50+ 专区", href: "/products/digital-accounts", icon: KeyRound },
              { label: "国际 SIM 卡", meta: counts.sim ? `${counts.sim} 款` : "原生实体", href: "/products/sim-cards", icon: Smartphone },
              { label: "AI 会员充值", meta: counts.ai ? `${counts.ai} 款` : "主流 AI", href: "/products/ai-membership", icon: Sparkles },
              { label: "礼品卡 / 充值卡", meta: counts.gift ? `${counts.gift} 款` : "官方卡密", href: "/products/gift-cards", icon: Gift },
              { label: "API 接码", meta: "REST v1", href: "/api-otp", icon: Zap },
              { label: "全球接码", meta: "180+ 国", href: "/temp-phone", icon: Radio },
            ].map((row) => {
              const Icon = row.icon;
              return (
                <Link
                  key={row.label}
                  href={row.href}
                  onClick={(e) => onNavigateClick(e, row.href)}
                  className="group flex items-center justify-between rounded-2xl border border-[#EDE2D6] bg-[#FCF9F4] px-3.5 py-2.5 transition hover:border-[#D96325]/45 hover:bg-white"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white text-[#C24D18] shadow-sm">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="text-xs font-extrabold text-[#17120E] group-hover:text-[#C24D18]">{row.label}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[11px] font-bold text-[#8E7866]">{row.meta}</span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-[#B49A84] group-hover:text-[#C24D18]" />
                  </div>
                </Link>
              );
            })}
          </div>
        </div>

        {/* 右 3 列：上全球接码微窗 + 下交付与结账背书卡 */}
        <div className="flex flex-col justify-between gap-4 lg:col-span-3">
          <Link
            href="/temp-phone"
            onClick={(e) => onNavigateClick(e, "/temp-phone")}
            className={cn("group flex flex-1 flex-col justify-between rounded-[28px] p-5 transition hover:-translate-y-0.5", styles.champagneInboxSurface)}
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-extrabold text-[#17120E]">全球接码演示</span>
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-700">
                {activeSmsDemo.latency}
              </span>
            </div>
            <div className="my-3 rounded-2xl border border-[#E6D8C8] bg-white p-3.5 shadow-sm">
              <div className="font-mono text-[11px] font-bold text-[#9A4B24]">{activeSmsDemo.regionTag}</div>
              <div className="mt-1 font-mono text-2xl font-black tracking-[0.14em] text-[#C24D18]">
                {activeSmsDemo.code}
              </div>
              <div className="mt-1 truncate text-[11px] text-[#7A685B]">{activeSmsDemo.service}</div>
            </div>
            <div className="flex items-center justify-between text-[11px] font-bold text-[#C24D18]">
              <span>打开网页接码</span>
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
            </div>
          </Link>

          <div className={cn("flex flex-col justify-between rounded-[28px] p-5", styles.bentoHeroTile)}>
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>7×24h 自动发货</span>
              </div>
              <div className="mt-2.5 text-sm font-black text-[#17120E]">多种渠道即时结账</div>
              <div className="mt-2.5 flex items-center gap-2">
                <img src="/assets/alipay-icon.jpg" alt="支付宝" className="h-5 w-5 rounded object-cover" />
                <img src="/assets/wechat-pay-icon.jpg" alt="微信支付" className="h-5 w-5 rounded object-cover" />
                <img src="/assets/usdt-icon.svg" alt="USDT" className="h-5 w-5 rounded object-contain" />
              </div>
            </div>
            <Link
              href="/account/orders"
              onClick={(e) => onNavigateClick(e, "/account/orders")}
              className="mt-4 flex h-9 w-full items-center justify-center gap-1.5 rounded-full bg-[#1C1917] text-xs font-bold text-white transition hover:bg-[#C24D18]"
            >
              <ClipboardList className="h-3.5 w-3.5" />
              <span>自助订单查询</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
