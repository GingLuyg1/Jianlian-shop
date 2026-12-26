"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  Layers,
  Loader2,
  MapPin,
  Package,
  Phone,
  RefreshCcw,
  RotateCcw,
  Send,
  ShoppingBag,
  Sparkles,
  TicketPercent,
  Truck,
  User,
} from "lucide-react";
import { toast } from "sonner";

import OrderFulfillmentPanel from "@/components/admin/orders/OrderFulfillmentPanel";
import { AdminConfirmDialog } from "@/components/admin/v2/AdminConfirmDialog";
import { AdminDetailDrawer } from "@/components/admin/v2/AdminDetail";
import glass from "@/components/admin/v2/AdminPremiumGlass.module.css";
import { WhiteLabelReceiptButton } from "@/components/orders/WhiteLabelReceiptModal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { computeOrderRefundableProductCap } from "@/lib/addons/value-added-service";
import { statusLabel } from "@/lib/admin/display-labels";
import type {
  BusinessRelationGroup,
  BusinessTimelineEvent,
  OrderRelationCouponSummary,
  OrderRelationRefundRecord,
  OrderRelationsPayload,
} from "@/lib/admin/order-relations";
import { createSafeUuid } from "@/lib/browser/safe-storage";
import { getOrderErrorMessage } from "@/lib/orders/order-queries";
import { computeOrderRefundSummary } from "@/lib/orders/order-refund-display";
import {
  getOrderStatusLabel,
  getPaymentStatusLabel,
  normalizeOrderStatus,
  normalizePaymentStatus,
  ORDER_STATUS_STYLES,
  PAYMENT_STATUS_STYLES,
  type OrderStatus,
} from "@/lib/orders/order-status";
import type { OrderRecord } from "@/lib/orders/order-types";
import {
  COMMON_LOGISTICS_CARRIERS,
  isShippingOrderRecord,
  parseOrderShippingInfo,
} from "@/lib/orders/shipping-info";
import { getPaymentMethodLabel } from "@/lib/payments/payment-methods";
import { REFUND_STATUS_LABELS } from "@/lib/refunds/refund-utils";
import { cn } from "@/lib/utils";

export type AdminOrderDetailDrawerProps = {
  order: OrderRecord;
  onClose: () => void;
  onUpdated: (order: OrderRecord) => void;
  onRefresh: () => Promise<void>;
};

function formatMoney(value: number | string | null | undefined, currency = "CNY") {
  const n = Number(value ?? 0);
  const symbol = currency === "CNY" ? "¥" : currency ? `${currency} ` : "";
  return `${symbol}${Number.isFinite(n) ? n.toFixed(2) : "0.00"}`;
}

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });
}

function getDeliveryLabel(deliveryType: string | null | undefined) {
  if (deliveryType === "automatic") return "自动发货";
  if (deliveryType === "shipping") return "物流发货";
  if (deliveryType === "card") return "卡密交付";
  if (deliveryType === "account") return "账号交付";
  return "人工处理";
}

function getOrderNo(order: OrderRecord | null | undefined) {
  return order?.order_no || order?.id || "—";
}

function refundRecordStatusBadgeClass(status: string) {
  if (status === "succeeded") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (["requested", "reviewing", "approved", "processing"].includes(status)) {
    return "border-amber-200 bg-amber-50 text-amber-800";
  }
  if (["failed", "rejected"].includes(status)) return "border-rose-200 bg-rose-50 text-rose-700";
  return "border-slate-200 bg-slate-50 text-slate-600";
}

function refundChannelBadgeClass(channelKey: string) {
  if (channelKey === "balance") return "border-orange-200 bg-orange-50 text-orange-700";
  if (channelKey === "alipay") return "border-sky-200 bg-sky-50 text-sky-700";
  if (channelKey === "wechat") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (channelKey === "usdt") return "border-violet-200 bg-violet-50 text-violet-700";
  return "border-slate-200 bg-slate-100 text-slate-700";
}

