"use client";
import { businessTypeLabel, directionLabel, statusLabel, detailLabel } from '@/lib/admin/display-labels';

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Copy, CreditCard, RefreshCw, ScrollText, ShieldAlert, ShoppingBag, WalletCards } from "lucide-react";

import AdminEmptyState from "@/components/admin/AdminEmptyState";
import AdminErrorState from "@/components/admin/AdminErrorState";
import AdminPageShell from "@/components/admin/AdminPageShell";
import AdminTableSkeleton from "@/components/admin/AdminTableSkeleton";
import { Button } from "@/components/ui/button";
import { AdminDetailBackLink, AdminRelatedLink, AdminTimeline } from "@/components/admin/v2/AdminDetail";
import { AdminInfoGrid, AdminInfoItem } from "@/components/admin/v2/AdminInfoGrid";
import AdminReadOnlyBadge from "@/components/admin/v2/AdminReadOnlyBadge";
import AdminSection from "@/components/admin/v2/AdminSection";
import AdminStatusBadge, { type AdminStatusTone } from "@/components/admin/v2/AdminStatusBadge";
import v2Styles from "@/components/admin/v2/AdminV2.module.css";
import { copyAdminText } from "@/lib/admin/clipboard";
import { cn } from "@/lib/utils";

type Row = Record<string, unknown>;
type UserDetail = {
  profile: {
    id: string;
    email: string | null;
    isGuest?: boolean;
    displayName: string | null;
    role: string;
    accountStatus: string;
    riskStatus: string;
    statusReason: string | null;
    riskReason: string | null;
    balance: number;
    createdAt: string | null;
    updatedAt: string | null;
    lastLoginAt: string | null;
  };
  summary: {
    balance: number;
    totalRecharge: number;
    totalSpend: number;
    orderCount?: number;
    paidOrderCount?: number;
    rechargeCount?: number;
    riskEventCount?: number;
  };
  orders: Row[];
  recharges: Row[];
  balanceTransactions: Row[];
  deliveries: Row[];
  statusHistory: Row[];
  riskRecords: Row[];
  riskEvents: Row[];
  auditLogs: Row[];
  errors?: Record<string, string>;
  schemaReady?: boolean;
};

const ACCOUNT_LABELS: Record<string, string> = { active: "正常", restricted: "受限", suspended: "暂停", disabled: "禁用" };
const RISK_LABELS: Record<string, string> = { normal: "正常", watch: "关注", high_risk: "高风险", blocked: "拦截" };
const RISK_LEVEL_LABELS: Record<string, string> = { low: "低风险", medium: "中风险", high: "高风险", critical: "极高风险" };
const RISK_RULE_LABELS: Record<string, string> = {
  PAYMENT_SESSION_BURST: "频繁创建支付会话",
  ORDER_UNPAID_BURST: "短时间大量未支付订单",
  ORDER_SKU_REPEATED_RESERVATION: "同规格重复下单预留",
  ACCOUNT_RECENTLY_CREATED_HIGH_VALUE: "新注册账号高额下单",
  RECHARGE_BURST: "短时间频繁充值",
  IP_MULTI_ACCOUNT_BURST: "同 IP 多账号高频交易",
  AML_AMOUNT_THRESHOLD: "短期交易额触发风控阈值",
};

