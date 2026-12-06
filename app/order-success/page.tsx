"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, Clipboard, ClipboardList, Home, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import PublicLayout from "@/components/layout/PublicLayout";
import { SecureOrderDelivery } from "@/components/account/orders/SecureOrderDelivery";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getOrderErrorMessage } from "@/lib/orders/order-queries";
import { formatCustomerVisibleOrderNote } from "@/lib/orders/order-note-display.mjs";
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
import { cn } from "@/lib/utils";

function formatMoney(value: number | string | null | undefined) {
  return `¥${Number(value ?? 0).toFixed(2)}`;
}

function getDeliveryLabel(deliveryType: string | null | undefined) {
  if (deliveryType === "automatic") return "自动发货";
  if (deliveryType === "shipping") return "物流发货";
  if (deliveryType === "card") return "卡密交付";
  if (deliveryType === "account") return "账号交付";
  return "人工处理";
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
  const quantity = firstItem?.quantity ?? 1;
  const orderStatus = normalizeOrderStatus(order?.status);
  const paymentStatus = normalizePaymentStatus(order?.payment_status);
  const isShippingOrder = normalizeOrderItemDeliveryType(order?.delivery_type ?? firstItem?.delivery_type) === "physical";
  const visibleCustomerNote = formatCustomerVisibleOrderNote(order?.customer_note);

  const handleDelivered = useCallback(() => {
    if (orderStatus === "delivered" || orderStatus === "completed") return;
    void loadOrder({ silent: true });
  }, [loadOrder, orderStatus]);

  async function copyOrderNo() {
    if (!order?.order_no) return;
    try { await navigator.clipboard.writeText(order.order_no); toast.success("订单编号已复制"); }
    catch { toast.error("复制失败，请手动复制"); }
  }

  return (
    <PublicLayout>
      <div className="mx-auto max-w-2xl">
        <Card>
          <CardContent className="p-6 text-center">
            <div
              className={`mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full ${
                ["cancelled", "expired", "failed", "refunded"].includes(orderStatus)
                  ? "bg-amber-50"
                  : "bg-green-50"
              }`}
            >
              <CheckCircle2
                className={`h-8 w-8 ${
                  ["cancelled", "expired", "failed", "refunded"].includes(orderStatus)
                    ? "text-amber-600"
                    : "text-green-600"
                }`}
              />
            </div>

            <h1 className="mb-3 text-xl font-bold text-foreground">
              {orderStatus === "refunded"
                ? "订单已退款"
                : orderStatus === "cancelled"
                  ? "订单已取消"
                  : orderStatus === "expired"
                    ? "订单已过期"
                    : orderStatus === "failed"
                      ? "订单处理异常"
                      : paymentStatus === "paid" || paymentStatus === "partially_refunded"
                        ? orderStatus === "delivered" || orderStatus === "completed"
                          ? "支付成功，商品已发货"
                          : "支付成功"
                        : "订单创建成功"}
            </h1>
            <p className="mb-6 text-sm leading-6 text-muted-foreground">
              {orderStatus === "refunded"
                ? "该订单已完成退款处理，如需帮助请联系在线客服。"
                : orderStatus === "cancelled" || orderStatus === "expired"
                  ? "该订单未在有效期内完成支付，已自动关闭；如需购买请返回重新下单。"
                  : orderStatus === "failed"
                    ? "该订单支付或履约遇到异常，请携带订单编号联系在线客服核查。"
                    : paymentStatus === "paid" || paymentStatus === "partially_refunded"
                      ? isShippingOrder
                        ? "支付已确认，我们将尽快为您安排物流发货，您可在「订单查询」随时追踪进度。"
                        : "支付已确认，卡密 / 账号内容将直接显示在下方并同步发送至您的接收邮箱，请及时复制保存并核验。"
                      : "订单已创建，请尽快完成支付；支付完成后系统将自动发货并展示交付内容。"}
            </p>

            {loading ? (
              <div className="rounded-xl border bg-slate-50 p-6 text-sm text-muted-foreground">
                正在读取订单...
              </div>
            ) : error ? (
              <div className="space-y-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                <div>{error}</div>
                <Button type="button" variant="outline" size="sm" onClick={() => void loadOrder()}>
                  <RefreshCw className="mr-2 h-4 w-4" />
                  重新加载
                </Button>
              </div>
            ) : order ? (
              <>
                {(paymentStatus === "paid" || paymentStatus === "partially_refunded") &&
                orderStatus !== "refunded" &&
                !isShippingOrder ? (
                  <SecureOrderDelivery
                    orderNo={order.order_no}
                    paymentStatus={order.payment_status}
                    orderStatus={order.status}
                    fulfillmentStatus={order.fulfillment_status}
                    deliveryStatus={firstItem?.delivery_status ?? order.order_deliveries?.[0]?.delivery_status ?? null}
                    deliveryType={order.delivery_type ?? firstItem?.delivery_type}
                    fallbackProductName={productName}
                    pollUntilDelivered
                    onDelivered={handleDelivered}
                    className="mb-6 text-left shadow-sm"
                  />
                ) : null}

                <div className="mb-6 space-y-3 rounded-xl border border-slate-100 bg-slate-50/60 p-4 text-left">
                  <div className="flex items-center justify-between gap-4 text-sm">
                    <span className="text-muted-foreground">订单编号</span>
                    <button
                      type="button"
                      onClick={copyOrderNo}
                      className="inline-flex min-w-0 items-center gap-2 rounded-md px-2 py-1 font-mono font-medium text-foreground transition-colors hover:bg-muted"
                    >
                      <span className="truncate">{order.order_no}</span>
                      <Clipboard className="h-3.5 w-3.5 shrink-0" />
                    </button>
                  </div>
                  <InfoRow label="下单时间" value={formatDate(order.created_at)} />
                  <InfoRow label="商品名称" value={productName} />
                  <InfoRow label="购买数量" value={String(quantity)} />
                  <InfoRow label="订单金额" value={formatMoney(order.total_amount)} primary />
                  <div className="flex justify-between gap-4 text-sm">
                    <span className="text-muted-foreground">订单状态</span>
                    <Badge variant="outline" className={cn("text-xs", ORDER_STATUS_STYLES[orderStatus])}>
                      {getOrderStatusLabel(order.status)}
                    </Badge>
                  </div>
                  <div className="flex justify-between gap-4 text-sm">
                    <span className="text-muted-foreground">支付状态</span>
                    <Badge variant="outline" className={cn("text-xs", PAYMENT_STATUS_STYLES[paymentStatus])}>
                      {getPaymentStatusLabel(order.payment_status)}
                    </Badge>
                  </div>
                  <InfoRow
                    label="交付方式"
                    value={getDeliveryLabel(order.delivery_type ?? firstItem?.delivery_type)}
                  />
                  {isShippingOrder ? <InfoRow label="收货信息" value={formatShippingAddress(order)} /> : null}
                  {visibleCustomerNote ? <InfoRow label="订单备注" value={visibleCustomerNote} /> : null}
                </div>
              </>
            ) : (
              <div className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
                订单不存在或无权限查看。
              </div>
            )}

            <div className="flex items-center justify-center gap-3">
              <Button variant="outline" asChild>
                <Link href="/account/orders">
                  <ClipboardList className="mr-2 h-4 w-4" />
                  订单查询
                </Link>
              </Button>
              <Button asChild>
                <Link href="/">
                  <Home className="mr-2 h-4 w-4" />
                  返回商城
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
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
    <div className="flex justify-between gap-4 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("whitespace-pre-line text-right font-medium", primary && "font-bold text-primary")}>
        {value}
      </span>
    </div>
  );
}
