"use client";

import { useMemo, useRef, useState } from "react";
import { AlertTriangle, Loader2, Mail, QrCode, RefreshCw, Send, ShieldAlert } from "lucide-react";
import { toast } from "sonner";

import { EsimDeliveryView } from "@/components/orders/EsimDeliveryView";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import type { OrderRelationEsimDelivery } from "@/lib/admin/order-relations";
import { hasEsimLpaDelivery, parseEsimDeliveryBlocks } from "@/lib/orders/esim-delivery";
import type { OrderItemRecord, OrderRecord } from "@/lib/orders/order-types";
import {
  computeOrderFulfillmentStatus,
  getOrderFulfillmentStatusLabel,
  getOrderItemDeliveryStatusLabel,
  getOrderItemDeliveryTypeLabel,
  summarizeFulfillmentItems,
} from "@/lib/orders/order-fulfillment-status";

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  return new Date(value).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });
}

function statusClass(status: string) {
  if (status === "delivered" || status === "not_required") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (status === "refunded_closed") return "border-violet-200 bg-violet-50 text-violet-700";
  if (status === "closed" || status === "cancelled") return "border-slate-200 bg-slate-100 text-slate-600";
  if (status === "failed") return "border-red-200 bg-red-50 text-red-700";
  if (status === "processing") return "border-blue-200 bg-blue-50 text-blue-700";
  return "border-amber-200 bg-amber-50 text-amber-700";
}

