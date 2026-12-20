"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Calendar,
  ChevronRight,
  Globe,
  Headphones,
  LifeBuoy,
  Megaphone,
  Server,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";

import { HOME_PARTNER_PROMO_SLOTS } from "@/lib/home-showcase-projects";
import type { PublicAnnouncement } from "@/lib/settings/types";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { cn } from "@/lib/utils";
import liquidStyles from "./LiquidGlassTopBar.module.css";

interface AnnouncementModalEntry {
  id: string;
  title: string;
  content: string;
  categoryLabel: string;
  validityLabel: string;
  publishedAt: string;
  tone: "primary" | "info" | "warning" | "success";
}

interface StorefrontAnnouncementModalProps {
  open: boolean;
  onClose: () => void;
  announcements?: PublicAnnouncement[];
  fallbackAnnouncementText?: string;
}

/** 站点当前在用官方公告的起始运营留痕日期 */
const SITE_LAUNCH_ANNOUNCEMENT_DATE = "2026-05-15";

const HIGHLIGHTED_PARTS = [
  "24小时内",
  "拿到账号第一时间检查账号",
  "严禁用于违法犯罪活动",
  "www.jianlian.shop",
];

function renderHighlightedAnnouncementBody(text: string) {
  const pattern = new RegExp(
    `(${HIGHLIGHTED_PARTS.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`,
    "g"
  );
  return text.split(pattern).map((part, idx) =>
    HIGHLIGHTED_PARTS.includes(part) ? (
      <span
        key={`${part}-${idx}`}
        className={part === "www.jianlian.shop" ? "font-bold text-[#B44A18]" : "font-semibold text-[#C23B22]"}
      >
        {part}
      </span>
    ) : (
      part
    )
  );
}

