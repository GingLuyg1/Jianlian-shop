"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock3,
  Copy,
  ExternalLink,
  GraduationCap,
  Headphones,
  KeyRound,
  Loader2,
  PackageCheck,
  RefreshCw,
  Rocket,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Truck,
} from "lucide-react";
import { SecureOrderDelivery } from "@/components/account/orders/SecureOrderDelivery";
import PublicLayout from "@/components/layout/PublicLayout";
import { StorefrontScrollFadePanel } from "@/components/layout/StorefrontScrollFadePanel";
import { PaymentRemainingText } from "@/components/payment/PaymentCountdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { buildOrderSuccessGuide, type OrderSuccessGuideTile } from "@/lib/orders/order-success-guide.mjs";
import {
  estimateExternalBuyerFee,
  expectedExternalCashierFeeRateForChannel,
  expectedSiteFeeRateForChannel,
  isOnlineFiatChannel,
} from "@/lib/payments/online-payment-policy.mjs";
import {
  getOrderStatusLabel,
  getPaymentStatusLabel,
  ORDER_STATUS_STYLES,
  PAYMENT_STATUS_STYLES,
} from "@/lib/orders/order-status";
import { submitPaymentForm } from "@/lib/payments/submit-payment-form.mjs";
import { OrderAddonsSummaryCard } from "@/components/orders/OrderAddonsSummaryCard";
import { WhiteLabelReceiptButton } from "@/components/orders/WhiteLabelReceiptModal";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { cn } from "@/lib/utils";
import {
  formatDate,
  formatMoney,
  getStatusText,
} from "@/components/payment/payment-helpers";
import {
  Bep20PaymentNoticeCard,
  Info,
  LocalPaymentQr,
} from "@/components/payment/PaymentQrWidgets";
import { Bep20PaymentPanel } from "@/components/payment/Bep20PaymentPanel";
import { FiatPaymentSafetyNoticeModal } from "@/components/payment/FiatPaymentSafetyNoticeModal";
import { useOrderPayment } from "@/hooks/payment/useOrderPayment";

