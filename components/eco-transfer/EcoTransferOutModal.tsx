"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Clock3,
  FileText,
  History,
  Loader2,
  Mail,
  RefreshCw,
  Send,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import TurnstileWidget from "@/components/security/TurnstileWidget";
import { CountdownTimer, useExpiryReached } from "@/components/ui/CountdownTimer";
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
  turnstileEnabled?: boolean;
  turnstileSiteKey?: string;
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
    activePendingCount?: number | null;
    maxPendingPerEmail?: number | null;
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
  { id: "weavetok", name: "Weave Tok", subtitle: "AI API 中转站 · 单向只出不进" },
  { id: "naifuair", name: "奶芙云", subtitle: "高速跨境网络 · 单向只出不进" },
];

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

function maskEmailDisplay(raw: string | null | undefined): string {
  const value = String(raw ?? "").trim();
  if (!value) return "—";
  if (value.includes("*")) return value;
  const atIdx = value.indexOf("@");
  if (atIdx <= 0) {
    return value.length <= 2 ? `${value[0] ?? "*"}***` : `${value.slice(0, 2)}***`;
  }
  const local = value.slice(0, atIdx);
  const domain = value.slice(atIdx + 1);
  const maskedLocal =
    local.length <= 1
      ? `${local}***`
      : local.length === 2
        ? `${local[0]}***`
        : `${local.slice(0, 2)}***${local.slice(-1)}`;
  return `${maskedLocal}@${domain}`;
}

