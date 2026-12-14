"use client";

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Headphones, Info, ShieldAlert, Wallet, WalletCards, Check, Clock3, Coins, FileText } from "lucide-react";
import { toast } from "sonner";
import PublicLayout from "@/components/layout/PublicLayout";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { MarqueePlaceholderInput } from "@/components/ui/MarqueePlaceholderInput";
import {
  calculateRechargeAmounts,
  formatPaymentAmount,
} from "@/lib/payments/channels";
import type { PaymentChannel, PaymentChannelCode, PaymentCurrency, PaymentSubmitForm } from "@/lib/payments/channel-types";
import { submitPaymentForm } from "@/lib/payments/submit-payment-form.mjs";
import {
  canContinueLiuhaoyiRechargePayment,
  isRechargePastDue,
} from "@/lib/payments/recharge-expiry.mjs";
import {
  rechargeStatusLabel,
  type RechargeRecord,
} from "@/lib/payments/recharge-utils";
import {
  calculateExpectedUsdtAmount,
  compareRechargeDecimals,
  parseRequestedCnyAmount,
} from "@/lib/payments/recharge-rate.mjs";
import { cn } from "@/lib/utils";
import { openPublicSupport } from "@/lib/support/open-public-support";
import {
  estimateExternalBuyerFee,
  expectedExternalCashierFeeRateForChannel,
  isOnlineCnyOverLimit,
  ONLINE_CNY_MAXIMUM,
} from "@/lib/payments/online-payment-policy.mjs";
import { rechargeCreditedCny, rechargeDisplayNumber } from "@/lib/account/record-presentation";
import RechargeEmptyState from "@/components/account/RechargeEmptyState";
import RecordLoginState from "@/components/account/RecordLoginState";
import { loadPublicRechargeChannels, peekPublicRechargeChannels } from "@/lib/catalog/public-recharge-channels";
import { publicMainPanelHeightClassName } from "@/components/layout/public-content";
import BalanceTransactionRecords from "@/components/account/BalanceTransactionRecords";
import RechargeRecordTabs from "@/components/account/RechargeRecordTabs";
import RechargeWalletIllustration from "@/components/account/RechargeWalletIllustration";
import RecordLoadingPlaceholder from "@/components/account/RecordLoadingPlaceholder";
import { accountRecordPreload, AccountRecordsError } from "@/lib/account/record-preload";
import { useAccountRecordIdentity } from "@/hooks/use-account-record-identity";
import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import channelGridStyles from "./RechargeChannelGrid.module.css";
import { usePaymentCardTilt } from "@/hooks/use-payment-card-tilt";
import { createSafeUuid, safeSessionStorageGet, safeSessionStorageSet } from "@/lib/browser/safe-storage";
import { fetchWithTimeout } from "@/lib/network/fetch-with-timeout";
import { formatPromptMessageLines } from "@/lib/ui/format-prompt-lines.mjs";
import type { ClientPaymentLimitProfile } from "@/components/checkout/CheckoutDialogs";

type RechargeRiskDialogState = {
  kind: "limit_exceeded" | "new_account_risk" | "fiat_blocked" | "risk_blocked";
  title: string;
  message: string;
  limitCny?: number | null;
  tierLabel?: string | null;
  nextTierHint?: string | null;
  isNewAccountRisk?: boolean;
};

type RechargeListError = {
  message: string;
  code: string;
  requestId: string;
};

type RechargeRate = {
  effectiveDate: string;
  marketRate: string;
  settlementRate: string;
  source: string;
  effectiveAt: string;
};

const RECHARGE_RETURN_TO_STORAGE_KEY = "jianlian_recharge_return_to";

function sanitizeRechargeReturnTo(raw: string | null | undefined): string {
  const value = String(raw ?? "").trim();
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return "";
  }
  return value;
}

const CHANNEL_PRESENTATION = [
  { code: "alipay", name: "支付宝", description: "即时到账", icon: "/assets/alipay-icon.jpg" },
  { code: "wechat", name: "微信支付", description: "即时到账", icon: "/assets/wechat-pay-icon.jpg" },
  { code: "usdt_bep20", name: "USDT BEP20", description: "即时到账·免手续费", icon: "/assets/usdt-bep20-icon.jpg" },
  { code: "usdt_trc20", name: "USDT TRC20", description: "即时到账·免手续费", icon: "/assets/usdt-trc20-icon.jpg" },
] as const;

