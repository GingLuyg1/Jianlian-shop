"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Check,
  CheckCircle2,
  ClipboardCopy,
  Copy,
  Eye,
  EyeOff,
  Headphones,
  Link2,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

import glass from "@/components/account/AccountGlass.module.css";
import { Button } from "@/components/ui/button";
import {
  resolveGiftCardBrand,
  type ParsedGiftCardItem,
} from "@/lib/orders/gift-card-delivery";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { cn } from "@/lib/utils";

export type GiftCardOrderSummary = {
  orderNo: string;
  customerEmail: string;
  paymentMethodLabel: string;
  purchasedAtLabel: string;
  productName: string;
  quantity: number;
  unitFaceValueLabel: string;
  totalAmountLabel: string;
  tutorialHref?: string | null;
  isPreview?: boolean;
};

const USED_STORAGE_PREFIX = "jianlian_gift_card_used_v1:";

function readUsedState(orderNo: string): Record<string, boolean> {
  if (typeof window === "undefined" || !orderNo) return {};
  try {
    const raw = window.localStorage.getItem(`${USED_STORAGE_PREFIX}${orderNo}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function writeUsedState(orderNo: string, state: Record<string, boolean>) {
  if (typeof window === "undefined" || !orderNo) return;
  try {
    window.localStorage.setItem(`${USED_STORAGE_PREFIX}${orderNo}`, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function GiftCardDeliveryView({
  summary,
  cards,
  compact = false,
  className,
}: {
  summary: GiftCardOrderSummary;
  cards: ParsedGiftCardItem[];
  compact?: boolean;
  className?: string;
}) {
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [usedIds, setUsedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    setUsedIds(readUsedState(summary.orderNo));
  }, [summary.orderNo]);

  const primaryBrand = useMemo(
    () => resolveGiftCardBrand(summary.productName || cards[0]?.productName || ""),
    [cards, summary.productName]
  );

  const deliveryNotes = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const card of cards) {
      const cleaned = String(card.note ?? "")
        .replace(/上游临时缺货/g, "临时缺货")
        .replace(/上游/g, "仓库")
        .trim();
      if (cleaned && !seen.has(cleaned)) {
        seen.add(cleaned);
        list.push(cleaned);
      }
    }
    return list;
  }, [cards]);

  const allRevealed = cards.length > 0 && cards.every((card) => Boolean(revealedIds[card.id]));
  const usedCount = cards.filter((card) => Boolean(usedIds[card.id])).length;

  function toggleReveal(cardId: string) {
    setRevealedIds((prev) => ({ ...prev, [cardId]: !prev[cardId] }));
  }

  function toggleRevealAll() {
    if (allRevealed) {
      setRevealedIds({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const card of cards) next[card.id] = true;
    setRevealedIds(next);
  }

  function toggleUsed(cardId: string) {
    setUsedIds((prev) => {
      const next = { ...prev, [cardId]: !prev[cardId] };
      writeUsedState(summary.orderNo, next);
      return next;
    });
  }

  async function copyText(text: string, okText: string, markerId?: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(okText);
      if (markerId) {
        setCopiedId(markerId);
        window.setTimeout(() => {
          setCopiedId((curr) => (curr === markerId ? null : curr));
        }, 1800);
      }
    } catch {
      toast.error("复制失败，请手动复制");
    }
  }

  function buildOwnCardLink(cardIndex: number) {
    if (typeof window === "undefined") {
      return `https://www.jianlian.shop/order-success?order_no=${encodeURIComponent(summary.orderNo)}#card-${cardIndex}`;
    }
    const origin = window.location.origin;
    return `${origin}/order-success?order_no=${encodeURIComponent(summary.orderNo)}#card-${cardIndex}`;
  }

  return (
    <div
      data-testid="gift-card-delivery-view"
      className={cn(
        compact
          ? "w-full"
          : "mx-auto grid w-full max-w-[1080px] grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_336px]",
        className
      )}
    >
      {/* 左侧主交付区：简联暖橙奶油玻璃风格 + 逐张礼品卡 */}
      <div className={cn(glass.surface, "overflow-hidden backdrop-blur-md")}>
        {/* 顶部订单已完成横幅 */}
        <div className={cn(glass.hero, "relative flex flex-col items-center text-center", compact ? "px-5 py-5" : "px-6 py-8")}>
          <div className={cn("relative flex items-center justify-center", compact ? "mb-2.5 h-12 w-12" : "mb-3.5 h-16 w-16")}>
            <span
              aria-hidden="true"
              className="absolute -top-1.5 left-1 h-1.5 w-1.5 rounded-full bg-[#df7334]/75"
            />
            <span
              aria-hidden="true"
              className="absolute -right-1.5 top-1 h-2 w-2 rounded-full bg-emerald-400/80"
            />
            <span
              aria-hidden="true"
              className="absolute -left-2.5 bottom-3 h-1.5 w-1.5 rounded-full bg-amber-400/75"
            />
            <span
              className={cn(
                "flex items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-[0_14px_28px_-10px_rgba(16,185,129,0.58)]",
                compact ? "h-11 w-11" : "h-14 w-14"
              )}
            >
              <Check className={cn("stroke-[2.8]", compact ? "h-5 w-5" : "h-7 w-7")} />
            </span>
          </div>

          <h1 className={cn("font-extrabold tracking-tight text-slate-950", compact ? "text-lg" : "text-2xl")}>订单已完成</h1>
          <p className={cn("mt-1 text-slate-600", compact ? "text-xs leading-5" : "mt-1.5 text-sm")}>
            感谢您的购买 · 共 <span className="font-bold text-[#c2410c]">{cards.length}</span> 张礼品卡已安全送达，点击卡片即可揭晓兑换码
            {usedCount > 0 ? (
              <span className="ml-1.5 text-xs text-slate-500">（已标记使用 {usedCount}/{cards.length}）</span>
            ) : null}
          </p>

          {cards.length > 1 ? (
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={toggleRevealAll}
                className="h-9 rounded-full border-[#ebd8c7] bg-white px-4 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-orange-300 hover:bg-[#fff8f1] hover:text-[#c2410c]"
              >
                {allRevealed ? <EyeOff className="mr-1.5 h-3.5 w-3.5" /> : <Eye className="mr-1.5 h-3.5 w-3.5" />}
                {allRevealed ? "全部隐藏卡密" : "一键展开全部卡密"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  void copyText(
                    cards.map((c) => (c.pin ? `${c.code} (PIN: ${c.pin})` : c.code)).join("\n"),
                    `已复制全部 ${cards.length} 条兑换码`,
                    "copy-all"
                  )
                }
                className="h-9 rounded-full border-[#ebd8c7] bg-white px-4 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-orange-300 hover:bg-[#fff8f1] hover:text-[#c2410c]"
              >
                <ClipboardCopy className="mr-1.5 h-3.5 w-3.5" />
                {copiedId === "copy-all" ? "已复制全部" : `复制全部 ${cards.length} 张卡密`}
              </Button>
            </div>
          ) : null}

          {deliveryNotes.length > 0 ? (
            <div className="mt-4 w-full max-w-[460px] rounded-xl border border-amber-200/80 bg-amber-50/85 px-3.5 py-2.5 text-left text-xs leading-5 text-amber-900">
              {deliveryNotes.map((note, idx) => (
                <p key={idx}>{note}</p>
              ))}
            </div>
          ) : null}
        </div>

        {/* 礼品卡逐张交付流 */}
        <div className="divide-y divide-dashed divide-[#ead8c6]/90 border-t border-dashed border-[#ead8c6]/90">
          {cards.map((card) => {
            const brand = resolveGiftCardBrand(card.productName);
            const revealed = Boolean(revealedIds[card.id]);
            const used = Boolean(usedIds[card.id]);
            return (
              <div
                key={card.id}
                id={`card-${card.index}`}
                className={cn(
                  "px-3 py-4 transition-colors duration-300 sm:px-10 sm:py-7",
                  used ? "bg-[#faf5ef]/75" : "bg-transparent"
                )}
              >
                <div className="mx-auto max-w-[460px]">
                  {/* 单张实体感简联礼品卡 */}
                  <div
                    className={cn(
                      "relative overflow-hidden rounded-2xl border bg-white p-3.5 transition-all duration-300 sm:p-5",
                      used
                        ? "border-[#ead8c6]/70 opacity-75 shadow-none"
                        : "border-[#ebd8c7]/85 shadow-[0_14px_30px_-20px_rgba(124,72,32,0.28)]"
                    )}
                  >
                    {/* 卡片头部：图标 + 名称 + 面值 */}
                    <div className="flex items-start justify-between gap-2.5 sm:gap-3">
                      <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-orange-100/90 bg-[#fffaf5] shadow-2xs sm:h-10 sm:w-10">
                          <img
                            src={brand.iconSrc}
                            alt={brand.brandName}
                            className="h-full w-full object-cover"
                          />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-bold text-slate-900">
                            {card.productName}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                            <span className="shrink-0 whitespace-nowrap">第 {card.index} / {cards.length} 张</span>
                            {used ? (
                              <span className="inline-flex shrink-0 whitespace-nowrap items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                                已使用
                              </span>
                            ) : (
                              <span className="inline-flex shrink-0 whitespace-nowrap items-center rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-semibold text-[#c2410c]">
                                可兑换
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <div className="flex items-baseline justify-end gap-1 font-mono tabular-nums whitespace-nowrap">
                          <span className="text-base font-extrabold tracking-tight text-slate-950 sm:text-xl">
                            {card.faceValueLabel}
                          </span>
                          {card.currencyLabel ? (
                            <span className="text-[11px] font-bold text-[#c2410c]">
                              {card.currencyLabel}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    {/* 中部细腻平滑展开 / 收起揭晓区 */}
                    <div className="mt-9">
                      {/* 未揭晓时的暖橙柔光遮罩按钮（平滑收起/显现） */}
                      <div
                        className={cn(
                          "grid transition-[grid-template-rows,opacity,transform] duration-300 ease-apple",
                          revealed
                            ? "grid-rows-[0fr] opacity-0 scale-[0.98] pointer-events-none"
                            : "grid-rows-[1fr] opacity-100 scale-100"
                        )}
                      >
                        <div className="overflow-hidden">
                          <button
                            type="button"
                            onClick={() => toggleReveal(card.id)}
                            tabIndex={revealed ? -1 : 0}
                            className="group relative flex h-12 w-full items-center justify-center overflow-hidden rounded-xl border border-[#f2d6bc] text-sm font-bold text-slate-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] transition-all duration-200 hover:border-[#df7334]/65 hover:shadow-[0_10px_22px_-12px_rgba(223,115,52,0.45)] active:scale-[0.99]"
                            style={{
                              backgroundImage:
                                "linear-gradient(108deg, #fff1e2 0%, #fde6ce 30%, #ffedd5 58%, #fef3c7 84%, #ffedd5 100%)",
                            }}
                          >
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 select-none overflow-hidden whitespace-nowrap text-[10px] font-black tracking-[0.28em] text-[#9a4a1a]/[0.08] leading-6 -rotate-3"
                            >
                              JIANLIAN GIFT CARD &nbsp; JIANLIAN GIFT CARD &nbsp; JIANLIAN GIFT CARD
                              <br />
                              GIFT CARD &nbsp; JIANLIAN GIFT CARD &nbsp; JIANLIAN GIFT CARD
                            </span>
                            <span className="relative z-10 inline-flex items-center gap-1.5 rounded-full bg-white/90 px-4 py-1 text-xs font-extrabold text-[#c2410c] shadow-2xs transition-transform duration-200 group-hover:scale-105 group-hover:bg-white">
                              <Sparkles className="h-3.5 w-3.5 text-[#df7334]" />
                              点击查看
                            </span>
                          </button>
                        </div>
                      </div>

                      {/* 揭晓后的纯兑换码区（平滑展开/隐藏） */}
                      <div
                        className={cn(
                          "grid transition-[grid-template-rows,opacity,transform] duration-350 ease-apple",
                          revealed
                            ? "grid-rows-[1fr] opacity-100 translate-y-0"
                            : "grid-rows-[0fr] opacity-0 -translate-y-1 pointer-events-none"
                        )}
                      >
                        <div className="overflow-hidden">
                          <div className="space-y-2.5 rounded-xl border border-orange-200/85 bg-gradient-to-br from-[#fffaf5] to-[#fff2e6]/70 p-3 sm:p-3.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-bold text-[#c2410c]">
                                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                                官方纯兑换码
                              </span>
                              <button
                                type="button"
                                onClick={() => toggleReveal(card.id)}
                                tabIndex={revealed ? 0 : -1}
                                className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-full bg-white/80 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 transition hover:bg-white hover:text-slate-900"
                              >
                                <EyeOff className="h-3 w-3" />
                                隐藏
                              </button>
                            </div>

                            <div className="flex flex-col gap-2.5 rounded-xl border border-[#ebd8c7]/80 bg-white px-3 py-2.5 shadow-2xs sm:flex-row sm:items-center sm:justify-between sm:px-3.5">
                              <code className="block w-full break-all font-mono text-[13px] font-extrabold tracking-wide text-slate-950 select-all sm:w-auto sm:text-sm sm:tracking-wider">
                                {card.code}
                              </code>
                              <Button
                                type="button"
                                size="sm"
                                tabIndex={revealed ? 0 : -1}
                                onClick={() => void copyText(card.code, `已复制第 ${card.index} 张兑换码`, card.id)}
                                className="h-9 w-full shrink-0 rounded-lg bg-gradient-to-r from-[#df7334] to-[#ea580c] px-3 text-xs font-semibold text-white shadow-2xs hover:opacity-95 sm:h-7 sm:w-auto sm:px-2.5"
                              >
                                {copiedId === card.id ? (
                                  <>
                                    <Check className="mr-1 h-3 w-3" />
                                    已复制
                                  </>
                                ) : (
                                  <>
                                    <Copy className="mr-1 h-3 w-3" />
                                    复制
                                  </>
                                )}
                              </Button>
                            </div>

                            {card.pin ? (
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#ebd8c7]/65 bg-white/90 px-3 py-2 text-xs text-slate-700 sm:py-1.5">
                                <span className="min-w-0 break-all">
                                  PIN / 安全码：<strong className="font-mono font-bold text-slate-950">{card.pin}</strong>
                                </span>
                                <button
                                  type="button"
                                  tabIndex={revealed ? 0 : -1}
                                  onClick={() => void copyText(card.pin!, "PIN 码已复制")}
                                  className="shrink-0 whitespace-nowrap rounded-md bg-orange-50 px-2 py-0.5 text-[11px] font-bold text-[#c2410c] hover:bg-orange-100 sm:bg-transparent sm:p-0 sm:hover:bg-transparent sm:hover:underline"
                                >
                                  复制 PIN
                                </button>
                              </div>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 卡片底部双操作按钮：标记为已使用 | 复制链接 */}
                  <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-slate-600 sm:justify-around">
                    <button
                      type="button"
                      onClick={() => toggleUsed(card.id)}
                      className={cn(
                        "inline-flex whitespace-nowrap items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition hover:bg-white/80 sm:px-3",
                        used ? "font-semibold text-emerald-700" : "text-slate-600 hover:text-slate-950"
                      )}
                    >
                      {used ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      )}
                      {used ? "已标记为使用" : "标记为已使用"}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        void copyText(
                          buildOwnCardLink(card.index),
                          "已复制简联专属交付链接",
                          `link-${card.id}`
                        )
                      }
                      className="inline-flex whitespace-nowrap items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-slate-600 transition hover:bg-white/80 hover:text-slate-950 sm:px-3"
                    >
                      <Link2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      {copiedId === `link-${card.id}` ? "链接已复制" : "复制链接"}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* 底部兑换与售后凭证提示 */}
        <div className="border-t border-[#ebd8c7]/75 bg-[#fffaf4]/85 px-4 py-3.5 text-xs leading-5 text-slate-600 sm:px-6 sm:py-4">
          <div className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#df7334]" />
            <div>
              <span className="font-semibold text-slate-800">兑换说明：</span>
              {primaryBrand.redeemHint}
              <span className="mt-1 block text-slate-500">
                如兑换时遇到官方平台要求提供购买凭证，请勿重复尝试，直接携带订单号联系在线客服协助处理。
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 右侧固定「订单详情」简联奶油玻璃侧栏（compact 模式下省略以避免与弹窗信息重复） */}
      {!compact ? (
      <aside className={cn(glass.surface, "p-5 backdrop-blur-md lg:sticky lg:top-4")}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-extrabold tracking-tight text-slate-950">订单详情</h2>
          {summary.isPreview ? (
            <span className="rounded-full bg-orange-50 px-2.5 py-0.5 text-[10px] font-bold text-[#c2410c] ring-1 ring-orange-200/80">
              本地预览
            </span>
          ) : null}
        </div>

        <dl className="mt-4 space-y-3 text-sm">
          <div>
            <dt className="text-xs font-medium text-slate-400">邮箱地址</dt>
            <dd className="mt-1 break-all font-medium text-slate-900">{summary.customerEmail || "未填写"}</dd>
          </div>

          <div>
            <dt className="text-xs font-medium text-slate-400">支付方式</dt>
            <dd className="mt-1 font-medium text-slate-900">{summary.paymentMethodLabel}</dd>
          </div>

          <div>
            <dt className="text-xs font-medium text-slate-400">订单编号</dt>
            <dd className="mt-1 flex items-center justify-between gap-2">
              <span className="break-all font-mono text-xs font-semibold text-slate-800">
                {summary.orderNo}
              </span>
              <button
                type="button"
                onClick={() => void copyText(summary.orderNo, "订单号已复制")}
                className="shrink-0 rounded-md p-1 text-slate-400 transition hover:bg-orange-50 hover:text-[#c2410c]"
                title="复制订单号"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            </dd>
          </div>

          <div>
            <dt className="text-xs font-medium text-slate-400">购买日期</dt>
            <dd className="mt-1 font-medium text-slate-900 tabular-nums">{summary.purchasedAtLabel}</dd>
          </div>
        </dl>

        {/* 商品明细 */}
        <div className="mt-4 border-t border-[#ebd8c7]/75 pt-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-orange-100 bg-white">
                <img
                  src={primaryBrand.iconSrc}
                  alt={primaryBrand.brandName}
                  className="h-full w-full object-cover"
                />
              </span>
              <div className="min-w-0">
                <div className="truncate text-sm font-bold text-slate-900">
                  {summary.productName}
                </div>
                <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                  {summary.quantity} × {summary.unitFaceValueLabel}
                </div>
              </div>
            </div>
            <div className="shrink-0 text-sm font-bold text-slate-900 tabular-nums">
              {summary.totalAmountLabel}
            </div>
          </div>

          <div className="mt-4 flex items-baseline justify-between border-t border-[#ebd8c7]/75 pt-3.5">
            <span className="text-base font-extrabold text-slate-950">总计</span>
            <span className="text-xl font-extrabold tracking-tight text-[#c2410c] tabular-nums">
              {summary.totalAmountLabel}
            </span>
          </div>
        </div>

        {/* 底部操作按钮（移除兑换教程，保留客服与我的订单） */}
        <div className="mt-4 space-y-2">
          <Button
            type="button"
            onClick={() => openPublicSupport()}
            className="w-full rounded-xl bg-gradient-to-r from-[#df7334] to-[#ea580c] text-xs font-bold text-white shadow-[0_10px_22px_-10px_rgba(223,115,52,0.7)] hover:opacity-95"
          >
            <Headphones className="mr-1.5 h-3.5 w-3.5" />
            遇到兑换风控？联系在线客服
          </Button>
          <Button
            asChild
            variant="outline"
            size="sm"
            className="w-full rounded-xl border-[#ebd8c7] bg-white text-xs font-semibold text-slate-700 hover:border-orange-300 hover:bg-[#fff8f1] hover:text-[#c2410c]"
          >
            <Link href="/account/orders">返回我的订单</Link>
          </Button>
        </div>
      </aside>
      ) : null}
    </div>
  );
}
