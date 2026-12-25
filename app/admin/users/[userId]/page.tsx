"use client";
import { businessTypeLabel, directionLabel, statusLabel, detailLabel } from '@/lib/admin/display-labels';

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Copy, CreditCard, GitMerge, RefreshCw, RotateCcw, Save, ScrollText, ShieldAlert, ShieldCheck, ShoppingBag, WalletCards } from "lucide-react";
import { toast } from "sonner";

import AdminEmptyState from "@/components/admin/AdminEmptyState";
import AdminErrorState from "@/components/admin/AdminErrorState";
import AdminPageShell from "@/components/admin/AdminPageShell";
import AdminTableSkeleton from "@/components/admin/AdminTableSkeleton";
import AdminUserGovernanceCard from "@/components/admin/users/AdminUserGovernanceCard";
import { AdminConfirmDialog } from "@/components/admin/v2/AdminConfirmDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdminDetailBackLink, AdminRelatedLink, AdminTimeline } from "@/components/admin/v2/AdminDetail";
import { AdminInfoGrid, AdminInfoItem } from "@/components/admin/v2/AdminInfoGrid";
import AdminSection from "@/components/admin/v2/AdminSection";
import AdminStatusBadge, { type AdminStatusTone } from "@/components/admin/v2/AdminStatusBadge";
import v2Styles from "@/components/admin/v2/AdminV2.module.css";
import { copyAdminText } from "@/lib/admin/clipboard";
import {
  TRUST_ADMIN_CUSTOM_MAX_CNY,
  TRUST_ADMIN_CUSTOM_MIN_CNY,
  TRUST_TIER_PRESET_LIMITS,
} from "@/lib/risk/customer-trust-policy.mjs";
import { cn } from "@/lib/utils";

type Row = Record<string, unknown>;
type PaymentTrustProfile = {
  tierCode: string;
  tierLabel: string;
  singleLimitCny: number;
  hourlyLimitCny: number;
  weeklyLimitCny: number;
  newAccount24hLimitCny: number | null;
  isGuest: boolean;
  isNewAccount: boolean;
  newAccountRestricted: boolean;
  bypassNewAccountRisk: boolean;
  blockFiatRecharge: boolean;
  blockFiatOrder: boolean;
  customSingleLimitCny: number | null;
  qualifyingOrderCount: number;
  cumulativePaidCny: number;
  paidRechargeCount: number;
  paidRechargeCny: number;
  accountAgeHours: number | null;
  riskStatus: string;
  recentRefundCount30d: number;
  recentHighRiskCount7d: number;
  downgradedReason: string | null;
  nextTierHint: string;
  override: {
    bypassNewAccountRisk: boolean;
    blockFiatRecharge: boolean;
    blockFiatOrder: boolean;
    customSingleLimitCny: number | null;
    note: string;
    updatedAt: string | null;
    updatedByEmail: string | null;
    updatedById: string | null;
  };
};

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
  paymentTrustProfile?: PaymentTrustProfile | null;
  mergedUserIds?: string[];
  unmergedGuestBalance?: number;
  unmergedGuests?: Array<{ id: string; balance: number }>;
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
  AML_FIAT_STRUCTURING_BURST: "短时高频法币拆单 / 1小时超限",
  AML_FIAT_NEW_ACCOUNT_DAILY_LIMIT: "新号 24 小时法币累计超限",
  AML_FIAT_WEEKLY_CUMULATIVE_LIMIT: "7 天法币累计金额超限",
  AML_FIAT_SHARED_IP_MULTI_ACCOUNT: "同 IP 24 小时多账号法币支付",
  AML_FIAT_UNPAID_BURST: "短时间频繁拉起未付会话",
  AML_FIAT_GLOBAL_SURGE: "全站法币下单突增限流",
};

