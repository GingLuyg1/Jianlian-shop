"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Activity, AlertTriangle, ClipboardList, MailWarning, RefreshCw, ScrollText, WalletCards } from "lucide-react";

import AdminEmptyState from "@/components/admin/AdminEmptyState";
import AdminErrorState from "@/components/admin/AdminErrorState";
import AdminPageShell from "@/components/admin/AdminPageShell";
import AdminTableSkeleton from "@/components/admin/AdminTableSkeleton";
import glass from "@/components/admin/v2/AdminPremiumGlass.module.css";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatAdminAuditActor, formatIncidentStatus } from "@/lib/admin/admin-operations-presentation.mjs";
import { detailLabel, statusLabel } from "@/lib/admin/display-labels";
import { cn } from "@/lib/utils";

type StatusPayload = {
  status: "ok" | "warning";
  release: { environment: string; commit_sha: string; application_version: string; build_time: string | null };
  database: { status: "ok" | "warning" };
  errors: { last_24_hours: number; unresolved_critical: number; available: boolean };
  providers: { email: { status: string; provider: string }; payment: { status: string; configured_channels: number } };
  background_jobs: { email_pending_or_failed: number; available: boolean };
  checked_at: string;
};

type PaymentStats = { todayPaymentAmount: number; todayRechargeAmount: number; todaySuccessCount: number; successRate: number; exceptionRecordCount: number };
type ErrorEvent = { id: string; level: string; title: string; route: string | null; request_id: string | null; last_seen_at: string; status: string };
type AuditLog = { id: string; admin_user_id: string | null; admin_email: string | null; action: string; module: string; result: string; request_id: string; created_at: string };
type DashboardData = { status: StatusPayload; payments: PaymentStats | null; orders: { count: number } | null; errors: ErrorEvent[]; audits: AuditLog[]; moduleErrors: Record<string, string> };

async function readJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: "no-store" });
  const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok) throw new Error(body?.error || `${url} 读取失败`);
  if (!body) throw new Error(`${url} 未返回数据`);
  return body;
}

export default function ProductionReadinessClient() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const status = await readJson<StatusPayload>("/api/admin/system/status");
      const [payments, orders, errors, audits] = await Promise.allSettled([
        readJson<PaymentStats>("/api/admin/payment-stats"),
        readJson<{ count: number }>("/api/admin/orders?page=1&pageSize=1&sortBy=created_at&sortDirection=desc"),
        readJson<{ events: ErrorEvent[] }>("/api/admin/system-errors?page=1&pageSize=6"),
        readJson<{ logs: AuditLog[] }>("/api/admin/audit-logs?page=1&pageSize=10"),
      ]);
      const moduleErrors: Record<string, string> = {};
      if (payments.status === "rejected") moduleErrors.payments = getReason(payments.reason, "支付统计读取失败");
      if (orders.status === "rejected") moduleErrors.orders = getReason(orders.reason, "订单统计读取失败");
      if (errors.status === "rejected") moduleErrors.errors = getReason(errors.reason, "异常摘要读取失败");
      if (audits.status === "rejected") moduleErrors.audits = getReason(audits.reason, "操作日志读取失败");
      setData({
        status,
        payments: payments.status === "fulfilled" ? payments.value : null,
        orders: orders.status === "fulfilled" ? orders.value : null,
        errors: errors.status === "fulfilled" ? errors.value.events : [],
        audits: audits.status === "fulfilled" ? audits.value.logs : [],
        moduleErrors,
      });
    } catch (caught) {
      setData(null);
      setError(caught instanceof Error ? caught.message : "生产状态读取失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  return (
    <AdminPageShell
      variant="v2"
      title="生产看板"
      description="汇总应用、数据库、订单、支付、邮件和近期运营事件；所有指标均来自现有只读接口。"
      actions={<Button type="button" variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className={cn("mr-2 h-4 w-4", loading && "animate-spin")} />{loading ? "刷新中..." : "刷新"}</Button>}
    >
      <div className={cn(glass.liquidTableShell, "min-h-0 flex-1 overflow-auto rounded-2xl p-4")}>
        {loading && !data ? <AdminTableSkeleton rows={7} /> : null}
        {error ? <AdminErrorState description={error} onRetry={() => void load()} /> : null}
        {!loading && data ? <Dashboard data={data} /> : null}
      </div>
    </AdminPageShell>
  );
}

