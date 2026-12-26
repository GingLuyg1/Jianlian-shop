"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { RefreshCw, ShieldAlert, CheckCircle2, Ban, Clock, Wallet } from "lucide-react";
import { toast } from "sonner";

import AdminPageShell from "@/components/admin/AdminPageShell";
import AdminDateRangePicker from "@/components/admin/v2/AdminDateRangePicker";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type ReferralPayload = {
  ok?: boolean;
  settings?: {
    enabled: boolean;
    commissionRate: number;
    minWithdrawAmount: number;
  };
  stats?: {
    pendingAmount: number;
    availableAmount: number;
    withdrawnAmount: number;
    cancelledCount: number;
    pendingClawbackCount: number;
    pendingClawbackAmount: number;
  };
  commissions?: Array<{
    id: string;
    referrerEmail: string;
    referredUserEmail: string;
    sourceType: string;
    orderNo: string;
    orderAmount: number;
    commissionRate: number;
    commissionAmount: number;
    originalCommissionAmount: number | null;
    clawbackAmount: number;
    clawbackSettledAmount?: number;
    clawbackDelta?: number;
    clawbackStatus: string;
    clawbackNote: string | null;
    status: string;
    availableAt: string | null;
    createdAt: string | null;
  }>;
  pendingClawbacks?: Array<{
    id: string;
    referrerEmail: string;
    orderNo: string;
    clawbackAmount: number;
    clawbackSettledAmount?: number;
    clawbackDelta?: number;
    clawbackNote: string | null;
  }>;
  referrals?: Array<{
    id: string;
    referrerEmail: string;
    referrerPromoBalance: number;
    referredUserEmail: string;
    referralCode: string;
    riskFlag: string;
    riskReason: string | null;
    commissionEligible: boolean;
    createdAt: string | null;
  }>;
};

const statusMap: Record<string, string> = {
  pending: "冻结中",
  available: "可转余额",
  withdrawn: "已转余额",
  cancelled: "已取消",
};

const riskMap: Record<string, string> = {
  clean: "正常",
  same_ip_affiliate: "同 IP 拦截",
  manual_blocked: "人工封禁",
};

