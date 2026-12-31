"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clipboard,
  ClipboardList,
  Clock3,
  Copy,
  CreditCard,
  ExternalLink,
  GraduationCap,
  Headphones,
  Home,
  KeyRound,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Truck,
} from "lucide-react";
import { toast } from "sonner";

import PublicLayout from "@/components/layout/PublicLayout";
import { StorefrontScrollFadePanel } from "@/components/layout/StorefrontScrollFadePanel";
import { SecureOrderDelivery } from "@/components/account/orders/SecureOrderDelivery";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { notifyAccountBalanceUpdated } from "@/lib/account/balance-events";
import { getOrderErrorMessage } from "@/lib/orders/order-queries";
import { formatCustomerVisibleOrderNote } from "@/lib/orders/order-note-display.mjs";
import { buildOrderSuccessGuide, type OrderSuccessGuideTile } from "@/lib/orders/order-success-guide.mjs";
import { normalizeOrderItemDeliveryType } from "@/lib/orders/order-fulfillment-status";
import {
  getOrderStatusLabel,
  getPaymentStatusLabel,
  normalizeOrderStatus,
  normalizePaymentStatus,
  ORDER_STATUS_STYLES,
  PAYMENT_STATUS_STYLES,
} from "@/lib/orders/order-status";
import type { OrderRecord } from "@/lib/orders/order-types";
import { OrderAddonsSummaryCard } from "@/components/orders/OrderAddonsSummaryCard";
import { WhiteLabelReceiptButton } from "@/components/orders/WhiteLabelReceiptModal";
import { extractFaceValueParts, isGiftCardOrderProduct } from "@/lib/orders/gift-card-delivery";
import { formatOrderPaymentMethodLabel } from "@/lib/orders/payment-method-label";
import { parseOrderShippingInfo } from "@/lib/orders/shipping-info";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { cn } from "@/lib/utils";

function formatSingleOrderItemDisplayName(
  item: { product_name?: string | null; sku_title?: string | null; product_slug?: string | null } | null | undefined
): string {
  if (!item) return "订单商品";
  const rawName = String(item.product_name ?? "").trim();
  const rawSku = String(item.sku_title ?? "").trim();
  const isGenericApiOtp =
    item.product_slug === "api-otp-gmail-service" || rawName === "API 原生 Gmail 接码邮箱";
  if (isGenericApiOtp && rawSku) {
    const cleanSku = rawSku.replace(/\s*\(g_api_[^)]+\)\s*$/i, "").trim();
    if (cleanSku) {
      if (!rawName || rawName === "API 原生 Gmail 接码邮箱") {
        return `${cleanSku} · API 接码邮箱`;
      }
      if (!rawName.includes(cleanSku)) {
        return `${cleanSku} · ${rawName}`;
      }
    }
  }
  return rawName || rawSku || "订单商品";
}

function formatOrderDisplayProductName(
  items: Array<{ product_name?: string | null; sku_title?: string | null; product_slug?: string | null; quantity?: number | null }> | null | undefined
): string {
  if (!Array.isArray(items) || items.length === 0) return "订单商品";
  if (items.length === 1) return formatSingleOrderItemDisplayName(items[0]);
  return items
    .map((it) => {
      const label = formatSingleOrderItemDisplayName(it).replace(/\s*·\s*API\s*接码邮箱$/i, "").trim();
      const qty = Math.max(1, Number(it.quantity ?? 1) || 1);
      return `${label} ×${qty}`;
    })
    .join("、");
}

function formatMoney(value: number | string | null | undefined) {
  return `¥${Number(value ?? 0).toFixed(2)}`;
}

function getDeliveryLabel(deliveryType: string | null | undefined) {
  if (deliveryType === "automatic") return "自动发货";
  if (deliveryType === "shipping") return "物流发货";
  if (deliveryType === "card") return "卡密交付";
  if (deliveryType === "account") return "账号交付";
  return "人工发货";
}