function Dashboard({ data }: { data: DashboardData }) {
  const { status, payments, orders, errors, audits, moduleErrors } = data;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <Metric icon={Activity} label="应用状态" value={status.status === "ok" ? "正常" : "需关注"} warning={status.status !== "ok"} detail={`${status.release.environment} · ${status.release.commit_sha || "未知版本"}`} />
        <Metric icon={Activity} label="数据库状态" value={status.database.status === "ok" ? "正常" : "需关注"} warning={status.database.status !== "ok"} detail={`检查于 ${formatDate(status.checked_at)}`} href="/admin/system/database" />
        <Metric icon={ClipboardList} label="订单总量" value={orders ? String(orders.count) : "不可用"} warning={!orders} detail={moduleErrors.orders || "来自订单只读列表"} href="/admin/orders" />
        <Metric icon={AlertTriangle} label="未解决严重异常" value={status.errors.available ? String(status.errors.unresolved_critical) : "不可用"} warning={!status.errors.available || status.errors.unresolved_critical > 0} detail={`近 24 小时 ${status.errors.last_24_hours} 条`} href="/admin/system-errors" />
        <Metric icon={WalletCards} label="今日支付成功" value={payments ? String(payments.todaySuccessCount) : "不可用"} warning={!payments} detail={payments ? `成功率 ${payments.successRate}%` : moduleErrors.payments} href="/admin/payments" />
        <Metric icon={WalletCards} label="异常记录" value={payments ? `${payments.exceptionRecordCount} 条` : "不可用"} warning={!payments || (payments?.exceptionRecordCount ?? 0) > 0} detail={payments ? "全部时间内存在异常标记的支付或充值记录" : moduleErrors.payments} href="/admin/payments" />
        <Metric icon={WalletCards} label="今日支付金额" value={payments ? formatMoney(payments.todayPaymentAmount) : "不可用"} warning={!payments} detail="今日已支付订单到账金额" href="/admin/finance?tab=reports" />
        <Metric icon={WalletCards} label="今日充值到账" value={payments ? formatMoney(payments.todayRechargeAmount) : "不可用"} warning={!payments} detail="今日已完成充值到账金额" href="/admin/recharges" />
        <Metric icon={MailWarning} label="邮件待处理或失败" value={status.background_jobs.available ? String(status.background_jobs.email_pending_or_failed) : "不可用"} warning={!status.background_jobs.available || status.background_jobs.email_pending_or_failed > 0} detail={`${statusLabel(status.providers.email.provider)} · ${statusLabel(status.providers.email.status)}`} href="/admin/notifications/email-deliveries" />
        <Metric icon={WalletCards} label="已配置支付渠道" value={String(status.providers.payment.configured_channels)} warning={status.providers.payment.status !== "configured"} detail={status.providers.payment.status === "configured" ? "已配置" : statusLabel(status.providers.payment.status)} href="/admin/payments" />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="异常事件（人工处理状态）" href="/admin/system-errors" error={moduleErrors.errors} description="未关闭表示事件尚未人工关闭，不代表当前探测仍失败。">
          {errors.length ? errors.map((event) => <Link key={event.id} href={event.request_id ? `/admin/system-errors?requestId=${encodeURIComponent(event.request_id)}` : "/admin/system-errors"} className="block rounded-xl border-b border-slate-200/50 px-2 py-3 transition-colors last:border-0 hover:bg-orange-50/40"><div className="flex items-center justify-between gap-3"><span className="truncate text-sm font-medium text-slate-900">{event.title}</span><Badge variant="outline" className="shrink-0">{formatIncidentStatus(event.status)}</Badge></div><div className="mt-1 truncate text-xs text-slate-500">最后出现：{formatDate(event.last_seen_at)} · {statusLabel(event.level)} · {event.route || "无路由"}</div></Link>) : <AdminEmptyState title="暂无异常记录" description="当前查询未返回系统异常。" className="min-h-[180px]" />}
        </Panel>
        <Panel title="最近后台操作" href="/admin/audit-logs" error={moduleErrors.audits}>
          {audits.length ? audits.map((log) => <Link key={log.id} href={`/admin/audit-logs?requestId=${encodeURIComponent(log.request_id)}`} className="block rounded-xl border-b border-slate-200/50 px-2 py-3 transition-colors last:border-0 hover:bg-orange-50/40"><div className="flex items-center justify-between gap-3"><span className="truncate text-sm font-medium text-slate-900">{detailLabel(log.action)}</span><span className="text-xs text-slate-500">{formatDate(log.created_at)}</span></div><div className="mt-1 truncate text-xs text-slate-500">{formatAdminAuditActor(log)} · {statusLabel(log.module)} · {statusLabel(log.result)}</div></Link>) : <AdminEmptyState icon={<ScrollText className="h-5 w-5" />} title="暂无操作日志" description="当前账号可见范围内没有后台操作记录。" className="min-h-[180px]" />}
        </Panel>
      </div>
    </div>
  );
}

function Metric({ icon: Icon, label, value, detail, warning, href }: { icon: typeof Activity; label: string; value: string; detail?: string; warning?: boolean; href?: string }) {
  const inner = (
    <>
      <div className="flex items-center gap-2 text-xs font-medium text-slate-500"><Icon className="h-4 w-4 text-orange-500/80" />{label}</div>
      <div className={cn("mt-2 text-2xl font-semibold tabular-nums", warning ? "text-amber-700" : "text-slate-950")}>{value}</div>
      <div className="mt-1 truncate text-xs text-slate-500" title={detail}>{detail || "—"}</div>
    </>
  );
  if (href) {
    return (
      <Link href={href} className={cn(glass.liquidCard, glass.liquidCardInteractive, "block rounded-2xl p-4")}>
        {inner}
      </Link>
    );
  }
  return <div className={cn(glass.liquidCard, "rounded-2xl p-4")}>{inner}</div>;
}

function Panel({ title, href, error, description, children }: { title: string; href: string; error?: string; description?: string; children: React.ReactNode }) {
  return <section className={cn(glass.liquidCard, "rounded-2xl p-4")}><div className="mb-2 flex items-center justify-between gap-3"><div><h2 className="font-semibold text-slate-950">{title}</h2>{description ? <p className="mt-1 text-xs text-slate-500">{description}</p> : null}</div><Link href={href} className="shrink-0 text-sm font-medium text-orange-700 hover:underline">查看全部</Link></div>{error ? <AdminErrorState title={`${title}不可用`} description={error} className="min-h-[180px]" /> : children}</section>;
}

function getReason(value: unknown, fallback: string) { return value instanceof Error ? value.message : fallback; }
function formatDate(value: string | null | undefined) { if (!value) return "—"; const date = new Date(value); return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("zh-CN", { hour12: false }); }
function formatMoney(value: number) { return `¥${Number(value || 0).toFixed(2)}`; }
