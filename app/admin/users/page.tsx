"use client";
import { statusLabel as adminUnknownStatusLabel } from '@/lib/admin/display-labels';


import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Copy, Eye, RefreshCw, Search, X } from "lucide-react";
import { copyAdminText } from "@/lib/admin/clipboard";

import AdminEmptyState from "@/components/admin/AdminEmptyState";
import AdminErrorState from "@/components/admin/AdminErrorState";
import AdminPageShell from "@/components/admin/AdminPageShell";
import AdminTableSkeleton from "@/components/admin/AdminTableSkeleton";
import AdminDateRangePicker from "@/components/admin/v2/AdminDateRangePicker";
import {
  AdminFilterBar,
  AdminListPagination,
  AdminListStat,
  AdminListStats,
  AdminListSurface,
  AdminTableViewport,
  adminListControlClass,
  adminListRowClass,
  adminListTableHeadClass,
} from "@/components/admin/v2/AdminList";
import glass from "@/components/admin/v2/AdminPremiumGlass.module.css";
import AdminStatusBadge, { type AdminStatusTone } from "@/components/admin/v2/AdminStatusBadge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;
const ACCOUNT_LABELS: Record<string, string> = { active: "正常", restricted: "受限", suspended: "暂停", disabled: "禁用" };
const RISK_LABELS: Record<string, string> = { normal: "正常", watch: "关注", high_risk: "高风险", blocked: "拦截" };
const ROLE_LABELS: Record<string, string> = { user: "注册用户", admin: "管理员" };
const SPEND_RANGE_LABELS: Record<string, string> = {
  positive: "有消费 (>¥0)",
  gte_50: "消费 ≥ ¥50",
  gte_200: "消费 ≥ ¥200",
  gte_500: "消费 ≥ ¥500",
  zero: "无消费 (¥0)",
};
const BALANCE_RANGE_LABELS: Record<string, string> = {
  positive: "有余额 (>¥0)",
  gte_50: "余额 ≥ ¥50",
  gte_200: "余额 ≥ ¥200",
  gte_500: "余额 ≥ ¥500",
  zero: "零余额 (¥0)",
};
const SORT_VALUES = new Set(["newest", "oldest", "spend_desc", "spend_asc", "balance_desc", "balance_asc"]);

type AdminUserRow = {
  id: string; email: string | null; displayName: string | null; role: string; isGuest?: boolean; mergedGuestIds?: string[];
  unmergedGuestBalance?: number;
  accountStatus: string; riskStatus: string; balance: number;
  totalSpend?: number; paidOrderCount?: number;
  createdAt: string | null; updatedAt: string | null;
  lastLoginAt: string | null; statusReason: string | null; riskReason: string | null;
  paymentRiskOverride?: {
    bypassNewAccountRisk?: boolean;
    blockFiatRecharge?: boolean;
    blockFiatOrder?: boolean;
    customSingleLimitCny?: number | null;
  } | null;
};
type UserListResponse = { users?: AdminUserRow[]; count?: number; warnings?: string[]; schemaReady?: boolean; errors?: Record<string, string>; error?: string };

function useDebouncedValue(value: string, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => { const timer = window.setTimeout(() => setDebounced(value), delay); return () => window.clearTimeout(timer); }, [delay, value]);
  return debounced;
}

