"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clipboard,
  ClipboardList,
  Copy,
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
import { openPublicSupport } from "@/lib/support/open-public-support";
import { cn } from "@/lib/utils";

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

function OrderSuccessPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const orderNo = searchParams.get("order_no") || searchParams.get("orderNo") || searchParams.get("order") || "";
  const stayOnSuccessPage = searchParams.get("stay") === "1";
  const [order, setOrder] = useState<OrderRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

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
    }

    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(orderNo)}`, { cache: "no-store" });
      const result = (await response.json().catch(() => null)) as
        | { order?: OrderRecord; error?: string }
        | null;

      if (response.status === 401) {
        if (!silent) {
          router.push(`/login?redirect=${encodeURIComponent(`/order-success?order_no=${orderNo}`)}`);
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

  const firstItem = order?.order_items?.[0] ?? null;
  const productName = firstItem?.product_name ?? "订单商品";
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
  const quantity = firstItem?.quantity ?? 1;
  const orderStatus = normalizeOrderStatus(order?.status);
  const paymentStatus = normalizePaymentStatus(order?.payment_status);
  const rawDeliveryType = order?.delivery_type ?? firstItem?.delivery_type ?? null;
  const isShippingOrder = normalizeOrderItemDeliveryType(rawDeliveryType) === "physical";
  const isManualOrder = !isShippingOrder && String(rawDeliveryType ?? "").toLowerCase() === "manual";
  const visibleCustomerNote = formatCustomerVisibleOrderNote(order?.customer_note);
  const isPaid = paymentStatus === "paid" || paymentStatus === "partially_refunded";
  const isClosedAbnormal = ["cancelled", "expired", "failed", "refunded"].includes(orderStatus);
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

  useEffect(() => {
    if (!shouldRedirectToApiOtpWorkbench || !order?.order_no) return;
    router.replace(`/api-otp?tab=workbench&order=${encodeURIComponent(order.order_no)}`);
  }, [order?.order_no, router, shouldRedirectToApiOtpWorkbench]);

  const handleDelivered = useCallback(() => {
    if (orderStatus === "delivered" || orderStatus === "completed") return;
    void loadOrder({ silent: true });
  }, [loadOrder, orderStatus]);

  const guide = buildOrderSuccessGuide({
    orderNo: order?.order_no ?? orderNo,
    productName,
    productSlug,
    deliveryType: rawDeliveryType,
    isShippingOrder,
  });

  const headline =
    orderStatus === "refunded"
      ? "订单已退款"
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
              : "订单创建成功";

  const subheadline =
    orderStatus === "refunded"
      ? "该订单已完成退款处理，如需帮助请联系在线客服。"
      : orderStatus === "cancelled" || orderStatus === "expired"
        ? "该订单未在有效期内完成支付，已自动关闭；如需购买请返回重新下单。"
        : orderStatus === "failed"
          ? "该订单支付或履约遇到异常，请携带订单编号联系在线客服核查。"
          : isPaid
            ? isDeliveryFailed
              ? "款项已安全入账，但上游通道当前暂时缺货或繁忙未能自动出号。请联系在线客服优先补发，或申请全额退回站内余额。"
              : guide.subtitle
            : "订单已创建，请尽快完成支付；支付完成后系统将按商品方式为您发货。";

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
        innerClassName="min-h-full max-w-[1040px] py-4 pb-6"
      >
        {loading || shouldRedirectToApiOtpWorkbench ? (
          <div className="mx-auto my-auto w-full max-w-2xl rounded-[26px] border border-white/80 bg-white/65 p-8 text-center text-sm text-muted-foreground shadow-[0_22px_54px_-24px_rgba(133,82,43,0.2)] backdrop-blur-2xl">
            {shouldRedirectToApiOtpWorkbench
              ? "支付成功！正在自动跳转 API 批量接码工作台并导入发货内容..."
              : "正在读取订单..."}
          </div>
        ) : error ? (
          <div className="mx-auto my-auto w-full max-w-2xl space-y-4 rounded-[26px] border border-red-200/80 bg-white/75 p-6 text-center text-sm text-red-700 shadow-[0_22px_54px_-24px_rgba(133,82,43,0.2)] backdrop-blur-2xl">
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
          <div className="mx-auto my-auto w-full max-w-2xl space-y-4 rounded-[26px] border border-white/80 bg-white/65 p-8 text-center text-sm text-muted-foreground shadow-[0_22px_54px_-24px_rgba(133,82,43,0.2)] backdrop-blur-2xl">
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
          /* 统一液态玻璃外壳：桌面端 lg+ 居中双拼交付工作台，移动端 <lg 居中步进交付单 */
          <div className="my-auto w-full overflow-hidden rounded-[28px] border border-white/80 bg-white/60 shadow-[0_24px_60px_-24px_rgba(133,82,43,0.24)] ring-1 ring-inset ring-white/75 backdrop-blur-2xl lg:grid lg:grid-cols-[minmax(0,1.18fr)_minmax(320px,0.95fr)]">
            {/* 左栏（桌面端方案 C 主交付 + 订单凭证 / 移动端方案 B 顶部与第 1 步） */}
            <div className="flex flex-col justify-between gap-5 bg-white/60 px-5 py-6 backdrop-blur-xl sm:px-7 lg:px-8 lg:py-7">
              <div className="space-y-5">
                {/* 成功状态头（移动端带柔和翡翠/琥珀微光底，桌面端极简清爽） */}
                <div
                  className={cn(
                    "flex items-start justify-between gap-3 rounded-2xl border p-4 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0",
                    isClosedAbnormal || isDeliveryFailed
                      ? "border-amber-200/80 bg-amber-50/75"
                      : isManualOrder && isPaid
                        ? "border-orange-200/80 bg-gradient-to-r from-orange-50/85 via-amber-50/60 to-white/60"
                        : "border-emerald-200/80 bg-gradient-to-r from-emerald-50/85 via-white/70 to-white/60"
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={cn(
                        "flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl shadow-xs",
                        isClosedAbnormal
                          ? "bg-amber-100 text-amber-700"
                          : isDeliveryFailed
                            ? "bg-gradient-to-br from-amber-500 to-orange-500 text-white"
                            : isManualOrder && isPaid
                              ? "bg-gradient-to-br from-orange-500 to-amber-500 text-white"
                              : "bg-gradient-to-br from-emerald-500 to-teal-600 text-white"
                      )}
                    >
                      {isDeliveryFailed ? (
                        <AlertTriangle className="h-5 w-5" />
                      ) : isManualOrder && isPaid ? (
                        <Headphones className="h-5 w-5" />
                      ) : isShippingOrder && isPaid ? (
                        <Truck className="h-5 w-5" />
                      ) : (
                        <CheckCircle2 className="h-5 w-5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h1 className="text-lg font-extrabold tracking-tight text-slate-900 sm:text-xl">
                        {headline}
                      </h1>
                      <p className="mt-1 text-xs leading-5 text-slate-600">
                        {subheadline}
                      </p>
                    </div>
                  </div>
                  <Badge
                    variant="outline"
                    className={cn(
                      "shrink-0 text-xs font-bold",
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

                {/* 移动端方案 B 第 1 步标签 */}
                {isPaid && !isClosedAbnormal ? (
                  <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900 lg:hidden">
                    <span className="rounded-full bg-slate-900 px-2.5 py-0.5 text-[11px] font-bold text-white">第 1 步</span>
                    <span>{isManualOrder ? "携带订单号联系在线客服" : isShippingOrder ? "核对收货与物流信息" : "复制您的专属卡密 / 兑换码"}</span>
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
                      <div className="flex flex-wrap gap-2.5 pt-1">
                        <Button
                          type="button"
                          onClick={() => openPublicSupport()}
                          className="flex-1 rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-xs font-bold text-white shadow-sm hover:from-orange-600 hover:to-orange-700 sm:min-w-[180px]"
                        >
                          <Headphones className="mr-1.5 h-4 w-4" />
                          立即联系在线客服
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => void copyManualScript()}
                          className="rounded-xl border-orange-200/90 bg-white/85 text-xs font-semibold text-slate-800 hover:bg-white"
                        >
                          <Copy className="mr-1.5 h-3.5 w-3.5" />
                          复制对接话术
                        </Button>
                      </div>
                    </div>
                  ) : !isShippingOrder ? (
                    <SecureOrderDelivery
                      orderNo={order.order_no}
                      paymentStatus={order.payment_status}
                      orderStatus={order.status}
                      fulfillmentStatus={order.fulfillment_status}
                      deliveryStatus={firstItem?.delivery_status ?? order.order_deliveries?.[0]?.delivery_status ?? null}
                      deliveryType={rawDeliveryType}
                      fallbackProductName={productName}
                      pollUntilDelivered
                      onDelivered={handleDelivered}
                      className="rounded-2xl border-white/85 bg-white/80 text-left shadow-xs backdrop-blur-md"
                    />
                  ) : null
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
                  <div className="flex items-center justify-between gap-4">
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
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-muted-foreground">支付状态</span>
                    <Badge variant="outline" className={cn("text-xs", PAYMENT_STATUS_STYLES[paymentStatus])}>
                      {getPaymentStatusLabel(order.payment_status)}
                    </Badge>
                  </div>
                  <InfoRow label="交付方式" value={getDeliveryLabel(rawDeliveryType)} />
                  <InfoRow label="下单时间" value={formatDate(order.created_at)} />
                  {isShippingOrder ? <InfoRow label="收货信息" value={formatShippingAddress(order)} /> : null}
                  {visibleCustomerNote ? <InfoRow label="订单备注" value={visibleCustomerNote} /> : null}
                </div>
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
                  <Link href="/">
                    <Home className="mr-2 h-4 w-4" />
                    返回商城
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

            {/* 右栏（桌面端方案 C 暖米金液态玻璃专属上手指南 / 移动端方案 B 第 2 步指南与快捷操作） */}
            <div className="flex flex-col justify-between gap-5 bg-gradient-to-br from-[#fff9f2]/82 via-[#fceddc]/72 to-[#f6e3cc]/68 px-5 pb-6 pt-3 backdrop-blur-2xl sm:px-7 lg:border-l lg:border-white/75 lg:px-6 lg:py-7">
              <div className="space-y-4">
                <div>
                  <div className="hidden text-[11px] font-extrabold tracking-wider text-[#9a3412] lg:block">
                    QUICK START GUIDE
                  </div>
                  <div className="flex items-center gap-2 lg:mt-1">
                    <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-[11px] font-bold text-white lg:hidden">第 2 步</span>
                    <h2 className="text-base font-extrabold text-slate-900 sm:text-[17px]">
                      {isManualOrder ? "人工对接流程与快捷入口" : "专属上手指南 & 快捷入口"}
                    </h2>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    {isManualOrder
                      ? "按以下 3 步对接客服，最快完成人工核验与交付"
                      : "按下面步骤操作，大部分使用与兑换问题 1 分钟即可自助完成"}
                  </p>
                </div>

                {/* 3 步清晰指引卡 */}
                <div className="space-y-3 rounded-2xl border border-white/90 bg-white/72 p-4 shadow-xs backdrop-blur-md">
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

                {/* 2x2 快捷入口磁贴 */}
                <div className="grid grid-cols-2 gap-2.5">
                  {guide.tiles.map((tile) => renderTile(tile))}
                </div>
              </div>

              <div className="space-y-3">
                <div className="text-[11.5px] leading-5 text-slate-600">
                  💡 订单记录与交付内容随时可在「订单查询」回看；如遇售后请直接携带订单编号联系在线客服。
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
                    <Link href="/">
                      <Home className="mr-1.5 h-3.5 w-3.5" />
                      返回商城
                    </Link>
                  </Button>
                </div>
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
