"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Clipboard, ClipboardList, RefreshCcw } from "lucide-react";
import { toast } from "sonner";

import styles from "@/components/account/orders/OrdersGlass.module.css";

import { Bep20OrderPaymentSummary } from "@/components/account/orders/Bep20OrderPaymentSummary";
import { OrderAddonsSummaryCard } from "@/components/orders/OrderAddonsSummaryCard";
import { WhiteLabelReceiptButton } from "@/components/orders/WhiteLabelReceiptModal";
import { SecureOrderDelivery } from "@/components/account/orders/SecureOrderDelivery";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GlassConfirmDialog } from "@/components/ui/GlassConfirmDialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getOrderErrorMessage } from "@/lib/orders/order-queries";
import {
  canUserCancelOrder,
  getBep20PaymentAction,
  getBep20PaymentNotice,
  getOrderStatusLabel,
  getUserOrderDisplayStatus,
  normalizeOrderStatus,
  normalizePaymentStatus,
} from "@/lib/orders/order-status";
import type { OrderRecord } from "@/lib/orders/order-types";
import { cn } from "@/lib/utils";

type OrderDetailResponse = {
  order?: OrderRecord;
  error?: string;
};

type OrderActionResponse = {
  ok?: boolean;
  error?: string | { message?: string | null } | null;
  message?: string | null;
  code?: string | null;
};

function formatMoney(value: number | string | null | undefined, currency = "CNY") {
  const amount = Number(value ?? 0);
  const symbol = currency === "CNY" ? "¥" : `${currency} `;
  return `${symbol}${amount.toFixed(2)}`;
}