export default function AdminUserDetailPage() {
  const { userId } = useParams<{ userId: string }>();
  const [detail, setDetail] = useState<UserDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [bypassNewAccountRisk, setBypassNewAccountRisk] = useState(false);
  const [blockFiatRecharge, setBlockFiatRecharge] = useState(false);
  const [blockFiatOrder, setBlockFiatOrder] = useState(false);
  const [customSingleLimitText, setCustomSingleLimitText] = useState("");
  const [riskPolicyNote, setRiskPolicyNote] = useState("");
  const [savingRiskPolicy, setSavingRiskPolicy] = useState(false);
  const [mergeDialogOpen, setMergeDialogOpen] = useState(false);
  const [mergingGuests, setMergingGuests] = useState(false);
  const [lastMergeSummary, setLastMergeSummary] = useState<string | null>(null);

  const syncRiskPolicyForm = useCallback((trust: PaymentTrustProfile | null | undefined) => {
    const ov = trust?.override;
    setBypassNewAccountRisk(Boolean(ov?.bypassNewAccountRisk));
    setBlockFiatRecharge(Boolean(ov?.blockFiatRecharge));
    setBlockFiatOrder(Boolean(ov?.blockFiatOrder));
    setCustomSingleLimitText(
      typeof ov?.customSingleLimitCny === "number" && Number.isFinite(ov.customSingleLimitCny)
        ? String(ov.customSingleLimitCny)
        : ""
    );
    setRiskPolicyNote(ov?.note ?? "");
  }, []);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/users/${userId}`, { cache: "no-store" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "用户详情加载失败。");
      const nextDetail = payload as UserDetail;
      setDetail(nextDetail);
      syncRiskPolicyForm(nextDetail.paymentTrustProfile);
    } catch (loadError) {
      setDetail(null);
      setError(loadError instanceof Error ? loadError.message : "用户详情加载失败。");
    } finally {
      setLoading(false);
    }
  }, [syncRiskPolicyForm, userId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleSavePaymentRisk = async (resetToDefault = false) => {
    if (savingRiskPolicy) return;
    let parsedCustomLimit: number | null = null;
    if (!resetToDefault && customSingleLimitText.trim()) {
      const num = Number(customSingleLimitText.trim());
      if (!Number.isFinite(num) || num < TRUST_ADMIN_CUSTOM_MIN_CNY || num > TRUST_ADMIN_CUSTOM_MAX_CNY) {
        toast.error(`单笔法币限额需在 ¥${TRUST_ADMIN_CUSTOM_MIN_CNY} 到 ¥${TRUST_ADMIN_CUSTOM_MAX_CNY} 之间`);
        return;
      }
      parsedCustomLimit = Math.round(num);
    }
    setSavingRiskPolicy(true);
    try {
      const response = await fetch(`/api/admin/users/${userId}/payment-risk`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          resetToDefault
            ? {
                bypassNewAccountRisk: false,
                blockFiatRecharge: false,
                blockFiatOrder: false,
                customSingleLimitCny: null,
                note: "",
              }
            : {
                bypassNewAccountRisk,
                blockFiatRecharge,
                blockFiatOrder,
                customSingleLimitCny: parsedCustomLimit,
                note: riskPolicyNote.trim(),
              }
        ),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        paymentTrustProfile?: PaymentTrustProfile;
      };
      if (!response.ok || !payload.ok) {
        throw new Error(payload.error || "保存账户支付风控策略失败");
      }
      if (payload.paymentTrustProfile) {
        setDetail((current) =>
          current ? { ...current, paymentTrustProfile: payload.paymentTrustProfile } : current
        );
        syncRiskPolicyForm(payload.paymentTrustProfile);
      }
      toast.success(resetToDefault ? "已恢复自动信用风控策略" : "账户支付与充值风控策略已生效");
      void loadDetail();
    } catch (saveError) {
      toast.error(saveError instanceof Error ? saveError.message : "保存账户支付风控策略失败");
    } finally {
      setSavingRiskPolicy(false);
    }
  };

  const handleMergeGuests = async (reasonInput: string) => {
    if (mergingGuests) return;
    const trimmed = reasonInput.trim();
    if (trimmed.length < 2) {
      toast.error("请填写至少 2 个字的合并原因");
      return;
    }
    setMergingGuests(true);
    try {
      const response = await fetch(`/api/admin/users/${userId}/actions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "merge_same_email_guests",
          reason: trimmed,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        result?: {
          mergedGuests?: number;
          movedOrders?: number;
          partiallyClearedGuests?: number;
          skippedWithBalance?: number;
          skippedMixedEmail?: number;
          skippedUnpaidOnly?: number;
        };
      };
      if (!response.ok || !payload.ok) {
        throw new Error(payload.error || "合并同邮箱游客失败");
      }
      const r = payload.result ?? {};
      const msg = `已合并 ${r.mergedGuests ?? 0} 个游客、迁移 ${r.movedOrders ?? 0} 笔已付订单` +
        ((r.partiallyClearedGuests ?? 0) > 0 ? `，部分清理 ${r.partiallyClearedGuests} 个` : "") +
        ((r.skippedWithBalance ?? 0) > 0 ? `，含独立余额安全跳过 ${r.skippedWithBalance} 个` : "") +
        ((r.skippedMixedEmail ?? 0) > 0 ? `，混杂邮箱跳过 ${r.skippedMixedEmail} 个` : "") +
        ((r.skippedUnpaidOnly ?? 0) > 0 ? `，仅未付单跳过 ${r.skippedUnpaidOnly} 个` : "");
      setLastMergeSummary(msg);
      toast.success(msg);
      setMergeDialogOpen(false);
      await loadDetail();
    } catch (mergeError) {
      toast.error(mergeError instanceof Error ? mergeError.message : "合并同邮箱游客失败");
    } finally {
      setMergingGuests(false);
    }
  };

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
      description="查看用户资料、消费汇总、管理账户充值与支付风控策略及后台审计历史。"
      actions={(
        <Button className={v2Styles.control} variant="outline" onClick={() => void loadDetail()} disabled={loading}>
          <RefreshCw className={cn("mr-2 h-4 w-4", loading && "animate-spin")} />
          {loading ? "刷新中..." : "刷新"}
        </Button>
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

            <AdminUserGovernanceCard
              userId={profile.id}
              accountStatus={profile.accountStatus}
              riskStatus={profile.riskStatus}
              balance={detail.summary.balance}
              onUpdated={loadDetail}
            />

            {!profile.isGuest && profile.role === "user" && (detail.mergedUserIds?.length ?? 0) > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/75 px-4 py-3 text-xs text-amber-900">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 font-semibold">
                    <GitMerge className="h-4 w-4 text-amber-700" />
                    <span>检测到 {detail.mergedUserIds?.length ?? 0} 个同邮箱未合并游客账号</span>
                    {Number(detail.unmergedGuestBalance ?? 0) > 0 ? (
                      <span className="rounded-full bg-amber-200/70 px-2 py-0.5 text-[11px] font-bold text-amber-950">
                        游客独立余额 {money(Number(detail.unmergedGuestBalance ?? 0))}（未计入主号余额）
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[11px] leading-relaxed text-amber-800/90">
                    上方「当前余额」严格展示主账号真实余额。点击一键合并将调用数据库安全 RPC：仅迁移已付订单与关联记录；含独立余额、混杂邮箱或仅未付单的游客会被安全跳过。
                  </p>
                  {lastMergeSummary ? (
                    <p className="font-medium text-emerald-700">{lastMergeSummary}</p>
                  ) : null}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="shrink-0 border-amber-300 bg-white text-amber-900 hover:bg-amber-100"
                  onClick={() => setMergeDialogOpen(true)}
                  disabled={mergingGuests}
                >
                  <GitMerge className="mr-1.5 h-3.5 w-3.5" />
                  一键合并同邮箱游客
                </Button>
              </div>
            ) : null}

            <AdminConfirmDialog
              open={mergeDialogOpen}
              onOpenChange={setMergeDialogOpen}
              title="确认合并同邮箱游客账号"
              description={`将为 ${profile.email || profile.id} 调用安全合并 RPC。含独立余额、混杂邮箱或仅未付订单的游客会被自动跳过，不会误合并资金。`}
              confirmLabel="确认执行合并"
              reasonLabel="操作原因（必填，写入审计日志）"
              reasonPlaceholder="请输入合并原因"
              reasonRequired
              initialReason="后台核验同邮箱游客订单归并"
              loading={mergingGuests}
              onConfirm={(reason) => void handleMergeGuests(reason)}
            />

            {detail.paymentTrustProfile ? (
              <AdminSection
                title="账户支付与充值风控管理"
                description="自动阶梯：游客/新号(<24h) ¥300 → 满24h ¥500 → 3单且实付¥200 升 ¥800 → 5单且实付¥600 升 ¥1000（≥¥20算有效单）"
                action={(
                  <div className="flex flex-wrap items-center gap-2">
                    <AdminStatusBadge tone={trustTierTone(detail.paymentTrustProfile.tierCode)}>
                      {detail.paymentTrustProfile.tierLabel}
                    </AdminStatusBadge>
                    <AdminStatusBadge tone="info">
                      当前单笔上限 ¥{detail.paymentTrustProfile.singleLimitCny}
                    </AdminStatusBadge>
                  </div>
                )}
              >
                <div className="space-y-4 px-4 pb-5 sm:px-5">
                  <div className="grid gap-3 rounded-xl border border-slate-200/80 bg-slate-50/80 p-3.5 text-xs sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <div className="text-slate-500">有效已付订单（≥¥20）</div>
                      <div className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
                        {detail.paymentTrustProfile.qualifyingOrderCount} 笔 · 实付 ¥{detail.paymentTrustProfile.cumulativePaidCny.toFixed(2)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">账号注册时长</div>
                      <div className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
                        {formatAccountAge(detail.paymentTrustProfile.accountAgeHours)}
                        {detail.paymentTrustProfile.newAccountRestricted ? (
                          <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">新号保护中</span>
                        ) : null}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">动态风控额度（1小时 / 7天）</div>
                      <div className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
                        ¥{detail.paymentTrustProfile.hourlyLimitCny} / ¥{detail.paymentTrustProfile.weeklyLimitCny}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">近30天退款 / 近7天高危拦截</div>
                      <div className={cn(
                        "mt-1 text-sm font-semibold tabular-nums",
                        detail.paymentTrustProfile.recentRefundCount30d > 0 || detail.paymentTrustProfile.recentHighRiskCount7d > 0
                          ? "text-red-600"
                          : "text-emerald-700"
                      )}>
                        {detail.paymentTrustProfile.recentRefundCount30d} 笔 / {detail.paymentTrustProfile.recentHighRiskCount7d} 次
                      </div>
                    </div>
                  </div>

                  {detail.paymentTrustProfile.downgradedReason ? (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                      <span className="font-semibold">当前触发自动降级保护：</span>
                      {detail.paymentTrustProfile.downgradedReason}（勾选下方「解除新账号风控」可人工核验放行）
                    </div>
                  ) : null}

                  {(detail.profile.riskStatus && detail.profile.riskStatus !== "normal") ||
                  (detail.profile.accountStatus && detail.profile.accountStatus !== "active") ? (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900">
                      <span className="font-semibold">白名单生效提示：</span>
                      当前账户状态为「{detail.profile.accountStatus ?? "active"} / {detail.profile.riskStatus ?? "normal"}」。需先恢复为 normal / active，白名单与专属限额才会在交易风控与自动发货熔断中生效。
                    </div>
                  ) : null}

                  <div className="grid gap-3 md:grid-cols-3">
                    <label className={cn(
                      "flex cursor-pointer items-start gap-2.5 rounded-xl border p-3.5 transition-colors",
                      bypassNewAccountRisk ? "border-emerald-300 bg-emerald-50/70" : "border-slate-200 bg-white hover:border-slate-300"
                    )}>
                      <input
                        type="checkbox"
                        checked={bypassNewAccountRisk}
                        onChange={(event) => setBypassNewAccountRisk(event.target.checked)}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-600"
                      />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                          <ShieldCheck className="h-4 w-4 text-emerald-600" />
                          解除新账号风控
                        </span>
                        <span className="mt-1 block text-xs leading-5 text-slate-500">
                          客服核验本人后开启：立即跳过 24 小时新号限制与降级观察，并将 30 分钟法币拆单笔数阈值放宽至 10 笔（仍受单笔 / 1 小时 / 7 天额度与防刷保护）。
                        </span>
                      </span>
                    </label>

                    <label className={cn(
                      "flex cursor-pointer items-start gap-2.5 rounded-xl border p-3.5 transition-colors",
                      blockFiatRecharge ? "border-red-300 bg-red-50/70" : "border-slate-200 bg-white hover:border-slate-300"
                    )}>
                      <input
                        type="checkbox"
                        checked={blockFiatRecharge}
                        onChange={(event) => setBlockFiatRecharge(event.target.checked)}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-red-600"
                      />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-slate-900">禁止在线法币充值</span>
                        <span className="mt-1 block text-xs leading-5 text-slate-500">
                          阻止微信 / 支付宝充值余额，仅保留 USDT 渠道，防止异常代充或套现风险。
                        </span>
                      </span>
                    </label>

                    <label className={cn(
                      "flex cursor-pointer items-start gap-2.5 rounded-xl border p-3.5 transition-colors",
                      blockFiatOrder ? "border-red-300 bg-red-50/70" : "border-slate-200 bg-white hover:border-slate-300"
                    )}>
                      <input
                        type="checkbox"
                        checked={blockFiatOrder}
                        onChange={(event) => setBlockFiatOrder(event.target.checked)}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-red-600"
                      />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-slate-900">禁止在线法币下单</span>
                        <span className="mt-1 block text-xs leading-5 text-slate-500">
                          阻止微信 / 支付宝直接下单，商品详情页将弹窗提示联系客服或改用余额 / USDT。
                        </span>
                      </span>
                    </label>
                  </div>

                  <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-slate-700">
                        单笔法币限额覆盖（留空则按信用等级自动计算）
                      </label>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setCustomSingleLimitText("")}
                          className={cn(
                            "rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
                            customSingleLimitText === ""
                              ? "border-orange-400 bg-orange-50 text-orange-800"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                          )}
                        >
                          自动阶梯
                        </button>
                        {TRUST_TIER_PRESET_LIMITS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setCustomSingleLimitText(String(preset))}
                            className={cn(
                              "rounded-lg border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors",
                              customSingleLimitText === String(preset)
                                ? "border-orange-400 bg-orange-50 text-orange-800"
                                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                            )}
                          >
                            ¥{preset}
                          </button>
                        ))}
                      </div>
                      <Input
                        type="number"
                        min={TRUST_ADMIN_CUSTOM_MIN_CNY}
                        max={TRUST_ADMIN_CUSTOM_MAX_CNY}
                        step={10}
                        value={customSingleLimitText}
                        onChange={(event) => setCustomSingleLimitText(event.target.value)}
                        placeholder={`自定义金额（¥${TRUST_ADMIN_CUSTOM_MIN_CNY} - ¥${TRUST_ADMIN_CUSTOM_MAX_CNY}，留空自动）`}
                        className="h-9"
                      />
                      <p className="text-[11px] leading-4 text-slate-500">
                        开启「解除新账号风控」或上调专属单笔限额（高于 ¥500）后，30 分钟法币笔数阈值自动放宽至 10 笔；调低限额仍保持严格风控，且单笔 / 1 小时 / 7 天额度保护始终生效。
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-slate-700">
                        风控策略备注（记录到后台审计日志）
                      </label>
                      <Input
                        value={riskPolicyNote}
                        maxLength={300}
                        onChange={(event) => setRiskPolicyNote(event.target.value)}
                        placeholder="如：客服微信核验本人放行新号风控 / 限制高风险账号法币充值"
                        className="h-9"
                      />
                      {detail.paymentTrustProfile.override.updatedAt ? (
                        <p className="text-[11px] text-slate-500">
                          上次修改：{formatDate(detail.paymentTrustProfile.override.updatedAt)}
                          {detail.paymentTrustProfile.override.updatedByEmail
                            ? ` · ${detail.paymentTrustProfile.override.updatedByEmail}`
                            : ""}
                        </p>
                      ) : (
                        <p className="text-[11px] text-slate-400">
                          当前使用系统默认自动信用风控规则，保存后立即对下单与充值生效。
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={savingRiskPolicy}
                      onClick={() => void handleSavePaymentRisk(true)}
                    >
                      <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                      恢复默认自动策略
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={savingRiskPolicy}
                      onClick={() => void handleSavePaymentRisk(false)}
                    >
                      <Save className="mr-1.5 h-3.5 w-3.5" />
                      {savingRiskPolicy ? "保存中..." : "保存支付与充值风控策略"}
                    </Button>
                  </div>
                </div>
              </AdminSection>
            ) : null}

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
                      ["productName", "商品名称"],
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
                <AdminSection title="账户统计" description="当前余额为真实主号余额，订单与流水含同邮箱关联记录">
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

function trustTierTone(tierCode: string): AdminStatusTone {
  if (tierCode === "l2_vip" || tierCode === "admin_override") return "success";
  if (tierCode === "l1_trusted" || tierCode === "l0_base") return "info";
  if (tierCode === "new_account" || tierCode === "guest") return "warning";
  if (tierCode === "risk_downgraded") return "danger";
  return "neutral";
}

function formatAccountAge(hours: number | null) {
  if (hours === null || !Number.isFinite(hours)) return "未知";
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} 分钟`;
  if (hours < 48) return `${hours.toFixed(1)} 小时`;
  return `${(hours / 24).toFixed(1)} 天`;
}