export default function OrderFulfillmentPanel({
  order,
  esimDeliveries,
  onReload,
}: {
  order: OrderRecord;
  esimDeliveries?: OrderRelationEsimDelivery[];
  onReload: () => Promise<void>;
}) {
  const [manualItem, setManualItem] = useState<OrderItemRecord | null>(null);
  const [deliveryContent, setDeliveryContent] = useState("");
  const [deliveryNote, setDeliveryNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [retryingAuto, setRetryingAuto] = useState(false);
  const [forceDialogOpen, setForceDialogOpen] = useState(false);
  const [checkingUncertain, setCheckingUncertain] = useState(false);
  const [forceRetrying, setForceRetrying] = useState(false);
  const [forceConfirmed, setForceConfirmed] = useState(false);
  const [forceNote, setForceNote] = useState("");
  const [uncertainError, setUncertainError] = useState("");
  const [uncertainInspection, setUncertainInspection] = useState<{
    items: Array<{
      id: string;
      supplier: string;
      supplier_label: string;
      last_error_code: string | null;
      last_attempt_at: string | null;
      provider_order_code: string | null;
      status: string;
      live_balance: string | null;
      live_balance_currency: string | null;
      balance_check_error: string | null;
      can_force_retry: boolean;
      upstream_order_found: boolean;
      block_reason: string | null;
      notice: string;
    }>;
    anyCanForceRetry: boolean;
    anyUpstreamOrderFound: boolean;
    checkedAt: string;
  } | null>(null);
  const submitLockRef = useRef(false);
  const retryLockRef = useRef(false);
  const forceRetryLockRef = useRef(false);

  const summaries = useMemo(
    () => summarizeFulfillmentItems(order.order_items ?? [], order.order_deliveries ?? []),
    [order.order_deliveries, order.order_items]
  );
  const aggregateStatus = computeOrderFulfillmentStatus(summaries);
  const isRefundedOrder = order.status === "refunded" || order.payment_status === "refunded";
  const isCancelledOrder = order.status === "cancelled";
  const isExpiredOrder = order.status === "expired";
  const isTerminalClosedOrder = isRefundedOrder || isCancelledOrder || isExpiredOrder;
  const closedBadgeTone = isRefundedOrder ? "refunded_closed" : "closed";
  const closedAggregateLabel = isRefundedOrder
    ? aggregateStatus === "delivered"
      ? "已完成（已退款）"
      : "已退款关闭"
    : isCancelledOrder
      ? "已取消关闭"
      : isExpiredOrder
        ? "已过期关闭"
        : null;
  const closedItemLabel = isRefundedOrder
    ? "已退款关闭"
    : isCancelledOrder
      ? "已取消"
      : isExpiredOrder
        ? "已过期关闭"
        : null;
  const isOrderDeliverable =
    order.payment_status === "paid" &&
    !["cancelled", "expired", "refunded", "failed"].includes(order.status);

  const pendingItems = useMemo(
    () =>
      (order.order_items ?? []).filter((item) => {
        const summary = summaries.find((entry) => entry.itemId === item.id);
        return summary && summary.deliveryStatus !== "delivered" && summary.deliveryStatus !== "not_required";
      }),
    [order.order_items, summaries]
  );

  const hasPendingAutoDelivery = useMemo(
    () =>
      isOrderDeliverable &&
      summaries.some(
        (item) =>
          item.deliveryType === "auto_delivery" &&
          item.deliveryStatus !== "delivered" &&
          item.deliveryStatus !== "not_required"
      ),
    [isOrderDeliverable, summaries]
  );

  const parsedEsimItems = useMemo(() => {
    const itemNameById = new Map<string, string>();
    for (const item of order.order_items ?? []) {
      if (item.id && item.product_name) {
        itemNameById.set(item.id, item.product_name);
      }
    }
    const deliveryNoteById = new Map<string, string | null>();
    const candidateRows: Array<{
      id: string;
      product_name: string;
      content: string;
      delivered_at: string | null;
      delivery_note: string | null;
    }> = [];
    const seenIds = new Set<string>();

    for (const delivery of order.order_deliveries ?? []) {
      if (delivery.id) {
        deliveryNoteById.set(delivery.id, delivery.delivery_note ?? null);
      }
      if (!hasEsimLpaDelivery(delivery.delivery_content)) continue;
      const key = delivery.id || `inline-${candidateRows.length}`;
      seenIds.add(key);
      candidateRows.push({
        id: key,
        product_name:
          (delivery.order_item_id ? itemNameById.get(delivery.order_item_id) : null) ??
          order.order_items?.[0]?.product_name ??
          "国际旅行流量 eSIM",
        content: delivery.delivery_content ?? "",
        delivered_at: delivery.delivered_at ?? delivery.created_at ?? null,
        delivery_note: delivery.delivery_note ?? null,
      });
    }

    for (const rel of esimDeliveries ?? []) {
      if (!rel?.content || !hasEsimLpaDelivery(rel.content)) continue;
      if (rel.id && seenIds.has(rel.id)) continue;
      if (rel.id) seenIds.add(rel.id);
      candidateRows.push({
        id: rel.id || `rel-${candidateRows.length}`,
        product_name:
          rel.productName ||
          (rel.orderItemId ? itemNameById.get(rel.orderItemId) : null) ||
          order.order_items?.[0]?.product_name ||
          "国际旅行流量 eSIM",
        content: rel.content,
        delivered_at: rel.deliveredAt ?? null,
        delivery_note: rel.deliveryNote ?? (rel.id ? deliveryNoteById.get(rel.id) ?? null : null),
      });
    }

    return parseEsimDeliveryBlocks(candidateRows, order.order_items?.[0]?.product_name ?? "国际旅行流量 eSIM");
  }, [esimDeliveries, order.order_deliveries, order.order_items]);

  function openManualDialog(item: OrderItemRecord) {
    setManualItem(item);
    setDeliveryContent("");
    setDeliveryNote("");
  }

  async function retryAutoDelivery() {
    if (retryingAuto || retryLockRef.current) return;
    if (!window.confirm("确认重新触发该订单的自动发货流程（将先检查本地卡密库存，再按商品绑定走供应商自动采购）？")) return;

    retryLockRef.current = true;
    setRetryingAuto(true);
    try {
      const response = await fetch(`/api/admin/orders/${order.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "retry_auto_delivery" }),
      });
      const result = (await response.json().catch(() => null)) as { error?: string; deliveredCount?: number } | null;
      if (!response.ok) throw new Error(result?.error ?? "重试自动发货失败");
      toast.success(
        result?.deliveredCount && result.deliveredCount > 0
          ? `自动发货已完成（共交付 ${result.deliveredCount} 项）`
          : "已触发自动发货检查"
      );
      await onReload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "重试自动发货失败");
    } finally {
      retryLockRef.current = false;
      setRetryingAuto(false);
    }
  }

  async function openForceRetryDialog() {
    setForceDialogOpen(true);
    setForceConfirmed(false);
    setForceNote("");
    setUncertainError("");
    setUncertainInspection(null);
    setCheckingUncertain(true);
    try {
      const response = await fetch(`/api/admin/orders/${order.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "check_uncertain_delivery" }),
      });
      const result = (await response.json().catch(() => null)) as {
        error?: string;
        inspection?: typeof uncertainInspection;
      } | null;
      if (!response.ok || !result?.inspection) {
        throw new Error(result?.error ?? "上游状态核对失败");
      }
      setUncertainInspection(result.inspection);
    } catch (error) {
      setUncertainError(error instanceof Error ? error.message : "上游状态核对失败");
    } finally {
      setCheckingUncertain(false);
    }
  }

  async function submitForceRetry() {
    if (forceRetrying || forceRetryLockRef.current) return;
    const trimmedNote = forceNote.trim();
    if (!forceConfirmed || trimmedNote.length < 4) {
      toast.error("请先勾选确认上游未扣款，并填写至少 4 个字的核对备注");
      return;
    }
    forceRetryLockRef.current = true;
    setForceRetrying(true);
    try {
      const response = await fetch(`/api/admin/orders/${order.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "force_retry_uncertain_delivery",
          confirm_upstream_unpaid: true,
          note: trimmedNote,
        }),
      });
      const result = (await response.json().catch(() => null)) as {
        error?: string;
        deliveredCount?: number;
      } | null;
      if (!response.ok) throw new Error(result?.error ?? "强制重发失败");
      toast.success(
        result?.deliveredCount && result.deliveredCount > 0
          ? `已解锁并完成补发（共交付 ${result.deliveredCount} 项）`
          : "已解锁并触发自动发货"
      );
      setForceDialogOpen(false);
      await onReload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "强制重发失败");
    } finally {
      forceRetryLockRef.current = false;
      setForceRetrying(false);
    }
  }

  async function submitManualDelivery() {
    if (!manualItem || saving || submitLockRef.current) return;
    const content = deliveryContent.trim();
    const note = deliveryNote.trim();
    if (!content) {
      toast.error("请填写发货内容");
      return;
    }

    submitLockRef.current = true;
    setSaving(true);
    try {
      const response = await fetch(`/api/admin/orders/${order.id}/items/${manualItem.id}/deliver`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ delivery_content: content, delivery_note: note || null }),
      });
      const result = (await response.json().catch(() => null)) as {
        error?: string;
        orderCompleted?: boolean;
        emailSent?: boolean;
        recipientEmail?: string | null;
        emailReason?: string | null;
      } | null;
      if (!response.ok) throw new Error(result?.error ?? "手动发货失败");

      const doneSuffix = result?.orderCompleted ? "（订单已全部完成）" : "（仍有其他待交付项）";
      if (result?.emailSent && result.recipientEmail) {
        toast.success(`手动发货成功，发货内容已发送至 ${result.recipientEmail}${doneSuffix}`);
      } else if (result?.recipientEmail) {
        toast.warning(`手动发货成功${doneSuffix}，但收货邮箱发送未完成：${result.emailReason || "请检查邮件服务"}`);
      } else {
        toast.success(`手动发货成功${doneSuffix}（该订单未填写有效收货邮箱，客户可在订单中心查看）`);
      }

      setManualItem(null);
      setDeliveryContent("");
      setDeliveryNote("");
      await onReload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "手动发货失败");
    } finally {
      submitLockRef.current = false;
      setSaving(false);
    }
  }

  return (
    <section className="rounded-xl border">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <div className="font-semibold">订单项交付状态</div>
        <div className="flex flex-wrap items-center gap-2">
          {isOrderDeliverable && pendingItems.length > 0 ? (
            <Button
              type="button"
              size="sm"
              className="bg-orange-600 text-white hover:bg-orange-700"
              disabled={saving || retryingAuto}
              data-testid="admin-order-manual-deliver-btn"
              onClick={() => openManualDialog(pendingItems[0])}
            >
              <Send className="mr-1.5 h-3.5 w-3.5" />
              手动发货
            </Button>
          ) : null}
          {hasPendingAutoDelivery ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={retryingAuto || saving || forceRetrying}
                onClick={() => void retryAutoDelivery()}
              >
                {retryingAuto ? "自动发货重试中..." : "重试自动发货"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="admin-order-force-retry-btn"
                className="border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                disabled={retryingAuto || saving || forceRetrying}
                onClick={() => void openForceRetryDialog()}
              >
                <ShieldAlert className="mr-1.5 h-3.5 w-3.5" />
                核对并强制重发
              </Button>
            </>
          ) : null}
          <Badge
            variant="outline"
            className={statusClass(isTerminalClosedOrder ? closedBadgeTone : aggregateStatus)}
          >
            {closedAggregateLabel ?? getOrderFulfillmentStatusLabel(aggregateStatus)}
          </Badge>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr>
              <th className="px-4 py-2 text-left">商品名称</th>
              <th className="px-3 py-2 text-left">数量</th>
              <th className="px-3 py-2 text-left">交付类型</th>
              <th className="px-3 py-2 text-left">交付状态</th>
              <th className="px-3 py-2 text-left">已交付</th>
              <th className="px-3 py-2 text-left">处理中</th>
              <th className="px-3 py-2 text-left">交付时间</th>
              <th className="px-3 py-2 text-left">失败原因</th>
              <th className="px-3 py-2 text-right">操作</th>
            </tr>
          </thead>
          <tbody>
            {summaries.map((item) => {
              const rawItem = (order.order_items ?? []).find((entry) => entry.id === item.itemId);
              const completed = item.deliveryStatus === "delivered" || item.deliveryStatus === "not_required";
              const itemClosed = !completed && isTerminalClosedOrder;
              return (
                <tr key={item.itemId} className="border-t align-middle">
                  <td className="px-4 py-3 font-medium text-slate-900">{item.productName}</td>
                  <td className="px-3 py-3">{item.quantity}</td>
                  <td className="px-3 py-3">{getOrderItemDeliveryTypeLabel(item.deliveryType)}</td>
                  <td className="px-3 py-3">
                    <Badge
                      variant="outline"
                      className={statusClass(itemClosed ? closedBadgeTone : item.deliveryStatus)}
                    >
                      {itemClosed && closedItemLabel
                        ? closedItemLabel
                        : getOrderItemDeliveryStatusLabel(item.deliveryStatus, item.deliveryType)}
                    </Badge>
                  </td>
                  <td className="px-3 py-3">{item.deliveredQuantity}</td>
                  <td className="px-3 py-3">{itemClosed ? 0 : item.pendingQuantity}</td>
                  <td className="px-3 py-3">{formatDate(item.deliveredAt)}</td>
                  <td className="px-3 py-3 text-slate-500">
                    {item.failureReason
                      ? itemClosed
                        ? `关闭前记录：${item.failureReason}`
                        : item.failureReason
                      : "—"}
                  </td>
                  <td className="px-3 py-3 text-right">
                    {!completed && isOrderDeliverable && rawItem ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 border-orange-300 bg-orange-50 px-2.5 text-xs font-medium text-orange-700 hover:bg-orange-100"
                        disabled={saving || retryingAuto}
                        onClick={() => openManualDialog(rawItem)}
                      >
                        手动发货
                      </Button>
                    ) : (
                      <span className="text-xs text-slate-400">
                        {completed ? "已完成" : itemClosed ? "无需处理" : "—"}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {parsedEsimItems.length > 0 ? (
        <div
          data-testid="admin-order-esim-delivery-preview"
          className="border-t border-slate-200/80 bg-sky-50/35 px-4 py-4"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-900">
              <QrCode className="h-3.5 w-3.5 text-sky-600" />
              <span>已发货 eSIM 激活二维码与参数卡片</span>
            </div>
            <Badge variant="outline" className="border-sky-200 bg-white text-[11px] text-sky-700">
              共 {parsedEsimItems.length} 张 eSIM
            </Badge>
          </div>
          <EsimDeliveryView
            summary={{
              orderNo: order.order_no || order.id,
              productName: parsedEsimItems[0]?.productName ?? order.order_items?.[0]?.product_name,
            }}
            items={parsedEsimItems}
            compact
          />
        </div>
      ) : null}

      <Dialog
        open={Boolean(manualItem)}
        onOpenChange={(open) => {
          if (!open && !saving) {
            setManualItem(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-[540px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Send className="h-4 w-4 text-orange-600" />
              手动发货并发送至客户收货邮箱
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              提交后将写入订单交付凭证、自动把完整发货内容发送至客户收货邮箱，并将订单更新为「已完成」。
            </DialogDescription>
          </DialogHeader>

          {manualItem ? (
            <div className="space-y-4 py-1">
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-xs">
                <div className="font-semibold text-slate-900">{manualItem.product_name}</div>
                {manualItem.sku_title ? (
                  <div className="mt-1 text-slate-500">商品规格：{manualItem.sku_title}</div>
                ) : null}
                <div className="mt-2 flex items-center gap-1.5 text-slate-700">
                  <Mail className="h-3.5 w-3.5 text-orange-600" />
                  <span>客户收货邮箱：</span>
                  <span className="font-medium text-slate-900">
                    {order.customer_email || "（订单未填写接收邮箱，将尝试使用账号邮箱）"}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="manual-delivery-content" className="text-xs font-medium text-slate-700">
                  发货内容（必填，如账号密码 / 卡密 / 兑换码 / 激活链接）
                </Label>
                <textarea
                  id="manual-delivery-content"
                  value={deliveryContent}
                  onChange={(event) => setDeliveryContent(event.target.value)}
                  disabled={saving}
                  rows={6}
                  autoFocus
                  className="min-h-[120px] w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100 disabled:bg-slate-100"
                  placeholder="请输入要发给客户的完整发货内容（支持多行，右下角可拖拽调整高度）..."
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="manual-delivery-note" className="text-xs font-medium text-slate-700">
                  使用说明 / 备注（选填，将一并附在发货邮件中）
                </Label>
                <input
                  id="manual-delivery-note"
                  value={deliveryNote}
                  onChange={(event) => setDeliveryNote(event.target.value)}
                  disabled={saving}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100 disabled:bg-slate-100"
                  placeholder="例如：登录后请及时修改密码，如有问题联系在线客服"
                />
              </div>
            </div>
          ) : null}

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={() => setManualItem(null)}
            >
              取消
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={saving || !deliveryContent.trim()}
              onClick={() => void submitManualDelivery()}
              className="bg-orange-600 text-white hover:bg-orange-700"
            >
              {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Send className="mr-1.5 h-3.5 w-3.5" />}
              {saving ? "发货并发送邮件中..." : "确认发货并发送邮件"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={forceDialogOpen}
        onOpenChange={(open) => {
          if (!open && !forceRetrying) {
            setForceDialogOpen(false);
          }
        }}
      >
        <DialogContent className="sm:max-w-[560px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <ShieldAlert className="h-4 w-4 text-amber-600" />
              核对上游扣款并强制重发
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              为防止重复扣款，解锁前会先实时读取上游余额与订单锁状态。仅确认未成单、未扣款后方可解锁重发，操作将写入管理员审计日志。
            </DialogDescription>
          </DialogHeader>

          {checkingUncertain ? (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 py-8 text-xs text-slate-600">
              <Loader2 className="h-4 w-4 animate-spin text-amber-600" />
              正在实时核对上游订单状态与账户余额...
            </div>
          ) : uncertainError ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {uncertainError}
            </div>
          ) : uncertainInspection && uncertainInspection.items.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
              当前订单没有处于「结果不明确（UNCERTAIN）」的采购锁，请直接点击「重试自动发货」。
            </div>
          ) : uncertainInspection ? (
            <div className="space-y-3 py-1">
              {uncertainInspection.items.map((item) => (
                <div
                  key={item.id}
                  className={
                    item.can_force_retry
                      ? "rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-xs"
                      : "rounded-xl border border-red-200 bg-red-50/70 p-3 text-xs"
                  }
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      {item.supplier_label}（{item.status}）
                    </span>
                    <span className="font-medium text-slate-700">
                      实时余额：
                      {item.live_balance !== null
                        ? `¥${item.live_balance} ${item.live_balance_currency || "CNY"}`
                        : item.balance_check_error || "暂不可读取"}
                    </span>
                  </div>
                  <div className="mt-1.5 grid grid-cols-1 gap-1 text-slate-600 sm:grid-cols-2">
                    <div>失败原因码：{item.last_error_code || "—"}</div>
                    <div>上次尝试：{formatDate(item.last_attempt_at)}</div>
                    <div className="sm:col-span-2">
                      上游订单号：{item.provider_order_code || "无（未返回单号）"}
                    </div>
                  </div>
                  {item.block_reason ? (
                    <div className="mt-2 flex items-start gap-1.5 font-medium text-red-700">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{item.block_reason}</span>
                    </div>
                  ) : (
                    <div className="mt-2 text-amber-900">{item.notice}</div>
                  )}
                </div>
              ))}

              {uncertainInspection.anyCanForceRetry && !uncertainInspection.anyUpstreamOrderFound ? (
                <div className="space-y-3 pt-1">
                  <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-amber-200 bg-white p-2.5 text-xs text-slate-800">
                    <input
                      type="checkbox"
                      checked={forceConfirmed}
                      disabled={forceRetrying}
                      onChange={(event) => setForceConfirmed(event.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-amber-600"
                    />
                    <span>
                      我已人工核对上游后台订单记录与实时余额，确认该笔订单<strong>未成单、未扣款</strong>，同意解锁并重新发起采购。
                    </span>
                  </label>
                  <div className="space-y-1">
                    <Label htmlFor="force-retry-note" className="text-xs font-medium text-slate-700">
                      核对备注（必填，至少 4 字，将记入审计日志）
                    </Label>
                    <input
                      id="force-retry-note"
                      value={forceNote}
                      disabled={forceRetrying}
                      onChange={(event) => setForceNote(event.target.value)}
                      placeholder="例如：已核对滴滴后台无订单，余额 49.56 未扣款"
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100"
                    />
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={forceRetrying}
              onClick={() => setForceDialogOpen(false)}
            >
              取消
            </Button>
            {uncertainInspection && !checkingUncertain ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={forceRetrying}
                onClick={() => void openForceRetryDialog()}
              >
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                重新核对
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              disabled={
                checkingUncertain ||
                forceRetrying ||
                !uncertainInspection?.anyCanForceRetry ||
                Boolean(uncertainInspection?.anyUpstreamOrderFound) ||
                !forceConfirmed ||
                forceNote.trim().length < 4
              }
              onClick={() => void submitForceRetry()}
              className="bg-amber-600 text-white hover:bg-amber-700"
            >
              {forceRetrying ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldAlert className="mr-1.5 h-3.5 w-3.5" />
              )}
              {forceRetrying ? "解锁重发中..." : "确认未扣款并强制重发"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