export default function AdminUsersPage() {
  const router = useRouter();
  const pathname = usePathname();
  const initial = useSearchParams();
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [schemaReady, setSchemaReady] = useState(true);
  const [partialErrors, setPartialErrors] = useState<Record<string, string>>({});
  const [warnings, setWarnings] = useState<string[]>([]);
  const [search, setSearch] = useState(initial.get("search") ?? "");
  const [status, setStatus] = useState(normalizeFilter(initial.get("status"), ACCOUNT_LABELS));
  const [role, setRole] = useState(normalizeFilter(initial.get("role"), ROLE_LABELS));
  const [risk, setRisk] = useState(normalizeFilter(initial.get("risk"), RISK_LABELS));
  const [spendRange, setSpendRange] = useState(normalizeFilter(initial.get("spendRange"), SPEND_RANGE_LABELS));
  const [balanceRange, setBalanceRange] = useState(normalizeFilter(initial.get("balanceRange"), BALANCE_RANGE_LABELS));
  const [registeredFrom, setRegisteredFrom] = useState(initial.get("registeredFrom") ?? "");
  const [registeredTo, setRegisteredTo] = useState(initial.get("registeredTo") ?? "");
  const [sort, setSort] = useState(SORT_VALUES.has(initial.get("sort") ?? "") ? initial.get("sort")! : "newest");
  const [page, setPage] = useState(Math.max(Number(initial.get("page") ?? 1) || 1, 1));
  const [debouncedSearch, setDebouncedSearch] = useState(search);
  const lastSearchParamsRef = useRef<string>(initial.toString());

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const queryString = useMemo(() => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE), sort });
    if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());
    if (status !== "all") params.set("status", status);
    if (role !== "all") params.set("role", role);
    if (risk !== "all") params.set("risk", risk);
    if (spendRange !== "all") params.set("spendRange", spendRange);
    if (balanceRange !== "all") params.set("balanceRange", balanceRange);
    if (registeredFrom) params.set("registeredFrom", registeredFrom);
    if (registeredTo) params.set("registeredTo", registeredTo);
    return params.toString();
  }, [balanceRange, debouncedSearch, page, registeredFrom, registeredTo, risk, role, sort, spendRange, status]);

  const usersAbortRef = useRef<AbortController | null>(null);
  const usersReqSeqRef = useRef(0);

  const loadUsers = useCallback(async () => {
    usersAbortRef.current?.abort();
    const controller = new AbortController();
    usersAbortRef.current = controller;
    const seq = ++usersReqSeqRef.current;
    setLoading(true); setError("");
    try {
      const response = await fetch(`/api/admin/users?${queryString}`, { cache: "no-store", signal: controller.signal });
      const payload = (await response.json().catch(() => ({}))) as UserListResponse;
      if (seq !== usersReqSeqRef.current || controller.signal.aborted) return;
      if (!response.ok) throw new Error(payload.error || "用户列表加载失败。");
      setUsers(payload.users ?? []); setCount(payload.count ?? 0);
      setWarnings(Array.isArray(payload.warnings) ? payload.warnings : []);
      setSchemaReady(payload.schemaReady !== false); setPartialErrors(payload.errors ?? {});
    } catch (loadError) {
      if (controller.signal.aborted || seq !== usersReqSeqRef.current) return;
      setUsers([]); setCount(0); setError(loadError instanceof Error ? loadError.message : "用户列表加载失败。");
    } finally {
      if (seq === usersReqSeqRef.current && !controller.signal.aborted) setLoading(false);
    }
  }, [queryString]);

  useEffect(() => {
    if (lastSearchParamsRef.current !== queryString) {
      lastSearchParamsRef.current = queryString;
      router.replace(`${pathname}?${queryString}`, { scroll: false });
    }
    void loadUsers();
  }, [loadUsers, pathname, queryString, router]);

  useEffect(() => {
    const currentUrlQuery = initial.toString();
    if (currentUrlQuery === lastSearchParamsRef.current) return;
    lastSearchParamsRef.current = currentUrlQuery;
    const nextSearch = initial.get("search") ?? "";
    setSearch(nextSearch);
    setDebouncedSearch(nextSearch);
    setStatus(normalizeFilter(initial.get("status"), ACCOUNT_LABELS));
    setRole(normalizeFilter(initial.get("role"), ROLE_LABELS));
    setRisk(normalizeFilter(initial.get("risk"), RISK_LABELS));
    setSpendRange(normalizeFilter(initial.get("spendRange"), SPEND_RANGE_LABELS));
    setBalanceRange(normalizeFilter(initial.get("balanceRange"), BALANCE_RANGE_LABELS));
    setRegisteredFrom(initial.get("registeredFrom") ?? "");
    setRegisteredTo(initial.get("registeredTo") ?? "");
    setSort(SORT_VALUES.has(initial.get("sort") ?? "") ? initial.get("sort")! : "newest");
    setPage(Math.max(Number(initial.get("page") ?? 1) || 1, 1));
  }, [initial]);
  useEffect(() => { setPage(1); }, [balanceRange, debouncedSearch, registeredFrom, registeredTo, risk, role, sort, spendRange, status]);

  const totalPages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const hasFilters = Boolean(debouncedSearch || status !== "all" || role !== "all" || risk !== "all" || spendRange !== "all" || balanceRange !== "all" || registeredFrom || registeredTo || sort !== "newest");
  const pageSummary = useMemo(
    () => ({
      active: users.filter((user) => user.accountStatus === "active").length,
      risk: users.filter((user) => user.riskStatus !== "normal").length,
      balance: users.reduce((sum, user) => sum + Number(user.balance || 0), 0),
      spend: users.reduce((sum, user) => sum + Number(user.totalSpend || 0), 0),
    }),
    [users]
  );
  const resetFilters = () => { setSearch(""); setStatus("all"); setRole("all"); setRisk("all"); setSpendRange("all"); setBalanceRange("all"); setRegisteredFrom(""); setRegisteredTo(""); setSort("newest"); setPage(1); };

  return (
    <AdminPageShell
      variant="v2"
      title="用户管理"
      description="查询用户资料、消费汇总，管理账户充值与支付风控策略及后台审计历史。"
      actions={(
        <div className="flex flex-wrap items-center gap-2">
          <div className={cn(glass.liquidPillGroup, "inline-flex rounded-xl p-1 text-xs")}>
            <span className={cn(glass.liquidPill, glass.liquidPillActive, "rounded-lg px-2.5 py-1 font-medium")}>用户列表</span>
            <Link href="/admin/privacy-requests" className={cn(glass.liquidPill, "rounded-lg px-2.5 py-1 font-medium")}>
              隐私请求
            </Link>
          </div>
          <Button className="h-11 sm:h-9" variant="outline" onClick={() => void loadUsers()} disabled={loading}>
            <RefreshCw className={cn("mr-2 h-4 w-4", loading && "animate-spin")} />
            {loading ? "刷新中..." : "刷新"}
          </Button>
        </div>
      )}
    >
      <AdminListStats className={cn(glass.liquidCard, "rounded-2xl")}>
        <AdminListStat label="匹配账号（归组前）" value={count} />
        <AdminListStat label="本页累计消费" value={money(pageSummary.spend)} />
        <AdminListStat label="本页余额合计" value={money(pageSummary.balance)} />
        <AdminListStat label="本页风险账户" value={pageSummary.risk} tone={pageSummary.risk ? "warning" : "neutral"} />
      </AdminListStats>
      {!schemaReady ? <Notice>用户管理关键字段或 数据库事务处理 兼容合同尚未就绪；当前仅显示可以安全读取的资料。</Notice> : null}
      {Object.keys(partialErrors).length ? <Notice>部分用户管理能力检查失败：{Object.values(partialErrors).join("、")}</Notice> : null}
      {warnings.length ? <Notice>{warnings.join(" ")}</Notice> : null}

      <AdminListSurface className={cn(glass.liquidTableShell, "rounded-2xl")}>
        <AdminFilterBar
          className="sm:grid-cols-2 lg:grid-cols-4 xl:flex xl:flex-wrap xl:items-center"
          primary={<>
            <label className="relative sm:col-span-2 lg:col-span-2 xl:min-w-[220px] xl:flex-1">
              <span className="sr-only">搜索用户</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜索用户邮箱或 ID" className={cn(adminListControlClass, "w-full pl-9 pr-8")} />
              {search ? (
                <button
                  type="button"
                  aria-label="清空搜索"
                  onClick={() => setSearch("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </label>
            <Select label="账户状态" value={status} onChange={setStatus} className="xl:w-[118px] xl:shrink-0"><option value="all">全部账户状态</option>{Object.entries(ACCOUNT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select>
            <Select label="角色" value={role} onChange={setRole} className="xl:w-[96px] xl:shrink-0"><option value="all">全部角色</option>{Object.entries(ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select>
          </>}
          advanced={<>
            <Select label="风险状态" value={risk} onChange={setRisk} className="xl:w-[118px] xl:shrink-0"><option value="all">全部风险状态</option>{Object.entries(RISK_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select>
            <Select label="累计消费" value={spendRange} onChange={setSpendRange} className="xl:w-[122px] xl:shrink-0"><option value="all">全部消费</option>{Object.entries(SPEND_RANGE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select>
            <Select label="当前余额" value={balanceRange} onChange={setBalanceRange} className="xl:w-[122px] xl:shrink-0"><option value="all">全部余额</option>{Object.entries(BALANCE_RANGE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select>
            <AdminDateRangePicker
              startDate={registeredFrom}
              endDate={registeredTo}
              onChange={({ startDate, endDate }) => {
                setRegisteredFrom(startDate);
                setRegisteredTo(endDate);
              }}
              placeholder="全部注册时间"
              className="h-11 sm:h-9 xl:shrink-0"
            />
            <Select label="排序" value={sort} onChange={setSort} className="xl:w-[128px] xl:shrink-0"><option value="newest">最新注册</option><option value="oldest">最早注册</option><option value="spend_desc">累计消费从高到低</option><option value="spend_asc">累计消费从低到高</option><option value="balance_desc">余额从高到低</option><option value="balance_asc">余额从低到高</option></Select>
            <Button variant="outline" className="h-11 whitespace-nowrap px-3 sm:h-9 xl:shrink-0" onClick={resetFilters}>重置</Button>
          </>}
        />

        <AdminTableViewport>
          {error ? <AdminErrorState title="用户列表加载失败" description={error} onRetry={() => void loadUsers()} /> : loading ? <AdminTableSkeleton rows={10} /> : users.length === 0 ? <AdminEmptyState title={hasFilters ? "没有符合条件的用户" : "暂无用户"} description={hasFilters ? "请调整筛选条件后再试。" : "新用户注册后会显示在这里。"} /> : (
            <table className="w-full min-w-[920px] table-fixed text-sm">
              <colgroup><col className="w-[270px]" /><col className="w-[88px]" /><col className="w-[116px]" /><col className="w-[96px]" /><col className="w-[86px]" /><col className="w-[86px]" /><col className="w-[144px]" /><col className="w-[74px]" /></colgroup>
              <thead className={adminListTableHeadClass}><tr className="border-b">{[
                ["用户邮箱 / 账号", "text-left"], ["身份", "text-center"], ["累计消费", "text-center"], ["当前余额", "text-center"],
                ["账户状态", "text-center"], ["风险状态", "text-center"], ["注册时间", "text-center"],
              ].map(([heading, align]) => <th scope="col" key={heading} className={`h-10 whitespace-nowrap px-2.5 font-medium ${align}`}>{heading}</th>)}<th scope="col" className="sticky right-0 h-10 whitespace-nowrap bg-[var(--admin-v2-surface-muted)] px-2.5 text-center font-medium shadow-[-6px_0_10px_-6px_rgba(0,0,0,0.08)]">操作</th></tr></thead>
              <tbody>{users.map((user) => {
                const spend = Number(user.totalSpend ?? 0);
                const paidCount = Number(user.paidOrderCount ?? 0);
                return (
                <tr key={user.id} className={adminListRowClass}>
                  <td className="px-2.5 py-2">
                    {user.email ? (
                      <div className="flex items-center gap-1">
                        <span className="min-w-0 truncate font-medium text-slate-900" title={user.email}>{user.email}</span>
                        <button type="button" onClick={() => void copyAdminText(user.email, "邮箱")} title="复制邮箱" className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><Copy className="h-3 w-3" /></button>
                      </div>
                    ) : (
                      <div className="truncate font-medium text-slate-500">{user.isGuest ? "游客（无收件邮箱）" : "未绑定邮箱"}</div>
                    )}
                    <div className="mt-0.5 flex items-center gap-1">
                      <span className="min-w-0 truncate font-mono text-[11px] text-slate-400" title={user.id}>ID: {user.id.slice(0, 8)}…</span>
                      <button type="button" onClick={() => void copyAdminText(user.id, "用户 ID")} title="复制完整用户 ID" className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><Copy className="h-3 w-3" /></button>
                      {user.mergedGuestIds?.map((guestId, index) => (
                        <Link key={guestId} href={`/admin/users/${guestId}`} className="shrink-0 text-xs text-blue-600 hover:underline" title="查看同邮箱的游客记录">
                          游客记录{index + 1}
                        </Link>
                      ))}
                      {user.displayName ? <span className="truncate text-[11px] text-slate-400">· {user.displayName}</span> : null}
                    </div>
                  </td>
                  <td className="px-2.5 py-2 text-center">
                    <span className={cn(
                      "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium",
                      user.role === "admin"
                        ? "bg-violet-50 text-violet-700"
                        : user.isGuest
                          ? "bg-slate-100 text-slate-600"
                          : "bg-blue-50 text-blue-700"
                    )}>
                      {user.isGuest ? "游客" : ROLE_LABELS[user.role] ?? user.role}
                    </span>
                  </td>
                  <td className="px-2.5 py-2 text-center tabular-nums">
                    {paidCount > 0 && user.email ? (
                      <Link
                        href={`/admin/orders?search=${encodeURIComponent(user.email)}`}
                        className="group inline-flex flex-col items-center hover:text-orange-700"
                        title="在订单管理中查看该用户订单"
                      >
                        <div className={cn("font-semibold group-hover:underline", spend > 0 ? "text-slate-950" : "text-slate-400")}>{money(spend)}</div>
                        <div className="text-[11px] text-orange-600/80">{paidCount} 笔已付</div>
                      </Link>
                    ) : (
                      <>
                        <div className={cn("font-semibold", spend > 0 ? "text-slate-950" : "text-slate-400")}>{money(spend)}</div>
                        {paidCount > 0 ? <div className="text-[11px] text-slate-400">{paidCount} 笔已付</div> : null}
                      </>
                    )}
                  </td>
                  <td className="px-2.5 py-2 text-center tabular-nums">
                    <div className="font-semibold">{money(user.balance)}</div>
                    {Number(user.unmergedGuestBalance ?? 0) > 0 ? (
                      <div className="mt-0.5 whitespace-nowrap rounded bg-amber-50 px-1 py-0.5 text-[10px] font-medium text-amber-700 ring-1 ring-amber-200/80" title="同邮箱未合并游客名下另有独立余额，未计入主号真实余额">
                        另含游客 {money(Number(user.unmergedGuestBalance ?? 0))}
                      </div>
                    ) : null}
                  </td>
                  <td className="px-2.5 py-2 text-center"><StatusBadge value={user.accountStatus} labels={ACCOUNT_LABELS} kind="account" /></td>
                  <td className="px-2.5 py-2 text-center">
                    <div className="flex flex-col items-center gap-1">
                      <StatusBadge value={user.riskStatus} labels={RISK_LABELS} kind="risk" />
                      {user.paymentRiskOverride ? (
                        <div className="flex flex-wrap justify-center gap-1">
                          {user.paymentRiskOverride.blockFiatRecharge ? (
                            <span className="rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-medium text-red-700 ring-1 ring-red-200/80">禁法币充</span>
                          ) : null}
                          {user.paymentRiskOverride.blockFiatOrder ? (
                            <span className="rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-medium text-red-700 ring-1 ring-red-200/80">禁法币购</span>
                          ) : null}
                          {user.paymentRiskOverride.bypassNewAccountRisk ? (
                            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 ring-1 ring-emerald-200/80">信任放行</span>
                          ) : null}
                          {typeof user.paymentRiskOverride.customSingleLimitCny === "number" ? (
                            <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700 ring-1 ring-blue-200/80">
                              限¥{user.paymentRiskOverride.customSingleLimitCny}
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-2 text-center text-xs tabular-nums text-slate-500">{formatDate(user.createdAt)}</td>
                  <td className="sticky right-0 bg-white px-2.5 py-2 text-center whitespace-nowrap shadow-[-6px_0_10px_-6px_rgba(0,0,0,0.08)]"><Button asChild variant="ghost" size="sm" className="min-h-11 sm:min-h-9"><Link href={`/admin/users/${user.id}`}><Eye className="mr-1 h-4 w-4" />查看</Link></Button></td>
                </tr>
                );
              })}</tbody>
            </table>
          )}
        </AdminTableViewport>
        <AdminListPagination summary={`共 ${count} 个账号 · 同邮箱归组显示`} page={page} totalPages={totalPages} loading={loading} onPrevious={() => setPage((value) => Math.max(1, value - 1))} onNext={() => setPage((value) => Math.min(totalPages, value + 1))} />
      </AdminListSurface>
    </AdminPageShell>
  );
}

function Select({ children, label, value, onChange, className }: { children: React.ReactNode; label: string; value: string; onChange: (value: string) => void; className?: string }) { return <select aria-label={label} className={cn(adminListControlClass, "px-2.5", className)} value={value} onChange={(event) => onChange(event.target.value)}>{children}</select>; }
function Notice({ children }: { children: React.ReactNode }) { return <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{children}</div>; }
function StatusBadge({ value, labels, kind }: { value: string; labels: Record<string, string>; kind: "account" | "risk" }) { const good = kind === "account" ? value === "active" : value === "normal"; const warn = kind === "account" ? value === "restricted" : value === "watch"; const tone: AdminStatusTone = good ? "success" : warn ? "warning" : "danger"; return <AdminStatusBadge tone={tone}>{labels[value] ?? adminUnknownStatusLabel(value)}</AdminStatusBadge>; }
function money(value: unknown) { const parsed = Number(value); return `¥${Number.isFinite(parsed) ? parsed.toFixed(2) : "0.00"}`; }
function formatDate(value: string | null) { if (!value) return "—"; const date = new Date(value); return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false }); }
function normalizeFilter(value: string | null, labels: Record<string, string>) { return value && Object.hasOwn(labels, value) ? value : "all"; }
