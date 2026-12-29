"use client";
import { statusLabel } from '@/lib/admin/display-labels';

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, Eye, Info, RefreshCcw, Search, Slash } from "lucide-react";
import { toast } from "sonner";

import AdminEmptyState from "@/components/admin/AdminEmptyState";
import AdminErrorState from "@/components/admin/AdminErrorState";
import { AdminGlassSelect } from "@/components/admin/v2/AdminGlassSelect";
import { AdminDetailDrawer } from "@/components/admin/v2/AdminDetail";
import { AdminInfoGrid, AdminInfoItem } from "@/components/admin/v2/AdminInfoGrid";
import AdminSection from "@/components/admin/v2/AdminSection";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  RECONCILIATION_DIFFERENCE_TYPES,
  RECONCILIATION_RESULTS,
  type AdminPaymentReconciliation,
  getDifferenceTypeLabel,
  getReconciliationResultClass,
  getReconciliationResultLabel,
  getRiskLevelClass,
  getRiskLevelLabel,
} from "@/lib/payments/admin-payment-types";
import {
  deriveReconciliationLiveState,
  isReconciliationTrulyActionable,
} from "@/lib/payments/reconciliation-live-display";
import { formatDateTime } from "@/lib/i18n/datetime";
import { formatCurrency } from "@/lib/i18n/money";
import { cn } from "@/lib/utils";

type ListPayload = { reconciliations?: AdminPaymentReconciliation[]; count?: number; totalRawCount?: number; deduped?: boolean; error?: string };
type DetailPayload = { reconciliation?: AdminPaymentReconciliation; error?: string };
type Props = { attention: "all" | "failed"; onAttentionChange: (attention: "all" | "failed") => void };

const PAGE_SIZE = 20;
const ACTIONABLE_RESULTS = new Set(["mismatched", "query_failed", "manual_review", "pending"]);

function formatMoney(value: number | null | undefined, currency = "CNY") {
  return formatCurrency(value, currency);
}

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : formatDateTime(value);
}

function useDebouncedValue(value: string, delay = 350) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [delay, value]);
  return debounced;
}

