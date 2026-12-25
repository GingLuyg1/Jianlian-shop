"use client";
import { statusLabel, detailLabel } from '@/lib/admin/display-labels';


import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, Copy, Eye, RefreshCcw, Search } from "lucide-react";
import { toast } from "sonner";

import AdminEmptyState from "@/components/admin/AdminEmptyState";
import AdminErrorState from "@/components/admin/AdminErrorState";
import AdminPageShell from "@/components/admin/AdminPageShell";
import { GlassOpsHintBanner } from "@/components/admin/glass";
import glass from "@/components/admin/v2/AdminPremiumGlass.module.css";
import AdminTableSkeleton from "@/components/admin/AdminTableSkeleton";
import AdminBep20UnderpaymentPanel from "@/components/admin/payments/AdminBep20UnderpaymentPanel";
import AdminPaymentCallbackPanel from "@/components/admin/payments/AdminPaymentCallbackPanel";
import AdminReconciliationPanel from "@/components/admin/payments/AdminReconciliationPanel";
import { AdminConfirmDialog } from "@/components/admin/v2/AdminConfirmDialog";
import AdminDateRangePicker from "@/components/admin/v2/AdminDateRangePicker";
import { AdminDetailDrawer } from "@/components/admin/v2/AdminDetail";
import { AdminInfoGrid, AdminInfoItem } from "@/components/admin/v2/AdminInfoGrid";
import {
  AdminFilterBar,
  AdminListPagination,
  AdminListSurface,
  AdminTableViewport,
  adminListControlClass,
  adminListRowClass,
  adminListTableHeadClass,
} from "@/components/admin/v2/AdminList";
import AdminStatusBadge, { type AdminStatusTone } from "@/components/admin/v2/AdminStatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  PAYMENT_CHANNELS,
  PAYMENT_RECORD_FILTER_CHANNELS,
  PAYMENT_EXCEPTION_TYPES,
  PAYMENT_STATUS_VALUES,
  type AdminBep20ChainPayment,
  type AdminBep20OverpaymentWallet,
  type AdminPaymentCallback,
  type AdminPaymentRecord,
  getBusinessTypeLabel,
  getExceptionTypeLabel,
  getPaymentChannelLabel,
  getUnifiedPaymentStatusLabel,
  maskWallet,
} from "@/lib/payments/admin-payment-types";
import { formatDateTime } from "@/lib/i18n/datetime";
import { formatCurrency } from "@/lib/i18n/money";
import { decideRechargeReviewActionResponse } from "@/lib/recharges/review-ui-state.mjs";
import { parseRechargeStatusStrict } from "@/lib/recharges/status-machine";
import { cn } from "@/lib/utils";
import ExternalCashierFeeSummary from "@/components/payments/ExternalCashierFeeSummary";

type Props = { mode: "payments" | "recharges" };
type ListPayload = { payments?: AdminPaymentRecord[]; count?: number; error?: string };
type PaymentAttention = "all" | "failed";
type DetailPayload = {
  payment?: AdminPaymentRecord;
  callbacks?: AdminPaymentCallback[];
  callbackError?: string;
  chainPayment?: AdminBep20ChainPayment | null;
  chainPaymentError?: string;
  overpaymentWallet?: AdminBep20OverpaymentWallet;
  error?: string;
};
const PAGE_SIZE = 20;

function formatPaymentMoney(value: number | string | null | undefined, currency: string | null | undefined) {
  if (!currency) return `${formatCurrency(value, "")} 币种缺失`;
  return formatCurrency(value, currency);
}
function formatStoredDecimal(value: unknown, currency: string | null | undefined) {
  const amount = typeof value === "string"
    ? value.trim()
    : typeof value === "number" && Number.isFinite(value)
      ? String(value)
      : "";
  if (!amount) return "—";
  return currency ? `${amount} ${currency}` : `${amount} 币种缺失`;
}
function isV3Recharge(payment: AdminPaymentRecord) {
  return payment.source === "account_recharges"
    && Boolean(payment.requested_cny_amount)
    && Boolean(payment.expected_usdt_amount)
    && payment.settlement_currency === "USDT";
}
function formatRechargeRequested(payment: AdminPaymentRecord) {
  return isV3Recharge(payment)
    ? formatStoredDecimal(payment.requested_cny_amount, "CNY")
    : formatPaymentMoney(payment.business_amount, payment.business_currency);
}
function formatRechargeExpected(payment: AdminPaymentRecord) {
  return isV3Recharge(payment)
    ? formatStoredDecimal(payment.expected_usdt_amount, "USDT")
    : formatPaymentMoney(payment.payable_amount, payment.payable_currency);
}
function formatRechargeActual(payment: AdminPaymentRecord) {
  return isV3Recharge(payment)
    ? formatStoredDecimal(payment.actual_received_usdt, "USDT")
    : payment.received_amount > 0
      ? formatPaymentMoney(payment.received_amount, payment.received_currency)
      : "—";
}
function formatRechargeCredited(payment: AdminPaymentRecord) {
  return isV3Recharge(payment)
    ? formatStoredDecimal(payment.credited_cny_amount, "CNY")
    : payment.received_amount > 0
      ? formatPaymentMoney(payment.received_amount, payment.received_currency)
      : "—";
}
function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : formatDateTime(value);
}
function paymentStatusTone(value: string): AdminStatusTone {
  if (["paid", "succeeded", "completed", "approved"].includes(value)) return "success";
  if (["failed", "cancelled", "expired", "rejected", "underpaid"].includes(value)) return "danger";
  if (["pending", "processing", "reviewing", "submitted", "waiting_payment", "manual_review"].includes(value)) return "warning";
  return "neutral";
}
function compareUnsignedDecimal(left: string | null | undefined, right: string | null | undefined) {
  const normalize = (value: string | null | undefined) => {
    const match = String(value ?? "").trim().match(/^(\d+)(?:\.(\d+))?$/);
    if (!match) return null;
    const integer = match[1].replace(/^0+(?=\d)/, "");
    const fraction = (match[2] ?? "").replace(/0+$/, "");
    return { integer, fraction };
  };
  const a = normalize(left);
  const b = normalize(right);
  if (!a || !b) return 0;
  if (a.integer.length !== b.integer.length) return a.integer.length > b.integer.length ? 1 : -1;
  if (a.integer !== b.integer) return a.integer > b.integer ? 1 : -1;
  const width = Math.max(a.fraction.length, b.fraction.length);
  const af = a.fraction.padEnd(width, "0");
  const bf = b.fraction.padEnd(width, "0");
  return af === bf ? 0 : af > bf ? 1 : -1;
}
function useDebouncedValue(value: string, delay = 350) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [delay, value]);
  return debounced;
}

