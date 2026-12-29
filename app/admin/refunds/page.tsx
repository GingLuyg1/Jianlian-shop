"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, ArrowUpRight, Download, ExternalLink, Loader2, RefreshCcw, Search, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";

import AdminEmptyState from "@/components/admin/AdminEmptyState";
import AdminErrorState from "@/components/admin/AdminErrorState";
import AdminPageShell from "@/components/admin/AdminPageShell";
import AdminTableSkeleton from "@/components/admin/AdminTableSkeleton";
import AdminDateRangePicker from "@/components/admin/v2/AdminDateRangePicker";
import { AdminGlassSelect } from "@/components/admin/v2/AdminGlassSelect";
import { AdminListPagination } from "@/components/admin/v2/AdminList";
import glass from "@/components/admin/v2/AdminPremiumGlass.module.css";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { statusLabel as adminUnknownStatusLabel } from "@/lib/admin/display-labels";
import { listPagination } from "@/lib/admin/list-pagination.mjs";
import {
  getRefundReasonLabel,
  resolveRefundChannelDisplay,
  type RefundBreakdownSummary,
} from "@/lib/refunds/refund-breakdown";
import { REFUND_STATUS_LABELS, formatMoney } from "@/lib/refunds/refund-utils";
import { cn } from "@/lib/utils";

type RefundRow = {
  id: string;
  refundNo: string;
  orderNo: string;
  userEmail: string;
  userLabel: string;
  requestedAmount: number;
  approvedAmount: number | null;
  currency: string;
  paymentMethod: string;
  refundMethod: string;
  channelKey?: string;
  channelLabel?: string;
  reasonCode: string;
  reasonLabel?: string;
  reasonDetail: string | null;
  contactInfo: string | null;
  status: string;
  providerRefundId: string | null;
  providerStatus: string | null;
  deliveryDelivered: boolean;
  deliverySnapshot: Record<string, unknown>;
  reviewNote: string | null;
  userVisibleNote: string | null;
  createdAt: string | null;
  reviewedAt: string | null;
  completedAt: string | null;
  failedAt?: string | null;
  waitHours: number | null;
};

const STATUS_OPTIONS = [
  { value: "all", label: "全部状态" },
  { value: "requested", label: "待审核" },
  { value: "succeeded", label: "已完成" },
  { value: "in_flight", label: "处理中 / 待核实" },
  { value: "processing", label: "处理中" },
  { value: "failed_or_rejected", label: "已失败 / 已拒绝" },
  { value: "failed", label: "失败" },
  { value: "rejected", label: "已拒绝" },
  { value: "cancelled", label: "已取消" },
];

function getChannelMeta(row: RefundRow) {
  if (row.channelKey && row.channelLabel) {
    return { key: row.channelKey, label: row.channelLabel };
  }
  return resolveRefundChannelDisplay({
    refund_method: row.refundMethod,
    provider_status: row.providerStatus,
    reason_code: row.reasonCode,
    payment_method: row.paymentMethod,
  });
}

function getReasonLabel(row: RefundRow) {
  return row.reasonLabel || getRefundReasonLabel(row.reasonCode);
}

function channelBadgeClass(channelKey: string) {
  if (channelKey === "balance") return "border-orange-200 bg-orange-50 text-orange-700";
  if (channelKey === "alipay") return "border-sky-200 bg-sky-50 text-sky-700";
  if (channelKey === "wechat") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (channelKey === "usdt") return "border-violet-200 bg-violet-50 text-violet-700";
  return "border-slate-200 bg-slate-100 text-slate-700";
}