export default function AdminUserDetailPage() {
  const { userId } = useParams<{ userId: string }>();
  const [detail, setDetail] = useState<UserDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/users/${userId}`, { cache: "no-store" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "用户详情加载失败。");
      setDetail(payload as UserDetail);
    } catch (loadError) {
      setDetail(null);
      setError(loadError instanceof Error ? loadError.message : "用户详情加载失败。");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const profile = detail?.profile;
  const searchKey = profile?.email || userId;
  const relatedSearch = encodeURIComponent(searchKey);
  const roleDisplay = profile?.isGuest
    ? "游客（免登录下单）"
    : profile?.role === "admin"
      ? "管理员"
      : detailLabel(profile?.role);

  const orderCount = detail?.summary.orderCount ?? detail?.orders.length ?? 0;
  const paidOrderCount = detail?.summary.paidOrderCount ?? 0;
  const rechargeCount = detail?.summary.rechargeCount ?? detail?.recharges.length ?? 0;
  const riskEventCount = detail?.summary.riskEventCount ?? detail?.riskEvents.length ?? 0;

  return (
    <AdminPageShell
      title="用户详情"
      description="查看用户联系邮箱、消费与余额汇总、关联业务直达及风控/审计记录。"
      actions={(
        <>
          <AdminReadOnlyBadge />
          <Button className={v2Styles.control} variant="outline" onClick={() => void loadDetail()} disabled={loading}>
            <RefreshCw className={cn("mr-2 h-4 w-4", loading && "animate-spin")} />
            {loading ? "刷新中..." : "刷新"}
          </Button>
        </>
      )}
    >
      <div className="mb-3 shrink-0">
        <AdminDetailBackLink href="/admin/users">返回用户管理</AdminDetailBackLink>
      </div>
      <div className="min-h-0 flex-1 overflow-auto pb-4">
        {error ? (
          <AdminErrorState title="用户详情加载失败" description={error} onRetry={() => void loadDetail()} />
        ) : loading && !detail ? (
          <AdminTableSkeleton rows={10} />
        ) : detail && profile ? (
          <div className="space-y-4">
            {detail.schemaReady === false ? (
              <Notice>用户管理兼容合同尚未完全就绪；部分状态只能按安全兼容字段展示。</Notice>
            ) : null}
            {detail.errors && Object.keys(detail.errors).length ? (
              <Notice>部分关联数据读取失败：{Object.values(detail.errors).join("、")}</Notice>
            ) : null}

            <AdminSection
              title={profile.email || (profile.isGuest ? "游客用户（未留邮箱）" : "未绑定邮箱用户")}
              description={`用户 ID：${profile.id}`}
              action={(
                <div className="flex flex-wrap items-center gap-2">
                  <AdminStatusBadge tone={profile.isGuest ? "neutral" : profile.role === "admin" ? "info" : "info"}>
                    {profile.isGuest ? "游客" : profile.role === "admin" ? "管理员" : "注册用户"}
                  </AdminStatusBadge>
                  <AdminStatusBadge tone={accountTone(profile.accountStatus)}>
                    账户：{ACCOUNT_LABELS[profile.accountStatus] ?? profile.accountStatus}
                  </AdminStatusBadge>
                  <AdminStatusBadge tone={riskTone(profile.riskStatus)}>
                    风控：{RISK_LABELS[profile.riskStatus] ?? profile.riskStatus}
                  </AdminStatusBadge>
                </div>
              )}
            >
              <AdminInfoGrid columns={3}>
                <AdminInfoItem label="累计消费" value={money(detail.summary.totalSpend)} className="font-semibold text-slate-950 tabular-nums" />
                <AdminInfoItem label="当前余额" value={money(detail.summary.balance)} className="tabular-nums" />
                <AdminInfoItem label="累计充值" value={money(detail.summary.totalRecharge)} className="tabular-nums" />
              </AdminInfoGrid>
            </AdminSection>

            <div className="min-w-0 space-y-4">
              <div className="min-w-0 space-y-4">
                <AdminSection title="基本资料" description="用户联系信息与注册时间">
                  <AdminInfoGrid columns={3}>
                    <AdminInfoItem
                      label="联系邮箱"
                      value={
                        profile.email ? (
                          <span className="inline-flex items-center gap-1.5">
                            <span>{profile.email}</span>
                            <button
                              type="button"
                              onClick={() => void copyAdminText(profile.email, "联系邮箱")}
                              title="复制邮箱"
                              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                          </span>
                        ) : "—"
                      }
                    />
                    <AdminInfoItem label="身份类型" value={roleDisplay} />
                    <AdminInfoItem label="注册 / 首次下单时间" value={formatDate(profile.createdAt)} />
                    <AdminInfoItem
                      label="用户 ID"
                      value={
                        <span className="inline-flex items-center gap-1.5 font-mono text-xs">
                          <span>{profile.id}</span>
                          <button
                            type="button"
                            onClick={() => void copyAdminText(profile.id, "用户 ID")}
                            title="复制用户 ID"
                            className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        </span>
                      }
                    />
                    <AdminInfoItem label="资料更新时间" value={formatDate(profile.updatedAt)} />
                    {profile.displayName ? <AdminInfoItem label="备注昵称" value={profile.displayName} /> : <AdminInfoItem label="订单总数" value={`${orderCount} 笔（已支付 ${paidOrderCount} 笔）`} />}
                  </AdminInfoGrid>
                </AdminSection>

                <AdminSection
                  title="关联业务直达"
                  description={profile.email ? `按联系邮箱 ${profile.email} 一键跳转对应后台队列` : "按用户 ID 跳转对应后台队列"}
                >
                  <div className="divide-y divide-[var(--admin-v2-border)] px-4 pb-1 sm:px-5">
                    <AdminRelatedLink
                      icon={<ShoppingBag className="h-4 w-4" />}
                      label="该用户的订单记录"
                      detail={`共 ${orderCount} 笔订单（已支付 ${paidOrderCount} 笔，累计消费 ${money(detail.summary.totalSpend)}）`}
                      href={`/admin/orders?search=${relatedSearch}`}
                    />
                    <AdminRelatedLink
                      icon={<CreditCard className="h-4 w-4" />}
                      label="该用户的支付流水"
                      detail={profile.email ? `在支付管理中筛选 ${profile.email} 的全部支付与异常单` : "在支付管理中查看该用户支付记录"}
                      href={`/admin/payments?search=${relatedSearch}`}
                    />
                    <AdminRelatedLink
                      icon={<WalletCards className="h-4 w-4" />}
                      label="该用户的充值记录"
                      detail={`共 ${rechargeCount} 笔充值（累计入账 ${money(detail.summary.totalRecharge)}）`}
                      href={`/admin/recharges?search=${relatedSearch}`}
                    />
                    <AdminRelatedLink
                      icon={<ShieldAlert className="h-4 w-4" />}
                      label="该用户的风控事件"
                      detail={`共 ${riskEventCount} 条风控记录（当前风控状态：${RISK_LABELS[profile.riskStatus] ?? profile.riskStatus}）`}
                      href={`/admin/risk?search=${encodeURIComponent(userId)}`}
                    />
                  </div>
                </AdminSection>

                <AdminSection title="最近订单" description="最近 50 笔以内 · 点击订单管理可查看详情">
                  <RecordList
                    rows={detail.orders}
                    columns={[
                      ["orderNo", "订单编号"],
                      ["status", "订单状态"],
                      ["paymentStatus", "支付状态"],
                      ["totalAmount", "订单金额"],
                      ["createdAt", "下单时间"],
                    ]}
                    moneyKeys={["totalAmount"]}
                  />
                </AdminSection>

                <AdminSection title="最近风险事件" description="最近 50 条以内风控触发记录">
                  <RecordList
                    rows={detail.riskEvents}
                    columns={[
                      ["ruleCode", "触发规则"],
                      ["riskLevel", "风险等级"],
                      ["riskScore", "风险分"],
                      ["businessType", "所属业务"],
                      ["summary", "触发说明"],
                      ["status", "处理状态"],
                      ["lastSeenAt", "最后发现"],
                    ]}
                    detailBase="/admin/risk"
                  />
                </AdminSection>

                <AdminSection title="最近充值" description="最近 50 笔以内充值记录">
                  <RecordList
                    rows={detail.recharges}
                    columns={[
                      ["rechargeNo", "充值单号"],
                      ["channelName", "渠道"],
                      ["amount", "申请金额"],
                      ["creditedAmount", "入账金额"],
                      ["status", "状态"],
                      ["createdAt", "创建时间"],
                    ]}
                    moneyKeys={["amount", "creditedAmount"]}
                  />
                </AdminSection>

                <AdminSection title="最近交付" description="最近 50 条以内交付记录">
                  <RecordList
                    rows={detail.deliveries}
                    columns={[
                      ["id", "交付记录 ID"],
                      ["deliveryType", "交付方式"],
                      ["deliveryStatus", "交付状态"],
                      ["deliveredAt", "交付时间"],
                      ["createdAt", "创建时间"],
                    ]}
                  />
                </AdminSection>

                <AdminSection title="余额流水" description="最近 50 条以内余额变动流水">
                  <RecordList
                    rows={detail.balanceTransactions}
                    columns={[
                      ["transactionNo", "流水号"],
                      ["businessType", "业务"],
                      ["direction", "方向"],
                      ["amount", "金额"],
                      ["balanceBefore", "变更前"],
                      ["balanceAfter", "变更后"],
                      ["status", "状态"],
                      ["createdAt", "时间"],
                    ]}
                    moneyKeys={["amount", "balanceBefore", "balanceAfter"]}
                  />
                </AdminSection>

                <AdminSection
                  title="后台审计历史"
                  description="严格限定当前用户目标 · 最近 30 条"
                  action={
                    <Link
                      href={`/admin/audit-logs?targetId=${encodeURIComponent(userId)}`}
                      className="text-sm font-medium text-[var(--admin-v2-primary)] hover:underline"
                    >
                      查看全部
                    </Link>
                  }
                >
                  <RecordList
                    rows={detail.auditLogs}
                    columns={[
                      ["admin_email", "管理员"],
                      ["action", "操作"],
                      ["result", "结果"],
                      ["request_id", "请求编号"],
                      ["created_at", "时间"],
                    ]}
                    icon={<ScrollText className="h-5 w-5" />}
                  />
                </AdminSection>
              </div>

              <aside className="grid min-w-0 gap-4 xl:grid-cols-3">
                <AdminSection title="账户统计" description="已合并同邮箱游客与正式账号数据">
                  <AdminInfoGrid>
                    <AdminInfoItem label="累计消费" value={money(detail.summary.totalSpend)} className="font-semibold tabular-nums" />
                    <AdminInfoItem label="累计充值" value={money(detail.summary.totalRecharge)} className="tabular-nums" />
                    <AdminInfoItem label="当前余额" value={money(detail.summary.balance)} className="tabular-nums" />
                    <AdminInfoItem
                      label="账户 / 风控状态"
                      value={`${ACCOUNT_LABELS[profile.accountStatus] ?? profile.accountStatus} / ${RISK_LABELS[profile.riskStatus] ?? profile.riskStatus}`}
                    />
                  </AdminInfoGrid>
                </AdminSection>
                <AdminSection title="账户状态时间线" description="最近状态变更">
                  <AdminTimeline
                    items={detail.statusHistory.map((row, index) => ({
                      id: String(row.id ?? index),
                      title: `${statusLabel(row.old_status)} → ${statusLabel(row.new_status)}`,
                      time: formatDate(typeof row.created_at === "string" ? row.created_at : null),
                      actor: safeText(row.admin_email),
                      message: safeText(row.reason),
                    }))}
                    empty={<AdminEmptyState title="暂无状态变更记录" className="min-h-[140px]" />}
                  />
                </AdminSection>
                <AdminSection title="风险状态时间线" description="最近风险标记变更">
                  <AdminTimeline
                    items={detail.riskRecords.map((row, index) => ({
                      id: String(row.id ?? index),
                      title: `${statusLabel(row.old_risk_status)} → ${statusLabel(row.new_risk_status)}`,
                      time: formatDate(typeof row.created_at === "string" ? row.created_at : null),
                      actor: safeText(row.admin_email),
                      message: safeText(row.reason),
                    }))}
                    empty={<AdminEmptyState title="暂无风险标记记录" className="min-h-[140px]" />}
                  />
                </AdminSection>
              </aside>
            </div>
          </div>
        ) : (
          <AdminEmptyState title="用户不存在" />
        )}
      </div>
    </AdminPageShell>
  );
}

function RecordList({ rows, columns, moneyKeys = [], detailBase, icon }: { rows: Row[]; columns: [string, string][]; moneyKeys?: string[]; detailBase?: string; icon?: React.ReactNode }) {
  if (!rows.length) return <AdminEmptyState icon={icon} title="暂无记录" className="min-h-[160px]" />;
  return (
    <div className="px-4 pb-4 sm:px-5 sm:pb-5">
      <div className={cn(v2Styles.tableSurface, "w-full")}>
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-[var(--admin-v2-surface-muted)] text-left text-xs text-[var(--admin-v2-text-muted)]">
            <tr>
              {columns.map(([, label]) => (
                <th key={label} className="h-9 whitespace-nowrap px-3 font-medium">
                  {label}
                </th>
              ))}
              {detailBase ? <th className="h-9 px-3 font-medium">操作</th> : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--admin-v2-border)]">
            {rows.map((row, index) => (
              <tr key={String(row.id ?? index)} className="hover:bg-[var(--admin-v2-surface-muted)]">
                {columns.map(([key]) => (
                  <td
                    key={key}
                    className={cn(
                      "max-w-[320px] whitespace-normal px-3 py-2 text-xs [overflow-wrap:anywhere]",
                      /(?:id|no|request)/i.test(key) && "font-mono"
                    )}
                    title={safeText(row[key])}
                  >
                    {renderValue(key, row[key], moneyKeys)}
                  </td>
                ))}
                {detailBase ? (
                  <td className="px-3 py-2">
                    <Link
                      href={`${detailBase}/${String(row.id)}`}
                      className="inline-flex min-h-11 items-center text-xs font-medium text-[var(--admin-v2-primary)] hover:underline sm:min-h-0"
                    >
                      查看
                    </Link>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-800">{children}</div>;
}

function renderValue(key: string, value: unknown, moneyKeys: string[]) {
  if (moneyKeys.includes(key)) return money(value);
  if (/(?:At|_at)$/.test(key)) return formatDate(typeof value === "string" ? value : null);
  if (key === "ruleCode") return RISK_RULE_LABELS[String(value ?? "")] ?? safeText(value);
  if (key === "riskLevel") return RISK_LEVEL_LABELS[String(value ?? "").toLowerCase()] ?? safeText(value);
  if (key === "businessType") return businessTypeLabel(value);
  if (key === "direction") return directionLabel(value);
  if (key === "deliveryType") return statusLabel(value);
  if (/status$/i.test(key)) return statusLabel(value);
  return safeText(value);
}

function safeText(value: unknown) {
  if (value === null || value === undefined || value === "") return "—";
  return typeof value === "string" ? value : String(value);
}

function money(value: unknown) {
  const parsed = Number(value);
  return `¥${Number.isFinite(parsed) ? parsed.toFixed(2) : "0.00"}`;
}

function formatDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });
}

function accountTone(status: string): AdminStatusTone {
  if (status === "active") return "success";
  if (status === "restricted") return "warning";
  if (status === "suspended" || status === "disabled") return "danger";
  return "neutral";
}

function riskTone(status: string): AdminStatusTone {
  if (status === "normal") return "success";
  if (status === "watch") return "warning";
  if (status === "high_risk" || status === "blocked") return "danger";
  return "neutral";
}