function formatDate(value: string | null | undefined) {
  if (!value) return "未记录";
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

function formatShippingAddress(order: OrderRecord) {
  const value = order.shipping_address;
  const region = value && typeof value.region === "string" ? value.region : "";
  const address = value && typeof value.address === "string" ? value.address : "";
  const recipient = value && typeof value.recipient === "string" ? value.recipient : order.customer_name ?? "";
  const phone = value && typeof value.phone === "string" ? value.phone : order.customer_phone ?? "";
  return [recipient, phone, region, address].filter(Boolean).join(" ") || "未填写";
}

function TileIcon({ icon }: { icon: OrderSuccessGuideTile["icon"] }) {
  switch (icon) {
    case "rocket":
      return <Rocket className="h-4 w-4 text-indigo-600" />;
    case "book":
      return <BookOpen className="h-4 w-4 text-orange-600" />;
    case "graduation":
      return <GraduationCap className="h-4 w-4 text-orange-600" />;
    case "support":
      return <Headphones className="h-4 w-4 text-orange-600" />;
    case "copy":
      return <Copy className="h-4 w-4 text-orange-600" />;
    case "orders":
      return <ClipboardList className="h-4 w-4 text-slate-700" />;
    case "guide":
      return <BookOpen className="h-4 w-4 text-indigo-600" />;
    case "shield":
      return <ShieldCheck className="h-4 w-4 text-emerald-600" />;
    case "key":
      return <KeyRound className="h-4 w-4 text-amber-600" />;
    default:
      return <BookOpen className="h-4 w-4 text-orange-600" />;
  }
}

export default function OrderSuccessPage() {
  return (
    <Suspense fallback={<div role="status" className="px-5 py-8 text-center text-sm text-muted-foreground">订单页面加载中...</div>}>
      <OrderSuccessPageContent />
    </Suspense>
  );
}

const PENDING_PAYMENT_POLL_DELAYS_MS = [
  3000, 3000, 3000,
  5000, 5000, 5000,
  8000, 8000, 8000,
  12000, 12000, 12000,
] as const;

function OrderSuccessPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const orderNo = searchParams.get("order_no") || searchParams.get("orderNo") || searchParams.get("order") || "";
  const stayOnSuccessPage = searchParams.get("stay") === "1";
  const [order, setOrder] = useState<OrderRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pendingPollExhausted, setPendingPollExhausted] = useState(false);
  const [authRequiredForOrder, setAuthRequiredForOrder] = useState(false);
  const [error, setError] = useState("");
  const pendingPollTimerRef = useRef<number | null>(null);
  const pendingPollInFlightRef = useRef(false);

  const loadOrder = useCallback(async (options?: { silent?: boolean }) => {
    const silent = options?.silent === true;
    if (!orderNo) {
      if (!silent) {
        setError("缺少订单编号");
        setLoading(false);
      }
      return;
    }

    if (!silent) {
      setLoading(true);
      setError("");
      setAuthRequiredForOrder(false);
    }

    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(orderNo)}`, { cache: "no-store" });
      const result = (await response.json().catch(() => null)) as
        | { order?: OrderRecord; error?: string }
        | null;

      if (response.status === 401) {
        if (!silent) {
          setAuthRequiredForOrder(true);
        }
        return;
      }

      if (!response.ok) {
        throw new Error(result?.error ?? "订单读取失败");
      }

      setOrder(result?.order ?? null);
    } catch (loadError) {
      if (!silent) {
        setError(getOrderErrorMessage(loadError, "订单读取失败"));
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [orderNo, router]);

  useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  const orderItems = order?.order_items ?? [];
  const firstItem = orderItems[0] ?? null;
  const productName = formatOrderDisplayProductName(orderItems);
  const productSlug = firstItem?.product_slug ?? null;
  const firstSnapshot =
    firstItem?.product_snapshot && typeof firstItem.product_snapshot === "object"
      ? (firstItem.product_snapshot as Record<string, unknown>)
      : null;
  const firstSupplierBinding =
    firstSnapshot?.supplier_binding && typeof firstSnapshot.supplier_binding === "object"
      ? (firstSnapshot.supplier_binding as Record<string, unknown>)
      : null;
  const isApiOtpOrder = Boolean(
    productSlug === "api-otp-gmail-service" ||
      String(firstSnapshot?.slug ?? "") === "api-otp-gmail-service" ||
      String(firstSupplierBinding?.supplier ?? "").trim() === "fivemail"
  );
  const isTempPhoneOrder = Boolean(
    productSlug === "temp-phone-5sim-service" ||
      productSlug === "global-sms-verification" ||
      String(firstSnapshot?.slug ?? "") === "temp-phone-5sim-service" ||
      String(firstSnapshot?.slug ?? "") === "global-sms-verification" ||
      String(firstSupplierBinding?.supplier ?? "").trim() === "fivesim"
  );
  const apiOtpWorkbenchHref = order?.order_no
    ? `/api-otp?tab=workbench&order=${encodeURIComponent(order.order_no)}`
    : "/api-otp?tab=workbench";
  const tempPhoneWorkbenchHref = order?.order_no
    ? `/temp-phone?tab=workbench&order=${encodeURIComponent(order.order_no)}`
    : "/temp-phone?tab=workbench";
  const quantity =
    orderItems.length > 0
      ? orderItems.reduce((sum, item) => sum + Math.max(1, Number(item.quantity ?? 1) || 1), 0)
      : 1;
  const refundedAmount = Number(order?.refunded_amount ?? 0);
  const isPartialRefunded = order?.refund_status === "partial" && refundedAmount > 0;
  const orderStatus = normalizeOrderStatus(order?.status);
  const paymentStatus = normalizePaymentStatus(order?.payment_status);
  const rawDeliveryType = order?.delivery_type ?? firstItem?.delivery_type ?? null;
  const isShippingOrder = normalizeOrderItemDeliveryType(rawDeliveryType) === "physical";
  const isManualOrder = !isShippingOrder && String(rawDeliveryType ?? "").toLowerCase() === "manual";
  const visibleCustomerNote = formatCustomerVisibleOrderNote(order?.customer_note);
  const isPaid = paymentStatus === "paid" || paymentStatus === "partially_refunded";
  const isClosedAbnormal = ["cancelled", "expired", "failed", "refunded"].includes(orderStatus);
  const isPendingPayment = Boolean(order && !isPaid && !isClosedAbnormal);
  const orderPayHref = order?.order_no ? `/payment?order=${encodeURIComponent(order.order_no)}` : "/account/orders";
  const isDeliveryFailed = Boolean(
    isPaid &&
      !isClosedAbnormal &&
      !isManualOrder &&
      !isShippingOrder &&
      (order?.fulfillment_status === "delivery_failed" ||
        firstItem?.delivery_status === "failed" ||
        order?.order_deliveries?.some((d) => d.delivery_status === "failed"))
  );
  const shouldRedirectToApiOtpWorkbench = Boolean(
    order?.order_no && isApiOtpOrder && isPaid && !isClosedAbnormal && !isDeliveryFailed && !stayOnSuccessPage
  );
  const shouldRedirectToTempPhoneWorkbench = Boolean(
    order?.order_no && isTempPhoneOrder && isPaid && !isClosedAbnormal && !isDeliveryFailed && !stayOnSuccessPage
  );

  const refundedBalanceNotifiedRef = useRef("");
  useEffect(() => {
    if (!order?.order_no) return;
    if (orderStatus !== "refunded") return;
    if (refundedBalanceNotifiedRef.current === order.order_no) return;
    refundedBalanceNotifiedRef.current = order.order_no;
    notifyAccountBalanceUpdated();
  }, [order?.order_no, orderStatus]);

  useEffect(() => {
    if (!order?.order_no) return;
    if (shouldRedirectToTempPhoneWorkbench) {
      router.replace(`/temp-phone?tab=workbench&order=${encodeURIComponent(order.order_no)}`);
      return;
    }
    if (shouldRedirectToApiOtpWorkbench) {
      router.replace(`/api-otp?tab=workbench&order=${encodeURIComponent(order.order_no)}`);
    }
  }, [order?.order_no, router, shouldRedirectToApiOtpWorkbench, shouldRedirectToTempPhoneWorkbench]);

  const handleDelivered = useCallback(() => {
    if (orderStatus === "delivered" || orderStatus === "completed") return;
    void loadOrder({ silent: true });
  }, [loadOrder, orderStatus]);

  const handleManualRefresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await loadOrder({ silent: true });
      toast.success("已刷新最新订单状态");
    } finally {
      setRefreshing(false);
    }
  }, [loadOrder, refreshing]);

  useEffect(() => {
    if (!order?.order_no || !isPendingPayment) {
      setPendingPollExhausted(false);
      if (pendingPollTimerRef.current !== null) {
        window.clearTimeout(pendingPollTimerRef.current);
        pendingPollTimerRef.current = null;
      }
      return;
    }

    let stopped = false;
    let attempt = 0;
    setPendingPollExhausted(false);

    const clearPendingTimer = () => {
      if (pendingPollTimerRef.current !== null) {
        window.clearTimeout(pendingPollTimerRef.current);
        pendingPollTimerRef.current = null;
      }
    };

    const scheduleNext = () => {
      if (stopped) return;
      clearPendingTimer();
      if (attempt >= PENDING_PAYMENT_POLL_DELAYS_MS.length) {
        setPendingPollExhausted(true);
        return;
      }
      if (document.hidden) return;
      const delay = PENDING_PAYMENT_POLL_DELAYS_MS[attempt];
      pendingPollTimerRef.current = window.setTimeout(() => {
        void runPoll();
      }, delay);
    };

    const runPoll = async () => {
      if (stopped || document.hidden || pendingPollInFlightRef.current) return;
      if (attempt >= PENDING_PAYMENT_POLL_DELAYS_MS.length) {
        setPendingPollExhausted(true);
        return;
      }
      attempt += 1;
      pendingPollInFlightRef.current = true;
      try {
        await loadOrder({ silent: true });
      } finally {
        pendingPollInFlightRef.current = false;
      }
      if (!stopped) {
        scheduleNext();
      }
    };

    const handleVisibilityChange = () => {
      if (stopped) return;
      if (document.hidden) {
        clearPendingTimer();
      } else {
        scheduleNext();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    scheduleNext();

    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      clearPendingTimer();
    };
  }, [isPendingPayment, loadOrder, order?.order_no]);

  const guide = buildOrderSuccessGuide({
    orderNo: order?.order_no ?? orderNo,
    productName,
    productSlug,
    deliveryType: rawDeliveryType,
    isShippingOrder,
  });

  const headline =
    orderStatus === "refunded"
      ? (isApiOtpOrder || isTempPhoneOrder)
        ? "当前暂时缺货 · 已自动退回余额"
        : "订单已退款"
      : orderStatus === "cancelled"
        ? "订单已取消"
        : orderStatus === "expired"
          ? "订单已过期"
          : orderStatus === "failed"
            ? "订单处理异常"
            : isPaid
              ? isDeliveryFailed
                ? "支付成功 · 自动发货暂未完成"
                : isManualOrder
                  ? guide.title
                  : isShippingOrder
                    ? guide.title
                    : orderStatus === "delivered" || orderStatus === "completed"
                      ? "支付成功，商品已发货"
                      : "支付成功"
              : "订单待支付";

  const subheadline =
    orderStatus === "refunded"
      ? (isApiOtpOrder || isTempPhoneOrder)
        ? `当前暂时缺货，实付金额 ${formatMoney(refundedAmount > 0 ? refundedAmount : order?.total_amount)} 已自动全额退回您的站内余额，请返回重新选择其他有货通道。`
        : "该订单已完成退款处理，如需帮助请联系在线客服。"
      : orderStatus === "cancelled" || orderStatus === "expired"
        ? "该订单未在有效期内完成支付，已自动关闭；如需购买请返回重新下单。"
        : orderStatus === "failed"
          ? "该订单支付或履约遇到异常，请携带订单编号联系在线客服核查。"
          : isPaid
            ? isDeliveryFailed
              ? "款项已安全入账，但当前号码库存紧张或通道繁忙未能自动出号。请联系在线客服优先补发，或申请全额退回站内余额。"
              : guide.subtitle
            : "订单尚未完成支付，请点击下方「前往支付」完成付款；如已完成付款，系统将自动同步结果，也可点击手动刷新状态。";

  async function copyOrderNo() {
    if (!order?.order_no) return;
    try {
      await navigator.clipboard.writeText(order.order_no);
      toast.success("订单编号已复制");
    } catch {
      toast.error("复制失败，请手动复制");
    }
  }

  async function copyManualScript() {
    if (!guide.manualScript) return;
    try {
      await navigator.clipboard.writeText(guide.manualScript);
      toast.success("客服对接话术已复制，直接粘贴发给在线客服即可");
    } catch {
      toast.error("复制失败，请手动复制订单编号");
    }
  }

  function renderTile(tile: OrderSuccessGuideTile) {
    const baseClass =
      "group flex flex-col gap-1 rounded-2xl border border-white/85 bg-white/70 p-3.5 text-left shadow-xs backdrop-blur-md transition-all hover:-translate-y-0.5 hover:border-orange-200 hover:bg-white/95";
    const inner = (
      <>
        <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-900 sm:text-[13px]">
          <span className="inline-flex items-center gap-1.5">
            <TileIcon icon={tile.icon} />
            <span>{tile.title}</span>
          </span>
          {tile.kind === "external" ? <ExternalLink className="h-3.5 w-3.5 text-slate-400 group-hover:text-orange-600" /> : null}
        </div>
        <div className="text-[11.5px] leading-4 text-slate-500">{tile.sub}</div>
      </>
    );

    if (tile.kind === "external") {
      return (
        <a key={tile.title} href={tile.href} target="_blank" rel="noreferrer" className={baseClass}>
          {inner}
        </a>
      );
    }
    if (tile.kind === "internal") {
      return (
        <Link key={tile.title} href={tile.href} className={baseClass}>
          {inner}
        </Link>
      );
    }
    if (tile.kind === "copy_script") {
      return (
        <button key={tile.title} type="button" onClick={() => void copyManualScript()} className={baseClass}>
          {inner}
        </button>
      );
    }
    return (
      <button key={tile.title} type="button" onClick={() => openPublicSupport()} className={baseClass}>
        {inner}
      </button>
    );
  }

  return (
    <PublicLayout
      viewportLocked
      mobileNavigationUntilLg
      contentClassName="p-0 max-w-none flex flex-col min-h-0"
    >
      <StorefrontScrollFadePanel
        className="lg:[scrollbar-gutter:stable_both-edges]"
        innerClassName="min-h-full max-w-[1040px] py-4 pb-6 lg:flex lg:h-full lg:items-stretch lg:py-0"
      >
        {loading || shouldRedirectToApiOtpWorkbench || shouldRedirectToTempPhoneWorkbench ? (
          <div className="mx-auto my-auto w-full max-w-2xl rounded-[26px] border border-white/80 bg-white/65 p-5 text-center text-sm text-muted-foreground shadow-[0_22px_54px_-24px_rgba(133,82,43,0.2)] backdrop-blur-lg sm:p-8">
            {shouldRedirectToTempPhoneWorkbench
              ? "支付成功！正在自动跳转全球接码工作台并同步专属号码..."
              : shouldRedirectToApiOtpWorkbench
                ? "支付成功！正在自动跳转 API 批量接码工作台并导入发货内容..."
                : "正在读取订单..."}
          </div>
        ) : authRequiredForOrder ? (
          <div
            data-testid="order-success-guest-auth-card"
            className="mx-auto my-auto w-full max-w-xl space-y-5 rounded-[28px] border border-orange-200/80 bg-white/85 p-4 text-center shadow-[0_22px_54px_-24px_rgba(133,82,43,0.22)] backdrop-blur-lg sm:p-8"
          >
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-100 text-primary">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div className="space-y-2">
              <h1 className="text-lg font-extrabold text-slate-900">
                验证身份后查看订单 {orderNo}
              </h1>
              <p className="text-sm leading-6 text-slate-600">
                如果您刚刚在支付宝或微信 App 中完成付款，由于跨应用切换未携带原浏览器凭证，<strong>订单并未丢失</strong>。您可以免登录使用下单邮箱验证查单，或直接查看发货邮件。
              </p>
            </div>
            <div className="flex flex-col gap-2.5 sm:flex-row sm:justify-center">
              <Button asChild className="h-11 rounded-full px-6 text-sm font-bold">
                <Link href={`/account/orders?orderNo=${encodeURIComponent(orderNo)}`}>
                  免登录邮箱验证码查单
                </Link>
              </Button>
              <Button asChild variant="outline" className="h-11 rounded-full px-5 text-sm font-semibold">
                <Link href={`/login?redirect=${encodeURIComponent(`/order-success?order_no=${orderNo}`)}`}>
                  已注册账号登录查看
                </Link>
              </Button>
            </div>
            <p className="text-xs text-slate-500">
              已发货的卡密与收据会同步发送至您的下单邮箱，请留意收件箱或垃圾邮件箱。
            </p>
          </div>
        ) : error ? (
          <div className="mx-auto my-auto w-full max-w-2xl space-y-4 rounded-[26px] border border-red-200/80 bg-white/75 p-4 text-center text-sm text-red-700 shadow-[0_22px_54px_-24px_rgba(133,82,43,0.2)] backdrop-blur-lg sm:p-6">
            <div>{error}</div>
            <div className="flex items-center justify-center gap-3">
              <Button type="button" variant="outline" size="sm" onClick={() => void loadOrder()}>
                <RefreshCw className="mr-2 h-4 w-4" />
                重新加载
              </Button>
              <Button asChild size="sm">
                <Link href="/account/orders">订单查询</Link>
              </Button>
            </div>
          </div>
        ) : !order ? (
          <div className="mx-auto my-auto w-full max-w-2xl space-y-4 rounded-[26px] border border-white/80 bg-white/65 p-5 text-center text-sm text-muted-foreground shadow-[0_22px_54px_-24px_rgba(133,82,43,0.2)] backdrop-blur-lg sm:p-8">
            <div>订单不存在或无权限查看。</div>
            <div className="flex items-center justify-center gap-3">
              <Button variant="outline" asChild>
                <Link href="/account/orders">订单查询</Link>
              </Button>
              <Button asChild>
                <Link href="/">返回商城</Link>
              </Button>
            </div>
          </div>
        ) : (
          /* 统一液态玻璃外壳：桌面端 lg+ 严格对齐左侧栏高度（不超出），左侧独立滚动翻页、右侧始终垂直居中；移动端 <lg 居中步进交付单 */
          <div className="my-auto w-full overflow-hidden rounded-[28px] border border-white/80 bg-white/60 shadow-[0_24px_60px_-24px_rgba(133,82,43,0.24)] ring-1 ring-inset ring-white/75 backdrop-blur-lg lg:my-0 lg:grid lg:h-full lg:max-h-full lg:grid-cols-[minmax(0,1.18fr)_minmax(320px,0.95fr)]">
            {/* 左栏（桌面端独立滚动交付区 / 移动端第 1 步） */}
            <div className="sidebar-scroll flex flex-col justify-between gap-5 bg-white/62 px-5 py-6 sm:px-7 lg:h-full lg:overflow-y-auto lg:px-8 lg:py-7">
              <div className="space-y-5">
                {/* 成功状态头（移动端双层全宽防挤压，桌面端极简清爽） */}
                <div
                  className={cn(
                    "space-y-2.5 rounded-2xl border p-4 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0",
                    isClosedAbnormal || isDeliveryFailed || isPendingPayment
                      ? "border-amber-200/80 bg-amber-50/75"
                      : isManualOrder && isPaid
                        ? "border-orange-200/80 bg-gradient-to-r from-orange-50/85 via-amber-50/60 to-white/60"
                        : "border-emerald-200/80 bg-gradient-to-r from-emerald-50/85 via-white/70 to-white/60"
                  )}
                >
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className={cn(
                          "flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl shadow-xs sm:h-11 sm:w-11",
                          isClosedAbnormal
                            ? "bg-amber-100 text-amber-700"
                            : isPendingPayment
                              ? "bg-gradient-to-br from-amber-500 to-orange-500 text-white"
                              : isDeliveryFailed
                                ? "bg-gradient-to-br from-amber-500 to-orange-500 text-white"
                                : isManualOrder && isPaid
                                  ? "bg-gradient-to-br from-orange-500 to-amber-500 text-white"
                                  : "bg-gradient-to-br from-emerald-500 to-teal-600 text-white"
                        )}
                      >
                        {isPendingPayment ? (
                          <Clock3 className="h-5 w-5" />
                        ) : isDeliveryFailed ? (
                          <AlertTriangle className="h-5 w-5" />
                        ) : isManualOrder && isPaid ? (
                          <Headphones className="h-5 w-5" />
                        ) : isShippingOrder && isPaid ? (
                          <Truck className="h-5 w-5" />
                        ) : (
                          <CheckCircle2 className="h-5 w-5" />
                        )}
                      </div>
                      <h1 className="min-w-0 text-base font-extrabold leading-snug tracking-tight text-slate-900 sm:text-xl">
                        {headline}
                      </h1>
                    </div>
                    <Badge
                      variant="outline"
                      className={cn(
                        "shrink-0 whitespace-nowrap text-xs font-bold",
                        isDeliveryFailed
                          ? "border-amber-200 bg-amber-50 text-amber-800"
                          : isManualOrder && isPaid && !isClosedAbnormal
                            ? "border-amber-200 bg-amber-50 text-amber-800"
                            : ORDER_STATUS_STYLES[orderStatus]
                      )}
                    >
                      {isDeliveryFailed
                        ? "待客服补发"
                        : isManualOrder && isPaid && !isClosedAbnormal
                          ? "待客服交付"
                          : getOrderStatusLabel(order.status)}
                    </Badge>
                  </div>
                  <p className="text-xs leading-5 text-slate-600 sm:text-[13px]">
                    {subheadline}
                  </p>
                </div>

                {/* 移动端方案 B 第 1 步标签 */}
                {isPaid && !isClosedAbnormal ? (
                  <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900 lg:hidden">
                    <span className="rounded-full bg-slate-900 px-2.5 py-0.5 text-[11px] font-bold text-white">第 1 步</span>
                    <span>{isManualOrder ? "携带订单号联系在线客服" : isShippingOrder ? "核对收货与物流信息" : "复制您的专属卡密 / 兑换码"}</span>
                  </div>
                ) : null}

                {/* 全额缺货自动退回余额确认卡片 */}
                {orderStatus === "refunded" && (isApiOtpOrder || isTempPhoneOrder) ? (
                  <div className="space-y-2.5 rounded-2xl border border-amber-200/90 bg-amber-50/85 p-4 text-xs leading-5 text-amber-950 shadow-xs backdrop-blur-md">
                    <div className="flex items-center gap-2 text-sm font-extrabold text-amber-950">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                      <span>{`已自动全额退回站内余额 ${formatMoney(refundedAmount > 0 ? refundedAmount : order.total_amount)}`}</span>
                    </div>
                    <p className="text-amber-900/90">
                      本单对应通道当前暂时缺货，系统未扣减任何费用并已秒退至您的站内余额，不会重复自动补发；您可直接返回接码专区选购其他有货通道。
                    </p>
                  </div>
                ) : null}

                {/* 批量单部分出号 + 缺货差价自动退余额提示 */}
                {isPaid && !isClosedAbnormal && isPartialRefunded ? (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200/90 bg-amber-50/85 px-4 py-3 text-xs leading-6 text-amber-950 shadow-xs backdrop-blur-md">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <span>
                      部分通道库存不足：未出号差价 <strong>{formatMoney(refundedAmount)}</strong> 已自动退回您的站内余额，下方为已成功出号的邮箱内容。
                    </span>
                  </div>
                ) : null}

                {/* 待支付操作卡：提供前往支付入口与手动刷新状态，避免误导为已成功 */}
                {isPendingPayment ? (
                  <div
                    data-testid="order-success-pending-payment-card"
                    className="space-y-3 rounded-2xl border border-amber-200/90 bg-gradient-to-br from-amber-50/90 via-orange-50/65 to-white/85 p-4 shadow-xs backdrop-blur-md sm:p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-sm font-extrabold text-amber-950">
                        <Clock3 className="h-4 w-4 text-amber-600" />
                        <span>等待完成支付</span>
                      </div>
                      <span className="text-[11px] font-medium text-amber-800/90">
                        {pendingPollExhausted
                          ? "自动同步已暂停，请手动刷新"
                          : "正在自动同步支付结果…"}
                      </span>
                    </div>
                    <p className="text-xs leading-5 text-slate-700">
                      本单尚未收到支付确认。若您还未付款请点击「前往支付」；若已付款，请稍候片刻或点击「手动刷新状态」更新。
                    </p>
                    <div className="grid grid-cols-1 gap-2 pt-0.5 sm:grid-cols-2">
                      <Button
                        asChild
                        data-testid="order-success-go-pay-btn"
                        className="h-10 w-full rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-xs font-bold text-white shadow-sm hover:from-orange-600 hover:to-orange-700"
                      >
                        <Link href={orderPayHref}>
                          <CreditCard className="mr-1.5 h-4 w-4" />
                          前往支付
                        </Link>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        data-testid="order-success-manual-refresh-btn"
                        disabled={refreshing}
                        onClick={() => void handleManualRefresh()}
                        className="h-10 w-full rounded-xl border-amber-200/90 bg-white/90 text-xs font-semibold text-slate-800 hover:bg-white"
                      >
                        <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", refreshing && "animate-spin")} />
                        {refreshing ? "正在刷新..." : "手动刷新状态"}
                      </Button>
                    </div>
                  </div>
                ) : null}

                {/* 核心交付区（单一挂载，杜绝重复请求） */}
                {isPaid && !isClosedAbnormal ? (
                  isManualOrder ? (
                    <div className="space-y-3 rounded-2xl border border-orange-200/90 bg-gradient-to-br from-orange-50/90 via-amber-50/75 to-white/80 p-4 shadow-xs backdrop-blur-md sm:p-5">
                      <div className="flex items-center gap-2 text-sm font-extrabold text-[#9a3412]">
                        <Headphones className="h-4 w-4 text-orange-600" />
                        <span>下一步：联系在线客服安排人工发货</span>
                      </div>
                      <p className="text-xs leading-5 text-slate-700">
                        已为您准备好含订单号的对接话术，复制后点击下方按钮发送给在线客服即可优先安排处理：
                      </p>
                      <div className="rounded-xl border border-orange-200/75 bg-white/90 px-3.5 py-2.5 text-xs leading-5 text-slate-800 select-text">
                        {guide.manualScript}
                      </div>
                      <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                        <Button
                          type="button"
                          onClick={() => openPublicSupport()}
                          className="h-10 w-full rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-xs font-bold text-white shadow-sm hover:from-orange-600 hover:to-orange-700"
                        >
                          <Headphones className="mr-1.5 h-4 w-4" />
                          立即联系在线客服
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => void copyManualScript()}
                          className="h-10 w-full rounded-xl border-orange-200/90 bg-white/85 text-xs font-semibold text-slate-800 hover:bg-white"
                        >
                          <Copy className="mr-1.5 h-3.5 w-3.5" />
                          复制对接话术
                        </Button>
                      </div>
                    </div>
                  ) : isShippingOrder ? (
                    (() => {
                      const shipping = parseOrderShippingInfo(order);
                      return (
                        <div className="space-y-3 rounded-2xl border border-emerald-200/85 bg-gradient-to-br from-emerald-50/75 via-white/85 to-white p-4 shadow-xs backdrop-blur-md">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                              <Truck className="h-4 w-4 text-emerald-600" />
                              <span>物流配送与快递单号</span>
                            </div>
                            <Badge
                              variant="outline"
                              className={
                                shipping.trackingNo
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                  : "border-amber-200 bg-amber-50 text-amber-700"
                              }
                            >
                              {shipping.trackingNo ? "已发货" : "仓库备货中"}
                            </Badge>
                          </div>
                          {shipping.trackingNo ? (
                            <div className="space-y-2.5">
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200/70 bg-white/95 px-3.5 py-2.5">
                                <div className="min-w-0">
                                  <div className="text-[11px] text-slate-500">{shipping.carrier || "快递配送"}</div>
                                  <div className="font-mono text-sm font-bold tracking-wide text-slate-950">{shipping.trackingNo}</div>
                                </div>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-8 rounded-lg border-emerald-200 bg-emerald-50/60 text-xs font-semibold text-emerald-800 hover:bg-emerald-100/70"
                                  onClick={async () => {
                                    try {
                                      await navigator.clipboard.writeText(shipping.trackingNo);
                                      toast.success("快递单号已复制");
                                    } catch {
                                      toast.error("复制失败，请手动复制");
                                    }
                                  }}
                                >
                                  <Copy className="mr-1.5 h-3.5 w-3.5" />
                                  复制单号
                                </Button>
                              </div>
                              {shipping.shippingNote?.trim() ? (
                                <p className="text-xs leading-5 text-slate-600">商家备注：{shipping.shippingNote.trim()}</p>
                              ) : null}
                            </div>
                          ) : (
                            <p className="text-xs leading-5 text-slate-600">
                              订单已支付，仓库正在打包备货；快递发出后单号将实时同步显示在此页面，并发送邮件通知。
                            </p>
                          )}
                        </div>
                      );
                    })()
                  ) : (
                    <SecureOrderDelivery
                      orderNo={order.order_no}
                      paymentStatus={order.payment_status}
                      orderStatus={order.status}
                      fulfillmentStatus={order.fulfillment_status}
                      deliveryStatus={firstItem?.delivery_status ?? order.order_deliveries?.[0]?.delivery_status ?? null}
                      deliveryType={rawDeliveryType}
                      fallbackProductName={productName}
                      compactGiftCardView
                      giftCardSummary={
                        isGiftCardOrderProduct({
                          productName,
                          productSlug: firstItem?.product_slug,
                          skuTitle: firstItem?.sku_title,
                        })
                          ? (() => {
                              const face = extractFaceValueParts(
                                `${productName} ${firstItem?.sku_title ?? ""}`,
                                Number(firstItem?.unit_price ?? order.total_amount)
                              );
                              return {
                                orderNo: order.order_no,
                                customerEmail: order.customer_email || "未填写",
                                paymentMethodLabel: formatOrderPaymentMethodLabel(order.payment_method),
                                purchasedAtLabel: formatDate(order.paid_at ?? order.created_at),
                                productName,
                                quantity: Math.max(1, Number(firstItem?.quantity ?? 1) || 1),
                                unitFaceValueLabel: face.currency
                                  ? `${face.amount} ${face.currency} 面值`
                                  : face.amount,
                                totalAmountLabel: formatMoney(order.total_amount),
                              };
                            })()
                          : null
                      }
                      pollUntilDelivered
                      onDelivered={handleDelivered}
                      className="rounded-2xl border-white/85 bg-white/80 text-left shadow-xs backdrop-blur-md"
                    />
                  )
                ) : null}

                {/* 醒目防踩坑/人工提示条 */}
                {isPaid && !isClosedAbnormal && guide.warningText ? (
                  <div
                    className={cn(
                      "flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-xs leading-6",
                      isManualOrder
                        ? "border-amber-200/90 bg-amber-50/80 text-amber-900"
                        : "border-red-200/90 bg-red-50/80 text-red-800"
                    )}
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{guide.warningText}</span>
                  </div>
                ) : null}

                {/* 精简液态玻璃订单摘要卡 */}
                <div className="space-y-2.5 rounded-2xl border border-white/85 bg-white/65 p-4 text-left text-xs shadow-xs backdrop-blur-md sm:text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-4">
                    <span className="shrink-0 text-muted-foreground">订单编号</span>
                    <button
                      type="button"
                      onClick={() => void copyOrderNo()}
                      className="inline-flex min-w-0 items-center gap-1.5 rounded-lg px-2 py-0.5 font-mono font-semibold text-foreground transition-colors hover:bg-orange-50/80"
                    >
                      <span className="truncate">{order.order_no}</span>
                      <Clipboard className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    </button>
                  </div>
                  <InfoRow label="商品名称" value={productName} />
                  <InfoRow label="购买数量" value={`${quantity} 件`} />
                  <InfoRow label="实付金额" value={formatMoney(order.total_amount)} primary />
                  <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-4">
                    <span className="text-muted-foreground">支付状态</span>
                    <Badge variant="outline" className={cn("text-xs", PAYMENT_STATUS_STYLES[paymentStatus])}>
                      {getPaymentStatusLabel(order.payment_status)}
                    </Badge>
                  </div>
                  <InfoRow label="交付方式" value={getDeliveryLabel(rawDeliveryType)} />
                  <InfoRow label="下单时间" value={formatDate(order.created_at)} />
                  {isShippingOrder ? <InfoRow label="收货信息" value={formatShippingAddress(order)} /> : null}
                  {visibleCustomerNote ? <InfoRow label="订单备注" value={visibleCustomerNote} /> : null}
                  {isPaid ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-orange-100/80 pt-2.5">
                      <span className="text-xs text-muted-foreground">官方风控申诉凭证</span>
                      <WhiteLabelReceiptButton
                        order={order}
                        label="英文电子收据 / Receipt"
                        className="h-8 rounded-lg border-orange-200/90 bg-white/90 px-3 text-xs font-semibold text-[#9a3412] hover:bg-orange-50"
                      />
                    </div>
                  ) : null}
                </div>
                <OrderAddonsSummaryCard order={order} compact />
              </div>

              {/* 桌面端左栏底部主按钮 */}
              <div className="hidden items-center gap-3 pt-1 lg:flex">
                <Button variant="outline" className="flex-1 rounded-xl border-white/85 bg-white/75 backdrop-blur-sm hover:bg-white" asChild>
                  <Link href="/account/orders">
                    <ClipboardList className="mr-2 h-4 w-4" />
                    查看我的订单
                  </Link>
                </Button>
                <Button className="flex-1 rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-sm hover:from-orange-600 hover:to-orange-700" asChild>
                  <Link href={orderStatus === "refunded" ? (isTempPhoneOrder ? "/temp-phone" : isApiOtpOrder ? "/api-otp" : "/") : (isTempPhoneOrder ? tempPhoneWorkbenchHref : isApiOtpOrder ? apiOtpWorkbenchHref : "/")}>
                    {orderStatus === "refunded" && (isTempPhoneOrder || isApiOtpOrder) ? (
                      <>
                        <Rocket className="mr-2 h-4 w-4" />
                        重新选择有货通道
                      </>
                    ) : isTempPhoneOrder ? (
                      <>
                        <Rocket className="mr-2 h-4 w-4" />
                        全球接码工作台
                      </>
                    ) : isApiOtpOrder ? (
                      <>
                        <Rocket className="mr-2 h-4 w-4" />
                        接码工作台
                      </>
                    ) : (
                      <>
                        <Home className="mr-2 h-4 w-4" />
                        返回商城
                      </>
                    )}
                  </Link>
                </Button>
              </div>
            </div>

            {/* 移动端方案 B 电子票据虚线分隔线 */}
            <div className="relative flex h-6 items-center bg-white/55 lg:hidden">
              <span className="h-px w-full border-t border-dashed border-orange-200/90" />
              <span className="absolute -left-3 h-6 w-6 rounded-full border border-white/80 bg-[#f6f1ea]" />
              <span className="absolute -right-3 h-6 w-6 rounded-full border border-white/80 bg-[#f6f1ea]" />
            </div>

            {/* 右栏（桌面端始终垂直居中在页面中间 / 移动端第 2 步指南与快捷操作） */}
            <div className="flex flex-col justify-between gap-5 bg-gradient-to-br from-[#fff9f2]/88 via-[#fceddc]/78 to-[#f6e3cc]/74 px-5 pb-6 pt-3 sm:px-7 lg:h-full lg:justify-center lg:overflow-y-auto lg:border-l lg:border-white/75 lg:px-6 lg:py-7">
              <div className="space-y-4">
                <div>
                  <div className="hidden text-[11px] font-extrabold tracking-wider text-[#9a3412] lg:block">
                    QUICK START GUIDE
                  </div>
                  <div className="flex items-center gap-2 lg:mt-1">
                    <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-[11px] font-bold text-white lg:hidden">第 2 步</span>
                    <h2 className="text-base font-extrabold text-slate-900 sm:text-[17px]">
                      {isManualOrder
                        ? "人工对接流程与快捷入口"
                        : guide.tiles.length > 0
                          ? "专属上手指南 & 快捷入口"
                          : "专属上手指南"}
                    </h2>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    {isManualOrder
                      ? "按以下 3 步对接客服，最快完成人工核验与交付"
                      : "按下面步骤操作，大部分使用与兑换问题 1 分钟即可自助完成"}
                  </p>
                </div>

                {/* 3 步清晰指引卡 */}
                <div className="space-y-3 rounded-2xl border border-white/90 bg-white/75 p-4 shadow-xs backdrop-blur-md">
                  {guide.steps.map((step, idx) => (
                    <div key={idx} className="flex items-start gap-2.5 text-xs leading-5 text-slate-700">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-orange-500 to-orange-600 text-[11px] font-extrabold text-white">
                        {idx + 1}
                      </span>
                      <span className="min-w-0">
                        {step.text}
                        {step.linkHref && step.linkLabel ? (
                          <>
                            {" "}
                            <a
                              href={step.linkHref}
                              target="_blank"
                              rel="noreferrer"
                              className="font-bold text-indigo-700 underline underline-offset-4 hover:text-indigo-600"
                            >
                              {step.linkLabel}
                            </a>
                            {step.suffix ?? ""}
                          </>
                        ) : null}
                      </span>
                    </div>
                  ))}
                </div>

                {/* 2x2 快捷入口磁贴（API 接码单不展示，避免与底部工作台按钮重复） */}
                {guide.tiles.length > 0 ? (
                  <div className="grid grid-cols-2 gap-2.5">
                    {guide.tiles.map((tile) => renderTile(tile))}
                  </div>
                ) : null}
              </div>

              {/* 移动端方案 B 底部操作按钮 */}
              <div className="flex items-center gap-2.5 pt-1 lg:hidden">
                  <Button variant="outline" size="sm" className="flex-1 rounded-xl border-white/85 bg-white/80 text-xs" asChild>
                    <Link href="/account/orders">
                      <ClipboardList className="mr-1.5 h-3.5 w-3.5" />
                      订单查询
                    </Link>
                  </Button>
                  <Button size="sm" className="flex-1 rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-xs text-white shadow-xs" asChild>
                    <Link href={orderStatus === "refunded" ? (isTempPhoneOrder ? "/temp-phone" : isApiOtpOrder ? "/api-otp" : "/") : (isTempPhoneOrder ? tempPhoneWorkbenchHref : isApiOtpOrder ? apiOtpWorkbenchHref : "/")}>
                      {orderStatus === "refunded" && (isTempPhoneOrder || isApiOtpOrder) ? (
                        <>
                          <Rocket className="mr-1.5 h-3.5 w-3.5" />
                          重新选购
                        </>
                      ) : isTempPhoneOrder ? (
                        <>
                          <Rocket className="mr-1.5 h-3.5 w-3.5" />
                          全球接码工作台
                        </>
                      ) : isApiOtpOrder ? (
                        <>
                          <Rocket className="mr-1.5 h-3.5 w-3.5" />
                          接码工作台
                        </>
                      ) : (
                        <>
                          <Home className="mr-1.5 h-3.5 w-3.5" />
                          返回商城
                        </>
                      )}
                    </Link>
                  </Button>
                </div>
            </div>
          </div>
        )}
      </StorefrontScrollFadePanel>
    </PublicLayout>
  );
}

function InfoRow({
  label,
  value,
  primary,
}: {
  label: string;
  value: string;
  primary?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className={cn("whitespace-pre-line text-right font-medium text-slate-900", primary && "font-extrabold text-primary")}>
        {value}
      </span>
    </div>
  );
}
