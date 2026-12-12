"use client";

import { useState } from "react";
import { ShieldAlert, UserCog, Wallet } from "lucide-react";
import { toast } from "sonner";

import { GlassCard, GlassConfirmDialog, GlassPill } from "@/components/admin/glass";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface AdminUserGovernanceCardProps {
  userId: string;
  accountStatus: string;
  riskStatus: string;
  balance: number;
  onUpdated: () => void | Promise<void>;
}

const ACCOUNT_OPTIONS = [
  { value: "active", label: "正常 (active)" },
  { value: "restricted", label: "受限 (restricted)" },
  { value: "suspended", label: "暂停 (suspended)" },
  { value: "disabled", label: "禁用 (disabled)" },
] as const;

const RISK_OPTIONS = [
  { value: "normal", label: "正常 (normal)" },
  { value: "watch", label: "观察 (watch)" },
  { value: "high_risk", label: "高风险 (high_risk)" },
  { value: "blocked", label: "拦截 (blocked)" },
] as const;

const ADJUSTMENT_TYPES = [
  { value: "compensation", label: "人工补偿" },
  { value: "correction", label: "账务修正" },
  { value: "refund", label: "人工退款入账" },
  { value: "increase", label: "余额调增" },
  { value: "decrease", label: "余额扣减" },
  { value: "other", label: "其他" },
] as const;

type PendingGovernanceAction =
  | null
  | {
      kind: "account_status" | "risk_status" | "balance_adjust";
      title: string;
      description: string;
      tone: "warning" | "danger";
      confirmKeyword?: string;
    };

