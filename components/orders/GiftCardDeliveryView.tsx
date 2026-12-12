"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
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
  className,
}: {
  summary: GiftCardOrderSummary;
  cards: ParsedGiftCardItem[];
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
    if (summary.isPreview) {
      return `${origin}/order-success/gift-card-preview#card-${cardIndex}`;
    }
    return `${origin}/order-success?order_no=${encodeURIComponent(summary.orderNo)}#card-${cardIndex}`;
  }

  return (
    <div
      data-testid="gift-card-delivery-view"
      className={cn(
        "mx-auto grid w-full max-w-[1060px] grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_328px]",
        className
      )}
    >
      {/* 左侧主交付区：顶部完成横幅 + 逐张独立礼品卡卡片 */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-[0_14px_38px_-24px_rgba(15,23,42,0.16)]">
        {/* 顶部订单已完成庆祝横幅 */}
        <div className="relative flex flex-col items-center px-6 py-9 text-center">
          {/* 轻盈装饰星点 */}
          <div className="relative mb-4 flex h-16 w-16 items-center justify-center">
            <span
              aria-hidden="true"
              className="absolute -top-2 left-1 h-1.5 w-1.5 rounded-full bg-emerald-400/75"
            />
            <span
              aria-hidden="true"
              className="absolute -right-2 top-1 h-2 w-2 rounded-full bg-emerald-300/80"
            />
            <span
              aria-hidden="true"
              className="absolute -left-3 bottom-3 h-1.5 w-1.5 rounded-full bg-teal-400/65"
            />
            <span
              aria-hidden="true"
              className="absolute -top-3 right-3 h-1 w-1 rounded-full bg-slate-300"
            />
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#10b981] text-white shadow-[0_12px_26px_-10px_rgba(16,185,129,0.65)]">
              <Check className="h-7 w-7 stroke-[2.8]" />
            </span>
          </div>

          <h1 className="text-2xl font-extrabold tracking-tight text-slate-950">订单已完成</h1>
          <p className="mt-1.5 text-sm text-slate-500">
            感谢您的购买 · 共 <span className="font-semibold text-slate-700">{cards.length}</span> 张礼品卡已安全送达
            {usedCount > 0 ? (
              <span className="ml-1.5 text-xs text-slate-400">（已标记使用 {usedCount}/{cards.length}）</span>
            ) : null}
          </p>

          {cards.length > 1 ? (
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={toggleRevealAll}
                className="h-8 rounded-full border-slate-200 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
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
                className="h-8 rounded-full border-slate-200 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <ClipboardCopy className="mr-1.5 h-3.5 w-3.5" />
                {copiedId === "copy-all" ? "已复制全部" : `复制全部 ${cards.length} 张卡密`}
              </Button>
            </div>
          ) : null}
        </div>

        {/* 礼品卡逐张交付流 */}
        <div className="divide-y divide-dashed divide-slate-200/90 border-t border-dashed border-slate-200/90">
          {cards.map((card) => {
            const brand = resolveGiftCardBrand(card.productName);
            const revealed = Boolean(revealedIds[card.id]);
            const used = Boolean(usedIds[card.id]);
            return (
              <div
                key={card.id}
                id={`card-${card.index}`}
                className={cn(
                  "px-5 py-7 transition-colors sm:px-10",
                  used ? "bg-slate-50/70" : "bg-white"
                )}
              >
                <div className="mx-auto max-w-[440px]">
                  {/* 单张实体感礼品卡卡片 */}
                  <div
                    className={cn(
                      "relative overflow-hidden rounded-2xl border bg-white p-5 transition-all",
                      used
                        ? "border-slate-200/80 opacity-75 shadow-none"
                        : "border-slate-200/90 shadow-[0_10px_28px_-18px_rgba(15,23,42,0.22)]"
                    )}
                  >
                    {/* 卡片头部：图标 + 名称 + 面值 */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-100 bg-slate-50 shadow-2xs">
                          <img
                            src={brand.iconSrc}
                            alt={brand.brandName}
                            className="h-full w-full object-cover"
                          />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-bold text-slate-900">
                            {card.productName}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400">
                            <span>第 {card.index} / {cards.length} 张</span>
                            {used ? (
                              <span className="inline-flex items-center rounded-full bg-slate-200/80 px-1.5 py-0.2 text-[10px] font-semibold text-slate-600">
                                已使用
                              </span>
                            ) : (
                              <span className="inline-flex items-center rounded-full bg-emerald-50 px-1.5 py-0.2 text-[10px] font-semibold text-emerald-700">
                                可兑换
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <div className="flex items-baseline justify-end gap-1 font-mono tabular-nums">
                          <span className="text-xl font-extrabold tracking-tight text-slate-950">
                            {card.faceValueLabel}
                          </span>
                          {card.currencyLabel ? (
                            <span className="text-[11px] font-bold text-slate-500">
                              {card.currencyLabel}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    {/* 中部留白与防窥刮刮乐/卡密揭晓区 */}
                    <div className="mt-12">
                      {!revealed ? (
                        <button
                          type="button"
                          onClick={() => toggleReveal(card.id)}
                          className="group relative flex h-12 w-full items-center justify-center overflow-hidden rounded-xl border border-indigo-100/90 text-sm font-bold text-slate-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] transition-all hover:scale-[1.01] hover:shadow-md active:scale-[0.995]"
                          style={{
                            backgroundImage:
                              "linear-gradient(108deg, #dbeafe 0%, #f3e8ff 28%, #fde68a 58%, #bbf7d0 85%, #bae6fd 100%)",
                          }}
                        >
                          {/* 细腻斜向品牌防伪暗纹 */}
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 select-none overflow-hidden whitespace-nowrap text-[10px] font-black tracking-[0.28em] text-slate-900/[0.06] leading-6 -rotate-3"
                          >
                            JIANLIAN GIFT CARD &nbsp; JIANLIAN GIFT CARD &nbsp; JIANLIAN GIFT CARD
                            <br />
                            GIFT CARD &nbsp; JIANLIAN GIFT CARD &nbsp; JIANLIAN GIFT CARD
                          </span>
                          <span className="relative z-10 inline-flex items-center gap-1.5 rounded-full bg-white/75 px-4 py-1 text-xs font-extrabold text-slate-900 shadow-2xs backdrop-blur-xs transition group-hover:bg-white/95">
                            <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                            点击查看
                          </span>
                        </button>
                      ) : (
                        <div className="space-y-2 rounded-xl border border-emerald-200/90 bg-emerald-50/45 p-3.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-emerald-800">
                              官方纯兑换码
                            </span>
                            <button
                              type="button"
                              onClick={() => toggleReveal(card.id)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-800"
                            >
                              <EyeOff className="h-3 w-3" />
                              隐藏
                            </button>
                          </div>

                          <div className="flex items-center justify-between gap-2 rounded-lg border border-white/90 bg-white px-3 py-2.5 shadow-2xs">
                            <code className="break-all font-mono text-sm font-extrabold tracking-wider text-slate-950 select-all">
                              {card.code}
                            </code>
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => void copyText(card.code, `已复制第 ${card.index} 张兑换码`, card.id)}
                              className="h-7 shrink-0 rounded-lg bg-slate-900 px-2.5 text-xs font-semibold text-white hover:bg-slate-800"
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
                            <div className="flex items-center justify-between rounded-lg bg-white/80 px-3 py-1.5 text-xs text-slate-700">
                              <span>
                                PIN / 安全码：<strong className="font-mono font-bold text-slate-950">{card.pin}</strong>
                              </span>
                              <button
                                type="button"
                                onClick={() => void copyText(card.pin!, "PIN 码已复制")}
                                className="text-[11px] font-semibold text-primary hover:underline"
                              >
                                复制 PIN
                              </button>
                            </div>
                          ) : null}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 卡片底部双操作按钮：标记为已使用 | 复制链接 */}
                  <div className="mt-3.5 flex items-center justify-around text-xs font-medium text-slate-600">
                    <button
                      type="button"
                      onClick={() => toggleUsed(card.id)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition hover:bg-slate-100",
                        used ? "font-semibold text-emerald-700" : "text-slate-600 hover:text-slate-900"
                      )}
                    >
                      {used ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5 text-slate-400" />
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
                      className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                    >
                      <Link2 className="h-3.5 w-3.5 text-slate-400" />
                      {copiedId === `link-${card.id}` ? "链接已复制" : "复制链接"}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* 底部兑换与售后凭证提示 */}
        <div className="border-t border-slate-100 bg-slate-50/75 px-6 py-4 text-xs leading-5 text-slate-600">
          <div className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <div>
              <span className="font-semibold text-slate-800">兑换提示：</span>
              {primaryBrand.redeemHint}
              <span className="block mt-1 text-slate-500">
                如兑换时遇到官方平台要求提供购买凭证，请勿重复尝试，直接携带订单号联系在线客服协助处理。
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 右侧固定「订单详情」侧栏 */}
      <aside className="rounded-2xl border border-slate-200/85 bg-white p-6 shadow-[0_14px_38px_-24px_rgba(15,23,42,0.14)] lg:sticky lg:top-6">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-extrabold tracking-tight text-slate-950">订单详情</h2>
          {summary.isPreview ? (
            <span className="rounded-full bg-orange-50 px-2.5 py-0.5 text-[10px] font-bold text-orange-700 ring-1 ring-orange-200/80">
              本地预览模式
            </span>
          ) : null}
        </div>

        <dl className="mt-5 space-y-4 text-sm">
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
                className="shrink-0 rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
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
        <div className="mt-6 border-t border-slate-100 pt-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-100 bg-slate-50">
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

          <div className="mt-5 flex items-baseline justify-between border-t border-slate-100 pt-4">
            <span className="text-base font-extrabold text-slate-950">总计</span>
            <span className="text-xl font-extrabold tracking-tight text-slate-950 tabular-nums">
              {summary.totalAmountLabel}
            </span>
          </div>
        </div>

        {/* 底部操作按钮 */}
        <div className="mt-6 space-y-2">
          <Button
            type="button"
            onClick={() => openPublicSupport()}
            className="w-full rounded-xl bg-slate-900 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Headphones className="mr-1.5 h-3.5 w-3.5" />
            遇到兑换风控？联系在线客服
          </Button>
          <div className="grid grid-cols-2 gap-2">
            {summary.tutorialHref ? (
              <Button asChild variant="outline" size="sm" className="w-full rounded-xl text-xs">
                <Link href={summary.tutorialHref}>
                  <BookOpen className="mr-1.5 h-3.5 w-3.5" />
                  兑换教程
                </Link>
              </Button>
            ) : (
              <Button asChild variant="outline" size="sm" className="w-full rounded-xl text-xs">
                <Link href="/tutorials?topic=required">
                  <BookOpen className="mr-1.5 h-3.5 w-3.5" />
                  使用指南
                </Link>
              </Button>
            )}
            <Button asChild variant="outline" size="sm" className="w-full rounded-xl text-xs">
              <Link href="/account/orders">我的订单</Link>
            </Button>
          </div>
        </div>
      </aside>
    </div>
  );
}
