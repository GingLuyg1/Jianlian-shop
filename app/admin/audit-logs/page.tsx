"use client";
import { detailLabel } from '@/lib/admin/display-labels';


import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Copy, Eye, RotateCcw, Search } from "lucide-react";

import AdminEmptyState from "@/components/admin/AdminEmptyState";
import AdminErrorState from "@/components/admin/AdminErrorState";
import AdminPageShell from "@/components/admin/AdminPageShell";
import AdminTableSkeleton from "@/components/admin/AdminTableSkeleton";
import { AdminDetailDrawer } from "@/components/admin/v2/AdminDetail";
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
import { Button } from "@/components/ui/button";
import { formatAdminAuditActor } from "@/lib/admin/admin-operations-presentation.mjs";
import { cn } from "@/lib/utils";

type AuditLog = {
  id: string;
  admin_user_id: string | null;
  admin_email: string | null;
  action: string;
  module: string;
  target_type: string | null;
  target_id: string | null;
  target_label: string | null;
  request_id: string;
  ip_address: string | null;
  user_agent: string | null;
  result: "success" | "failed" | "denied" | "partial";
  error_code: string | null;
  error_message: string | null;
  before_summary: unknown;
  after_summary: unknown;
  metadata: unknown;
  created_at: string;
};

const MODULE_LABELS: Record<string, string> = {
  payments: "支付",
  recharges: "充值",
  orders: "订单",
  users: "用户",
  products: "商品",
  categories: "分类",
  inventory: "库存",
  delivery: "发货",
  settings: "设置",
  system: "系统",
  privacy: "隐私",
  notifications: "通知",
};

const RESULT_LABELS: Record<string, string> = {
  success: "成功",
  failed: "失败",
  denied: "拒绝",
  partial: "部分成功",
};

const RESULT_TONES: Record<string, AdminStatusTone> = {
  success: "success",
  failed: "danger",
  denied: "warning",
  partial: "info",
};

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const pad = (input: number) => String(input).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function safeText(value: unknown) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "string") return value;
  return String(value);
}

