"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ChevronDown,
  Headphones,
  HelpCircle,
  MessageSquarePlus,
  Search,
  Ticket,
  X,
} from "lucide-react";

import PublicLayout from "@/components/layout/PublicLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import { openPublicSupport } from "@/lib/support/open-public-support";
import type { FaqCategoryId, FaqCategoryMeta, FaqItem } from "@/lib/seo/faq-content";
import { cn } from "@/lib/utils";
import glass from "@/components/account/AccountGlass.module.css";
import styles from "@/components/account/AccountCenter.module.css";

interface FaqCenterClientProps {
  categories: ReadonlyArray<FaqCategoryMeta>;
  items: ReadonlyArray<FaqItem>;
}

export default function FaqCenterClient({ categories, items }: FaqCenterClientProps) {
  const { isMobile } = useMobileStorefront();
  const [activeCategory, setActiveCategory] = useState<FaqCategoryId>("all");
  const [searchQuery, setSearchQuery] = useState("");

  const categoryLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const cat of categories) map.set(cat.id, cat.label);
    return map;
  }, [categories]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (activeCategory !== "all" && item.category !== activeCategory) return false;
      if (!q) return true;
      const catLabel = categoryLabelMap.get(item.category) ?? "";
      return (
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q) ||
        catLabel.toLowerCase().includes(q)
      );
    });
  }, [activeCategory, categoryLabelMap, items, searchQuery]);

  const countByCategory = useMemo(() => {
    const counts: Record<string, number> = { all: items.length };
    for (const item of items) {
      counts[item.category] = (counts[item.category] ?? 0) + 1;
    }
    return counts;
  }, [items]);

  return (
    <PublicLayout
      mobileNavigationUntilLg
      viewportLocked={false}
      contentClassName={cn("w-full max-w-none px-4 py-3 md:px-6 md:pb-10", isMobile && "!px-3 !pt-2 pb-8")}
    >
      <div
        data-testid="faq-center-page"
        className="mx-auto flex w-full min-w-0 max-w-[1540px] flex-col gap-4"
      >
        {/* 1. 顶部常见问题中心 Hero */}
        <section
          className={cn(
            glass.surface,
            styles.panel,
            "relative overflow-hidden px-5 py-5 sm:px-6 sm:py-6"
          )}
        >
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className={cn(glass.icon, "h-10 w-10 shrink-0")}>
                  <HelpCircle className="h-5 w-5" aria-hidden="true" />
                </div>
                <h1 className="text-xl font-black tracking-tight text-slate-900 sm:text-2xl">
                  常见问题中心（FAQ）
                </h1>
                <span className="rounded-full border border-orange-200/80 bg-orange-50/90 px-2.5 py-0.5 text-xs font-bold text-orange-700 shadow-2xs">
                  共 {items.length} 条精选解答
                </span>
              </div>
              <p className="max-w-3xl text-xs leading-5 font-medium text-slate-600 sm:text-[13px]">
                涵盖下单发货、国际 SIM / eSIM、礼品卡兑换与申诉、AI 会员充值、多通道支付与退款售后说明；若需人工排查订单或提交凭证，请直接前往工单中心。
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Link
                href="/tickets"
                data-testid="faq-goto-tickets-cta"
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#df7334] to-[#c85f22] px-4 text-xs font-bold text-white shadow-sm shadow-orange-900/15 transition hover:brightness-105 active:scale-[0.98]"
              >
                <Ticket className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>前往工单中心</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </Link>
              <Button
                type="button"
                variant="outline"
                onClick={() => openPublicSupport()}
                className="h-10 rounded-xl border-orange-200 bg-white/95 px-4 text-xs font-bold text-slate-700 hover:border-orange-300 hover:bg-orange-50/80 hover:text-primary"
              >
                <Headphones className="mr-1.5 h-3.5 w-3.5 text-primary" aria-hidden="true" />
                联系在线客服
              </Button>
            </div>
          </div>

          {/* 搜索与分类筛选条 */}
          <div className="mt-4 flex flex-col gap-3 border-t border-orange-100/80 pt-4 lg:flex-row lg:items-center lg:justify-between">
            <div
              role="tablist"
              aria-label="常见问题分类筛选"
              className="flex min-w-0 flex-wrap items-center gap-1.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeCategory === "all"}
                onClick={() => setActiveCategory("all")}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                  activeCategory === "all"
                    ? "border-[#df7334] bg-[#df7334] text-white shadow-2xs"
                    : "border-orange-200/75 bg-white/85 text-slate-700 hover:border-orange-300 hover:bg-orange-50/70 hover:text-primary"
                )}
              >
                全部问题（{countByCategory.all ?? 0}）
              </button>
              {categories.map((cat) => {
                const active = activeCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveCategory(cat.id)}
                    className={cn(
                      "rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                      active
                        ? "border-[#df7334] bg-[#df7334] text-white shadow-2xs"
                        : "border-orange-200/75 bg-white/85 text-slate-700 hover:border-orange-300 hover:bg-orange-50/70 hover:text-primary"
                    )}
                  >
                    {cat.label}（{countByCategory[cat.id] ?? 0}）
                  </button>
                );
              })}
            </div>

            <div className="relative w-full shrink-0 lg:w-72">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              />
              <Input
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="搜索问题关键词"
                aria-label="搜索常见问题"
                className="h-9 rounded-xl border-orange-200/80 bg-white/95 pl-9 pr-8 text-xs sm:text-sm"
              />
              {searchQuery ? (
                <button
                  type="button"
                  aria-label="清空搜索"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-slate-400 transition hover:bg-orange-50 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          </div>
        </section>

        {/* 2. 真 SSR 可折叠问答列表（原生 details/summary 初始 HTML 完整可读） */}
        <section
          aria-label="常见问题解答列表"
          className={cn(glass.surface, styles.panel, "p-4 sm:p-5")}
        >
          {filteredItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-orange-200/80 bg-white/75 px-4 py-12 text-center">
              <p className="text-sm font-bold text-slate-800">未找到匹配的常见问题</p>
              <p className="max-w-md text-xs text-slate-500">
                试试更换更简短的关键词（如「礼品卡」「SIM」「USDT」「退款」），或直接提交售后工单获取人工协助。
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearchQuery("");
                    setActiveCategory("all");
                  }}
                  className="rounded-xl border-orange-200 text-xs font-semibold"
                >
                  重置筛选
                </Button>
                <Link
                  href="/tickets?compose=1"
                  className="inline-flex h-8 items-center gap-1 rounded-xl bg-[#df7334] px-3.5 text-xs font-bold text-white hover:bg-[#c85f22]"
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" />
                  <span>提交新工单</span>
                </Link>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredItems.map((item, idx) => {
                const catLabel = categoryLabelMap.get(item.category) ?? "常见问题";
                return (
                  <details
                    key={item.id}
                    open={idx < 2 && activeCategory === "all" && !searchQuery}
                    data-testid={`faq-item-${item.id}`}
                    className="group rounded-2xl border border-orange-100/90 bg-white/95 px-4 py-3 shadow-2xs transition-colors open:border-orange-200 open:bg-[#fffdf9]"
                  >
                    <summary className="flex cursor-pointer list-none items-start justify-between gap-3 [&::-webkit-details-marker]:hidden">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="inline-flex shrink-0 rounded-md border border-orange-200/70 bg-orange-50/90 px-2 py-0.5 text-[11px] font-bold text-[#b85a20]">
                          {catLabel}
                        </span>
                        <h2 className="text-sm font-bold leading-snug text-slate-900 group-open:text-[#b4531a]">
                          {item.question}
                        </h2>
                      </div>
                      <ChevronDown
                        aria-hidden="true"
                        className="mt-0.5 h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 group-open:rotate-180 group-open:text-primary"
                      />
                    </summary>
                    <div className="mt-3 border-t border-orange-100/80 pt-3 text-xs leading-6 text-slate-600 sm:text-[13px]">
                      <p>{item.answer}</p>
                      {item.relatedHref && item.relatedLabel ? (
                        <div className="mt-2.5">
                          <Link
                            href={item.relatedHref}
                            className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline"
                          >
                            <span>{item.relatedLabel}</span>
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </Link>
                        </div>
                      ) : null}
                    </div>
                  </details>
                );
              })}
            </div>
          )}
        </section>

        {/* 3. 底部醒目工单中心与人工协助引导条 */}
        <section className="flex flex-col gap-3 rounded-2xl border border-orange-200/80 bg-gradient-to-r from-[#fff8f0] via-[#fff2e3] to-white p-4 shadow-2xs sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-5">
          <div className="min-w-0 space-y-1">
            <h2 className="text-sm font-extrabold text-slate-900 sm:text-base">
              仍未解决您的问题？提交工单获取 1 对 1 售后协助
            </h2>
            <p className="text-xs leading-5 text-slate-600">
              订单异常、卡密核查、USDT 补单或批量采购均可在「工单中心」附带订单号与截图提交，客服通常在 12 小时内回复跟进。
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link
              href="/tickets?compose=1"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#df7334] to-[#c85f22] px-4 text-xs font-bold text-white shadow-sm shadow-orange-900/15 transition hover:brightness-105"
            >
              <MessageSquarePlus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>提交售后工单</span>
            </Link>
            <Link
              href="/tickets"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-orange-200 bg-white px-4 text-xs font-bold text-slate-700 transition hover:border-orange-300 hover:bg-orange-50 hover:text-primary"
            >
              <Ticket className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <span>查看我的工单</span>
            </Link>
          </div>
        </section>
      </div>
    </PublicLayout>
  );
}