function formatPublishedDate(iso: string | null): string {
  if (!iso) return SITE_LAUNCH_ANNOUNCEMENT_DATE;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return SITE_LAUNCH_ANNOUNCEMENT_DATE;
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function mapPlacementLabel(placement: PublicAnnouncement["placement"]): string {
  switch (placement) {
    case "home":
      return "首页公告";
    case "checkout":
      return "结算须知";
    case "account":
      return "账户通知";
    default:
      return "全站公告";
  }
}

function mapTypeTone(type: PublicAnnouncement["announcement_type"]): AnnouncementModalEntry["tone"] {
  switch (type) {
    case "warning":
      return "warning";
    case "success":
      return "success";
    case "important":
      return "primary";
    default:
      return "info";
  }
}

function getToneVisual(tone: AnnouncementModalEntry["tone"]) {
  switch (tone) {
    case "warning":
      return {
        icon: AlertTriangle,
        badgeBg: "bg-amber-50 border-amber-200/80 text-[#A85A17]",
        iconBox: "bg-amber-100/80 text-[#B45A18]",
      };
    case "success":
      return {
        icon: Sparkles,
        badgeBg: "bg-emerald-50 border-emerald-200/80 text-emerald-700",
        iconBox: "bg-emerald-100/80 text-emerald-700",
      };
    case "primary":
      return {
        icon: ShieldCheck,
        badgeBg: "bg-[#FDF1E6] border-[#E7C6A7] text-[#B44A18]",
        iconBox: "bg-[#FBEAD9] text-[#C24D18]",
      };
    default:
      return {
        icon: Megaphone,
        badgeBg: "bg-[#FAF4EC] border-[#E8D7C3] text-[#8E5634]",
        iconBox: "bg-[#F6E8D8] text-[#9E5225]",
      };
  }
}

export default function StorefrontAnnouncementModal({
  open,
  onClose,
  announcements,
  fallbackAnnouncementText,
}: StorefrontAnnouncementModalProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const entries = useMemo<AnnouncementModalEntry[]>(() => {
    const fromApi: AnnouncementModalEntry[] = (announcements ?? [])
      .filter((item) => item && (item.title?.trim() || item.content?.trim()))
      .map((item) => ({
        id: item.id,
        title: item.title?.trim() || "全站重要通知",
        content: item.content?.trim() || "",
        categoryLabel: mapPlacementLabel(item.placement),
        validityLabel: item.ends_at ? `有效至 ${formatPublishedDate(item.ends_at)}` : "长期有效",
        publishedAt: formatPublishedDate(item.starts_at),
        tone: mapTypeTone(item.announcement_type),
      }));

    const trimmedFallback = fallbackAnnouncementText?.trim();
    const hasMatchingFallback =
      trimmedFallback &&
      fromApi.some((item) => item.content.includes(trimmedFallback) || trimmedFallback.includes(item.content));

    const coreList: AnnouncementModalEntry[] = [...fromApi];
    if (trimmedFallback && !hasMatchingFallback) {
      coreList.unshift({
        id: "site-primary-announcement",
        title: "请认准唯一官方域名",
        content: trimmedFallback,
        categoryLabel: "全站公告",
        validityLabel: "长期有效",
        publishedAt: SITE_LAUNCH_ANNOUNCEMENT_DATE,
        tone: "primary",
      });
    }

    if (coreList.length === 0) {
      coreList.push({
        id: "site-default-announcement",
        title: "请认准唯一官方域名",
        content:
          "请牢记唯一官方域名 www.jianlian.shop，全站支持 7×24 小时自动发货。购买前请仔细核对商品国家地区与规格说明，严禁用于违法犯罪活动。",
        categoryLabel: "全站公告",
        validityLabel: "长期有效",
        publishedAt: SITE_LAUNCH_ANNOUNCEMENT_DATE,
        tone: "primary",
      });
    }

    if (coreList.length < 3) {
      coreList.push(
        {
          id: "guide-verify-account",
          title: "重要提醒：拿到账号请第一时间核验与改密",
          content:
            "订单支付完成后系统将自动交付账号或卡密信息。请在 24小时内 完成核验：拿到账号第一时间检查账号 状态，按商品页说明及时修改密码并妥善保存。如遇登录异常，请保留截图第一时间联系在线客服或提交工单。",
          categoryLabel: "平台须知",
          validityLabel: "购前必读",
          publishedAt: SITE_LAUNCH_ANNOUNCEMENT_DATE,
          tone: "warning",
        },
        {
          id: "guide-delivery-orders",
          title: "自动发货与订单查询说明",
          content:
            "本站自动发货类商品完成支付后通常在数秒内完成交付。您可随时在「订单查询」页面凭订单号或下单邮箱查看历史卡密与发货进度；使用账户余额下单亦可享受更快捷的结账体验。",
          categoryLabel: "服务指南",
          validityLabel: "7×24h",
          publishedAt: SITE_LAUNCH_ANNOUNCEMENT_DATE,
          tone: "info",
        },
        {
          id: "guide-support-channel",
          title: "售后保障与官方客服通道",
          content:
            "任何关于商品规格、使用方法或订单售后的疑问，均可通过下方「在线客服」或「工单中心」直接联系本站人工客服协助处理。请勿在第三方支付渠道直接发起投诉，以免延误为您排查与处理。",
          categoryLabel: "售后保障",
          validityLabel: "人工协助",
          publishedAt: SITE_LAUNCH_ANNOUNCEMENT_DATE,
          tone: "success",
        }
      );
    }

    return coreList;
  }, [announcements, fallbackAnnouncementText]);

  const [selectedId, setSelectedId] = useState<string>(() => entries[0]?.id ?? "");
  const [swapDirection, setSwapDirection] = useState<"down" | "up">("down");
  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const hasMeasuredSliderRef = useRef(false);
  const [sliderGeom, setSliderGeom] = useState<{ top: number; height: number; visible: boolean; animated: boolean }>({
    top: 0,
    height: 0,
    visible: false,
    animated: false,
  });

  useEffect(() => {
    if (!entries.some((item) => item.id === selectedId)) {
      setSelectedId(entries[0]?.id ?? "");
    }
  }, [entries, selectedId]);

  const handleSelectEntry = useCallback(
    (nextId: string) => {
      if (nextId === selectedId) return;
      const prevIdx = entries.findIndex((item) => item.id === selectedId);
      const nextIdx = entries.findIndex((item) => item.id === nextId);
      setSwapDirection(nextIdx >= prevIdx ? "down" : "up");
      setSelectedId(nextId);
    },
    [entries, selectedId]
  );

  const measureSlider = useCallback(() => {
    const target = itemRefs.current[selectedId];
    if (!target) {
      setSliderGeom((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }
    const top = target.offsetTop;
    const height = target.offsetHeight;
    if (height <= 0) return;
    const animated = hasMeasuredSliderRef.current;
    hasMeasuredSliderRef.current = true;
    setSliderGeom((prev) => {
      if (
        prev.visible &&
        Math.abs(prev.top - top) < 0.5 &&
        Math.abs(prev.height - height) < 0.5 &&
        prev.animated === animated
      ) {
        return prev;
      }
      return { top, height, visible: true, animated };
    });
  }, [selectedId]);

  useLayoutEffect(() => {
    if (!open || !mounted) {
      hasMeasuredSliderRef.current = false;
      return;
    }
    measureSlider();
    const container = listContainerRef.current;
    if (!container) return;
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(measureSlider);
      ro.observe(container);
      Object.values(itemRefs.current).forEach((el) => {
        if (el) ro?.observe(el);
      });
    }
    window.addEventListener("resize", measureSlider);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measureSlider);
    };
  }, [open, mounted, entries.length, measureSlider]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open || !mounted) return null;

  const activeEntry = entries.find((item) => item.id === selectedId) ?? entries[0];
  const activeTone = getToneVisual(activeEntry.tone);
  const ActiveToneIcon = activeTone.icon;
  const isOfficialDomainAnnouncement =
    activeEntry.id === "site-primary-announcement" ||
    activeEntry.id === "site-default-announcement" ||
    activeEntry.title.includes("官方域名") ||
    activeEntry.content.includes("www.jianlian.shop") ||
    entries[0]?.id === activeEntry.id;

  return createPortal(
    <div
      data-testid="topbar-announcement-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="storefront-announcement-modal-title"
      className={cn(
        "fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-5",
        liquidStyles.announcementModalBackdrop
      )}
      onClick={onClose}
    >
      {/* 固定宽高纯左右双栏暖瓷液态玻璃站内公告（切公告尺寸纹丝不动，三站互通卡片内嵌于官方域名主公告内） */}
      <div
        data-testid="announcement-modal-frame"
        className={cn(
          "relative flex h-[min(86dvh,648px)] w-full max-w-[1080px] flex-col overflow-hidden rounded-[30px] text-[#241B15]",
          liquidStyles.announcementModalCard
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶部液态玻璃镜面高光带 */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-10 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-white/95 via-50% to-transparent"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-[radial-gradient(circle,rgba(232,144,88,0.18),transparent_68%)]"
        />

        {/* Header */}
        <div className="relative z-10 flex items-center justify-between gap-4 border-b border-[#8A5E3A]/10 bg-white/35 px-6 py-4 sm:px-8">
          <div className="flex items-center gap-3.5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#DF6B2B] to-[#B84514] text-white shadow-[0_12px_24px_-10px_rgba(184,69,20,0.65)] ring-1 ring-white/40">
              <Megaphone className="h-5 w-5" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2 text-[11.5px] font-semibold tracking-wide text-[#9A7A62]">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D96325]/22 bg-[#FFF6EC]/90 px-2.5 py-0.5 text-[11px] font-bold text-[#B84A16]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#D96325]" />
                  官方通知中心
                </span>
                <span className="font-mono text-[11px] text-[#8E674A]">
                  自 {SITE_LAUNCH_ANNOUNCEMENT_DATE} 起持续运营
                </span>
              </div>
              <h2
                id="storefront-announcement-modal-title"
                className="mt-0.5 text-[19px] font-extrabold tracking-tight text-[#1A1410]"
              >
                站内公告
              </h2>
            </div>
          </div>

          <button
            type="button"
            data-testid="announcement-modal-close"
            onClick={onClose}
            aria-label="关闭站内公告"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-white/90 bg-white/65 text-[#7A6454] shadow-2xs transition hover:border-[#C85A26]/35 hover:bg-white hover:text-[#1A1410]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 主体纯左右双栏：左 310px 丝滑焦糖签目录 × 右侧固定高宽幅正文阅读区 */}
        <div className="relative z-10 grid min-h-0 flex-1 grid-cols-1 gap-5 overflow-y-auto px-5 py-5 sm:px-7 sm:py-6 md:grid-cols-[310px_minmax(0,1fr)] md:overflow-hidden">
          {/* 左侧公告目录（GPU 纵向丝滑跟踪底板） */}
          <div
            ref={listContainerRef}
            data-testid="announcement-modal-list"
            className="relative flex flex-col gap-2 pr-1 md:h-full md:min-h-0 md:overflow-y-auto sidebar-scroll"
          >
            {sliderGeom.visible ? (
              <span
                aria-hidden="true"
                data-testid="announcement-list-slider"
                className={liquidStyles.announcementListSlider}
                style={{
                  transform: `translate3d(0, ${sliderGeom.top}px, 0)`,
                  height: `${sliderGeom.height}px`,
                  transition: sliderGeom.animated ? undefined : "none",
                }}
              />
            ) : null}

            {entries.map((entry) => {
              const isSelected = entry.id === activeEntry.id;
              const visual = getToneVisual(entry.tone);
              const ItemIcon = visual.icon;
              return (
                <button
                  key={entry.id}
                  ref={(node) => {
                    itemRefs.current[entry.id] = node;
                  }}
                  type="button"
                  data-testid={`announcement-item-${entry.id}`}
                  onClick={() => handleSelectEntry(entry.id)}
                  className={cn(
                    "group relative z-10 flex w-full items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition-colors duration-200",
                    isSelected
                      ? "border-transparent bg-transparent"
                      : "border-white/75 bg-white/46 hover:border-white/95 hover:bg-white/76"
                  )}
                >
                  <span
                    className={cn(
                      "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-transform duration-200 group-hover:scale-105",
                      visual.iconBox
                    )}
                  >
                    <ItemIcon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div
                      className={cn(
                        "line-clamp-2 text-[13.5px] font-bold leading-snug transition-colors duration-200",
                        isSelected ? "text-[#1A1410]" : "text-[#42342A]"
                      )}
                    >
                      {entry.title}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 truncate text-[11px] text-[#8E7866]">
                      <span>{entry.categoryLabel}</span>
                      <span>·</span>
                      <span className="font-mono font-medium text-[#7A604D]">{entry.publishedAt}</span>
                    </div>
                  </div>
                  <ChevronRight
                    className={cn(
                      "h-4 w-4 shrink-0 transition-transform duration-200",
                      isSelected ? "translate-x-0.5 text-[#C24D18]" : "text-[#BBA796] group-hover:translate-x-0.5"
                    )}
                  />
                </button>
              );
            })}
          </div>

          {/* 右侧固定高宽幅暖瓷阅读卡片（方向感知 GPU 细腻切换） */}
          <div
            className={cn(
              "flex min-h-[320px] flex-col overflow-hidden rounded-[22px] p-5 sm:p-6 md:h-full md:min-h-0",
              liquidStyles.announcementGlassSurface
            )}
          >
            <div
              key={activeEntry.id}
              data-testid="announcement-modal-detail"
              className={cn(
                "flex min-h-0 flex-1 flex-col justify-between overflow-y-auto pr-0.5 sidebar-scroll",
                swapDirection === "down"
                  ? liquidStyles.announcementDetailSwapDown
                  : liquidStyles.announcementDetailSwapUp
              )}
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#8A5E3A]/10 pb-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11.5px] font-bold",
                        activeTone.badgeBg
                      )}
                    >
                      <ActiveToneIcon className="h-3.5 w-3.5" />
                      <span>{activeEntry.validityLabel}</span>
                    </span>
                    <span className="text-xs font-semibold text-[#8E7866]">{activeEntry.categoryLabel}</span>
                  </div>

                  <span
                    data-testid="announcement-modal-published-at"
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#8A5E3A]/12 bg-white/75 px-2.5 py-0.5 font-mono text-[11.5px] font-semibold text-[#7A583E]"
                  >
                    <Calendar className="h-3 w-3 text-[#C24D18]" />
                    <span>发布时间：{activeEntry.publishedAt}</span>
                  </span>
                </div>

                <h3 className="mt-4 text-[21px] font-extrabold leading-snug tracking-tight text-[#1A1410]">
                  {activeEntry.title}
                </h3>

                <div className="mt-3.5 whitespace-pre-line text-[14.5px] leading-7 text-[#4A3B30]">
                  {renderHighlightedAnnouncementBody(activeEntry.content)}
                </div>

                {/* 仅在「请认准唯一官方域名」公告正文内嵌入 Xilu Hub · 三站互通 生态广告位 */}
                {isOfficialDomainAnnouncement ? (
                  <div
                    data-testid="announcement-xilu-hub-strip"
                    className="mt-5 rounded-[18px] border border-[#8A5E3A]/12 bg-[#FAF4EC]/68 p-3.5"
                  >
                    <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#1C1917] px-2.5 py-0.5 text-[10.5px] font-bold tracking-wide text-[#FAF6EF]">
                          <Sparkles className="h-3 w-3 text-[#F2A365]" />
                          Xilu Hub · 三站互通
                        </span>
                        <span className="text-[11.5px] font-bold text-[#5E4A3A]">
                          Jianlian × Weave Tok × 奶芙云
                        </span>
                      </div>
                      <Link
                        href="/promotion"
                        onClick={onClose}
                        className="inline-flex items-center gap-1 rounded-full border border-[#D96325]/25 bg-white/85 px-2.5 py-0.5 text-[10.5px] font-bold text-[#B84A16] transition hover:border-[#D96325]/50 hover:bg-[#FFF5EA]"
                      >
                        <span>三站余额转出</span>
                        <ArrowRight className="h-3 w-3" />
                      </Link>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {HOME_PARTNER_PROMO_SLOTS.map((slot) => {
                        const isTokenRelay = slot.visualKind === "token-relay";
                        const logoSrc = isTokenRelay
                          ? "/assets/showcase/weavetok-logo.webp?v=20261217"
                          : "/assets/showcase/naifu-cloud-logo.webp?v=20261217";
                        const targetHref = slot.href || "/";
                        return (
                          <a
                            key={slot.id}
                            href={targetHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-testid={`announcement-eco-card-${slot.id}`}
                            className={cn(
                              "group flex items-center justify-between gap-2.5 rounded-[15px] px-3 py-2.5",
                              liquidStyles.announcementEcoCard
                            )}
                          >
                            {slot.coverImage ? (
                              <img
                                src={slot.coverImage}
                                alt=""
                                aria-hidden="true"
                                className="pointer-events-none absolute -right-3 top-0 h-full w-28 object-cover opacity-[0.12] transition-opacity duration-300 group-hover:opacity-[0.22]"
                                style={{
                                  maskImage: "linear-gradient(to left, black 10%, transparent 100%)",
                                  WebkitMaskImage: "linear-gradient(to left, black 10%, transparent 100%)",
                                }}
                              />
                            ) : null}

                            <div className="relative z-10 flex min-w-0 items-center gap-2.5">
                              <span
                                className={cn(
                                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border p-1 shadow-2xs transition-transform duration-200 group-hover:scale-105",
                                  isTokenRelay
                                    ? "border-[#E8D5C0] bg-gradient-to-br from-white to-[#FDF3E8]"
                                    : "border-[#DDD5EE] bg-gradient-to-br from-white to-[#F5F1FC]"
                                )}
                              >
                                <img
                                  src={logoSrc}
                                  alt={`${slot.title} Logo`}
                                  className="h-full w-full object-contain"
                                />
                              </span>

                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="whitespace-nowrap text-[13.5px] font-extrabold tracking-tight text-[#1A1410]">
                                    {slot.title}
                                  </span>
                                  <span
                                    className={cn(
                                      "inline-flex shrink-0 items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[9.5px] font-bold leading-none",
                                      isTokenRelay
                                        ? "border-[#E7C6A7] bg-[#FDF1E6]/90 text-[#A84A1B]"
                                        : "border-[#D9CEF2] bg-[#F5F0FD]/90 text-[#664BB8]"
                                    )}
                                  >
                                    {isTokenRelay ? (
                                      <Server className="h-2.5 w-2.5" />
                                    ) : (
                                      <Globe className="h-2.5 w-2.5" />
                                    )}
                                    {slot.slotTag}
                                  </span>
                                </div>
                                <p className="mt-0.5 truncate text-[11px] text-[#665446]">
                                  {slot.tagline || slot.subtitle}
                                </p>
                              </div>
                            </div>

                            <span className="relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1C1917] text-white shadow-xs transition-colors duration-200 group-hover:bg-[#C85A26]">
                              <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                            </span>
                          </a>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-[#8A5E3A]/10 pt-3 text-[11.5px] text-[#9A8472]">
                <span>Jianlian Shop 官方通知中心</span>
                <span className="font-mono">运营起始留痕 · {SITE_LAUNCH_ANNOUNCEMENT_DATE}</span>
              </div>
            </div>
          </div>
        </div>

        {/* 底部暖瓷操作栏：快捷入口与主按钮紧凑一行 */}
        <div className="relative z-10 flex flex-col gap-3 border-t border-[#8A5E3A]/10 bg-white/45 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-7">
          <div className="grid grid-cols-3 gap-2 sm:flex sm:items-center sm:gap-2.5">
            <Link
              href="/tutorials"
              onClick={onClose}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-white/90 bg-white/72 px-3.5 py-2 text-[12.5px] font-bold text-[#3C2F26] shadow-2xs transition hover:-translate-y-0.5 hover:border-[#C85A26]/30 hover:bg-white hover:text-[#C24D18]"
            >
              <BookOpen className="h-3.5 w-3.5 text-[#9A5328]" />
              <span>使用教程</span>
            </Link>
            <button
              type="button"
              onClick={() => {
                onClose();
                openPublicSupport();
              }}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200/80 bg-emerald-50/75 px-3.5 py-2 text-[12.5px] font-bold text-emerald-800 shadow-2xs transition hover:-translate-y-0.5 hover:border-emerald-300 hover:bg-emerald-50"
            >
              <Headphones className="h-3.5 w-3.5 text-emerald-700" />
              <span>在线客服</span>
            </button>
            <Link
              href="/tickets"
              onClick={onClose}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-[#E7C9AA]/80 bg-[#FDF3E7]/85 px-3.5 py-2 text-[12.5px] font-bold text-[#9A4B24] shadow-2xs transition hover:-translate-y-0.5 hover:border-[#D96325]/40 hover:bg-[#FCEBD8]"
            >
              <LifeBuoy className="h-3.5 w-3.5 text-[#C24D18]" />
              <span>工单中心</span>
            </Link>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden text-[11.5px] text-[#9A8472] lg:inline">
              随时点击顶栏喇叭可再次查看
            </span>
            <button
              type="button"
              data-testid="announcement-modal-confirm"
              onClick={onClose}
              className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#D96325] to-[#BC4715] px-6 text-[13.5px] font-bold text-white shadow-[0_12px_24px_-12px_rgba(188,71,21,0.75)] transition-all duration-200 hover:-translate-y-0.5 hover:brightness-105 active:scale-[0.99] sm:w-auto"
            >
              <span>我已知晓</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