export default function AdminOrderDetailDrawer(props: AdminOrderDetailDrawerProps) {
  const { order, onClose, onUpdated, onRefresh } = props;
  const [working, setWorking] = useState(false);
  const [relations, setRelations] = useState<OrderRelationsPayload | null>(null);
  const [relationsLoading, setRelationsLoading] = useState(true);
  const [relationsError, setRelationsError] = useState("");
  const [activeRelationTab, setActiveRelationTab] = useState<"relations" | "timeline">("relations");
  const [showEmptyGroups, setShowEmptyGroups] = useState(false);

  const orderStatus = normalizeOrderStatus(order.status);
  const paymentStatus = normalizePaymentStatus(order.payment_status);
  const isShippingOrder = useMemo(() => isShippingOrderRecord(order), [order]);
  const shipping = useMemo(() => parseOrderShippingInfo(order), [order]);
  const presetCarriers = useMemo(
    () => COMMON_LOGISTICS_CARRIERS.filter((item) => item !== "其他快递") as string[],
    []
  );

  const [carrierSelect, setCarrierSelect] = useState<string>("顺丰速运");
  const [customCarrier, setCustomCarrier] = useState<string>("");
  const [trackingNo, setTrackingNo] = useState<string>("");
  const [shippingNote, setShippingNote] = useState<string>("");
  const [sendShipEmail, setSendShipEmail] = useState<boolean>(true);
  const [shippingSubmitting, setShippingSubmitting] = useState<boolean>(false);

  useEffect(() => {
    const existingCarrier = shipping.carrier;
    if (!existingCarrier) {
      setCarrierSelect("顺丰速运");
      setCustomCarrier("");
    } else if (presetCarriers.includes(existingCarrier)) {
      setCarrierSelect(existingCarrier);
      setCustomCarrier("");
    } else {
      setCarrierSelect("其他快递");
      setCustomCarrier(existingCarrier);
    }
    setTrackingNo(shipping.trackingNo);
    setShippingNote(shipping.shippingNote);
    setSendShipEmail(!shipping.trackingNo);
  }, [order.id, order.updated_at, presetCarriers, shipping.carrier, shipping.shippingNote, shipping.trackingNo]);

  async function copyToClipboard(text: string, label: string) {
    if (!text.trim()) {
      toast.error(`暂无可复制的${label}`);
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`已复制${label}`);
    } catch {
      toast.error(`复制${label}失败，请手动选中复制`);
    }
  }

  const loadRelations = useCallback(async () => {
    setRelationsLoading(true);
    setRelationsError("");
    try {
      const response = await fetch(`/api/admin/orders/${order.id}/relations`, { cache: "no-store" });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || "关联业务读取失败");
      setRelations(payload);
    } catch (err) {
      setRelationsError(getOrderErrorMessage(err));
    } finally {
      setRelationsLoading(false);
    }
  }, [order.id]);

  useEffect(() => {
    void loadRelations();
  }, [loadRelations]);

  async function submitLogisticsShipment() {
    const effectiveCarrier = carrierSelect === "其他快递" ? customCarrier.trim() : carrierSelect.trim();
    const cleanTrackingNo = trackingNo.trim();
    if (!effectiveCarrier) {
      toast.error("请选择或填写快递公司");
      return;
    }
    if (!cleanTrackingNo) {
      toast.error("请填写快递单号");
      return;
    }
    setShippingSubmitting(true);
    try {
      const response = await fetch(`/api/admin/orders/${order.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ship_logistics",
          carrier: effectiveCarrier,
          tracking_no: cleanTrackingNo,
          shipping_note: shippingNote.trim() || null,
          send_email: sendShipEmail,
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || payload?.ok === false) {
        throw new Error(payload?.error || "物流发货提交失败");
      }
      const mergedOrder = payload?.order
        ? {
            ...order,
            ...payload.order,
            order_items: payload.order.order_items ?? order.order_items,
            items: payload.order.items ?? (order as unknown as { items?: unknown }).items,
          }
        : order;
      onUpdated(mergedOrder);
      void onRefresh();
      void loadRelations();
      if (sendShipEmail && payload?.emailSent) {
        toast.success(shipping.trackingNo ? "物流单号已更新并邮件通知买家" : "物流已确认发货并邮件通知买家");
      } else if (sendShipEmail && !payload?.emailSent) {
        toast.warning(
          `${shipping.trackingNo ? "物流单号已更新" : "物流已确认发货"}，但买家通知邮件发送未完成：${payload?.emailReason || "请检查邮件服务"}`
        );
      } else {
        toast.success(shipping.trackingNo ? "物流单号已更新" : "物流已确认发货");
      }
    } catch (err) {
      toast.error(getOrderErrorMessage(err));
    } finally {
      setShippingSubmitting(false);
    }
  }

  const [confirmAction, setConfirmAction] = useState<
    | { kind: "status"; nextStatus: OrderStatus }
    | { kind: "expire_unpaid" }
    | null
  >(null);
  const [refundDialogOpen, setRefundDialogOpen] = useState(false);
  const [refundMethodChoice, setRefundMethodChoice] = useState<"balance" | "external" | "snpay_api">("balance");
  const [externalRefundChannel, setExternalRefundChannel] = useState<"alipay" | "wechat" | "usdt" | "other">("alipay");
  const [externalRefundRefInput, setExternalRefundRefInput] = useState("");
  const [refundAmountInput, setRefundAmountInput] = useState("");
  const [refundReasonInput, setRefundReasonInput] = useState("");
  const [refundSubmitting, setRefundSubmitting] = useState(false);
  const refundRequestIdRef = useRef<string>("");

  async function executeStatusUpdate(nextStatus: OrderStatus, note: string) {
    setWorking(true);
    try {
      const response = await fetch(`/api/admin/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_status", status: nextStatus, admin_note: note.trim(), adminNote: note.trim() }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || "订单状态更新失败");
      const mergedOrder = payload?.order
        ? {
            ...order,
            ...payload.order,
            order_items: payload.order.order_items ?? order.order_items,
            items: payload.order.items ?? (order as unknown as { items?: unknown }).items,
          }
        : order;
      onUpdated(mergedOrder);
      setConfirmAction(null);
      toast.success("订单状态已更新");
      void loadRelations();
    } catch (err) {
      toast.error(getOrderErrorMessage(err));
    } finally {
      setWorking(false);
    }
  }

  async function executeExpireUnpaidOrder(note: string) {
    if (orderStatus !== "pending_payment" || paymentStatus !== "unpaid") {
      toast.error("只有未支付的待支付订单可以关闭");
      return;
    }
    setWorking(true);
    try {
      const response = await fetch(`/api/admin/orders/${order.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "expire_unpaid_order", note: note.trim() }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || payload?.result?.ok === false) {
        throw new Error(payload?.error || payload?.result?.message || "关闭未支付订单失败");
      }
      const nextOrder = {
        ...order,
        status: payload?.result?.code === "ALREADY_CANCELLED"
          ? order.status
          : "expired",
        payment_status: order.payment_status === "paid" ? order.payment_status : "failed",
        updated_at: new Date().toISOString(),
      } as OrderRecord;
      onUpdated(nextOrder);
      void onRefresh();
      setConfirmAction(null);
      toast.success("未支付订单已关闭，预留库存已按服务端结果释放");
      void loadRelations();
    } catch (err) {
      toast.error(getOrderErrorMessage(err));
    } finally {
      setWorking(false);
    }
  }

  const availableActions = useMemo(() => {
    const transitions: Record<OrderStatus, OrderStatus[]> = {
      pending_payment: ["cancelled", "failed"],
      paid: ["processing", "completed", "cancelled"],
      processing: ["completed", "cancelled", "failed"],
      delivered: [],
      completed: [],
      cancelled: [],
      expired: [],
      refunded: [],
      failed: ["processing"],
    };
    return transitions[orderStatus] ?? [];
  }, [orderStatus]);

  const addonAmount = Number(order.addon_amount ?? 0);
  const refundRecords = useMemo<OrderRelationRefundRecord[]>(() => relations?.refundRecords ?? [], [relations]);
  const detailRefundSummary = useMemo(
    () => computeOrderRefundSummary(order, refundRecords),
    [order, refundRecords]
  );
  const refundedAmount = detailRefundSummary.refundedAmount;
  const activeInFlightRefunds = useMemo(
    () => refundRecords.filter((rec) => ["requested", "reviewing", "approved", "processing"].includes(rec.status)),
    [refundRecords]
  );

  const hasAnyDelivered = useMemo(() => {
    const deliveredDelivery = (order.order_deliveries ?? []).some(
      (d) => String(d.delivery_status ?? "").toLowerCase() === "delivered"
    );
    const deliveredItem = (order.order_items ?? []).some(
      (item) => String(item.delivery_status ?? "").toLowerCase() === "delivered"
    );
    return deliveredDelivery || deliveredItem;
  }, [order.order_deliveries, order.order_items]);

  const refundCap = useMemo(
    () =>
      computeOrderRefundableProductCap(
        {
          total_amount: order.total_amount,
          addon_amount: order.addon_amount ?? 0,
          refunded_amount: refundedAmount,
        },
        { hasAnyDelivered }
      ),
    [hasAnyDelivered, order.addon_amount, order.total_amount, refundedAmount]
  );
  const refundableAmount = refundCap.remainingRefundable;

  const canRefundToBalance = Boolean(order.user_id);
  const canDirectRefund =
    (paymentStatus === "paid" || paymentStatus === "partially_refunded") &&
    orderStatus !== "refunded" &&
    refundableAmount > 0;

  const isSnpayOrder = relations?.paymentMeta?.provider === "snpay";

  // Effective coupon summary (merges list-level order columns with server relations payload)
  const effectiveCouponCode = relations?.couponSummary?.couponCode ?? order.coupon_code ?? null;
  const effectiveDiscountAmount = Math.max(
    Number(order.discount_amount ?? 0),
    Number(relations?.couponSummary?.discountAmount ?? 0)
  );
  const hasCoupon = Boolean(
    relations?.couponSummary?.hasCoupon || effectiveCouponCode || effectiveDiscountAmount > 0
  );
  const couponManageHref = effectiveCouponCode
    ? `/admin/coupons?search=${encodeURIComponent(effectiveCouponCode)}`
    : null;
  const effectiveOriginalTotal =
    relations?.couponSummary?.originalTotalAmount ??
    order.original_total_amount ??
    (effectiveDiscountAmount > 0 ? Number((Number(order.total_amount ?? 0) + effectiveDiscountAmount).toFixed(2)) : null);
  const couponDiagnostics = relations?.couponSummary?.diagnostics ?? [];

  function openRefundDialog(defaultMethod: "balance" | "external" | "snpay_api" = "balance") {
    if (!canDirectRefund) {
      toast.error("当前订单不可发起退款");
      return;
    }
    const pm = String(order.payment_method ?? "").toLowerCase();
    const detectedChannel: "alipay" | "wechat" | "usdt" | "other" = pm.startsWith("alipay")
      ? "alipay"
      : pm.startsWith("wechat")
        ? "wechat"
        : pm.startsWith("usdt")
          ? "usdt"
          : "other";
    const safeMethod: "balance" | "external" | "snpay_api" =
      defaultMethod === "balance" && !canRefundToBalance
        ? isSnpayOrder
          ? "snpay_api"
          : "external"
        : defaultMethod;
    refundRequestIdRef.current = `ADMIN-RF-${order.id}-${createSafeUuid().slice(0, 8)}`;
    setRefundMethodChoice(safeMethod);
    setExternalRefundChannel(detectedChannel);
    setExternalRefundRefInput(relations?.paymentMeta?.providerOrderNo ?? "");
    setRefundAmountInput(refundableAmount.toFixed(2));
    setRefundReasonInput("");
    setRefundDialogOpen(true);
  }

  async function executeDirectRefund() {
    const cleanReason = refundReasonInput.trim();
    if (!cleanReason) {
      toast.error("请填写退款原因");
      return;
    }
    const parsedAmount = Number(refundAmountInput);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      toast.error("请输入大于 0 的有效退款金额");
      return;
    }
    const roundedAmount = Math.round(parsedAmount * 100) / 100;
    if (roundedAmount > refundableAmount + 0.0001) {
      toast.error(`退款金额不能超过当前可退金额 ${formatMoney(refundableAmount, order.currency)}`);
      return;
    }
    setRefundSubmitting(true);
    try {
      const response = await fetch(`/api/admin/orders/${order.id}/refund`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: roundedAmount,
          reason: cleanReason,
          requestId: refundRequestIdRef.current || undefined,
          refundMethod: refundMethodChoice,
          externalChannel: refundMethodChoice === "external" ? externalRefundChannel : undefined,
          providerRefundId: refundMethodChoice === "external" ? externalRefundRefInput.trim() || undefined : undefined,
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || payload?.ok === false) {
        throw new Error(payload?.error || "订单退款失败");
      }
      const res = (payload?.result ?? {}) as {
        refund_amount?: number;
        total_refunded?: number;
        fully_refunded?: boolean;
        balance_after?: number;
        order_status?: string;
        payment_status?: string;
        refund_method?: string;
        provider_refund_id?: string | null;
      };
      const fullyRefunded = res.fully_refunded === true || roundedAmount >= refundableAmount - 0.0001;
      const nextOrder = {
        ...order,
        status: res.order_status ?? (fullyRefunded ? "refunded" : order.status),
        payment_status: res.payment_status ?? (fullyRefunded ? "refunded" : "partially_refunded"),
        refund_status: fullyRefunded ? "full" : "partial",
        refunded_amount: res.total_refunded ?? refundedAmount + roundedAmount,
        updated_at: new Date().toISOString(),
      } as OrderRecord;
      onUpdated(nextOrder);
      void onRefresh();
      setRefundDialogOpen(false);
      window.dispatchEvent(new Event("jianlian-admin-badges-updated"));
      if (refundMethodChoice === "snpay_api") {
        toast.success(
          `德云付原路退款 ${formatMoney(res.refund_amount ?? roundedAmount, order.currency)} 已成功${res.provider_refund_id ? `（平台退款单号 ${res.provider_refund_id}）` : ""}`
        );
      } else if (refundMethodChoice === "external") {
        const chName =
          externalRefundChannel === "alipay"
            ? "支付宝原路退回"
            : externalRefundChannel === "wechat"
              ? "微信原路退回"
              : externalRefundChannel === "usdt"
                ? "USDT 原路退回"
                : "外部原路退回";
        toast.success(`已登记${chName} ${formatMoney(res.refund_amount ?? roundedAmount, order.currency)}（未加客户站内余额）`);
      } else {
        const balanceText =
          typeof res.balance_after === "number"
            ? `，客户最新余额 ${formatMoney(res.balance_after, order.currency)}`
            : "";
        toast.success(`已退款 ${formatMoney(res.refund_amount ?? roundedAmount, order.currency)} 至客户账户余额${balanceText}`);
      }
      if (payload?.auditWarning) {
        toast.warning(String(payload.auditWarning));
      }
      void loadRelations();
    } catch (err) {
      toast.error(getOrderErrorMessage(err));
    } finally {
      setRefundSubmitting(false);
    }
  }

  const canShipLogistics =
    isShippingOrder &&
    paymentStatus === "paid" &&
    !["cancelled", "expired", "refunded"].includes(orderStatus);

  const orderNoText = getOrderNo(order);
  const customerLookupTerm = order.customer_email || order.user_id || "";
  const userDetailHref = order.user_id
    ? `/admin/users/${encodeURIComponent(order.user_id)}`
    : order.customer_email
      ? `/admin/users?search=${encodeURIComponent(order.customer_email)}`
      : null;
  const userOrdersHref = customerLookupTerm
    ? `/admin/orders?search=${encodeURIComponent(customerLookupTerm)}`
    : null;

  const nonEmptyGroups = useMemo(
    () => (relations?.groups ?? []).filter((g) => g.items.length > 0 || Boolean(g.error)),
    [relations]
  );
  const emptyGroups = useMemo(
    () => (relations?.groups ?? []).filter((g) => g.items.length === 0 && !g.error),
    [relations]
  );
  const totalRelationRecords = useMemo(
    () => (relations?.groups ?? []).reduce((sum, g) => sum + g.items.length, 0),
    [relations]
  );

  return (
    <AdminDetailDrawer
      eyebrow="订单详情工作台"
      title={
        <span className="inline-flex max-w-full flex-wrap items-center gap-2 font-mono text-base font-bold tracking-tight text-slate-950 sm:text-lg">
          <span className="break-all">{orderNoText}</span>
          <button
            type="button"
            onClick={() => void copyToClipboard(orderNoText, "订单编号")}
            title="复制订单编号"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500 transition-colors hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
        </span>
      }
      status={
        <>
          <Badge className={ORDER_STATUS_STYLES[orderStatus]}>{getOrderStatusLabel(orderStatus)}</Badge>
          <Badge className={PAYMENT_STATUS_STYLES[paymentStatus]}>{getPaymentStatusLabel(paymentStatus)}</Badge>
          <Badge variant="outline" className="bg-slate-50 text-slate-700">{getDeliveryLabel(order.delivery_type)}</Badge>
          {hasCoupon ? (
            <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800">
              <TicketPercent className="mr-1 h-3 w-3" />
              用券{effectiveCouponCode ? ` ${effectiveCouponCode}` : ""}
              {effectiveDiscountAmount > 0 ? ` · -${formatMoney(effectiveDiscountAmount, order.currency)}` : ""}
            </Badge>
          ) : null}
          {detailRefundSummary.refundState === "full" ? (
            <Badge variant="outline" className="border-rose-200 bg-rose-50 text-rose-700">全额退款</Badge>
          ) : detailRefundSummary.refundState === "partial" ? (
            <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-800">部分退款</Badge>
          ) : null}
          {couponDiagnostics.length > 0 ? (
            <Badge variant="outline" className="border-rose-300 bg-rose-50 font-semibold text-rose-700">
              <AlertTriangle className="mr-1 h-3 w-3" />
              券关联异常
            </Badge>
          ) : null}
        </>
      }
      headerExtra={
        <div className="hidden rounded-xl border border-slate-200/90 bg-slate-50/90 px-3.5 py-2 text-right tabular-nums sm:block">
          <div className="text-[11px] font-medium text-slate-500">
            {detailRefundSummary.hasRefund ? "订单实付 / 实收净额" : "订单实付"}
          </div>
          <div className="mt-0.5 flex items-baseline justify-end gap-2">
            <span
              className={cn(
                "text-lg font-bold",
                detailRefundSummary.refundState === "full" ? "text-slate-400 line-through" : "text-slate-950"
              )}
            >
              {formatMoney(order.total_amount, order.currency)}
            </span>
            {detailRefundSummary.hasRefund ? (
              <span className="text-sm font-bold text-emerald-700">
                净 {formatMoney(detailRefundSummary.netAmount, order.currency)}
              </span>
            ) : null}
          </div>
          {hasCoupon && effectiveOriginalTotal !== null ? (
            <div className="mt-0.5 text-[11px] text-amber-700">
              原 {formatMoney(effectiveOriginalTotal, order.currency)} · 减 {formatMoney(effectiveDiscountAmount, order.currency)}
            </div>
          ) : null}
        </div>
      }
      headerFooter={
        <div className="flex flex-wrap items-center gap-2">
          <WhiteLabelReceiptButton
            order={order}
            label="英文电子收据 / Receipt"
            allowAdminSplitOverride={true}
            className="h-8 border-orange-200 bg-orange-50/80 text-xs text-orange-800 hover:bg-orange-100 hover:text-orange-900"
          />
          {canDirectRefund ? (
            <>
              {isSnpayOrder ? (
                <Button
                  size="sm"
                  className="h-8 bg-sky-600 px-2.5 text-xs text-white hover:bg-sky-700"
                  disabled={working || refundSubmitting || relationsLoading}
                  onClick={() => openRefundDialog("snpay_api")}
                >
                  {refundSubmitting ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="mr-1.5 h-3.5 w-3.5" />}
                  德云付原路退
                </Button>
              ) : null}
              {canRefundToBalance ? (
                <Button
                  size="sm"
                  variant="destructive"
                  className="h-8 px-2.5 text-xs"
                  disabled={working || refundSubmitting || relationsLoading}
                  onClick={() => openRefundDialog("balance")}
                  data-testid="admin-order-direct-refund-btn"
                >
                  {refundSubmitting ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="mr-1.5 h-3.5 w-3.5" />}
                  退回平台余额
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="outline"
                className="h-8 border-rose-200 bg-rose-50/80 px-2.5 text-xs text-rose-700 hover:bg-rose-100 hover:text-rose-800"
                disabled={working || refundSubmitting || relationsLoading}
                onClick={() => openRefundDialog("external")}
              >
                <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                补录原路退回
              </Button>
            </>
          ) : null}
          {availableActions.map((nextStatus) => (
            <Button
              key={nextStatus}
              size="sm"
              className="h-8 px-2.5 text-xs"
              variant={nextStatus === "cancelled" || nextStatus === "failed" ? "outline" : "outline"}
              disabled={working}
              onClick={() => setConfirmAction({ kind: "status", nextStatus })}
            >
              {working ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
              设为{getOrderStatusLabel(nextStatus)}
            </Button>
          ))}
          {orderStatus === "pending_payment" && paymentStatus === "unpaid" ? (
            <Button
              size="sm"
              variant="destructive"
              className="h-8 px-2.5 text-xs"
              disabled={working}
              onClick={() => setConfirmAction({ kind: "expire_unpaid" })}
            >
              {working ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
              关闭未支付并释放预留
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto h-8 px-2.5 text-xs text-slate-600 hover:text-slate-950"
            disabled={working || relationsLoading}
            onClick={() => void loadRelations()}
          >
            <RefreshCcw className={cn("mr-1.5 h-3.5 w-3.5", relationsLoading && "animate-spin")} />
            刷新记录
          </Button>
        </div>
      }
      onClose={onClose}
      className="max-w-[920px]"
    >
      <div className="space-y-4">
        {/* 0. 物流收货与发货中心（实物物流单置顶） */}
        {isShippingOrder ? (
          <Card className="border-orange-200/80 bg-gradient-to-br from-orange-50/50 via-white to-amber-50/30 shadow-sm">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b border-orange-100 px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-orange-100 text-orange-700">
                  <Truck className="h-4 w-4" />
                </span>
                <div>
                  <CardTitle className="text-base text-slate-950">物流收货与发货中心</CardTitle>
                  <p className="text-xs text-slate-500">核对收件人信息、一键复制打单、录入快递单号并邮件通知买家</p>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="border-orange-200 bg-white text-orange-700 hover:bg-orange-50"
                onClick={() => void copyToClipboard(shipping.copyText, "快递打单信息")}
                disabled={!shipping.copyText}
              >
                <Copy className="mr-1.5 h-3.5 w-3.5" />
                一键复制打单信息
              </Button>
            </CardHeader>
            <CardContent className="space-y-4 px-4 py-4">
              <div className="grid gap-3 rounded-xl border border-slate-200/90 bg-white p-3.5 sm:grid-cols-2">
                <div className="flex items-start gap-2.5">
                  <User className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs text-slate-500">收件人姓名</div>
                    <div className="mt-0.5 font-semibold text-slate-950">
                      {shipping.recipient || <span className="font-normal text-amber-600">未填写收件人</span>}
                    </div>
                  </div>
                </div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <Phone className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                    <div className="min-w-0">
                      <div className="text-xs text-slate-500">联系电话</div>
                      <div className="mt-0.5 font-mono font-semibold text-slate-950">
                        {shipping.phone || <span className="font-sans font-normal text-amber-600">未填写联系电话</span>}
                      </div>
                    </div>
                  </div>
                  {shipping.phone ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs text-slate-500 hover:text-slate-900"
                      onClick={() => void copyToClipboard(shipping.phone, "联系电话")}
                    >
                      <Copy className="mr-1 h-3 w-3" />
                      复制
                    </Button>
                  ) : null}
                </div>
                <div className="flex items-start justify-between gap-2 border-t border-slate-100 pt-3 sm:col-span-2">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                    <div className="min-w-0">
                      <div className="text-xs text-slate-500">详细收货地址</div>
                      <div className="mt-0.5 break-words font-medium text-slate-900">
                        {shipping.address || <span className="font-normal text-amber-600">未填写收货地址</span>}
                      </div>
                    </div>
                  </div>
                  {shipping.address ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 shrink-0 px-2 text-xs text-slate-500 hover:text-slate-900"
                      onClick={() => void copyToClipboard(shipping.address, "收货地址")}
                    >
                      <Copy className="mr-1 h-3 w-3" />
                      复制
                    </Button>
                  ) : null}
                </div>
              </div>

              {shipping.trackingNo ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/75 p-3.5 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-semibold text-emerald-900">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      <span>已录入物流单号</span>
                      <Badge variant="outline" className="border-emerald-300 bg-white text-emerald-800">
                        {shipping.carrier || "快递"}
                      </Badge>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 border-emerald-200 bg-white px-2.5 text-xs text-emerald-800 hover:bg-emerald-50"
                      onClick={() => void copyToClipboard(shipping.trackingNo, "快递单号")}
                    >
                      <Copy className="mr-1 h-3 w-3" />
                      复制单号
                    </Button>
                  </div>
                  <div className="mt-2 font-mono text-base font-bold tracking-wide text-slate-950">
                    {shipping.trackingNo}
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-emerald-800/90">
                    {shipping.shippedAt ? <span>发货时间：{formatDate(shipping.shippedAt)}</span> : null}
                    {shipping.shippingNote ? <span>物流备注：{shipping.shippingNote}</span> : null}
                  </div>
                </div>
              ) : null}

              {canShipLogistics ? (
                <div className="rounded-xl border border-slate-200/90 bg-white p-3.5">
                  <div className="mb-3 text-xs font-semibold text-slate-700">
                    {shipping.trackingNo ? "修改或补充物流单号" : "录入快递单号并确认发货"}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium text-slate-600">快递公司</label>
                      <select
                        value={carrierSelect}
                        onChange={(e) => setCarrierSelect(e.target.value)}
                        disabled={shippingSubmitting}
                        className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-primary focus:outline-none"
                      >
                        {COMMON_LOGISTICS_CARRIERS.map((carrier) => (
                          <option key={carrier} value={carrier}>
                            {carrier}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium text-slate-600">快递单号 *</label>
                      <Input
                        value={trackingNo}
                        onChange={(e) => setTrackingNo(e.target.value)}
                        placeholder="例如：SF1234567890123"
                        disabled={shippingSubmitting}
                        className="h-9 font-mono text-sm"
                      />
                    </div>
                    {carrierSelect === "其他快递" ? (
                      <div className="space-y-1.5 sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-600">自定义快递公司名称 *</label>
                        <Input
                          value={customCarrier}
                          onChange={(e) => setCustomCarrier(e.target.value)}
                          placeholder="例如：德邦快递 / DHL / 邮政小包"
                          disabled={shippingSubmitting}
                          className="h-9 text-sm"
                        />
                      </div>
                    ) : null}
                    <div className="space-y-1.5 sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-600">物流 / 打包备注（选填，将同步展示给买家）</label>
                      <Input
                        value={shippingNote}
                        onChange={(e) => setShippingNote(e.target.value)}
                        placeholder="例如：顺丰空运发出，内附取卡针与激活指南"
                        disabled={shippingSubmitting}
                        className="h-9 text-sm"
                      />
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={sendShipEmail}
                        onChange={(e) => setSendShipEmail(e.target.checked)}
                        disabled={shippingSubmitting || !order.customer_email}
                        className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary"
                      />
                      <span>
                        发货后自动发邮件通知买家单号
                        {order.customer_email ? `（${order.customer_email}）` : "（无买家邮箱）"}
                      </span>
                    </label>
                    <Button
                      type="button"
                      size="sm"
                      disabled={shippingSubmitting || !trackingNo.trim()}
                      onClick={() => void submitLogisticsShipment()}
                    >
                      {shippingSubmitting ? (
                        <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="mr-1.5 h-3.5 w-3.5" />
                      )}
                      {shipping.trackingNo ? "保存并更新物流单号" : "确认发货并通知买家"}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                  当前订单支付状态为「{getPaymentStatusLabel(paymentStatus)}」、订单状态为「{getOrderStatusLabel(orderStatus)}」，需已支付且未取消/关闭后才可录入快递单号发货。
                </div>
              )}
            </CardContent>
          </Card>
        ) : null}

        {/* 1. 资金与优惠券对账卡（Financial Breakdown） */}
        <Card className={cn(glass.liquidCard, "rounded-2xl border-white/75")}>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b border-slate-100/90 px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                <CreditCard className="h-4 w-4" />
              </span>
              <div>
                <CardTitle className="text-sm font-semibold text-slate-950">资金与优惠券对账</CardTitle>
                <p className="text-[11px] text-slate-500">商品小计 + 增值服务 − 优惠券立减 = 订单实付 − 已退款 = 实收净额</p>
              </div>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>支付方式：</span>
              <span className="font-semibold text-slate-800">
                {order.payment_method ? getPaymentMethodLabel(order.payment_method) : "未指定"}
              </span>
            </div>
          </CardHeader>
          <CardContent className="space-y-3.5 px-4 py-4">
            {/* 账单公式拆解条 */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              <div className="rounded-xl border border-slate-200/80 bg-white/95 p-2.5">
                <div className="text-[11px] text-slate-500">商品小计</div>
                <div className="mt-1 text-sm font-bold tabular-nums text-slate-900">
                  {formatMoney(order.subtotal, order.currency)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-white/95 p-2.5">
                <div className="text-[11px] text-slate-500">+ 增值服务</div>
                <div className={cn("mt-1 text-sm font-bold tabular-nums", addonAmount > 0 ? "text-amber-700" : "text-slate-400")}>
                  {addonAmount > 0 ? `+${formatMoney(addonAmount, order.currency)}` : formatMoney(0, order.currency)}
                </div>
              </div>
              <div className={cn(
                "rounded-xl border p-2.5",
                effectiveDiscountAmount > 0 ? "border-amber-200/90 bg-amber-50/55" : "border-slate-200/80 bg-white/95"
              )}>
                <div className={cn("text-[11px]", effectiveDiscountAmount > 0 ? "text-amber-800" : "text-slate-500")}>
                  − 优惠券立减
                </div>
                <div className={cn("mt-1 text-sm font-bold tabular-nums", effectiveDiscountAmount > 0 ? "text-amber-700" : "text-slate-400")}>
                  {effectiveDiscountAmount > 0 ? `-${formatMoney(effectiveDiscountAmount, order.currency)}` : formatMoney(0, order.currency)}
                </div>
              </div>
              <div className="rounded-xl border border-blue-200/75 bg-blue-50/45 p-2.5">
                <div className="text-[11px] text-blue-700">= 订单实付</div>
                <div className={cn(
                  "mt-1 text-sm font-bold tabular-nums",
                  detailRefundSummary.refundState === "full" ? "text-slate-400 line-through" : "text-slate-950"
                )}>
                  {formatMoney(order.total_amount, order.currency)}
                </div>
              </div>
              <div className={cn(
                "rounded-xl border p-2.5",
                refundedAmount > 0 ? "border-rose-200/80 bg-rose-50/50" : "border-slate-200/80 bg-white/95"
              )}>
                <div className={cn("text-[11px]", refundedAmount > 0 ? "text-rose-700" : "text-slate-500")}>
                  − 已退款
                </div>
                <div className={cn("mt-1 text-sm font-bold tabular-nums", refundedAmount > 0 ? "text-rose-700" : "text-slate-400")}>
                  {refundedAmount > 0 ? `-${formatMoney(refundedAmount, order.currency)}` : formatMoney(0, order.currency)}
                </div>
              </div>
              <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-2.5">
                <div className="text-[11px] text-emerald-700">= 实收净额</div>
                <div className="mt-1 text-sm font-bold tabular-nums text-emerald-700">
                  {formatMoney(detailRefundSummary.netAmount, order.currency)}
                </div>
              </div>
            </div>

            {/* 优惠券与抵扣明细区块 */}
            {hasCoupon ? (
              <CouponDetailCard
                order={order}
                couponSummary={relations?.couponSummary ?? null}
                couponCode={effectiveCouponCode}
                originalTotal={effectiveOriginalTotal}
                discountAmount={effectiveDiscountAmount}
                manageHref={couponManageHref}
                loading={relationsLoading}
                onCopy={copyToClipboard}
              />
            ) : (
              <div className="flex items-center justify-between rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-3.5 py-2 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <TicketPercent className="h-3.5 w-3.5 text-slate-400" />
                  <span>优惠券与抵扣明细：本单未使用优惠券</span>
                </span>
                <Link href="/admin/coupons" className="text-[11px] font-medium text-slate-500 hover:text-primary hover:underline">
                  优惠券管理
                </Link>
              </div>
            )}

            {/* 支付凭证与关键时间 */}
            <div className="grid gap-2.5 rounded-xl border border-slate-200/80 bg-white/90 p-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
              <div className="min-w-0">
                <div className="text-[11px] text-slate-400">平台单号（第三方流水）</div>
                {relations?.paymentMeta?.providerOrderNo ? (
                  <button
                    type="button"
                    onClick={() => void copyToClipboard(relations.paymentMeta?.providerOrderNo ?? "", "平台单号")}
                    className="mt-0.5 inline-flex max-w-full items-center gap-1 font-mono font-medium text-slate-800 hover:text-primary"
                    title="点击复制平台单号"
                  >
                    <span className="truncate">{relations.paymentMeta.providerOrderNo}</span>
                    <Copy className="h-3 w-3 shrink-0 text-slate-400" />
                  </button>
                ) : (
                  <div className="mt-0.5 text-slate-400">{relationsLoading ? "读取中..." : "—"}</div>
                )}
              </div>
              <div className="min-w-0">
                <div className="text-[11px] text-slate-400">支付会话号</div>
                {relations?.paymentMeta?.paymentSessionNo ? (
                  <button
                    type="button"
                    onClick={() => void copyToClipboard(relations.paymentMeta?.paymentSessionNo ?? "", "支付会话号")}
                    className="mt-0.5 inline-flex max-w-full items-center gap-1 font-mono font-medium text-slate-800 hover:text-primary"
                    title="点击复制支付会话号"
                  >
                    <span className="truncate">{relations.paymentMeta.paymentSessionNo}</span>
                    <Copy className="h-3 w-3 shrink-0 text-slate-400" />
                  </button>
                ) : (
                  <div className="mt-0.5 text-slate-400">{relationsLoading ? "读取中..." : "—"}</div>
                )}
              </div>
              <div className="min-w-0">
                <div className="text-[11px] text-slate-400">下单时间</div>
                <div className="mt-0.5 tabular-nums text-slate-700">{formatDate(order.created_at)}</div>
              </div>
              <div className="min-w-0">
                <div className="text-[11px] text-slate-400">付款时间</div>
                <div className="mt-0.5 tabular-nums text-slate-700">{formatDate(order.paid_at)}</div>
              </div>
              <div className="min-w-0">
                <div className="text-[11px] text-slate-400">完成时间</div>
                <div className="mt-0.5 tabular-nums text-slate-700">{formatDate(order.completed_at)}</div>
              </div>
              <div className="min-w-0">
                <div className="text-[11px] text-slate-400">最近更新</div>
                <div className="mt-0.5 tabular-nums text-slate-700">{formatDate(order.updated_at)}</div>
              </div>
            </div>

            {paymentStatus === "paid" && orderStatus !== "refunded" && refundableAmount > 0 && !order.user_id ? (
              <p className="rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-800">
                该订单为游客未绑定账号订单：仅不支持退回平台余额，可使用「德云付原路退」或「补录原路退回」。
              </p>
            ) : null}
          </CardContent>
        </Card>

        {/* 2. 客户档案与备注 */}
        <Card className={cn(glass.liquidCard, "rounded-2xl border-white/75")}>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b border-slate-100/90 px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                <User className="h-4 w-4" />
              </span>
              <CardTitle className="text-sm font-semibold text-slate-950">客户档案与备注</CardTitle>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {userDetailHref ? (
                <Link
                  href={userDetailHref}
                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-blue-200 hover:bg-blue-50/70 hover:text-blue-700"
                >
                  <span>查看该用户</span>
                  <ArrowUpRight className="h-3 w-3" />
                </Link>
              ) : null}
              {userOrdersHref ? (
                <Link
                  href={userOrdersHref}
                  onClick={() => onClose()}
                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-blue-200 hover:bg-blue-50/70 hover:text-blue-700"
                >
                  <ShoppingBag className="h-3 w-3" />
                  <span>查看该用户全部订单</span>
                </Link>
              ) : null}
            </div>
          </CardHeader>
          <CardContent className="grid gap-3 px-4 py-3.5 text-xs sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200/80 bg-white/90 p-3">
              <div className="text-[11px] text-slate-400">客户邮箱</div>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="truncate font-medium text-slate-900" title={order.customer_email || ""}>
                  {order.customer_email || "—"}
                </span>
                {order.customer_email ? (
                  <button
                    type="button"
                    onClick={() => void copyToClipboard(order.customer_email ?? "", "客户邮箱")}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                  >
                    <Copy className="h-3 w-3" />
                    复制
                  </button>
                ) : null}
              </div>
              <div className="mt-2 border-t border-slate-100 pt-2">
                <div className="text-[11px] text-slate-400">用户 ID</div>
                <div className="mt-0.5 flex items-center justify-between gap-2">
                  <span className="truncate font-mono text-[11px] text-slate-600" title={order.user_id || ""}>
                    {order.user_id || "—"}
                  </span>
                  {order.user_id ? (
                    <button
                      type="button"
                      onClick={() => void copyToClipboard(order.user_id, "用户 ID")}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-white/90 p-3 space-y-2">
              <div>
                <div className="text-[11px] text-slate-400">客户备注</div>
                <div className="mt-0.5 break-words text-slate-800">{order.customer_note || "无"}</div>
              </div>
              <div className="border-t border-slate-100 pt-2">
                <div className="text-[11px] text-slate-400">管理员备注</div>
                <div className="mt-0.5 break-words text-slate-800">{order.admin_note || "无"}</div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* 3. 商品清单、增值服务与交付执行 */}
        <Card className={cn(glass.liquidCard, "rounded-2xl border-white/75")}>
          <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100/90 px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                <Package className="h-4 w-4" />
              </span>
              <CardTitle className="text-sm font-semibold text-slate-950">
                订单商品清单（{(order.order_items ?? []).length} 项）
              </CardTitle>
            </div>
            <span className="text-xs font-medium tabular-nums text-slate-500">
              合计 {(order.order_items ?? []).reduce((acc, i) => acc + Number(i.quantity ?? 0), 0)} 件
            </span>
          </CardHeader>
          <CardContent className="space-y-2.5 px-4 py-3.5">
            {(order.order_items ?? []).map((item) => (
              <div
                key={item.id}
                className="flex items-start justify-between gap-4 rounded-xl border border-slate-200/80 bg-white/95 p-3"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-slate-950">{item.product_name}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                    <span>{item.sku_title || "单规格商品"}</span>
                    {item.sku_code ? (
                      <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">
                        {item.sku_code}
                      </code>
                    ) : null}
                    {item.delivery_status ? (
                      <Badge variant="outline" className="text-[10px]">
                        {statusLabel(item.delivery_status)}
                      </Badge>
                    ) : null}
                  </div>
                </div>
                <div className="shrink-0 text-right text-xs tabular-nums">
                  <div className="text-slate-500">
                    {formatMoney(item.unit_price, order.currency)} × {item.quantity}
                  </div>
                  <div className="mt-0.5 text-sm font-bold text-slate-950">
                    {formatMoney(item.line_total, order.currency)}
                  </div>
                </div>
              </div>
            ))}
            {!order.order_items?.length ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 py-5 text-center text-xs text-slate-500">
                暂无订单商品记录。
              </div>
            ) : null}
          </CardContent>
        </Card>

        {((order.order_addons ?? []).length > 0 || addonAmount > 0) ? (
          <Card className={cn(glass.liquidCard, "rounded-2xl border-amber-200/80 bg-amber-50/35")}>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 px-4 py-3">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold text-slate-950">
                <Sparkles className="h-4 w-4 text-amber-500" />
                已购增值保障服务
              </CardTitle>
              <Badge variant="outline" className="border-amber-300 bg-amber-50 font-semibold text-amber-800">
                增值服务费 +{formatMoney(addonAmount, order.currency)}（不退/不返佣）
              </Badge>
            </CardHeader>
            <CardContent className="space-y-2.5 px-4 pb-4 text-xs">
              {(order.order_addons ?? []).map((addon) => (
                <div key={addon.id} className="rounded-xl border border-amber-200/70 bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold text-slate-900">{addon.service_name}</span>
                      <Badge variant="outline" className="font-mono text-[10px]">{addon.service_code}</Badge>
                      <Badge variant="secondary" className="text-[10px]">{statusLabel(addon.service_status)}</Badge>
                    </div>
                    <span className="font-semibold tabular-nums text-primary">
                      +{formatMoney(addon.unit_price, order.currency)}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-3 text-[11px] text-slate-600">
                    <span>质保天数：{addon.warranty_days} 天</span>
                    <span>质保到期：{addon.warranty_expires_at ? formatDate(addon.warranty_expires_at) : "支付后自动起算"}</span>
                    <span>补发次数：{addon.replacement_used} / {addon.replacement_limit}</span>
                  </div>
                  {addon.rights_summary.length > 0 ? (
                    <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[11px] text-slate-600">
                      {addon.rights_summary.map((line, i) => <li key={i}>{line}</li>)}
                    </ul>
                  ) : null}
                </div>
              ))}
            </CardContent>
          </Card>
        ) : null}

        <OrderFulfillmentPanel
          order={order}
          esimDeliveries={relations?.esimDeliveries}
          onReload={async () => {
            await Promise.all([onRefresh(), loadRelations()]);
          }}
        />

        {/* 4. 退款概览与本单退款记录 */}
        <Card className={cn(glass.liquidCard, "rounded-2xl border-white/75")}>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-sm font-semibold text-slate-950">退款概览与本单退款记录</CardTitle>
              {detailRefundSummary.refundState === "full" ? (
                <Badge variant="outline" className="border-rose-200 bg-rose-50 text-rose-700">全额退款</Badge>
              ) : detailRefundSummary.refundState === "partial" ? (
                <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-800">部分退款</Badge>
              ) : (
                <Badge variant="outline" className="border-slate-200 bg-slate-50 text-slate-600">未退款</Badge>
              )}
              {activeInFlightRefunds.length > 0 ? (
                <Badge variant="outline" className="border-orange-300 bg-orange-50 text-orange-800">
                  处理中 {activeInFlightRefunds.length} 笔
                </Badge>
              ) : null}
            </div>
            <Link
              href={`/admin/refunds?search=${encodeURIComponent(orderNoText)}`}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              <span>在退款台账查看</span>
              <ArrowUpRight className="h-3 w-3" />
            </Link>
          </CardHeader>
          <CardContent className="space-y-3.5 px-4 pb-4">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-200/80 bg-white/90 p-3">
                <div className="text-[11px] text-slate-500">订单总额</div>
                <div className="mt-1 text-base font-bold tabular-nums text-slate-950">
                  {formatMoney(detailRefundSummary.totalAmount, order.currency)}
                </div>
              </div>
              <div className="rounded-xl border border-rose-200/70 bg-rose-50/45 p-3">
                <div className="text-[11px] text-rose-700">已退款金额</div>
                <div className="mt-1 text-base font-bold tabular-nums text-rose-700">
                  {formatMoney(detailRefundSummary.refundedAmount, order.currency)}
                </div>
                {detailRefundSummary.processingAmount > 0 ? (
                  <div className="mt-0.5 text-[10px] text-amber-700">
                    另有处理中 {formatMoney(detailRefundSummary.processingAmount, order.currency)}
                  </div>
                ) : null}
              </div>
              <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/45 p-3">
                <div className="text-[11px] text-emerald-700">实收净额</div>
                <div className="mt-1 text-base font-bold tabular-nums text-emerald-700">
                  {formatMoney(detailRefundSummary.netAmount, order.currency)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-3">
                <div className="text-[11px] text-slate-600">剩余可退金额</div>
                <div className="mt-1 text-base font-bold tabular-nums text-slate-900">
                  {formatMoney(refundableAmount, order.currency)}
                </div>
                {refundCap.excludedAddonAmount > 0 ? (
                  <div className="mt-0.5 text-[10px] text-amber-700">
                    不含增值费 {formatMoney(refundCap.excludedAddonAmount, order.currency)}
                  </div>
                ) : null}
              </div>
            </div>

            {activeInFlightRefunds.length > 0 ? (
              <div className="rounded-xl border border-amber-300 bg-amber-50/85 p-3 text-xs text-amber-950">
                <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-amber-900">
                  <div className="flex items-center gap-1.5">
                    <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
                    <span>当前存在 {activeInFlightRefunds.length} 笔处理中 / 待核实退款记录，系统已自动防止重复发起退款</span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 border-amber-300 bg-white px-2.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                    disabled={relationsLoading}
                    onClick={() => void loadRelations()}
                  >
                    <RefreshCcw className={cn("mr-1 h-3 w-3", relationsLoading && "animate-spin")} />
                    刷新状态
                  </Button>
                </div>
                {activeInFlightRefunds.map((rec) => (
                  <div key={rec.id} className="mt-1.5 rounded-lg bg-white/80 px-2.5 py-2 text-amber-950">
                    <span className="font-mono font-semibold">{rec.refundNo}</span>
                    <span className="mx-1.5 text-amber-700">·</span>
                    <span>{rec.channelLabel}</span>
                    <span className="mx-1.5 text-amber-700">·</span>
                    <span className="font-semibold">{formatMoney(rec.effectiveAmount, rec.currency)}</span>
                    {rec.reviewNote ? (
                      <div className="mt-1 break-words text-[11px] leading-5 text-amber-900">
                        核实说明：{rec.reviewNote}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}

            <div>
              <div className="mb-2 flex items-center justify-between text-xs font-semibold text-slate-700">
                <span>本单退款记录（{refundRecords.length} 笔）</span>
                {relationsLoading ? <span className="font-normal text-slate-400">正在同步明细...</span> : null}
              </div>
              {relationsLoading && refundRecords.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-3 py-4 text-center text-xs text-slate-500">
                  正在读取本单退款记录...
                </div>
              ) : refundRecords.length > 0 ? (
                <div className="space-y-2">
                  {refundRecords.map((rec) => (
                    <div key={rec.id} className="rounded-xl border border-slate-200/80 bg-white p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void copyToClipboard(rec.refundNo, "退款单号")}
                            className="inline-flex items-center gap-1 font-mono font-semibold text-slate-900 hover:text-primary"
                            title="点击复制退款单号"
                          >
                            <span>{rec.refundNo}</span>
                            <Copy className="h-3 w-3 text-slate-400" />
                          </button>
                          <Badge variant="outline" className={cn("text-[11px]", refundChannelBadgeClass(rec.channelKey))}>
                            {rec.channelLabel}
                          </Badge>
                          <Badge variant="outline" className={cn("text-[11px]", refundRecordStatusBadgeClass(rec.status))}>
                            {REFUND_STATUS_LABELS[rec.status as keyof typeof REFUND_STATUS_LABELS] ?? statusLabel(rec.status)}
                          </Badge>
                        </div>
                        <div className="font-mono text-sm font-bold tabular-nums text-rose-700">
                          {formatMoney(rec.effectiveAmount, rec.currency)}
                        </div>
                      </div>
                      <div className="mt-2 grid gap-1.5 text-slate-600 sm:grid-cols-2">
                        <div>
                          <span className="text-slate-400">退款原因：</span>
                          <span className="font-medium text-slate-800">{rec.reasonLabel}</span>
                          {rec.reasonDetail ? <span className="text-slate-600">（{rec.reasonDetail}）</span> : null}
                        </div>
                        <div>
                          <span className="text-slate-400">记录时间：</span>
                          <span>{formatDate(rec.completedAt ?? rec.failedAt ?? rec.reviewedAt ?? rec.createdAt)}</span>
                        </div>
                        {rec.providerRefundId ? (
                          <div className="sm:col-span-2">
                            <span className="text-slate-400">渠道参考号：</span>
                            <span className="font-mono text-slate-800">{rec.providerRefundId}</span>
                          </div>
                        ) : null}
                        {rec.reviewNote ? (
                          <div className="sm:col-span-2 rounded-lg bg-slate-50 px-2.5 py-1.5 leading-5 text-slate-700">
                            <span className="font-medium text-slate-500">处理备注：</span>
                            <span>{rec.reviewNote}</span>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-3 py-4 text-center text-xs text-slate-500">
                  该订单暂无退款记录。
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* 5. 关联业务与处理时间线（标签化整洁工作区） */}
        <Card className={cn(glass.liquidCard, "rounded-2xl border-white/75")}>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b border-slate-100/90 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className={cn(glass.liquidPillGroup, "inline-flex items-center gap-1 rounded-xl p-1")}>
                <button
                  type="button"
                  onClick={() => setActiveRelationTab("relations")}
                  className={cn(
                    glass.liquidPill,
                    activeRelationTab === "relations" && glass.liquidPillActive,
                    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium"
                  )}
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>关联业务</span>
                  <span className="rounded-full bg-slate-200/80 px-1.5 py-0.2 text-[10px] font-semibold text-slate-700">
                    {totalRelationRecords}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveRelationTab("timeline")}
                  className={cn(
                    glass.liquidPill,
                    activeRelationTab === "timeline" && glass.liquidPillActive,
                    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium"
                  )}
                >
                  <Clock className="h-3.5 w-3.5" />
                  <span>处理时间线</span>
                  <span className="rounded-full bg-slate-200/80 px-1.5 py-0.2 text-[10px] font-semibold text-slate-700">
                    {relations?.timeline?.length ?? 0}
                  </span>
                </button>
              </div>
            </div>
            <Button variant="ghost" size="sm" className="h-8 px-2.5 text-xs" onClick={() => void loadRelations()} disabled={relationsLoading}>
              {relationsLoading ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RefreshCcw className="mr-1.5 h-3.5 w-3.5" />}
              重试
            </Button>
          </CardHeader>
          <CardContent className="px-4 py-4">
            {relationsLoading && !relations ? (
              <div className="py-8 text-center text-xs text-slate-500">正在读取关联业务与时间线...</div>
            ) : relationsError ? (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">{relationsError}</div>
            ) : activeRelationTab === "relations" ? (
              relations ? (
                <div className="space-y-3">
                  {nonEmptyGroups.length > 0 ? (
                    <div className="grid gap-3 md:grid-cols-2">
                      {nonEmptyGroups.map((group) => (
                        <RelationGroupCard key={group.key} group={group} />
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 py-6 text-center text-xs text-slate-500">
                      暂无有关联数据的业务分组
                    </div>
                  )}

                  {emptyGroups.length > 0 ? (
                    <div className="rounded-xl border border-slate-200/80 bg-slate-50/60">
                      <button
                        type="button"
                        onClick={() => setShowEmptyGroups((v) => !v)}
                        className="flex w-full items-center justify-between px-3.5 py-2 text-xs font-medium text-slate-600 transition-colors hover:text-slate-900"
                      >
                        <span>其余 {emptyGroups.length} 个暂无记录的关联模块（{emptyGroups.map((g) => g.label).join("、")}）</span>
                        <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 transition-transform", showEmptyGroups && "rotate-180")} />
                      </button>
                      {showEmptyGroups ? (
                        <div className="grid gap-2.5 border-t border-slate-200/70 p-3 md:grid-cols-2">
                          {emptyGroups.map((group) => (
                            <RelationGroupCard key={group.key} group={group} />
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="py-8 text-center text-xs text-slate-500">暂无关联业务数据</div>
              )
            ) : relations?.timeline?.length ? (
              <TimelinePanel events={relations.timeline} />
            ) : (
              <div className="rounded-xl bg-slate-50 px-4 py-8 text-center text-xs text-slate-500">暂无业务时间线记录</div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* 状态流转 / 过期关闭确认弹窗 */}
      <AdminConfirmDialog
        open={Boolean(confirmAction)}
        onOpenChange={(next) => { if (!next) setConfirmAction(null); }}
        title={
          confirmAction?.kind === "expire_unpaid"
            ? "关闭未支付订单并释放库存预留"
            : confirmAction?.kind === "status"
              ? `更新订单状态为「${getOrderStatusLabel(confirmAction.nextStatus)}」`
              : "确认操作"
        }
        description={
          confirmAction?.kind === "expire_unpaid"
            ? "关闭后该订单将标记为已过期，并按服务端规则释放已预留的数字库存。"
            : "请核对目标状态并填写管理员备注，所有变更均会写入后台审计日志。"
        }
        summaryLines={[
          { label: "订单编号", value: orderNoText },
          { label: "当前状态", value: `${getOrderStatusLabel(orderStatus)} / ${getPaymentStatusLabel(paymentStatus)}` },
          { label: "订单金额", value: formatMoney(order.total_amount, order.currency) },
        ]}
        destructive={
          confirmAction?.kind === "expire_unpaid" ||
          (confirmAction?.kind === "status" && ["cancelled", "failed"].includes(confirmAction.nextStatus))
        }
        confirmLabel={confirmAction?.kind === "expire_unpaid" ? "确认关闭并释放预留" : "确认更新状态"}
        reasonLabel={confirmAction?.kind === "expire_unpaid" ? "关闭原因" : "管理员备注"}
        reasonRequired={confirmAction?.kind === "expire_unpaid"}
        reasonPlaceholder={confirmAction?.kind === "expire_unpaid" ? "例如：买家取消下单或超时未支付" : "选填：记录本次状态变更说明"}
        loading={working}
        onConfirm={async (reason) => {
          if (confirmAction?.kind === "expire_unpaid") {
            await executeExpireUnpaidOrder(reason);
          } else if (confirmAction?.kind === "status") {
            await executeStatusUpdate(confirmAction.nextStatus, reason);
          }
        }}
      />

      {/* 退款弹窗（保留全部前端校验、渠道切换与幂等保护） */}
      <Dialog
        open={refundDialogOpen}
        onOpenChange={(next) => {
          if (!refundSubmitting) setRefundDialogOpen(next);
        }}
      >
        <DialogContent className={cn(glass.liquidDialog, "sm:max-w-[480px] rounded-2xl")}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-950">
              <RotateCcw className="h-4 w-4 text-rose-600" />
              {refundMethodChoice === "snpay_api"
                ? "德云付 API 一键原路退回"
                : refundMethodChoice === "external"
                  ? "补录外部原路退回（支付宝 / 微信等）"
                  : "订单退款至客户账户余额"}
            </DialogTitle>
            <DialogDescription>
              {refundMethodChoice === "snpay_api"
                ? "直接调用德云付 V2 订单退款接口将款项原路退回客户支付宝/微信账户（需已在德云付商户后台开启「订单退款API接口」且商户余额充足）；成功后自动更新订单状态与渠道退款统计，绝不重复加站内余额。"
                : refundMethodChoice === "external"
                  ? "已在德云付 / 支付宝 / 微信手动退完款后，在此补录登记：订单将标为已退款并计入对应渠道退款统计，不调用外部接口，绝不会重复退回客户站内余额。"
                  : "仅退还产品订单金额至客户本站账户余额，不会自动恢复已发放的数字卡密库存；若该订单已产生未结算推广返佣，将同步撤销。"}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3.5 py-1 text-sm">
            <div className={cn("grid gap-1.5 rounded-xl border border-slate-200 bg-slate-100/70 p-1", isSnpayOrder ? "grid-cols-3" : "grid-cols-2")}>
              {isSnpayOrder ? (
                <button
                  type="button"
                  disabled={refundSubmitting}
                  onClick={() => setRefundMethodChoice("snpay_api")}
                  className={cn(
                    "rounded-lg px-2 py-2 text-xs font-semibold transition-all",
                    refundMethodChoice === "snpay_api"
                      ? "bg-white text-sky-700 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  德云付原路退
                </button>
              ) : null}
              <button
                type="button"
                disabled={refundSubmitting || !canRefundToBalance}
                onClick={() => {
                  if (canRefundToBalance) setRefundMethodChoice("balance");
                }}
                className={cn(
                  "rounded-lg px-2 py-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45",
                  refundMethodChoice === "balance"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                )}
              >
                退回平台余额
              </button>
              <button
                type="button"
                disabled={refundSubmitting}
                onClick={() => setRefundMethodChoice("external")}
                className={cn(
                  "rounded-lg px-2 py-2 text-xs font-semibold transition-all",
                  refundMethodChoice === "external"
                    ? "bg-white text-rose-700 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                )}
              >
                补录原路退回
              </button>
            </div>

            {refundMethodChoice === "snpay_api" ? (
              <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-3 py-2 text-xs text-sky-900">
                将直连德云付接口 <code className="font-mono">/api/pay/refund</code> 发起原路退款（平台单号：<strong className="font-mono">{relations?.paymentMeta?.providerOrderNo || "自动匹配"}</strong>）。请确认德云付后台已开启「订单退款API接口」且账户余额充足。
              </div>
            ) : null}

            {refundMethodChoice === "external" ? (
              <div className="grid gap-2.5 rounded-xl border border-rose-200/80 bg-rose-50/50 p-3 text-xs sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="block font-semibold text-slate-700">原路退回渠道 *</label>
                  <select
                    value={externalRefundChannel}
                    onChange={(e) => setExternalRefundChannel(e.target.value as "alipay" | "wechat" | "usdt" | "other")}
                    disabled={refundSubmitting}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800"
                  >
                    <option value="alipay">支付宝原路退回</option>
                    <option value="wechat">微信支付原路退回</option>
                    <option value="usdt">USDT 原路退回</option>
                    <option value="other">其他外部渠道退回</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block font-semibold text-slate-700">平台单号 / 退款参考号</label>
                  <Input
                    value={externalRefundRefInput}
                    onChange={(e) => setExternalRefundRefInput(e.target.value)}
                    placeholder="德云付平台单号或退款流水号（选填）"
                    disabled={refundSubmitting}
                    className="h-9 bg-white font-mono text-xs"
                    maxLength={120}
                  />
                </div>
              </div>
            ) : null}

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
              <div className="flex items-center justify-between py-0.5">
                <span className="text-slate-500">订单编号</span>
                <span className="font-mono font-semibold text-slate-900">{orderNoText}</span>
              </div>
              <div className="flex items-center justify-between py-0.5">
                <span className="text-slate-500">客户邮箱</span>
                <span className="font-medium text-slate-900">{order.customer_email || "—"}</span>
              </div>
              <div className="flex items-center justify-between py-0.5">
                <span className="text-slate-500">原支付方式</span>
                <span className="font-medium text-slate-900">
                  {order.payment_method ? getPaymentMethodLabel(order.payment_method) : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between py-0.5">
                <span className="text-slate-500">订单总额 / 商品已退</span>
                <span className="font-semibold text-slate-900">
                  {formatMoney(order.total_amount, order.currency)} / {formatMoney(refundedAmount, order.currency)}
                </span>
              </div>
              {refundCap.excludedAddonAmount > 0 ? (
                <div className="flex items-center justify-between py-0.5 text-amber-800">
                  <span>不可退增值服务费（自动扣除）</span>
                  <span className="font-semibold tabular-nums">-{formatMoney(refundCap.excludedAddonAmount, order.currency)}</span>
                </div>
              ) : null}
              <div className="mt-1 flex items-center justify-between border-t border-slate-200 pt-1.5">
                <span className="text-slate-600">本次最大可退商品金额</span>
                <span className="font-bold text-rose-600">{formatMoney(refundableAmount, order.currency)}</span>
              </div>
            </div>
            {refundCap.excludedAddonAmount > 0 ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                说明：增值服务费不包含在退款范围内，退款仅退还商品本身售价至账户余额；商品全额退完后订单状态将自动更新为已退款。
              </div>
            ) : null}

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                退款金额（{order.currency || "CNY"}） *
              </label>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={refundableAmount}
                  value={refundAmountInput}
                  onChange={(e) => setRefundAmountInput(e.target.value)}
                  disabled={refundSubmitting}
                  className="font-mono"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={refundSubmitting}
                  onClick={() => setRefundAmountInput(refundableAmount.toFixed(2))}
                >
                  全额
                </Button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">退款原因 *</label>
              <Input
                value={refundReasonInput}
                onChange={(e) => setRefundReasonInput(e.target.value)}
                placeholder="例如：商品缺货/账号异常，管理员核实退回产品订单金额"
                disabled={refundSubmitting}
                maxLength={200}
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              disabled={refundSubmitting}
              onClick={() => setRefundDialogOpen(false)}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={refundSubmitting || !refundReasonInput.trim()}
              onClick={() => void executeDirectRefund()}
            >
              {refundSubmitting ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              {refundMethodChoice === "snpay_api"
                ? "确认调用德云付原路退款"
                : refundMethodChoice === "external"
                  ? "确认补录原路退回"
                  : "确认退回客户余额"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminDetailDrawer>
  );
}

function CouponDetailCard({
  order,
  couponSummary,
  couponCode,
  originalTotal,
  discountAmount,
  manageHref,
  loading,
  onCopy,
}: {
  order: OrderRecord;
  couponSummary: OrderRelationCouponSummary | null;
  couponCode: string | null;
  originalTotal: number | null;
  discountAmount: number;
  manageHref: string | null;
  loading: boolean;
  onCopy: (text: string, label: string) => Promise<void>;
}) {
  const meta = couponSummary?.coupon ?? null;
  const redemptions = couponSummary?.redemptions ?? [];
  const latestRedemption = redemptions[0] ?? null;
  const diagnostics = couponSummary?.diagnostics ?? [];

  const redemptionBadge =
    latestRedemption?.status === "applied"
      ? { label: "已核销", cls: "border-emerald-200 bg-emerald-50 text-emerald-700" }
      : latestRedemption?.status === "released"
        ? { label: "已释放", cls: "border-rose-200 bg-rose-50 text-rose-700" }
        : { label: loading ? "核验中..." : "无核销流水", cls: "border-amber-200 bg-amber-50 text-amber-800" };

  return (
    <div
      data-testid="admin-order-coupon-section"
      className="rounded-xl border border-amber-200/90 bg-gradient-to-br from-amber-50/70 via-white to-orange-50/35 p-3.5 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-amber-100 text-amber-700">
            <TicketPercent className="h-3.5 w-3.5" />
          </span>
          <span className="text-sm font-semibold text-slate-950">优惠券与抵扣明细</span>
          <Badge variant="outline" className={cn("text-[11px]", redemptionBadge.cls)}>
            {redemptionBadge.label}
          </Badge>
          {meta?.batchLabel ? (
            <Badge variant="outline" className="border-slate-200 bg-white text-[11px] text-slate-600">
              批次：{meta.batchLabel}
            </Badge>
          ) : null}
        </div>
        {manageHref ? (
          <Link
            href={manageHref}
            className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-white px-2.5 py-1 text-xs font-medium text-amber-800 transition-colors hover:bg-amber-50"
          >
            <span>去优惠券管理查看</span>
            <ExternalLink className="h-3 w-3" />
          </Link>
        ) : null}
      </div>

      {/* 一致性只读诊断告警 */}
      {diagnostics.length > 0 ? (
        <div className="mt-2.5 space-y-1.5">
          {diagnostics.map((diag) => (
            <div
              key={diag.code}
              className={cn(
                "flex items-start gap-2 rounded-lg border px-3 py-2 text-xs leading-5",
                diag.level === "error"
                  ? "border-rose-300 bg-rose-50/90 text-rose-900"
                  : "border-amber-300 bg-amber-50/95 text-amber-950"
              )}
            >
              <AlertTriangle
                className={cn(
                  "mt-0.5 h-3.5 w-3.5 shrink-0",
                  diag.level === "error" ? "text-rose-600" : "text-amber-600"
                )}
              />
              <span className="font-medium">{diag.message}</span>
            </div>
          ))}
        </div>
      ) : null}

      <div className="mt-3 grid gap-2.5 rounded-xl border border-amber-200/70 bg-white/95 p-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="min-w-0 sm:col-span-2">
          <div className="text-[11px] text-slate-400">优惠券码 / 名称</div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {couponCode ? (
              <button
                type="button"
                onClick={() => void onCopy(couponCode, "优惠券码")}
                className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50/80 px-2 py-0.5 font-mono text-xs font-bold text-amber-900 transition-colors hover:bg-amber-100"
                title="点击复制优惠券码"
              >
                <span>{couponCode}</span>
                <Copy className="h-3 w-3 text-amber-700" />
              </button>
            ) : (
              <span className="text-slate-400">—</span>
            )}
            {meta?.name ? <span className="font-medium text-slate-800">{meta.name}</span> : null}
          </div>
        </div>
        <div className="min-w-0">
          <div className="text-[11px] text-slate-400">抵扣拆解</div>
          <div className="mt-1 font-semibold tabular-nums text-slate-900">
            {originalTotal !== null ? `${formatMoney(originalTotal, order.currency)} → ` : ""}
            <span className="text-amber-700">-{formatMoney(discountAmount, order.currency)}</span>
            {` → ${formatMoney(order.total_amount, order.currency)}`}
          </div>
        </div>
        <div className="min-w-0">
          <div className="text-[11px] text-slate-400">使用次数 / 券状态</div>
          <div className="mt-1 tabular-nums text-slate-800">
            {meta ? (
              <>
                <span className="font-semibold">{meta.usedCount} / {meta.maxUses}</span>
                <span className="mx-1.5 text-slate-300">·</span>
                <span>{statusLabel(meta.status)}</span>
              </>
            ) : (
              <span className="text-slate-400">{loading ? "读取中..." : "未查到主记录"}</span>
            )}
          </div>
        </div>
        {latestRedemption ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 pt-2 text-[11px] text-slate-500 sm:col-span-2 lg:col-span-4">
            <span>核销时间：{formatDate(latestRedemption.createdAt)}</span>
            {latestRedemption.releasedAt ? (
              <span className="font-medium text-rose-700">释放时间：{formatDate(latestRedemption.releasedAt)}</span>
            ) : null}
            {meta ? (
              <span>
                门槛：{meta.minOrderAmount > 0 ? `满 ${formatMoney(meta.minOrderAmount, order.currency)}` : "无门槛"}
              </span>
            ) : null}
            {meta?.expiresAt ? <span>券有效期：{formatDate(meta.expiresAt)}</span> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function RelationGroupCard({ group }: { group: BusinessRelationGroup }) {
  return (
    <div className="rounded-xl border border-slate-200/80 bg-white/95 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-slate-900">{group.label}</div>
        {group.error ? (
          <Badge variant="destructive" className="text-[10px]">{group.error}</Badge>
        ) : (
          <Badge variant="secondary" className="text-[10px] tabular-nums">{group.items.length}</Badge>
        )}
      </div>
      {group.items.length ? (
        <div className="space-y-2">
          {group.items.map((item) => (
            <div key={item.id} className="rounded-lg bg-slate-50/90 p-2.5 text-xs">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="break-words font-medium text-slate-900">{item.summary}</div>
                  <div className="mt-0.5 truncate font-mono text-[11px] text-slate-500" title={item.businessNo || item.label}>
                    {item.businessNo || item.label}
                  </div>
                </div>
                <div className="shrink-0 text-right text-[11px] text-slate-500">
                  {item.amount ? <div className="font-semibold tabular-nums text-primary">{item.amount}</div> : null}
                  {item.status ? <div>{statusLabel(item.status)}</div> : null}
                </div>
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-400">
                <span className="tabular-nums">{formatDate(item.createdAt)}</span>
                {item.href ? (
                  <Link className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline" href={item.href.trim()}>
                    <span>打开</span>
                    <ArrowUpRight className="h-3 w-3" />
                  </Link>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-lg bg-slate-50 px-3 py-4 text-center text-xs text-slate-400">暂无关联记录</div>
      )}
    </div>
  );
}

function TimelinePanel({ events }: { events: BusinessTimelineEvent[] }) {
  return (
    <div className="space-y-2.5">
      {events.map((event) => (
        <div key={event.id} className="flex gap-3">
          <div className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary ring-4 ring-blue-50" />
          <div className="min-w-0 flex-1 rounded-xl border border-slate-200/80 bg-white/95 p-3 text-xs">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-semibold text-slate-950">{event.title}</div>
                <div className="mt-0.5 break-words text-slate-600">{event.summary || "系统记录"}</div>
              </div>
              <div className="shrink-0 text-right text-[11px] text-slate-500">
                <div className="font-medium text-slate-600">{event.source || "系统记录"}</div>
                <div className="tabular-nums">{formatDate(event.occurredAt)}</div>
              </div>
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>{statusLabel(event.status)}</span>
              {event.href ? (
                <Link href={event.href.trim()} className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline">
                  <span>查看来源</span>
                  <ArrowUpRight className="h-3 w-3" />
                </Link>
              ) : null}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