export default function AccountRechargeContent() {
  const channelTilt = usePaymentCardTilt();
  const { isMobile } = useMobileStorefront();
  const router = useRouter();
  const recordIdentity = useAccountRecordIdentity();
  const [paymentChannels, setPaymentChannels] = useState<PaymentChannel[]>(() => peekPublicRechargeChannels() ?? []);
  const [selectedChannelCode, setSelectedChannelCode] = useState<PaymentChannelCode | null>(() => CHANNEL_PRESENTATION.find((item) => peekPublicRechargeChannels()?.some((channel) => channel.code === item.code))?.code ?? null);
  const [channelsLoading, setChannelsLoading] = useState(() => !peekPublicRechargeChannels());
  const [channelsError, setChannelsError] = useState<string | null>(null);
  const [amountText, setAmountText] = useState("");
  const [returnTo, setReturnTo] = useState("");
  const [customerNote, setCustomerNote] = useState("");
  const clientRequestIdRef = useRef<string | null>(null);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [records, setRecords] = useState<RechargeRecord[]>(() => accountRecordPreload.peek<RechargeRecord>("recharges", 1)?.data ?? []);
  const [recordsLoading, setRecordsLoading] = useState(() => !accountRecordPreload.peek("recharges", 1));
  const [recordViewKey, setRecordViewKey] = useState(() => accountRecordPreload.peek("recharges", 1) ? `${accountRecordPreload.getSnapshot().epoch}:1` : "");
  const recordRequestId = useRef(0);
  const [recordsError, setRecordsError] = useState<RechargeListError | null>(null);
  const [recordPage, setRecordPage] = useState(1);
  const [recordCount, setRecordCount] = useState(() => accountRecordPreload.peek("recharges", 1)?.count ?? 0);
  const [dailyRate, setDailyRate] = useState<RechargeRate | null>(null);
  const [rateError, setRateError] = useState<string | null>(null);
  const [amountLimitDialogOpen, setAmountLimitDialogOpen] = useState(false);
  const [paymentLimitProfile, setPaymentLimitProfile] = useState<ClientPaymentLimitProfile | null>(null);
  const [rechargeRiskDialog, setRechargeRiskDialog] = useState<RechargeRiskDialogState | null>(null);
  const [historyNowTick, setHistoryNowTick] = useState(0);
  const [historyTab, setHistoryTab] = useState<"recharges" | "balance">("recharges");
  const visibleChannels = paymentChannels.filter((channel) => CHANNEL_PRESENTATION.some((item) => item.code === channel.code));

  const selectedChannel =
    visibleChannels.find((channel) => channel.code === selectedChannelCode) ?? visibleChannels[0] ?? null;
  const isUsdtCnyRecharge = selectedChannel?.code === "usdt_bep20" || selectedChannel?.code === "usdt_trc20";
  const legacyChannelAmount = isUsdtCnyRecharge ? 0 : Number(amountText) || 0;
  const summary = useMemo(
    () => (selectedChannel && !isUsdtCnyRecharge ? calculateRechargeAmounts(selectedChannel, legacyChannelAmount) : null),
    [legacyChannelAmount, isUsdtCnyRecharge, selectedChannel]
  );
  const requestedCnyAmount = isUsdtCnyRecharge ? parseRequestedCnyAmount(amountText) : null;
  const expectedUsdtAmount = requestedCnyAmount && dailyRate
    ? calculateExpectedUsdtAmount(requestedCnyAmount, dailyRate.settlementRate)
    : null;
  const amountSymbol = !selectedChannel || isUsdtCnyRecharge || selectedChannel.currency === "CNY" ? "¥" : "USDT";
  const minimumComparison = expectedUsdtAmount && selectedChannel
    ? compareRechargeDecimals(expectedUsdtAmount, String(selectedChannel.minimumAmount))
    : null;
  const reachesMin = isUsdtCnyRecharge
    ? minimumComparison !== null && minimumComparison >= 0
    : Boolean(selectedChannel && summary && summary.amount > 0 && summary.payableAmount >= selectedChannel.minimumAmount);
  const hasValidAmount = isUsdtCnyRecharge
    ? Boolean(requestedCnyAmount && expectedUsdtAmount && dailyRate && reachesMin)
    : Boolean(summary && summary.amount > 0 && reachesMin);
  const isFiatOnlineChannel = Boolean(
    selectedChannel && !isUsdtCnyRecharge && selectedChannel.currency === "CNY"
  );
  const effectiveSingleLimitCny = paymentLimitProfile?.singleLimitCny ?? ONLINE_CNY_MAXIMUM;
  const maximumAmount = isFiatOnlineChannel ? effectiveSingleLimitCny : selectedChannel?.maximumAmount;
  const externalFeeRate = expectedExternalCashierFeeRateForChannel(selectedChannel?.code);
  const totalFeePercent = Number((((selectedChannel?.feeRate ?? 0) + externalFeeRate) * 100).toFixed(2));
  const maxPrincipalForCap = String(effectiveSingleLimitCny);
  const externalBuyerFee = selectedChannel && !isUsdtCnyRecharge && selectedChannel.currency === "CNY"
    && ["snpay", "liuhaoyi"].includes(selectedChannel.provider) && selectedChannel.providerExternalFeeDisclosure
    ? estimateExternalBuyerFee(amountText, selectedChannel.feeRate, externalFeeRate) : null;
  const channelOverLimit = Boolean(
    isFiatOnlineChannel
      ? (summary && summary.amount > 0 && isOnlineCnyOverLimit(amountText, effectiveSingleLimitCny))
      : (summary && typeof maximumAmount === "number" && Number.isFinite(maximumAmount) && summary.payableAmount > maximumAmount)
  );
  // Allow the primary button to explain the limit; createRecharge returns
  // before fetch when over-limit. Never silently leave an unusable button.
  const canSubmit = Boolean(selectedChannel?.enabled && hasValidAmount && !isSubmitting);
  const summaryReady = Boolean(selectedChannel && (isUsdtCnyRecharge ? requestedCnyAmount && expectedUsdtAmount && dailyRate : summary && summary.amount > 0));
  const isInvoiceChannel = selectedChannel?.code === "alipay_invoice";
  const feeDisplay = !summaryReady
    ? "/"
    : isUsdtCnyRecharge
      ? "0"
      : externalBuyerFee
        ? `¥${externalBuyerFee.totalFeeEstimate}`
        : summary
          ? formatPaymentAmount(summary.fee, selectedChannel!.currency)
          : "/";
  const payableDisplay = !summaryReady
    ? "/"
    : isUsdtCnyRecharge
      ? `${expectedUsdtAmount} USDT`
      : externalBuyerFee
        ? `¥${externalBuyerFee.cashierTotalEstimate}`
        : summary
          ? formatPaymentAmount(summary.payableAmount, selectedChannel!.currency)
          : "/";
  const arrivalDisplay = !summaryReady ? "/" : isUsdtCnyRecharge ? formatPaymentAmount(Number(requestedCnyAmount), "CNY") : summary ? formatPaymentAmount(summary.arrivalAmount, selectedChannel!.currency) : "/";

  const loadRecords = useCallback(async (page: number, force = false) => {
    const requestId = ++recordRequestId.current;
    if (recordIdentity.status !== "signed-in") return;
    const epoch = recordIdentity.epoch;
    const viewKey = `${epoch}:${page}`;
    const cached = !force && accountRecordPreload.peek<RechargeRecord>("recharges", page);
    setRecordsError(null);
    if (cached) {
      setRecords(cached.data); setRecordCount(cached.count);
      setRecordViewKey(viewKey); setRecordsLoading(false);
      return;
    }
    setRecordsLoading(true);
    try {
      const result = await accountRecordPreload.load<RechargeRecord>("recharges", page, force);
      if (requestId !== recordRequestId.current || accountRecordPreload.getSnapshot().epoch !== epoch) return;
      setRecords(result.data);
      setRecordCount(result.count);
      setRecordViewKey(viewKey);
      setRecordsError(null);
    } catch (cause) {
      if (requestId !== recordRequestId.current || accountRecordPreload.getSnapshot().epoch !== epoch) return;
      const error = cause instanceof AccountRecordsError ? cause : null;
      setRecords([]); setRecordCount(0); setRecordViewKey(viewKey);
      setRecordsError({
        message: error?.status === 503 ? "充值记录服务暂不可用，请稍后重试。" : error?.message ?? "充值记录加载失败，请稍后重试",
        code: error?.code || "RECHARGE_DB_QUERY_FAILED",
        requestId: error?.requestId ?? "未生成",
      });
    } finally {
      if (requestId === recordRequestId.current) setRecordsLoading(false);
    }
  }, [recordIdentity.epoch, recordIdentity.status]);

  useEffect(() => () => { recordRequestId.current++; }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const nextReturnTo = sanitizeRechargeReturnTo(params.get("returnTo"));
    if (nextReturnTo) {
      setReturnTo(nextReturnTo);
      safeSessionStorageSet(RECHARGE_RETURN_TO_STORAGE_KEY, nextReturnTo);
    } else {
      const storedReturnTo = sanitizeRechargeReturnTo(safeSessionStorageGet(RECHARGE_RETURN_TO_STORAGE_KEY));
      if (storedReturnTo) setReturnTo(storedReturnTo);
    }

    const rawAmount = params.get("amount")?.trim() ?? "";
    const parsedAmount = Number(rawAmount);
    if (rawAmount && Number.isFinite(parsedAmount) && parsedAmount > 0 && parsedAmount <= 100000) {
      const normalized = (Math.ceil(parsedAmount * 100) / 100).toFixed(2).replace(/\.00$/, "");
      setAmountText((current) => current.trim() || normalized);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const load = async (initial = false) => {
      if (initial && !peekPublicRechargeChannels()) setChannelsLoading(true);
      setChannelsError(null);
      try {
        const channels = await loadPublicRechargeChannels();
        if (!active) return;
        setPaymentChannels(channels);
        setSelectedChannelCode((current) => current && channels.some((channel) => channel.code === current)
          ? current : CHANNEL_PRESENTATION.find((item) => channels.some((channel) => channel.code === item.code))?.code ?? null);
      } catch (error) {
        if (active) {
          setPaymentChannels([]);
          setSelectedChannelCode(null);
          setChannelsError(getClientErrorMessage(error, "支付渠道加载失败，请稍后重试"));
        }
      } finally {
        if (active) setChannelsLoading(false);
      }
    };
    void load(true);
    const revalidate = () => { if (document.visibilityState === "visible") void load(); };
    const timer = window.setInterval(revalidate, 15_000);
    window.addEventListener("focus", revalidate);
    document.addEventListener("visibilitychange", revalidate);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", revalidate);
      document.removeEventListener("visibilitychange", revalidate);
    };
  }, []);

  useEffect(() => {
    let active = true;
    void fetch("/api/account/payment-limit", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: { profile?: ClientPaymentLimitProfile } | null) => {
        if (!active || !payload?.profile) return;
        setPaymentLimitProfile(payload.profile);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [recordIdentity.status, recordIdentity.epoch]);

  useEffect(() => {
    void loadRecords(recordPage);
  }, [loadRecords, recordPage]);

  useEffect(() => {
    const revalidate = () => {
      if (document.visibilityState === "visible" && recordIdentity.status === "signed-in" && !accountRecordPreload.peek("recharges", recordPage)) void loadRecords(recordPage);
    };
    window.addEventListener("focus", revalidate);
    document.addEventListener("visibilitychange", revalidate);
    return () => { window.removeEventListener("focus", revalidate); document.removeEventListener("visibilitychange", revalidate); };
  }, [loadRecords, recordPage, recordIdentity.status]);

  useEffect(() => {
    const timer = window.setInterval(() => setHistoryNowTick((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    // A fiat-only or unconfigured form has no exchange-rate calculation to do.
    // Fetch the live rate when an enabled USDT CNY-recharge channel is selected.
    if (!isUsdtCnyRecharge) { setDailyRate(null); setRateError(null);  return; }
    let active = true;
    setRateError(null);
    void fetch("/api/recharges/rate", { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json().catch(() => null) as { rate?: RechargeRate; error?: string } | null;
        if (!response.ok || !payload?.rate) throw new Error(payload?.error ?? "今日充值汇率读取失败");
        if (active) { setDailyRate(payload.rate); setRateError(null); }
      })
      .catch((error) => { if (active) setRateError(getClientErrorMessage(error, "今日充值汇率读取失败")); });
    return () => { active = false; };
  }, [isUsdtCnyRecharge]);

  const updateAmount = (value: string) => {
    setSubmitMessage(null);
    if (selectedChannel) setAmountText(normalizeAmountInput(value, isUsdtCnyRecharge ? "CNY" : selectedChannel.currency));
    clientRequestIdRef.current = null;
  };

  const selectChannel = (channelCode: PaymentChannelCode) => {
    const channel = paymentChannels.find((item) => item.code === channelCode);
    if (!channel || !channel.enabled) return;
    setSelectedChannelCode(channelCode);
    setSubmitMessage(null);
    clientRequestIdRef.current = null;
  };

  const createRechargeLockRef = useRef(false);

  const createRecharge = async () => {
    if (createRechargeLockRef.current || isSubmitting) return;
    if (!selectedChannel || (!summary && !isUsdtCnyRecharge)) return;
    if (isFiatOnlineChannel && paymentLimitProfile?.blockFiatRecharge) {
      setRechargeRiskDialog({
        kind: "fiat_blocked",
        title: "当前账号暂不支持法币在线充值",
        message: "当前账号已开启微信 / 支付宝充值保护，暂不支持在线法币充值。请联系客服核验解除，或切换 USDT 渠道充值（无上限、免手续费）。",
        limitCny: effectiveSingleLimitCny,
        tierLabel: paymentLimitProfile.tierLabel,
        nextTierHint: paymentLimitProfile.nextTierHint,
        isNewAccountRisk: paymentLimitProfile.newAccountRestricted,
      });
      setAmountLimitDialogOpen(true);
      return;
    }
    if (channelOverLimit) {
      const isNewRestricted = Boolean(paymentLimitProfile?.newAccountRestricted);
      setRechargeRiskDialog({
        kind: isNewRestricted ? "new_account_risk" : "limit_exceeded",
        title: isNewRestricted
          ? `新账号风控保护（单笔上限 ¥${effectiveSingleLimitCny}）`
          : `单笔充值金额超过 ¥${effectiveSingleLimitCny}`,
        message: isNewRestricted
          ? `当前账号处于新号保护期，微信 / 支付宝单笔充值上限为 ¥${effectiveSingleLimitCny}（不含手续费）。请联系客服解除新账号风控，或切换 USDT 渠道充值（无上限、免手续费）。`
          : `当前账号微信 / 支付宝单笔充值上限为 ¥${effectiveSingleLimitCny}（不含手续费）。请拆笔充值、联系客服提额，或切换 USDT 渠道（无上限、免手续费）。`,
        limitCny: effectiveSingleLimitCny,
        tierLabel: paymentLimitProfile?.tierLabel ?? null,
        nextTierHint: paymentLimitProfile?.nextTierHint ?? null,
        isNewAccountRisk: isNewRestricted,
      });
      setAmountLimitDialogOpen(true);
      return;
    }
    if (!canSubmit) return;
    createRechargeLockRef.current = true;
    setIsSubmitting(true);
    setSubmitMessage(null);

    try {
      clientRequestIdRef.current ||= createClientRequestId();
      const response = await fetchWithTimeout("/api/recharges", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel: selectedChannel.code,
          payment_method: selectedChannel.code,
          amount: isUsdtCnyRecharge ? requestedCnyAmount : amountText,
          currency: isUsdtCnyRecharge ? "CNY" : selectedChannel.currency,
          customer_note: customerNote,
          client_request_id: clientRequestIdRef.current,
        }),
      });
      if (response.status === 401) {
        toast.error("登录状态已失效，请重新登录后再充值");
        const nextUrl = typeof window !== "undefined" ? `${window.location.pathname}${window.location.search}` : "/products/account-recharge";
        router.replace(`/login?redirect=${encodeURIComponent(nextUrl)}`);
        return;
      }
      const result = (await response.json().catch(() => null)) as
        | {
            error?: string;
            code?: string;
            rechargeNo?: string;
            paymentType?: string;
            paymentUrl?: string;
            submitForm?: PaymentSubmitForm;
            riskBlocked?: boolean;
            isNewAccountRisk?: boolean;
            limitCny?: number | null;
            tierLabel?: string | null;
            nextTierHint?: string | null;
          }
        | null;

      if (!response.ok) {
        const riskCodes = new Set([
          "RECHARGE_RISK_BLOCKED",
          "ACCOUNT_FIAT_RECHARGE_BLOCKED",
          "ONLINE_PAYMENT_LIMIT_EXCEEDED",
          "LIUHAOYI_AMOUNT_LIMIT_EXCEEDED",
          "PROVIDER_AMOUNT_OR_CHANNEL_UNSUPPORTED",
        ]);
        if (result?.riskBlocked || (result?.code && riskCodes.has(result.code))) {
          const isNewRisk = Boolean(result?.isNewAccountRisk ?? paymentLimitProfile?.newAccountRestricted);
          const resolvedLimit =
            typeof result?.limitCny === "number" && Number.isFinite(result.limitCny)
              ? result.limitCny
              : effectiveSingleLimitCny;
          const isFiatBlocked = result?.code === "ACCOUNT_FIAT_RECHARGE_BLOCKED";
          const isLimitCode =
            result?.code === "ONLINE_PAYMENT_LIMIT_EXCEEDED" ||
            result?.code === "LIUHAOYI_AMOUNT_LIMIT_EXCEEDED" ||
            result?.code === "PROVIDER_AMOUNT_OR_CHANNEL_UNSUPPORTED";
          setRechargeRiskDialog({
            kind: isFiatBlocked
              ? "fiat_blocked"
              : isNewRisk
                ? "new_account_risk"
                : isLimitCode
                  ? "limit_exceeded"
                  : "risk_blocked",
            title: isFiatBlocked
              ? "当前账号暂不支持法币在线充值"
              : isNewRisk
                ? "触发新账号风控保护"
                : isLimitCode
                  ? `单笔充值金额超过 ¥${resolvedLimit}`
                  : "已触发安全风控保护",
            message: result?.error ?? "当前充值触发安全风控保护，请联系客服处理或切换 USDT 渠道充值。",
            limitCny: resolvedLimit,
            tierLabel: result?.tierLabel ?? paymentLimitProfile?.tierLabel ?? null,
            nextTierHint: result?.nextTierHint ?? paymentLimitProfile?.nextTierHint ?? null,
            isNewAccountRisk: isNewRisk,
          });
          setAmountLimitDialogOpen(true);
          return;
        }
        throw new Error(result?.error ?? "充值下单失败，请稍后重试");
      }

      if (result?.rechargeNo) {
        if (returnTo) {
          safeSessionStorageSet(RECHARGE_RETURN_TO_STORAGE_KEY, returnTo);
        }
        if (result.submitForm && submitPaymentForm(result.submitForm)) return;
        if (result.paymentType === "redirect" && result.paymentUrl) {
          window.location.assign(result.paymentUrl);
          return;
        }
        const paymentQuery = new URLSearchParams({ recharge: result.rechargeNo });
        if (returnTo) paymentQuery.set("returnTo", returnTo);
        router.push(`/payment?${paymentQuery.toString()}`);
        return;
      }

      setSubmitMessage("充值单已创建，等待支付渠道返回。");
    } catch (error) {
      toast.error(formatPromptMessageLines(getClientErrorMessage(error)));
    } finally {
      createRechargeLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <PublicLayout mobileNavigationUntilLg contentClassName={cn("max-w-none px-4 py-3 md:px-6", isMobile && "!px-2")}>
      <div
        data-testid="recharge-layout"
        className={cn(
          "mx-auto flex w-full max-w-[1540px] flex-col gap-4 overflow-visible md:min-h-0 md:overflow-hidden",
          !isMobile && "lg:w-[calc(100%-30px)] lg:max-w-[1510px]",
          publicMainPanelHeightClassName,
          isMobile && "!h-auto !min-h-0 !overflow-visible !gap-2.5"
        )}
      >
            <Card data-testid="recharge-notice-glass" className={cn(channelGridStyles.noticeGlass, "order-2 shrink-0 overflow-hidden rounded-2xl md:order-1")}>
              <CardContent className="p-3 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2"><Info className="h-4 w-4 text-primary" /><h2 className="text-base font-semibold leading-6 whitespace-nowrap sm:text-[18px]">充值须知</h2></div>
                  <button type="button" onClick={openPublicSupport} className="inline-flex min-h-8 items-center gap-1.5 rounded-xl border border-orange-200/70 bg-white/80 px-3 py-1.5 text-xs font-medium text-primary shadow-sm transition-colors hover:border-orange-300 hover:bg-orange-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"><Headphones className="h-3.5 w-3.5" /> 在线客服 <ArrowUpRight className="h-3 w-3" /></button>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2.5 text-xs leading-5 text-slate-500 sm:mt-4 sm:gap-3 xl:grid-cols-4">
                  <Notice icon={FileText} title="付款说明"><span className="block">收款页无法显示，请关闭代理后重试。</span><span className="block">二维码超限，请关闭支付页重新获取。</span></Notice>
                  <Notice icon={WalletCards} title="到账与异常"><span className="block">支付成功后，等待1分钟再刷新页面。</span><span className="block">未到账，请发付款截图及用户名给客服。</span></Notice>
                  <Notice icon={Coins} title="余额说明"><span className="block">余额仅限本站商品消费，不支持提现。</span><span className="block">充值前请核对当前登录邮箱与充值金额。</span></Notice>
                  <Notice icon={Clock3} title="费用说明"><span className="block">支付宝 3% · 微信 4.5%（开票 8%）</span><span className="block">USDT (BEP20 / TRC20)：免手续费</span></Notice>
                </div>
              </CardContent>
            </Card>
        <div className={cn("order-1 grid min-w-0 flex-1 gap-4 md:order-2 md:min-h-0 md:grid-cols-[minmax(0,1fr)_minmax(0,calc((100%_-_1rem)/3.1_-_38px))] md:overflow-hidden", isMobile && "!grid-cols-1 !h-auto !overflow-visible !gap-2.5")}>
          <div data-testid="recharge-form-panel" className={cn("min-w-0 md:min-h-0 md:overflow-hidden", isMobile && "!h-auto")}>
            <Card className={cn(channelGridStyles.formGlass, "flex h-full min-w-0 flex-col overflow-hidden rounded-2xl md:overflow-y-auto", isMobile && "!h-auto !overflow-hidden")}>
              <div className={cn(channelGridStyles.hero, "relative flex min-h-[88px] shrink-0 items-center gap-3.5 px-4 py-4 sm:min-h-[112px] sm:gap-4 sm:px-6 sm:py-6", isMobile && "!min-h-0 !px-3 !py-3")}>
                <span data-testid="recharge-header-icon" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-600 ring-1 ring-inset ring-orange-100 sm:h-12 sm:w-12"><Wallet className="h-5 w-5 sm:h-6 sm:w-6" strokeWidth={1.7} /></span>
                <div className={cn("relative z-10 min-w-0", !isMobile && "sm:pr-32")}><h1 className="text-lg font-bold tracking-tight sm:text-2xl">账户充值</h1><p className="mt-1 text-xs leading-5 text-slate-500">请选择可用渠道，填写充值金额，付款信息以创建后的充值单为准。</p></div>
                {!isMobile ? <RechargeWalletIllustration /> : null}
              </div>
              <CardContent className={cn(channelGridStyles.container, "flex min-w-0 flex-1 flex-col p-4 sm:p-6", isMobile && "!p-3")}>

              {returnTo ? (
                <div
                  data-testid="recharge-return-banner"
                  className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-orange-200/90 bg-gradient-to-r from-orange-50 to-amber-50/70 px-3.5 py-2.5 text-xs text-orange-950"
                >
                  <span className="leading-5">
                    已为您带入待支付订单信息，充值到账后可一键返回继续支付原订单。
                  </span>
                  <Button asChild size="sm" className="h-8 shrink-0 rounded-lg px-3 text-xs font-semibold">
                    <Link href={returnTo}>返回继续支付原订单</Link>
                  </Button>
                </div>
              ) : null}

              <h3 className="text-sm font-semibold">选择支付方式</h3>

              <div className={channelGridStyles.grid}>
                {channelsLoading ? (
                  Array.from({ length: 4 }).map((_, index) => (
                    <div
                      key={index}
                      className="catalog-placeholder flex h-[84px] items-center gap-3 rounded-xl border px-3.5"
                      style={{ animationDelay: `${index * 110}ms` }}
                    >
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-50/90">
                        <span className="h-2 w-2 rounded-full bg-[#ea580c]/35" />
                      </div>
                      <div className="flex-1 space-y-2">
                        <div className="h-3.5 w-2/3 rounded-md bg-gradient-to-r from-[#f3e5d7] to-[#faf2ea]" />
                        <div className="h-2.5 w-1/2 rounded-md bg-[#f7eee4]" />
                      </div>
                    </div>
                  ))
                ) : null}
                {!channelsLoading && channelsError ? (
                  <div className="col-span-full rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600">
                    {channelsError}
                  </div>
                ) : null}
                {!channelsLoading && CHANNEL_PRESENTATION.map((item) => {
                  const channel = paymentChannels.find((candidate) => candidate.code === item.code);
                  const selected = Boolean(channel && selectedChannel?.code === channel.code);
                  const disabled = !channel || !channel.enabled || channel.status !== "active";
                  const isUsdtPresentation = item.code === "usdt_bep20" || item.code === "usdt_trc20";
                  const knownExternalFee = channel?.currency === "CNY" && ["snpay", "liuhaoyi"].includes(channel.provider) && Boolean(channel.providerExternalFeeDisclosure);
                  const actualFeeDescription = channel && ((isUsdtPresentation && channel.feeRate !== 0) || (!isUsdtPresentation && !knownExternalFee && channel.feeRate !== 0.03))
                    ? `手续费 ${Number((channel.feeRate * 100).toFixed(2))}%` : item.description;

                  return (
                    <div key={item.code} data-payment-tilt-frame className={cn("min-w-0", isMobile ? "h-[64px]" : "h-[84px]")}>
                    <button
                      {...channelTilt}
                      data-payment-channel={item.code}
                      aria-pressed={selected}
                      type="button"
                      disabled={disabled}
                      onClick={() => { if (channel) selectChannel(channel.code); }}
                      className={cn(
                        channelGridStyles.channelCard,
                        "relative flex w-full min-w-0 items-center rounded-xl border border-slate-200/80 bg-white text-left hover:border-primary/35 disabled:cursor-not-allowed disabled:bg-slate-50/70 disabled:opacity-60",
                        isMobile ? "h-[64px] pl-2 pr-5" : "h-[84px] pl-[13px] pr-2.5",
                        selected &&
                          "border-primary bg-orange-50 ring-1 ring-primary/15"
                      )}
                    >
                      <span className={cn("absolute right-2 top-2 flex h-3.5 w-3.5 items-center justify-center rounded-full border", selected ? "border-orange-500 bg-orange-500 text-white" : "border-slate-300")}>{selected ? <Check className="h-2.5 w-2.5" /> : null}</span>
                      <div className={cn("flex w-full min-w-0 items-center", isMobile ? "gap-1.5" : "gap-2")}>
                        <span data-channel-icon className={cn("flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white shadow-sm", isMobile ? "h-8 w-8 rounded-lg" : "h-[46px] w-[46px]")}>
                            <img
                              src={channel?.iconSrc ?? item.icon}
                              alt=""
                              className="h-full w-full rounded-lg object-cover"
                            />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className={cn("block truncate font-semibold", isMobile ? "text-[12px] leading-4" : "whitespace-nowrap text-[14px] leading-5 sm:text-[16px] sm:leading-[22px]")}>
                            {item.name}
                          </span>
                          <span className={cn("block truncate text-muted-foreground", isMobile ? "mt-0.5 text-[10px] leading-3.5" : "mt-1 whitespace-nowrap text-[12px] leading-[18px]")}>
                            {item.description}{disabled ? " · 未开放" : ""}
                          </span>
                        </span>
                      </div>
                    </button>
                    </div>
                  );
                })}
              </div>

              <div className={cn("order-3 mt-8 flex flex-col border-t border-border/70 pt-6 md:mt-auto md:pt-8", isMobile && "!mt-5 !pt-4")}>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-sm font-medium">
                    <span className="text-red-500">*</span>充值金额
                  </label>
                  {isFiatOnlineChannel && paymentLimitProfile ? (
                    <span className="text-[11px] text-slate-500">
                      {paymentLimitProfile.blockFiatRecharge
                        ? "当前账号暂不支持法币在线充值"
                        : `${paymentLimitProfile.tierLabel} · 单笔上限 ¥${effectiveSingleLimitCny}`}
                    </span>
                  ) : null}
                </div>
                <div className="relative">
                  <span
                    data-no-currency-convert="true"
                    className="pointer-events-none absolute left-4 top-1/2 z-20 -translate-y-1/2 text-sm font-semibold text-muted-foreground"
                  >
                    {amountSymbol}
                  </span>
                  <MarqueePlaceholderInput
                    value={amountText}
                    inputMode="decimal"
                    onChange={(event) => updateAmount(event.target.value)}
                    disabled={!selectedChannel}
                    placeholder={isUsdtCnyRecharge ? "请输入充值金额（CNY）" : selectedChannel ? `请输入充值金额（${selectedChannel.currency}）` : "请先选择支付渠道"}
                    className={cn("h-11", !isUsdtCnyRecharge && selectedChannel?.currency === "USDT" ? "pl-20" : "pl-16", (isUsdtCnyRecharge || selectedChannel?.currency === "CNY") && "pr-16")}
                    overlayClassName={cn(!isUsdtCnyRecharge && selectedChannel?.currency === "USDT" ? "pl-20" : "pl-16", (isUsdtCnyRecharge || selectedChannel?.currency === "CNY") && "pr-16")}
                  />
                  {isUsdtCnyRecharge || selectedChannel?.currency === "CNY" ? (
                    <span
                      data-no-currency-convert="true"
                      className="pointer-events-none absolute right-4 top-1/2 z-20 -translate-y-1/2 text-xs font-medium text-muted-foreground"
                    >
                      CNY
                    </span>
                  ) : null}
                </div>
                {(isUsdtCnyRecharge ? minimumComparison !== null : legacyChannelAmount > 0) && !reachesMin ? (
                  <p className="mt-2 text-xs text-red-500">
                    {isUsdtCnyRecharge ? `当前渠道最低充值金额需折合不少于 ${selectedChannel?.minimumAmount ?? 1} USDT。` : <>当前方式最低充值金额为 {selectedChannel ? formatPaymentAmount(selectedChannel.minimumAmount, selectedChannel.currency) : "—"}。</>}
                  </p>
                ) : null}
                {channelOverLimit ? (
                  <button
                    type="button"
                    className="mt-2 text-left text-xs leading-5 text-red-600 underline-offset-2 hover:underline"
                    onClick={() => {
                      const isNewRestricted = Boolean(paymentLimitProfile?.newAccountRestricted);
                      setRechargeRiskDialog({
                        kind: isNewRestricted ? "new_account_risk" : "limit_exceeded",
                        title: isNewRestricted
                          ? `新账号风控保护（单笔上限 ¥${effectiveSingleLimitCny}）`
                          : `单笔充值金额超过 ¥${effectiveSingleLimitCny}`,
                        message: `当前账号微信 / 支付宝单笔充值上限为 ¥${effectiveSingleLimitCny}（不含手续费）。请拆笔充值、联系客服解除新账号风控或申请提额，也可切换 USDT 渠道（无上限、免手续费）。`,
                        limitCny: effectiveSingleLimitCny,
                        tierLabel: paymentLimitProfile?.tierLabel ?? null,
                        nextTierHint: paymentLimitProfile?.nextTierHint ?? null,
                        isNewAccountRisk: isNewRestricted,
                      });
                      setAmountLimitDialogOpen(true);
                    }}
                  >
                    <span className="block">{`当前单笔充值金额上限为 ¥${effectiveSingleLimitCny}（不含手续费）`}</span>
                    <span className="block">请拆笔充值、联系客服提额或切换 USDT 渠道</span>
                  </button>
                ) : null}

                {isUsdtCnyRecharge && !dailyRate ? <p role="status" className="mt-3 text-xs text-slate-500">{rateError ?? "正在准备应付金额…"}</p> : null}

                {submitMessage ? (
                  <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
                    {submitMessage}
                  </div>
                ) : null}

                <label className="mt-3 block text-sm font-medium">充值备注（可选）</label>
                <div className="relative mt-1.5"><MarqueePlaceholderInput value={customerNote} maxLength={100} onChange={(event) => { setCustomerNote(event.target.value.slice(0, 100)); clientRequestIdRef.current = null; }} placeholder="填写必要的付款说明，最多 100 字" className="h-11 pr-16" overlayClassName="pr-16" /><span className="pointer-events-none absolute right-3 top-1/2 z-20 -translate-y-1/2 text-xs text-slate-400">{customerNote.length}/100</span></div>

                <div data-testid="recharge-summary" className="mt-4 flex flex-col gap-5 rounded-2xl bg-gradient-to-r from-orange-50/80 to-orange-50/40 p-4 xl:flex-row xl:items-center xl:justify-between">
                  <div className="grid min-w-0 flex-1 grid-cols-3 divide-x divide-orange-200/60 text-xs text-slate-500">
                    <SummaryItem
                      icon={FileText}
                      label={
                        isInvoiceChannel
                          ? "手续费（约 8%）"
                          : externalBuyerFee
                            ? `手续费（约 ${totalFeePercent}%）`
                            : "手续费"
                      }
                      value={feeDisplay}
                    />
                    <SummaryItem icon={Clock3} label="预计应付" value={payableDisplay} />
                    <SummaryItem icon={WalletCards} label="预计到账金额" value={arrivalDisplay} />
                  </div>
                  <Button
                    className="h-12 w-full shrink-0 rounded-xl bg-gradient-to-r from-orange-400 to-orange-600 px-6 text-sm shadow-md shadow-orange-200/60 xl:w-auto"
                    disabled={!canSubmit}
                    onClick={createRecharge}
                  >
                    {isSubmitting ? "提交中..." : <>创建充值单 <ArrowUpRight className="ml-2 h-4 w-4" /></>}
                  </Button>
                </div>
              </div>
            </CardContent>
            </Card>
          </div>

          <Card data-testid="recharge-history-panel" className={cn("flex min-w-0 flex-col overflow-hidden rounded-[20px] border-[#eaded2] bg-[#fffdfb] shadow-[0_6px_24px_-20px_rgba(91,62,38,0.35)] md:min-h-0", isMobile && "!h-auto !overflow-hidden")}>
          <CardContent className={cn("flex min-w-0 flex-1 flex-col p-3.5 md:min-h-0 md:overflow-hidden", isMobile && "!h-auto !overflow-visible")}>
            <RechargeRecordTabs value={historyTab} onChange={setHistoryTab} />
            <div id="recharge-history-content" role="tabpanel" aria-labelledby="recharge-history-tab" hidden={historyTab !== "recharges"} className={cn("min-w-0 flex-1 flex-col md:min-h-0", historyTab === "recharges" ? "flex" : "hidden")}>
            <RechargeRecords
              records={recordViewKey === `${recordIdentity.epoch}:${recordPage}` ? records : []}
              loading={recordIdentity.status === "checking" || (recordIdentity.status === "signed-in" && (recordsLoading || recordViewKey !== `${recordIdentity.epoch}:${recordPage}`))}
              loadingCount={accountRecordPreload.countHint("recharges", recordPage)}
              error={recordIdentity.status === "anonymous" ? { message: "请先登录后查看充值记录。", code: "RECHARGE_AUTH_REQUIRED", requestId: "" } : recordViewKey === `${recordIdentity.epoch}:${recordPage}` ? recordsError : null}
              page={recordPage}
              count={recordViewKey === `${recordIdentity.epoch}:${recordPage}` ? recordCount : 0}
              nowTick={historyNowTick}
              onRetry={() => void loadRecords(recordPage, true)}
              onPageChange={setRecordPage}
              onProofSubmitted={() => void loadRecords(recordPage, true)}
            />
            </div>
            <div id="balance-history-content" role="tabpanel" aria-labelledby="balance-history-tab" hidden={historyTab !== "balance"} className={cn("min-w-0 flex-1 flex-col md:min-h-0", historyTab === "balance" ? "flex" : "hidden")}><BalanceTransactionRecords /></div>
          </CardContent>
          </Card>
        </div>
      </div>
      <Dialog open={amountLimitDialogOpen} onOpenChange={setAmountLimitDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                <ShieldAlert className="h-4 w-4" />
              </span>
              <span>{rechargeRiskDialog?.title ?? `单笔支付金额超过 ¥${effectiveSingleLimitCny}`}</span>
            </DialogTitle>
          </DialogHeader>
          {(rechargeRiskDialog?.tierLabel ?? paymentLimitProfile?.tierLabel) ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3.5 py-2.5 text-xs">
              <span className="font-medium text-amber-900">
                当前账户等级：{rechargeRiskDialog?.tierLabel ?? paymentLimitProfile?.tierLabel}
              </span>
              <span className="rounded-full bg-white px-2 py-0.5 font-semibold text-amber-800 ring-1 ring-amber-200/80">
                {`单笔法币上限 ¥${rechargeRiskDialog?.limitCny ?? effectiveSingleLimitCny}`}
              </span>
            </div>
          ) : null}
          <div className="space-y-1.5 text-sm leading-6 text-muted-foreground">
            {(rechargeRiskDialog?.message ??
              `微信、支付宝单笔充值上限为 ¥${effectiveSingleLimitCny}（不含手续费）\n请拆笔充值、降低金额，或切换 USDT（无上限、免手续费）`
            )
              .split("\n")
              .filter(Boolean)
              .map((line, index) => (
                <p key={index}>{line}</p>
              ))}
          </div>
          {(rechargeRiskDialog?.nextTierHint ?? paymentLimitProfile?.nextTierHint) ? (
            <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 text-xs leading-5 text-slate-600">
              <span className="font-semibold text-slate-800">提额与解除说明：</span>
              {rechargeRiskDialog?.nextTierHint ?? paymentLimitProfile?.nextTierHint}
            </div>
          ) : null}
          <div className="flex flex-col gap-2.5 pt-1">
            <Button
              className="h-11 w-full rounded-xl text-sm font-semibold"
              onClick={() => {
                setAmountLimitDialogOpen(false);
                openPublicSupport();
              }}
            >
              <Headphones className="mr-1.5 h-4 w-4" />
              {(rechargeRiskDialog?.isNewAccountRisk ?? paymentLimitProfile?.newAccountRestricted)
                ? "联系客服解除新账号风控"
                : "联系客服解除风控 / 提额"}
            </Button>
            {(() => {
              const hasUsdt = paymentChannels.some(
                (ch) => (ch.code === "usdt_bep20" || ch.code === "usdt_trc20") && ch.enabled
              );
              const canAdjustCap =
                rechargeRiskDialog?.kind !== "fiat_blocked" && rechargeRiskDialog?.kind !== "risk_blocked";
              if (!hasUsdt && !canAdjustCap) return null;
              return (
                <div className={hasUsdt && canAdjustCap ? "grid grid-cols-1 gap-2 sm:grid-cols-2" : "grid grid-cols-1"}>
                  {hasUsdt ? (
                    <Button
                      variant="outline"
                      className="h-10 w-full rounded-xl border-slate-200 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50"
                      onClick={() => {
                        const usdtChannel = paymentChannels.find(
                          (ch) => (ch.code === "usdt_bep20" || ch.code === "usdt_trc20") && ch.enabled
                        );
                        if (usdtChannel) selectChannel(usdtChannel.code);
                        setAmountLimitDialogOpen(false);
                      }}
                    >
                      切换 USDT（无上限）
                    </Button>
                  ) : null}
                  {canAdjustCap ? (
                    <Button
                      variant="outline"
                      className="h-10 w-full rounded-xl border-slate-200 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50"
                      onClick={() => {
                        setAmountText(isFiatOnlineChannel ? maxPrincipalForCap : String(maximumAmount ?? effectiveSingleLimitCny));
                        clientRequestIdRef.current = null;
                        setAmountLimitDialogOpen(false);
                      }}
                    >
                      {`改为上限 ¥${effectiveSingleLimitCny}`}
                    </Button>
                  ) : null}
                </div>
              );
            })()}
            <Button
              variant="ghost"
              className="h-9 w-full rounded-xl text-xs font-medium text-slate-500 hover:bg-slate-100/80 hover:text-slate-800"
              onClick={() => setAmountLimitDialogOpen(false)}
            >
              取消
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </PublicLayout>
  );
}

function Notice({ icon: Icon, title, children, className }: { icon: LucideIcon; title: string; children: ReactNode; className?: string }) {
  return <div data-testid="recharge-notice-item" className={cn(channelGridStyles.noticeItem, "min-w-0 p-2.5 sm:p-3", className)}><div className="mb-1.5 flex items-center gap-2 sm:mb-2 sm:gap-2.5"><span className={cn(channelGridStyles.noticeIcon, "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-orange-500 sm:h-8 sm:w-8 sm:rounded-xl")}><Icon className="h-4 w-4 sm:h-[18px] sm:w-[18px]" /></span><h3 className="text-xs font-semibold text-slate-800 sm:text-sm">{title}</h3></div><div className="text-[11px] leading-4 sm:text-xs sm:leading-5">{children}</div></div>;
}

function SummaryItem({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: string }) {
  return <div className="flex min-w-0 flex-col gap-2 px-2 first:pl-0 sm:flex-row sm:items-center sm:gap-3"><Icon className="hidden h-6 w-6 shrink-0 text-orange-500 lg:block" /><div className="min-w-0"><div className="text-[11px] leading-4">{label}</div><div data-summary-value className="mt-1 break-words text-sm font-semibold text-slate-900 sm:text-base">{value}</div></div></div>;
}

function createClientRequestId() {
  return createSafeUuid();
}

function RecordLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-start justify-between gap-3">
      <dt className="shrink-0 text-slate-500">{label}：</dt>
      <dd className="min-w-0 break-all text-right text-slate-600">{value}</dd>
    </div>
  );
}