export default function AdminPaymentRecordsPage({ mode }: Props) {
  const isRechargePage = mode === "recharges";
  const nextSearchParams = useSearchParams();
  const resolveViewParam = useCallback(
    (rawView: string | null) =>
      isRechargePage
        ? rawView === "review"
          ? "review"
          : "all"
        : rawView === "exceptions"
          ? "exceptions"
          : rawView === "callbacks"
            ? "callbacks"
            : rawView === "reconciliations"
              ? "reconciliations"
              : rawView === "underpayments"
                ? "underpayments"
                : "all",
    [isRechargePage]
  );
  const initialSearchText = nextSearchParams.get("search") ?? nextSearchParams.get("paymentId") ?? "";
  const initialView = resolveViewParam(nextSearchParams.get("view"));
  const [payments, setPayments] = useState<AdminPaymentRecord[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState(initialSearchText);
  const [businessType, setBusinessType] = useState(isRechargePage ? "recharge" : (nextSearchParams.get("businessType") ?? "all"));
  const [channel, setChannel] = useState(nextSearchParams.get("channel") ?? "all");
  const [status, setStatus] = useState(nextSearchParams.get("status") ?? "all");
  const [startDate, setStartDate] = useState(nextSearchParams.get("startDate") ?? "");
  const [endDate, setEndDate] = useState(nextSearchParams.get("endDate") ?? "");
  const [sort, setSort] = useState(nextSearchParams.get("sort") ?? "created_desc");
  const [view, setView] = useState<"all" | "exceptions" | "callbacks" | "reconciliations" | "underpayments" | "review">(initialView);
  const [attention, setAttention] = useState<PaymentAttention>(
    !isRechargePage && ["callbacks", "reconciliations"].includes(initialView) && nextSearchParams.get("attention") === "failed"
      ? "failed"
      : "all"
  );
  const [exceptionType, setExceptionType] = useState(nextSearchParams.get("exceptionType") ?? "all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<AdminPaymentRecord | null>(null);
  const [detail, setDetail] = useState<AdminPaymentRecord | null>(null);
  const [callbacks, setCallbacks] = useState<AdminPaymentCallback[]>([]);
  const [callbackError, setCallbackError] = useState("");
  const [chainPayment, setChainPayment] = useState<AdminBep20ChainPayment | null>(null);
  const [chainPaymentError, setChainPaymentError] = useState("");
  const [overpaymentWallet, setOverpaymentWallet] = useState<AdminBep20OverpaymentWallet>({ authorized: false, available: true, error: null, disposition: null });
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const debouncedSearch = useDebouncedValue(search);
  const lastReplacedQueryRef = useRef<string | null>(null);
  const lastExternalParamsRef = useRef(nextSearchParams.toString());
  const totalPages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const hasFilters = Boolean(
    search.trim() ||
    (!isRechargePage && businessType !== "all") ||
    channel !== "all" ||
    status !== "all" ||
    startDate ||
    endDate ||
    sort !== "created_desc" ||
    view !== "all" ||
    exceptionType !== "all"
  );

  useEffect(() => {
    const syncFromParams = (params: URLSearchParams) => {
      const nextView = resolveViewParam(params.get("view"));
      setView(nextView);
      setAttention(!isRechargePage && ["callbacks", "reconciliations"].includes(nextView) && params.get("attention") === "failed" ? "failed" : "all");
      setSearch(params.get("search") ?? params.get("paymentId") ?? "");
      setStatus(params.get("status") ?? "all");
      setChannel(params.get("channel") ?? "all");
      setStartDate(params.get("startDate") ?? "");
      setEndDate(params.get("endDate") ?? "");
      setSort(params.get("sort") ?? "created_desc");
      setPage(1);
      if (!isRechargePage) {
        setBusinessType(params.get("businessType") ?? "all");
        setExceptionType(params.get("exceptionType") ?? "all");
      }
    };
    const nextStr = nextSearchParams.toString();
    if (nextStr !== lastExternalParamsRef.current && nextStr !== lastReplacedQueryRef.current) {
      lastExternalParamsRef.current = nextStr;
      syncFromParams(new URLSearchParams(nextStr));
    }
    const onPopState = () => syncFromParams(new URLSearchParams(window.location.search));
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [isRechargePage, nextSearchParams, resolveViewParam]);

  const updateView = (nextView: typeof view) => {
    setView(nextView);
    setPage(1);
    if (isRechargePage) return;
    setAttention("all");
    const url = new URL(window.location.href);
    if (nextView === "all") url.searchParams.delete("view");
    else url.searchParams.set("view", nextView);
    url.searchParams.delete("attention");
    if (nextView !== "exceptions") url.searchParams.delete("exceptionType");
    window.history.pushState(null, "", `${url.pathname}${url.search}`);
  };

  const updateAttention = (nextAttention: PaymentAttention) => {
    setAttention(nextAttention);
    const url = new URL(window.location.href);
    if (["callbacks", "reconciliations"].includes(view) && nextAttention === "failed") url.searchParams.set("attention", "failed");
    else url.searchParams.delete("attention");
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  };

  const buildParams = useCallback(() => new URLSearchParams({
    page: String(page),
    pageSize: String(PAGE_SIZE),
    search: debouncedSearch,
    businessType: isRechargePage ? "recharge" : businessType,
    channel,
    status,
    startDate,
    endDate,
    sort,
    view,
    exceptionType: isRechargePage ? "all" : exceptionType,
  }), [businessType, channel, debouncedSearch, endDate, exceptionType, isRechargePage, page, sort, startDate, status, view]);

  const listAbortRef = useRef<AbortController | null>(null);
  const listReqSeqRef = useRef(0);
  const detailAbortRef = useRef<AbortController | null>(null);
  const detailReqSeqRef = useRef(0);

  const loadPayments = useCallback(async () => {
    listAbortRef.current?.abort();
    const controller = new AbortController();
    listAbortRef.current = controller;
    const seq = ++listReqSeqRef.current;
    setLoading(true);
    setError("");
    try {
      if (!isRechargePage && ["callbacks", "reconciliations", "underpayments"].includes(view)) { setLoading(false); return; }
      const params = buildParams();
      const endpoint = isRechargePage ? "/api/admin/recharges" : "/api/admin/payments";
      const response = await fetch(`${endpoint}?${params.toString()}`, { cache: "no-store", signal: controller.signal });
      const payload = (await response.json().catch(() => null)) as ListPayload | null;
      if (seq !== listReqSeqRef.current || controller.signal.aborted) return;
      if (!response.ok) throw new Error(payload?.error ?? "支付数据加载失败");
      setPayments(payload?.payments ?? []);
      setCount(Number(payload?.count ?? 0));
      const urlParams = new URLSearchParams(params);
      urlParams.delete("pageSize");
      const nextUrlQuery = urlParams.toString();
      lastReplacedQueryRef.current = nextUrlQuery;
      window.history.replaceState(null, "", `${window.location.pathname}?${nextUrlQuery}`);
    } catch (loadError) {
      if (controller.signal.aborted || seq !== listReqSeqRef.current) return;
      setError(loadError instanceof Error ? loadError.message : "支付数据加载失败");
      setPayments([]);
      setCount(0);
    } finally {
      if (seq === listReqSeqRef.current && !controller.signal.aborted) setLoading(false);
    }
  }, [buildParams, isRechargePage, view]);

  useEffect(() => { loadPayments(); }, [loadPayments]);

  const loadDetail = useCallback(async (payment: AdminPaymentRecord) => {
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;
    const seq = ++detailReqSeqRef.current;
    setSelected(payment);
    setDetail(null);
    setCallbacks([]);
    setCallbackError("");
    setChainPayment(null);
    setChainPaymentError("");
    setOverpaymentWallet({ authorized: false, available: true, error: null, disposition: null });
    setDetailError("");
    setDetailLoading(true);
    try {
      const response = await fetch(`/api/admin/payments/${payment.id}?source=${payment.source}`, { cache: "no-store", signal: controller.signal });
      const payload = (await response.json().catch(() => null)) as DetailPayload | null;
      if (seq !== detailReqSeqRef.current || controller.signal.aborted) return;
      if (!response.ok) throw new Error(payload?.error ?? "支付详情加载失败");
      setDetail(payload?.payment ?? payment);
      setCallbacks(payload?.callbacks ?? []);
      setCallbackError(payload?.callbackError ?? "");
      setChainPayment(payload?.chainPayment ?? null);
      setChainPaymentError(payload?.chainPaymentError ?? "");
      setOverpaymentWallet(payload?.overpaymentWallet ?? { authorized: false, available: true, error: null, disposition: null });
    } catch (detailLoadError) {
      if (controller.signal.aborted || seq !== detailReqSeqRef.current) return;
      setDetailError(detailLoadError instanceof Error ? detailLoadError.message : "支付详情加载失败");
    } finally {
      if (seq === detailReqSeqRef.current && !controller.signal.aborted) setDetailLoading(false);
    }
  }, []);

  const resetFilters = () => {
    setSearch(""); setBusinessType(isRechargePage ? "recharge" : "all"); setChannel("all"); setStatus("all");
    setStartDate(""); setEndDate(""); setSort("created_desc"); setView("all"); setAttention("all"); setExceptionType("all"); setPage(1);
    if (!isRechargePage) {
      const url = new URL(window.location.href);
      url.searchParams.delete("view");
      url.searchParams.delete("attention");
      url.searchParams.delete("exceptionType");
      window.history.replaceState(null, "", `${url.pathname}${url.search}`);
    }
  };
  const copyText = async (value: string | null | undefined) => {
    if (!value) return;
    try { await navigator.clipboard.writeText(value); toast.success("已复制"); }
    catch { toast.error("复制失败，请手动复制"); }
  };

  return (
    <AdminPageShell
      variant="v2"
      title={isRechargePage ? "充值管理" : "支付管理"}
      description={isRechargePage ? "统一查看账户充值记录，并通过受控审核流程处理需要人工介入的充值。" : "统一查看商品订单和账户充值支付记录，异常支付仅做只读追踪。"}
      actions={(
        <div className="flex flex-wrap items-center gap-2">
          <Link
            prefetch={false}
            href="/admin/lookup"
            className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-[#cddbf8] bg-[#eef4ff]/90 px-3 text-xs font-medium text-[#2f51bc] transition-colors hover:bg-[#e1ecff] sm:h-9"
          >
            <Search className="h-3.5 w-3.5" />
            <span>查单工作台</span>
          </Link>
          <Button className="h-11 sm:h-9" variant="outline" size="sm" onClick={loadPayments} disabled={loading}>
            <RefreshCcw className={cn("mr-2 h-4 w-4", loading && "animate-spin")} />
            刷新
          </Button>
        </div>
      )}
    >
      <GlassOpsHintBanner
        title={isRechargePage ? "充值审核规范" : "支付排错指引"}
        hint={
          isRechargePage
            ? "人工审核通过前须核实渠道真实到账金额与时间；过期后付款不可自动入账，需超管核验后再处置。"
            : "遇到渠道已付但本站未付，请优先在查单工作台或对账页点击「对账重查」，切勿跳过支付流程直接改状态。"
        }
        lookupHref="/admin/lookup"
      />
      <AdminListSurface className={cn(glass.liquidTableShell, "rounded-2xl")}>
        {isRechargePage ? (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--admin-v2-border)] px-4 py-2">
            <div className="flex items-center gap-2">
              <Button size="sm" variant={view === "all" ? "default" : "ghost"} onClick={() => updateView("all")}>全部充值</Button>
              <Button size="sm" variant={view === "review" ? "default" : "ghost"} onClick={() => updateView("review")}>人工审核</Button>
            </div>
            {view === "review" ? <span className="text-xs text-slate-500">仅显示待核验或异常充值；普通超时过期单请在「全部充值」查看</span> : null}
          </div>
        ) : (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--admin-v2-border)] px-4 py-2">
            <div className="flex items-center gap-2 overflow-x-auto">
              <Button size="sm" variant={view === "all" ? "default" : "ghost"} onClick={() => updateView("all")}>全部支付</Button>
              <Button size="sm" variant={view === "exceptions" ? "default" : "ghost"} onClick={() => updateView("exceptions")}>异常支付</Button>
              <Button size="sm" variant={view === "callbacks" ? "default" : "ghost"} onClick={() => updateView("callbacks")}>回调记录</Button>
              <Button size="sm" variant={view === "underpayments" ? "default" : "ghost"} onClick={() => updateView("underpayments")}>欠额转余额</Button>
              <Button size="sm" variant={view === "reconciliations" ? "default" : "ghost"} onClick={() => updateView("reconciliations")}>对账记录</Button>
              {view === "exceptions" ? <select aria-label="异常类型" value={exceptionType} onChange={(event) => { setExceptionType(event.target.value); setPage(1); }} className={cn(adminListControlClass, "px-3")}><option value="all">全部异常类型</option>{PAYMENT_EXCEPTION_TYPES.map((item) => <option key={item} value={item}>{getExceptionTypeLabel(item)}</option>)}</select> : null}
            </div>
            {view === "exceptions" ? <span className="text-xs text-slate-500">超时/关闭会话为历史只读追踪；需补单重查请切换「对账记录」</span> : null}
          </div>
        )}
        {!isRechargePage && view === "callbacks" ? <AdminPaymentCallbackPanel attention={attention} onAttentionChange={updateAttention} /> : !isRechargePage && view === "reconciliations" ? <AdminReconciliationPanel attention={attention} onAttentionChange={updateAttention} /> : !isRechargePage && view === "underpayments" ? <AdminBep20UnderpaymentPanel /> : <>
        <AdminFilterBar
          className="sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-8"
          primary={<>
            <label className="relative sm:col-span-2 lg:col-span-2 2xl:col-span-1"><span className="sr-only">搜索支付记录</span><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><Input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder={isRechargePage ? "充值单号 / 平台单号 / 用户邮箱" : "支付单号 / 业务单号 / 平台单号 / 用户邮箱"} className={cn(adminListControlClass, "pl-9")} /></label>
            <select aria-label="支付渠道" value={channel} onChange={(event) => { setChannel(event.target.value); setPage(1); }} className={cn(adminListControlClass, "px-3")}><option value="all">全部渠道</option>{(isRechargePage ? PAYMENT_CHANNELS : PAYMENT_RECORD_FILTER_CHANNELS).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select>
            <select aria-label="支付状态" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} className={cn(adminListControlClass, "px-3")}><option value="all">全部状态</option>{PAYMENT_STATUS_VALUES.map((item) => <option key={item} value={item}>{getUnifiedPaymentStatusLabel(item)}</option>)}</select>
          </>}
          advanced={<>
            {!isRechargePage ? <select aria-label="业务类型" value={businessType} onChange={(event) => { setBusinessType(event.target.value); setPage(1); }} className={cn(adminListControlClass, "px-3")}><option value="all">全部业务</option><option value="order">商品订单</option><option value="recharge">账户充值</option></select> : null}
            <AdminDateRangePicker
              startDate={startDate}
              endDate={endDate}
              onChange={(next) => {
                setStartDate(next.startDate);
                setEndDate(next.endDate);
                setPage(1);
              }}
            />
            <select aria-label="排序" value={sort} onChange={(event) => { setSort(event.target.value); setPage(1); }} className={cn(adminListControlClass, "px-3")}><option value="created_desc">最新创建</option><option value="created_asc">最早创建</option><option value="amount_desc">金额从高到低</option><option value="amount_asc">金额从低到高</option></select>
            <Button variant="outline" size="sm" className="h-11 sm:h-9" onClick={resetFilters}>重置</Button>
          </>}
        />
        {error ? <div className="min-h-0 flex-1 p-4"><AdminErrorState description={error} onRetry={loadPayments} /></div> : loading ? <AdminTableSkeleton rows={8} /> : <AdminTableViewport><PaymentTable isRechargePage={isRechargePage} isReviewTab={isRechargePage && view === "review"} payments={payments} copyText={copyText} loadDetail={loadDetail} hasFilters={hasFilters} /></AdminTableViewport>}
        <AdminListPagination summary={`共 ${count} 条记录，每页 ${PAGE_SIZE} 条`} page={page} totalPages={totalPages} loading={loading} onPrevious={() => setPage((value) => Math.max(1, value - 1))} onNext={() => setPage((value) => Math.min(totalPages, value + 1))} /></>}
      </AdminListSurface>
      {selected ? <PaymentDrawer isRechargePage={isRechargePage} selected={selected} detail={detail} callbacks={callbacks} callbackError={callbackError} chainPayment={chainPayment} chainPaymentError={chainPaymentError} overpaymentWallet={overpaymentWallet} detailLoading={detailLoading} detailError={detailError} onClose={() => setSelected(null)} onRetry={() => loadDetail(selected)} onChanged={async () => { await loadPayments(); await loadDetail(selected); }} copyText={copyText} /> : null}
    </AdminPageShell>
  );
}

