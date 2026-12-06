"use client";

import Link from "next/link";
import { toast } from "sonner";
import {
  BookOpen,
  CheckCircle2,
  Clock3,
  Copy,
  ExternalLink,
  Headphones,
  Loader2,
  PackageCheck,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
} from "lucide-react";
import { SecureOrderDelivery } from "@/components/account/orders/SecureOrderDelivery";
import PublicLayout from "@/components/layout/PublicLayout";
import { PaymentRemainingText } from "@/components/payment/PaymentCountdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  getOrderStatusLabel,
  getPaymentStatusLabel,
  ORDER_STATUS_STYLES,
  PAYMENT_STATUS_STYLES,
} from "@/lib/orders/order-status";
import { getQrPayloadOpenAction } from "@/lib/payments/payment-artifact-presentation.mjs";
import { submitPaymentForm } from "@/lib/payments/submit-payment-form.mjs";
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
import { useOrderPayment } from "@/hooks/payment/useOrderPayment";

export function OrderPaymentPage({ orderNo }: { orderNo: string }) {
  const {
    order,
    channels,
    selectedChannel,
    setSelectedChannel,
    session,
    setSession,
    paymentStatus,
    setPaymentStatus,
    bep20Session,
    bep20ExpiredByClock,
    txHash,
    setTxHash,
    verifyingTx,
    switchingChain,
    loading,
    creatingSession,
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

  return (
    <PublicLayout
      viewportLocked
      mobileNavigationUntilLg
      contentClassName="p-0 max-w-none flex flex-col min-h-0"
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-6 md:py-6">
        <div
          className={cn(
            "mx-auto flex min-h-full w-full flex-col justify-center",
            isUsdtOrderStage
              ? "max-w-[1100px] space-y-3"
              : "max-w-5xl space-y-4"
          )}
        >
        {!isPaidSuccessView ? (
          isChainOrder && order ? (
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
                      : "锁定汇率与精确尾数 · 链上确认后自动发货"}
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
          ) : (
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold text-foreground">收银台</h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  选择已开放的支付方式，创建真实支付会话后完成付款。
                </p>
              </div>
              {order ? (
                <Button variant="outline" asChild>
                  <Link href={`/account/orders/${encodeURIComponent(order.order_no)}`}>返回订单</Link>
                </Button>
              ) : null}
            </div>
          )
        ) : null}

        {error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        ) : null}

        {loading ? (
          <Card>
            <CardContent className="p-6 text-sm text-muted-foreground">正在读取订单...</CardContent>
          </Card>
        ) : !order ? (
          <Card>
            <CardContent className="space-y-4 p-6 text-center">
              <div className="text-sm text-muted-foreground">订单不存在或无权访问。</div>
              <Button variant="outline" onClick={() => void loadOrder()}>
                <RefreshCw className="mr-2 h-4 w-4" />
                重新加载
              </Button>
            </CardContent>
          </Card>
        ) : isPaidSuccessView ? (
          <div data-testid="payment-success-delivery-view" className="space-y-4">
            {/* 通用支付成功顶部英雄横幅 */}
            <section className="relative overflow-hidden rounded-[26px] border border-emerald-200/80 bg-gradient-to-br from-emerald-50/90 via-white to-[#fff7ee] p-5 shadow-[0_14px_38px_-24px_rgba(16,120,80,0.28)] sm:p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3.5 sm:items-center">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-md shadow-emerald-500/25">
                    {isDeliveredOrder ? (
                      <PackageCheck className="h-6 w-6" />
                    ) : (
                      <CheckCircle2 className="h-6 w-6" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h1 className="text-xl font-black tracking-tight text-slate-900 sm:text-2xl">
                        {isDeliveredOrder
                          ? "支付成功 · 已完成交付"
                          : isShippingDeliveryOrder
                            ? "支付成功 · 待安排物流发货"
                            : isManualDeliveryOrder
                              ? "支付成功 · 等待人工处理"
                              : "支付成功 · 正在为您交付"}
                      </h1>
                      <span className="inline-flex items-center rounded-full bg-emerald-100/90 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                        {paymentMethodLabel}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-5 text-slate-600 sm:text-sm">
                      {isDeliveredOrder
                        ? "交付内容已在下方就绪，请点击显示或一键复制并妥善保存。"
                        : isShippingDeliveryOrder
                          ? "您的实物订单已确认收款，我们将尽快安排物流发出，发货后可在订单详情查看快递单号。"
                          : isManualDeliveryOrder
                            ? "您的订单已确认收款，将由客服按顺序为您人工交付，请留意站内订单状态与预留邮箱。"
                            : "系统已确认收款，正在自动提取并校验商品交付内容，通常几秒内完成。"}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                  <Button variant="outline" size="sm" className="h-9 rounded-xl border-orange-200 bg-white/90 text-xs font-semibold hover:bg-orange-50" asChild>
                    <Link href={`/account/orders/${encodeURIComponent(order.order_no)}`}>订单详情</Link>
                  </Button>
                  <Button variant="outline" size="sm" className="h-9 rounded-xl border-orange-200 bg-white/90 text-xs font-semibold hover:bg-orange-50" asChild>
                    <Link href="/products/all">
                      <ShoppingBag className="mr-1.5 h-3.5 w-3.5 text-primary" />
                      继续逛逛
                    </Link>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={openPublicSupport}
                    className="h-9 rounded-xl bg-gradient-to-r from-[#e67b39] to-[#d96727] text-xs font-semibold text-white shadow-sm hover:opacity-95"
                  >
                    <Headphones className="mr-1.5 h-3.5 w-3.5" />
                    在线客服
                  </Button>
                </div>
              </div>
            </section>

            {/* 通用双栏主区：左侧核心交付区 + 右侧订单凭证摘要 */}
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1.45fr)_370px]">
              <div className="min-w-0 space-y-4">
                {isChainOrder && bep20Session?.overpaymentCredit ? (
                  <div className="rounded-[22px] border border-emerald-200 bg-emerald-50/90 p-4 text-sm leading-6 text-emerald-900 shadow-xs">
                    <div className="flex items-center gap-2 font-bold">
                      <Sparkles className="h-4 w-4 text-emerald-600" />
                      超额付款已自动折算入账
                    </div>
                    <p className="mt-1 text-xs leading-5 text-emerald-800 sm:text-sm">
                      链上超额到账 <strong>{bep20Session.overpaymentCredit.overpaidUsdt} USDT</strong>，已按锁定汇率折算为{" "}
                      <strong>¥{bep20Session.overpaymentCredit.creditedCny}</strong> 站内余额。
                    </p>
                    <div className="mt-1 text-[11px] text-emerald-700">
                      入账时间：{formatDate(bep20Session.overpaymentCredit.processedAt)}
                    </div>
                  </div>
                ) : null}

                <div className="rounded-[22px] border border-orange-100/90 bg-[#fffaf5] px-4 py-3.5 text-xs leading-6 text-slate-600">
                  <div className="flex items-center gap-1.5 font-bold text-[#9a552b]">
                    <ShieldCheck className="h-4 w-4 text-primary" />
                    交付与售后核验提醒
                  </div>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4">
                    <li>数字卡密与账号属于一次性商品，收到后请第一时间登录或兑换核验。</li>
                    <li>所有历史已购交付内容均可在左侧「订单查询」随时回查，无需担心关闭页面丢失。</li>
                    <li>如交付内容超过 1 分钟未刷新，请点击下方「刷新交付信息」，或携带订单编号联系在线客服。</li>
                    {orderProductLinks.detailHref || orderProductLinks.tutorial ? (
                      <li>
                        使用前建议先核对本商品说明与指引：
                        <span className="ml-1 inline-flex flex-wrap items-center gap-2.5 align-middle">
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
                        </span>
                      </li>
                    ) : null}
                  </ul>
                </div>

                {isManualDeliveryOrder ? (
                  <div className="space-y-3 rounded-[26px] border border-orange-200/90 bg-gradient-to-br from-orange-50/90 via-amber-50/75 to-white/80 p-5 shadow-[0_14px_38px_-24px_rgba(133,82,43,0.24)] backdrop-blur-xl">
                    <div className="flex items-center gap-2 text-base font-extrabold text-[#9a3412]">
                      <Headphones className="h-5 w-5 text-orange-600" />
                      <span>下一步：请联系在线客服安排人工发货</span>
                    </div>
                    <p className="text-xs leading-6 text-slate-700 sm:text-sm">
                      本商品由客服人工一对一办理/发货，请复制下方含订单号的对接话术并立即联系在线客服登记处理：
                    </p>
                    <div className="rounded-xl border border-orange-200/80 bg-white/90 px-3.5 py-2.5 text-xs leading-5 text-slate-800 select-text">
                      {`您好，我已下单【${order.order_no}】，商品：${firstItem?.product_name ?? "订单商品"}，请帮我安排人工处理/发货～`}
                    </div>
                    <div className="flex flex-wrap gap-2.5 pt-1">
                      <Button
                        type="button"
                        onClick={openPublicSupport}
                        className="rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-xs font-bold text-white shadow-sm hover:from-orange-600 hover:to-orange-700"
                      >
                        <Headphones className="mr-1.5 h-4 w-4" />
                        立即联系在线客服
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() =>
                          copyText(`您好，我已下单【${order.order_no}】，商品：${firstItem?.product_name ?? "订单商品"}，请帮我安排人工处理/发货～`)
                        }
                        className="rounded-xl border-orange-200/90 bg-white/85 text-xs font-semibold text-slate-800 hover:bg-white"
                      >
                        复制对接话术
                      </Button>
                    </div>
                  </div>
                ) : (
                  <SecureOrderDelivery
                    className="!rounded-[26px] border-white/85 bg-white/75 p-5 shadow-[0_12px_34px_-22px_rgba(133,82,43,0.2)] backdrop-blur-xl sm:p-6"
                    orderNo={order.order_no}
                    paymentStatus={order.payment_status}
                    orderStatus={order.status}
                    fulfillmentStatus={order.fulfillment_status}
                    deliveryStatus={order.order_deliveries?.[0]?.delivery_status}
                    deliveryType={order.delivery_type ?? firstItem?.delivery_type}
                    pollUntilDelivered
                    onDelivered={() => loadOrder({ silent: true })}
                  />
                )}
              </div>

              <Card className="h-fit !rounded-[26px] border-[#f0e4d8] bg-white/95 shadow-[0_12px_34px_-22px_rgba(133,82,43,0.2)]">
                <CardHeader className="border-b border-orange-100/70 pb-3.5">
                  <CardTitle className="flex items-center justify-between text-base font-bold text-slate-900">
                    <span>订单凭证摘要</span>
                    <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-[11px] font-bold text-emerald-700">
                      已确认收款
                    </Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 pt-4 text-sm">
                  <div className="rounded-xl border border-orange-100/80 bg-[#fffaf5] p-3">
                    <div className="font-bold leading-snug text-slate-900">{firstItem?.product_name ?? "订单商品"}</div>
                    {firstItem?.sku_title ? (
                      <div className="mt-1 text-xs text-slate-500">规格：{firstItem.sku_title}</div>
                    ) : null}
                  </div>
                  <Info label="订单编号" value={order.order_no} copyable onCopy={() => copyText(order.order_no)} />
                  <Info label="购买数量" value={`${firstItem?.quantity ?? 1} 件`} />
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
                  <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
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
                </CardContent>
              </Card>
            </div>
          </div>
        ) : isChainOrder ? (
          <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
            <div className="rounded-3xl border border-[#f0e4d8] bg-white/95 p-4 shadow-[0_20px_50px_-24px_rgba(133,82,43,0.18)] sm:p-5">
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

            <div className="flex h-fit flex-col justify-between rounded-3xl border border-[#f0e4d8] bg-white/95 p-5 shadow-[0_20px_50px_-24px_rgba(133,82,43,0.18)] sm:p-6">
              <div>
                <h2 className="text-base font-bold text-slate-900">付款摘要</h2>
                <div className="mt-3 rounded-2xl border border-orange-100/80 bg-[#fffaf5] p-3">
                  <div className="text-xs font-bold leading-snug text-slate-900">{firstItem?.product_name ?? "订单商品"}</div>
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
                  {bep20Session?.exchangeRate ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">锁定汇率</span>
                      <span className="font-semibold text-slate-700">1 USDT = {bep20Session.exchangeRate} CNY</span>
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
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <ShieldCheck className="h-5 w-5 text-primary" />
                  支付方式
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                {normalizedPaymentStatus === "paid" ? (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
                    支付成功，正在准备交付内容
                  </div>
                ) : !canPay ? (
                  <div className="rounded-xl border bg-slate-50 p-4 text-sm text-muted-foreground">
                    当前订单状态不允许继续付款。
                  </div>
                ) : channels.length === 0 ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                    暂无已开放的支付方式，请稍后再试或联系在线客服。
                  </div>
                ) : (
                  <>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {channels.filter((channel) => !preferredExternalChannel || (channel.code || channel.channel_code) === preferredExternalChannel).map((channel) => {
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
                              "rounded-xl border p-3 text-left text-sm transition-colors",
                              selected ? "border-primary bg-orange-50 text-primary" : "border-border bg-white hover:border-primary/50"
                            )}
                          >
                            <div className="font-medium">{channel.display_name || channel.name || code}</div>
                            <div className="mt-1 text-xs text-muted-foreground">
                              {channel.currency || "CNY"}
                              {channel.network ? ` · ${channel.network}` : ""}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {!sessionPaymentBlocked ? (
                      <Button
                        type="button"
                        disabled={!selectedChannel || creatingSession}
                        onClick={() => createSession()}
                        className="min-h-11"
                      >
                        {creatingSession ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                        {session ? "重新获取支付信息" : "创建支付会话"}
                      </Button>
                    ) : null}
                  </>
                )}

                {session ? (
                  <div className="space-y-4 rounded-xl border bg-slate-50 p-4">
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="text-muted-foreground">支付状态</span>
                      <Badge variant="outline">{getStatusText(currentStatus)}</Badge>
                    </div>
                    <Info label="支付单号" value={session.sessionNo} copyable onCopy={() => copyText(session.sessionNo)} />
                    <Info label="支付金额" value={formatMoney(session.payableAmount, session.currency)} strong />
                    {session.providerExternalFeeDisclosure ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-900">{session.providerExternalFeeDisclosure}</div> : null}
                    <Info label="支付币种" value={session.currency} />
                    {session.network ? <Info label="网络" value={session.network} /> : null}
                    <Info label="有效时间" value={formatDate(session.expiresAt)} />
                    <div className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm text-muted-foreground">
                      <Clock3 className="h-4 w-4" />
                      <PaymentRemainingText expiresAt={session.expiresAt} prefix="剩余 " />
                    </div>

                    {!sessionPaymentBlocked && session.qrCodeValue ? (
                      <LocalPaymentQr
                        value={session.qrCodeValue}
                        channelCode={selectedChannel}
                        clientDevice={session.clientDevice}
                      />
                    ) : null}

                    {!sessionPaymentBlocked && session.walletAddress ? (
                      <Info
                        label="收款地址"
                        value={session.walletAddress}
                        copyable
                        onCopy={() => copyText(session.walletAddress!)}
                      />
                    ) : null}

                    {!sessionPaymentBlocked && session.paymentUrl ? (
                      <Button asChild>
                        <a href={session.paymentUrl} target="_blank" rel="noreferrer">
                          打开支付页面
                        </a>
                      </Button>
                    ) : null}

                    {!sessionPaymentBlocked && session.submitForm ? (
                      <Button type="button" onClick={() => submitPaymentForm(session.submitForm)}>
                        打开支付页面
                      </Button>
                    ) : null}

                    {!sessionPaymentBlocked && session.deepLinkUrl ? (
                      <Button asChild variant="outline">
                        <a href={session.deepLinkUrl}>{selectedChannel === "wechat" ? "打开微信支付" : (selectedChannel === "alipay" || selectedChannel === "alipay_invoice") ? "打开支付宝支付" : "在支付客户端中打开"}</a>
                      </Button>
                    ) : null}

                    {sessionPaymentBlocked ? (
                      <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                        <div>该支付会话已超时关闭，不能继续扫码或付款。如您已完成付款，请携带订单编号联系在线客服或提交工单核实处理。</div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button type="button" size="sm" onClick={openPublicSupport}>
                            <Headphones className="mr-1.5 h-3.5 w-3.5" />
                            联系在线客服
                          </Button>
                          <Button asChild size="sm" variant="outline">
                            <Link href="/faq">提交工单</Link>
                          </Button>
                        </div>
                      </div>
                    ) : !session.qrCodeValue && !session.qrCodeUrl && !session.walletAddress && !session.paymentUrl && !session.deepLinkUrl && !session.submitForm ? (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                        该支付方式暂未返回可展示的支付信息，请更换支付方式或稍后重试。
                      </div>
                    ) : null}

                    <Button
                      variant="outline"
                      disabled={refreshingStatus}
                      onClick={() => session.sessionNo && void handleManualRefreshStatus(session.sessionNo)}
                    >
                      <RefreshCw className={cn("mr-2 h-4 w-4", refreshingStatus && "animate-spin")} />
                      {refreshingStatus ? "刷新中..." : "刷新支付状态"}
                    </Button>
                  </div>
                ) : selectedChannelInfo?.configured === false ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                    该支付方式暂未开放。
                  </div>
                ) : null}
              </CardContent>
            </Card>

            <Card className="h-fit">
              <CardHeader>
                <CardTitle className="text-base">订单摘要</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="font-medium text-foreground">{firstItem?.product_name ?? "订单商品"}</div>
                {firstItem?.sku_title ? <Info label="规格" value={firstItem.sku_title} /> : null}
                <Info label="订单编号" value={order.order_no} copyable onCopy={() => copyText(order.order_no)} />
                <Info label="数量" value={String(firstItem?.quantity ?? 1)} />
                <Info label="应付金额" value={formatMoney(order.total_amount, order.currency)} strong />
                <Info label="创建时间" value={formatDate(order.created_at)} />
                <div className="flex items-center justify-between gap-3 pt-2">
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
              </CardContent>
            </Card>

            {isChainOrder ? (
              <Bep20PaymentNoticeCard isTrc20={isTrc20Order} />
            ) : null}

            {normalizedPaymentStatus === "paid" ? (
              <SecureOrderDelivery
                className="lg:col-span-2"
                orderNo={order.order_no}
                paymentStatus={order.payment_status}
                orderStatus={order.status}
                fulfillmentStatus={order.fulfillment_status}
                deliveryStatus={order.order_deliveries?.[0]?.delivery_status}
                deliveryType={order.delivery_type ?? firstItem?.delivery_type}
                pollUntilDelivered
                onDelivered={() => loadOrder({ silent: true })}
              />
            ) : null}
          </div>
        )}
        </div>
      </div>
    </PublicLayout>
  );
}


