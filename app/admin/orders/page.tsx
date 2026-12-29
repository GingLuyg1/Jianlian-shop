"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Copy, Download, Eye, Loader2, RefreshCcw, Search, Sparkles, TicketPercent, X } from "lucide-react";
import { toast } from "sonner";

import AdminEmptyState from "@/components/admin/AdminEmptyState";
import AdminErrorState from "@/components/admin/AdminErrorState";
import { AdminGlassSelect } from "@/components/admin/v2/AdminGlassSelect";
import AdminPageShell from "@/components/admin/AdminPageShell";
import AdminTableSkeleton from "@/components/admin/AdminTableSkeleton";
import AdminOrderDetailDrawer from "@/components/admin/orders/AdminOrderDetailDrawer";
import AdminDateRangePicker from "@/components/admin/v2/AdminDateRangePicker";
import {
  AdminFilterBar,
  AdminListPagination,
  AdminListSurface,
  AdminTableViewport,
  adminListControlClass,
  adminListRowClass,
  adminListTableHeadClass,
} from "@/components/admin/v2/AdminList";
import glass from "@/components/admin/v2/AdminPremiumGlass.module.css";
import AdminStatusBadge from "@/components/admin/v2/AdminStatusBadge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  deriveCombinedStatusFilterValue,
  getCombinedOrderStatusBadge,
  mapCombinedStatusFilterToParams,
} from "@/lib/orders/combined-order-status.mjs";
import { getOrderErrorMessage } from "@/lib/orders/order-queries";
import { computeOrderRefundSummary } from "@/lib/orders/order-refund-display";
import {
  normalizeOrderStatus,
  normalizePaymentStatus,
} from "@/lib/orders/order-status";
import type { OrderRecord } from "@/lib/orders/order-types";
import { getPaymentMethodLabel } from "@/lib/payments/payment-methods";
import { cn } from "@/lib/utils";

const PAGE_SIZE_OPTIONS = [20, 50, 100];
const ALL_VALUE = "all";
const ORDER_ATTENTION_VALUES = ["pending_orders", "manual_delivery", "auto_delivery_failed", "inventory_shortage"] as const;

function formatMoney(value: number | string | null | undefined, currency = "CNY") {
  const n = Number(value ?? 0);
  const symbol = currency === "CNY" ? "¥" : currency ? `${currency} ` : "";
  return `${symbol}${Number.isFinite(n) ? n.toFixed(2) : "0.00"}`;
}

function formatDateParts(value: string | null | undefined): { date: string; time: string; full: string } {
  if (!value) return { date: "—", time: "", full: "未记录" };
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return { date: String(value), time: "", full: String(value) };
  const full = d.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });
  const parts = full.split(/\s+/);
  return {
    date: parts[0] ?? full,
    time: parts[1] ?? "",
    full,
  };
}

function getDeliveryLabel(deliveryType: string | null | undefined) {
  if (deliveryType === "automatic") return "自动发货";
  if (deliveryType === "shipping") return "物流发货";
  if (deliveryType === "card") return "卡密交付";
  if (deliveryType === "account") return "账号交付";
  return "人工处理";
}

function getOrderPaymentChannelBadgeClass(method: string | null | undefined) {
  const value = String(method ?? "").trim().toLowerCase();
  if (value.startsWith("alipay")) return "border-sky-200 bg-sky-50 text-sky-700";
  if (value.startsWith("wechat") || value.startsWith("wxpay")) return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (value.startsWith("usdt")) return "border-violet-200 bg-violet-50 text-violet-700";
  if (value === "balance") return "border-orange-200 bg-orange-50 text-orange-700";
  return "border-slate-200 bg-slate-50 text-slate-600";
}

function getOrderNo(order: OrderRecord | null | undefined) {
  return order?.order_no || order?.id || "—";
}

function shortenCouponCode(code: string) {
  const trimmed = code.trim();
  if (trimmed.length <= 16) return trimmed;
  return `${trimmed.slice(0, 10)}…${trimmed.slice(-4)}`;
}