function PaymentTable({ isRechargePage, isReviewTab, payments, copyText, loadDetail, hasFilters }: { isRechargePage: boolean; isReviewTab?: boolean; payments: AdminPaymentRecord[]; copyText: (value: string | null | undefined) => void; loadDetail: (payment: AdminPaymentRecord) => void; hasFilters: boolean }) {
  const colSpan = isRechargePage ? 9 : 11;
  return (
    <table className="w-full min-w-[1000px] table-fixed text-sm">
      <colgroup>
        <col className="w-[168px]" />
        {!isRechargePage ? <col className="w-[58px]" /> : null}
        {!isRechargePage ? <col className="w-[130px]" /> : null}
        <col className="w-[148px]" />
        <col className="w-[86px]" />
        <col className="w-[84px]" />
        <col className="w-[84px]" />
        <col className="w-[84px]" />
        <col className="w-[78px]" />
        <col className="w-[118px]" />
        <col className="w-[68px]" />
      </colgroup>
      <thead className={adminListTableHeadClass}>
        <tr className="border-b">
          <Th>{isRechargePage ? "充值单号" : "支付单号"}</Th>
          {!isRechargePage ? <Th>类型</Th> : null}
          {!isRechargePage ? <Th>关联业务单号</Th> : null}
          <Th>用户邮箱</Th>
          <Th>支付渠道</Th>
          {isRechargePage ? (
            <>
              <Th>申请充值</Th>
              <Th>应付</Th>
              <Th>入账</Th>
            </>
          ) : (
            <>
              <Th>业务金额</Th>
              <Th>应付金额</Th>
              <Th>到账金额</Th>
            </>
          )}
          <Th>支付状态</Th>
          <Th>创建时间</Th>
          <Th className="sticky right-0 bg-[var(--admin-v2-surface-muted)] text-right shadow-[-6px_0_10px_-6px_rgba(0,0,0,0.08)]">操作</Th>
        </tr>
      </thead>
      <tbody>
        {payments.length ? payments.map((payment) => (
          <tr key={`${payment.source}-${payment.id}`} className={adminListRowClass}>
            <Td mono title={payment.payment_no}>
              <button
                type="button"
                onClick={() => copyText(payment.payment_no)}
                className="flex max-w-full items-center gap-1 text-left hover:text-primary"
                title={`点击复制：${payment.payment_no}`}
              >
                <span className="truncate font-mono text-xs">{payment.payment_no}</span>
                <Copy className="h-3 w-3 shrink-0 text-slate-400" />
              </button>
              {payment.provider_trade_no ? (
                <button
                  type="button"
                  onClick={() => copyText(payment.provider_trade_no)}
                  className="mt-0.5 flex max-w-full items-center gap-1 text-left text-[11px] text-slate-500 hover:text-primary"
                  title={`点击复制平台单号：${payment.provider_trade_no}`}
                >
                  <span className="truncate font-mono">平台 {payment.provider_trade_no}</span>
                  <Copy className="h-2.5 w-2.5 shrink-0 text-slate-400" />
                </button>
              ) : null}
            </Td>
            {!isRechargePage ? <Td>{getBusinessTypeLabel(payment.business_type)}</Td> : null}
            {!isRechargePage ? <Td mono title={payment.business_no ?? ""}>{payment.business_no ?? "—"}</Td> : null}
            <Td title={payment.user_email ?? ""}>{payment.user_email ?? "—"}</Td>
            <Td>{getPaymentChannelLabel(payment.channel)}</Td>
            <Td>{isRechargePage ? formatRechargeRequested(payment) : formatPaymentMoney(payment.business_amount, payment.business_currency)}</Td>
            <Td>{isRechargePage ? formatRechargeExpected(payment) : formatPaymentMoney(payment.payable_amount, payment.payable_currency)}</Td>
            <Td>{isRechargePage ? formatRechargeCredited(payment) : formatPaymentMoney(payment.received_amount, payment.received_currency)}</Td>
            <Td><AdminStatusBadge tone={paymentStatusTone(payment.status)}>{getUnifiedPaymentStatusLabel(payment.status)}</AdminStatusBadge></Td>
            <Td>{formatDate(payment.created_at)}</Td>
            <Td className="sticky right-0 bg-white text-right shadow-[-6px_0_10px_-6px_rgba(0,0,0,0.08)]">
              {isRechargePage && (
                ["submitted", "reviewing", "approved", "failed"].includes(payment.raw_status ?? payment.status) ||
                ((payment.raw_status ?? payment.status) === "expired" && Boolean(payment.exception_type))
              ) ? (
                <Button variant="outline" className="min-h-11 border-orange-200 bg-orange-50/70 text-orange-700 hover:bg-orange-100 hover:text-orange-800 sm:min-h-9" size="sm" onClick={() => loadDetail(payment)}>
                  去审核
                </Button>
              ) : (
                <Button variant="ghost" className="min-h-11 sm:min-h-9" size="sm" onClick={() => loadDetail(payment)}>
                  <Eye className="mr-1 h-3.5 w-3.5" />查看
                </Button>
              )}
            </Td>
          </tr>
        )) : (
          <tr><td colSpan={colSpan} className="h-[360px] px-4"><AdminEmptyState title={isReviewTab ? "暂无待人工审核的充值记录" : hasFilters ? (isRechargePage ? "没有符合条件的充值记录" : "没有符合条件的支付记录") : (isRechargePage ? "暂无充值记录" : "暂无支付记录")} description={isReviewTab ? "用户提交人工充值凭证，或出现晚到账 / 入账失败等异常时会自动显示在这里；普通超时过期单请在「全部充值」查看。" : hasFilters ? "请调整筛选条件后再试。" : "有新记录后会显示在这里。"} className="min-h-full" /></td></tr>
        )}
      </tbody>
    </table>
  );
}
function PaymentDrawer({ isRechargePage, selected, detail, callbacks, callbackError, chainPayment, chainPaymentError, overpaymentWallet, detailLoading, detailError, onClose, onRetry, onChanged, copyText }: { isRechargePage: boolean; selected: AdminPaymentRecord; detail: AdminPaymentRecord | null; callbacks: AdminPaymentCallback[]; callbackError: string; chainPayment: AdminBep20ChainPayment | null; chainPaymentError: string; overpaymentWallet: AdminBep20OverpaymentWallet; detailLoading: boolean; detailError: string; onClose: () => void; onRetry: () => void; onChanged: () => Promise<void>; copyText: (value: string | null | undefined) => void }) {
  const underpaymentCredited = detail?.exception_type === "underpayment_credited_to_wallet";
  return (
    <AdminDetailDrawer title={selected.payment_no} eyebrow={isRechargePage ? "充值详情" : "支付详情"} onClose={onClose} className="max-w-[760px]">
          {detailLoading ? <DetailSkeleton /> : null}
          {detailError ? <AdminErrorState description={detailError} onRetry={onRetry} /> : null}
          {!detailLoading && !detailError && detail ? (
            <div className="space-y-4">
              {selected.source === "account_recharges" ? <RechargeReviewPanel key={selected.id} rechargeId={selected.id} onChanged={onChanged} embedded /> : null}
              {underpaymentCredited ? <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">欠额款已转入用户余额，原订单已取消</div> : null}
              <div className="grid gap-px overflow-hidden rounded-[var(--admin-v2-surface-radius)] border border-[var(--admin-v2-border)] bg-white sm:grid-cols-3">
                <DrawerSummaryItem label="当前状态" value={underpaymentCredited ? "欠额已转余额" : getUnifiedPaymentStatusLabel(detail.status)} />
                <DrawerSummaryItem label={isRechargePage ? "入账金额" : "到账金额"} value={isRechargePage ? formatRechargeCredited(detail) : formatPaymentMoney(detail.received_amount, detail.received_currency)} />
                <DrawerSummaryItem label="支付渠道" value={getPaymentChannelLabel(detail.channel)} />
              </div>
              <div className="space-y-4">
                <DetailGroup title="关键字段" rows={[["支付单号", detail.payment_no], ["业务类型", getBusinessTypeLabel(detail.business_type)], ["创建时间", formatDate(detail.created_at)], ["支付时间", formatDate(detail.paid_at)]]} />
                <DetailGroup title="支付通道金额口径" rows={[["冻结支付服务商", detail.provider ? statusLabel(detail.provider) : "历史记录未提供，请核对支付会话"], ["本站手续费", formatPaymentMoney(detail.fee_amount, detail.payable_currency)], ["外部收银台实付/上游结算成本", "未持久化；不可将支付服务商记录金额当作收银台总额或上游净额"]]} />
                <ExternalCashierFeeSummary principal={detail.business_amount} provider={detail.provider ?? undefined} currency={detail.business_currency ?? undefined} channelCode={detail.channel ?? undefined} />
                {detail.business_type === "order" ? <DetailGroup title="订单支付会话与履约" rows={[["支付会话", detail.payment_session_no ?? "未提供"], ["会话状态", statusLabel(detail.payment_session_status)], ["对账状态", statusLabel(detail.reconciliation_status)], ["履约状态", statusLabel(detail.fulfillment_status)], ["支付/履约错误", detail.payment_session_error ?? "—"], ["历史身份绑定", detail.session_evidence_status ?? "未提供"], ["实际收银台手续费/总额", ["snpay", "liuhaoyi"].includes(detail.provider ?? "") ? (["wechat", "wechat_pay"].includes(detail.channel ?? "") ? "未提供；预计综合约 4.55%，以收银台实际金额为准" : detail.channel === "alipay_invoice" ? "未提供；预计综合约 8.15%，以收银台实际金额为准" : "未提供；预计约 3%，以收银台实际金额为准") : "未提供"]]} /> : null}
                <DetailGroup title="关联业务" rows={[["业务单号", detail.business_no ?? "—"], ["用户邮箱", detail.user_email ?? "—"], ["用户备注", detail.user_note ?? "—"], ["管理员备注", detail.admin_note ?? "—"]]} />
                {isRechargePage ? <DetailGroup title="金额与汇率" rows={[["申请充值", formatRechargeRequested(detail)], ["应付", formatRechargeExpected(detail)], ["实际到账", formatRechargeActual(detail)], ["入账", formatRechargeCredited(detail)]]} /> : <DetailGroup title="金额与费率" rows={[["订单本金", formatPaymentMoney(detail.business_amount, detail.business_currency)], ["本站手续费", formatPaymentMoney(detail.fee_amount, detail.payable_currency ?? detail.business_currency)], ["本站应付金额", formatPaymentMoney(detail.payable_amount, detail.payable_currency)], ["支付服务商记录到账金额", formatPaymentMoney(detail.received_amount, detail.received_currency)], ["本站到账减本站手续费（非上游结算净额）", formatPaymentMoney(detail.platform_net_amount, detail.received_currency)]]} />}
                <DetailGroup title="渠道信息" rows={[["网络", detail.channel === "alipay" || detail.channel === "alipay_invoice" || detail.channel === "wechat" || detail.channel === "balance" ? "—" : detail.network ?? "—"], ["平台单号 / 渠道交易号", detail.provider_trade_no ?? "—", detail.provider_trade_no ? () => copyText(detail.provider_trade_no) : undefined], ["支付会话号", detail.payment_session_no ?? "—", detail.payment_session_no ? () => copyText(detail.payment_session_no) : undefined], ["交易参考号", detail.transaction_reference ?? "—"], ["钱包地址", maskWallet(chainPayment?.receiveAddress ?? chainPayment?.transaction?.toAddress ?? null)]]} />
              </div>
              {chainPayment || chainPaymentError ? <Bep20ChainPaymentPanel detail={detail} chainPayment={chainPayment} chainPaymentError={chainPaymentError} overpaymentWallet={overpaymentWallet} copyText={copyText} onChanged={onChanged} /> : null}
              <div className="space-y-4">
                <DetailGroup title="回调状态" rows={[["回调状态", detail.callback_status ? statusLabel(detail.callback_status) : "—"], ["回调原文", "仅显示脱敏摘要，不展示完整请求体"]]} />
                <DetailGroup title="状态与审计" rows={[["当前版本", "暂未接入独立支付状态日志，保留订单状态日志。"]]} />
                <DetailGroup title="异常摘要" rows={[["异常类型", detail.exception_type ? getExceptionTypeLabel(detail.exception_type) : "—"], ["错误摘要", detail.error_summary ?? "—"]]} />
              </div>
              <CallbackRecords callbacks={callbacks} callbackError={callbackError} />
              {!underpaymentCredited && detail.exception_type ? <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700"><div className="flex items-center gap-2 font-medium"><AlertTriangle className="h-4 w-4" />异常支付核验提示</div><p className="mt-1 text-xs">如需核验外部渠道最新支付状态，请切换至「对账记录」标签页执行一键重查。</p></div> : null}
            </div>
          ) : null}
    </AdminDetailDrawer>
  );
}

function Bep20ChainPaymentPanel({ detail, chainPayment, chainPaymentError, overpaymentWallet, copyText, onChanged }: { detail: AdminPaymentRecord; chainPayment: AdminBep20ChainPayment | null; chainPaymentError: string; overpaymentWallet: AdminBep20OverpaymentWallet; copyText: (value: string | null | undefined) => void; onChanged: () => Promise<void> }) {
  const [checking, setChecking] = useState(false);
  const [pendingAction, setPendingAction] = useState<
    | { kind: "chain"; action: "recheck_bep20" | "approve_late_payment" | "reject_late_payment"; title: string; description: string; destructive?: boolean }
    | { kind: "overpayment" }
    | null
  >(null);

  async function executeChainAction(action: "recheck_bep20" | "approve_late_payment" | "reject_late_payment", reason: string) {
    if (!chainPayment || checking) return;
    setChecking(true);
    try {
      const response = await fetch(`/api/admin/payments/${detail.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, chainSessionId: chainPayment.sessionId, reason }) });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || "链上支付操作失败");
      setPendingAction(null);
      toast.success(action === "approve_late_payment" ? "晚到账支付已批准" : action === "reject_late_payment" ? "晚到账支付已拒绝" : "链上交易已重新核验");
      await onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "链上支付操作失败");
    } finally {
      setChecking(false);
    }
  }

  async function executeCreditOverpayment(reason: string) {
    if (!chainPayment || checking || overpaymentWallet.disposition) return;
    setChecking(true);
    try {
      const response = await fetch(`/api/admin/payments/${encodeURIComponent(detail.id)}/overpayment-credit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error?.message || "超额金额转入余额失败");
      setPendingAction(null);
      toast.success(payload?.idempotent ? "该超额金额此前已转入余额" : `已转入 ${payload?.credited_cny ?? "0"} CNY`);
      await onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "超额金额转入余额失败");
    } finally {
      setChecking(false);
    }
  }
  if (chainPaymentError && !chainPayment) return <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">{chainPaymentError}</div>;
  if (!chainPayment) return null;
  const manualReviewDecided = chainPayment.manualReviewDecision === "approved" || chainPayment.manualReviewDecision === "rejected";
  const hasOverpayment = compareUnsignedDecimal(chainPayment.confirmedAmount, chainPayment.expectedAmount) > 0;
  const canManageChainPayment = overpaymentWallet.authorized;
  const canCreditOverpayment = overpaymentWallet.authorized
    && overpaymentWallet.available
    && !overpaymentWallet.disposition
    && chainPayment.status === "paid"
    && chainPayment.manualReviewDecision === "approved"
    && hasOverpayment;
  const rows: Array<[string, string, (() => void)?]> = [
    ["网络", `${chainPayment.network} / Chain ID ${chainPayment.chainId}`], ["订单原金额", `${chainPayment.orderAmount} ${chainPayment.orderCurrency}`], ["汇率", `${chainPayment.exchangeRate} (${chainPayment.exchangeRateSource})`], ["汇率获取时间", formatDate(chainPayment.exchangeRateFetchedAt)], ["汇率有效期", formatDate(chainPayment.exchangeRateExpiresAt)], ["应付金额", `${chainPayment.expectedAmount} ${chainPayment.paymentCurrency}`], ["实际到账", chainPayment.confirmedAmount ? `${chainPayment.confirmedAmount} ${chainPayment.paymentCurrency}` : "—"], ["收款地址", chainPayment.receiveAddress, () => copyText(chainPayment.receiveAddress)], ["付款地址", chainPayment.transaction?.fromAddress ?? "—", chainPayment.transaction?.fromAddress ? () => copyText(chainPayment.transaction?.fromAddress) : undefined], ["TxHash", chainPayment.submittedTxHash ?? "—", chainPayment.submittedTxHash ? () => copyText(chainPayment.submittedTxHash) : undefined], ["区块号", chainPayment.transaction?.blockNumber ?? "—"], ["确认数", chainPayment.transaction?.confirmationCount == null ? "—" : String(chainPayment.transaction.confirmationCount)], ["USDT 合约", chainPayment.tokenContract, () => copyText(chainPayment.tokenContract)], ["支付会话状态", statusLabel(chainPayment.status)], ["人工审核决策", chainPayment.manualReviewDecision ? statusLabel(chainPayment.manualReviewDecision) : "—"], ["决策原因", chainPayment.manualReviewDecisionReason ?? "—"], ["决策时间", formatDate(chainPayment.manualReviewDecidedAt)], ["异常原因", chainPayment.failureReason ?? chainPayment.manualReviewReason ?? "—"], ["创建时间", formatDate(chainPayment.createdAt)], ["确认时间", formatDate(chainPayment.confirmedAt)], ["过期时间", formatDate(chainPayment.expiresAt)],
  ];
  return (
    <section className="rounded-xl border">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <div className="text-sm font-semibold text-slate-950">USDT-BEP20 链上明细</div>
        <div className="flex flex-wrap gap-2">
          {canManageChainPayment ? <><Button
                size="sm"
                variant="outline"
                onClick={() => setPendingAction({ kind: "chain", action: "recheck_bep20", title: "重新核验链上交易", description: "系统将重新查询 BSC 链上交易回执与确认数，并写入审计日志。" })}
                disabled={checking || chainPayment.status === "paid" || !chainPayment.submittedTxHash || chainPayment.manualReviewDecision === "rejected"}
              >
                {checking ? "处理中..." : "重新核验"}
              </Button>
              {chainPayment.status === "manual_review" && !manualReviewDecided ? (
                <>
                  <Button
                    size="sm"
                    onClick={() => setPendingAction({ kind: "chain", action: "approve_late_payment", title: "批准晚到账支付", description: "确认该笔晚到账链上付款金额与归属已核验无误，并推进人工批准流程？" })}
                    disabled={checking}
                  >
                    批准晚到账
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => setPendingAction({ kind: "chain", action: "reject_late_payment", title: "拒绝晚到账支付", description: "拒绝后该笔链上会话将标记为人工拒绝并记录审计日志。", destructive: true })}
                    disabled={checking}
                  >
                    拒绝晚到账
                  </Button>
                </>
              ) : null}</> : null}
          {canCreditOverpayment ? (
            <Button size="sm" onClick={() => setPendingAction({ kind: "overpayment" })} disabled={checking}>
              {checking ? "处理中..." : "超额转入余额"}
            </Button>
          ) : null}
        </div>
      </div>
      <div className="divide-y">{rows.map(([label, value, onCopy]) => <div key={label} className="flex items-start justify-between gap-4 px-4 py-3 text-sm"><span className="shrink-0 text-slate-500">{label}</span><button type="button" disabled={!onCopy} onClick={onCopy} className={cn("min-w-0 text-right text-slate-900", onCopy && "hover:text-primary")}><span className="break-all">{value || "—"}</span></button></div>)}</div>
      {overpaymentWallet.disposition ? <div className="border-t bg-emerald-50 px-4 py-3 text-sm text-emerald-800"><div className="font-medium">超额金额已转入站内余额</div><div className="mt-1">{overpaymentWallet.disposition.overpaidUsdt} USDT × {overpaymentWallet.disposition.exchangeRate} = {overpaymentWallet.disposition.creditedCny} CNY</div><div className="mt-1 text-xs">处理方式：{overpaymentWallet.disposition.settlementSource === "automatic_service" ? "自动一次性安全结算" : "管理员人工入账"}</div><div className="mt-1 text-xs">处理时间：{formatDate(overpaymentWallet.disposition.processedAt)}</div></div> : null}
      {overpaymentWallet.authorized && overpaymentWallet.error ? <div className="border-t px-4 py-3 text-sm text-amber-700">{overpaymentWallet.error}</div> : null}
      {chainPayment.explorerUrl && chainPayment.submittedTxHash ? <div className="border-t px-4 py-3 text-sm"><a href={chainPayment.explorerUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">在 BscScan 查看交易</a></div> : null}
      {chainPaymentError ? <div className="border-t px-4 py-3 text-sm text-amber-700">{chainPaymentError}</div> : null}
      <AdminConfirmDialog
        open={Boolean(pendingAction)}
        onOpenChange={(next) => { if (!next) setPendingAction(null); }}
        title={pendingAction?.kind === "overpayment" ? "确认将超额 USDT 转入用户余额" : pendingAction?.title ?? "确认链上操作"}
        description={
          pendingAction?.kind === "overpayment"
            ? "确认按该订单冻结汇率将超额 USDT 转为用户人民币余额？该操作不可撤销并会写入余额流水与审计日志。"
            : pendingAction?.description
        }
        summaryLines={[
          { label: "支付单号", value: detail.payment_no },
          { label: "应付 / 实到", value: `${chainPayment.expectedAmount} / ${chainPayment.confirmedAmount ?? "—"} ${chainPayment.paymentCurrency}` },
        ]}
        destructive={pendingAction?.kind === "chain" && Boolean(pendingAction.destructive)}
        confirmLabel="确认执行"
        reasonLabel="操作原因"
        reasonRequired
        reasonPlaceholder="请输入人工核验或处置说明（必填）"
        loading={checking}
        onConfirm={async (reason) => {
          if (pendingAction?.kind === "overpayment") {
            await executeCreditOverpayment(reason);
          } else if (pendingAction?.kind === "chain") {
            await executeChainAction(pendingAction.action, reason);
          }
        }}
      />
    </section>
  );
}

type PendingRechargeReviewAction = {
  action: "approve_late_payment" | "approve" | "request_more_proof" | "reject" | "retry_credit" | "cancel";
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  reasonPlaceholder: string;
};

function getRechargeReviewGuidance(status: string, recharge: any): { tone: "info" | "warning" | "muted"; title: string; detail: string } {
  if (status === "submitted") {
    return {
      tone: "warning",
      title: "待开始审核（步骤 1 / 2）",
      detail: "用户已提交付款凭证。请先点击下方「开始审核」锁定该充值单，再核对实到金额与凭证。",
    };
  }
  if (status === "reviewing") {
    return {
      tone: "warning",
      title: "人工审核中（步骤 2 / 2）",
      detail: "核对上方付款凭证与渠道实到金额无误后点击「审核通过并入账」；凭证不全可「要求补充凭证」，确认未付款请「驳回」。",
    };
  }
  if (status === "approved" || status === "failed") {
    return {
      tone: "warning",
      title: "待补入账处理",
      detail: "单据已审核通过或自动入账失败。请先核对用户余额与余额流水确认尚未入账，再点击「重新处理入账」。",
    };
  }
  if (status === "expired" && recharge?.provider === "snpay" && recharge?.latePaymentProviderOrderPresent && Number(recharge?.credited_amount) === 0) {
    return {
      tone: "warning",
      title: "检测到渠道晚到账（支持人工核验入账）",
      detail: "该笔订单在过期后收到支付渠道确认。点击「核验过期付款并入账」将重新向渠道查单并仅入账本金。",
    };
  }
  if (status === "expired" && recharge?.exception_type) {
    return {
      tone: "warning",
      title: "过期异常记录（需线下核对）",
      detail: "该笔充值记录带有渠道晚到账或异常标记，系统已禁止自动入账。请登录对应支付渠道后台核对实收款项，确认需补发请走工单或财务人工处理。",
    };
  }
  if (status === "pending" || status === "waiting_payment") {
    return {
      tone: "info",
      title: "等待用户付款 / 提交凭证",
      detail: "用户尚未完成支付或未提交审核凭证；若确认作废可点击「取消充值」。",
    };
  }
  return {
    tone: "muted",
    title: "当前为终态，无需人工审核",
    detail: status === "expired"
      ? "普通支付超时未付款已自动过期关闭，无需人工操作。"
      : ["paid", "succeeded"].includes(status)
        ? "该笔充值已入账完成，仅作只读留档。"
        : "该笔充值已关闭，无待执行审核动作。",
  };
}

function RechargeReviewPanel({ rechargeId, onChanged, embedded = false }: { rechargeId: string; onChanged: () => Promise<void>; embedded?: boolean }) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);
  const [reconciliationRequired, setReconciliationRequired] = useState(false);
  const [lastDiagnosticRequestId, setLastDiagnosticRequestId] = useState("");
  const [actionOutcome, setActionOutcome] = useState("");
  const [pendingAction, setPendingAction] = useState<PendingRechargeReviewAction | null>(null);
  const actionInFlightRef = useRef(false);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const response = await fetch(`/api/admin/recharges/${rechargeId}`, { cache: "no-store" });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || "充值审核信息读取失败。");
      setData(payload);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "充值审核信息读取失败。");
      return false;
    } finally { setLoading(false); }
  }, [rechargeId]);
  useEffect(() => { void load(); }, [load]);
  async function executeAction(name: string, reason = "") {
    if (actionInFlightRef.current) return;
    actionInFlightRef.current = true;
    setActing(true);
    try {
      const response = await fetch(`/api/admin/recharges/${rechargeId}/actions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: name, reason }) });
      const payload = await response.json().catch(() => null);
      const decision = decideRechargeReviewActionResponse({
        ok: response.ok,
        status: response.status,
        payload,
      });
      setActionOutcome(decision.outcome);
      if (decision.requestId) setLastDiagnosticRequestId(decision.requestId);
      if (decision.reconciliationRequired || decision.kind === "manual_reconciliation") {
        setReconciliationRequired(true);
        toast.warning(`${decision.message} 禁止重复操作。`);
      } else if (decision.kind === "conflict") {
        toast.warning(decision.message);
      } else if (decision.kind === "idempotent") {
        toast.success(decision.message);
      } else if (decision.kind === "completed") {
        toast.success(decision.message);
      } else {
        toast.error(decision.message);
      }
      if (decision.shouldReload) {
        setPendingAction(null);
        const refreshed = await load();
        if (!refreshed) {
          setReconciliationRequired(true);
          setActionOutcome(decision.outcome || "uncertain");
        }
        await onChanged();
      }
    } catch {
      toast.error("充值审核请求失败。结果无法确认时请先刷新核对，禁止盲目重试。");
      setReconciliationRequired(true);
      setActionOutcome("uncertain");
      await load();
      await onChanged();
    }
    finally { actionInFlightRef.current = false; setActing(false); }
  }
  const recharge = data?.recharge;
  const events = Array.isArray(data?.events) ? data.events : [];
  const status = String(recharge?.status ?? "");
  const parsedStatus = parseRechargeStatusStrict(status);
  const statusIsUnknown = Boolean(status) && parsedStatus === null;
  const writesDisabled = acting || reconciliationRequired || statusIsUnknown;
  const guidance = getRechargeReviewGuidance(status, recharge);
  return (
    <div className={cn(embedded ? "rounded-xl border bg-white p-4" : "fixed bottom-4 right-5 z-[60] max-h-[48vh] w-[min(640px,calc(100vw-2rem))] overflow-auto rounded-xl border bg-white p-4 shadow-2xl")}>
      <div className="mb-3 flex items-center justify-between">
        <div>
          <div className="font-semibold text-slate-950">充值审核</div>
          <div className="text-xs text-slate-500">{recharge?.recharge_no ?? rechargeId}</div>
        </div>
        <Button size="sm" variant="ghost" onClick={() => void load()} disabled={loading}>刷新</Button>
      </div>
      {reconciliationRequired ? (
        <div role="alert" className="mb-3 rounded-lg border-2 border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">
          <div className="font-semibold">处理结果需要人工核对，禁止重复操作。</div>
          <div className="mt-1">已刷新最新记录；请核对充值状态、余额流水和账户余额。</div>
          <div className="mt-1 font-mono text-xs">诊断编号：{lastDiagnosticRequestId || "未返回"}</div>
          {actionOutcome ? <div className="mt-1 text-xs">结果：{statusLabel(actionOutcome)}</div> : null}
        </div>
      ) : null}
      {statusIsUnknown ? <div className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">充值状态异常，写操作已禁用，请人工核对。</div> : null}
      {error ? (
        <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</div>
      ) : loading ? (
        <div className="py-6 text-center text-sm text-slate-500">正在读取审核信息...</div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2 text-xs text-slate-600">
            <div>状态：{statusLabel(status)}</div>
            <div>历史充值：{data?.historyCount ?? 0} 笔</div>
            <div>交易流水号：{recharge?.transaction_reference ?? "—"}</div>
            <div>付款时间：{formatDate(recharge?.payment_time)}</div>
            <div className="col-span-2">付款账号摘要：{recharge?.payer_account_summary ?? "—"}</div>
            <div>审核模式：{detailLabel(recharge?.review_mode)}</div>
            <div>异常类型：{recharge?.exception_type ? getExceptionTypeLabel(recharge.exception_type) : "—"}</div>
            <div className="col-span-2">审核原因：{recharge?.review_reason ?? "—"}</div>
            <div className="col-span-2">错误摘要：{recharge?.error_summary ?? "—"}</div>
          </div>
          {recharge?.requested_cny_amount && recharge?.expected_usdt_amount ? (
            <section className="rounded-lg border bg-slate-50 p-3">
              <div className="mb-2 text-sm font-semibold text-slate-900">V3 金额与锁定汇率</div>
              <div className="grid grid-cols-2 gap-2 text-xs text-slate-600">
                <div>申请充值：{formatStoredDecimal(recharge.requested_cny_amount, "CNY")}</div>
                <div>应付：{formatStoredDecimal(recharge.expected_usdt_amount, "USDT")}</div>
                <div>实际到账：{formatStoredDecimal(recharge.actual_received_usdt, "USDT")}</div>
                <div>入账：{formatStoredDecimal(recharge.credited_cny_amount, "CNY")}</div>
                <div>市场汇率：{formatStoredDecimal(recharge.locked_market_rate, "CNY/USDT")}</div>
                <div>结算汇率：{formatStoredDecimal(recharge.locked_settlement_rate, "CNY/USDT")}</div>
                <div>汇率日期：{recharge.rate_effective_date ?? "—"}</div>
                <div>支付截止：{formatDate(recharge.expires_at)}</div>
              </div>
            </section>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {(data?.proofs ?? []).map((proof: any) => (
              <Button key={proof.url} asChild size="sm" variant="outline">
                <a href={proof.url} target="_blank" rel="noreferrer">{proof.name}</a>
              </Button>
            ))}
          </div>
          <section className="rounded-lg border">
            <div className="border-b px-3 py-2 text-sm font-semibold text-slate-900">审核记录</div>
            {events.length ? (
              <div className="divide-y">
                {events.map((event: any, index: number) => (
                  <div key={event.id ?? `${event.request_id ?? "event"}-${index}`} className="space-y-1 px-3 py-2 text-xs text-slate-600">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>{formatDate(event.created_at)}</span>
                      <span>{detailLabel(event.actor_type)} · {detailLabel(event.action)}</span>
                    </div>
                    <div>{statusLabel(event.from_status)} → {statusLabel(event.to_status)}</div>
                    <div>原因：{event.reason ?? "—"}</div>
                    <div className="font-mono text-[11px] text-slate-500">请求追踪编号： {event.request_id ?? "—"}</div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="px-3 py-5 text-center text-xs text-slate-500">暂无审核记录</div>
            )}
          </section>
          <div
            data-testid="recharge-review-guidance"
            className={cn(
              "rounded-lg border px-3 py-2.5 text-xs",
              guidance.tone === "warning"
                ? "border-amber-200 bg-amber-50/80 text-amber-900"
                : guidance.tone === "info"
                  ? "border-sky-200 bg-sky-50/75 text-sky-900"
                  : "border-slate-200 bg-slate-50 text-slate-600"
            )}
          >
            <div className="font-semibold">{guidance.title}</div>
            <div className="mt-0.5 leading-5">{guidance.detail}</div>
          </div>
          <div className="flex flex-wrap gap-2">
            {status === "expired" && recharge?.provider === "snpay" && recharge?.latePaymentProviderOrderPresent && Number(recharge?.credited_amount) === 0 ? (
              <Button
                size="sm"
                disabled={writesDisabled}
                onClick={() => setPendingAction({
                  action: "approve_late_payment",
                  title: "核验过期付款并人工入账",
                  description: "系统将重新查询支付平台；仅在确认订单已真实支付且付款晚于有效期时人工入账本金（不退还支付通道手续费）。",
                  confirmLabel: "确认核验并入账",
                  reasonPlaceholder: "请填写晚到账核验依据（必填）",
                })}
              >
                核验过期付款并入账
              </Button>
            ) : null}
            {status === "submitted" ? (
              <Button size="sm" disabled={writesDisabled} onClick={() => void executeAction("start_review")}>开始审核</Button>
            ) : null}
            {status === "reviewing" ? (
              <>
                <Button
                  size="sm"
                  disabled={writesDisabled}
                  onClick={() => setPendingAction({
                    action: "approve",
                    title: "确认审核通过并入账",
                    description: "确认真实款项已经到账，并执行原子余额入账？该操作将立即增加用户余额并写入审计日志。",
                    confirmLabel: "确认通过并入账",
                    reasonPlaceholder: "请填写核对通过说明（如实收流水号/到账金额）",
                  })}
                >
                  审核通过并入账
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={writesDisabled}
                  onClick={() => setPendingAction({
                    action: "request_more_proof",
                    title: "要求用户补充凭证",
                    description: "提交后将退回待补充状态，请说明需要用户补充的具体凭证信息。",
                    confirmLabel: "确认要求补充",
                    reasonPlaceholder: "例如：请补充清晰付款回单截图及完整交易单号",
                  })}
                >
                  要求补充凭证
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={writesDisabled}
                  onClick={() => setPendingAction({
                    action: "reject",
                    title: "确认驳回该笔充值",
                    description: "驳回后不会入账，请确保审核证据和驳回原因已经核对准确。",
                    confirmLabel: "确认驳回",
                    destructive: true,
                    reasonPlaceholder: "请填写驳回原因（必填）",
                  })}
                >
                  驳回
                </Button>
              </>
            ) : null}
            {["approved", "failed"].includes(status) ? (
              <Button
                size="sm"
                disabled={writesDisabled}
                onClick={() => setPendingAction({
                  action: "retry_credit",
                  title: "确认重新处理入账",
                  description: "请先核对用户当前余额、余额流水和最近一次处理结果，确认未重复入账后再继续。",
                  confirmLabel: "确认重试入账",
                  reasonPlaceholder: "请填写核对结论及重试原因（必填）",
                })}
              >
                重新处理入账
              </Button>
            ) : null}
            {["pending", "waiting_payment", "submitted", "reviewing", "rejected", "failed"].includes(status) ? (
              <Button
                size="sm"
                variant="outline"
                disabled={writesDisabled}
                onClick={() => setPendingAction({
                  action: "cancel",
                  title: "确认取消该笔充值",
                  description: "取消后不能继续当前审核流程，请填写取消原因。",
                  confirmLabel: "确认取消充值",
                  destructive: true,
                  reasonPlaceholder: "请填写取消原因（必填）",
                })}
              >
                取消充值
              </Button>
            ) : null}
          </div>
        </div>
      )}
      <AdminConfirmDialog
        open={Boolean(pendingAction)}
        onOpenChange={(next) => { if (!next) setPendingAction(null); }}
        title={pendingAction?.title ?? "确认审核操作"}
        description={pendingAction?.description}
        summaryLines={[
          { label: "充值单号", value: String(recharge?.recharge_no ?? rechargeId) },
          { label: "当前状态", value: statusLabel(status) },
          { label: "申请充值", value: recharge?.requested_cny_amount ? formatStoredDecimal(recharge.requested_cny_amount, "CNY") : formatPaymentMoney(recharge?.amount, recharge?.currency) },
        ]}
        destructive={Boolean(pendingAction?.destructive)}
        confirmLabel={pendingAction?.confirmLabel ?? "确认执行"}
        reasonLabel="操作原因"
        reasonRequired
        reasonPlaceholder={pendingAction?.reasonPlaceholder ?? "请输入审核说明（必填）"}
        loading={acting}
        onConfirm={async (reason) => {
          if (!pendingAction) return;
          await executeAction(pendingAction.action, reason);
        }}
      />
    </div>
  );
}

function CallbackRecords({ callbacks, callbackError }: { callbacks: AdminPaymentCallback[]; callbackError: string }) {
  return <section className="overflow-hidden rounded-[var(--admin-v2-surface-radius)] border border-[var(--admin-v2-border)] bg-white"><div className="border-b px-4 py-3 text-sm font-semibold text-slate-950">回调记录</div>{callbackError ? <div className="px-4 py-3 text-sm text-amber-700">{callbackError}</div> : null}{callbacks.length ? <div className="max-h-72 overflow-auto"><table className="w-full min-w-[760px] text-xs"><thead className="sticky top-0 bg-slate-50 text-slate-500"><tr><Th>回调 ID</Th><Th>支付渠道</Th><Th>支付单号</Th><Th>渠道交易号</Th><Th>验签结果</Th><Th>处理结果</Th><Th>响应状态码</Th><Th>重复</Th><Th>接收时间</Th></tr></thead><tbody>{callbacks.map((item) => <tr key={item.id} className="border-t"><Td mono>{item.id}</Td><Td>{getPaymentChannelLabel(item.channel)}</Td><Td mono>{item.payment_no ?? "—"}</Td><Td mono>{item.provider_trade_no ? maskWallet(item.provider_trade_no) : "—"}</Td><Td>{statusLabel(item.signature_result)}</Td><Td>{statusLabel(item.process_result)}</Td><Td>{item.http_status ?? "—"}</Td><Td>{item.is_duplicate ? "是" : "否"}</Td><Td>{formatDate(item.received_at)}</Td></tr>)}</tbody></table></div> : !callbackError ? <div className="px-4 py-6 text-sm text-slate-500">暂无回调记录</div> : null}</section>;
}

function Th({ children, className }: { children: React.ReactNode; className?: string }) { return <th scope="col" className={cn("h-10 whitespace-nowrap px-3 text-left font-medium", className)}>{children}</th>; }
function Td({ children, className, mono, title }: { children: React.ReactNode; className?: string; mono?: boolean; title?: string }) { return <td title={title} className={cn("truncate whitespace-nowrap px-3 py-3 align-middle text-slate-700", mono && "font-mono text-xs", className)}>{children}</td>; }
function DrawerSummaryItem({ label, value }: { label: string; value: string }) { return <div className="min-w-0 bg-white px-4 py-3"><div className="text-xs text-[var(--admin-v2-text-muted)]">{label}</div><div className="mt-0.5 truncate text-sm font-semibold text-[var(--admin-v2-text-primary)]" title={value}>{value || "—"}</div></div>; }
function DetailGroup({ title, rows }: { title: string; rows: Array<[string, string, (() => void)?]> }) { return <section className="min-w-0 overflow-hidden rounded-[var(--admin-v2-surface-radius)] border border-[var(--admin-v2-border)] bg-white"><div className="px-4 pt-4"><h2 className="text-sm font-semibold text-[var(--admin-v2-text-primary)]">{title}</h2></div><AdminInfoGrid className="px-4 pb-3 sm:px-4 sm:pb-4">{rows.map(([label, value, onCopy]) => <AdminInfoItem key={label} label={label} value={onCopy ? <button type="button" onClick={onCopy} className="min-h-11 break-all text-left text-[var(--admin-v2-primary)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-v2-primary)] sm:min-h-0">{value || "—"}</button> : <span className="break-all">{value || "—"}</span>} />)}</AdminInfoGrid></section>; }
function DetailSkeleton() { return <div className="space-y-3">{Array.from({ length: 8 }).map((_, index) => <div key={index} className="h-14 animate-pulse rounded-xl bg-slate-100" />)}</div>; }