function formatDate(value?: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

function getSafeOrderActionMessage(payload: OrderActionResponse | null | undefined, fallback: string) {
  if (!payload) return fallback;
  if (payload.error && typeof payload.error === "object" && typeof payload.error.message === "string" && payload.error.message.trim()) {
    return payload.error.message.trim();
  }
  if (typeof payload.message === "string" && payload.message.trim()) return payload.message.trim();
  if (typeof payload.error === "string" && payload.error.trim()) return payload.error.trim();
  return fallback;
}

export default function AccountOrderDetailPage() {
  const params = useParams<{ orderNo: string }>();
  const router = useRouter();
  const orderNo = decodeURIComponent(params.orderNo);
  const [order, setOrder] = useState<OrderRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [canceling, setCanceling] = useState(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);

  const loadOrder = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(orderNo)}`, { cache: "no-store" });
      if (response.status === 401) {
        const redirectTarget = encodeURIComponent(`/account/orders/${encodeURIComponent(orderNo)}`);
        router.replace(`/login?redirect=${redirectTarget}`);
        return;
      }
      const data = (await response.json().catch(() => ({}))) as OrderDetailResponse;
      if (!response.ok || !data.order) {
        throw new Error(data.error || "订单加载失败");
      }
      setOrder(data.order);
    } catch (err) {
      setError(getOrderErrorMessage(err));
      setOrder(null);
    } finally {
      setLoading(false);
    }
  }, [orderNo]);

  useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  const paymentStatus = normalizePaymentStatus(order?.payment_status);
  const canCancel = order ? canUserCancelOrder(order.status) && paymentStatus === "unpaid" : false;
  const paymentAction = order ? getBep20PaymentAction(order) : null;
  const paymentNotice = order ? getBep20PaymentNotice(order) : null;
  const isBep20Order = ["usdt_bep20", "usdt_trc20"].includes(String(order?.payment_method ?? "").toLowerCase());
  const canResumeNonChainPay = Boolean(
    order &&
    !isBep20Order &&
    normalizeOrderStatus(order.status) === "pending_payment" &&
    paymentStatus === "unpaid"
  );
  const displayStatus = order ? getUserOrderDisplayStatus(order) : null;

  function cancelOrder() {
    if (!order || !canCancel || canceling) return;
    setCancelConfirmOpen(true);
  }

  async function executeCancelOrder() {
    if (!order || !canCancel || canceling) return;
    setCancelConfirmOpen(false);
    setCanceling(true);
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(order.order_no)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "用户主动取消" }),
      });
      const data = (await response.json().catch(() => ({}))) as OrderActionResponse;
      if (!response.ok || data.ok === false) {
        throw new Error(getSafeOrderActionMessage(data, "订单取消失败，请稍后重试"));
      }
      toast.success("订单已取消");
      await loadOrder();
      router.refresh();
    } catch (err) {
      toast.error(getOrderErrorMessage(err, "订单取消失败，请稍后重试"));
    } finally {
      setCanceling(false);
    }
  }

  async function copyOrderNo() {
    if (!order) return;
    try {
      await navigator.clipboard.writeText(order.order_no);
      toast.success("订单编号已复制");
    } catch {
      toast.error("复制失败，请手动复制");
    }
  }

  return (
      <div className={cn(styles.page, "mx-auto flex h-auto max-w-7xl flex-col gap-4 overflow-visible px-2 py-2 sm:px-5 sm:py-4 xl:h-[calc(100dvh-78px)] xl:overflow-hidden")}>
        <div className={cn(styles.headerGlass, "flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-[22px] px-4 py-3 sm:px-6")}>
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              className="h-9 gap-1.5 rounded-full border-[#E6D3C1] bg-white/85 px-3.5 text-xs font-semibold text-[#3D2E24] hover:bg-white"
              onClick={() => router.back()}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              返回商城订单
            </Button>
            <div className="hidden items-center gap-2 sm:flex">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#E27B3B] to-[#BC4715] text-white">
                <ClipboardList className="h-4 w-4" />
              </span>
              <span className="font-mono text-xs font-semibold text-[#5C4B3E]">{orderNo}</span>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="h-9 gap-1.5 rounded-full border-[#E6D3C1] bg-white/85 px-3.5 text-xs font-semibold text-[#3D2E24] hover:bg-white"
            onClick={loadOrder}
            disabled={loading}
          >
            <RefreshCcw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            刷新状态
          </Button>
        </div>

        {loading ? (
          <Card className={cn(styles.panelGlass, "flex min-h-[360px] items-center justify-center rounded-[26px]")}>
            <div className="text-sm text-[#7A685B]">订单加载中...</div>
          </Card>
        ) : error ? (
          <Card className={cn(styles.panelGlass, "flex min-h-[360px] items-center justify-center rounded-[26px]")}>
            <div className="space-y-3 text-center">
              <div className="text-base font-bold text-[#1C1917]">订单加载失败</div>
              <div className="text-sm text-[#7A685B]">{error}</div>
              <Button className="rounded-full bg-[#1C1917] px-5 text-white hover:bg-[#C24D18]" onClick={loadOrder}>重试</Button>
            </div>
          </Card>
        ) : !order ? (
          <Card className={cn(styles.panelGlass, "flex min-h-[360px] items-center justify-center rounded-[26px]")}>
            <div className="space-y-3 text-center">
              <div className="text-base font-bold text-[#1C1917]">订单不存在</div>
              <Button className="rounded-full bg-[#1C1917] px-5 text-white hover:bg-[#C24D18]" asChild>
                <Link href="/account/orders">查看我的订单</Link>
              </Button>
            </div>
          </Card>
        ) : (
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-visible xl:grid-cols-[minmax(0,1fr)_360px] xl:overflow-hidden">
            <section className={cn(styles.orderScroll, "min-h-0 xl:overflow-y-auto xl:pr-1")}>
              <div className="space-y-4">
                <Card className={cn(styles.panelGlass, "rounded-[24px]")}>
                  <CardHeader className="pb-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <CardTitle className="text-xl font-bold text-[#1C1917]">订单详情</CardTitle>
                        <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-xs text-[#7A685B]">
                          <span>{order.order_no}</span>
                          <Button variant="ghost" size="sm" className="h-7 gap-1 rounded-full px-2.5 text-xs hover:bg-[#FAF1E6]" onClick={copyOrderNo}>
                            <Clipboard className="h-3.5 w-3.5" />
                            复制
                          </Button>
                        </div>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="grid gap-3 md:grid-cols-2">
                      <InfoCard label="订单金额" value={formatMoney(order.total_amount, order.currency)} />
                      <StatusInfoCard label="状态" value={displayStatus?.label ?? "—"} className={displayStatus?.className ?? ""} />
                    </div>
                  </CardContent>
                </Card>

                <Card className={cn(styles.panelGlass, "rounded-[24px]")}>
                  <CardHeader>
                    <CardTitle className="text-base font-bold text-[#1C1917]">订单商品</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {(order.order_items ?? []).length ? (
                      order.order_items!.map((item) => (
                        <div key={item.id} className="rounded-2xl border border-[#EAD8C8]/85 bg-white/85 p-4">
                          <div className="flex flex-col gap-2 text-sm md:grid md:grid-cols-[minmax(0,1fr)_120px_80px] md:items-center md:gap-3">
                            <div className="min-w-0">
                              <div className="font-semibold text-[#1C1917]" title={item.product_name}>{item.product_name}</div>
                              {item.sku_title ? <div className="mt-1 text-xs text-[#7A685B]">SKU：{item.sku_title}</div> : null}
                              {item.product_snapshot ? (
                                <div className="mt-1 text-xs text-[#8E7866]">商品快照已保存</div>
                              ) : null}
                            </div>
                            <div className="flex items-center justify-between border-t border-[#F1E6DB] pt-2 md:contents md:border-0 md:pt-0">
                              <div className="font-mono font-bold text-[#C24D18] md:text-center">{formatMoney(item.unit_price, order.currency)}</div>
                              <div className="font-mono text-sm text-[#7A685B] md:text-center">
                                × {item.quantity}
                              </div>
                            </div>
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="rounded-2xl border border-dashed border-[#EAD8C8] p-8 text-center text-sm text-[#8E7866]">
                        暂无商品明细
                      </div>
                    )}
                  </CardContent>
                </Card>

                <OrderAddonsSummaryCard order={order} />

                <Bep20OrderPaymentSummary order={order} onUpdated={loadOrder} />

                <SecureOrderDelivery
                  orderNo={order.order_no}
                  paymentStatus={order.payment_status}
                  orderStatus={order.status}
                  fulfillmentStatus={order.fulfillment_status}
                  deliveryStatus={order.order_deliveries?.[0]?.delivery_status}
                  deliveryType={order.delivery_type ?? order.order_items?.[0]?.delivery_type}
                />
              </div>
            </section>

            <aside className={cn(styles.orderScroll, "min-h-0 overflow-y-auto")}>
              <Card className={cn(styles.guideGlass, "rounded-[24px]")}>
                <CardHeader>
                  <CardTitle className="text-base font-bold text-[#1C1917]">订单操作</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {paymentAction && !isBep20Order ? (
                    <Button asChild className="h-10 w-full rounded-full bg-gradient-to-r from-[#D96325] to-[#BC4715] font-semibold text-white hover:brightness-105">
                      <Link href={`/payment?order=${encodeURIComponent(order.order_no)}`}>{paymentAction.label}</Link>
                    </Button>
                  ) : canResumeNonChainPay ? (
                    <Button asChild className="h-10 w-full rounded-full bg-[#1C1917] font-semibold text-white hover:bg-[#C24D18]">
                      <Link href={`/payment?order=${encodeURIComponent(order.order_no)}`}>继续支付</Link>
                    </Button>
                  ) : null}
                  {!paymentAction && !isBep20Order && paymentNotice ? (
                    <div className="rounded-2xl border border-amber-200 bg-amber-50/90 p-3 text-sm text-amber-800">
                      {paymentNotice}
                    </div>
                  ) : null}
                  <WhiteLabelReceiptButton
                    order={order}
                    label="英文电子收据 / Receipt"
                    className="h-10 w-full rounded-full border-[#E6D3C1] bg-white/85 font-semibold text-[#9a3412] hover:bg-orange-50"
                  />
                  <Button asChild variant="outline" className="h-10 w-full rounded-full border-[#E6D3C1] bg-white/85 font-semibold text-[#3D2E24] hover:bg-white">
                    <Link href="/account/orders">查看我的订单</Link>
                  </Button>
                  <Button asChild variant="outline" className="h-10 w-full rounded-full border-[#E6D3C1] bg-white/85 font-semibold text-[#3D2E24] hover:bg-white">
                    <Link href="/products/digital-accounts">返回商城</Link>
                  </Button>
                  {canCancel ? (
                    <Button variant="destructive" className="h-10 w-full rounded-full font-semibold" onClick={cancelOrder} disabled={canceling}>
                      {canceling ? "取消中..." : "取消订单"}
                    </Button>
                  ) : null}
                </CardContent>
              </Card>

              <Card className={cn(styles.guideGlass, "mt-4 rounded-[24px]")}>
                <CardHeader>
                  <CardTitle className="text-base font-bold text-[#1C1917]">状态记录</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {(order.order_status_logs ?? []).length ? (
                    order.order_status_logs!.map((log) => (
                      <div key={log.id} className="rounded-2xl border border-[#EAD8C8]/80 bg-white/80 p-3.5 text-sm">
                        <div className="font-semibold text-[#1C1917]">
                          {log.from_status ? getOrderStatusLabel(log.from_status) : "—"} → {log.to_status ? getOrderStatusLabel(log.to_status) : "—"}
                        </div>
                        <div className="mt-1 font-mono text-xs text-[#8E7866]">{formatDate(log.created_at)}</div>
                        {log.note ? <div className="mt-2 text-xs text-[#6B5A4D]">{log.note}</div> : null}
                      </div>
                    ))
                  ) : (
                    <div className="rounded-2xl border border-dashed border-[#EAD8C8] p-6 text-center text-sm text-[#8E7866]">
                      暂无状态记录
                    </div>
                  )}
                </CardContent>
              </Card>
            </aside>
          </div>
        )}
        <GlassConfirmDialog
          open={cancelConfirmOpen}
          onOpenChange={setCancelConfirmOpen}
          title="确认取消该订单吗？"
          description="取消后不能继续支付。"
          confirmLabel="确认取消订单"
          variant="destructive"
          loading={canceling}
          onConfirm={executeCancelOrder}
        />
      </div>
  );
}

function InfoCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-h-[88px] flex-col items-center justify-center rounded-2xl border border-[#EAD8C8]/85 bg-white/85 p-3 text-center">
      <div className="text-xs text-[#8E7866]">{label}</div>
      <div className="mt-2 truncate font-mono text-base font-extrabold text-[#C24D18]" title={value}>
        {value}
      </div>
    </div>
  );
}

function StatusInfoCard({ label, value, className }: { label: string; value: string; className: string }) {
  return (
    <div className="flex min-h-[88px] flex-col items-center justify-center rounded-2xl border border-[#EAD8C8]/85 bg-white/85 p-3 text-center">
      <div className="text-xs text-[#8E7866]">{label}</div>
      <Badge variant="outline" className={cn("mt-2 whitespace-nowrap rounded-full border px-3 py-0.5 text-xs font-semibold", className)}>
        {value}
      </Badge>
    </div>
  );
}

