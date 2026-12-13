"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Calendar,
  ChevronRight,
  Headphones,
  LifeBuoy,
  Megaphone,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";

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

  useEffect(() => {
    if (!entries.some((item) => item.id === selectedId)) {
      setSelectedId(entries[0]?.id ?? "");
    }
  }, [entries, selectedId]);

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

  return createPortal(
    <div
      data-testid="topbar-announcement-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="storefront-announcement-modal-title"
      className={cn(
        "fixed inset-0 z-[120] flex items-center justify-center p-4 sm:p-6",
        liquidStyles.announcementModalBackdrop
      )}
      onClick={onClose}
    >
      {/* 尺寸放大约 30%（1020px 宽 × 420px+ 主体阅读区） */}
      <div
        className={cn(
          "relative flex w-full max-w-[1020px] flex-col overflow-hidden rounded-[34px] text-[#241B15]",
          liquidStyles.announcementModalCard
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-12 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-[#E59256]/70 to-transparent"
        />

        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-[#8A5E3A]/12 px-7 py-5 sm:px-9">
          <div className="flex items-center gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#DF6B2B] to-[#B84514] text-white shadow-[0_14px_28px_-10px_rgba(184,69,20,0.72)]">
              <Megaphone className="h-5 w-5" />
            </span>
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[#9A7A62]">
                <span>全站公告</span>
                <span className="text-[#C8A88C]">·</span>
                <span className="font-mono text-[11.5px] text-[#8E5634]">自 {SITE_LAUNCH_ANNOUNCEMENT_DATE} 起持续运营</span>
              </div>
              <h2
                id="storefront-announcement-modal-title"
                className="mt-0.5 text-xl font-extrabold tracking-tight text-[#1A1410]"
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
            className="flex h-10 w-10 items-center justify-center rounded-full border border-[#8A5E3A]/14 bg-white/80 text-[#7A6454] transition hover:border-[#C85A26]/35 hover:bg-white hover:text-[#1A1410]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 主体双栏（放大 30% 阅读空间）：左 320px 目录列表 × 右宽幅详情 */}
        <div className="grid max-h-[66dvh] min-h-[410px] grid-cols-1 gap-5 overflow-y-auto p-6 sm:p-8 md:grid-cols-[320px_minmax(0,1fr)]">
          {/* 左侧目录列表 */}
          <div
            data-testid="announcement-modal-list"
            className="flex flex-col gap-2.5 pr-1 md:max-h-[440px] md:overflow-y-auto"
          >
            {entries.map((entry) => {
              const isSelected = entry.id === activeEntry.id;
              const visual = getToneVisual(entry.tone);
              const ItemIcon = visual.icon;
              return (
                <button
                  key={entry.id}
                  type="button"
                  data-testid={`announcement-item-${entry.id}`}
                  onClick={() => setSelectedId(entry.id)}
                  className={cn(
                    "group flex w-full items-center gap-3.5 rounded-2xl border px-4 py-3.5 text-left transition-all duration-200",
                    isSelected
                      ? "border-[#D96325]/38 bg-gradient-to-r from-[#FFF9F2] to-[#FCEEE0]/90 shadow-[0_12px_26px_-16px_rgba(184,69,20,0.44)]"
                      : "border-[#8A5E3A]/10 bg-white/65 hover:border-[#8A5E3A]/24 hover:bg-white/95"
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
                        "line-clamp-2 text-[14px] font-bold leading-snug",
                        isSelected ? "text-[#1A1410]" : "text-[#42342A]"
                      )}
                    >
                      {entry.title}
                    </div>
                    <div className="mt-1.5 flex items-center gap-1.5 truncate text-[11.5px] text-[#8E7866]">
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

          {/* 右侧宽幅正文阅读卡片 */}
          <div
            key={activeEntry.id}
            data-testid="announcement-modal-detail"
            className={cn(
              "flex flex-col justify-between rounded-[24px] border border-[#8A5E3A]/12 bg-white/88 p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.98)] sm:p-8",
              liquidStyles.announcementDetailSwap
            )}
          >
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#8A5E3A]/10 pb-4">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold",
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
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#8A5E3A]/14 bg-[#FAF4EC] px-3 py-1 font-mono text-xs font-semibold text-[#7A583E]"
                >
                  <Calendar className="h-3.5 w-3.5 text-[#C24D18]" />
                  <span>发布时间：{activeEntry.publishedAt}</span>
                </span>
              </div>

              <h3 className="mt-5 text-2xl font-extrabold leading-snug tracking-tight text-[#1A1410]">
                {activeEntry.title}
              </h3>

              <div className="mt-5 whitespace-pre-line text-[15px] leading-8 text-[#4A3B30]">
                {renderHighlightedAnnouncementBody(activeEntry.content)}
              </div>
            </div>

            <div className="mt-6 flex items-center justify-between border-t border-[#8A5E3A]/10 pt-4 text-xs text-[#9A8472]">
              <span>Jianlian Shop 官方通知中心</span>
              <span className="font-mono">运营起始留痕 · {SITE_LAUNCH_ANNOUNCEMENT_DATE}</span>
            </div>
          </div>
        </div>

        {/* 底部三枚轻瓷釉快捷入口 + 通栏主按钮 */}
        <div className="space-y-3.5 border-t border-[#8A5E3A]/10 bg-[#FAF4EC]/68 px-6 py-5 sm:px-8">
          <div className="grid grid-cols-3 gap-3">
            <Link
              href="/tutorials"
              onClick={onClose}
              className="flex items-center justify-center gap-2 rounded-2xl border border-[#8A5E3A]/14 bg-white/88 px-4 py-3 text-[13px] font-bold text-[#3C2F26] shadow-2xs transition hover:-translate-y-0.5 hover:border-[#C85A26]/32 hover:bg-white hover:text-[#C24D18]"
            >
              <BookOpen className="h-4 w-4 text-[#9A5328]" />
              <span>使用教程</span>
            </Link>
            <button
              type="button"
              onClick={() => {
                onClose();
                openPublicSupport();
              }}
              className="flex items-center justify-center gap-2 rounded-2xl border border-emerald-200/80 bg-emerald-50/75 px-4 py-3 text-[13px] font-bold text-emerald-800 shadow-2xs transition hover:-translate-y-0.5 hover:border-emerald-300 hover:bg-emerald-50"
            >
              <Headphones className="h-4 w-4 text-emerald-700" />
              <span>在线客服</span>
            </button>
            <Link
              href="/tickets"
              onClick={onClose}
              className="flex items-center justify-center gap-2 rounded-2xl border border-[#E7C9AA]/80 bg-[#FDF3E7]/85 px-4 py-3 text-[13px] font-bold text-[#9A4B24] shadow-2xs transition hover:-translate-y-0.5 hover:border-[#D96325]/40 hover:bg-[#FCEBD8]"
            >
              <LifeBuoy className="h-4 w-4 text-[#C24D18]" />
              <span>工单中心</span>
            </Link>
          </div>

          <button
            type="button"
            data-testid="announcement-modal-confirm"
            onClick={onClose}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#D96325] to-[#BC4715] text-[15px] font-bold text-white shadow-[0_14px_28px_-12px_rgba(188,71,21,0.75)] transition-all duration-200 hover:-translate-y-0.5 hover:brightness-105 active:scale-[0.99]"
          >
            <span>我已知晓</span>
            <ArrowRight className="h-4 w-4" />
          </button>

          <p className="text-center text-xs text-[#9A8472]">
            可随时点击顶部公告喇叭按钮再次查看完整通知
          </p>
        </div>
      </div>
    </div>,
    document.body
  );
}