export default function AdminOrdersPage() {
  const searchParams = useSearchParams();
  const initialAttention = ORDER_ATTENTION_VALUES.includes(searchParams.get("attention") as (typeof ORDER_ATTENTION_VALUES)[number])
    ? (searchParams.get("attention") as (typeof ORDER_ATTENTION_VALUES)[number])
    : ALL_VALUE;
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState(searchParams.get("search") ?? searchParams.get("orderId") ?? "");
  const [status, setStatus] = useState(searchParams.get("status") ?? ALL_VALUE);
  const [paymentStatus, setPaymentStatus] = useState(searchParams.get("paymentStatus") ?? ALL_VALUE);
  const [deliveryType, setDeliveryType] = useState(searchParams.get("deliveryType") ?? ALL_VALUE);
  const [hasAddonsFilter, setHasAddonsFilter] = useState(searchParams.get("hasAddons") ?? ALL_VALUE);
  const [hasCouponFilter, setHasCouponFilter] = useState(searchParams.get("hasCoupon") ?? ALL_VALUE);
  const [attention, setAttention] = useState(initialAttention);
  const [startDate, setStartDate] = useState(searchParams.get("startDate") ?? "");
  const [endDate, setEndDate] = useState(searchParams.get("endDate") ?? "");
  const [sort, setSort] = useState(searchParams.get("sort") ?? "created_at_desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);

  const totalPages = Math.max(1, Math.ceil(count / pageSize));
  const [debouncedSearch, setDebouncedSearch] = useState(search);
  const ordersAbortRef = useRef<AbortController | null>(null);
  const ordersReqSeqRef = useRef(0);
  const lastSearchParamsRef = useRef(searchParams.toString());

  useEffect(() => {
    const currentParams = searchParams.toString();
    if (currentParams === lastSearchParamsRef.current) return;
    lastSearchParamsRef.current = currentParams;
    const nextSearch = searchParams.get("search") ?? searchParams.get("orderId") ?? "";
    const nextStatus = searchParams.get("status") ?? ALL_VALUE;
    const nextPay = searchParams.get("paymentStatus") ?? ALL_VALUE;
    const nextDelivery = searchParams.get("deliveryType") ?? ALL_VALUE;
    const nextAddons = searchParams.get("hasAddons") ?? ALL_VALUE;
    const nextCoupon = searchParams.get("hasCoupon") ?? ALL_VALUE;
    const nextAtt = ORDER_ATTENTION_VALUES.includes(searchParams.get("attention") as (typeof ORDER_ATTENTION_VALUES)[number])
      ? (searchParams.get("attention") as (typeof ORDER_ATTENTION_VALUES)[number])
      : ALL_VALUE;
    setSearch(nextSearch);
    setDebouncedSearch(nextSearch);
    setStatus(nextStatus);
    setPaymentStatus(nextPay);
    setDeliveryType(nextDelivery);
    setHasAddonsFilter(nextAddons);
    setHasCouponFilter(nextCoupon);
    setAttention(nextAtt);
    setStartDate(searchParams.get("startDate") ?? "");
    setEndDate(searchParams.get("endDate") ?? "");
    setPage(1);
  }, [searchParams]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const hasFilters = Boolean(
    search.trim() ||
    status !== ALL_VALUE ||
    paymentStatus !== ALL_VALUE ||
    deliveryType !== ALL_VALUE ||
    hasAddonsFilter !== ALL_VALUE ||
    hasCouponFilter !== ALL_VALUE ||
    attention !== ALL_VALUE ||
    startDate ||
    endDate
  );

  const loadOrders = useCallback(async () => {
    ordersAbortRef.current?.abort();
    const controller = new AbortController();
    ordersAbortRef.current = controller;
    const seq = ++ordersReqSeqRef.current;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        sort,
      });
      if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());
      if (status !== ALL_VALUE) params.set("status", status);
      if (paymentStatus !== ALL_VALUE) params.set("paymentStatus", paymentStatus);
      if (deliveryType !== ALL_VALUE) params.set("deliveryType", deliveryType);
      if (hasAddonsFilter !== ALL_VALUE) params.set("hasAddons", hasAddonsFilter);
      if (hasCouponFilter !== ALL_VALUE) params.set("hasCoupon", hasCouponFilter);
      if (attention !== ALL_VALUE) params.set("attention", attention);
      if (startDate) params.set("startDate", startDate);
      if (endDate) params.set("endDate", endDate);

      const [sortField, sortDirection] = sort === "amount_desc"
        ? ["total_amount", "desc"]
        : sort === "amount_asc"
          ? ["total_amount", "asc"]
          : sort.split("_").slice(-1)[0] === "asc"
            ? [sort.replace(/_asc$/, ""), "asc"]
            : [sort.replace(/_desc$/, ""), "desc"];
      params.set("sortBy", sortField);
      params.set("sortDirection", sortDirection);

      const response = await fetch(`/api/admin/orders?${params.toString()}`, { cache: "no-store", signal: controller.signal });
      const payload = await response.json().catch(() => null);
      if (seq !== ordersReqSeqRef.current || controller.signal.aborted) return;
      if (!response.ok) throw new Error(payload?.error || "订单列表读取失败");
      const nextOrders: OrderRecord[] = payload.orders ?? [];
      setOrders(nextOrders);
      setSelectedOrder((current) =>
        current ? (nextOrders.find((item) => item.id === current.id) ?? current) : null
      );
      setCount(Number(payload.count ?? 0));
    } catch (err) {
      if (controller.signal.aborted || seq !== ordersReqSeqRef.current) return;
      setError(getOrderErrorMessage(err));
    } finally {
      if (seq === ordersReqSeqRef.current && !controller.signal.aborted) setLoading(false);
    }
  }, [attention, debouncedSearch, deliveryType, endDate, hasAddonsFilter, hasCouponFilter, page, pageSize, paymentStatus, sort, startDate, status]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  function updateOrderInList(order: OrderRecord) {
    setOrders((current) => current.map((item) => (item.id === order.id ? order : item)));
    setSelectedOrder((current) => (current?.id === order.id ? order : current));
  }

  function resetFilters() {
    setSearch("");
    setStatus(ALL_VALUE);
    setPaymentStatus(ALL_VALUE);
    setDeliveryType(ALL_VALUE);
    setHasAddonsFilter(ALL_VALUE);
    setHasCouponFilter(ALL_VALUE);
    setAttention(ALL_VALUE);
    setStartDate("");
    setEndDate("");
    setSort("created_at_desc");
    setPage(1);
  }

  function copyQuick(value: string, label: string) {
    if (!value.trim()) return;
    void navigator.clipboard.writeText(value).then(
      () => toast.success(`已复制${label}`),
      () => toast.error("复制失败")
    );
  }

  async function handleExportFilteredCsv() {
    if (exporting) return;
    setExporting(true);
    try {
      const params = new URLSearchParams({ sort });
      if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());
      if (status !== ALL_VALUE) params.set("status", status);
      if (paymentStatus !== ALL_VALUE) params.set("paymentStatus", paymentStatus);
      if (deliveryType !== ALL_VALUE) params.set("deliveryType", deliveryType);
      if (hasAddonsFilter !== ALL_VALUE) params.set("hasAddons", hasAddonsFilter);
      if (hasCouponFilter !== ALL_VALUE) params.set("hasCoupon", hasCouponFilter);
      if (attention !== ALL_VALUE) params.set("attention", attention);
      if (startDate) params.set("startDate", startDate);
      if (endDate) params.set("endDate", endDate);
      const [sortField, sortDirection] = sort === "amount_desc"
        ? ["total_amount", "desc"]
        : sort === "amount_asc"
          ? ["total_amount", "asc"]
          : sort.split("_").slice(-1)[0] === "asc"
            ? [sort.replace(/_asc$/, ""), "asc"]
            : [sort.replace(/_desc$/, ""), "desc"];
      params.set("sortBy", sortField);
      params.set("sortDirection", sortDirection);

      const response = await fetch(`/api/admin/orders/export?${params.toString()}`, {
        cache: "no-store",
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(payload?.error || `订单导出失败（HTTP ${response.status}）`);
      }
      const blob = await response.blob();
      const rowCount = response.headers.get("x-export-row-count") || "";
      const disposition = response.headers.get("content-disposition") || "";
      const nameMatch = disposition.match(/filename="([^"]+)"/);
      const fileName = nameMatch?.[1] || `jianlian-orders-filtered-${new Date().toISOString().slice(0, 10)}.csv`;
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
      toast.success(rowCount ? `已导出 ${rowCount} 条脱敏订单记录` : "订单 CSV 导出成功");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "订单导出失败，请稍后重试");
    } finally {
      setExporting(false);
    }
  }

  return (
    <AdminPageShell
      variant="v2"
      title="订单管理"
      description="查看真实订单、优惠券抵扣、关联业务和处理时间线。"
      actions={(
        <div className="flex flex-wrap items-center gap-2">
          <Button
            className="h-10 whitespace-nowrap sm:h-9"
            variant="outline"
            size="sm"
            onClick={() => void handleExportFilteredCsv()}
            disabled={exporting}
          >
            {exporting ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="mr-1.5 h-3.5 w-3.5" />
            )}
            导出筛选 CSV
          </Button>
          <Button className="h-10 whitespace-nowrap sm:h-9" variant="outline" size="sm" onClick={() => void loadOrders()} disabled={loading}>
            <RefreshCcw className={cn("mr-1.5 h-3.5 w-3.5", loading && "animate-spin")} />
            重新加载
          </Button>
        </div>
      )}
    >
      <div className="flex min-h-0 min-w-0 w-full max-w-full flex-1 flex-col overflow-hidden">
        <AdminListSurface className={cn(glass.liquidTableShell, "rounded-2xl")}>
          <div className={cn(glass.liquidFilterDock, "flex min-w-0 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/70 px-3 py-2.5 sm:px-4")}>
            <div className={cn(glass.liquidPillGroup, "flex min-w-0 flex-wrap items-center gap-1 rounded-xl p-1")}>
              {[
                { value: ALL_VALUE, label: "全部订单" },
                { value: "pending_orders", label: "待处理订单" },
                { value: "manual_delivery", label: "待人工交付" },
                { value: "auto_delivery_failed", label: "自动发货失败" },
                { value: "inventory_shortage", label: "库存不足订单" },
              ].map((tab) => {
                const active = attention === tab.value;
                return (
                  <button
                    key={tab.value}
                    type="button"
                    onClick={() => {
                      setAttention(tab.value as typeof initialAttention);
                      setPage(1);
                    }}
                    className={cn(
                      glass.liquidPill,
                      active && glass.liquidPillActive,
                      "rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all"
                    )}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
            {hasFilters ? (
              <Button variant="ghost" size="sm" className="h-8 shrink-0 rounded-lg px-2.5 text-xs text-slate-600 hover:bg-white/70" onClick={resetFilters}>
                清空筛选
              </Button>
            ) : null}
          </div>

          <AdminFilterBar
            className="sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-[minmax(190px,1.6fr)_minmax(108px,1fr)_minmax(108px,1fr)_minmax(108px,1fr)_minmax(108px,1fr)_minmax(120px,1fr)_auto]"
            primary={<>
              <label className="relative min-w-0 sm:col-span-2 lg:col-span-2 xl:col-span-1">
                <span className="sr-only">搜索订单</span>
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setPage(1);
                  }}
                  placeholder="搜索订单号 / 平台单号 / 邮箱 / 商品名称 / 优惠券码"
                  className={cn(adminListControlClass, "w-full pl-9 pr-8")}
                />
                {search ? (
                  <button
                    type="button"
                    aria-label="清空搜索"
                    onClick={() => {
                      setSearch("");
                      setPage(1);
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </label>
              <NativeSelect
                value={deriveCombinedStatusFilterValue(status, paymentStatus)}
                onChange={(value) => {
                  const mapped = mapCombinedStatusFilterToParams(value);
                  setStatus(mapped.status);
                  setPaymentStatus(mapped.paymentStatus);
                  setPage(1);
                }}
                label="订单状态"
              >
                <option value="all">全部状态</option>
                <option value="pending_payment">待支付</option>
                <option value="paid_pending">已支付</option>
                <option value="completed">已完成</option>
                <option value="expired">已过期</option>
                <option value="cancelled">已取消</option>
                <option value="partially_refunded">部分退款</option>
                <option value="refunded">已退款</option>
                <option value="payment_failed">支付失败</option>
              </NativeSelect>
            </>}
            advanced={<>
              <NativeSelect value={hasCouponFilter} onChange={(value) => { setHasCouponFilter(value); setPage(1); }} label="优惠券">
                <option value={ALL_VALUE}>全部用券状态</option>
                <option value="true">仅看用券订单</option>
                <option value="false">未用券订单</option>
              </NativeSelect>
              <NativeSelect value={deliveryType} onChange={(value) => { setDeliveryType(value); setPage(1); }} label="交付方式">
                <option value={ALL_VALUE}>全部交付方式</option>
                <option value="automatic">自动发货</option>
                <option value="card">卡密交付</option>
                <option value="account">账号交付</option>
                <option value="shipping">物流发货</option>
                <option value="manual">人工处理</option>
              </NativeSelect>
              <NativeSelect value={hasAddonsFilter} onChange={(value) => { setHasAddonsFilter(value); setPage(1); }} label="增值服务">
                <option value={ALL_VALUE}>全部增值状态</option>
                <option value="true">含增值服务</option>
                <option value="false">不含增值服务</option>
              </NativeSelect>
              <NativeSelect value={sort} onChange={(value) => { setSort(value); setPage(1); }} label="排序">
                <option value="created_at_desc">下单时间倒序</option>
                <option value="created_at_asc">下单时间正序</option>
                <option value="updated_at_desc">更新时间倒序</option>
                <option value="amount_desc">金额从高到低</option>
                <option value="amount_asc">金额从低到高</option>
              </NativeSelect>
              <AdminDateRangePicker
                startDate={startDate}
                endDate={endDate}
                onChange={(next) => {
                  setStartDate(next.startDate);
                  setEndDate(next.endDate);
                  setPage(1);
                }}
              />
            </>}
          />

          {error ? (
            <div className="flex min-h-0 flex-1 p-4">
              <AdminErrorState title="订单列表加载失败" description={error} onRetry={() => void loadOrders()} />
            </div>
          ) : loading ? (
            <AdminTableSkeleton rows={8} />
          ) : (
            <>
              <AdminTableViewport>
                <table className="w-full min-w-[1020px] text-sm">
                  <thead className={adminListTableHeadClass}>
                    <tr>
                      <th scope="col" className="whitespace-nowrap px-3 py-3 text-left">订单编号</th>
                      <th scope="col" className="whitespace-nowrap px-3 py-3 text-left">客户邮箱</th>
                      <th scope="col" className="whitespace-nowrap px-3 py-3 text-left">商品摘要</th>
                      <th scope="col" className="whitespace-nowrap px-3 py-3 text-right">金额明细</th>
                      <th scope="col" className="whitespace-nowrap px-3 py-3 text-center">状态</th>
                      <th scope="col" className="whitespace-nowrap px-3 py-3 text-center">支付渠道</th>
                      <th scope="col" className="whitespace-nowrap px-3 py-3 text-center">交付方式</th>
                      <th scope="col" className="whitespace-nowrap px-3 py-3 text-center">下单时间</th>
                      <th scope="col" className="sticky right-0 whitespace-nowrap bg-[var(--admin-v2-surface-muted)] px-3 py-3 text-center shadow-[-6px_0_10px_-6px_rgba(0,0,0,0.08)]">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {orders.length ? (
                      orders.map((order) => {
                        const orderStatus = normalizeOrderStatus(order.status);
                        const payStatus = normalizePaymentStatus(order.payment_status);
                        const refundSummary = computeOrderRefundSummary(order);
                        const combinedBadge = getCombinedOrderStatusBadge(
                          orderStatus,
                          payStatus,
                          order.refund_status ?? "",
                          refundSummary.refundedAmount
                        );
                        const items = order.order_items ?? [];
                        const firstItem = items[0];
                        const itemFullSummary =
                          items
                            .map((item) =>
                              `${item.product_name}${item.sku_title ? ` (${item.sku_title})` : ""} × ${item.quantity}`
                            )
                            .join("、") || "—";
                        const orderNoText = getOrderNo(order);
                        const dateParts = formatDateParts(order.created_at);
                        const discountAmount = Number(order.discount_amount ?? 0);
                        const couponCode = order.coupon_code ?? null;
                        const hasCouponOrder = Boolean(couponCode || discountAmount > 0);
                        const originalTotal =
                          order.original_total_amount ??
                          (discountAmount > 0 ? Number((Number(order.total_amount ?? 0) + discountAmount).toFixed(2)) : null);

                        return (
                          <tr key={order.id} className={adminListRowClass}>
                            {/* 订单编号 */}
                            <td className="whitespace-nowrap px-3 py-2.5 align-middle font-mono text-xs font-semibold text-slate-900">
                              <div className="inline-flex items-center gap-1">
                                <span>{orderNoText}</span>
                                <button
                                  type="button"
                                  title="复制订单号"
                                  className="rounded p-0.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
                                  onClick={() => copyQuick(orderNoText, "订单号")}
                                >
                                  <Copy className="h-3 w-3" />
                                </button>
                              </div>
                            </td>

                            {/* 客户邮箱 */}
                            <td className="max-w-[175px] px-3 py-2.5 align-middle text-xs text-slate-600">
                              {order.customer_email ? (
                                <div className="flex min-w-0 items-center gap-1" title={order.customer_email}>
                                  <span className="truncate">{order.customer_email}</span>
                                  <button
                                    type="button"
                                    title="复制客户邮箱"
                                    className="shrink-0 rounded p-0.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
                                    onClick={() => copyQuick(order.customer_email ?? "", "客户邮箱")}
                                  >
                                    <Copy className="h-3 w-3" />
                                  </button>
                                </div>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>

                            {/* 商品摘要 */}
                            <td className="max-w-[320px] px-3 py-2.5 align-middle text-slate-700" title={itemFullSummary}>
                              {firstItem ? (
                                <div className="min-w-0">
                                  <div className="truncate text-xs font-medium text-slate-900">
                                    {firstItem.product_name}
                                  </div>
                                  <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
                                    {firstItem.sku_title ? (
                                      <span className="max-w-[200px] truncate">{firstItem.sku_title}</span>
                                    ) : null}
                                    <span className="font-mono font-semibold text-slate-700">×{firstItem.quantity}</span>
                                    {items.length > 1 ? (
                                      <span className="rounded bg-slate-100 px-1 py-0.2 text-[10px] text-slate-600">
                                        +{items.length - 1} 项
                                      </span>
                                    ) : null}
                                  </div>
                                </div>
                              ) : (
                                <span className="text-xs text-slate-400">—</span>
                              )}
                              {Number(order.addon_amount ?? 0) > 0 ? (
                                <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 ring-1 ring-amber-200/80">
                                  <Sparkles className="h-2.5 w-2.5" />
                                  增值 +{formatMoney(order.addon_amount ?? 0, order.currency)}
                                </div>
                              ) : null}
                            </td>

                            {/* 金额明细（严格 ≤ 2 行） */}
                            <td className="whitespace-nowrap px-3 py-2.5 text-right align-middle tabular-nums">
                              <div className="flex flex-col items-end gap-1">
                                <div className="flex items-baseline gap-1.5">
                                  {refundSummary.refundState === "partial" ? (
                                    <>
                                      <span className="text-[11px] text-slate-400 line-through">
                                        {formatMoney(order.total_amount, order.currency)}
                                      </span>
                                      <span className="text-sm font-semibold text-slate-950">
                                        {formatMoney(refundSummary.netAmount, order.currency)}
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      {hasCouponOrder && originalTotal !== null && originalTotal > Number(order.total_amount ?? 0) ? (
                                        <span className="text-[11px] text-slate-400 line-through">
                                          {formatMoney(originalTotal, order.currency)}
                                        </span>
                                      ) : null}
                                      <span
                                        className={cn(
                                          "text-sm font-semibold",
                                          refundSummary.refundState === "full"
                                            ? "text-slate-400 line-through"
                                            : "text-slate-950"
                                        )}
                                      >
                                        {formatMoney(order.total_amount, order.currency)}
                                      </span>
                                    </>
                                  )}
                                </div>

                                {hasCouponOrder || refundSummary.hasRefund ? (
                                  <div className="flex flex-nowrap items-center justify-end gap-1">
                                    {hasCouponOrder ? (
                                      couponCode ? (
                                        <Link
                                          href={`/admin/coupons?search=${encodeURIComponent(couponCode)}`}
                                          title={`查看优惠券 ${couponCode}`}
                                          className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-amber-50 to-fuchsia-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 ring-1 ring-amber-200/90 transition-colors hover:from-amber-100 hover:to-fuchsia-100"
                                        >
                                          <TicketPercent className="h-2.5 w-2.5 shrink-0 text-fuchsia-600" />
                                          {discountAmount > 0 ? (
                                            <span>用券 -{formatMoney(discountAmount, order.currency)}</span>
                                          ) : (
                                            <span className="font-mono">券 {shortenCouponCode(couponCode)}</span>
                                          )}
                                        </Link>
                                      ) : (
                                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 ring-1 ring-amber-200/90">
                                          <TicketPercent className="h-2.5 w-2.5 shrink-0 text-amber-600" />
                                          <span>券减 -{formatMoney(discountAmount, order.currency)}</span>
                                        </span>
                                      )
                                    ) : null}

                                    {refundSummary.hasRefund ? (
                                      <span
                                        title={`${refundSummary.listRefundTag} · 实收净额 ${formatMoney(refundSummary.netAmount, order.currency)}`}
                                        className={cn(
                                          "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1",
                                          refundSummary.refundState === "full"
                                            ? "bg-rose-50 text-rose-700 ring-rose-200/80"
                                            : "bg-amber-50 text-amber-800 ring-amber-200/90"
                                        )}
                                      >
                                        已退 {formatMoney(refundSummary.refundedAmount, order.currency)}
                                      </span>
                                    ) : null}
                                  </div>
                                ) : null}
                              </div>
                            </td>

                            {/* 状态（单行整齐徽章） */}
                            <td className="whitespace-nowrap px-3 py-2.5 text-center align-middle">
                              <AdminStatusBadge
                                tone={refundSummary.refundState === "full" ? "danger" : combinedBadge.tone}
                              >
                                {refundSummary.refundState === "full" ? "全额退款" : combinedBadge.label}
                              </AdminStatusBadge>
                            </td>

                            {/* 支付渠道 */}
                            <td className="whitespace-nowrap px-3 py-2.5 text-center align-middle">
                              {order.payment_method ? (
                                <span
                                  className={cn(
                                    "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium",
                                    getOrderPaymentChannelBadgeClass(order.payment_method)
                                  )}
                                >
                                  {getPaymentMethodLabel(order.payment_method)}
                                </span>
                              ) : (
                                <span className="text-xs text-slate-400">—</span>
                              )}
                            </td>

                            {/* 交付方式 */}
                            <td className="whitespace-nowrap px-3 py-2.5 text-center align-middle text-xs text-slate-600">
                              {getDeliveryLabel(order.delivery_type)}
                            </td>

                            {/* 下单时间 */}
                            <td className="whitespace-nowrap px-3 py-2.5 text-center align-middle text-xs tabular-nums text-slate-500" title={dateParts.full}>
                              <div className="font-medium text-slate-700">{dateParts.date}</div>
                              {dateParts.time ? <div className="text-[11px] text-slate-400">{dateParts.time}</div> : null}
                            </td>

                            {/* 操作 */}
                            <td className="sticky right-0 whitespace-nowrap border-l border-[var(--admin-v2-border)] bg-white/95 px-3 py-2.5 text-center align-middle shadow-[-6px_0_10px_-6px_rgba(0,0,0,0.06)]">
                              <Button
                                className={cn(
                                  "min-h-9 px-2.5 text-xs",
                                  ["paid", "processing"].includes(orderStatus) && "border-orange-200 bg-orange-50/70 text-orange-700 hover:bg-orange-100 hover:text-orange-800"
                                )}
                                size="sm"
                                variant={["paid", "processing"].includes(orderStatus) ? "outline" : "ghost"}
                                onClick={() => setSelectedOrder(order)}
                              >
                                <Eye className="mr-1 h-3.5 w-3.5" />
                                {attention === "manual_delivery" ? "处理交付" : ["paid", "processing"].includes(orderStatus) ? "去处理" : "查看"}
                              </Button>
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={9} className="h-72">
                          <AdminEmptyState
                            title={hasFilters ? "没有符合条件的订单" : "暂无订单"}
                            description={hasFilters ? "请调整筛选条件后再试。" : "新订单创建后会显示在这里。"}
                          />
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </AdminTableViewport>
              <AdminListPagination
                summary={`共 ${count} 条记录`}
                page={page}
                totalPages={totalPages}
                leading={(
                  <NativeSelect value={String(pageSize)} onChange={(value) => { setPageSize(Number(value)); setPage(1); }} label="每页数量" compact>
                    {PAGE_SIZE_OPTIONS.map((size) => <option key={size} value={size}>{size} 条/页</option>)}
                  </NativeSelect>
                )}
                onPrevious={() => setPage((value) => Math.max(1, value - 1))}
                onNext={() => setPage((value) => Math.min(totalPages, value + 1))}
              />
            </>
          )}
        </AdminListSurface>

        {selectedOrder ? (
          <AdminOrderDetailDrawer
            order={selectedOrder}
            onClose={() => setSelectedOrder(null)}
            onUpdated={updateOrderInList}
            onRefresh={loadOrders}
          />
        ) : null}
      </div>
    </AdminPageShell>
  );
}

function NativeSelect({
  value,
  onChange,
  children,
  label,
  compact = false,
}: {
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
  label: string;
  compact?: boolean;
}) {
  return (
    <div className={cn("block min-w-0", compact ? "w-[120px]" : "w-full")}>
      <AdminGlassSelect
        value={value}
        onChange={onChange}
        ariaLabel={label}
        compact={compact}
      >
        {children}
      </AdminGlassSelect>
    </div>
  );
}