export default function AdminRefundsPage() {
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get("search") ?? searchParams.get("q") ?? "";
  const [refunds, setRefunds] = useState<RefundRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery);
  const [status, setStatus] = useState(searchParams.get("status") ?? "all");
  const [channelFilter, setChannelFilter] = useState(searchParams.get("channel") ?? "all");
  const [refundSummary, setRefundSummary] = useState<RefundBreakdownSummary | null>(null);
  const [summaryUnavailable, setSummaryUnavailable] = useState(false);
  const [page, setPage] = useState(1);
  const router = useRouter();
  const pathname = usePathname();
  const [startDate, setStartDate] = useState(searchParams.get("start") ?? searchParams.get("startDate") ?? "");
  const [endDate, setEndDate] = useState(searchParams.get("end") ?? searchParams.get("endDate") ?? "");
  const [total, setTotal] = useState(0);
  const pageSize = 50;
  const requestVersion = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const [selected, setSelected] = useState<RefundRow | null>(null);
  const [reconcileAction, setReconcileAction] = useState<"confirm_external_succeeded" | "mark_external_failed">("confirm_external_succeeded");
  const [reconcileNote, setReconcileNote] = useState("");
  const [reconcileProviderRef, setReconcileProviderRef] = useState("");
  const [reconcileConfirmText, setReconcileConfirmText] = useState("");
  const [reconcileSubmitting, setReconcileSubmitting] = useState(false);
  const [reconcileError, setReconcileError] = useState<string | null>(null);

  useEffect(() => {
    setReconcileAction("confirm_external_succeeded");
    setReconcileNote("");
    setReconcileProviderRef(selected?.providerRefundId ?? "");
    setReconcileConfirmText("");
    setReconcileError(null);
  }, [selected?.id, selected?.providerRefundId]);

  useEffect(() => {
    const paramQ = searchParams.get("search") ?? searchParams.get("q");
    const paramStatus = searchParams.get("status");
    const paramChannel = searchParams.get("channel");
    const paramStart = searchParams.get("start") ?? searchParams.get("startDate");
    const paramEnd = searchParams.get("end") ?? searchParams.get("endDate");
    let changed = false;
    if (paramQ !== null && paramQ !== query) {
      setQuery(paramQ);
      setDebouncedQuery(paramQ);
      changed = true;
    }
    if (paramStatus !== null && paramStatus !== status) {
      setStatus(paramStatus);
      changed = true;
    }
    if (paramChannel !== null && paramChannel !== channelFilter) {
      setChannelFilter(paramChannel);
      changed = true;
    }
    if (paramStart !== null && paramStart !== startDate) {
      setStartDate(paramStart);
      changed = true;
    }
    if (paramEnd !== null && paramEnd !== endDate) {
      setEndDate(paramEnd);
      changed = true;
    }
    if (changed) setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  const loadRefunds = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const version = ++requestVersion.current;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ status, page: String(page), pageSize: String(pageSize) });
    if (channelFilter !== "all") params.set("channel", channelFilter);
    if (debouncedQuery.trim()) params.set("q", debouncedQuery.trim());
    if (startDate) params.set("start", startDate);
    if (endDate) params.set("end", endDate);
    const urlParams = new URLSearchParams();
    if (status !== "all") urlParams.set("status", status);
    if (channelFilter !== "all") urlParams.set("channel", channelFilter);
    if (debouncedQuery.trim()) urlParams.set("q", debouncedQuery.trim());
    if (startDate) urlParams.set("start", startDate);
    if (endDate) urlParams.set("end", endDate);
    const qs = urlParams.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    try {
      const response = await fetch(`/api/admin/refunds?${params.toString()}`, { cache: "no-store", signal: controller.signal });
      const payload = await response.json().catch(() => ({}));
      if (version !== requestVersion.current || controller.signal.aborted) return;
      if (!response.ok) throw new Error(payload.error || "退款列表读取失败");
      setRefunds(Array.isArray(payload.refunds) ? payload.refunds : []);
      setTotal(listPagination(payload.total, page, pageSize).count);
      if (payload.summaryUnavailable === true) {
        setSummaryUnavailable(true);
      } else if (payload.summary && typeof payload.summary === "object") {
        setSummaryUnavailable(false);
        setRefundSummary(payload.summary);
      }
    } catch (err) {
      if (controller.signal.aborted || version !== requestVersion.current) return;
      const message = err instanceof Error ? err.message : "退款列表读取失败";
      setError(message);
      setRefunds([]);
      setTotal(0);
    } finally {
      if (version === requestVersion.current && !controller.signal.aborted) setLoading(false);
    }
  }, [channelFilter, debouncedQuery, endDate, page, pathname, router, startDate, status]);

  useEffect(() => {
    loadRefunds();
    return () => { requestVersion.current += 1; };
  }, [loadRefunds]);

  const hasFilters = Boolean(query.trim() || status !== "all" || channelFilter !== "all" || startDate || endDate);
  const pagination = listPagination(total, page, pageSize);

  const succeededCount = refundSummary?.succeededCount ?? refundSummary?.totalCount ?? 0;
  const succeededAmount = refundSummary?.succeededAmount ?? refundSummary?.totalAmount ?? 0;
  const inFlightCount = refundSummary?.inFlightCount ?? 0;
  const inFlightAmount = refundSummary?.inFlightAmount ?? 0;
  const processingCount = refundSummary?.processingCount ?? 0;
  const pendingCount = refundSummary?.pendingCount ?? 0;
  const failedOrRejectedCount = refundSummary?.failedOrRejectedCount ?? 0;
  const failedCount = refundSummary?.failedCount ?? 0;
  const rejectedCount = refundSummary?.rejectedCount ?? 0;
  const cancelledCount = refundSummary?.cancelledCount ?? 0;
  const allRecordsCount = refundSummary?.allRecordsCount ?? succeededCount + inFlightCount + failedOrRejectedCount + cancelledCount;

  const selectedChannel = selected ? getChannelMeta(selected) : null;
  const selectedReasonLabel = selected ? getReasonLabel(selected) : "";
  const isSelectedAttentionStatus = Boolean(selected && ["processing", "failed", "rejected", "requested", "reviewing"].includes(selected.status));
  const canManualReconcileSelected = Boolean(
    selected &&
      selected.status === "processing" &&
      selected.refundMethod === "external" &&
      selected.providerStatus !== "balance_credited_ledger_pending"
  );

  const handleManualReconcile = async () => {
    if (!selected || reconcileSubmitting) return;
    const trimmedNote = reconcileNote.trim();
    if (trimmedNote.length < 2) {
      setReconcileError("请填写至少 2 个字的核实说明。");
      return;
    }
    if (reconcileConfirmText.trim() !== "CONFIRM") {
      setReconcileError("请输入大写 CONFIRM 完成二次确认。");
      return;
    }
    setReconcileSubmitting(true);
    setReconcileError(null);
    try {
      const response = await fetch(`/api/admin/refunds/${encodeURIComponent(selected.id)}/reconcile`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: reconcileAction,
          confirmText: reconcileConfirmText.trim(),
          note: trimmedNote,
          providerRefundId: reconcileProviderRef.trim() || undefined,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        auditWarning?: string;
        result?: {
          status?: string;
          provider_status?: string;
          provider_refund_id?: string | null;
        };
      };
      if (!response.ok) {
        setReconcileError(payload.error || "退款人工核销失败，请刷新后重试。");
        return;
      }
      const nextStatus = payload.result?.status || (reconcileAction === "mark_external_failed" ? "failed" : "succeeded");
      toast.success(
        reconcileAction === "mark_external_failed"
          ? `已将退款单 ${selected.refundNo} 标记为失败并释放锁定`
          : `已人工核销退款单 ${selected.refundNo} 为已完成`
      );
      if (payload.auditWarning) {
        toast.warning(payload.auditWarning);
      }
      setSelected((prev) =>
        prev && prev.id === selected.id
          ? {
              ...prev,
              status: nextStatus,
              providerStatus: payload.result?.provider_status ?? prev.providerStatus,
              providerRefundId: payload.result?.provider_refund_id ?? prev.providerRefundId,
              reviewNote: [prev.reviewNote, trimmedNote].filter(Boolean).join("｜"),
            }
          : prev
      );
      setReconcileNote("");
      setReconcileConfirmText("");
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("jianlian-admin-badges-updated"));
      }
      await loadRefunds();
    } catch (err) {
      setReconcileError(err instanceof Error ? err.message : "网络异常，退款人工核销失败。");
    } finally {
      setReconcileSubmitting(false);
    }
  };

  const handleExportFilteredCsv = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const params = new URLSearchParams();
      if (debouncedQuery.trim()) params.set("q", debouncedQuery.trim());
      if (status !== "all") params.set("status", status);
      if (channelFilter !== "all") params.set("channel", channelFilter);
      if (startDate) params.set("start", startDate);
      if (endDate) params.set("end", endDate);

      const response = await fetch(`/api/admin/refunds/export?${params.toString()}`, {
        cache: "no-store",
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(payload?.error || `退款导出失败（HTTP ${response.status}）`);
      }
      const blob = await response.blob();
      const rowCount = response.headers.get("x-export-row-count") || "";
      const disposition = response.headers.get("content-disposition") || "";
      const nameMatch = disposition.match(/filename="([^"]+)"/);
      const fileName = nameMatch?.[1] || `jianlian-refunds-filtered-${new Date().toISOString().slice(0, 10)}.csv`;
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
      toast.success(rowCount ? `已导出 ${rowCount} 条脱敏退款记录` : "退款 CSV 导出成功");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "退款导出失败，请稍后重试");
    } finally {
      setExporting(false);
    }
  };

  return (
    <AdminPageShell
      variant="v2"
      title="退款记录台账"
      description="本页仅作为全站退款流水与统计审计台账；发起/补录订单退款请统一在「订单管理 → 订单详情」操作。"
      actions={(
        <div className="flex flex-wrap items-center gap-2">
          <Link
            prefetch={false}
            href="/admin/orders"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-orange-200 bg-orange-50/90 px-3 text-xs font-medium text-orange-700 transition-colors hover:bg-orange-100"
          >
            <span>前往订单管理发起退款</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
          <Button variant="outline" size="sm" onClick={() => void handleExportFilteredCsv()} disabled={exporting}>
            {exporting ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="mr-1.5 h-3.5 w-3.5" />
            )}
            导出筛选 CSV
          </Button>
          <Button variant="outline" size="sm" onClick={loadRefunds} disabled={loading}>
            <RefreshCcw className={cn("mr-2 h-4 w-4", loading && "animate-spin")} />
            刷新
          </Button>
        </div>
      )}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden">
        {summaryUnavailable ? (
          <div className="flex shrink-0 items-center gap-2 rounded-xl border border-amber-300 bg-amber-50/90 px-3.5 py-2 text-xs text-amber-900">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>退款统计汇总暂时读取失败（未做归零展示），请点击右上角「刷新」重试；当前明细列表仍可正常查看。</span>
          </div>
        ) : null}

        <div className={cn(glass.liquidCard, "grid shrink-0 grid-cols-2 gap-1.5 rounded-2xl border-white/75 p-1.5 sm:grid-cols-4 xl:grid-cols-7")}>
          <button
            type="button"
            onClick={() => { setStatus(status === "succeeded" ? "all" : "succeeded"); setPage(1); }}
            className={cn(
              "rounded-xl border border-transparent px-2.5 py-1.5 text-left transition-all hover:border-emerald-200 hover:bg-emerald-50/60",
              status === "succeeded" && "border-emerald-300 bg-emerald-50 ring-1 ring-emerald-400/50"
            )}
          >
            <div className="truncate text-[11px] font-medium text-emerald-700">已完成总额 ({succeededCount})</div>
            <div className="mt-0.5 text-sm font-bold tabular-nums text-slate-950">{formatMoney(succeededAmount, "CNY")}</div>
            <div className="truncate text-[10px] text-slate-500">{startDate || endDate ? "当前时段" : "全站"}共 {allRecordsCount} 条</div>
          </button>

          <button
            type="button"
            onClick={() => { setStatus(status === "in_flight" ? "all" : "in_flight"); setPage(1); }}
            className={cn(
              "rounded-xl border border-transparent px-2.5 py-1.5 text-left transition-all hover:border-amber-200 hover:bg-amber-50/60",
              status === "in_flight" && "border-amber-300 bg-amber-50 ring-1 ring-amber-400/50"
            )}
          >
            <div className="truncate text-[11px] font-medium text-amber-800">处理中 / 待核</div>
            <div className="mt-0.5 text-sm font-bold tabular-nums text-amber-800">{inFlightCount} 笔</div>
            <div className="truncate text-[10px] text-slate-500">{formatMoney(inFlightAmount, "CNY")} · 审 {pendingCount} / 处 {processingCount}</div>
          </button>

          <button
            type="button"
            onClick={() => { setStatus(status === "failed_or_rejected" ? "all" : "failed_or_rejected"); setPage(1); }}
            className={cn(
              "rounded-xl border border-transparent px-2.5 py-1.5 text-left transition-all hover:border-rose-200 hover:bg-rose-50/60",
              status === "failed_or_rejected" && "border-rose-300 bg-rose-50 ring-1 ring-rose-400/50"
            )}
          >
            <div className="truncate text-[11px] font-medium text-rose-700">失败 / 已拒绝</div>
            <div className="mt-0.5 text-sm font-bold tabular-nums text-rose-700">{failedOrRejectedCount} 笔</div>
            <div className="truncate text-[10px] text-slate-500">败 {failedCount} · 拒 {rejectedCount}{cancelledCount > 0 ? ` · 撤 ${cancelledCount}` : ""}</div>
          </button>

          <button
            type="button"
            onClick={() => { setChannelFilter(channelFilter === "balance" ? "all" : "balance"); setPage(1); }}
            className={cn(
              "rounded-xl border border-transparent px-2.5 py-1.5 text-left transition-all hover:border-orange-200 hover:bg-orange-50/60",
              channelFilter === "balance" && "border-orange-300 bg-orange-50 ring-1 ring-orange-400/50"
            )}
          >
            <div className="truncate text-[11px] font-medium text-orange-700">退回平台余额</div>
            <div className="mt-0.5 text-sm font-bold tabular-nums text-orange-700">{formatMoney(refundSummary?.balanceAmount ?? 0, "CNY")}</div>
            <div className="truncate text-[10px] text-slate-500">{refundSummary?.balanceCount ?? 0} 笔</div>
          </button>

          <button
            type="button"
            onClick={() => { setChannelFilter(channelFilter === "alipay" ? "all" : "alipay"); setPage(1); }}
            className={cn(
              "rounded-xl border border-transparent px-2.5 py-1.5 text-left transition-all hover:border-sky-200 hover:bg-sky-50/60",
              channelFilter === "alipay" && "border-sky-300 bg-sky-50 ring-1 ring-sky-400/50"
            )}
          >
            <div className="truncate text-[11px] font-medium text-sky-700">支付宝原路</div>
            <div className="mt-0.5 text-sm font-bold tabular-nums text-sky-700">{formatMoney(refundSummary?.alipayAmount ?? 0, "CNY")}</div>
            <div className="truncate text-[10px] text-slate-500">{refundSummary?.alipayCount ?? 0} 笔</div>
          </button>

          <button
            type="button"
            onClick={() => { setChannelFilter(channelFilter === "wechat" ? "all" : "wechat"); setPage(1); }}
            className={cn(
              "rounded-xl border border-transparent px-2.5 py-1.5 text-left transition-all hover:border-emerald-200 hover:bg-emerald-50/60",
              channelFilter === "wechat" && "border-emerald-300 bg-emerald-50 ring-1 ring-emerald-400/50"
            )}
          >
            <div className="truncate text-[11px] font-medium text-emerald-700">微信原路</div>
            <div className="mt-0.5 text-sm font-bold tabular-nums text-emerald-700">{formatMoney(refundSummary?.wechatAmount ?? 0, "CNY")}</div>
            <div className="truncate text-[10px] text-slate-500">{refundSummary?.wechatCount ?? 0} 笔</div>
          </button>

          <button
            type="button"
            onClick={() => { setChannelFilter(channelFilter === "other" ? "all" : "other"); setPage(1); }}
            className={cn(
              "rounded-xl border border-transparent px-2.5 py-1.5 text-left transition-all hover:border-violet-200 hover:bg-violet-50/60",
              channelFilter === "other" && "border-violet-300 bg-violet-50 ring-1 ring-violet-400/50"
            )}
          >
            <div className="truncate text-[11px] font-medium text-slate-700">USDT / 其他</div>
            <div className="mt-0.5 text-sm font-bold tabular-nums text-slate-900">{formatMoney(refundSummary?.otherAmount ?? 0, "CNY")}</div>
            <div className="truncate text-[10px] text-slate-500">{refundSummary?.otherCount ?? 0} 笔{(refundSummary?.usdtCount ?? 0) > 0 ? ` (USDT ${refundSummary?.usdtCount})` : ""}</div>
          </button>
        </div>

        <div className={cn(glass.liquidFilterDock, "flex shrink-0 flex-wrap items-center gap-2 rounded-2xl p-2")}>
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={query}
              onChange={(event) => { setQuery(event.target.value); setPage(1); }}
              placeholder="搜索退款单号 / 订单号 / 平台单号 / 用户邮箱"
              className="h-9 rounded-xl border-white/80 bg-white/80 pl-9 pr-8 text-xs shadow-sm backdrop-blur-sm"
            />
            {query ? (
              <button
                type="button"
                aria-label="清空搜索"
                onClick={() => { setQuery(""); setPage(1); }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
          <div className="w-[152px] shrink-0">
            <AdminGlassSelect
              ariaLabel="退款渠道"
              value={channelFilter}
              onChange={(next) => { setChannelFilter(next); setPage(1); }}
              options={[
                { value: "all", label: "全部退回渠道" },
                { value: "balance", label: "退回平台余额" },
                { value: "alipay", label: "支付宝原路退回" },
                { value: "wechat", label: "微信原路退回" },
                { value: "usdt", label: "USDT 原路退回" },
                { value: "other", label: "USDT / 其他外部退回" },
              ]}
            />
          </div>
          <div className="w-[140px] shrink-0">
            <AdminGlassSelect
              ariaLabel="退款状态"
              value={status}
              onChange={(next) => { setStatus(next); setPage(1); }}
              options={STATUS_OPTIONS}
            />
          </div>
          <AdminDateRangePicker
            startDate={startDate}
            endDate={endDate}
            onChange={(next) => {
              setStartDate(next.startDate);
              setEndDate(next.endDate);
              setPage(1);
            }}
          />
          {hasFilters ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-9 shrink-0 rounded-xl px-2.5 text-xs text-slate-600 hover:bg-white/70"
              onClick={() => {
                setQuery("");
                setStatus("all");
                setChannelFilter("all");
                setStartDate("");
                setEndDate("");
                setPage(1);
              }}
            >
              重置
            </Button>
          ) : null}
        </div>

        <div className={cn(glass.liquidTableShell, "flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl")}>
          {loading ? (
            <AdminTableSkeleton rows={8} />
          ) : error ? (
            <AdminErrorState title="退款列表加载失败" description={error} onRetry={loadRefunds} />
          ) : refunds.length === 0 ? (
            <AdminEmptyState
              title={hasFilters ? "没有符合条件的退款记录" : "暂无退款记录"}
              description={hasFilters ? "请调整搜索、退回渠道或退款状态后再试。" : "订单发起退款后的流水记录会显示在这里。"}
            />
          ) : (
            <div className="min-h-0 flex-1 overflow-auto">
              <table className="min-w-[1160px] w-full text-left text-sm">
                <thead className="sticky top-0 z-10 border-b border-slate-200/70 bg-white/80 text-slate-600 backdrop-blur-md">
                  <tr>
                    <Th>退款单号</Th>
                    <Th>订单号</Th>
                    <Th>用户</Th>
                    <Th>申请金额</Th>
                    <Th>实退金额</Th>
                    <Th>退回渠道</Th>
                    <Th>退款原因</Th>
                    <Th>状态</Th>
                    <Th>创建时间</Th>
                    <Th>操作</Th>
                  </tr>
                </thead>
                <tbody>
                  {refunds.map((row) => {
                    const ch = getChannelMeta(row);
                    const reasonLabel = getReasonLabel(row);
                    const reasonTooltip = [reasonLabel, row.reasonDetail, row.reviewNote].filter(Boolean).join(" | ");
                    return (
                      <tr key={row.id} className="border-t border-slate-200/50 transition-colors hover:bg-orange-50/40">
                        <Td className="font-mono text-xs font-semibold text-slate-900">{row.refundNo}</Td>
                        <Td>
                          {row.orderNo ? (
                            <Link
                              href={`/admin/orders?search=${encodeURIComponent(row.orderNo)}`}
                              className="inline-flex items-center gap-1 font-mono text-xs font-medium text-orange-700 hover:text-orange-800 hover:underline"
                              title="前往订单管理查看订单详情"
                            >
                              <span>{row.orderNo}</span>
                              <ExternalLink className="h-3 w-3 opacity-70" />
                            </Link>
                          ) : "-"}
                        </Td>
                        <Td>{row.userLabel || row.userEmail || "-"}</Td>
                        <Td className="tabular-nums font-medium">{formatMoney(row.requestedAmount, row.currency)}</Td>
                        <Td className="tabular-nums font-semibold text-slate-900">
                          {row.approvedAmount == null ? "-" : formatMoney(row.approvedAmount, row.currency)}
                        </Td>
                        <Td>
                          <Badge variant="outline" className={cn("whitespace-nowrap text-xs font-medium", channelBadgeClass(ch.key))}>
                            {ch.label}
                          </Badge>
                        </Td>
                        <Td className="max-w-[240px]" title={reasonTooltip}>
                          <div className="truncate font-medium text-slate-800">{reasonLabel}</div>
                          {row.reasonDetail ? (
                            <div className="mt-0.5 truncate text-xs text-slate-500">{row.reasonDetail}</div>
                          ) : null}
                        </Td>
                        <Td>
                          <StatusBadge status={row.status} />
                        </Td>
                        <Td className="text-xs text-slate-500">{formatDate(row.createdAt)}</Td>
                        <Td className="sticky right-0 border-l border-slate-200/60 bg-white/85 text-right backdrop-blur-md">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              className="rounded-lg bg-white/80 hover:bg-orange-50/80 hover:text-orange-700"
                              onClick={() => setSelected(row)}
                            >
                              查看详情
                            </Button>
                            {row.orderNo ? (
                              <Link
                                href={`/admin/orders?search=${encodeURIComponent(row.orderNo)}`}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white/80 px-2.5 text-xs font-medium text-slate-700 transition hover:border-orange-200 hover:bg-orange-50 hover:text-orange-700"
                              >
                                <span>订单</span>
                                <ExternalLink className="h-3 w-3" />
                              </Link>
                            ) : null}
                          </div>
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <AdminListPagination
            summary={
              error
                ? "读取失败，记录总数未知"
                : loading
                  ? "正在读取退款记录..."
                  : `符合筛选共 ${total} 条 · 本页 ${refunds.length} 条（全站共 ${allRecordsCount} 条：已完成 ${succeededCount} / 处理中 ${inFlightCount} / 失败或拒绝 ${failedOrRejectedCount}${cancelledCount > 0 ? ` / 已取消 ${cancelledCount}` : ""}）`
            }
            page={page}
            totalPages={pagination.totalPages}
            loading={loading || Boolean(error)}
            onPrevious={() => setPage((value) => Math.max(1, value - 1))}
            onNext={() => setPage((value) => Math.min(Math.max(1, pagination.totalPages), value + 1))}
          />
        </div>

        {selected ? (
          <div className="fixed inset-0 z-50 bg-slate-950/30 backdrop-blur-[3px] transition-opacity" onClick={() => setSelected(null)}>
            <aside className={cn(glass.detailDrawer, "ml-auto flex h-full w-full max-w-[780px] flex-col")} onClick={(event) => event.stopPropagation()}>
              <div className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-200/70 bg-white/70 px-6 py-4 backdrop-blur-md">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-semibold text-slate-950">退款流水详情（只读）</h2>
                    <StatusBadge status={selected.status} />
                  </div>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500">
                    <span className="font-mono">{selected.refundNo}</span>
                    <span>/</span>
                    {selected.orderNo ? (
                      <Link
                        href={`/admin/orders?search=${encodeURIComponent(selected.orderNo)}`}
                        className="inline-flex items-center gap-1 font-mono text-orange-700 hover:underline"
                      >
                        <span>订单 {selected.orderNo}</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </Link>
                    ) : "-"}
                  </p>
                </div>
                <Button variant="ghost" size="icon" onClick={() => setSelected(null)}><X className="h-5 w-5" /></Button>
              </div>

              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-6">
                {isSelectedAttentionStatus ? (
                  <div className={cn(
                    "rounded-2xl border p-4 text-sm",
                    selected.status === "processing"
                      ? "border-amber-300 bg-amber-50/90 text-amber-950"
                      : "border-rose-200 bg-rose-50/90 text-rose-950"
                  )}>
                    <div className="flex items-center gap-2 font-semibold">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      <span>
                        {selected.status === "processing"
                          ? "该笔退款处于「处理中 / 待核实」锁定状态"
                          : "该笔退款未完成，请核对下方原因说明"}
                      </span>
                    </div>
                    <div className="mt-2 whitespace-pre-wrap break-words rounded-xl bg-white/85 px-3 py-2.5 text-xs leading-6 text-slate-800">
                      {selected.reviewNote || selected.reasonDetail || "暂无渠道或系统详细备注。"}
                    </div>
                    {selected.providerStatus ? (
                      <div className="mt-2 text-xs opacity-85">
                        渠道状态：{adminUnknownStatusLabel(selected.providerStatus)}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <DetailSection title="基本信息">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Info label="退款单号" value={<span className="font-mono text-xs">{selected.refundNo}</span>} />
                    <Info
                      label="关联订单"
                      value={
                        selected.orderNo ? (
                          <Link
                            href={`/admin/orders?search=${encodeURIComponent(selected.orderNo)}`}
                            className="inline-flex items-center gap-1 font-mono text-xs text-orange-700 hover:underline"
                          >
                            <span>{selected.orderNo}</span>
                            <ExternalLink className="h-3 w-3" />
                          </Link>
                        ) : "-"
                      }
                    />
                    <Info label="用户" value={selected.userEmail || selected.userLabel} />
                    <Info label="联系方式" value={selected.contactInfo ?? "-"} />
                    <Info label="原支付方式" value={selected.paymentMethod && selected.paymentMethod !== "-" ? adminUnknownStatusLabel(selected.paymentMethod) : "-"} />
                    <Info
                      label="退回渠道"
                      value={
                        selectedChannel ? (
                          <Badge variant="outline" className={cn("text-xs", channelBadgeClass(selectedChannel.key))}>
                            {selectedChannel.label}
                          </Badge>
                        ) : "-"
                      }
                    />
                    <Info label="申请金额" value={formatMoney(selected.requestedAmount, selected.currency)} />
                    <Info label="实退 / 批准金额" value={selected.approvedAmount == null ? "-" : formatMoney(selected.approvedAmount, selected.currency)} />
                  </div>
                </DetailSection>

                <DetailSection title="退款原因与说明">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Info label="原因分类" value={selectedReasonLabel} />
                    <Info label="交付快照" value={selected.deliveryDelivered ? "已有数字交付，不恢复库存" : "未交付或无交付记录"} />
                  </div>
                  <div className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
                    <div className="text-xs font-medium text-slate-500">退款原因说明</div>
                    <p className="mt-1.5 whitespace-pre-wrap break-words text-sm text-slate-800">
                      {selected.reasonDetail || "未填写额外原因说明。"}
                    </p>
                  </div>
                </DetailSection>

                <DetailSection title="渠道回执与时间">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Info label="退款状态" value={<StatusBadge status={selected.status} />} />
                    <Info label="渠道状态" value={selected.providerStatus ? adminUnknownStatusLabel(selected.providerStatus) : "-"} />
                    <Info label="渠道退款参考号" value={<span className="font-mono text-xs break-all">{selected.providerRefundId ?? "-"}</span>} />
                    <Info label="创建时间" value={formatDate(selected.createdAt)} />
                    <Info label="审核 / 处理时间" value={formatDate(selected.reviewedAt)} />
                    <Info label="完成 / 失败时间" value={formatDate(selected.completedAt ?? selected.failedAt ?? null)} />
                  </div>
                  <div className="mt-3 space-y-2.5">
                    <div className="rounded-xl bg-slate-50 p-3">
                      <div className="text-xs font-medium text-slate-500">处理 / 审核备注（完整记录）</div>
                      <p className="mt-1.5 whitespace-pre-wrap break-words text-sm text-slate-800">
                        {selected.reviewNote || "—"}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <div className="text-xs font-medium text-slate-500">用户可见说明</div>
                      <p className="mt-1.5 whitespace-pre-wrap break-words text-sm text-slate-800">
                        {selected.userVisibleNote || "—"}
                      </p>
                    </div>
                  </div>
                </DetailSection>

                {canManualReconcileSelected ? (
                  <DetailSection title="处理中外部退款人工核销（超管）">
                    <div className="space-y-3 text-xs text-slate-700">
                      <p className="rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 leading-5 text-amber-950">
                        仅用于处理卡在「处理中」的外部原路退款单：核实外部通道实际打款结果后在此完结或解锁。操作全程写状态日志与审计日志，<strong>绝不会增加客户站内余额</strong>。
                      </p>
                      <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-100/80 p-1">
                        <button
                          type="button"
                          disabled={reconcileSubmitting}
                          onClick={() => {
                            setReconcileAction("confirm_external_succeeded");
                            setReconcileError(null);
                          }}
                          className={cn(
                            "rounded-lg px-2.5 py-2 font-semibold transition",
                            reconcileAction === "confirm_external_succeeded"
                              ? "bg-white text-emerald-700 shadow-sm"
                              : "text-slate-600 hover:text-slate-900"
                          )}
                        >
                          确认外部已退并完结
                        </button>
                        <button
                          type="button"
                          disabled={reconcileSubmitting}
                          onClick={() => {
                            setReconcileAction("mark_external_failed");
                            setReconcileError(null);
                          }}
                          className={cn(
                            "rounded-lg px-2.5 py-2 font-semibold transition",
                            reconcileAction === "mark_external_failed"
                              ? "bg-white text-rose-700 shadow-sm"
                              : "text-slate-600 hover:text-slate-900"
                          )}
                        >
                          标记退款失败并解锁
                        </button>
                      </div>

                      {reconcileAction === "confirm_external_succeeded" ? (
                        <div className="space-y-1">
                          <label className="block font-semibold text-slate-700">外部渠道退款参考号（选填）</label>
                          <Input
                            value={reconcileProviderRef}
                            onChange={(e) => setReconcileProviderRef(e.target.value)}
                            placeholder="如支付宝 / 微信 / 德云付退款流水号"
                            disabled={reconcileSubmitting}
                            maxLength={120}
                            className="h-9 bg-white font-mono text-xs"
                          />
                        </div>
                      ) : null}

                      <div className="space-y-1">
                        <label className="block font-semibold text-slate-700">核实说明（必填，2–300 字）*</label>
                        <Input
                          value={reconcileNote}
                          onChange={(e) => setReconcileNote(e.target.value)}
                          placeholder={
                            reconcileAction === "mark_external_failed"
                              ? "例如：已核对德云付后台未扣款，释放锁定后重新发起退款"
                              : "例如：已通过支付宝手工原路退回 ¥50.00，确认结清该处理中单"
                          }
                          disabled={reconcileSubmitting}
                          maxLength={300}
                          className="h-9 bg-white text-xs"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block font-semibold text-slate-700">
                          二次确认（请输入大写 <span className="font-mono text-rose-600">CONFIRM</span>）*
                        </label>
                        <Input
                          value={reconcileConfirmText}
                          onChange={(e) => setReconcileConfirmText(e.target.value)}
                          placeholder="CONFIRM"
                          disabled={reconcileSubmitting}
                          className="h-9 bg-white font-mono text-xs"
                        />
                      </div>

                      {reconcileError ? (
                        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                          {reconcileError}
                        </div>
                      ) : null}

                      <div className="flex justify-end">
                        <Button
                          type="button"
                          size="sm"
                          disabled={
                            reconcileSubmitting ||
                            reconcileNote.trim().length < 2 ||
                            reconcileConfirmText.trim() !== "CONFIRM"
                          }
                          onClick={() => void handleManualReconcile()}
                          className={cn(
                            "h-9 rounded-xl px-4 text-xs font-semibold text-white",
                            reconcileAction === "mark_external_failed"
                              ? "bg-rose-600 hover:bg-rose-700"
                              : "bg-emerald-600 hover:bg-emerald-700"
                          )}
                        >
                          {reconcileSubmitting ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                          {reconcileAction === "mark_external_failed"
                            ? "确认标记失败并解锁"
                            : `确认已退 ${formatMoney(selected.approvedAmount ?? selected.requestedAmount, selected.currency)} 并完结`}
                        </Button>
                      </div>
                    </div>
                  </DetailSection>
                ) : null}

                <DetailSection title="操作入口说明">
                  <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50/90 p-3.5 text-sm text-slate-700 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-start gap-2.5">
                      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      <p className="text-xs leading-5 text-slate-600">
                        为防止重复打款或绕过商品可退额度校验，退款台账页仅提供只读查询与审计。如需发起退款、补录原路退回或反查德云付退款状态，请前往对应订单详情操作。
                      </p>
                    </div>
                    {selected.orderNo ? (
                      <Link
                        href={`/admin/orders?search=${encodeURIComponent(selected.orderNo)}`}
                        className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-orange-600 px-3.5 text-xs font-semibold text-white transition hover:bg-orange-700"
                      >
                        <span>前往订单详情</span>
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </Link>
                    ) : null}
                  </div>
                </DetailSection>
              </div>
            </aside>
          </div>
        ) : null}
      </div>
    </AdminPageShell>
  );
}

function Th({ children }: { children: React.ReactNode }) {
  return <th className="whitespace-nowrap px-4 py-3 font-semibold">{children}</th>;
}
function Td({ children, className = "", title }: { children: React.ReactNode; className?: string; title?: string }) {
  return <td className={`whitespace-nowrap px-4 py-3 ${className}`} title={title}>{children}</td>;
}
function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className={cn(glass.metricTile, "rounded-xl p-3")}>
      <div className="text-xs text-slate-500">{label}</div>
      <div className="mt-1 font-medium text-slate-900">{value}</div>
    </div>
  );
}
function DetailSection({ children, title }: { children: React.ReactNode; title: string }) {
  return (
    <section className={cn(glass.liquidCard, "rounded-2xl p-4")}>
      <h3 className="mb-3 font-semibold text-slate-950">{title}</h3>
      {children}
    </section>
  );
}
function StatusBadge({ status }: { status: string }) {
  return (
    <Badge variant="outline" className={cn("whitespace-nowrap", statusClass(status))}>
      {REFUND_STATUS_LABELS[status as keyof typeof REFUND_STATUS_LABELS] ?? adminUnknownStatusLabel(status)}
    </Badge>
  );
}
function statusClass(status: string) {
  if (status === "succeeded") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (["requested", "reviewing", "approved", "processing"].includes(status)) return "border-amber-200 bg-amber-50 text-amber-800";
  if (["rejected", "failed"].includes(status)) return "border-rose-200 bg-rose-50 text-rose-700";
  return "border-slate-200 bg-slate-50 text-slate-600";
}
function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false }) : "-";
}