function generateClientRequestId(prefix: string) {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}-${Date.now()}-${rand}`;
}

export default function AdminUserGovernanceCard({
  userId,
  accountStatus,
  riskStatus,
  balance,
  onUpdated,
}: AdminUserGovernanceCardProps) {
  const [nextAccountStatus, setNextAccountStatus] = useState(accountStatus || "active");
  const [nextRiskStatus, setNextRiskStatus] = useState(riskStatus || "normal");
  const [direction, setDirection] = useState<"credit" | "debit">("credit");
  const [adjustmentType, setAdjustmentType] = useState<string>("compensation");
  const [adjustAmount, setAdjustAmount] = useState("");
  const [pendingAction, setPendingAction] = useState<PendingGovernanceAction>(null);
  const [submitting, setSubmitting] = useState(false);

  async function executeGovernanceAction(reason: string) {
    if (!pendingAction) return;
    setSubmitting(true);
    try {
      let body: Record<string, unknown>;
      if (pendingAction.kind === "account_status") {
        body = {
          action: "update_account_status",
          nextStatus: nextAccountStatus,
          reason,
          requestId: generateClientRequestId("USR-ACC"),
        };
      } else if (pendingAction.kind === "risk_status") {
        body = {
          action: "update_risk_status",
          nextRiskStatus,
          reason,
          requestId: generateClientRequestId("USR-RSK"),
        };
      } else {
        const parsed = Number(adjustAmount.trim());
        if (!Number.isFinite(parsed) || parsed <= 0) {
          toast.error("请输入大于 0 的有效调账金额");
          setSubmitting(false);
          return;
        }
        body = {
          action: "adjust_balance",
          direction,
          adjustmentType,
          amount: Number(parsed.toFixed(2)),
          reason,
          requestId: generateClientRequestId("USR-BAL"),
        };
      }

      const res = await fetch(`/api/admin/users/${userId}/actions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        throw new Error(payload?.error ?? "操作失败（此功能仅超级管理员可执行）");
      }

      toast.success(
        pendingAction.kind === "account_status"
          ? "账户状态已更新并写入审计日志"
          : pendingAction.kind === "risk_status"
            ? "风险状态已更新并写入审计日志"
            : "用户余额调账已完成并写入流水与审计日志"
      );
      if (pendingAction.kind === "balance_adjust") {
        setAdjustAmount("");
      }
      setPendingAction(null);
      await onUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "治理操作失败");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <GlassCard className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <UserCog className="h-4 w-4 text-[#3f63dc]" />
          <span>账户治理与余额调账</span>
        </div>
        <GlassPill tone="warning">仅超级管理员 · 强制审计与二次确认</GlassPill>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* 账户状态 */}
        <div className="space-y-2.5 rounded-2xl border border-white/85 bg-white/75 p-3.5">
          <div className="text-xs font-semibold text-slate-800">账户状态变更</div>
          <select
            value={nextAccountStatus}
            onChange={(e) => setNextAccountStatus(e.target.value)}
            className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800"
          >
            {ACCOUNT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={nextAccountStatus === accountStatus}
            onClick={() =>
              setPendingAction({
                kind: "account_status",
                title: "确认变更用户账户状态",
                description: `将账户状态由 ${accountStatus} 调整为 ${nextAccountStatus}。此操作会写入状态历史与管理员审计日志。`,
                tone: nextAccountStatus === "disabled" || nextAccountStatus === "suspended" ? "danger" : "warning",
              })
            }
            className="w-full rounded-xl text-xs"
          >
            更新账户状态
          </Button>
        </div>

        {/* 风险状态 */}
        <div className="space-y-2.5 rounded-2xl border border-white/85 bg-white/75 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
            <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
            <span>风险状态变更</span>
          </div>
          <select
            value={nextRiskStatus}
            onChange={(e) => setNextRiskStatus(e.target.value)}
            className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800"
          >
            {RISK_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={nextRiskStatus === riskStatus}
            onClick={() =>
              setPendingAction({
                kind: "risk_status",
                title: "确认变更用户风险状态",
                description: `将风险状态由 ${riskStatus} 调整为 ${nextRiskStatus}。高风险/拦截状态将限制后续敏感业务操作。`,
                tone: nextRiskStatus === "blocked" || nextRiskStatus === "high_risk" ? "danger" : "warning",
              })
            }
            className="w-full rounded-xl text-xs"
          >
            更新风险状态
          </Button>
        </div>

        {/* 余额调账 */}
        <div className="space-y-2.5 rounded-2xl border border-white/85 bg-white/75 p-3.5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-800">
            <span className="inline-flex items-center gap-1.5">
              <Wallet className="h-3.5 w-3.5 text-emerald-600" />
              <span>余额调账</span>
            </span>
            <span className="font-mono text-[11px] font-normal text-slate-500">当前 ¥{balance.toFixed(2)}</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={direction}
              onChange={(e) => setDirection(e.target.value === "debit" ? "debit" : "credit")}
              className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-800"
            >
              <option value="credit">增加余额 (+)</option>
              <option value="debit">扣减余额 (-)</option>
            </select>
            <select
              value={adjustmentType}
              onChange={(e) => setAdjustmentType(e.target.value)}
              className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-800"
            >
              {ADJUSTMENT_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex gap-2">
            <Input
              type="number"
              step="0.01"
              min="0.01"
              value={adjustAmount}
              onChange={(e) => setAdjustAmount(e.target.value)}
              placeholder="金额（CNY）"
              className="h-9 rounded-xl bg-white font-mono text-xs"
            />
            <Button
              type="button"
              size="sm"
              disabled={!adjustAmount.trim() || Number(adjustAmount) <= 0}
              onClick={() =>
                setPendingAction({
                  kind: "balance_adjust",
                  title: `确认${direction === "credit" ? "调增" : "扣减"}用户余额`,
                  description: `即将对当前用户${direction === "credit" ? "增加" : "扣减"} ¥${Number(adjustAmount || 0).toFixed(2)}（当前余额 ¥${balance.toFixed(2)}）。操作将原子写入余额流水与审计日志。`,
                  tone: "danger",
                  confirmKeyword: "CONFIRM",
                })
              }
              className="h-9 shrink-0 rounded-xl bg-rose-600 px-3 text-xs text-white hover:bg-rose-700"
            >
              执行调账
            </Button>
          </div>
        </div>
      </div>

      <GlassConfirmDialog
        open={Boolean(pendingAction)}
        onOpenChange={(open) => !open && setPendingAction(null)}
        title={pendingAction?.title ?? ""}
        description={pendingAction?.description ?? ""}
        tone={pendingAction?.tone ?? "warning"}
        confirmKeyword={pendingAction?.confirmKeyword}
        requireReason
        submitting={submitting}
        onConfirm={executeGovernanceAction}
      />
    </GlassCard>
  );
}