export default function AdminReferralsPage() {
  const [tab, setTab] = useState("commissions");
  const [statusFilter, setStatusFilter] = useState("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [maturing, setMaturing] = useState(false);
  const [data, setData] = useState<ReferralPayload | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ pageSize: "50" });
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (startDate) params.set("startDate", startDate);
      if (endDate) params.set("endDate", endDate);
      const res = await fetch(`/api/admin/referrals?${params.toString()}`, {
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as
        | (ReferralPayload & { error?: string })
        | null;
      if (!res.ok || !json?.ok) {
        toast.error(json?.error || "加载推广返佣数据失败");
        return;
      }
      setData(json);
    } catch {
      toast.error("网络异常，无法加载推广返佣数据");
    } finally {
      setLoading(false);
    }
  }, [endDate, startDate, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleMatureDue = async () => {
    if (maturing) return;
    if (!window.confirm("确定立即执行到期成熟任务吗？系统将批量解冻到期返佣（最多 200 条）。")) {
      return;
    }
    setMaturing(true);
    try {
      const res = await fetch("/api/admin/referrals/mature", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ limit: 200 }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        result?: { matured_count?: number; cancelled_blocked_count?: number };
      } | null;
      if (!res.ok || !json?.ok) {
        toast.error(json?.error || "执行到期成熟失败");
        return;
      }
      toast.success(
        `已完成批量成熟：解冻 ${json.result?.matured_count ?? 0} 条，拦截取消 ${json.result?.cancelled_blocked_count ?? 0} 条`
      );
      await load();
    } catch {
      toast.error("网络异常，执行到期成熟失败");
    } finally {
      setMaturing(false);
    }
  };

  const handleToggleRisk = async (
    referralId: string,
    targetFlag: "clean" | "manual_blocked"
  ) => {
    if (busyId) return;
    if (
      targetFlag === "manual_blocked" &&
      !window.confirm("确定封禁该推广关系并取消其所有未提现佣金吗？此操作不可自动撤销。")
    ) {
      return;
    }
    setBusyId(referralId);
    try {
      const res = await fetch(`/api/admin/referrals/${referralId}/risk`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          riskFlag: targetFlag,
          riskReason:
            targetFlag === "manual_blocked" ? "管理员后台人工封禁" : null,
          cancelUnwithdrawn: true,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok) {
        toast.error(json?.error || "更新风控状态失败");
        return;
      }
      toast.success(
        targetFlag === "manual_blocked"
          ? "已封禁该推广关系并取消未提现佣金"
          : "已恢复该推广关系为正常"
      );
      await load();
    } catch {
      toast.error("网络异常，更新风控状态失败");
    } finally {
      setBusyId(null);
    }
  };

  const handleResolveClawback = async (
    commissionId: string,
    action: "deduct_promotion_balance" | "resolved" | "waived"
  ) => {
    if (busyId) return;
    const actionLabel =
      action === "deduct_promotion_balance"
        ? "从可用返佣余额抵扣追回"
        : action === "waived"
          ? "豁免本次返佣追回（直接核销归零）"
          : "标记为线下/人工已核销";
    if (!window.confirm(`确定对返佣记录执行「${actionLabel}」吗？`)) {
      return;
    }
    setBusyId(commissionId);
    try {
      const res = await fetch(
        `/api/admin/referrals/commissions/${commissionId}/resolve`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            note:
              action === "deduct_promotion_balance"
                ? "管理员从可用返佣余额抵扣追回"
                : action === "waived"
                  ? "管理员豁免本次返佣追回"
                  : "管理员线下/人工核销追回",
          }),
        }
      );
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok) {
        toast.error(json?.error || "处理返佣追回失败");
        return;
      }
      toast.success("已更新返佣追回状态");
      await load();
    } catch {
      toast.error("网络异常，处理返佣追回失败");
    } finally {
      setBusyId(null);
    }
  };

  const clawbacks = data?.pendingClawbacks ?? [];
  const ratePct = ((data?.settings?.commissionRate ?? 0.03) * 100).toFixed(2);

  return (
    <AdminPageShell
      title="推广返佣管理"
      description="实时查看推广开关与费率、返佣流水、邀请风控封禁及已提现退款追回告警。"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/admin/settings">修改开关与费率</Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleMatureDue()}
            disabled={maturing}
          >
            <Clock className="mr-1.5 h-4 w-4" />
            {maturing ? "成熟处理中..." : "执行到期成熟"}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw className="mr-1.5 h-4 w-4" />
            刷新
          </Button>
        </div>
      }
    >
      <div className="mb-4 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
        当前生效配置：
        <span className="ml-2 font-semibold">
          {data?.settings?.enabled === false ? "已关闭推广返佣" : "推广返佣开启"}
        </span>
        <span className="mx-2 text-slate-300">|</span>
        返佣比例：<span className="font-semibold">{ratePct}%</span>
        <span className="mx-2 text-slate-300">|</span>
        最低转余额门槛：
        <span className="font-semibold">
          ¥{Number(data?.settings?.minWithdrawAmount ?? 10).toFixed(2)}
        </span>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">冻结中待成熟</div>
          <div className="mt-1 text-xl font-bold text-amber-600">
            ¥{Number(data?.stats?.pendingAmount ?? 0).toFixed(2)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">可转余额池</div>
          <div className="mt-1 text-xl font-bold text-emerald-600">
            ¥{Number(data?.stats?.availableAmount ?? 0).toFixed(2)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">累计已转入余额</div>
          <div className="mt-1 text-xl font-bold text-slate-900">
            ¥{Number(data?.stats?.withdrawnAmount ?? 0).toFixed(2)}
          </div>
        </div>
        <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-4">
          <div className="flex items-center gap-1 text-xs text-rose-700">
            <ShieldAlert className="h-3.5 w-3.5" />
            退款待追回负账（{data?.stats?.pendingClawbackCount ?? 0} 笔）
          </div>
          <div className="mt-1 text-xl font-bold text-rose-700">
            ¥{Number(data?.stats?.pendingClawbackAmount ?? 0).toFixed(2)}
          </div>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="佣金状态"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            className="h-9 rounded-xl border border-slate-200/90 bg-white px-2.5 text-xs text-slate-700 focus:border-orange-300 focus:outline-none"
          >
            <option value="all">全部佣金状态</option>
            <option value="pending">冻结中</option>
            <option value="available">可转余额</option>
            <option value="withdrawn">已转入余额</option>
            <option value="cancelled">已取消</option>
          </select>
          <AdminDateRangePicker
            startDate={startDate}
            endDate={endDate}
            onChange={(next) => {
              setStartDate(next.startDate);
              setEndDate(next.endDate);
            }}
          />
          {statusFilter !== "all" || startDate || endDate ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-9 rounded-xl px-2.5 text-xs text-slate-600"
              onClick={() => {
                setStatusFilter("all");
                setStartDate("");
                setEndDate("");
              }}
            >
              重置
            </Button>
          ) : null}
        </div>
        <span className="text-[11px] text-slate-500">
          {startDate || endDate ? "上方统计卡按所选时段实时汇总" : "上方统计卡展示全站汇总"}
        </span>
      </div>

      <Tabs value={tab} onValueChange={setTab} className="w-full">
        <TabsList>
          <TabsTrigger value="commissions">返佣流水</TabsTrigger>
          <TabsTrigger value="referrals">邀请关系风控</TabsTrigger>
          <TabsTrigger value="clawbacks">
            退款追回负账 ({clawbacks.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="commissions" className="mt-3">
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">来源 / 单号</th>
                  <th className="px-3 py-2.5">推广人</th>
                  <th className="px-3 py-2.5">被邀请人</th>
                  <th className="px-3 py-2.5">基数 / 费率</th>
                  <th className="px-3 py-2.5">返佣金额</th>
                  <th className="px-3 py-2.5">状态</th>
                  <th className="px-3 py-2.5">解冻时间</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.commissions ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-8 text-center text-slate-400">
                      暂无返佣记录
                    </td>
                  </tr>
                ) : (
                  (data?.commissions ?? []).map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2.5 font-mono">
                        <span className="mr-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px]">
                          {row.sourceType === "recharge" ? "充值" : "订单"}
                        </span>
                        {row.orderNo}
                      </td>
                      <td className="px-3 py-2.5">{row.referrerEmail}</td>
                      <td className="px-3 py-2.5">{row.referredUserEmail}</td>
                      <td className="px-3 py-2.5">
                        ¥{row.orderAmount.toFixed(2)} × {(row.commissionRate * 100).toFixed(2)}%
                      </td>
                      <td className="px-3 py-2.5 font-semibold">
                        ¥{row.commissionAmount.toFixed(2)}
                        {row.originalCommissionAmount !== null &&
                        row.originalCommissionAmount !== row.commissionAmount ? (
                          <span className="ml-1 text-[10px] text-slate-400 line-through">
                            ¥{row.originalCommissionAmount.toFixed(2)}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="rounded-full bg-slate-100 px-2 py-0.5">
                          {statusMap[row.status] ?? row.status}
                        </span>
                        {row.clawbackStatus === "pending_review" ? (
                          <span className="ml-1 rounded-full bg-rose-100 px-2 py-0.5 text-rose-700">
                            待追回 ¥{row.clawbackAmount.toFixed(2)}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2.5 text-slate-500">
                        {row.availableAt
                          ? new Date(row.availableAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })
                          : "-"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </TabsContent>

        <TabsContent value="referrals" className="mt-3">
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">推广人</th>
                  <th className="px-3 py-2.5">被邀请人</th>
                  <th className="px-3 py-2.5">邀请码</th>
                  <th className="px-3 py-2.5">风控状态</th>
                  <th className="px-3 py-2.5">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.referrals ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-8 text-center text-slate-400">
                      暂无邀请关系记录
                    </td>
                  </tr>
                ) : (
                  (data?.referrals ?? []).map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2.5">
                        {row.referrerEmail}
                        <div className="text-[10px] text-slate-400">
                          可用返佣 ¥{row.referrerPromoBalance.toFixed(2)}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">{row.referredUserEmail}</td>
                      <td className="px-3 py-2.5 font-mono">{row.referralCode}</td>
                      <td className="px-3 py-2.5">
                        <span
                          className={
                            row.riskFlag === "clean"
                              ? "rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700"
                              : "rounded-full bg-rose-50 px-2 py-0.5 text-rose-700"
                          }
                        >
                          {riskMap[row.riskFlag] ?? row.riskFlag}
                        </span>
                        {row.riskReason ? (
                          <div className="mt-0.5 text-[10px] text-slate-400">
                            {row.riskReason}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-3 py-2.5">
                        {row.riskFlag === "manual_blocked" ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyId === row.id}
                            onClick={() => void handleToggleRisk(row.id, "clean")}
                          >
                            <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                            恢复正常
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={busyId === row.id}
                            onClick={() =>
                              void handleToggleRisk(row.id, "manual_blocked")
                            }
                          >
                            <Ban className="mr-1 h-3.5 w-3.5" />
                            封禁并撤未提佣金
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </TabsContent>

        <TabsContent value="clawbacks" className="mt-3">
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">订单号</th>
                  <th className="px-3 py-2.5">推广人</th>
                  <th className="px-3 py-2.5">待追回金额</th>
                  <th className="px-3 py-2.5">说明</th>
                  <th className="px-3 py-2.5">处置动作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {clawbacks.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-8 text-center text-slate-400">
                      当前无退款待追回负账记录
                    </td>
                  </tr>
                ) : (
                  clawbacks.map((row) => (
                    <tr key={row.id} className="hover:bg-rose-50/40">
                      <td className="px-3 py-2.5 font-mono">{row.orderNo}</td>
                      <td className="px-3 py-2.5">{row.referrerEmail}</td>
                      <td className="px-3 py-2.5 font-bold text-rose-700">
                        ¥{Number(row.clawbackDelta ?? row.clawbackAmount).toFixed(2)}
                      </td>
                      <td className="px-3 py-2.5 text-slate-500">
                        {row.clawbackNote || "-"}
                      </td>
                      <td className="flex flex-wrap gap-1.5 px-3 py-2.5">
                        <Button
                          size="sm"
                          variant="default"
                          disabled={busyId === row.id}
                          onClick={() =>
                            void handleResolveClawback(
                              row.id,
                              "deduct_promotion_balance"
                            )
                          }
                        >
                          <Wallet className="mr-1 h-3.5 w-3.5" />
                          从返佣余额抵扣
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyId === row.id}
                          onClick={() =>
                            void handleResolveClawback(row.id, "resolved")
                          }
                        >
                          标记已核销
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busyId === row.id}
                          onClick={() =>
                            void handleResolveClawback(row.id, "waived")
                          }
                        >
                          豁免
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </TabsContent>
      </Tabs>
    </AdminPageShell>
  );
}
