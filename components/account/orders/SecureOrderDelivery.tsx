"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BookOpen, Check, Clipboard, Eye, EyeOff, Headphones, KeyRound, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { EsimDeliveryView } from "@/components/orders/EsimDeliveryView";
import { GiftCardDeliveryView, type GiftCardOrderSummary } from "@/components/orders/GiftCardDeliveryView";
import { isMuseBoostOrderProductName, MuseBoostStatusCard } from "@/components/orders/MuseBoostStatusCard";
import { parseEsimDeliveryBlocks } from "@/lib/orders/esim-delivery";
import { isGiftCardOrderProduct, parseGiftCardDeliveries } from "@/lib/orders/gift-card-delivery";
import { getAdminDemoDeliveriesByNo, isAdminDemoOrderNo } from "@/lib/orders/admin-demo-orders";
import { pollForPaymentDelivery } from "@/lib/orders/delivery-polling.mjs";
import { normalizeOrderStatus, normalizePaymentStatus } from "@/lib/orders/order-status";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { cn } from "@/lib/utils";

type SecureDelivery = {
  id: string;
  product_name?: string | null;
  delivery_type: string | null;
  delivery_status: string | null;
  content: string | null;
  masked_content: string | null;
  delivered_at: string | null;
  delivery_note: string | null;
};

type DeliveryResponse = {
  status?: string;
  needs_support?: boolean;
  message?: string;
  deliveries?: SecureDelivery[];
  error?: string;
};

