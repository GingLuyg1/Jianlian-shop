"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Clock3,
  Loader2,
  Mail,
  RefreshCw,
  Send,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { notifyAccountBalanceUpdated } from "@/lib/account/balance-events";
import { cn } from "@/lib/utils";

type EcoTargetSite = "weavetok" | "naifuair";
type EcoFundSource = "paid_balance" | "matured_commission";

type EcoTransferOutRecord = {
  transferId: string;
  targetSite: EcoTargetSite;
  fundSource: EcoFundSource;
  amountCents: number;
  status: "pending_audit" | "completed" | "rejected_refunded" | "expired_refunded";
  frozenAt: number;
  expiresAt: number;
  hubSubmitted: boolean;
  hubLastError: string | null;
  dstLedgerId: string | null;
  completedAt: number | null;
  refundReason: string | null;
  refundedAt: number | null;
  createdAt: string;
};

type EcoStatusResponse = {
  enabled: boolean;
  featureFlagEnabled: boolean;
  configured: boolean;
  schemaReady: boolean;
  direction: "outbound_only";
  minAmountCents: number;
  maxAmountCents: number;
  email: string;
  emailVerified: boolean;
  eligibility: {
    profileBalanceCny: number;
    paidTransferableCents: number;
    maturedCommissionCents: number;
    frozenCommissionCents: number;
    pendingAuditCents: number;
    inEmailCooldown: boolean;
    emailCooldownUntil: string | null;
  } | null;
  targetCheck: {
    targetSite: string;
    checked: boolean;
    exists: boolean;
    emailVerified: boolean;
    canReceive: boolean;
    accountMasked: string | null;
    errorCode?: string;
    errorMessage?: string;
  } | null;
  recentTransfers: EcoTransferOutRecord[];
  error?: string;
  code?: string;
};

const TARGET_OPTIONS: ReadonlyArray<{
  id: EcoTargetSite;
  name: string;
  subtitle: string;
}> = [
  { id: "weavetok", name: "Weave Tok", subtitle: "AI API 中转站（同邮箱账号）" },
  { id: "naifuair", name: "奶芙云", subtitle: "高速跨境网络（同邮箱账号）" },
];

const QUICK_YUAN_AMOUNTS = ["10", "50", "100", "200"] as const;

function parseYuanToCentsStrict(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) return null;
  const [wholeStr, fracStr = ""] = trimmed.split(".");
  const whole = Number(wholeStr);
  const frac = Number(fracStr.padEnd(2, "0"));
  if (!Number.isSafeInteger(whole) || !Number.isSafeInteger(frac)) return null;
  const cents = whole * 100 + frac;
  if (!Number.isSafeInteger(cents) || cents <= 0) return null;
  return cents;
}

function formatCents(cents: number | null | undefined): string {
  const safe = typeof cents === "number" && Number.isFinite(cents) && cents > 0 ? Math.floor(cents) : 0;
  return `¥${(safe / 100).toFixed(2)}`;
}

function targetLabel(site: EcoTargetSite): string {
  return site === "weavetok" ? "Weave Tok" : "奶芙云";
}

function statusMeta(record: EcoTransferOutRecord): { label: string; className: string } {
  if (record.status === "completed") {
    return { label: "已到账目标站", className: "border-emerald-200 bg-emerald-50 text-emerald-700" };
  }
  if (record.status === "rejected_refunded") {
    return { label: "已驳回并退回", className: "border-rose-200 bg-rose-50 text-rose-700" };
  }
  if (record.status === "expired_refunded") {
    return { label: "超时已退回", className: "border-amber-200 bg-amber-50 text-amber-800" };
  }
  if (!record.hubSubmitted) {
    return { label: "待同步审核", className: "border-amber-300 bg-amber-50 text-amber-800" };
  }
  return { label: "人工审核中", className: "border-orange-200 bg-orange-50 text-orange-700" };
}