function GuideTileIcon({ icon }: { icon: OrderSuccessGuideTile["icon"] }) {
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

function getFiatChannelVisual(code: string) {
  if (code === "wechat" || code === "wechat_pay") {
    return {
      label: "微信支付",
      short: "微",
      iconBg: "bg-gradient-to-br from-[#07c160] to-[#059669]",
      badgeClass: "border-emerald-200/90 bg-emerald-50/85 text-emerald-800",
      mobileHeadBg: "from-emerald-50/90 via-white/75 to-white/60",
    };
  }
  if (code === "alipay_invoice") {
    return {
      label: "支付宝（可开票）",
      short: "支",
      iconBg: "bg-gradient-to-br from-[#1677ff] to-[#0958d9]",
      badgeClass: "border-sky-200/90 bg-sky-50/85 text-sky-800",
      mobileHeadBg: "from-sky-50/90 via-white/75 to-white/60",
    };
  }
  return {
    label: "支付宝",
    short: "支",
    iconBg: "bg-gradient-to-br from-[#1677ff] to-[#0284c7]",
    badgeClass: "border-sky-200/90 bg-sky-50/85 text-sky-800",
    mobileHeadBg: "from-sky-50/90 via-white/75 to-white/60",
  };
}

export function OrderPaymentPage({ orderNo }: { orderNo: string }) {
  const {
    order,
    channels,
    selectedChannel,
    setSelectedChannel,
    session,
    setSession,
    setPaymentStatus,
    bep20Session,
    bep20ExpiredByClock,
    txHash,
    setTxHash,
    verifyingTx,
    switchingChain,
    loading,
    creatingSession,
    sessionRequiresReview,
    error,
    firstItem,
    orderStatus,
    normalizedPaymentStatus,
    canPay,
    currentStatus,
    sessionPaymentBlocked,
    isTrc20Order,
    isChainOrder,
    preferredExternalChannel,
    bep20Active,
    loadOrder,
    selectedChannelInfo,
    refreshingStatus,
    createSession,
    loadBep20Session,
    verifyBep20TxHash,
    handleSwitchOrderChain,
    handleManualRefreshStatus,
    copyText,
    isPaidSuccessView,
    isDeliveredOrder,
    isManualDeliveryOrder,
    isShippingDeliveryOrder,
    paymentMethodLabel,
    orderProductLinks,
    isUsdtOrderStage,
  } = useOrderPayment({ orderNo });

  const orderItems = order?.order_items ?? [];
  const productName = (() => {
    if (orderItems.length === 0) return firstItem?.product_name ?? "订单商品";
    const formatOne = (it: { product_name?: string | null; sku_title?: string | null; product_slug?: string | null }) => {
      const rawName = String(it.product_name ?? "").trim();
      const rawSku = String(it.sku_title ?? "").trim();
      const isGenericApiOtp =
        it.product_slug === "api-otp-gmail-service" || rawName === "API 原生 Gmail 接码邮箱";
      if (isGenericApiOtp && rawSku) {
        const cleanSku = rawSku.replace(/\s*\(g_api_[^)]+\)\s*$/i, "").trim();
        if (cleanSku) {
          if (!rawName || rawName === "API 原生 Gmail 接码邮箱") return `${cleanSku} · API 接码邮箱`;
          if (!rawName.includes(cleanSku)) return `${cleanSku} · ${rawName}`;
        }
      }
      return rawName || rawSku || "订单商品";
    };
    if (orderItems.length === 1) return formatOne(orderItems[0]);
    return orderItems
      .map((it) => `${formatOne(it).replace(/\s*·\s*API\s*接码邮箱$/i, "").trim()} ×${Math.max(1, Number(it.quantity ?? 1) || 1)}`)
      .join("、");
  })();
  const totalQuantity =
    orderItems.length > 0
      ? orderItems.reduce((sum, it) => sum + Math.max(1, Number(it.quantity ?? 1) || 1), 0)
      : Math.max(1, Number(firstItem?.quantity ?? 1) || 1);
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
  const refundedAmount = Number(order?.refunded_amount ?? 0);
  const isPartialRefunded = order?.refund_status === "partial" && refundedAmount > 0;
  const rawDeliveryType = order?.delivery_type ?? firstItem?.delivery_type ?? null;
  const isDeliveryFailed = Boolean(
    isPaidSuccessView &&
      !isManualDeliveryOrder &&
      !isShippingDeliveryOrder &&
      !isDeliveredOrder &&
      (order?.fulfillment_status === "delivery_failed" ||
        firstItem?.delivery_status === "failed" ||
        order?.order_deliveries?.some((d) => d.delivery_status === "failed"))
  );
  const successGuide = buildOrderSuccessGuide({
    orderNo: order?.order_no ?? orderNo,
    productName,
    productSlug,
    deliveryType: rawDeliveryType,
    isShippingOrder: isShippingDeliveryOrder,
  });

  const fiatVisual = getFiatChannelVisual(selectedChannel || preferredExternalChannel || "alipay");
  const effectiveDisplayChannel = String(
    selectedChannel || preferredExternalChannel || order?.payment_method || ""
  ).trim().toLowerCase();
  const isFiatEstimateOrder =
    Boolean(order) &&
    String(session?.currency ?? order?.currency ?? "CNY").toUpperCase() === "CNY" &&
    isOnlineFiatChannel(effectiveDisplayChannel);
  const fiatFeeEstimate = isFiatEstimateOrder && order
    ? estimateExternalBuyerFee(
        order.total_amount,
        expectedSiteFeeRateForChannel(effectiveDisplayChannel),
        expectedExternalCashierFeeRateForChannel(effectiveDisplayChannel)
      )
    : null;
  const displayCashierAmountText = fiatFeeEstimate
    ? `¥${fiatFeeEstimate.cashierTotalEstimate}`
    : order
      ? formatMoney(session?.payableAmount ?? order.total_amount, session?.currency ?? order.currency)
      : "—";
  const visibleChannels = channels.filter(
    (channel) => !preferredExternalChannel || (channel.code || channel.channel_code) === preferredExternalChannel
  );

  // 法币支付页内嵌防投诉与售后保障温馨提示弹窗：每笔待支付法币订单首次自动弹出确认
  const [safetyNoticeOpen, setSafetyNoticeOpen] = useState(false);
  const [safetyNoticeAckKey, setSafetyNoticeAckKey] = useState<string>("");
  const isPendingFiatCheckout = Boolean(
    order &&
      !isPaidSuccessView &&
      !isChainOrder &&
      canPay &&
      normalizedPaymentStatus !== "paid" &&
      !sessionPaymentBlocked
  );
  const currentNoticeKey = order?.order_no ?? "";

  useEffect(() => {
    if (!isPendingFiatCheckout || !currentNoticeKey) return;
    if (safetyNoticeAckKey === currentNoticeKey) return;
    setSafetyNoticeOpen(true);
  }, [isPendingFiatCheckout, currentNoticeKey, safetyNoticeAckKey]);

  function renderGuideTile(tile: OrderSuccessGuideTile) {
    const baseClass =
      "group flex flex-col gap-1 rounded-2xl border border-white/85 bg-white/70 p-3.5 text-left shadow-xs backdrop-blur-md transition-all hover:-translate-y-0.5 hover:border-orange-200 hover:bg-white/95";
    const inner = (
      <>
        <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-900 sm:text-[13px]">
          <span className="inline-flex items-center gap-1.5">
            <GuideTileIcon icon={tile.icon} />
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
        <button
          key={tile.title}
          type="button"
          onClick={() => successGuide.manualScript && void copyText(successGuide.manualScript)}
          className={baseClass}
        >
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
        className={cn(isPaidSuccessView && "lg:[scrollbar-gutter:stable_both-edges]")}
        innerClassName={cn(
          isPaidSuccessView
            ? "min-h-full max-w-[1040px] py-4 pb-6"
            : isUsdtOrderStage
              ? "max-w-[1100px] space-y-3"
              : "max-w-[1040px] space-y-4"
        )}
      >
        {!isPaidSuccessView && isChainOrder && order ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#e67b39] to-[#c85e22] text-sm font-black text-white shadow-sm">
                JL
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-lg font-bold text-slate-900">Jianlian 收银台</h1>
                  <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-[11px] font-semibold text-[#c85e22]">
                    {isTrc20Order ? "USDT · TRC20" : "USDT · BEP20"}
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  {isTrc20Order
                    ? "支持链上自动扫描入账 · 无需手动填写 TxHash"
                    : "精确尾数自动匹配 · 链上确认后自动发货"}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {bep20Active && normalizedPaymentStatus !== "paid" ? (
                <div className="flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-semibold text-emerald-700">
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                  </span>
                  <span>实时监听链上转账中</span>
                </div>
              ) : null}
              <Button variant="outline" size="sm" className="rounded-xl text-xs" asChild>
                <Link href={`/account/orders/${encodeURIComponent(order.order_no)}`}>返回订单</Link>
              </Button>
            </div>
          </div>
        ) : null}

        {error ? (
          <div className="rounded-2xl border border-red-200 bg-red-50/90 px-4 py-3 text-sm text-red-700 backdrop-blur-md">
            {error}
          </div>
        ) : null}

        {loading ? (
          <div className="mx-auto w-full max-w-2xl rounded-[26px] border border-white/80 bg-white/65 p-8 text-center text-sm text-muted-foreground shadow-[0_22px_54px_-24px_rgba(133,82,43,0.2)] backdrop-blur-2xl">
            正在读取订单...
          </div>
        ) : !order ? (
          <Card className="mx-auto w-full max-w-2xl rounded-[26px] border-white/80 bg-white/70 backdrop-blur-2xl">
            <CardContent className="space-y-4 p-6 text-center">
              <div className="text-sm text-muted-foreground">订单不存在或无权访问。</div>
              <Button variant="outline" onClick={() => void loadOrder()}>
                <RefreshCw className="mr-2 h-4 w-4" />
                重新加载
              </Button>
            </CardContent>
          </Card>
        ) : currentStatus === "refunded" || normalizedPaymentStatus === "refunded" ? (
          <Card
            data-testid="payment-refunded-view"
            className="mx-auto w-full max-w-2xl rounded-[26px] border border-amber-200/90 bg-white/85 shadow-[0_22px_54px_-24px_rgba(133,82,43,0.2)] backdrop-blur-2xl"
          >
            <CardContent className="space-y-4 p-6 sm:p-8">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div className="min-w-0 space-y-1">
                  <h2 className="text-lg font-extrabold text-slate-900">
                    {isTempPhoneOrder || isApiOtpOrder
                      ? "当前暂时缺货 · 已自动退回余额"
                      : "订单已退款"}
                  </h2>
                  <p className="text-xs leading-5 text-slate-600">
                    {isTempPhoneOrder || isApiOtpOrder
                      ? `订单 ${order.order_no} 对应通道暂无可用资源，实付金额 ${formatMoney(Number(order.refunded_amount ?? 0) > 0 ? Number(order.refunded_amount) : order.total_amount, order.currency)} 已自动全额退回您的站内余额，请勿重复付款，可直接返回重新选择其他有货通道。`
                      : `订单 ${order.order_no} 已完成退款处理，请勿重复付款。如需进一步协助请联系在线客服。`}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 pt-2">
                {isTempPhoneOrder ? (
                  <Button className="rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-white" asChild>
                    <Link href="/temp-phone">返回全球接码换通道</Link>
                  </Button>
                ) : isApiOtpOrder ? (
                  <Button className="rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-white" asChild>
                    <Link href="/api-otp">返回邮箱接码换项目</Link>
                  </Button>
                ) : null}
                <Button variant="outline" className="rounded-xl" asChild>
                  <Link href="/account/orders">查看我的订单</Link>
                </Button>
                <Button variant="outline" className="rounded-xl" onClick={openPublicSupport}>
                  联系在线客服
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : isPaidSuccessView ? (
          /* 新版液态玻璃支付成功页：桌面端 lg+ 居中双拼交付工作台，移动端 <lg 居中电子票据 */
          <div
            data-testid="payment-success-delivery-view"
            className="my-auto w-full overflow-hidden rounded-[28px] border border-white/80 bg-white/60 shadow-[0_24px_60px_-24px_rgba(133,82,43,0.24)] ring-1 ring-inset ring-white/75 backdrop-blur-2xl lg:grid lg:grid-cols-[minmax(0,1.22fr)_minmax(320px,0.92fr)]"
          >
            {/* 左栏：成功状态 + 卡密交付 / 人工客服主行动卡 + 订单凭证摘要 */}
            <div className="flex flex-col justify-between gap-5 bg-white/60 px-5 py-6 backdrop-blur-xl sm:px-7 lg:px-8 lg:py-7">
              <div className="space-y-5">
                <div
                  className={cn(
                    "space-y-2.5 rounded-2xl border p-4 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0",
                    isDeliveryFailed
                      ? "border-amber-200/80 bg-amber-50/75"
                      : isManualDeliveryOrder
                        ? "border-orange-200/80 bg-gradient-to-r from-orange-50/85 via-amber-50/60 to-white/60"
                        : "border-emerald-200/80 bg-gradient-to-r from-emerald-50/85 via-white/70 to-white/60"
                  )}
                >
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className={cn(
                          "flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-white shadow-xs sm:h-11 sm:w-11",
                          isDeliveryFailed
                            ? "bg-gradient-to-br from-amber-500 to-orange-500"
                            : isManualDeliveryOrder
                              ? "bg-gradient-to-br from-orange-500 to-amber-500"
                              : "bg-gradient-to-br from-emerald-500 to-teal-600"
                        )}
                      >
                        {isDeliveryFailed ? (
                          <AlertTriangle className="h-5 w-5" />
                        ) : isManualDeliveryOrder ? (
                          <Headphones className="h-5 w-5" />
                        ) : isShippingDeliveryOrder ? (
                          <Truck className="h-5 w-5" />
                        ) : isDeliveredOrder ? (
                          <PackageCheck className="h-5 w-5" />
                        ) : (
                          <CheckCircle2 className="h-5 w-5" />
                        )}
                      </div>
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <h1 className="text-base font-extrabold leading-snug tracking-tight text-slate-900 sm:text-xl">
                          {isDeliveryFailed
                            ? "支付成功 · 自动发货暂未完成"
                            : isDeliveredOrder
                              ? "支付成功 · 已完成交付"
                              : isShippingDeliveryOrder
                                ? "支付成功 · 待安排物流发货"
                                : isManualDeliveryOrder
                                  ? "支付成功 · 请联系客服交付"
                                  : "支付成功 · 正在为您交付"}
                        </h1>
                        <span className="inline-flex items-center rounded-full bg-emerald-100/90 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                          {paymentMethodLabel}
                        </span>
                      </div>
                    </div>
                    <Badge
                      variant="outline"
                      className={cn(
                        "shrink-0 whitespace-nowrap text-xs font-bold",
                        isDeliveryFailed || isManualDeliveryOrder
                          ? "border-amber-200 bg-amber-50 text-amber-800"
                          : ORDER_STATUS_STYLES[orderStatus]
                      )}
                    >
                      {isDeliveryFailed ? "待客服补发" : isManualDeliveryOrder ? "待客服交付" : getOrderStatusLabel(order.status)}
                    </Badge>
                  </div>
                  <p className="text-xs leading-5 text-slate-600 sm:text-[13px]">
                    {isDeliveryFailed
                      ? "款项已安全入账，但当前号码库存紧张或通道繁忙未能自动出号。请联系在线客服优先补发，或申请全额退回站内余额。"
                      : isDeliveredOrder
                        ? "交付内容已在下方就绪，请点击显示或一键复制并妥善保存。"
                        : isShippingDeliveryOrder
                          ? "您的实物订单已确认收款，我们将尽快安排物流发出。"
                          : isManualDeliveryOrder
                            ? "已确认收款，请复制下方含订单号的对接话术并联系在线客服优先安排处理。"
                            : "系统已确认收款，正在自动提取并校验交付内容，通常几秒内自动显示，无需手动刷新。"}
                  </p>
                </div>

                {/* 移动端方案 B 第 1 步标签 */}
                <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900 lg:hidden">
                  <span className="rounded-full bg-slate-900 px-2.5 py-0.5 text-[11px] font-bold text-white">第 1 步</span>
                  <span>
                    {isManualDeliveryOrder
                      ? "携带订单号联系在线客服"
                      : isShippingDeliveryOrder
                        ? "核对收货与物流信息"
                        : "复制您的专属卡密 / 兑换码"}
                  </span>
                </div>

                {isChainOrder && bep20Session?.overpaymentCredit ? (
                  <div className="rounded-2xl border border-emerald-200/90 bg-emerald-50/85 p-4 text-xs leading-6 text-emerald-900 shadow-xs backdrop-blur-md">
                    <div className="flex items-center gap-2 text-sm font-bold">
                      <Sparkles className="h-4 w-4 text-emerald-600" />
                      超额付款已自动折算入账
                    </div>
                    <p className="mt-1 text-emerald-800">
                      链上超额到账 <strong>{bep20Session.overpaymentCredit.overpaidUsdt} USDT</strong>，已折算为{" "}
                      <strong>{`¥${bep20Session.overpaymentCredit.creditedCny}`}</strong> 站内余额。
                    </p>
                    <div className="mt-1 text-[11px] text-emerald-700">
                      入账时间：{formatDate(bep20Session.overpaymentCredit.processedAt)}
                    </div>
                  </div>
                ) : null}

                {isPartialRefunded ? (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200/90 bg-amber-50/85 px-4 py-3 text-xs leading-6 text-amber-950 shadow-xs backdrop-blur-md">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <span>
                      部分通道库存不足：未出号差价 <strong>{formatMoney(refundedAmount, order.currency)}</strong> 已自动退回您的站内余额，下方为已成功出号的邮箱内容。
                    </span>
                  </div>
                ) : null}

                {isManualDeliveryOrder ? (
                  <div className="space-y-3 rounded-2xl border border-orange-200/90 bg-gradient-to-br from-orange-50/90 via-amber-50/75 to-white/80 p-4 shadow-xs backdrop-blur-md sm:p-5">
                    <div className="flex items-center gap-2 text-sm font-extrabold text-[#9a3412]">
                      <Headphones className="h-4 w-4 text-orange-600" />
                      <span>下一步：请联系在线客服安排人工发货</span>
                    </div>
                    <p className="text-xs leading-5 text-slate-700">
                      本商品由客服人工一对一办理/发货，请复制下方含订单号的对接话术并立即联系在线客服登记处理：
                    </p>
                    <div className="rounded-xl border border-orange-200/75 bg-white/90 px-3.5 py-2.5 text-xs leading-5 text-slate-800 select-text">
                      {successGuide.manualScript}
                    </div>
                    <div className="flex flex-wrap gap-2.5 pt-1">
                      <Button
                        type="button"
                        onClick={openPublicSupport}
                        className="flex-1 rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-xs font-bold text-white shadow-sm hover:from-orange-600 hover:to-orange-700 sm:min-w-[180px]"
                      >
                        <Headphones className="mr-1.5 h-4 w-4" />
                        立即联系在线客服
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => successGuide.manualScript && void copyText(successGuide.manualScript)}
                        className="rounded-xl border-orange-200/90 bg-white/85 text-xs font-semibold text-slate-800 hover:bg-white"
                      >
                        <Copy className="mr-1.5 h-3.5 w-3.5" />
                        复制对接话术
                      </Button>
                    </div>
                  </div>
                ) : !isShippingDeliveryOrder ? (
                  <SecureOrderDelivery
                    className="!rounded-2xl border-white/85 bg-white/80 p-4 text-left shadow-xs backdrop-blur-md sm:p-5"
                    orderNo={order.order_no}
                    paymentStatus={order.payment_status}
                    orderStatus={order.status}
                    fulfillmentStatus={order.fulfillment_status}
                    deliveryStatus={firstItem?.delivery_status ?? order.order_deliveries?.[0]?.delivery_status ?? null}
                    deliveryType={rawDeliveryType}
                    fallbackProductName={productName}
                    pollUntilDelivered
                    onDelivered={() => loadOrder({ silent: true })}
                  />
                ) : null}

                {successGuide.warningText ? (
                  <div
                    className={cn(
                      "flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-xs leading-6",
                      isManualDeliveryOrder
                        ? "border-amber-200/90 bg-amber-50/80 text-amber-900"
                        : "border-red-200/90 bg-red-50/80 text-red-800"
                    )}
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{successGuide.warningText}</span>
                  </div>
                ) : null}

                {/* 精简液态玻璃订单凭证摘要 */}
                <div className="space-y-2.5 rounded-2xl border border-white/85 bg-white/65 p-4 text-left text-xs shadow-xs backdrop-blur-md sm:text-sm">
                  <div className="flex items-center justify-between gap-4 border-b border-orange-100/70 pb-2.5">
                    <span className="font-bold text-slate-900">订单凭证摘要</span>
                    <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-[11px] font-bold text-emerald-700">
                      已确认收款
                    </Badge>
                  </div>
                  <div className="rounded-xl border border-orange-100/80 bg-[#fffaf5]/90 p-2.5">
                    <div className="font-bold leading-snug text-slate-900">{productName}</div>
                    {firstItem?.sku_title ? (
                      <div className="mt-0.5 text-xs text-slate-500">规格：{firstItem.sku_title}</div>
                    ) : null}
                  </div>
                  <Info label="订单编号" value={order.order_no} copyable onCopy={() => copyText(order.order_no)} />
                  <Info label="购买数量" value={`${totalQuantity} 件`} />
                  <Info label="实付金额" value={formatMoney(order.total_amount, order.currency)} strong />
                  <Info label="支付方式" value={paymentMethodLabel} />
                  <Info label="下单时间" value={formatDate(order.created_at)} />
                  {isChainOrder && bep20Session?.submittedTxHash ? (
                    <div className="pt-1">
                      <Button asChild type="button" size="sm" variant="outline" className="w-full rounded-xl text-xs">
                        <a
                          href={
                            isTrc20Order
                              ? `https://tronscan.org/#/transaction/${bep20Session.submittedTxHash}`
                              : `https://bscscan.com/tx/${bep20Session.submittedTxHash}`
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                          查看链上交易凭证
                        </a>
                      </Button>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between gap-3 border-t border-slate-100/80 pt-2">
                    <span className="text-muted-foreground">支付状态</span>
                    <Badge variant="outline" className={cn("text-xs", PAYMENT_STATUS_STYLES[normalizedPaymentStatus])}>
                      {getPaymentStatusLabel(order.payment_status)}
                    </Badge>
                  </div>
                </div>
                <OrderAddonsSummaryCard order={order} compact />
              </div>

              {/* 桌面端左栏底部主按钮 */}
              <div className="hidden items-center gap-3 pt-1 lg:flex">
                <Button variant="outline" className="flex-1 rounded-xl border-white/85 bg-white/75 backdrop-blur-sm hover:bg-white" asChild>
                  <Link href={`/account/orders/${encodeURIComponent(order.order_no)}`}>
                    <ClipboardList className="mr-2 h-4 w-4" />
                    查看订单详情
                  </Link>
                </Button>
                <Button className="flex-1 rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-sm hover:from-orange-600 hover:to-orange-700" asChild>
                  <Link href={isTempPhoneOrder ? tempPhoneWorkbenchHref : isApiOtpOrder ? apiOtpWorkbenchHref : "/products/all"}>
                    {isTempPhoneOrder ? (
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
                        <ShoppingBag className="mr-2 h-4 w-4" />
                        继续逛逛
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

            {/* 右栏：暖米金液态玻璃专属上手指南 & 快捷入口 */}
            <div className="flex flex-col justify-between gap-5 bg-gradient-to-br from-[#fff9f2]/85 via-[#fceddc]/75 to-[#f6e3cc]/70 px-5 pb-6 pt-3 backdrop-blur-2xl sm:px-7 lg:border-l lg:border-white/75 lg:px-6 lg:py-7">
              <div className="space-y-4">
                <div>
                  <div className="hidden text-[11px] font-extrabold tracking-wider text-[#9a3412] lg:block">
                    QUICK START GUIDE
                  </div>
                  <div className="flex items-center gap-2 lg:mt-1">
                    <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-[11px] font-bold text-white lg:hidden">第 2 步</span>
                    <h2 className="text-base font-extrabold text-slate-900 sm:text-[17px]">
                      {isManualDeliveryOrder
                        ? "人工对接流程与快捷入口"
                        : successGuide.tiles.length > 0
                          ? "专属上手指南 & 快捷入口"
                          : "专属上手指南"}
                    </h2>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    {isManualDeliveryOrder
                      ? "按以下 3 步对接客服，最快完成人工核验与交付"
                      : "按下面步骤操作，大部分使用与兑换问题 1 分钟即可自助完成"}
                  </p>
                </div>

                {/* 3 步指引卡 */}
                <div className="space-y-3 rounded-2xl border border-white/90 bg-white/75 p-4 shadow-xs backdrop-blur-md">
                  {successGuide.steps.map((step, idx) => (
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
                {successGuide.tiles.length > 0 ? (
                  <div className="grid grid-cols-2 gap-2.5">
                    {successGuide.tiles.map((tile) => renderGuideTile(tile))}
                  </div>
                ) : null}

                {/* 关联商品详情 & 教程直达 */}
                {orderProductLinks.detailHref || orderProductLinks.tutorial ? (
                  <div className="rounded-2xl border border-white/85 bg-white/65 px-4 py-3 text-xs leading-5 text-slate-600 backdrop-blur-md">
                    <div className="font-bold text-[#9a552b]">商品指引与售后核验</div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-3">
                      {orderProductLinks.detailHref ? (
                        <Link
                          href={orderProductLinks.detailHref}
                          className="inline-flex items-center gap-1 font-semibold text-[#c85e22] underline-offset-2 hover:underline"
                        >
                          查看商品详情页 →
                        </Link>
                      ) : null}
                      {orderProductLinks.tutorial ? (
                        <Link
                          href={orderProductLinks.tutorial.href}
                          className="inline-flex items-center gap-1 font-semibold text-[#c85e22] underline-offset-2 hover:underline"
                        >
                          <BookOpen className="h-3.5 w-3.5" />
                          {orderProductLinks.tutorial.label} →
                        </Link>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>

              <div className="space-y-3">
                <div className="text-[11.5px] leading-5 text-slate-600">
                  💡 历史交付内容随时可在「订单查询」回看；如遇售后请携带订单编号联系在线客服。
                </div>

                {/* 移动端方案 B 底部操作按钮 */}
                <div className="flex items-center gap-2.5 pt-1 lg:hidden">
                  <Button variant="outline" size="sm" className="flex-1 rounded-xl border-white/85 bg-white/80 text-xs" asChild>
                    <Link href={`/account/orders/${encodeURIComponent(order.order_no)}`}>
                      <ClipboardList className="mr-1.5 h-3.5 w-3.5" />
                      订单详情
                    </Link>
                  </Button>
                  <Button size="sm" className="flex-1 rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-xs text-white shadow-xs" asChild>
                    <Link href={isTempPhoneOrder ? tempPhoneWorkbenchHref : isApiOtpOrder ? apiOtpWorkbenchHref : "/products/all"}>
                      {isTempPhoneOrder ? (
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
                          <ShoppingBag className="mr-1.5 h-3.5 w-3.5" />
                          继续逛逛
                        </>
                      )}
                    </Link>
                  </Button>
                </div>
              </div>
            </div>
          </div>
        ) : isChainOrder ? (
          <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
            <div className="rounded-[28px] border border-white/80 bg-white/60 p-4 shadow-[0_24px_60px_-24px_rgba(133,82,43,0.24)] ring-1 ring-inset ring-white/75 backdrop-blur-2xl sm:p-5">
              <Bep20PaymentPanel
                session={bep20Session}
                isTrc20={isTrc20Order}
                orderStatus={order.status}
                paymentStatus={order.payment_status}
                loading={creatingSession}
                txHash={txHash}
                verifying={verifyingTx}
                switchingChain={switchingChain}
                expiredByClock={bep20ExpiredByClock}
                onCreate={() => loadBep20Session({ create: true })}
                onSwitchChain={(chain) => void handleSwitchOrderChain(chain)}
                onTxHashChange={setTxHash}
                onVerify={() => void verifyBep20TxHash()}
                onCopy={copyText}
              />
            </div>

            <div className="flex h-fit flex-col justify-between rounded-[28px] border border-white/80 bg-white/60 p-5 shadow-[0_24px_60px_-24px_rgba(133,82,43,0.24)] ring-1 ring-inset ring-white/75 backdrop-blur-2xl sm:p-6">
              <div>
                <h2 className="text-base font-bold text-slate-900">付款摘要</h2>
                <div className="mt-3 rounded-2xl border border-orange-100/80 bg-[#fffaf5] p-3">
                  <div className="text-xs font-bold leading-snug text-slate-900">{productName}</div>
                  {firstItem?.sku_title ? (
                    <div className="mt-1 text-[11px] text-slate-500">
                      规格：{firstItem.sku_title} × {firstItem?.quantity ?? 1}
                    </div>
                  ) : null}
                </div>
                <div className="mt-4 space-y-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="shrink-0 text-slate-500">业务单号</span>
                    <button
                      type="button"
                      onClick={() => void copyText(order.order_no)}
                      className="inline-flex min-w-0 items-center gap-1 truncate font-mono font-semibold text-slate-800 hover:text-[#c85e22]"
                    >
                      <span className="truncate">{order.order_no}</span>
                      <Copy className="h-3 w-3 shrink-0" />
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">订单金额</span>
                    <span className="font-semibold text-slate-900">{formatMoney(order.total_amount, order.currency)}</span>
                  </div>
                  {Number(order.addon_amount ?? 0) > 0 ? (
                    <div className="flex items-center justify-between gap-2 text-[11px] text-amber-800">
                      <span>含增值服务</span>
                      <span className="font-semibold tabular-nums">+{formatMoney(order.addon_amount ?? 0, order.currency)}</span>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    <span className="text-slate-500">当前网络</span>
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-0.5 font-semibold",
                        isTrc20Order ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700"
                      )}
                    >
                      {isTrc20Order ? "TRON Network (TRC20)" : "BNB Smart Chain (BEP20)"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">应付 USDT</span>
                    <span className="font-mono text-base font-black text-[#c85e22]">
                      {bep20Session?.expectedAmount ? `${bep20Session.expectedAmount} USDT` : "—"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">当前状态</span>
                    <span className="rounded-full bg-orange-50 px-2.5 py-0.5 font-semibold text-[#c85e22]">
                      {switchingChain ? "切换网络中…" : getPaymentStatusLabel(order.payment_status)}
                    </span>
                  </div>
                </div>

                <div className="mt-5 rounded-2xl border border-red-100 bg-red-50/60 p-3.5 text-[11px] leading-5 text-red-800">
                  <div className="font-bold">防丢币提醒</div>
                  <ul className="mt-1 list-disc space-y-1 pl-4">
                    <li>切勿跨链转账（如把 TRC20 转到 BEP20 地址），资产将无法找回。</li>
                    <li>超时后请勿向旧金额/旧地址转账，请重新发起订单。</li>
                  </ul>
                </div>
              </div>

              <div className="mt-6 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void loadOrder({ silent: true });
                    void loadBep20Session({ silent: true });
                    toast.success("已触发链上入账状态刷新");
                  }}
                  className="h-10 w-full rounded-xl bg-slate-900 text-xs font-semibold text-white transition hover:bg-slate-800"
                >
                  我已完成转账，立即查账
                </button>
                <button
                  type="button"
                  onClick={openPublicSupport}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  遇到问题？联系在线客服
                </button>
              </div>
            </div>
            <Bep20PaymentNoticeCard isTrc20={isTrc20Order} />
          </div>
        ) : (
          /* 新版液态玻璃法币订单付款页：桌面端 lg+ 为方案 C（双拼扫码工作台，占满上下并与首页齐平），移动端 <lg 为方案 B（居中电子票据） */
          <div className="overflow-hidden rounded-[28px] border border-white/80 bg-white/60 shadow-[0_24px_60px_-24px_rgba(133,82,43,0.24)] ring-1 ring-inset ring-white/75 backdrop-blur-2xl lg:grid lg:min-h-[calc(100dvh-118px)] lg:grid-cols-[minmax(0,1.32fr)_minmax(310px,0.92fr)]">
            {/* 移动端方案 B 顶部渠道渐变微光头带 */}
            <div className={cn("flex items-center justify-between gap-3 border-b border-orange-100/70 bg-gradient-to-r px-5 py-4 lg:hidden", fiatVisual.mobileHeadBg)}>
              <div className="flex items-center gap-2.5">
                <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold text-white shadow-xs", fiatVisual.iconBg)}>
                  {fiatVisual.short}
                </div>
                <div>
                  <div className="text-[15px] font-bold text-slate-900">{fiatVisual.label}</div>
                  <div className="text-[11px] text-slate-500">商品订单收银台 · 自动核验发货</div>
                </div>
              </div>
              {session && !sessionPaymentBlocked ? (
                <div className="inline-flex items-center gap-1.5 rounded-full border border-orange-200/80 bg-white/80 px-2.5 py-1 text-xs font-bold tabular-nums text-[#c2410c] shadow-xs backdrop-blur-md">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-orange-500" />
                  <PaymentRemainingText expiresAt={session.expiresAt} />
                </div>
              ) : (
                <Badge variant="outline" className="bg-white/80 text-xs">{getStatusText(currentStatus)}</Badge>
              )}
            </div>

            {/* 左栏：桌面端方案 C 主扫码工作台 / 移动端方案 B 金额与二维码主体 */}
            <div className="flex flex-col justify-between gap-5 bg-white/55 px-5 py-6 backdrop-blur-xl sm:px-7 lg:bg-white/65 lg:px-8 lg:py-7">
              {/* 桌面端方案 C 顶部三步进度条 + 返回按钮 */}
              <div className="hidden items-center justify-between gap-3 lg:flex">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-400">
                  <span className="inline-flex items-center gap-1.5 text-slate-600">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100 text-[11px] font-bold text-emerald-700">
                      <Check className="h-3 w-3" />
                    </span>
                    创建订单
                  </span>
                  <span className="h-px w-6 bg-orange-200/80" />
                  <span className="inline-flex items-center gap-1.5 text-slate-900">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-orange-500 text-[11px] font-bold text-white shadow-xs">
                      2
                    </span>
                    扫码付款
                  </span>
                  <span className="h-px w-6 bg-orange-200/80" />
                  <span className="inline-flex items-center gap-1.5 text-slate-400">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-200/80 text-[11px] font-bold text-slate-500">
                      3
                    </span>
                    自动交付
                  </span>
                </div>
                <Button variant="outline" size="sm" className="h-8 rounded-xl border-white/80 bg-white/75 px-3 text-xs backdrop-blur-sm hover:bg-white" asChild>
                  <Link href={`/account/orders/${encodeURIComponent(order.order_no)}`}>
                    <ArrowLeft className="mr-1 h-3.5 w-3.5" />
                    返回订单
                  </Link>
                </Button>
              </div>

              {/* 移动端方案 B 居中金额焦点头 */}
              <div className="flex flex-col items-center text-center lg:hidden">
                <span className="text-xs text-slate-500">
                  {fiatFeeEstimate ? "收银台预计实付（含通道费）" : "订单应付金额"}
                </span>
                <div
                  data-no-currency-convert="true"
                  className="mt-1 text-3xl font-black tracking-tight tabular-nums text-slate-900"
                >
                  {displayCashierAmountText}
                </div>
                {fiatFeeEstimate ? (
                  <div data-no-currency-convert="true" className="mt-1 text-[11px] text-slate-500">
                    本金 ¥{fiatFeeEstimate.principal} + 预估手续费 ¥{fiatFeeEstimate.totalFeeEstimate}（{fiatFeeEstimate.effectiveFeePercentLabel}）
                  </div>
                ) : null}
              </div>

              {/* 核心支付区 */}
              <div className="flex flex-col items-center text-center">
                <div className={cn("mb-4 hidden items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-bold shadow-xs lg:inline-flex", fiatVisual.badgeClass)}>
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>{fiatVisual.label} · 请扫码完成付款</span>
                </div>

                {normalizedPaymentStatus === "paid" ? (
                  <div className="w-full space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/85 p-4 text-left text-sm text-emerald-900">
                    <div className="flex items-center justify-center gap-2 font-bold">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      <span>支付成功，正在准备交付内容</span>
                    </div>
                    {isShippingDeliveryOrder && order ? (() => {
                      const shippingNote = order.order_deliveries
                        ?.map((d) => String(d.delivery_note || "").trim())
                        .find(Boolean);
                      const trackingContent = order.order_deliveries
                        ?.map((d) => String(d.delivery_content || "").trim())
                        .find(Boolean);
                      if (!shippingNote && !trackingContent) return null;
                      return (
                        <div className="rounded-xl border border-emerald-200/80 bg-white/85 px-3 py-2 text-xs text-slate-700">
                          <div className="flex items-center gap-1.5 font-semibold text-emerald-800">
                            <Truck className="h-3.5 w-3.5" />
                            <span>物流发货摘要</span>
                          </div>
                          {trackingContent ? (
                            <p className="mt-1 break-all font-mono text-slate-800">{trackingContent}</p>
                          ) : null}
                          {shippingNote ? (
                            <p className="mt-1 text-slate-600">{shippingNote}</p>
                          ) : null}
                        </div>
                      );
                    })() : null}
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <Button asChild size="sm" className="rounded-xl bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700">
                        <Link href={`/order-success?orderNo=${encodeURIComponent(order?.order_no || orderNo)}`}>
                          <PackageCheck className="mr-1.5 h-3.5 w-3.5" />
                          查看交付详情 / 卡密
                        </Link>
                      </Button>
                      {order && order.status !== "refunded" && order.refund_status !== "full" ? (
                        <WhiteLabelReceiptButton
                          order={order}
                          label="英文收据"
                          allowRefunded={false}
                          className="h-8 rounded-xl border-emerald-200 bg-white px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
                        />
                      ) : null}
                    </div>
                  </div>
                ) : !canPay ? (
                  <div className="w-full rounded-2xl border border-slate-200/80 bg-white/80 p-4 text-sm text-muted-foreground">
                    当前订单状态不允许继续付款。
                  </div>
                ) : channels.length === 0 ? (
                  <div className="w-full rounded-2xl border border-amber-200 bg-amber-50/85 p-4 text-sm text-amber-800">
                    暂无已开放的支付方式，请稍后再试或联系在线客服。
                  </div>
                ) : (
                  <div className="flex w-full flex-col items-center gap-4">
                    {visibleChannels.length > 1 ? (
                      <div className="grid w-full max-w-md gap-2 sm:grid-cols-2">
                        {visibleChannels.map((channel) => {
                          const code = channel.code || channel.channel_code || "";
                          const selected = selectedChannel === code;
                          return (
                            <button
                              key={code}
                              type="button"
                              onClick={() => {
                                setSelectedChannel(code);
                                setSession(null);
                                setPaymentStatus(null);
                              }}
                              className={cn(
                                "rounded-2xl border p-3 text-left text-sm transition-all",
                                selected
                                  ? "border-primary bg-orange-50/90 text-primary shadow-xs"
                                  : "border-white/85 bg-white/75 hover:border-primary/50"
                              )}
                            >
                              <div className="font-semibold">{channel.display_name || channel.name || code}</div>
                              <div className="mt-0.5 text-xs text-muted-foreground">
                                {channel.currency || "CNY"}
                                {channel.network ? ` · ${channel.network}` : ""}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    ) : null}

                    {creatingSession && !session ? (
                      <div className="flex min-h-[240px] flex-col items-center justify-center gap-3 text-sm text-slate-500">
                        <Loader2 className="h-6 w-6 animate-spin text-orange-500" />
                        <span>正在拉起安全收银通道，请稍候...</span>
                      </div>
                    ) : session ? (
                      <div className="flex w-full flex-col items-center gap-4">
                        {session.providerExternalFeeDisclosure ? (
                          <div className="w-full max-w-md rounded-2xl border border-amber-200/90 bg-amber-50/85 px-4 py-2.5 text-left text-xs leading-5 text-amber-900">
                            {session.providerExternalFeeDisclosure}
                          </div>
                        ) : null}

                        {!sessionPaymentBlocked && session.qrCodeValue ? (
                          <LocalPaymentQr
                            value={session.qrCodeValue}
                            channelCode={selectedChannel}
                            clientDevice={session.clientDevice}
                          />
                        ) : null}

                        {!sessionPaymentBlocked && session.walletAddress ? (
                          <div className="w-full max-w-md rounded-2xl border border-white/85 bg-white/80 p-3.5 text-left">
                            <Info
                              label="收款地址"
                              value={session.walletAddress}
                              copyable
                              onCopy={() => copyText(session.walletAddress!)}
                            />
                          </div>
                        ) : null}

                        {!sessionPaymentBlocked && session.paymentUrl ? (
                          <Button asChild className="w-full max-w-[320px] rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-sm hover:from-orange-600 hover:to-orange-700">
                            <a href={session.paymentUrl} target="_blank" rel="noreferrer">
                              打开支付页面
                              <ExternalLink className="ml-2 h-4 w-4" />
                            </a>
                          </Button>
                        ) : null}

                        {!sessionPaymentBlocked && session.submitForm ? (
                          <Button
                            type="button"
                            className="w-full max-w-[320px] rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-sm hover:from-orange-600 hover:to-orange-700"
                            onClick={() => submitPaymentForm(session.submitForm)}
                          >
                            打开支付页面
                            <ExternalLink className="ml-2 h-4 w-4" />
                          </Button>
                        ) : null}

                        {!sessionPaymentBlocked && session.deepLinkUrl ? (
                          <Button asChild variant="outline" className="w-full max-w-[320px] rounded-xl bg-white/80 backdrop-blur-sm">
                            <a href={session.deepLinkUrl}>
                              {selectedChannel === "wechat"
                                ? "打开微信支付"
                                : selectedChannel === "alipay" || selectedChannel === "alipay_invoice"
                                  ? "打开支付宝支付"
                                  : "在支付客户端中打开"}
                              <ExternalLink className="ml-2 h-4 w-4" />
                            </a>
                          </Button>
                        ) : null}

                        {sessionPaymentBlocked ? (
                          <div className="w-full max-w-md space-y-3 rounded-2xl border border-amber-200 bg-amber-50/90 p-4 text-left text-xs leading-6 text-amber-900">
                            <div>该支付会话已超时关闭，不能继续扫码或付款。如您已完成付款，请携带订单编号联系在线客服或提交工单核实处理。</div>
                            <div className="flex flex-wrap items-center gap-2">
                              <Button type="button" size="sm" onClick={openPublicSupport} className="rounded-xl text-xs">
                                <Headphones className="mr-1.5 h-3.5 w-3.5" />
                                联系在线客服
                              </Button>
                              <Button asChild size="sm" variant="outline" className="rounded-xl text-xs">
                                <Link href="/tickets">提交工单</Link>
                              </Button>
                            </div>
                          </div>
                        ) : !session.qrCodeValue && !session.qrCodeUrl && !session.walletAddress && !session.paymentUrl && !session.deepLinkUrl && !session.submitForm ? (
                          <div className="w-full max-w-md rounded-2xl border border-amber-200 bg-amber-50/90 p-3.5 text-sm text-amber-800">
                            该支付方式暂未返回可展示的支付信息，请更换支付方式或稍后重试。
                          </div>
                        ) : null}

                        {!sessionPaymentBlocked ? (
                          <p className="max-w-sm text-xs leading-5 text-slate-500">
                            支付结果以服务端实时回调为准；扫码完成后静候数秒即可自动跳转交付，切勿重复付款。
                          </p>
                        ) : null}
                      </div>
                    ) : sessionRequiresReview ? (
                      <div className="w-full max-w-md space-y-3 rounded-2xl border border-amber-200 bg-amber-50/90 p-4 text-sm text-amber-900">
                        <div>支付渠道尚未确认这次请求，请联系客服核实订单状态，避免重复付款。</div>
                        <Button type="button" size="sm" onClick={openPublicSupport} className="rounded-xl text-xs">
                          <Headphones className="mr-1.5 h-3.5 w-3.5" />
                          联系在线客服
                        </Button>
                      </div>
                    ) : selectedChannelInfo?.configured === false ? (
                      <div className="w-full max-w-md rounded-2xl border border-amber-200 bg-amber-50/90 p-4 text-sm text-amber-800">
                        该支付方式暂未开放。
                      </div>
                    ) : (
                      <Button
                        type="button"
                        disabled={!selectedChannel || creatingSession}
                        onClick={() => createSession()}
                        className="min-h-11 rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 px-6 text-white shadow-sm hover:from-orange-600 hover:to-orange-700"
                      >
                        {creatingSession ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                        创建支付会话
                      </Button>
                    )}
                  </div>
                )}
              </div>

              {/* 桌面端方案 C 底部快捷按钮 */}
              {session && !sessionPaymentBlocked ? (
                <div className="hidden items-center justify-center gap-2.5 pt-1 lg:flex">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={refreshingStatus}
                    onClick={() => session.sessionNo && void handleManualRefreshStatus(session.sessionNo)}
                    className="rounded-xl border-orange-200/80 bg-orange-50/75 text-xs font-semibold text-[#c2410c] hover:bg-orange-100/80"
                  >
                    <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", refreshingStatus && "animate-spin")} />
                    {refreshingStatus ? "刷新中..." : "刷新支付状态"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={openPublicSupport}
                    className="rounded-xl border-white/80 bg-white/75 text-xs text-slate-600 hover:bg-white"
                  >
                    <Headphones className="mr-1.5 h-3.5 w-3.5" />
                    支付遇到问题？
                  </Button>
                </div>
              ) : null}
            </div>

            {/* 移动端方案 B 电子票据虚线裁切线与左右半圆凹口 */}
            <div className="relative flex h-6 items-center bg-white/55 lg:hidden">
              <span className="h-px w-full border-t border-dashed border-orange-200/90" />
              <span className="absolute -left-3 h-6 w-6 rounded-full border border-white/80 bg-[#f6f1ea]" />
              <span className="absolute -right-3 h-6 w-6 rounded-full border border-white/80 bg-[#f6f1ea]" />
            </div>

            {/* 右栏：桌面端方案 C 暖米金液态玻璃凭证侧栏 / 移动端方案 B 票据底部明细 */}
            <div className="flex flex-col justify-between gap-5 bg-gradient-to-br from-[#fff9f2]/85 via-[#fceddc]/75 to-[#f6e3cc]/70 px-5 pb-6 pt-3 backdrop-blur-2xl sm:px-7 lg:border-l lg:border-white/75 lg:px-6 lg:py-7">
              <div className="space-y-4">
                <div className="hidden lg:block">
                  <div className="text-[11px] font-bold tracking-wider text-[#9a3412]">订单付款摘要</div>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span
                      data-no-currency-convert="true"
                      className="text-3xl font-black tracking-tight tabular-nums text-slate-900"
                    >
                      {displayCashierAmountText}
                    </span>
                    <span className="text-xs font-semibold text-slate-500">
                      {fiatFeeEstimate ? "预计实付" : "应付总额"}
                    </span>
                  </div>
                  {fiatFeeEstimate ? (
                    <div
                      data-no-currency-convert="true"
                      data-testid="order-payment-fee-breakdown"
                      className="mt-1.5 text-[11px] leading-5 text-slate-600"
                    >
                      商品本金 ¥{fiatFeeEstimate.principal}
                      {Number(fiatFeeEstimate.siteFee) > 0 ? ` + 站内费 ¥${fiatFeeEstimate.siteFee}` : ""}
                      {Number(fiatFeeEstimate.buyerFeeEstimate) > 0 ? ` + 通道费约 ¥${fiatFeeEstimate.buyerFeeEstimate}` : ""}
                      （分步精确到分）
                    </div>
                  ) : null}
                </div>

                {/* 桌面端方案 C 独立磨砂倒计时卡 */}
                {session && !sessionPaymentBlocked ? (
                  <div className="hidden items-center justify-between rounded-2xl border border-white/90 bg-white/70 px-4 py-3 shadow-xs backdrop-blur-md lg:flex">
                    <div>
                      <div className="text-xs font-medium text-slate-500">支付剩余时间</div>
                      <div className="mt-0.5 text-[11px] text-slate-400">超时将自动关闭</div>
                    </div>
                    <div className="flex items-center gap-1.5 text-xl font-black tabular-nums tracking-tight text-[#c2410c]">
                      <Clock3 className="h-4 w-4 text-orange-500" />
                      <PaymentRemainingText expiresAt={session.expiresAt} />
                    </div>
                  </div>
                ) : null}

                {/* 商品 & 订单明细卡 */}
                <div data-no-currency-convert={fiatFeeEstimate ? "true" : undefined} className="space-y-2.5 rounded-2xl border border-white/90 bg-white/70 p-4 text-xs shadow-xs backdrop-blur-md">
                  <div className="rounded-xl border border-orange-100/80 bg-[#fffaf5] p-2.5">
                    <div className="font-bold leading-snug text-slate-900">{productName}</div>
                    {firstItem?.sku_title ? (
                      <div className="mt-0.5 text-[11px] text-slate-500">规格：{firstItem.sku_title}</div>
                    ) : null}
                  </div>
                  <Info label="订单编号" value={order.order_no} copyable onCopy={() => copyText(order.order_no)} />
                  {session?.sessionNo ? (
                    <Info label="支付单号" value={session.sessionNo} copyable onCopy={() => copyText(session.sessionNo)} />
                  ) : null}
                  <Info label="购买数量" value={`${firstItem?.quantity ?? 1} 件`} />
                  <Info label="商品本金" value={formatMoney(order.total_amount, order.currency)} />
                  {fiatFeeEstimate ? (
                    <Info label="预计手续费" value={`约 ¥${fiatFeeEstimate.totalFeeEstimate}（${fiatFeeEstimate.effectiveFeePercentLabel}）`} />
                  ) : null}
                  <Info
                    label={fiatFeeEstimate ? "收银台预计实付" : "应付金额"}
                    value={displayCashierAmountText}
                    strong
                  />
                  {session?.expiresAt ? <Info label="有效时间" value={formatDate(session.expiresAt)} /> : null}
                  <Info label="创建时间" value={formatDate(order.created_at)} />
                  <div className="flex items-center justify-between gap-3 border-t border-slate-100/80 pt-2">
                    <span className="text-muted-foreground">订单状态</span>
                    <Badge variant="outline" className={cn("text-xs", ORDER_STATUS_STYLES[orderStatus])}>
                      {getOrderStatusLabel(order.status)}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground">支付状态</span>
                    <Badge variant="outline" className={cn("text-xs", PAYMENT_STATUS_STYLES[normalizedPaymentStatus])}>
                      {getPaymentStatusLabel(order.payment_status)}
                    </Badge>
                  </div>
                </div>
                <OrderAddonsSummaryCard order={order} compact />
              </div>

              <div className="space-y-3">
                <div className="rounded-xl border border-rose-200/80 bg-rose-50/75 px-3 py-2 text-[11.5px] leading-5 text-rose-800">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold">
                      如有未发货或售后问题请直接联系本站客服，切勿点击账单「对订单有疑问」发起通道投诉。
                    </span>
                    <button
                      type="button"
                      onClick={() => setSafetyNoticeOpen(true)}
                      className="shrink-0 font-bold text-rose-700 underline underline-offset-2 hover:text-rose-900"
                    >
                      查看提示
                    </button>
                  </div>
                </div>
                <div className="text-[11.5px] leading-5 text-slate-600">
                  🔒 安全加密收银通道 · 付款成功后页面自动切换并展示交付内容。
                </div>

                {/* 移动端方案 B 底部操作按钮 */}
                {session && !sessionPaymentBlocked ? (
                  <div className="flex items-center gap-2.5 lg:hidden">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={refreshingStatus}
                      onClick={() => session.sessionNo && void handleManualRefreshStatus(session.sessionNo)}
                      className="flex-1 rounded-xl border-orange-200/80 bg-white/80 text-xs font-semibold text-[#c2410c]"
                    >
                      <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", refreshingStatus && "animate-spin")} />
                      {refreshingStatus ? "刷新中..." : "刷新状态"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={openPublicSupport}
                      className="flex-1 rounded-xl border-white/80 bg-white/75 text-xs text-slate-700"
                    >
                      <Headphones className="mr-1.5 h-3.5 w-3.5" />
                      在线客服
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>

            {normalizedPaymentStatus === "paid" ? (
              <SecureOrderDelivery
                className="lg:col-span-2"
                orderNo={order.order_no}
                paymentStatus={order.payment_status}
                orderStatus={order.status}
                fulfillmentStatus={order.fulfillment_status}
                deliveryStatus={order.order_deliveries?.[0]?.delivery_status}
                deliveryType={rawDeliveryType}
                fallbackProductName={productName}
                pollUntilDelivered
                onDelivered={() => loadOrder({ silent: true })}
              />
            ) : null}
          </div>
        )}
      </StorefrontScrollFadePanel>
      <FiatPaymentSafetyNoticeModal
        open={safetyNoticeOpen && isPendingFiatCheckout}
        onAcknowledge={() => {
          setSafetyNoticeAckKey(currentNoticeKey);
          setSafetyNoticeOpen(false);
        }}
        amountDisplay={order ? displayCashierAmountText : null}
        referenceNo={order?.order_no ?? orderNo}
        channelLabel={fiatVisual.label}
      />
    </PublicLayout>
  );
}