export default function AdminReconciliationPanel({ attention, onAttentionChange }: Props) {
  const [rows, setRows] = useState<AdminPaymentReconciliation[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [result, setResult] = useState(attention === "failed" ? "attention" : "all");
  const [differenceType, setDifferenceType] = useState("all");
  const [dedupeMode, setDedupeMode] = useState<"latest" | "all">("latest");
  const [totalRawCount, setTotalRawCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<AdminPaymentReconciliation | null>(null);
  const [detail, setDetail] = useState<AdminPaymentReconciliation | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [recheckingId, setRecheckingId] = useState<string | null>(null);
  const recheckingRef = useRef(new Set<string>());
  const [pendingRecheck, setPendingRecheck] = useState<AdminPaymentReconciliation | null>(null);
  const [pendingResolve, setPendingResolve] = useState<{
    row: AdminPaymentReconciliation;
    action: "resolve" | "ignore";
  } | null>(null);
  const [resolveNote, setResolveNote] = useState("");
  const [resolving, setResolving] = useState(false);
  const debouncedSearch = useDebouncedValue(search);
  const totalPages = Math.max(1, Math.ceil(count / PAGE_SIZE));

  useEffect(() => {
    setResult(attention === "failed" ? "attention" : "all");
  }, [attention]);

  const loadRows = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
        search: debouncedSearch,
        result,
        differenceType,
        dedupe: dedupeMode,
      });
      const response = await fetch(`/api/admin/payments/reconciliations?${params.toString()}`, { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as ListPayload | null;
      if (!response.ok) throw new Error(payload?.error ?? "对账记录加载失败");
      setRows(payload?.reconciliations ?? []);
      setCount(Number(payload?.count ?? 0));
      setTotalRawCount(typeof payload?.totalRawCount === "number" ? payload.totalRawCount : null);
    } catch (loadError) {
      setRows([]);
      setCount(0);
      setError(loadError instanceof Error ? loadError.message : "对账记录加载失败");
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, dedupeMode, differenceType, page, result]);

  useEffect(() => { loadRows(); }, [loadRows]);

  const loadDetail = useCallback(async (row: AdminPaymentReconciliation) => {
    setSelected(row);
    setDetail(null);
    setDetailError("");
    setDetailLoading(true);
    try {
      const response = await fetch(`/api/admin/payments/reconciliations/${row.id}`, { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as DetailPayload | null;
      if (!response.ok) throw new Error(payload?.error ?? "对账详情加载失败");
      setDetail(payload?.reconciliation ?? row);
    } catch (detailLoadError) {
      setDetailError(detailLoadError instanceof Error ? detailLoadError.message : "对账详情加载失败");
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const recheck = async (row: AdminPaymentReconciliation) => {
    if (recheckingRef.current.has(row.id)) return;
    recheckingRef.current.add(row.id);
    setRecheckingId(row.id);
    try {
      const response = await fetch(`/api/admin/payments/reconciliations/${row.id}/recheck`, { method: "POST", cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(payload?.error ?? "重新检查失败");
      toast.success("重新检查完成，已刷新服务端结果");
      await loadRows();
      if (selected?.id === row.id) await loadDetail(row);
    } catch (recheckError) {
      toast.error(recheckError instanceof Error ? recheckError.message : "重新检查失败");
    } finally {
      recheckingRef.current.delete(row.id);
      setRecheckingId(null);
    }
  };

  const openResolveDialog = (row: AdminPaymentReconciliation, action: "resolve" | "ignore") => {
    setPendingResolve({ row, action });
    setResolveNote(
      action === "ignore"
        ? "历史测试单/超时异常，已人工确认忽略归档"
        : "已人工核对收款渠道并完成补单或余额入账处理"
    );
  };

  const submitResolve = async () => {
    if (!pendingResolve || resolving) return;
    const trimmed = resolveNote.trim();
    if (!trimmed) {
      toast.warning("请填写处理说明");
      return;
    }
    const { row, action } = pendingResolve;
    setResolving(true);
    try {
      const response = await fetch(`/api/admin/payments/reconciliations/${row.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, resolution: trimmed }),
      });
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(payload?.error ?? "人工复核标记失败");
      toast.success(action === "ignore" ? "已标记为忽略归档" : "已标记为人工处理完成");
      setPendingResolve(null);
      await loadRows();
      if (selected?.id === row.id) await loadDetail(row);
    } catch (resolveError) {
      toast.error(resolveError instanceof Error ? resolveError.message : "人工复核标记失败");
    } finally {
      setResolving(false);
    }
  };

  return (
    <>
      <div className="flex shrink-0 items-start gap-2 border-b border-blue-100 bg-blue-50/60 px-4 py-2.5 text-xs text-slate-700">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
        <div className="leading-relaxed">
          <strong className="font-semibold text-slate-900">掉单排查专用工具：</strong>
          仅当客户反馈「已付款但订单未发货 / 充值未到账」时，搜业务单号点「重新查询渠道」自动补单；平时无需操作。
          {dedupeMode === "latest"
            ? "当前已按业务单号合并，仅展示每单最新结果（已一致/已解决的早期失败记录已自动折叠）。"
            : "当前正在查看全部原始历史检查流水。"}
        </div>
      </div>
      <div className="grid shrink-0 gap-2 border-b px-4 py-3 min-[1200px]:grid-cols-[minmax(200px,1fr)_150px_150px_170px_80px]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="业务单号（订单号/充值号） / 账号邮箱 / 渠道" className="h-9 pl-9" />
        </div>
        <AdminGlassSelect
          ariaLabel="视图模式"
          value={dedupeMode}
          onChange={(next) => {
            setDedupeMode(next === "all" ? "all" : "latest");
            setPage(1);
          }}
        >
          <option value="latest">每单最新状态</option>
          <option value="all">全部历史流水</option>
        </AdminGlassSelect>
        <AdminGlassSelect
          ariaLabel="对账结果"
          value={result}
          onChange={(next) => {
            setResult(next);
            onAttentionChange(next === "attention" ? "failed" : "all");
            setPage(1);
          }}
        >
          <option value="all">全部结果</option>
          <option value="attention">仅待处理异常</option>
          {RECONCILIATION_RESULTS.map((item) => (
            <option key={item} value={item}>
              {getReconciliationResultLabel(item)}
            </option>
          ))}
        </AdminGlassSelect>
        <AdminGlassSelect
          ariaLabel="差异类型"
          value={differenceType}
          onChange={(next) => {
            setDifferenceType(next);
            setPage(1);
          }}
        >
          <option value="all">全部差异类型</option>
          {RECONCILIATION_DIFFERENCE_TYPES.map((item) => (
            <option key={item} value={item}>
              {getDifferenceTypeLabel(item)}
            </option>
          ))}
        </AdminGlassSelect>
        <Button variant="outline" size="sm" onClick={() => { setSearch(""); setDedupeMode("latest"); setResult("all"); onAttentionChange("all"); setDifferenceType("all"); setPage(1); }}>重置</Button>
      </div>
      {error ? (
        <div className="min-h-0 flex-1 p-4"><AdminErrorState description={error} onRetry={loadRows} /></div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[1320px] table-fixed text-sm">
            <colgroup>
              <col className="w-[225px]" /><col className="w-[195px]" /><col className="w-[110px]" /><col className="w-[175px]" />
              <col className="w-[145px]" /><col className="w-[150px]" /><col className="w-[105px]" />
              <col className="w-[150px]" /><col className="w-[100px]" />
            </colgroup>
            <thead className="sticky top-0 z-10 bg-slate-50 text-xs text-slate-500">
              <tr className="border-b">
                <Th>业务单号（订单 / 充值）</Th><Th>账号</Th><Th>支付渠道</Th><Th>状态对比（本地 → 渠道）</Th>
                <Th>金额（本地 / 渠道）</Th><Th>差异类型</Th><Th>最新结果</Th><Th>最近检查时间</Th><Th className="text-right">操作</Th>
              </tr>
            </thead>
            <tbody>
              {loading ? Array.from({ length: 8 }).map((_, index) => <tr key={index} className="border-b"><td colSpan={9} className="px-4 py-3 text-slate-400">正在加载对账记录...</td></tr>) : null}
              {!loading && rows.length ? rows.map((row) => {
                const liveState = deriveReconciliationLiveState(row);
                const canRecheck = Boolean(row.provider) && recheckingId !== row.id && ACTIONABLE_RESULTS.has(row.result);
                const canResolve = isReconciliationTrulyActionable(row);
                const displayBizNo = row.business_no || row.business_id || "—";
                return (
                <tr key={row.id} className="border-b hover:bg-slate-50">
                  <Td>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={cn("shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium", row.business_type === "recharge" ? "bg-indigo-50 text-indigo-700" : "bg-slate-100 text-slate-700")}>
                        {row.business_type === "recharge" ? "充值" : "订单"}
                      </span>
                      <span className="truncate font-mono text-xs text-slate-900" title={displayBizNo}>{displayBizNo}</span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-400">
                      {row.attempt_count && row.attempt_count > 1 ? <span>共检查 {row.attempt_count} 次</span> : null}
                      {row.session_status ? <span>实时会话：{statusLabel(row.session_status)}</span> : null}
                    </div>
                  </Td>
                  <Td>
                    <span className="block truncate text-xs text-slate-700" title={row.user_email ?? undefined}>
                      {row.user_email || "—"}
                    </span>
                  </Td>
                  <Td>
                    <div>{row.channel_code ? statusLabel(row.channel_code) : "—"}</div>
                    {row.provider ? <div className="text-[11px] text-slate-400">{statusLabel(row.provider)}</div> : null}
                  </Td>
                  <Td>
                    {liveState === "auto_paid" ? (
                      <>
                        <div className="text-xs font-medium text-emerald-700">已付款（回调已闭环）</div>
                        <div className="text-[11px] text-slate-400">原对账日志：{getReconciliationResultLabel(row.result)}</div>
                      </>
                    ) : liveState === "session_closed" ? (
                      <>
                        <div className="text-xs text-slate-600">已过期 → 未付款</div>
                        <div className="text-[11px] text-slate-400">会话已关闭，历史查询超时</div>
                      </>
                    ) : (
                      <div className="text-xs">
                        <span>{statusLabel(row.local_status)}</span>
                        <span className="mx-1 text-slate-400">→</span>
                        <span className="font-medium text-slate-900">{statusLabel(row.provider_status)}</span>
                      </div>
                    )}
                  </Td>
                  <Td>
                    <div className="tabular-nums text-xs font-medium text-slate-900">{formatMoney(row.local_amount, row.currency)}</div>
                    <div className="tabular-nums text-[11px] text-slate-400">
                      渠道：{row.provider_amount === null ? "—" : formatMoney(row.provider_amount, row.currency)}
                    </div>
                  </Td>
                  <Td><span className={cn("text-xs", row.risk_level === "high" && "font-medium text-red-600")}>{getDifferenceTypeLabel(row.difference_type)}</span></Td>
                  <Td>
                    {liveState === "auto_paid" ? (
                      <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700">
                        已付款闭环
                      </Badge>
                    ) : liveState === "session_closed" ? (
                      <Badge variant="outline" className="border-slate-200 bg-slate-100 text-slate-600">
                        已过期未付
                      </Badge>
                    ) : (
                      <Badge variant="outline" className={getReconciliationResultClass(row.result)}>
                        {getReconciliationResultLabel(row.result)}
                      </Badge>
                    )}
                  </Td>
                  <Td className="text-xs text-slate-500">{formatDate(row.checked_at)}</Td>
                  <Td className="text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="outline" size="sm" className="h-8 gap-1 px-2.5 text-xs">
                          操作
                          <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-44">
                        <DropdownMenuItem onClick={() => void loadDetail(row)}>
                          <Eye className="mr-2 h-3.5 w-3.5" />
                          查看详情
                        </DropdownMenuItem>
                        {canRecheck ? (
                          <DropdownMenuItem onClick={() => setPendingRecheck(row)}>
                            <RefreshCcw className="mr-2 h-3.5 w-3.5" />
                            {recheckingId === row.id ? "重查中..." : "重新查询渠道"}
                          </DropdownMenuItem>
                        ) : null}
                        {canResolve ? (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              className="text-emerald-700 focus:text-emerald-700"
                              onClick={() => openResolveDialog(row, "resolve")}
                            >
                              <CheckCircle2 className="mr-2 h-3.5 w-3.5" />
                              标记人工已处理
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              className="text-slate-600"
                              onClick={() => openResolveDialog(row, "ignore")}
                            >
                              <Slash className="mr-2 h-3.5 w-3.5" />
                              确认忽略归档
                            </DropdownMenuItem>
                          </>
                        ) : null}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </Td>
                </tr>
                );
              }) : null}
              {!loading && !rows.length ? <tr><td colSpan={9} className="h-[320px] px-4"><AdminEmptyState title={result === "attention" ? "当前没有待处理异常" : "暂无对账记录"} description={result === "attention" ? "所有已核查订单均已一致或完成处理，无需人工干预。" : "尚未执行支付对账任务，或当前筛选条件下没有记录。"} className="min-h-full" /></td></tr> : null}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex h-12 shrink-0 items-center justify-between border-t px-4 text-sm text-slate-500">
        <span>
          共 {count} 笔{dedupeMode === "latest" && totalRawCount && totalRawCount > count ? `（已合并 ${totalRawCount} 条原始检查日志）` : ""}，每页 {PAGE_SIZE} 条
        </span>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>上一页</Button>
          <span>第 {page} / {totalPages} 页</span>
          <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((value) => Math.min(totalPages, value + 1))}>下一页</Button>
        </div>
      </div>
      {selected ? (
        <ReconciliationDrawer
          selected={selected}
          detail={detail}
          detailLoading={detailLoading}
          detailError={detailError}
          rechecking={recheckingId === selected.id}
          onRecheck={() => setPendingRecheck(detail ?? selected)}
          onResolve={(action) => openResolveDialog(detail ?? selected, action)}
          onClose={() => setSelected(null)}
          onRetry={() => loadDetail(selected)}
        />
      ) : null}
      <AlertDialog open={Boolean(pendingRecheck)} onOpenChange={(open) => !open && !recheckingId && setPendingRecheck(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认重新检查对账记录？</AlertDialogTitle>
            <AlertDialogDescription>系统会重新查询支付渠道。若渠道已确认支付，统一支付完成流程可能根据既有幂等规则恢复业务。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={Boolean(recheckingId)}>取消</AlertDialogCancel>
            <AlertDialogAction disabled={!pendingRecheck || Boolean(recheckingId)} onClick={() => {
              const row = pendingRecheck;
              setPendingRecheck(null);
              if (row) void recheck(row);
            }}>确认重查</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={Boolean(pendingResolve)} onOpenChange={(open) => !open && !resolving && setPendingResolve(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingResolve?.action === "ignore" ? "确认忽略并归档该对账异常？" : "标记为人工复核已处理？"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingResolve?.action === "ignore"
                ? "此操作仅将对账记录标记为「已解决（忽略归档）」，不会自动修改用户余额或订单状态。"
                : "请确认已在订单/充值/用户余额中完成核对或补单，提交后该记录将从异常待办中移除并写入审计日志。"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2 py-1">
            <label className="block text-xs font-medium text-slate-700">处理说明（写入审计日志）</label>
            <Input
              value={resolveNote}
              onChange={(event) => setResolveNote(event.target.value)}
              maxLength={300}
              placeholder="例如：已核对支付宝收款并手动补入用户余额"
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={resolving}>取消</AlertDialogCancel>
            <AlertDialogAction
              disabled={resolving || !resolveNote.trim()}
              onClick={(event) => {
                event.preventDefault();
                void submitResolve();
              }}
            >
              {resolving ? "提交中..." : "确认提交"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function ReconciliationDrawer({
  selected,
  detail,
  detailLoading,
  detailError,
  rechecking,
  onRecheck,
  onResolve,
  onClose,
  onRetry,
}: {
  selected: AdminPaymentReconciliation;
  detail: AdminPaymentReconciliation | null;
  detailLoading: boolean;
  detailError: string;
  rechecking: boolean;
  onRecheck: () => void;
  onResolve: (action: "resolve" | "ignore") => void;
  onClose: () => void;
  onRetry: () => void;
}) {
  const item = detail ?? selected;
  const liveState = deriveReconciliationLiveState(item);
  const actionable = isReconciliationTrulyActionable(item);
  const canRecheckInDrawer = Boolean(item.provider) && ACTIONABLE_RESULTS.has(item.result);
  return (
    <AdminDetailDrawer title={item.reconciliation_no} eyebrow="对账详情" onClose={onClose} className="max-w-[680px]">
          {detailLoading ? <div className="space-y-3">{Array.from({ length: 8 }).map((_, index) => <div key={index} className="h-14 animate-pulse rounded-xl bg-slate-100" />)}</div> : null}
          {detailError ? <AdminErrorState description={detailError} onRetry={onRetry} /> : null}
          {!detailLoading && !detailError ? (
            <div className="space-y-4">
              {item.risk_level === "high" ? (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  <div className="flex items-center gap-2 font-medium"><AlertTriangle className="h-4 w-4" />高风险异常（{getDifferenceTypeLabel(item.difference_type)}）</div>
                  <p className="mt-1 text-xs leading-5">
                    渠道已扣款但本地会话已过期未入账：请先核对业务单号（{item.business_id ?? "—"}）是否已补发或补入用户余额，核实无误后再点击下方「标记人工已处理」结案。
                  </p>
                </div>
              ) : liveState === "auto_paid" ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs leading-5 text-emerald-800">
                  <strong>已自动闭环：</strong>虽然早期对账反查曾记录为「{getReconciliationResultLabel(item.result)}」，但当前实时支付会话已完成付款入账，通常无需人工干预。
                </div>
              ) : liveState === "session_closed" ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-5 text-slate-700">
                  <strong>已自然过期未付：</strong>当前支付会话已过期/关闭，历史反查未收到渠道付款确认。若客户反馈确实已扣款，可点击下方「重新查询渠道」复查。
                </div>
              ) : null}
              {actionable || canRecheckInDrawer ? (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                  {canRecheckInDrawer ? (
                    <Button variant="outline" size="sm" disabled={!item.provider || rechecking} onClick={onRecheck}>
                      <RefreshCcw className="mr-1.5 h-3.5 w-3.5" />
                      {rechecking ? "重查中..." : "重新查询渠道"}
                    </Button>
                  ) : null}
                  {actionable ? (
                    <>
                      <Button size="sm" onClick={() => onResolve("resolve")}>
                        <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                        标记人工已处理
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => onResolve("ignore")}>
                        <Slash className="mr-1.5 h-3.5 w-3.5" />
                        忽略归档
                      </Button>
                    </>
                  ) : null}
                </div>
              ) : null}
              <DetailGroup title="本地支付信息" rows={[["业务类型", item.business_type === "recharge" ? "账户充值" : "商品订单"], ["用户账号", item.user_email ?? "—"], ["支付会话", item.payment_session_id ?? "—"], ["业务单号", item.business_no ?? item.business_id ?? "—"], ["本地状态", statusLabel(item.local_status)], ["本地金额", formatMoney(item.local_amount, item.currency)]]} />
              <DetailGroup title="渠道查询摘要" rows={[["渠道", item.channel_code ? statusLabel(item.channel_code) : "—"], ["支付平台", item.provider ? statusLabel(item.provider) : "—"], ["渠道状态", statusLabel(item.provider_status)], ["渠道交易号", item.provider_trade_no ? "已脱敏保存" : "—"]]} />
              <DetailGroup title="状态对比" rows={[["结果", getReconciliationResultLabel(item.result)], ["差异类型", getDifferenceTypeLabel(item.difference_type)], ["风险等级", getRiskLevelLabel(item.risk_level)]]} />
              <DetailGroup title="金额对比" rows={[["本地金额", formatMoney(item.local_amount, item.currency)], ["渠道金额", item.provider_amount === null ? "—" : formatMoney(item.provider_amount, item.currency)], ["币种", item.currency]]} />
              <DetailGroup title="恢复动作" rows={[["动作", item.recovery_action ? statusLabel(item.recovery_action) : "—"], ["状态", item.recovery_status ? statusLabel(item.recovery_status) : "—"], ["说明", item.recovery_error ?? "—"]]} />
              <DetailGroup title="错误信息" rows={[["错误代码", item.error_code ?? "—"], ["错误摘要", item.error_message ?? "—"]]} />
              <DetailGroup title="处理时间线" rows={[["检查时间", formatDate(item.checked_at)], ["解决时间", formatDate(item.resolved_at)], ["解决说明", item.resolution ?? "—"]]} />
            </div>
          ) : null}
    </AdminDetailDrawer>
  );
}

function Th({ children, className }: { children: React.ReactNode; className?: string }) { return <th className={cn("h-10 whitespace-nowrap px-3 text-left font-medium", className)}>{children}</th>; }
function Td({ children, className, mono }: { children: React.ReactNode; className?: string; mono?: boolean }) { return <td className={cn("truncate whitespace-nowrap px-3 py-3 align-middle text-slate-700", mono && "font-mono text-xs", className)}>{children}</td>; }
function DetailGroup({ title, rows }: { title: string; rows: Array<[string, string]> }) { return <AdminSection title={title}><AdminInfoGrid>{rows.map(([label, value]) => <AdminInfoItem key={label} label={label} value={value || "—"} />)}</AdminInfoGrid></AdminSection>; }