function JsonBlock({ value }: { value: unknown }) {
  if (value === null || value === undefined) return <span className="text-slate-400">—</span>;
  return (
    <pre className="max-h-56 overflow-auto rounded-lg bg-slate-950 p-3 text-xs leading-5 text-slate-100">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

function useDebouncedValue<T>(value: T, delay = 300) {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [delay, value]);

  return debounced;
}

export default function AdminAuditLogsPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedLog, setSelectedLog] = useState<AuditLog | null>(null);
  const [copied, setCopied] = useState("");

  const [adminEmail, setAdminEmail] = useState(searchParams.get("adminEmail") ?? "");
  const [action, setAction] = useState(searchParams.get("action") ?? "");
  const [targetId, setTargetId] = useState(searchParams.get("targetId") ?? "");
  const [requestId, setRequestId] = useState(searchParams.get("requestId") ?? "");
  const [moduleFilter, setModuleFilter] = useState(searchParams.get("module") ?? "");
  const [resultFilter, setResultFilter] = useState(searchParams.get("result") ?? "");
  const [startAt, setStartAt] = useState(searchParams.get("startAt") ?? "");
  const [endAt, setEndAt] = useState(searchParams.get("endAt") ?? "");
  const [page, setPage] = useState(Number(searchParams.get("page") ?? "1") || 1);
  const pageSize = 20;

  const debouncedAdminEmail = useDebouncedValue(adminEmail);
  const debouncedAction = useDebouncedValue(action);
  const debouncedTargetId = useDebouncedValue(targetId);
  const debouncedRequestId = useDebouncedValue(requestId);

  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("pageSize", String(pageSize));
    if (debouncedAdminEmail.trim()) params.set("adminEmail", debouncedAdminEmail.trim());
    if (moduleFilter) params.set("module", moduleFilter);
    if (debouncedAction.trim()) params.set("action", debouncedAction.trim());
    if (resultFilter) params.set("result", resultFilter);
    if (debouncedTargetId.trim()) params.set("targetId", debouncedTargetId.trim());
    if (debouncedRequestId.trim()) params.set("requestId", debouncedRequestId.trim());
    if (startAt) params.set("startAt", startAt);
    if (endAt) params.set("endAt", endAt);
    return params.toString();
  }, [
    debouncedAction,
    debouncedAdminEmail,
    debouncedRequestId,
    debouncedTargetId,
    endAt,
    moduleFilter,
    page,
    pageSize,
    resultFilter,
    startAt,
  ]);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/audit-logs?${queryString}`, {
        cache: "no-store",
      });
      const payload = (await response.json().catch(() => null)) as
        | { logs?: AuditLog[]; count?: number; error?: string }
        | null;

      if (!response.ok) {
        throw new Error(payload?.error ?? "审计日志加载失败，请稍后重试。");
      }

      setLogs(payload?.logs ?? []);
      setCount(payload?.count ?? 0);
    } catch (loadError) {
      setLogs([]);
      setCount(0);
      setError(loadError instanceof Error ? loadError.message : "审计日志加载失败，请稍后重试。");
    } finally {
      setLoading(false);
    }
  }, [queryString]);

  const didMountRef = useRef(false);
  const lastReplacedQueryRef = useRef("");

  useEffect(() => {
    const incoming = searchParams.toString();
    if (!incoming || incoming === lastReplacedQueryRef.current) return;
    const nextAdminEmail = searchParams.get("adminEmail") ?? "";
    const nextAction = searchParams.get("action") ?? "";
    const nextTargetId = searchParams.get("targetId") ?? "";
    const nextRequestId = searchParams.get("requestId") ?? "";
    const nextModule = searchParams.get("module") ?? "";
    const nextResult = searchParams.get("result") ?? "";
    const nextStartAt = searchParams.get("startAt") ?? "";
    const nextEndAt = searchParams.get("endAt") ?? "";
    const nextPage = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
    setAdminEmail(nextAdminEmail);
    setAction(nextAction);
    setTargetId(nextTargetId);
    setRequestId(nextRequestId);
    setModuleFilter(nextModule);
    setResultFilter(nextResult);
    setStartAt(nextStartAt);
    setEndAt(nextEndAt);
    setPage(nextPage);
  }, [searchParams]);

  useEffect(() => {
    lastReplacedQueryRef.current = queryString;
    router.replace(`${pathname}?${queryString}`, { scroll: false });
    loadLogs();
  }, [loadLogs, pathname, queryString, router]);

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    setPage(1);
  }, [
    debouncedAction,
    debouncedAdminEmail,
    debouncedRequestId,
    debouncedTargetId,
    endAt,
    moduleFilter,
    resultFilter,
    startAt,
  ]);

  const totalPages = Math.max(1, Math.ceil(count / pageSize));

  const resetFilters = () => {
    setAdminEmail("");
    setAction("");
    setTargetId("");
    setRequestId("");
    setModuleFilter("");
    setResultFilter("");
    setStartAt("");
    setEndAt("");
    setPage(1);
  };

  const copyTimerRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);

  const copyRequestId = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied("请求编号已复制");
    } catch {
      setCopied("复制失败，请手动复制");
    }
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied(""), 1600);
  };

  return (
    <AdminPageShell
      variant="v2"
      title="操作日志"
      description="查询后台敏感操作记录。日志只读，安全摘要由服务端脱敏后返回。"
      actions={<Button variant="outline" onClick={() => void loadLogs()} disabled={loading}><RotateCcw className={cn("mr-2 h-4 w-4", loading && "animate-spin")} />{loading ? "刷新中..." : "刷新"}</Button>}
    >

      <AdminListSurface>
        <div className="shrink-0 px-3 pt-3 sm:px-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-950">审计记录</h2>
              <p className="text-xs text-[var(--admin-v2-text-muted)]">当前结果 {count} 条</p>
            </div>
            {copied ? <span className="text-xs text-[var(--admin-v2-primary)]" role="status">{copied}</span> : null}
          </div>
        </div>
        <AdminFilterBar className="grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-5">
            <label className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={adminEmail}
                onChange={(event) => setAdminEmail(event.target.value)}
                placeholder="管理员邮箱"
                aria-label="管理员邮箱"
                className={`${adminListControlClass} w-full pl-9 pr-3`}
              />
            </label>
            <select
              value={moduleFilter}
              onChange={(event) => setModuleFilter(event.target.value)}
              aria-label="模块"
              className={`${adminListControlClass} px-3`}
            >
              <option value="">全部模块</option>
              {Object.entries(MODULE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <input
              value={action}
              onChange={(event) => setAction(event.target.value)}
              placeholder="操作类型"
              aria-label="操作类型"
              className={`${adminListControlClass} px-3`}
            />
            <select
              value={resultFilter}
              onChange={(event) => setResultFilter(event.target.value)}
              aria-label="执行结果"
              className={`${adminListControlClass} px-3`}
            >
              <option value="">全部结果</option>
              {Object.entries(RESULT_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <input
              value={targetId}
              onChange={(event) => setTargetId(event.target.value)}
              placeholder="目标 ID"
              aria-label="目标 ID"
              className={`${adminListControlClass} px-3`}
            />
            <input
              value={requestId}
              onChange={(event) => setRequestId(event.target.value)}
              placeholder="请求编号"
              aria-label="请求编号"
              className={`${adminListControlClass} px-3`}
            />
            <label className="flex items-center gap-1.5 rounded-[var(--admin-v2-control-radius)] border border-[var(--admin-v2-border)] bg-white px-2.5 text-xs text-slate-500">
              <span className="shrink-0">起</span>
              <input
                type="datetime-local"
                value={startAt}
                onChange={(event) => setStartAt(event.target.value)}
                aria-label="开始时间"
                title="开始时间"
                className="h-10 min-w-0 flex-1 bg-transparent text-sm text-slate-800 focus:outline-none sm:h-8"
              />
            </label>
            <label className="flex items-center gap-1.5 rounded-[var(--admin-v2-control-radius)] border border-[var(--admin-v2-border)] bg-white px-2.5 text-xs text-slate-500">
              <span className="shrink-0">止</span>
              <input
                type="datetime-local"
                value={endAt}
                onChange={(event) => setEndAt(event.target.value)}
                aria-label="结束时间"
                title="结束时间"
                className="h-10 min-w-0 flex-1 bg-transparent text-sm text-slate-800 focus:outline-none sm:h-8"
              />
            </label>
            <button
              type="button"
              onClick={resetFilters}
              className="h-11 rounded-[var(--admin-v2-control-radius)] border border-[var(--admin-v2-border)] bg-white px-3 text-sm text-[var(--admin-v2-text-secondary)] hover:bg-[var(--admin-v2-surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-v2-primary)] sm:h-9"
            >
              重置筛选
            </button>
        </AdminFilterBar>

        <AdminTableViewport>
          <table className="w-full min-w-[980px] table-fixed text-sm">
            <colgroup>
              <col className="w-[132px]" />
              <col className="w-[150px]" />
              <col className="w-[76px]" />
              <col className="w-[135px]" />
              <col className="w-[145px]" />
              <col className="w-[72px]" />
              <col className="w-[108px]" />
              <col className="w-[120px]" />
              <col className="w-[78px]" />
            </colgroup>
            <thead className={adminListTableHeadClass}>
              <tr className="border-b border-[var(--admin-v2-border)]">
                {["时间", "管理员", "模块", "操作动作", "目标", "结果", "IP", "请求编号"].map(
                  (heading) => (
                    <th key={heading} className="h-10 px-2.5 text-left font-medium whitespace-nowrap">
                      {heading}
                    </th>
                  )
                )}
                <th className="sticky right-0 h-10 whitespace-nowrap bg-[var(--admin-v2-surface-muted)] px-2.5 text-center font-medium shadow-[-6px_0_10px_-6px_rgba(0,0,0,0.08)]">
                  操作
                </th>
              </tr>
            </thead>
            <tbody>
              {error ? (
                <tr><td colSpan={9}><AdminErrorState description={error} onRetry={() => void loadLogs()} /></td></tr>
              ) : loading ? (
                <tr><td colSpan={9}><AdminTableSkeleton rows={8} /></td></tr>
              ) : logs.length === 0 ? (
                <tr><td colSpan={9}><AdminEmptyState title="暂无审计记录" description={hasAuditFilters(queryString) ? "没有符合当前筛选条件的操作记录。" : "后台敏感操作发生后会显示在这里。"} /></td></tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className={adminListRowClass}>
                    <td className="px-3 py-2 text-xs tabular-nums text-slate-500 whitespace-nowrap">
                      {formatDate(log.created_at)}
                    </td>
                    <td className="truncate px-3 py-2 text-slate-700" title={formatAdminAuditActor(log)}>
                      {formatAdminAuditActor(log)}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {MODULE_LABELS[log.module] ?? log.module}
                    </td>
                    <td className="truncate px-3 py-2" title={detailLabel(log.action)}>
                      {detailLabel(log.action)}
                    </td>
                    <td className="px-3 py-2">
                      <div className="truncate text-slate-800" title={safeText(log.target_label)}>
                        {safeText(log.target_label)}
                      </div>
                      <div className="truncate text-xs text-slate-400" title={safeText(log.target_id)}>
                        {safeText(log.target_id)}
                      </div>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <AdminStatusBadge tone={RESULT_TONES[log.result] ?? "danger"}>
                        {RESULT_LABELS[log.result] ?? log.result}
                      </AdminStatusBadge>
                    </td>
                    <td className="truncate px-3 py-2 text-xs text-slate-500" title={safeText(log.ip_address)}>
                      {safeText(log.ip_address)}
                    </td>
                    <td className="truncate px-3 py-2 text-xs text-slate-500" title={log.request_id}>
                      {log.request_id}
                    </td>
                    <td className="sticky right-0 bg-white px-2.5 py-2 text-center shadow-[-6px_0_10px_-6px_rgba(0,0,0,0.08)]">
                      <button
                        type="button"
                        onClick={() => setSelectedLog(log)}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 px-2 text-xs text-slate-700 hover:bg-slate-50"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        查看
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </AdminTableViewport>

        <AdminListPagination
          summary={`共 ${count} 条`}
          page={page}
          totalPages={totalPages}
          loading={loading}
          onPrevious={() => setPage((current) => Math.max(1, current - 1))}
          onNext={() => setPage((current) => Math.min(totalPages, current + 1))}
        />
      </AdminListSurface>

      {selectedLog ? (
        <AdminDetailDrawer
          title="审计详情"
          description="查看本次后台操作的只读记录。"
          onClose={() => setSelectedLog(null)}
          className="max-w-2xl"
        >
            <div className="space-y-4 text-sm">
              <DetailRow label="管理员" value={formatAdminAuditActor(selectedLog)} />
              <DetailRow label="模块" value={MODULE_LABELS[selectedLog.module] ?? selectedLog.module} />
              <DetailRow label="操作" value={detailLabel(selectedLog.action)} />
              <DetailRow label="目标对象" value={`${safeText(selectedLog.target_label)} / ${safeText(selectedLog.target_id)}`} />
              <DetailRow label="执行结果" value={RESULT_LABELS[selectedLog.result] ?? selectedLog.result} />
              <div className="rounded-lg border border-slate-100 p-3">
                <div className="mb-1 text-xs text-slate-500">请求编号</div>
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate text-xs text-slate-700">
                    {selectedLog.request_id}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyRequestId(selectedLog.request_id)}
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 px-2 text-xs text-slate-700 hover:bg-slate-50"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    复制
                  </button>
                </div>
              </div>
              <DetailRow label="IP 地址" value={safeText(selectedLog.ip_address)} />
              <DetailRow label="User-Agent" value={safeText(selectedLog.user_agent)} />
              <DetailRow label="错误代码" value={safeText(selectedLog.error_code)} />
              <DetailRow label="错误信息" value={safeText(selectedLog.error_message)} />
              <DetailRow label="创建时间" value={formatDate(selectedLog.created_at)} />

              <JsonSection title="修改前摘要" value={selectedLog.before_summary} />
              <JsonSection title="修改后摘要" value={selectedLog.after_summary} />
              <JsonSection title="扩展信息" value={selectedLog.metadata} />
            </div>
        </AdminDetailDrawer>
      ) : null}
    </AdminPageShell>
  );
}

function hasAuditFilters(query: string) {
  const params = new URLSearchParams(query);
  return ["adminEmail", "module", "action", "result", "targetId", "requestId", "startAt", "endAt"].some((key) => params.has(key));
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-100 p-3">
      <div className="mb-1 text-xs text-slate-500">{label}</div>
      <div className="break-words text-slate-800">{value}</div>
    </div>
  );
}

function JsonSection({ title, value }: { title: string; value: unknown }) {
  return (
    <div className="rounded-lg border border-slate-100 p-3">
      <div className="mb-2 text-xs text-slate-500">{title}</div>
      <JsonBlock value={value} />
    </div>
  );
}