function formatBeijingTime(raw: string | null | undefined): string {
  if (!raw) return "—";
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return raw;
  return new Date(ms).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function targetLabel(site: EcoTargetSite): string {
  return site === "weavetok" ? "Weave Tok" : "奶芙云";
}

function fundSourceLabel(source: EcoFundSource): string {
  return source === "matured_commission" ? "满 72h 可转返佣" : "实充可用余额";
}

function statusMeta(record: EcoTransferOutRecord): {
  label: string;
  detail?: string;
  className: string;
} {
  if (record.status === "completed") {
    return {
      label: "已完成",
      detail: "已到账目标站",
      className: "border-emerald-200 bg-emerald-50 text-emerald-700",
    };
  }
  if (record.status === "rejected_refunded") {
    return {
      label: "已退回",
      detail: "审核驳回已原路退回",
      className: "border-rose-200 bg-rose-50 text-rose-700",
    };
  }
  if (record.status === "expired_refunded") {
    return {
      label: "已退回",
      detail: "超 24 小时未审自动退回",
      className: "border-amber-200 bg-amber-50 text-amber-800",
    };
  }
  if (!record.hubSubmitted) {
    return {
      label: "人工审核中",
      detail: "同步延迟，可点下方重试",
      className: "border-amber-300 bg-amber-50 text-amber-800",
    };
  }
  return {
    label: "人工审核中",
    className: "border-orange-200 bg-orange-50 text-orange-700",
  };
}

const ECO_STATUS_CACHE_TTL_MS = 25_000;
const ecoStatusMemoryCache = new Map<EcoTargetSite, { data: EcoStatusResponse; savedAt: number }>();
const ecoStatusInflight = new Map<EcoTargetSite, Promise<EcoStatusResponse | null>>();

function peekFreshEcoStatus(site: EcoTargetSite): EcoStatusResponse | null {
  const hit = ecoStatusMemoryCache.get(site);
  if (!hit) return null;
  if (Date.now() - hit.savedAt > ECO_STATUS_CACHE_TTL_MS) return null;
  return hit.data;
}

export function prefetchEcoTransferStatus(site: EcoTargetSite = "weavetok"): Promise<EcoStatusResponse | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  const cached = peekFreshEcoStatus(site);
  if (cached) return Promise.resolve(cached);
  const existing = ecoStatusInflight.get(site);
  if (existing) return existing;
  const req = fetch(`/api/eco-transfer/status?targetSite=${encodeURIComponent(site)}`, {
    cache: "no-store",
  })
    .then(async (res) => {
      const json = (await res.json().catch(() => null)) as EcoStatusResponse | null;
      if (res.ok && json) {
        ecoStatusMemoryCache.set(site, { data: json, savedAt: Date.now() });
        return json;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => {
      ecoStatusInflight.delete(site);
    });
  ecoStatusInflight.set(site, req);
  return req;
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
  const [otpStageActive, setOtpStageActive] = useState<boolean>(false);
  const [cfChallengeOpen, setCfChallengeOpen] = useState<boolean>(false);
  const [cfSendFailed, setCfSendFailed] = useState<boolean>(false);
  const [cfErrorMessage, setCfErrorMessage] = useState<string | null>(null);
  const [cooldownUntilMs, setCooldownUntilMs] = useState<number | null>(null);
  const [cfResetSignal, setCfResetSignal] = useState<number>(0);

  const cooldownExpired = useExpiryReached(cooldownUntilMs);
  const cooldownSec =
    cooldownUntilMs && !cooldownExpired
      ? Math.max(1, Math.ceil((cooldownUntilMs - Date.now()) / 1000))
      : 0;

  const setCooldownSeconds = useCallback((seconds: number) => {
    const safe = Math.max(0, Math.floor(seconds));
    setCooldownUntilMs(safe > 0 ? Date.now() + safe * 1000 : null);
  }, []);

  const [statusData, setStatusData] = useState<EcoStatusResponse | null>(() => peekFreshEcoStatus("weavetok"));
  const [loading, setLoading] = useState<boolean>(false);
  const [checkingTarget, setCheckingTarget] = useState<boolean>(false);
  const [refreshingRecords, setRefreshingRecords] = useState<boolean>(false);
  const [sendingOtp, setSendingOtp] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [inlineSuccess, setInlineSuccess] = useState<string | null>(null);
  const submittingRef = useRef<boolean>(false);
  const sendingOtpLockRef = useRef<boolean>(false);
  const sendOtpSeqRef = useRef<number>(0);
  const hasLoadedStatusRef = useRef<boolean>(Boolean(peekFreshEcoStatus("weavetok")));
  const statusRequestSeqRef = useRef<number>(0);

  const invalidateOtpAndResetCf = useCallback(() => {
    sendOtpSeqRef.current += 1;
    setOtpId("");
    setOtpCode("");
    setOtpStageActive(false);
    setCfChallengeOpen(false);
    setCfSendFailed(false);
    setCfErrorMessage(null);
    setCfResetSignal((prev) => prev + 1);
  }, []);

  useEffect(() => {
    if (open) {
      setTargetSite("weavetok");
      setAmountInput("");
      setFundSource(defaultFundSource);
      setInlineError(null);
      setInlineSuccess(null);
      setCooldownUntilMs(null);
      setRetryingId(null);
      invalidateOtpAndResetCf();
      const warm = peekFreshEcoStatus("weavetok");
      if (warm) {
        hasLoadedStatusRef.current = true;
        setStatusData(warm);
      }
    } else {
      statusRequestSeqRef.current += 1;
      sendOtpSeqRef.current += 1;
      setLoading(false);
      setCheckingTarget(false);
      setRefreshingRecords(false);
    }
  }, [open, defaultFundSource, invalidateOtpAndResetCf]);

  const loadStatus = useCallback(
    async (siteToCheck?: EcoTargetSite, options?: { fromRecordsRefresh?: boolean }) => {
      const target = siteToCheck ?? targetSite;
      const reqSeq = ++statusRequestSeqRef.current;
      const isInitialLoad = !hasLoadedStatusRef.current && !options?.fromRecordsRefresh;
      if (options?.fromRecordsRefresh) {
        setRefreshingRecords(true);
      } else if (isInitialLoad) {
        setLoading(true);
      } else {
        setCheckingTarget(true);
      }
      setInlineError(null);
      try {
        const res = await fetch(`/api/eco-transfer/status?targetSite=${encodeURIComponent(target)}`, {
          cache: "no-store",
        });
        const json = (await res.json().catch(() => null)) as EcoStatusResponse | null;
        if (reqSeq !== statusRequestSeqRef.current) return;
        if (!res.ok || !json) {
          throw new Error(json?.error || "读取跨站划转状态失败，请稍后重试");
        }
        hasLoadedStatusRef.current = true;
        ecoStatusMemoryCache.set(target, { data: json, savedAt: Date.now() });
        setStatusData(json);
      } catch (err) {
        if (reqSeq !== statusRequestSeqRef.current) return;
        setInlineError(err instanceof Error ? err.message : "读取跨站划转状态失败，请稍后重试");
      } finally {
        if (reqSeq === statusRequestSeqRef.current) {
          setLoading(false);
          setCheckingTarget(false);
          setRefreshingRecords(false);
        }
      }
    },
    [targetSite],
  );

  useEffect(() => {
    if (open) {
      void loadStatus(targetSite);
    }
  }, [open, targetSite, loadStatus]);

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
    statusData?.targetCheck?.targetSite === targetSite &&
      statusData.targetCheck.checked &&
      statusData.targetCheck.exists &&
      statusData.targetCheck.emailVerified &&
      statusData.targetCheck.canReceive,
  );

  const activePendingCount =
    typeof statusData?.targetCheck?.activePendingCount === "number" &&
    Number.isInteger(statusData.targetCheck.activePendingCount) &&
    statusData.targetCheck.activePendingCount >= 0
      ? statusData.targetCheck.activePendingCount
      : null;
  const maxPendingPerEmail =
    typeof statusData?.targetCheck?.maxPendingPerEmail === "number" &&
    Number.isInteger(statusData.targetCheck.maxPendingPerEmail) &&
    statusData.targetCheck.maxPendingPerEmail > 0
      ? statusData.targetCheck.maxPendingPerEmail
      : null;
  const pendingAuditLimitReached = Boolean(
    activePendingCount !== null &&
      maxPendingPerEmail !== null &&
      activePendingCount >= maxPendingPerEmail,
  );

  const amountValidationError = useMemo(() => {
    const trimmed = amountInput.trim();
    if (!trimmed) return null;
    if (parsedCents === null) {
      return "金额格式无效，最多支持 2 位小数（例如 40.00）。";
    }
    if (parsedCents < minCents || parsedCents > maxCents) {
      return `单笔划转金额须在 ¥${(minCents / 100).toFixed(2)} 至 ¥${(maxCents / 100).toFixed(2)} 之间。`;
    }
    if (parsedCents > availableCents) {
      return `输入金额超出当前可转上限 ${formatCents(availableCents)}。`;
    }
    return null;
  }, [amountInput, parsedCents, minCents, maxCents, availableCents]);

  const amountValid = Boolean(amountInput.trim() && parsedCents !== null && !amountValidationError);

  const turnstileSiteKey = statusData?.turnstileSiteKey?.trim() || "";
  const cfEnabled = Boolean(statusData?.turnstileEnabled && turnstileSiteKey);

  const formReadyForOtp = Boolean(
    statusData?.enabled &&
      statusData.emailVerified &&
      !statusData.eligibility?.inEmailCooldown &&
      targetReady &&
      !pendingAuditLimitReached &&
      amountValid,
  );

  const canSendOtpWithoutCf = Boolean(!cfEnabled && formReadyForOtp && cooldownSec === 0 && !sendingOtp);
  const showOtpOverlay = cfEnabled ? Boolean(otpStageActive && otpId) : true;

  const canSubmit = Boolean(
    formReadyForOtp &&
      otpId &&
      /^[0-9]{6}$/.test(otpCode.trim()) &&
      !submitting,
  );

  const maskedOwnEmail = useMemo(() => maskEmailDisplay(statusData?.email), [statusData?.email]);
  const maskedTargetAccount = useMemo(
    () => maskEmailDisplay(statusData?.targetCheck?.accountMasked || statusData?.email),
    [statusData?.targetCheck?.accountMasked, statusData?.email],
  );

  const sendOtpWithOptionalToken = useCallback(
    async (turnstileToken?: string) => {
      if (!formReadyForOtp || parsedCents === null || sendingOtpLockRef.current) return;
      if (cooldownSec > 0) return;

      sendingOtpLockRef.current = true;
      const reqSeq = ++sendOtpSeqRef.current;
      setSendingOtp(true);
      setInlineError(null);
      setInlineSuccess(null);
      try {
        const res = await fetch("/api/eco-transfer/send-otp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            targetSite,
            fundSource,
            amountCents: parsedCents,
            ...(turnstileToken ? { turnstileToken } : {}),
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

        if (reqSeq !== sendOtpSeqRef.current) {
          if (typeof json?.waitSeconds === "number" && json.waitSeconds > 0) {
            setCooldownSeconds(json.waitSeconds);
          } else if (res.ok && json?.ok) {
            setCooldownSeconds(json.cooldownSeconds ?? 60);
          }
          return;
        }

        if (!res.ok || !json?.ok || !json.otpId) {
          const errMessage = json?.error || "发送确认码失败，请稍后重试";
          if (typeof json?.waitSeconds === "number" && json.waitSeconds > 0) {
            setCooldownSeconds(json.waitSeconds);
          }
          if (cfEnabled) {
            // Never auto-increment cfResetSignal on /send-otp failure (prevents infinite auto-retry loops).
            // Unmount Turnstile into a manual retry state while preserving cooldownSec and error display.
            setOtpId("");
            setOtpCode("");
            setOtpStageActive(false);
            setCfChallengeOpen(false);
            setCfSendFailed(true);
            setCfErrorMessage(errMessage);
          }
          throw new Error(errMessage);
        }

        setOtpId(json.otpId);
        setOtpCode("");
        setOtpStageActive(true);
        setCfChallengeOpen(false);
        setCfSendFailed(false);
        setCfErrorMessage(null);
        setCooldownSeconds(json.cooldownSeconds ?? 60);
        const okMsg = json.message || "6 位划转确认码已发送至绑定邮箱";
        setInlineSuccess(okMsg);
        toast.success(okMsg);
      } catch (err) {
        if (reqSeq !== sendOtpSeqRef.current) return;
        const msg = err instanceof Error ? err.message : "发送确认码失败，请稍后重试";
        if (cfEnabled) {
          setCfChallengeOpen(false);
          setCfSendFailed(true);
          setCfErrorMessage(msg);
        }
        setInlineError(msg);
        toast.error(msg);
      } finally {
        sendingOtpLockRef.current = false;
        if (reqSeq === sendOtpSeqRef.current) {
          setSendingOtp(false);
        } else {
          setSendingOtp(false);
        }
      }
    },
    [cfEnabled, cooldownSec, formReadyForOtp, fundSource, parsedCents, setCooldownSeconds, targetSite],
  );

  const handleTurnstileVerify = useCallback(
    (token: string) => {
      if (!token) return;
      void sendOtpWithOptionalToken(token);
    },
    [sendOtpWithOptionalToken],
  );

  const handleTurnstileExpire = useCallback(() => {
    if (!otpStageActive && !sendingOtp) {
      setCfChallengeOpen(false);
      setCfSendFailed(true);
      setCfErrorMessage("人机验证已过期，请点击下方「重新验证」按钮。");
    }
  }, [otpStageActive, sendingOtp]);

  const handleOpenCfChallenge = useCallback(() => {
    if (!formReadyForOtp || cooldownSec > 0 || sendingOtp) return;
    setInlineError(null);
    setInlineSuccess(null);
    setCfSendFailed(false);
    setCfErrorMessage(null);
    setCfChallengeOpen(true);
  }, [cooldownSec, formReadyForOtp, sendingOtp]);

  const handleResendOrReturnToCf = useCallback(() => {
    if (cooldownSec > 0 || sendingOtp) return;
    if (cfEnabled) {
      // Clear stale OTP & explicitly open a fresh Turnstile challenge upon user click.
      setInlineError(null);
      setInlineSuccess(null);
      setOtpId("");
      setOtpCode("");
      setOtpStageActive(false);
      setCfSendFailed(false);
      setCfErrorMessage(null);
      setCfChallengeOpen(true);
      setCfResetSignal((prev) => prev + 1);
      return;
    }
    void sendOtpWithOptionalToken();
  }, [cfEnabled, cooldownSec, sendOtpWithOptionalToken, sendingOtp]);

  const handleSubmit = async () => {
    if (submittingRef.current || !canSubmit || parsedCents === null) return;
    submittingRef.current = true;
    setSubmitting(true);
    setInlineError(null);
    setInlineSuccess(null);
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

      const doneMsg = json.pendingSync
        ? json.message || "资金已安全冻结，审核推送延迟，请稍后点击重试同步"
        : json.message || "余额已冻结并提交人工审核";

      if (json.pendingSync) {
        toast.warning(doneMsg);
      } else {
        toast.success(doneMsg);
      }

      setInlineSuccess(doneMsg);
      setAmountInput("");
      invalidateOtpAndResetCf();
      notifyAccountBalanceUpdated();
      onCompleted?.();
      await loadStatus(targetSite, { fromRecordsRefresh: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "提交单向划转失败，请稍后重试";
      setInlineError(msg);
      toast.error(msg);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleRetrySync = async (transferId: string) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setRetryingId(transferId);
    setInlineError(null);
    setInlineSuccess(null);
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
      const okMsg = json.message || "已重新同步至审核枢纽";
      setInlineSuccess(okMsg);
      toast.success(okMsg);
      notifyAccountBalanceUpdated();
      onCompleted?.();
      await loadStatus(targetSite, { fromRecordsRefresh: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "重试同步失败，请稍后重试";
      setInlineError(msg);
      toast.error(msg);
    } finally {
      submittingRef.current = false;
      setRetryingId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="eco-transfer-out-modal"
        className="max-h-[92vh] w-[calc(100vw-24px)] max-w-5xl overflow-y-auto rounded-2xl p-5 sm:p-6"
      >
        <DialogHeader className="border-b border-slate-200/80 pb-3.5">
          <DialogTitle className="flex flex-wrap items-center gap-2 text-base sm:text-lg">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-orange-100 text-primary">
              <ArrowUpRight className="h-4 w-4" />
            </span>
            <span>生态余额单向转出</span>
            <span className="inline-flex items-center rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#C24D18]">
              单向只出不进
            </span>
          </DialogTitle>
          <DialogDescription className="text-xs leading-5 sm:text-sm">
            将本站实充余额或满 72 小时已解冻返佣，单向划转至本人完全相同已验证邮箱的 Weave Tok 或奶芙云账号（仅出不进）。
          </DialogDescription>
        </DialogHeader>

        <div
          data-testid="eco-transfer-split-layout"
          className="grid grid-cols-1 gap-5 pt-2 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.9fr)] lg:items-start"
        >
          {/* 左侧：发起单向转出表单 */}
          <div data-testid="eco-transfer-left-panel" className="min-w-0 space-y-4">
            {!statusData ? (
              loading || !inlineError ? (
                <div
                  data-testid="eco-transfer-initial-skeleton"
                  role="status"
                  aria-label="正在同步跨站划转状态"
                  className="min-w-0 space-y-4"
                >
                  {/* 1. 目标站点选择 1:1 等高暖瓷骨架 */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="catalog-placeholder h-4 w-44 rounded-md border border-[#EAD8C8]/70" />
                      <div className="catalog-placeholder h-3.5 w-32 rounded-md border border-[#EAD8C8]/60" style={{ animationDelay: "45ms" }} />
                    </div>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div className="catalog-placeholder h-[62px] rounded-xl border border-[#EAD8C8]/75" style={{ animationDelay: "60ms" }} />
                      <div className="catalog-placeholder h-[62px] rounded-xl border border-[#EAD8C8]/75" style={{ animationDelay: "95ms" }} />
                    </div>
                    <div className="catalog-placeholder h-[38px] rounded-xl border border-[#EAD8C8]/70" style={{ animationDelay: "125ms" }} />
                  </div>

                  {/* 2. 资金来源 1:1 等高双卡骨架 */}
                  <div className="space-y-2">
                    <div className="catalog-placeholder h-4 w-36 rounded-md border border-[#EAD8C8]/70" style={{ animationDelay: "150ms" }} />
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div className="catalog-placeholder h-[86px] rounded-xl border border-[#EAD8C8]/75" style={{ animationDelay: "175ms" }} />
                      <div className="catalog-placeholder h-[86px] rounded-xl border border-[#EAD8C8]/75" style={{ animationDelay: "205ms" }} />
                    </div>
                  </div>

                  {/* 3. 划转金额输入框 1:1 等高骨架 */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="catalog-placeholder h-4 w-48 rounded-md border border-[#EAD8C8]/70" style={{ animationDelay: "230ms" }} />
                      <div className="catalog-placeholder h-3.5 w-24 rounded-md border border-[#EAD8C8]/60" style={{ animationDelay: "250ms" }} />
                    </div>
                    <div className="catalog-placeholder h-10 w-full rounded-xl border border-[#EAD8C8]/75" style={{ animationDelay: "270ms" }} />
                  </div>

                  {/* 4. 安全验证框 1:1 等高骨架 */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="catalog-placeholder h-4 w-44 rounded-md border border-[#EAD8C8]/70" style={{ animationDelay: "295ms" }} />
                      <div className="catalog-placeholder h-3.5 w-36 rounded-md border border-[#EAD8C8]/60" style={{ animationDelay: "315ms" }} />
                    </div>
                    <div className="catalog-placeholder min-h-[126px] w-full rounded-xl border border-[#EAD8C8]/75" style={{ animationDelay: "340ms" }} />
                  </div>

                  {/* 底部操作栏等高占位 */}
                  <div className="flex items-center justify-end gap-2 border-t border-[#EAD8C8]/70 pt-3">
                    <div className="catalog-placeholder h-10 w-16 rounded-xl border border-[#EAD8C8]/70" />
                    <div className="catalog-placeholder h-10 w-44 rounded-xl border border-[#EAD8C8]/75" style={{ animationDelay: "60ms" }} />
                  </div>
                </div>
              ) : (
                <div className="space-y-3 rounded-xl border border-red-200 bg-red-50/80 p-4 text-xs text-red-700">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{inlineError || "读取跨站划转状态失败，请稍后重试"}</span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void loadStatus(targetSite)}
                    className="h-8 rounded-lg bg-white text-xs"
                  >
                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                    重新加载
                  </Button>
                </div>
              )
            ) : (
              <>
            {/* 1. 目标站点选择（严格白名单：Weave Tok / 奶芙云，标注单向只出不进） */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-700">
                <span className="inline-flex items-center gap-1.5">
                  <span>1. 转出目标站点（仅本人同邮箱）</span>
                </span>
                <span className="font-mono text-[11px] font-normal text-slate-500">
                  本人邮箱：{maskedOwnEmail}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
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
                          setInlineError(null);
                          setInlineSuccess(null);
                          invalidateOtpAndResetCf();
                        }
                      }}
                      className={cn(
                        "rounded-xl border px-3.5 py-2.5 text-left transition",
                        active
                          ? "border-primary bg-orange-50/80 shadow-sm"
                          : "border-slate-200 bg-white hover:border-orange-200",
                      )}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-sm font-bold text-slate-900">{item.name}</span>
                        <span className="rounded-md bg-orange-100/80 px-1.5 py-0.5 text-[10px] font-semibold text-[#C24D18]">
                          仅出
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">{item.subtitle}</div>
                    </button>
                  );
                })}
              </div>

              {statusData?.enabled ? (
                <div
                  data-testid="eco-target-verification-status"
                  className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/75 px-3 py-2 text-xs"
                >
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
                          同邮箱已核验：{maskedTargetAccount}
                        </span>
                        {activePendingCount !== null && maxPendingPerEmail !== null ? (
                          <span
                            data-testid="eco-pending-audit-quota"
                            className={cn(
                              "ml-1 shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
                              pendingAuditLimitReached
                                ? "bg-rose-100 text-rose-700"
                                : "bg-slate-200/80 text-slate-700",
                            )}
                          >
                            待审 {activePendingCount}/{maxPendingPerEmail}
                          </span>
                        ) : null}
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
              {statusData?.enabled && pendingAuditLimitReached ? (
                <div
                  data-testid="eco-pending-audit-limit-banner"
                  className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50/90 px-3 py-2 text-xs text-rose-700"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    当前邮箱在审核枢纽已有 {activePendingCount}/{maxPendingPerEmail} 笔待审跨站划转，已达并发上限，请等待现有待审单处理完成后再提交新申请。
                  </span>
                </div>
              ) : null}
            </div>

            {/* 2. 单笔单源资金来源单选卡 */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-700">
                <span>2. 选择资金来源（单笔单源）</span>
                {statusData?.eligibility?.pendingAuditCents ? (
                  <span className="font-normal text-amber-700">
                    审核冻结中 {formatCents(statusData.eligibility.pendingAuditCents)}
                  </span>
                ) : null}
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  data-testid="eco-source-paid_balance"
                  onClick={() => {
                    if (fundSource !== "paid_balance") {
                      setFundSource("paid_balance");
                      setInlineError(null);
                      setInlineSuccess(null);
                      invalidateOtpAndResetCf();
                    }
                  }}
                  className={cn(
                    "rounded-xl border px-3.5 py-2.5 text-left transition",
                    fundSource === "paid_balance"
                      ? "border-primary bg-orange-50/80 shadow-sm"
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
                      setInlineError(null);
                      setInlineSuccess(null);
                      invalidateOtpAndResetCf();
                    }
                  }}
                  className={cn(
                    "rounded-xl border px-3.5 py-2.5 text-left transition",
                    fundSource === "matured_commission"
                      ? "border-primary bg-orange-50/80 shadow-sm"
                      : "border-slate-200 bg-white hover:border-orange-200",
                  )}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                    <span>满 72h 可转返佣</span>
                  </div>
                  <div className="mt-1 text-base font-bold tabular-nums text-slate-950">
                    {formatCents(statusData?.eligibility?.maturedCommissionCents)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    72h 冻结中 {formatCents(statusData?.eligibility?.frozenCommissionCents)}
                  </div>
                </button>
              </div>
            </div>

            {/* 3. 转出金额输入（¥1.00 ~ ¥200.00，严格最多 2 位小数） */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-700">3. 划转金额（单笔 ¥1.00 ～ ¥200.00）</span>
                <span className="text-slate-500">可转上限 {formatCents(availableCents)}</span>
              </div>
              <Input
                type="text"
                inputMode="decimal"
                placeholder="输入人民币金额，最多 2 位小数，如 40.00"
                value={amountInput}
                onChange={(e) => {
                  const next = e.target.value;
                  if (next !== amountInput) {
                    setAmountInput(next);
                    setInlineError(null);
                    setInlineSuccess(null);
                    invalidateOtpAndResetCf();
                  }
                }}
                className="h-10 rounded-xl tabular-nums"
              />
              {amountValidationError ? (
                <p className="text-[11px] text-rose-600">{amountValidationError}</p>
              ) : null}
            </div>

            {/* 4. 先过 CF → 过了 CF 邮箱验证码原地覆盖 CF 内容框（未配置 CF 时平滑降级） */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-700">4. 安全验证与 6 位邮箱确认码</span>
                <span className="text-slate-500">绑定本次目标与金额 · 5 分钟有效</span>
              </div>

              <div
                data-testid="eco-otp-verification-box"
                className="relative min-h-[126px] overflow-hidden rounded-xl border border-orange-200/80 bg-orange-50/35 p-3.5"
              >
                {cfEnabled ? (
                  showOtpOverlay ? (
                    /* 邮箱验证码层（CF 验签发码通过后条件切换，彻底卸载 TurnstileWidget 防止后台复活偷发新码） */
                    <div
                      data-testid="eco-otp-overlay-stage"
                      className="transition-[transform,opacity] duration-200 ease-out"
                    >
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-800">6 位邮箱一次性确认码</span>
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                          <ShieldCheck className="h-3 w-3" />
                          <span>人机验证已通过</span>
                          <button
                            type="button"
                            data-testid="eco-cf-reverify-btn"
                            disabled={cooldownSec > 0 || sendingOtp}
                            onClick={handleResendOrReturnToCf}
                            className="ml-0.5 text-emerald-700 underline hover:text-emerald-900 disabled:cursor-not-allowed disabled:opacity-50 disabled:no-underline"
                          >
                            重验
                          </button>
                        </span>
                      </div>
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <Input
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={6}
                          placeholder="输入邮箱收到的 6 位确认码"
                          value={otpCode}
                          onChange={(e) => setOtpCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
                          className="h-10 rounded-xl bg-white font-mono tracking-widest"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          data-testid="eco-otp-resend-btn"
                          onClick={handleResendOrReturnToCf}
                          disabled={cooldownSec > 0 || sendingOtp}
                          className="h-10 w-full shrink-0 rounded-xl bg-white px-3 text-xs font-semibold sm:w-auto"
                        >
                          <Mail className="mr-1.5 h-3.5 w-3.5" />
                          {cooldownSec > 0 ? (
                            <CountdownTimer
                              expiresAt={cooldownUntilMs}
                              format="seconds"
                              suffix=" 后重发"
                              expiredText="重验并重发"
                            />
                          ) : (
                            "重验并重发"
                          )}
                        </Button>
                      </div>
                      <p className="mt-1.5 text-[11px] text-slate-500">
                        已发送至 {maskedOwnEmail}；修改目标站点、资金来源或金额将自动清空旧码并重新验证。
                      </p>
                    </div>
                  ) : (
                    /* CF 人机验证层（严禁在输入金额时自动挂载，仅在用户手动点击后才挂载 TurnstileWidget） */
                    <div
                      data-testid="eco-cf-stage"
                      className="transition-[transform,opacity] duration-200 ease-out"
                    >
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-700">Cloudflare 人机验证</span>
                        <span className="text-[11px] text-slate-500">
                          {sendingOtp ? "验证已通过，正在发送确认码..." : "通过后自动发码并原地切入输入框"}
                        </span>
                      </div>
                      {!formReadyForOtp ? (
                        <div className="flex min-h-[68px] items-center justify-center rounded-lg border border-dashed border-orange-200 bg-white/80 px-3 py-2.5 text-center text-xs text-slate-500">
                          请先确认上方目标账号并填写有效划转金额，即可解锁人机验证并发送确认码
                        </div>
                      ) : cooldownSec > 0 ? (
                        <div className="space-y-2">
                          {cfSendFailed && cfErrorMessage ? (
                            <div className="flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                              <span>{cfErrorMessage}</span>
                            </div>
                          ) : null}
                          <div className="flex min-h-[68px] items-center justify-center gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2.5 text-xs text-amber-800">
                            <Clock3 className="h-3.5 w-3.5 shrink-0" />
                            <span>
                              <CountdownTimer
                                expiresAt={cooldownUntilMs}
                                format="seconds"
                                prefix="发送冷却中，"
                                suffix=" 后可重新通过人机验证获取确认码"
                                expiredText="冷却已结束，可重新获取确认码"
                              />
                            </span>
                          </div>
                        </div>
                      ) : cfSendFailed ? (
                        <div className="space-y-2.5 rounded-lg border border-red-200 bg-red-50/80 p-3">
                          <div className="flex items-start gap-1.5 text-xs text-red-700">
                            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>{cfErrorMessage || "验证失败或已过期，请点击下方按钮重新完成人机验证"}</span>
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            data-testid="eco-cf-retry-btn"
                            onClick={handleOpenCfChallenge}
                            disabled={cooldownSec > 0 || sendingOtp}
                            className="h-8 rounded-lg bg-white text-xs font-semibold text-primary hover:bg-orange-50"
                          >
                            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                            重新验证
                          </Button>
                        </div>
                      ) : !cfChallengeOpen ? (
                        <div className="flex min-h-[68px] flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-orange-200 bg-white/85 px-3 py-3 text-center">
                          <Button
                            type="button"
                            variant="outline"
                            data-testid="eco-cf-trigger-btn"
                            onClick={handleOpenCfChallenge}
                            disabled={!formReadyForOtp || cooldownSec > 0 || sendingOtp}
                            className="h-9 rounded-xl border-orange-300 bg-orange-50/70 px-4 text-xs font-semibold text-primary hover:bg-orange-100"
                          >
                            <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
                            人机验证并发送确认码
                          </Button>
                          <p className="text-[11px] text-slate-500">
                            核对好上方金额后点击，将在原地展开 Cloudflare 人机验证并发送 6 位邮箱确认码
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <TurnstileWidget
                            siteKey={turnstileSiteKey}
                            resetSignal={cfResetSignal}
                            onVerify={handleTurnstileVerify}
                            onExpire={handleTurnstileExpire}
                          />
                          {sendingOtp ? (
                            <div className="flex items-center gap-1.5 text-[11px] font-medium text-primary">
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              <span>正在服务端校验并发送 6 位邮箱确认码...</span>
                            </div>
                          ) : null}
                        </div>
                      )}
                    </div>
                  )
                ) : (
                  /* 未配置 Turnstile 时平滑降级直接展示邮箱验证码区 */
                  <div data-testid="eco-otp-fallback-stage" className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-800">6 位邮箱一次性确认码</span>
                      <span className="text-[11px] text-slate-500">发送至 {maskedOwnEmail}</span>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <Input
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        placeholder="输入邮箱收到的 6 位确认码"
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
                        className="h-10 rounded-xl bg-white font-mono tracking-widest"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        data-testid="eco-otp-send-fallback-btn"
                        onClick={() => void sendOtpWithOptionalToken()}
                        disabled={!canSendOtpWithoutCf}
                        className="h-10 w-full shrink-0 rounded-xl bg-white px-3.5 text-xs font-semibold sm:w-auto"
                      >
                        {sendingOtp ? (
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Mail className="mr-1.5 h-3.5 w-3.5" />
                        )}
                        {cooldownSec > 0 ? (
                          <CountdownTimer
                            expiresAt={cooldownUntilMs}
                            format="seconds"
                            suffix=" 后重发"
                            expiredText={otpId ? "重新发送" : "获取确认码"}
                          />
                        ) : otpId ? (
                          "重新发送"
                        ) : (
                          "获取确认码"
                        )}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* 状态提示横幅 */}
            <div className="space-y-2">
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
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs leading-5 text-red-700"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{inlineError}</span>
                </div>
              ) : null}

              {inlineSuccess ? (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs leading-5 text-emerald-800"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span>{inlineSuccess}</span>
                </div>
              ) : null}
            </div>

            {/* 底部提交操作区 */}
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200/80 pt-3">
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
              </>
            )}
          </div>

          {/* 右侧：规则说明 + 资金变动记录 */}
          <div data-testid="eco-transfer-right-panel" className="min-w-0 space-y-4">
            {/* ① 置顶「规则说明」卡 */}
            <section
              data-testid="eco-transfer-rules-card"
              className="rounded-2xl border border-orange-200/75 bg-gradient-to-b from-orange-50/65 to-white p-4"
            >
              <div className="mb-2.5 flex items-center gap-2 text-xs font-bold text-slate-900">
                <FileText className="h-4 w-4 text-primary" />
                <span>规则说明</span>
              </div>
              <ul className="space-y-2 text-[11.5px] leading-5 text-slate-600">
                <li className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                  <span>
                    <strong className="font-semibold text-slate-800">本人同邮箱核验：</strong>
                    仅支持转出至与当前 Jianlian 账号完全相同且已验证邮箱的 Weave Tok 或奶芙云账号；本站严格单向只出不进。
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                  <span>
                    <strong className="font-semibold text-slate-800">转入限制：</strong>
                    资金转入目标站后仅限站内消费，不可提现、不可开票、不可再转出。
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                  <span>
                    <strong className="font-semibold text-slate-800">人工终审与超时退回：</strong>
                    提交后金额先在本站冻结并进入人工终审；若审核驳回或超 24 小时未审，系统将自动原路退回至您的 Jianlian 余额。
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                  <span>
                    <strong className="font-semibold text-slate-800">可转资金口径：</strong>
                    单笔 ¥1.00 ～ ¥200.00，实充可用余额不含人工补偿调账，返佣须满 72 小时解冻；72 小时内修改过绑定邮箱处于安全冷静期。
                  </span>
                </li>
              </ul>
            </section>

            {/* ② 下方「资金变动记录」列表 */}
            <section
              data-testid="eco-transfer-records-card"
              className="rounded-2xl border border-slate-200/90 bg-white p-4"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <History className="h-4 w-4 text-primary" />
                  <span>资金变动记录</span>
                  {statusData?.recentTransfers?.length ? (
                    <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                      {statusData.recentTransfers.length}
                    </span>
                  ) : null}
                </div>
                <button
                  type="button"
                  data-testid="eco-records-refresh-btn"
                  onClick={() => void loadStatus(targetSite, { fromRecordsRefresh: true })}
                  disabled={refreshingRecords}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-orange-200 hover:bg-orange-50 hover:text-primary disabled:opacity-50"
                >
                  <RefreshCw className={cn("h-3 w-3", refreshingRecords && "animate-spin")} />
                  <span>刷新</span>
                </button>
              </div>

              {statusData && statusData.recentTransfers.length > 0 ? (
                <div className="max-h-[340px] space-y-2.5 overflow-y-auto pr-1">
                  {statusData.recentTransfers.map((rec) => {
                    const meta = statusMeta(rec);
                    return (
                      <div
                        key={rec.transferId}
                        className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/40 px-3 py-2.5 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900">
                              <span className="inline-flex items-center gap-1">
                                <span>Jianlian</span>
                                <ArrowRight className="h-3 w-3 text-slate-400" />
                                <span>{targetLabel(rec.targetSite)}</span>
                              </span>
                              <span className="tabular-nums font-bold text-primary">
                                {formatCents(rec.amountCents)}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-slate-500">
                              <span className="rounded bg-white px-1.5 py-0.5 ring-1 ring-slate-200/80">
                                {fundSourceLabel(rec.fundSource)}
                              </span>
                              <span className="tabular-nums text-slate-400">
                                {formatBeijingTime(rec.createdAt)}
                              </span>
                            </div>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <span
                              className={cn(
                                "rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                                meta.className,
                              )}
                            >
                              {meta.label}
                            </span>
                            {meta.detail ? (
                              <span className="text-[10px] text-slate-500">{meta.detail}</span>
                            ) : null}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/60 pt-1.5">
                          <span className="truncate font-mono text-[10px] text-slate-400" title={rec.transferId}>
                            {rec.transferId}
                          </span>
                          {rec.status === "pending_audit" && !rec.hubSubmitted ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              data-testid={`eco-retry-${rec.transferId}`}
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
              ) : (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-4 py-8 text-center">
                  <History className="mb-1.5 h-5 w-5 text-slate-300" />
                  <p className="text-xs font-medium text-slate-500">暂无跨站单向划转记录</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    发起转出后，此处将实时展示审核状态与资金变动明细
                  </p>
                </div>
              )}
            </section>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