export default function EcoTransferOutModal({
  open,
  onOpenChange,
  defaultFundSource = "paid_balance",
  onCompleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultFundSource?: EcoFundSource;
  onCompleted?: () => void;
}) {
  const [targetSite, setTargetSite] = useState<EcoTargetSite>("weavetok");
  const [fundSource, setFundSource] = useState<EcoFundSource>(defaultFundSource);
  const [amountInput, setAmountInput] = useState<string>("");
  const [otpId, setOtpId] = useState<string>("");
  const [otpCode, setOtpCode] = useState<string>("");
  const [cooldownSec, setCooldownSec] = useState<number>(0);

  const [statusData, setStatusData] = useState<EcoStatusResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [checkingTarget, setCheckingTarget] = useState<boolean>(false);
  const [sendingOtp, setSendingOtp] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setFundSource(defaultFundSource);
      setInlineError(null);
    }
  }, [open, defaultFundSource]);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSec]);

  const loadStatus = useCallback(
    async (siteToCheck?: EcoTargetSite) => {
      const target = siteToCheck ?? targetSite;
      if (siteToCheck) setCheckingTarget(true);
      else setLoading(true);
      setInlineError(null);
      try {
        const res = await fetch(`/api/eco-transfer/status?targetSite=${encodeURIComponent(target)}`, {
          cache: "no-store",
        });
        const json = (await res.json().catch(() => null)) as EcoStatusResponse | null;
        if (!res.ok || !json) {
          throw new Error(json?.error || "读取跨站划转状态失败，请稍后重试");
        }
        setStatusData(json);
      } catch (err) {
        setInlineError(err instanceof Error ? err.message : "读取跨站划转状态失败，请稍后重试");
      } finally {
        setLoading(false);
        setCheckingTarget(false);
      }
    },
    [targetSite],
  );

  useEffect(() => {
    if (open) {
      void loadStatus(targetSite);
    }
  }, [open, targetSite, loadStatus]);

  // Clear OTP context whenever target site, fund source, or amount changes.
  const invalidateLocalOtp = useCallback(() => {
    setOtpId("");
    setOtpCode("");
  }, []);

  const parsedCents = useMemo(() => parseYuanToCentsStrict(amountInput), [amountInput]);
  const minCents = statusData?.minAmountCents ?? 100;
  const maxCents = statusData?.maxAmountCents ?? 20000;

  const availableCents = useMemo(() => {
    if (!statusData?.eligibility) return 0;
    return fundSource === "matured_commission"
      ? statusData.eligibility.maturedCommissionCents
      : statusData.eligibility.paidTransferableCents;
  }, [statusData, fundSource]);

  const targetReady = Boolean(
    statusData?.targetCheck?.checked &&
      statusData.targetCheck.exists &&
      statusData.targetCheck.emailVerified &&
      statusData.targetCheck.canReceive,
  );

  const amountValid =
    parsedCents !== null &&
    parsedCents >= minCents &&
    parsedCents <= maxCents &&
    parsedCents <= availableCents;

  const canSendOtp = Boolean(
    statusData?.enabled &&
      statusData.emailVerified &&
      !statusData.eligibility?.inEmailCooldown &&
      targetReady &&
      amountValid &&
      cooldownSec === 0 &&
      !sendingOtp,
  );

  const canSubmit = Boolean(
    statusData?.enabled &&
      statusData.emailVerified &&
      !statusData.eligibility?.inEmailCooldown &&
      targetReady &&
      amountValid &&
      otpId &&
      /^[0-9]{6}$/.test(otpCode.trim()) &&
      !submitting,
  );

  const handleSendOtp = async () => {
    if (!canSendOtp || parsedCents === null) return;
    setSendingOtp(true);
    setInlineError(null);
    try {
      const res = await fetch("/api/eco-transfer/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetSite,
          fundSource,
          amountCents: parsedCents,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        otpId?: string;
        cooldownSeconds?: number;
        waitSeconds?: number;
        message?: string;
        error?: string;
      } | null;

      if (!res.ok || !json?.ok || !json.otpId) {
        if (typeof json?.waitSeconds === "number" && json.waitSeconds > 0) {
          setCooldownSec(json.waitSeconds);
        }
        throw new Error(json?.error || "发送确认码失败，请稍后重试");
      }

      setOtpId(json.otpId);
      setOtpCode("");
      setCooldownSec(json.cooldownSeconds ?? 60);
      toast.success(json.message || "6 位划转确认码已发送至绑定邮箱");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "发送确认码失败，请稍后重试";
      setInlineError(msg);
      toast.error(msg);
    } finally {
      setSendingOtp(false);
    }
  };

  const handleSubmit = async () => {
    if (!canSubmit || parsedCents === null) return;
    setSubmitting(true);
    setInlineError(null);
    try {
      const res = await fetch("/api/eco-transfer/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetSite,
          fundSource,
          amountCents: parsedCents,
          otpId,
          otpCode: otpCode.trim(),
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        pendingSync?: boolean;
        message?: string;
        error?: string;
      } | null;

      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || "提交单向划转失败，请稍后重试");
      }

      if (json.pendingSync) {
        toast.warning(json.message || "资金已安全冻结，审核推送延迟，请稍后点击重试同步");
      } else {
        toast.success(json.message || "余额已冻结并提交人工审核");
      }

      setAmountInput("");
      invalidateLocalOtp();
      notifyAccountBalanceUpdated();
      onCompleted?.();
      await loadStatus(targetSite);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "提交单向划转失败，请稍后重试";
      setInlineError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetrySync = async (transferId: string) => {
    setRetryingId(transferId);
    setInlineError(null);
    try {
      const res = await fetch("/api/eco-transfer/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "retry_submit", transferId }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        message?: string;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || "重试同步失败，请稍后重试");
      }
      toast.success(json.message || "已重新同步至审核枢纽");
      notifyAccountBalanceUpdated();
      onCompleted?.();
      await loadStatus(targetSite);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "重试同步失败，请稍后重试";
      setInlineError(msg);
      toast.error(msg);
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="eco-transfer-out-modal"
        className="max-h-[90vh] max-w-lg overflow-y-auto rounded-2xl"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-orange-100 text-primary">
              <ArrowUpRight className="h-4 w-4" />
            </span>
            <span>生态余额单向转出</span>
          </DialogTitle>
          <DialogDescription>
            将本站实充余额或满 72 小时已解冻返佣，单向划转至本人完全相同已验证邮箱的 Weave Tok 或奶芙云账号（仅出不进）。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          {loading && !statusData ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>正在读取跨站划转资格...</span>
            </div>
          ) : null}

          {statusData && !statusData.enabled ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs leading-5 text-amber-800">
              跨站余额单向转出通道当前暂未开放，开放后即可在此一键发起单向划转。
            </div>
          ) : null}

          {statusData && !statusData.emailVerified ? (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs leading-5 text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>当前账号邮箱尚未完成验证，请先验证邮箱后再发起跨站划转。</span>
            </div>
          ) : null}

          {statusData?.eligibility?.inEmailCooldown ? (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs leading-5 text-amber-800">
              <Clock3 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>账号在 72 小时内修改过绑定邮箱，正处于安全冷静期，冷静期结束后自动恢复划转权限。</span>
            </div>
          ) : null}

          {inlineError ? (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs leading-5 text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{inlineError}</span>
            </div>
          ) : null}

          {/* 1. 目标站点选择（严格白名单：Weave Tok / 奶芙云） */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
              <span>转出目标站点（仅本人同邮箱）</span>
              <span className="font-normal text-slate-500">{statusData?.email || "—"}</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {TARGET_OPTIONS.map((item) => {
                const active = targetSite === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`eco-target-${item.id}`}
                    onClick={() => {
                      if (targetSite !== item.id) {
                        setTargetSite(item.id);
                        invalidateLocalOtp();
                      }
                    }}
                    className={cn(
                      "rounded-xl border px-3.5 py-2.5 text-left transition",
                      active
                        ? "border-primary bg-orange-50/80 shadow-xs"
                        : "border-slate-200 bg-white hover:border-orange-200",
                    )}
                  >
                    <div className="text-sm font-bold text-slate-900">{item.name}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500">{item.subtitle}</div>
                  </button>
                );
              })}
            </div>

            {statusData?.enabled ? (
              <div className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs">
                <div className="flex min-w-0 items-center gap-1.5">
                  {checkingTarget ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-500" />
                      <span className="text-slate-600">正在核验目标站同邮箱账号...</span>
                    </>
                  ) : targetReady ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      <span className="truncate text-emerald-700">
                        已核验目标账号：{statusData.targetCheck?.accountMasked || statusData.email}
                      </span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                      <span className="text-amber-800">
                        {statusData.targetCheck?.errorMessage || "目标站点暂未匹配到同一已验证邮箱账号"}
                      </span>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void loadStatus(targetSite)}
                  className="ml-2 shrink-0 text-[11px] font-medium text-primary hover:underline"
                >
                  重检
                </button>
              </div>
            ) : null}
          </div>

          {/* 2. 单笔单源资金选择 */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-700">选择资金来源（单笔单源）</div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                data-testid="eco-source-paid_balance"
                onClick={() => {
                  if (fundSource !== "paid_balance") {
                    setFundSource("paid_balance");
                    invalidateLocalOtp();
                  }
                }}
                className={cn(
                  "rounded-xl border px-3.5 py-2.5 text-left transition",
                  fundSource === "paid_balance"
                    ? "border-primary bg-orange-50/80"
                    : "border-slate-200 bg-white hover:border-orange-200",
                )}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <Wallet className="h-3.5 w-3.5 text-primary" />
                  <span>实充可用余额</span>
                </div>
                <div className="mt-1 text-base font-bold tabular-nums text-slate-950">
                  {formatCents(statusData?.eligibility?.paidTransferableCents)}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500">不含人工补偿调账</div>
              </button>

              <button
                type="button"
                data-testid="eco-source-matured_commission"
                onClick={() => {
                  if (fundSource !== "matured_commission") {
                    setFundSource("matured_commission");
                    invalidateLocalOtp();
                  }
                }}
                className={cn(
                  "rounded-xl border px-3.5 py-2.5 text-left transition",
                  fundSource === "matured_commission"
                    ? "border-primary bg-orange-50/80"
                    : "border-slate-200 bg-white hover:border-orange-200",
                )}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                  <span>满 72h 已解冻返佣</span>
                </div>
                <div className="mt-1 text-base font-bold tabular-nums text-slate-950">
                  {formatCents(statusData?.eligibility?.maturedCommissionCents)}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  冻结中 {formatCents(statusData?.eligibility?.frozenCommissionCents)}
                </div>
              </button>
            </div>
          </div>

          {/* 3. 转出金额输入（¥1.00 ~ ¥200.00） */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700">划转金额（单笔 ¥1.00 ～ ¥200.00）</span>
              <span className="text-slate-500">可转上限 {formatCents(availableCents)}</span>
            </div>
            <div className="flex items-center gap-2">
              <Input
                type="text"
                inputMode="decimal"
                placeholder="输入人民币金额，如 40.00"
                value={amountInput}
                onChange={(e) => {
                  setAmountInput(e.target.value);
                  invalidateLocalOtp();
                }}
                className="h-10 rounded-xl tabular-nums"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_YUAN_AMOUNTS.map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    setAmountInput(val);
                    invalidateLocalOtp();
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-orange-300 hover:bg-orange-50"
                >
                  ¥{val}
                </button>
              ))}
              {availableCents >= minCents ? (
                <button
                  type="button"
                  onClick={() => {
                    const maxCap = Math.min(availableCents, maxCents);
                    setAmountInput((maxCap / 100).toFixed(2));
                    invalidateLocalOtp();
                  }}
                  className="rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1 text-xs font-semibold text-primary hover:bg-orange-100"
                >
                  最大可转
                </button>
              ) : null}
            </div>
            {amountInput.trim() && !amountValid ? (
              <p className="text-[11px] text-rose-600">
                请输入 ¥{(minCents / 100).toFixed(2)} 至 ¥{(maxCents / 100).toFixed(2)} 且不超过当前可转上限的两位小数金额。
              </p>
            ) : null}
          </div>

          {/* 4. 上下文绑定 6 位邮箱确认码 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700">6 位邮箱一次性确认码</span>
              <span className="text-slate-500">绑定本次目标与金额 · 5 分钟有效</span>
            </div>
            <div className="flex items-center gap-2">
              <Input
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="输入邮箱收到的 6 位确认码"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
                className="h-10 rounded-xl font-mono tracking-widest"
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => void handleSendOtp()}
                disabled={!canSendOtp}
                className="h-10 shrink-0 rounded-xl px-3.5 text-xs font-semibold"
              >
                {sendingOtp ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Mail className="mr-1.5 h-3.5 w-3.5" />
                )}
                {cooldownSec > 0 ? `${cooldownSec}s 后重发` : otpId ? "重新发送" : "获取确认码"}
              </Button>
            </div>
          </div>

          {/* 安全说明 */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-[11px] leading-5 text-slate-600">
            • 提交后金额将先在本站冻结并进入人工审核，审核批准后自动入账目标站（目标站入账仅限站内消费，不可提现或再次转出）。<br />
            • 若审核驳回或 24 小时未审，系统将自动把冻结余额原路退回至您的 Jianlian 账户余额。
          </div>

          {/* 提交按钮 */}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
              取消
            </Button>
            <Button type="button" onClick={() => void handleSubmit()} disabled={!canSubmit}>
              {submitting ? (
                <>
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  正在提交...
                </>
              ) : (
                <>
                  <Send className="mr-1.5 h-3.5 w-3.5" />
                  确认单向转出至 {targetLabel(targetSite)}
                </>
              )}
            </Button>
          </div>

          {/* 5. 近期单向转出记录 */}
          {statusData && statusData.recentTransfers.length > 0 ? (
            <div className="space-y-2 border-t border-slate-200/80 pt-3">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                <span>近期单向转出记录</span>
                <button
                  type="button"
                  onClick={() => void loadStatus(targetSite)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-primary"
                >
                  <RefreshCw className="h-3 w-3" />
                  刷新
                </button>
              </div>
              <div className="max-h-44 space-y-2 overflow-y-auto pr-1">
                {statusData.recentTransfers.map((rec) => {
                  const meta = statusMeta(rec);
                  return (
                    <div
                      key={rec.transferId}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                          <span>→ {targetLabel(rec.targetSite)}</span>
                          <span className="tabular-nums text-primary">{formatCents(rec.amountCents)}</span>
                        </div>
                        <div className="mt-0.5 truncate font-mono text-[10px] text-slate-400">
                          {rec.transferId}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-semibold", meta.className)}>
                          {meta.label}
                        </span>
                        {rec.status === "pending_audit" && !rec.hubSubmitted ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => void handleRetrySync(rec.transferId)}
                            disabled={retryingId === rec.transferId}
                            className="h-6 rounded-lg px-2 text-[10px]"
                          >
                            {retryingId === rec.transferId ? "重试中..." : "重试同步审核"}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