function RechargeRecords({ records, loading, loadingCount, error, page, count, nowTick, onRetry, onPageChange, onProofSubmitted }: { records: RechargeRecord[]; loading: boolean; loadingCount?: number; error: RechargeListError | null; page: number; count: number; nowTick: number; onRetry: () => void; onPageChange: (page: number) => void; onProofSubmitted: () => void }) {
  const totalPages = Math.max(1, Math.ceil(count / 10));
  if (error?.code === "RECHARGE_AUTH_REQUIRED") return <RecordLoginState />;
  if (error) return (
    <div className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-600">
      <p>{error.code === "RECHARGE_AUTH_REQUIRED" ? "请先登录后查看充值记录。" : error.message}</p>
      <p className="mt-2 text-xs">诊断码：{error.code}</p>
      <p className="mt-1 text-xs">诊断编号：{error.requestId}</p>
      <Button variant="outline" size="sm" className="mt-3" disabled={loading} onClick={onRetry}>
        {loading ? "正在重新加载…" : "重新加载"}
      </Button>
    </div>
  );
  if (loading) return <div className="mt-4 flex min-h-0 flex-1 flex-col overflow-y-auto"><RecordLoadingPlaceholder count={loadingCount} label="充值记录加载中" /></div>;
  if (records.length === 0) return (
    <RechargeEmptyState title="暂无充值记录" />
  );
  return (
    <div className="mt-4 flex min-h-0 flex-1 flex-col">
      <div className="space-y-3 md:min-h-0 md:flex-1 md:overflow-y-auto">
        {records.map((record) => {
          const now = new Date(Date.now() + nowTick * 0);
          const expired = record.status === "expired" || (["pending", "waiting_payment"].includes(String(record.status)) && isRechargePastDue(record.expiresAt, now));
          const isExternalCny = record.channelCode === "alipay" || record.channelCode === "wechat";
          const canContinue = isExternalCny
            ? canContinueLiuhaoyiRechargePayment(record as unknown as Record<string, unknown>, now)
            : Boolean(record.expectedUsdtAmount && ["pending", "waiting_payment"].includes(String(record.status)) && !expired);
          const status = expired ? "expired" : record.status;
          return <div key={record.rechargeNo} className="min-w-0 rounded-2xl border border-[#eee4d9] bg-white p-4 text-sm shadow-[0_2px_10px_-8px_rgba(91,62,38,0.25)]">
            <div className="mb-3 flex items-center justify-between gap-3">
              <button type="button" className="min-w-0 truncate rounded-md font-semibold text-slate-800 underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-primary" title={`完整订单编号：${record.rechargeNo}`} aria-label={`订单编号 ${rechargeDisplayNumber(record.rechargeNo)}，复制完整编号`} onClick={() => void copyRechargeNo(record.rechargeNo)}>订单编号 {rechargeDisplayNumber(record.rechargeNo)}</button>
              <span className="shrink-0 rounded-full bg-primary/10 px-2.5 py-1 text-xs text-primary">订单状态 · {rechargeStatusLabel(status)}</span>
            </div>
            <dl className="grid gap-2 text-muted-foreground">
              <RecordLine label="支付渠道" value={record.channelName} />
              <RecordLine label="充值金额" value={record.requestedCnyAmount ? `¥${record.requestedCnyAmount}` : formatPaymentAmount(record.requestedAmount, record.currency)} />
              <RecordLine label="实际到账" value={rechargeCreditedCny(record)} />
              <RecordLine label="创建时间" value={formatDateTime(record.createdAt)} />
              <RecordLine label="到账时间" value={record.completedAt ? formatDateTime(record.completedAt) : "—"} />
              {record.reviewReason && ["failed", "rejected", "cancelled"].includes(String(record.status)) ? <RecordLine label="处理说明" value={record.reviewReason} /> : null}
            </dl>
            {canContinue ? <Button asChild size="sm" className="mt-3"><Link href={`/payment?recharge=${encodeURIComponent(record.rechargeNo)}`}>继续支付</Link></Button> : null}

            {!expired && ["waiting_payment", "submitted", "rejected"].includes(String(record.status)) ? (!record.expectedUsdtAmount ? <RechargeProofForm record={record} onSubmitted={onProofSubmitted} /> : null) : null}
          </div>;
        })}
      </div>
      {count > 10 ? (
        <div className="mt-3 flex shrink-0 flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>共 {count} 条</span>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>上一页</Button>
            <span>{page} / {totalPages}</span>
            <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>下一页</Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function RechargeProofForm({ record, onSubmitted }: { record: RechargeRecord; onSubmitted: () => void }) {
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [reference, setReference] = useState("");
  const [payer, setPayer] = useState("");
  const [paymentTime, setPaymentTime] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const proofLockRef = useRef(false);
  async function submit() {
    if (proofLockRef.current || submitting) return;
    proofLockRef.current = true;
    setSubmitting(true);
    try {
      const form = new FormData();
      form.set("paymentAmount", String(record.payableAmount));
      form.set("transactionReference", reference);
      form.set("payerAccountSummary", payer);
      form.set("paymentTime", paymentTime);
      form.set("userNote", note);
      files.forEach((file) => form.append("files", file));
      const response = await fetchWithTimeout(`/api/recharges/${encodeURIComponent(record.rechargeNo)}/proof`, { method: "POST", body: form });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || "凭证提交失败，请稍后重试。");
      setOpen(false); setFiles([]); setReference(""); setPayer(""); setPaymentTime(""); setNote(""); onSubmitted();
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : "凭证提交失败，请稍后重试。"); }
    finally { proofLockRef.current = false; setSubmitting(false); }
  }
  return <div className="mt-3 border-t pt-3">{!open ? <Button size="sm" variant="outline" onClick={() => setOpen(true)}>{record.status === "submitted" ? "补充支付凭证" : "提交支付凭证"}</Button> : <div className="space-y-2 rounded-lg border bg-white p-3"><div className="text-xs text-slate-500">付款金额：{formatPaymentAmount(record.payableAmount, record.currency)}</div><Input value={reference} maxLength={160} onChange={(e) => setReference(e.target.value)} placeholder="交易流水号" /><Input value={payer} maxLength={120} onChange={(e) => setPayer(e.target.value)} placeholder="付款账号摘要（请勿填写完整敏感信息）" /><Input type="datetime-local" value={paymentTime} onChange={(e) => setPaymentTime(e.target.value)} /><Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="用户备注（可选）" /><Input type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 3))} /><p className="text-xs text-slate-500">支持 JPG、PNG、WEBP、PDF，单个最大 5MB，最多 3 个。</p><div className="flex gap-2"><Button size="sm" disabled={submitting} onClick={() => void submit()}>{submitting ? "提交中..." : "提交审核"}</Button><Button size="sm" variant="outline" disabled={submitting} onClick={() => setOpen(false)}>取消</Button></div></div>}</div>;
}


async function copyRechargeNo(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast.success("充值订单编号已复制");
  } catch {
    toast.error("复制失败，请手动复制订单编号");
  }
}


function normalizeAmountInput(value: string, currency: PaymentCurrency) {
  const cleaned = value.replace(/[^\d.]/g, "");
  const [integerPart, ...decimalParts] = cleaned.split(".");
  const decimalLimit = currency === "USDT" ? 6 : 2;
  const decimal = decimalParts.join("").slice(0, decimalLimit);
  if (cleaned.includes(".")) return `${integerPart || "0"}.${decimal}`;
  return integerPart.replace(/^0+(?=\d)/, "");
}

function getClientErrorMessage(error: unknown, fallback = "充值下单失败，请稍后重试") {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "object" && error) {
    const maybeMessage = (error as { message?: unknown }).message;
    if (typeof maybeMessage === "string" && maybeMessage) return maybeMessage;
  }
  return fallback;
}

function formatDateTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("zh-CN", { hour12: false });
}