function formatDate(value?: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

function getMatchedTutorialForProduct(productName?: string | null): { href: string; label: string } | null {
  const normalized = String(productName ?? "").toLowerCase();
  if (/api[\s-]?otp|api\s*原生|接码|fivemail/.test(normalized)) {
    return null;
  }
  if (/gemini|google\s*ai|学生认证|sheerid/.test(normalized)) {
    return /学生|sheerid|认证/.test(normalized)
      ? { href: "/tutorials?topic=google-region&guide=student-discount", label: "查看学生认证教程" }
      : { href: "/tutorials?topic=gemini", label: "查看 Gemini 使用教程" };
  }
  if (/apple\s*id|苹果\s*id|美区\s*id|日区\s*id/.test(normalized)) {
    return { href: "/tutorials?topic=apple-id", label: "查看 Apple ID 教程" };
  }
  if (/chatgpt|openai|codex|\bplus\b|\bpro\b/.test(normalized) && !/grok|gemini|claude/.test(normalized)) {
    return { href: "/tutorials?topic=chatgpt-guide", label: "查看 ChatGPT 保号教程" };
  }
  if (/giffgaff/.test(normalized)) {
    return { href: "/tutorials?topic=giffgaff", label: "查看 Giffgaff 激活教程" };
  }
  if (/haha\s*sim|haha\s*travel/.test(normalized)) {
    return { href: "/tutorials?topic=haha-sim", label: "查看 Haha SIM 教程" };
  }
  if (/one\s*nz|onenz|新西兰/.test(normalized)) {
    return { href: "/tutorials?topic=one-nz", label: "查看 One NZ 教程" };
  }
  if (/rakuten|乐天/.test(normalized)) {
    return { href: "/tutorials?topic=rakuten-mobile", label: "查看日本乐天 SIM 教程" };
  }
  if (/gmail|google|谷歌/.test(normalized)) {
    return { href: "/tutorials?topic=google-region", label: "查看 Google 改区教程" };
  }
  if (/facebook|\bfb\b|脸书/.test(normalized)) {
    return { href: "/tutorials?topic=facebook", label: "查看 Facebook 登录教程" };
  }
  if (/twitter|推特|supergrok|\bgrok\b|\bx\s*账号|\bx账号/.test(normalized)) {
    return { href: "/tutorials?topic=twitter", label: "查看 X (Twitter) 教程" };
  }
  return { href: "/tutorials?topic=required", label: "查看使用与核验指南" };
}

export function SecureOrderDelivery({
  orderNo,
  paymentStatus,
  orderStatus,
  fulfillmentStatus,
  deliveryStatus,
  deliveryType,
  fallbackProductName,
  giftCardSummary,
  compactGiftCardView = false,
  pollUntilDelivered = false,
  onDelivered,
  className,
}: {
  orderNo: string;
  paymentStatus: string | null | undefined;
  orderStatus: string | null | undefined;
  fulfillmentStatus?: string | null;
  deliveryStatus?: string | null;
  deliveryType?: string | null;
  fallbackProductName?: string | null;
  giftCardSummary?: GiftCardOrderSummary | null;
  compactGiftCardView?: boolean;
  pollUntilDelivered?: boolean;
  onDelivered?: () => void | Promise<void>;
  className?: string;
}) {
  const [deliveryResult, setDeliveryResult] = useState<{ orderNo: string; rows: SecureDelivery[] }>({ orderNo, rows: [] });
  const [loading, setLoading] = useState(false);
  const [requested, setRequested] = useState(false);
  const [error, setError] = useState(false);
  const [manualSupportMessage, setManualSupportMessage] = useState("");
  const [pollOutcome, setPollOutcome] = useState<"idle" | "polling" | "timeout" | "error" | "delivered">("idle");
  const [visibleIds, setVisibleIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const activeRequestRef = useRef<{ orderNo: string; controller: AbortController } | null>(null);
  const deliveredNotifiedRef = useRef(false);
  const onDeliveredRef = useRef(onDelivered);
  onDeliveredRef.current = onDelivered;

  const normalizedPaymentStatus = normalizePaymentStatus(paymentStatus);
  const normalizedOrderStatus = normalizeOrderStatus(orderStatus);
  const cancelled = normalizedOrderStatus === "cancelled";
  const expired = normalizedOrderStatus === "expired";
  const refunded = normalizedOrderStatus === "refunded" || normalizedPaymentStatus === "refunded";
  const canLoadPaidDelivery =
    !refunded &&
    !cancelled &&
    !expired &&
    (normalizedPaymentStatus === "paid" || normalizedPaymentStatus === "partially_refunded");
  const failed = !refunded && !cancelled && !expired && (
    normalizedOrderStatus === "failed" ||
    deliveryStatus === "failed" ||
    fulfillmentStatus === "delivery_failed"
  );
  const deliveredHint = fulfillmentStatus === "delivered"
    || normalizedOrderStatus === "delivered"
    || deliveryStatus === "delivered";
  // Never render the previous order's private content, even during the render
  // before the context-reset effect has run.
  const deliveries = deliveryResult.orderNo === orderNo ? deliveryResult.rows : [];
  const deliveredRows = deliveries.filter((delivery) => delivery.delivery_status === "delivered");
  const delivered = deliveredRows.length > 0;

  const loadDelivery = useCallback(async () => {
    if (!orderNo || !canLoadPaidDelivery) return "pending" as const;
    if (isAdminDemoOrderNo(orderNo)) {
      const demoRows = getAdminDemoDeliveriesByNo(orderNo);
      setDeliveryResult({ orderNo, rows: demoRows });
      setError(false);
      setRequested(true);
      setLoading(false);
      return demoRows.length > 0 ? ("delivered" as const) : ("pending" as const);
    }
    const active = activeRequestRef.current;
    if (active?.orderNo === orderNo && !active.controller.signal.aborted) return "pending" as const;
    active?.controller.abort();
    const request = { orderNo, controller: new AbortController() };
    activeRequestRef.current = request;
    setLoading(true);
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(orderNo)}/delivery`, { cache: "no-store", signal: request.controller.signal });
      const result = (await response.json().catch(() => null)) as DeliveryResponse | null;
      if (activeRequestRef.current !== request || request.controller.signal.aborted) return "pending" as const;
      if (!response.ok) throw new Error("DELIVERY_LOAD_FAILED");
      setDeliveryResult({ orderNo, rows: result?.deliveries ?? [] });
      setError(false);
      const hasDelivered = (result?.deliveries ?? []).some((delivery) => delivery.delivery_status === "delivered");
      if (hasDelivered) {
        setManualSupportMessage("");
        return "delivered" as const;
      }
      if (result?.status === "manual_review" || result?.needs_support) {
        setManualSupportMessage(
          result.message || "自动发货未能及时完成，请携带订单号联系在线客服或提交工单优先补发。"
        );
        return "delivered" as const;
      }
      setManualSupportMessage("");
      return "pending" as const;
    } catch {
      if (activeRequestRef.current !== request || request.controller.signal.aborted) return "pending" as const;
      setError(true);
      return "error" as const;
    } finally {
      if (activeRequestRef.current === request && !request.controller.signal.aborted) {
        setRequested(true);
        activeRequestRef.current = null;
        setLoading(false);
      }
    }
  }, [canLoadPaidDelivery, orderNo]);

  useEffect(() => {
    setDeliveryResult({ orderNo, rows: [] });
    setLoading(false);
    setError(false);
    setManualSupportMessage("");
    setRequested(false);
    setVisibleIds({});
    setPollOutcome("idle");
    deliveredNotifiedRef.current = false;
    if (canLoadPaidDelivery && !pollUntilDelivered) void loadDelivery();
    return () => {
      activeRequestRef.current?.controller.abort();
      activeRequestRef.current = null;
    };
  }, [canLoadPaidDelivery, loadDelivery, orderNo, pollUntilDelivered]);

  useEffect(() => {
    if (!delivered || deliveredNotifiedRef.current) return;
    deliveredNotifiedRef.current = true;
    void onDeliveredRef.current?.();
  }, [delivered]);

  useEffect(() => {
    if (!pollUntilDelivered || !canLoadPaidDelivery || delivered || cancelled || expired || refunded || failed) return;
    const controller = new AbortController();
    setPollOutcome("polling");
    void pollForPaymentDelivery({
      load: loadDelivery,
      signal: controller.signal,
      intervalMs: 2000,
      timeoutMs: 60000,
    }).then((result) => {
      if (controller.signal.aborted || result.kind === "cancelled") return;
      if (result.kind === "delivered" || result.kind === "timeout" || result.kind === "error") {
        setPollOutcome(result.kind);
      }
    });
    return () => {
      controller.abort();
    };
  }, [canLoadPaidDelivery, cancelled, delivered, expired, failed, loadDelivery, pollUntilDelivered, refunded]);

  async function copyContent(content: string | null, markerId?: string) {
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      toast.success("交付内容已复制");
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

  const parsedEsimItems = delivered
    ? parseEsimDeliveryBlocks(
        deliveredRows,
        deliveredRows[0]?.product_name || fallbackProductName || "国际旅行流量 eSIM"
      )
    : [];

  if (parsedEsimItems.length > 0) {
    return (
      <div data-testid="card-secret-panel" className={cn("w-full", className)}>
        <EsimDeliveryView
          summary={{
            orderNo,
            productName: deliveredRows[0]?.product_name || fallbackProductName || "国际旅行流量 eSIM",
          }}
          items={parsedEsimItems}
          compact={compactGiftCardView}
        />
      </div>
    );
  }

  const parsedGiftCards =
    delivered &&
    giftCardSummary &&
    isGiftCardOrderProduct({ productName: giftCardSummary.productName || fallbackProductName })
      ? parseGiftCardDeliveries(deliveredRows, giftCardSummary.productName || fallbackProductName || "")
      : [];

  if (parsedGiftCards.length > 0 && giftCardSummary) {
    return (
      <div data-testid="card-secret-panel" className="w-full">
        <GiftCardDeliveryView summary={giftCardSummary} cards={parsedGiftCards} compact={compactGiftCardView} />
      </div>
    );
  }

  return (
    <section
      data-testid="card-secret-panel"
      className={cn(
        "rounded-[22px] border border-[#241B15]/10 bg-gradient-to-b from-white/95 to-[#FCF8F3]/90 p-4 text-sm shadow-[0_12px_32px_-20px_rgba(36,27,21,0.2),inset_0_1px_0_rgba(255,255,255,0.95)]",
        className
      )}
    >
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#F08236] to-[#C85016] text-white shadow-[0_6px_14px_-6px_rgba(200,80,22,0.55)]">
            <KeyRound className="h-4 w-4" />
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <div className="text-[14.5px] font-bold tracking-tight text-[#1F1711]">卡密 / 交付信息</div>
            {delivered ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {deliveredRows.length > 1 ? `已交付 ${deliveredRows.length} 条` : "已安全交付"}
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {delivered && deliveredRows.length > 1 ? (
            <button
              type="button"
              onClick={() => {
                const all = deliveredRows
                  .map((r) => r.content?.trim())
                  .filter(Boolean)
                  .join("\n");
                void copyContent(all || null, "__all__");
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#241B15] px-3 text-xs font-semibold text-[#FFF9F2] shadow-xs transition hover:bg-[#3A2B21] active:scale-[0.98]"
            >
              {copiedId === "__all__" ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Clipboard className="h-3.5 w-3.5" />}
              {copiedId === "__all__" ? "已复制全部" : "复制全部"}
            </button>
          ) : null}
          {canLoadPaidDelivery && !isAdminDemoOrderNo(orderNo) ? (
            <button
              type="button"
              onClick={() => void loadDelivery()}
              disabled={loading}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#241B15]/12 bg-white/90 px-3 text-xs font-semibold text-[#3C2F25] transition hover:border-[#EA7D35]/40 hover:text-[#C45C1D] disabled:opacity-50"
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              {error ? "重新加载" : "刷新"}
            </button>
          ) : null}
        </div>
      </div>

      {refunded ? (
        <div className="rounded-lg bg-violet-50 p-3 text-violet-700">订单已完成退款，交付流程已关闭。</div>
      ) : cancelled ? (
        <div className="rounded-lg bg-slate-50 p-3 text-muted-foreground">订单已取消，不显示交付内容。</div>
      ) : expired ? (
        <div className="rounded-lg bg-slate-50 p-3 text-muted-foreground">订单已超时过期，未完成支付，无交付内容。</div>
      ) : failed ? (
        <div className="space-y-3 rounded-xl border border-amber-200/90 bg-amber-50/85 p-3.5 text-amber-900">
          <div className="space-y-1">
            <div className="text-xs font-bold text-amber-950 sm:text-sm">自动发货暂未完成（款项已安全入账）</div>
            <p className="text-xs leading-5 text-amber-800">
              当前库存暂时紧张或通道繁忙，未能即时出号。请联系在线客服优先为您补发，或申请全额退回站内余额。
            </p>
          </div>
          <div className="grid grid-cols-1 gap-2 pt-0.5 sm:grid-cols-2">
            <Button
              type="button"
              size="sm"
              onClick={() => openPublicSupport()}
              className="h-10 w-full rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-xs font-semibold text-white shadow-xs hover:from-orange-600 hover:to-orange-700"
            >
              <Headphones className="mr-1.5 h-3.5 w-3.5" />
              立即联系在线客服
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                void copyContent(`您好，订单【${orderNo}】已支付但自动发货失败，麻烦帮我核查补发或退回余额～`)
              }
              className="h-10 w-full rounded-xl border-amber-300/90 bg-white/90 text-xs font-semibold text-amber-950 hover:bg-white"
            >
              <Clipboard className="mr-1.5 h-3.5 w-3.5" />
              复制售后话术
            </Button>
          </div>
        </div>
      ) : !canLoadPaidDelivery ? (
        <div className="rounded-lg bg-slate-50 p-3 text-muted-foreground">订单支付完成后可查看交付内容。</div>
      ) : error ? (
        <div className="rounded-lg border border-red-100 bg-red-50 p-3 text-red-700">
          交付信息加载失败，请刷新后重试
        </div>
      ) : loading && !requested ? (
        <div className="flex items-center gap-2 rounded-lg bg-slate-50 p-3 text-muted-foreground">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-orange-500" />
          <span>正在读取交付信息...</span>
        </div>
      ) : delivered ? (
        <div className="space-y-3">
          {isMuseBoostOrderProductName(deliveredRows[0]?.product_name ?? fallbackProductName) ? (
            <MuseBoostStatusCard orderNo={orderNo} />
          ) : null}
          <div
            data-testid="card-secret-content"
            className={cn(
              "space-y-2.5",
              deliveredRows.length > 1
                ? "max-h-[420px] resize-y overflow-y-auto pr-1 sidebar-scroll"
                : "overflow-visible"
            )}
          >
          {deliveredRows.map((delivery, idx) => {
            const visible = Boolean(visibleIds[delivery.id]);
            const tutorialAction = getMatchedTutorialForProduct(delivery.product_name ?? fallbackProductName);
            const displayValue = visible
              ? delivery.content || delivery.masked_content || "—"
              : delivery.masked_content || "••••••••••••";
            const isMultiLineContent = displayValue.includes("\n") || displayValue.length > 120;
            const isCopied = copiedId === delivery.id;
            return (
              <div
                key={delivery.id}
                data-testid="card-secret-row"
                className="min-w-0 rounded-[18px] border border-[#241B15]/8 bg-white/95 p-3.5 shadow-[0_6px_20px_-14px_rgba(36,27,21,0.18)]"
              >
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {deliveredRows.length > 1 ? (
                        <span className="inline-flex h-5 items-center rounded-md bg-[#FAF0E4] px-1.5 font-mono text-[10.5px] font-bold text-[#B94D14]">
                          #{idx + 1}
                        </span>
                      ) : null}
                      {delivery.product_name ? (
                        <div className="truncate text-[13px] font-bold text-[#1F1711]">{delivery.product_name}</div>
                      ) : null}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#8B7869]">交付时间：{formatDate(delivery.delivered_at)}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setVisibleIds((current) => ({ ...current, [delivery.id]: !visible }))}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#241B15]/12 bg-[#FAF7F2] px-3 text-[12px] font-semibold text-[#3C2F25] transition hover:border-[#EA7D35]/40 hover:bg-white hover:text-[#C45C1D]"
                    >
                      {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      {visible ? "隐藏" : "显示"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyContent(delivery.content, delivery.id)}
                      disabled={!delivery.content}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-gradient-to-b from-[#EC7A30] to-[#CF5A19] px-3.5 text-[12px] font-semibold text-white shadow-[0_6px_14px_-6px_rgba(207,90,25,0.6)] transition hover:brightness-105 active:scale-[0.98] disabled:opacity-40"
                    >
                      {isCopied ? <Check className="h-3.5 w-3.5" /> : <Clipboard className="h-3.5 w-3.5" />}
                      {isCopied ? "已复制" : "复制"}
                    </button>
                  </div>
                </div>
                <div
                  data-testid="card-secret-value"
                  onClick={() => {
                    if (!visible) setVisibleIds((current) => ({ ...current, [delivery.id]: true }));
                  }}
                  title={visible ? undefined : "点击显示完整内容"}
                  className={cn(
                    "min-h-[48px] max-h-[50vh] overflow-y-auto whitespace-pre-wrap break-all rounded-2xl border px-3.5 py-2.5 font-mono text-[12.5px] leading-6 transition-colors sm:text-[13px]",
                    visible
                      ? "border-[#241B15]/10 bg-[#FAF6F0]/90 text-[#1F1711] select-all"
                      : "cursor-pointer border-dashed border-[#D8C5B3] bg-[#F6EFE6]/70 text-[#7A685B] hover:border-[#EA7D35]/50 hover:bg-[#FFF8F0]",
                    isMultiLineContent && "max-h-[220px] sidebar-scroll"
                  )}
                >
                  {displayValue}
                </div>
                {delivery.delivery_note || tutorialAction ? (
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    {delivery.delivery_note ? (
                      <div className="min-w-0 flex-1 text-[11.5px] leading-5 text-[#756456]">
                        {delivery.delivery_note}
                      </div>
                    ) : (
                      <span />
                    )}
                    {tutorialAction ? (
                      <Link
                        href={tutorialAction.href}
                        className="inline-flex shrink-0 items-center gap-1 rounded-full bg-orange-500/10 px-2.5 py-1 text-[11.5px] font-semibold text-[#C24D18] transition hover:bg-orange-500/18"
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                        {tutorialAction.label} →
                      </Link>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
          </div>
        </div>
      ) : manualSupportMessage ? (
        <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/90 p-4 text-amber-900">
          <div className="font-semibold">订单已确认支付，等待人工优先补发</div>
          <p className="text-xs leading-5 text-amber-800 sm:text-sm">{manualSupportMessage}</p>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button type="button" size="sm" onClick={openPublicSupport} className="rounded-xl text-xs">
              <Headphones className="mr-1.5 h-3.5 w-3.5" />
              联系在线客服
            </Button>
            <Button type="button" size="sm" variant="outline" className="rounded-xl border-amber-300 bg-white text-xs text-amber-900 hover:bg-amber-50" asChild>
              <Link href="/tickets">提交工单</Link>
            </Button>
          </div>
        </div>
      ) : ["manual", "manual_delivery"].includes(String(deliveryType ?? "")) ? (
        <div className="space-y-3 rounded-xl border border-orange-200/90 bg-gradient-to-br from-orange-50/90 via-amber-50/75 to-white p-4 text-amber-950">
          <div className="flex items-center gap-2 text-sm font-bold text-[#9a3412]">
            <Headphones className="h-4 w-4 shrink-0 text-orange-600" />
            <span>支付已完成，等待客服人工对接交付</span>
          </div>
          <p className="text-xs leading-5 text-slate-700">
            本商品为人工代办/人工发货，请携带订单号 <span className="font-mono font-semibold text-slate-900">{orderNo}</span> 联系在线客服安排优先处理。
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Button
              type="button"
              size="sm"
              onClick={openPublicSupport}
              className="h-9 w-full rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-xs font-semibold text-white hover:from-orange-600 hover:to-orange-700"
            >
              <Headphones className="mr-1.5 h-3.5 w-3.5" />
              立即联系在线客服
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void copyContent(`您好，我已支付人工发货订单【${orderNo}】，请帮我安排处理～`)}
              className="h-9 w-full rounded-xl border-orange-200/90 bg-white/90 text-xs font-semibold text-slate-800 hover:bg-white"
            >
              <Clipboard className="mr-1.5 h-3.5 w-3.5" />
              复制对接话术
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {isMuseBoostOrderProductName(fallbackProductName) ? (
            <MuseBoostStatusCard orderNo={orderNo} />
          ) : null}
          <div className="space-y-3 rounded-xl border border-slate-200/70 bg-slate-50/85 p-3.5 text-slate-600">
            <div className="flex items-center gap-2">
              {pollOutcome === "polling" ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-orange-500" />
              ) : null}
              <span>
                {pollOutcome === "timeout"
                  ? "支付成功，交付内容仍在准备中。如等待较久可点击刷新或联系在线客服。"
                  : deliveredHint
                    ? "正在同步交付内容……"
                    : ["manual", "manual_delivery"].includes(String(deliveryType ?? ""))
                      ? "支付已完成，等待人工交付。"
                      : "支付成功，正在自动提取交付内容（通常几秒内自动显示，无需手动刷新）……"}
              </span>
            </div>
            {pollOutcome === "timeout" ? (
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" asChild>
                  <Link href="/account/orders">查看我的订单</Link>
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={openPublicSupport}>
                  <Headphones className="mr-1.5 h-3.5 w-3.5" />
                  联系在线客服
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}
