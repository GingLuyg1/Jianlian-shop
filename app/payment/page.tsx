"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { copyWithFeedback } from "@/lib/ui/copy-feedback";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, BookOpen, CheckCircle2, ClipboardPaste, Clock3, Copy, ExternalLink, Headphones, Loader2, PackageCheck, RefreshCw, ShieldCheck, ShoppingBag, Sparkles } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";

import { SecureOrderDelivery } from "@/components/account/orders/SecureOrderDelivery";
import PublicLayout from "@/components/layout/PublicLayout";
import {
  PaymentRemainingText,
  UsdtCountdownProgressBar,
  useExpiryFlag,
} from "@/components/payment/PaymentCountdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { notifyAccountBalanceUpdated } from "@/lib/account/balance-events";
import { getOrderErrorMessage } from "@/lib/orders/order-queries";
import {
  getOrderStatusLabel,
  getPaymentStatusLabel,
  normalizeOrderStatus,
  normalizePaymentStatus,
  ORDER_STATUS_STYLES,
  PAYMENT_STATUS_STYLES,
} from "@/lib/orders/order-status";
import type { OrderRecord } from "@/lib/orders/order-types";
import { getBep20TimingVisibility } from "@/lib/payments/bep20-presentation.mjs";
import { getQrPayloadOpenAction } from "@/lib/payments/payment-artifact-presentation.mjs";
import type { PaymentSubmitForm } from "@/lib/payments/channel-types";
import { submitPaymentForm } from "@/lib/payments/submit-payment-form.mjs";
import { isRechargePastDue } from "@/lib/payments/recharge-expiry.mjs";
import { rechargeStatusLabel, type RechargeRecord } from "@/lib/payments/recharge-utils";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { fetchWithTimeout } from "@/lib/network/fetch-with-timeout";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/i18n/money";

type PaymentChannel = {
  code: string;
  channel_code?: string;
  display_name?: string;
  name?: string;
  currency?: string;
  network?: string;
  configured?: boolean;
  enabled?: boolean;
};

type PaymentSession = {
  sessionNo: string;
  status: "pending" | "processing";
  paymentType: "redirect" | "qrcode" | "address" | "deeplink";
  paymentUrl?: string;
  submitForm?: PaymentSubmitForm;
  providerExternalFeeDisclosure?: string;
  qrCodeUrl?: string;
  qrCodeValue?: string;
  deepLinkUrl?: string;
  clientDevice?: "pc" | "mobile" | "wechat" | "alipay";
  walletAddress?: string;
  network?: string;
  currency: string;
  requestedAmount: number;
  feeAmount: number;
  payableAmount: number;
  expiresAt: string;
};

type PaymentStatus = {
  sessionNo: string;
  status: string;
  paidAt: string | null;
  expiresAt: string | null;
};

type Bep20ChainSession = {
  chainSessionId: string | null;
  orderNo: string;
  network: string;
  chainId: number;
  asset: string;
  orderCurrency: string;
  orderAmount: string;
  paymentCurrency: string;
  exchangeRate: string;
  exchangeRateSource: string;
  exchangeRateFetchedAt: string | null;
  exchangeRateExpiresAt: string | null;
  expectedAmount: string;
  receiveAddress: string;
  expiresAt: string;
  status: string;
  submittedTxHash: string | null;
  prefillSubmittedTxHash: boolean;
  paymentAction:
    | "continue_active_payment"
    | "renew_payment_session"
    | "view_status"
    | "rejected"
    | "paid"
    | "closed";
  canRenewPaymentSession: boolean;
  requiredConfirmations: number;
  tokenContract: string;
  pricingStatus: string;
  txHash?: string;
  confirmationCount?: number;
  confirmedAmount?: string | null;
  message?: string;
  overpaymentCredit: {
    overpaidUsdt: string;
    exchangeRate: string;
    creditedCny: string;
    processedAt: string;
    settlementSource: "automatic_service" | "manual_admin";
  } | null;
};

function formatMoney(value: number | string | null | undefined, currency = "CNY") {
  return formatCurrency(value, currency);
}

function formatDate(value: string | null | undefined) {
  if (!value) return "未记录";
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

function getStatusText(status: string) {
  if (status === "paid") return "支付成功";
  if (status === "processing") return "支付处理中";
  if (status === "failed") return "支付失败";
  if (status === "expired") return "支付超时";
  if (status === "closed") return "订单关闭";
  return "等待支付";
}

function getBep20SessionStatusText(session: Bep20ChainSession) {
  if (session.paymentAction === "paid") return "支付成功";
  if (session.paymentAction === "rejected") return "审核已结束";
  if (session.status === "expired" || session.paymentAction === "closed") return "已过期";
  if (session.status === "manual_review") return "人工核验中";
  if (session.status === "confirming") return "等待区块确认";
  if (session.status === "verified" || session.status === "completing") return "支付处理中";
  if (session.status === "underpaid") return "到账金额不足";
  if (session.status === "payment_failed") return "支付完成待重试";
  return "等待提交";
}

function secondsLeft(expiresAt?: string | null) {
  if (!expiresAt) return 0;
  const target = new Date(expiresAt).getTime();
  if (!Number.isFinite(target)) return 0;
  return Math.max(0, Math.floor((target - Date.now()) / 1000));
}

function LocalAddressQr({ value, networkLabel = "USDT-BEP20" }: { value: string; networkLabel?: string }) {
  const safeValue = String(value ?? "").trim();
  if (!safeValue) return null;
  return (
    <div
      role="img"
      aria-label={`${networkLabel} 收款地址本地二维码`}
      className="mx-auto flex h-[180px] w-[180px] items-center justify-center rounded-lg bg-white p-2"
    >
      <QRCodeSVG value={safeValue} size={164} level="M" bgColor="#ffffff" fgColor="#111827" />
    </div>
  );
}

export default function PaymentPage() {
  return (
    <Suspense fallback={<div role="status" className="px-5 py-8 text-center text-sm text-muted-foreground">支付页面加载中...</div>}>
      <PaymentPageContent />
    </Suspense>
  );
}

function PaymentPageContent() {
  const searchParams = useSearchParams();
  const rechargeNo = searchParams.get("recharge")?.trim() ?? "";
  const orderNo = searchParams.get("order") || searchParams.get("order_no") || "";
  const returnToParam = searchParams.get("returnTo")?.trim() ?? "";
  const paymentMode = rechargeNo ? "recharge" : "order";

  return paymentMode === "recharge"
    ? <RechargePaymentPage rechargeNo={rechargeNo} returnToParam={returnToParam} />
    : <OrderPaymentPage orderNo={orderNo} />;
}

const RECHARGE_RETURN_TO_STORAGE_KEY = "jianlian_recharge_return_to";
const USDT_SWITCH_TOAST_ID = "usdt-chain-switch";

function sanitizePaymentReturnTo(raw: string | null | undefined): string {
  const value = String(raw ?? "").trim();
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return "";
  }
  return value;
}

const RECHARGE_TERMINAL_STATUSES = new Set([
  "succeeded",
  "rejected",
  "cancelled",
  "expired",
]);

function RechargePaymentPage({ rechargeNo, returnToParam = "" }: { rechargeNo: string; returnToParam?: string }) {
  const router = useRouter();
  const [returnTo, setReturnTo] = useState(() => sanitizePaymentReturnTo(returnToParam));
  const [recharge, setRecharge] = useState<RechargeRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [txHash, setTxHash] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [switchingChain, setSwitchingChain] = useState(false);
  const [switchingTargetChain, setSwitchingTargetChain] = useState<"usdt_bep20" | "usdt_trc20" | null>(null);
  const [verifyMessage, setVerifyMessage] = useState("");
  const pollTimer = useRef<number | null>(null);
  const pollStartedAt = useRef(0);
  const pollInFlight = useRef(false);
  const statusRef = useRef("");
  const verifyRechargeInFlight = useRef(false);
  const switchRechargeInFlight = useRef(false);
  const switchEpochRef = useRef(0);
  const activeRechargeNoRef = useRef(rechargeNo);
  const seamlessSwitchRechargeNoRef = useRef("");
  const balanceNotificationRechargeRef = useRef("");

  useEffect(() => {
    activeRechargeNoRef.current = rechargeNo;
  }, [rechargeNo]);

  const loadRecharge = useCallback(async (options: { silent?: boolean } = {}) => {
    if (options.silent && switchRechargeInFlight.current) {
      return null;
    }
    const requestEpoch = switchEpochRef.current;
    if (!options.silent) {
      setLoading(true);
      setError("");
    }
    try {
      const response = await fetch(`/api/recharges/${encodeURIComponent(rechargeNo)}`, { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as
        | { data?: RechargeRecord; error?: string; requestId?: string }
        | null;

      // Ignore stale responses from an old rechargeNo while/after switching USDT chains
      if (
        switchRechargeInFlight.current ||
        requestEpoch !== switchEpochRef.current ||
        activeRechargeNoRef.current !== rechargeNo
      ) {
        return null;
      }

      if (response.status === 401) {
        router.push(`/login?redirect=${encodeURIComponent(`/payment?recharge=${rechargeNo}`)}`);
        return null;
      }
      if (!response.ok || !payload?.data) {
        throw new Error(payload?.error ?? "充值单读取失败");
      }

      statusRef.current = String(payload.data.status);
      setRecharge(payload.data);
      return payload.data;
    } catch (loadError) {
      if (
        !options.silent &&
        !switchRechargeInFlight.current &&
        requestEpoch === switchEpochRef.current &&
        activeRechargeNoRef.current === rechargeNo
      ) {
        setError(getOrderErrorMessage(loadError, "充值单读取失败"));
      }
      return null;
    } finally {
      if (!options.silent && requestEpoch === switchEpochRef.current) setLoading(false);
    }
  }, [rechargeNo, router]);

  useEffect(() => {
    let stopped = false;
    pollStartedAt.current = Date.now();

    const schedule = () => {
      if (stopped || switchRechargeInFlight.current || RECHARGE_TERMINAL_STATUSES.has(statusRef.current)) return;
      if (pollTimer.current !== null) window.clearTimeout(pollTimer.current);
      const elapsed = Date.now() - pollStartedAt.current;
      const delay = document.hidden ? 30000 : elapsed < 120000 ? 4000 : 10000;
      pollTimer.current = window.setTimeout(() => void tick(true), delay);
    };
    const tick = async (silent: boolean) => {
      if (stopped || pollInFlight.current || switchRechargeInFlight.current) return;
      pollInFlight.current = true;
      try {
        const latest = await loadRecharge({ silent });
        if (stopped || switchRechargeInFlight.current) return;
        if (latest && RECHARGE_TERMINAL_STATUSES.has(String(latest.status))) return;
      } finally {
        pollInFlight.current = false;
      }
      schedule();
    };
    const handleVisibilityChange = () => {
      if (stopped || switchRechargeInFlight.current || RECHARGE_TERMINAL_STATUSES.has(statusRef.current)) return;
      if (pollTimer.current !== null) window.clearTimeout(pollTimer.current);
      if (document.hidden) schedule();
      else void tick(true);
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    const isSeamlessSwitch = seamlessSwitchRechargeNoRef.current === rechargeNo;
    if (isSeamlessSwitch) {
      seamlessSwitchRechargeNoRef.current = "";
    }
    void tick(isSeamlessSwitch);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (pollTimer.current !== null) window.clearTimeout(pollTimer.current);
    };
  }, [loadRecharge, rechargeNo]);

  const rechargeStatus = String(recharge?.status ?? "");
  const terminal = RECHARGE_TERMINAL_STATUSES.has(rechargeStatus);
  const succeeded = rechargeStatus === "succeeded";
  const isCnyGatewayRecharge = ["alipay", "alipay_invoice", "wechat", "wechat_pay"].includes(recharge?.channelCode ?? "");
  const rechargeExpiredByClock = useExpiryFlag(recharge?.expiresAt);
  const expiredByTime = Boolean(isCnyGatewayRecharge && recharge?.expiresAt && (rechargeExpiredByClock || isRechargePastDue(recharge.expiresAt)));
  const canTransfer = ["pending", "waiting_payment"].includes(rechargeStatus) && !rechargeExpiredByClock && secondsLeft(recharge?.expiresAt) > 0;
  const isTrc20Recharge = recharge?.channelCode === "usdt_trc20";
  const isUsdtChainRecharge = recharge?.channelCode === "usdt_bep20" || isTrc20Recharge;
  const canSubmitRechargeTxHash = isUsdtChainRecharge && canTransfer;
  const txHashValid = isTrc20Recharge
    ? /^[0-9a-fA-F]{64}$/.test(txHash.trim())
    : /^0x[0-9a-fA-F]{64}$/.test(txHash.trim());

  useEffect(() => {
    const safeParam = sanitizePaymentReturnTo(returnToParam);
    if (safeParam) {
      setReturnTo(safeParam);
      try {
        window.sessionStorage.setItem(RECHARGE_RETURN_TO_STORAGE_KEY, safeParam);
      } catch {
        // Ignore storage errors
      }
      return;
    }
    try {
      const stored = sanitizePaymentReturnTo(window.sessionStorage.getItem(RECHARGE_RETURN_TO_STORAGE_KEY));
      if (stored) setReturnTo(stored);
    } catch {
      // Ignore storage errors
    }
  }, [returnToParam]);

  const handleReturnToOrder = useCallback(() => {
    if (!returnTo) return;
    try {
      window.sessionStorage.removeItem(RECHARGE_RETURN_TO_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    router.push(returnTo);
  }, [returnTo, router]);

  useEffect(() => {
    if (!succeeded || balanceNotificationRechargeRef.current === rechargeNo) return;
    balanceNotificationRechargeRef.current = rechargeNo;
    notifyAccountBalanceUpdated();
  }, [rechargeNo, succeeded]);

  async function copyRechargeText(value: string) {
    await copyWithFeedback(value);
  }

  async function handleSwitchRechargeChain(targetChain: "usdt_bep20" | "usdt_trc20") {
    if (
      !recharge ||
      !canTransfer ||
      verifying ||
      switchingChain ||
      switchRechargeInFlight.current ||
      recharge.channelCode === targetChain
    ) {
      return;
    }
    switchRechargeInFlight.current = true;
    switchEpochRef.current += 1;
    toast.dismiss(USDT_SWITCH_TOAST_ID);
    if (pollTimer.current !== null) {
      window.clearTimeout(pollTimer.current);
      pollTimer.current = null;
    }
    setSwitchingChain(true);
    setSwitchingTargetChain(targetChain);
    setError("");
    setVerifyMessage("");
    let oldRechargeClosed = false;
    let switchedSuccessfully = false;
    try {
      const switchRes = await fetchWithTimeout(
        `/api/recharges/${encodeURIComponent(rechargeNo)}/switch-usdt-chain`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ targetChain }),
        }
      );
      const switchPayload = (await switchRes.json().catch(() => null)) as
        | {
            ok?: boolean;
            alreadyOnTarget?: boolean;
            requestedCnyAmount?: string | null;
            customerNote?: string;
            error?: string;
          }
        | null;
      if (switchRes.status === 401) {
        router.push(`/login?redirect=${encodeURIComponent(`/payment?recharge=${rechargeNo}`)}`);
        return;
      }
      if (!switchRes.ok || !switchPayload?.ok) {
        throw new Error(switchPayload?.error ?? "切换支付网络失败，请稍后重试");
      }
      if (switchPayload.alreadyOnTarget) {
        return;
      }
      oldRechargeClosed = true;

      const cnyAmount =
        switchPayload.requestedCnyAmount ??
        String(recharge.requestedCnyAmount ?? recharge.requestedAmount ?? "");
      const clientRequestId =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `switch_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

      const createRes = await fetchWithTimeout("/api/recharges", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel: targetChain,
          currency: "CNY",
          amount: cnyAmount,
          customer_note: switchPayload.customerNote ?? "",
          client_request_id: clientRequestId,
        }),
      });
      const createPayload = (await createRes.json().catch(() => null)) as
        | { data?: { rechargeNo?: string }; rechargeNo?: string; error?: string }
        | null;
      const newRechargeNo = createPayload?.data?.rechargeNo ?? createPayload?.rechargeNo ?? "";
      if (!createRes.ok || !newRechargeNo) {
        throw new Error(createPayload?.error ?? "新网络充值单创建失败，请返回充值页重试");
      }

      // Preload fresh recharge record in-place before replacing URL so the user jumps straight into the new network
      const freshRes = await fetchWithTimeout(`/api/recharges/${encodeURIComponent(newRechargeNo)}`, {
        cache: "no-store",
      }).catch(() => null);
      const freshPayload = freshRes
        ? ((await freshRes.json().catch(() => null)) as { data?: RechargeRecord } | null)
        : null;
      activeRechargeNoRef.current = newRechargeNo;
      seamlessSwitchRechargeNoRef.current = newRechargeNo;
      if (freshRes?.ok && freshPayload?.data) {
        statusRef.current = String(freshPayload.data.status);
        setRecharge(freshPayload.data);
      }
      switchedSuccessfully = true;

      setTxHash("");
      setVerifyMessage("");
      toast.success(
        targetChain === "usdt_trc20"
          ? "已切换为 TRON Network (TRC20)，请核对新收款地址与金额"
          : "已切换为 BNB Smart Chain (BEP20)，请核对新收款地址与金额",
        { id: USDT_SWITCH_TOAST_ID }
      );
      const nextParams = new URLSearchParams({ recharge: newRechargeNo });
      if (returnTo) nextParams.set("returnTo", returnTo);
      router.replace(`/payment?${nextParams.toString()}`, { scroll: false });
    } catch (switchError) {
      toast.error(getOrderErrorMessage(switchError, "切换支付网络失败，请稍后重试"), {
        id: USDT_SWITCH_TOAST_ID,
      });
      if (oldRechargeClosed) {
        switchRechargeInFlight.current = false;
        await loadRecharge({ silent: true });
      }
    } finally {
      switchRechargeInFlight.current = false;
      setSwitchingChain(false);
      setSwitchingTargetChain(null);
      if (!switchedSuccessfully && !oldRechargeClosed) {
        void loadRecharge({ silent: true });
      }
    }
  }

  async function verifyRechargeTxHash() {
    if (!txHashValid || verifying || verifyRechargeInFlight.current || !canSubmitRechargeTxHash) return;
    verifyRechargeInFlight.current = true;
    setVerifying(true);
    setError("");
    setVerifyMessage("");
    try {
      const verifyEndpoint = isTrc20Recharge
        ? `/api/recharges/${encodeURIComponent(rechargeNo)}/trc20/verify`
        : `/api/recharges/${encodeURIComponent(rechargeNo)}/bep20/verify`;
      const response = await fetchWithTimeout(verifyEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ txHash: txHash.trim() }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { error?: string; status?: string; actualReceivedUsdt?: string; creditedCnyAmount?: string }
        | null;
      if (response.status === 401) {
        router.push(`/login?redirect=${encodeURIComponent(`/payment?recharge=${rechargeNo}`)}`);
        return;
      }
      if (!response.ok) throw new Error(payload?.error ?? "链上交易核验失败");
      if (payload?.status === "succeeded") {
        setVerifyMessage("链上核验通过，人民币余额已自动入账！");
        notifyAccountBalanceUpdated();
      } else {
        setVerifyMessage("TxHash 已提交核验，请勿重复付款。页面会继续自动刷新充值状态。");
      }
      await loadRecharge({ silent: true });
    } catch (verifyError) {
      toast.error(getOrderErrorMessage(verifyError, "链上交易核验失败"));
    } finally {
      verifyRechargeInFlight.current = false;
      setVerifying(false);
    }
  }

  const rechargeCountdownTotal = useMemo(() => {
    if (!recharge?.createdAt || !recharge?.expiresAt) return 15 * 60;
    const diff = Math.round((new Date(recharge.expiresAt).getTime() - new Date(recharge.createdAt).getTime()) / 1000);
    return diff > 0 ? diff : 15 * 60;
  }, [recharge?.createdAt, recharge?.expiresAt]);

  const isUsdtRechargeStage = Boolean(!isCnyGatewayRecharge && recharge);

  return (
    <PublicLayout mobileNavigationUntilLg>
      <div
        className={cn(
          "mx-auto w-full",
          isUsdtRechargeStage
            ? "flex min-h-[calc(100dvh-108px)] max-w-[1100px] flex-col justify-center space-y-3"
            : "max-w-5xl space-y-5"
        )}
      >
        {isUsdtRechargeStage ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#e67b39] to-[#c85e22] text-sm font-black text-white shadow-sm">
                JL
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-lg font-bold text-slate-900">Jianlian 收银台</h1>
                  <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-[11px] font-semibold text-[#c85e22]">
                    账户充值 · USDT
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  支持链上自动扫描入账 · 无需手动填写 TxHash
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canTransfer ? (
                <div className="flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-semibold text-emerald-700">
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                  </span>
                  <span>实时监听链上转账中</span>
                </div>
              ) : null}
              {returnTo ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={handleReturnToOrder}
                  className="rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-xs text-white shadow-sm hover:from-orange-600 hover:to-orange-700"
                >
                  返回继续支付原订单
                </Button>
              ) : null}
              <Button variant="outline" size="sm" className="rounded-xl text-xs" asChild>
                <Link href="/products/account-recharge">返回账户充值</Link>
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-foreground">账户充值付款</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                请使用支付渠道提供的付款入口完成支付。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {returnTo ? (
                <Button
                  type="button"
                  onClick={handleReturnToOrder}
                  className="bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-sm hover:from-orange-600 hover:to-orange-700"
                >
                  返回继续支付原订单
                </Button>
              ) : null}
              <Button variant="outline" asChild>
                <Link href="/products/account-recharge">返回账户充值</Link>
              </Button>
            </div>
          </div>
        )}

        {error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
        ) : null}

        {loading ? (
          <Card><CardContent className="p-6 text-sm text-muted-foreground">正在读取充值单...</CardContent></Card>
        ) : !recharge ? (
          <Card>
            <CardContent className="space-y-4 p-6 text-center">
              <div className="text-sm text-muted-foreground">充值单不存在或无权访问。</div>
              <Button variant="outline" onClick={() => void loadRecharge()}>
                <RefreshCw className="mr-2 h-4 w-4" />重新加载
              </Button>
            </CardContent>
          </Card>
        ) : isCnyGatewayRecharge ? (
          <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <ShieldCheck className="h-5 w-5 text-primary" />
                  {`${recharge.channelName || (recharge.channelCode === "alipay_invoice" ? "支付宝开票" : recharge.channelCode === "alipay" ? "支付宝" : "微信支付")}付款信息`}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                {succeeded ? (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
                    <div className="font-semibold">充值成功</div>
                    <div className="mt-1">人民币余额入账由统一支付完成流程处理。</div>
                    {returnTo ? (
                      <div className="mt-3">
                        <Button
                          type="button"
                          data-testid="recharge-success-return-order"
                          onClick={handleReturnToOrder}
                          className="bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-sm hover:from-orange-600 hover:to-orange-700"
                        >
                          返回继续支付原订单
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : terminal || expiredByTime ? (
                  <ExpiredRechargeNotice rechargeNo={recharge.rechargeNo} />
                ) : (
                  <LiuhaoyiRechargePaymentPanel recharge={recharge} onRechargeChanged={loadRecharge} />
                )}
              </CardContent>
            </Card>

            <Card className="h-fit">
              <CardHeader><CardTitle className="text-base">充值单摘要</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm">
                <Info label="充值单号" value={recharge.rechargeNo} copyable onCopy={() => void copyRechargeText(recharge.rechargeNo)} />
                <Info label="申请充值" value={`${recharge.requestedCnyAmount ?? recharge.requestedAmount} CNY`} />
                {recharge.feeAmount > 0 ? <Info label="本站服务费" value={`${recharge.feeAmount} CNY`} /> : null}
                <Info label="精确应付" value={`${recharge.payableAmount} CNY`} strong />
                <Info label="最终入账" value={recharge.creditedCnyAmount ? `${recharge.creditedCnyAmount} CNY` : "—"} />
                <Info label="创建时间" value={formatDate(recharge.createdAt)} />
                <div className="flex items-center justify-between gap-3 pt-2">
                  <span className="text-muted-foreground">充值状态</span>
                  <Badge variant="outline">{rechargeStatusLabel(recharge.status)}</Badge>
                </div>
              </CardContent>
            </Card>
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
            {/* 左侧核心支付玻璃卡片（对齐优化版 USDT 收银台） */}
            <div className="rounded-3xl border border-[#f0e4d8] bg-white/95 p-4 shadow-[0_20px_50px_-24px_rgba(133,82,43,0.18)] sm:p-5">
              {/* 1. 转账网络确认区（支持实时切换 BEP20 / TRC20） */}
              <div className="mb-3.5">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold tracking-wider text-slate-500">
                    1. 选择 / 核对转账网络（支持切换 BEP20 / TRC20，务必与提币网络一致）
                  </span>
                  <span className="shrink-0 text-xs text-slate-400">币种：USDT</span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    data-testid="recharge-chain-bep20"
                    disabled={!isTrc20Recharge || !canTransfer || verifying || switchingChain}
                    onClick={() => void handleSwitchRechargeChain("usdt_bep20")}
                    className={cn(
                      "flex flex-col rounded-2xl border-2 p-3.5 text-left transition",
                      !isTrc20Recharge
                        ? "border-[#df7334] bg-orange-50/60"
                        : canTransfer && !verifying && !switchingChain
                          ? "cursor-pointer border-slate-200 bg-white hover:border-[#df7334]/70 hover:bg-orange-50/30"
                          : "cursor-not-allowed border-slate-200/80 bg-slate-50/60 opacity-55"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5 text-sm font-bold text-slate-900">
                        <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-amber-500" />
                        <span className="truncate">BNB Smart Chain</span>
                      </div>
                      <span
                        className={cn(
                          "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold",
                          !isTrc20Recharge
                            ? "bg-[#df7334] text-white"
                            : canTransfer && !verifying
                              ? "bg-orange-100 text-[#c85e22]"
                              : "bg-slate-200 text-slate-500"
                        )}
                      >
                        {!isTrc20Recharge ? (
                          "当前网络"
                        ) : switchingChain ? (
                          <>
                            <Loader2 className="h-3 w-3 animate-spin" />
                            切换中
                          </>
                        ) : canTransfer ? (
                          "点击切换"
                        ) : (
                          "非本单网络"
                        )}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-500">BEP20 · 手续费低 · 约 10 秒到账</div>
                  </button>
                  <button
                    type="button"
                    data-testid="recharge-chain-trc20"
                    disabled={isTrc20Recharge || !canTransfer || verifying || switchingChain}
                    onClick={() => void handleSwitchRechargeChain("usdt_trc20")}
                    className={cn(
                      "flex flex-col rounded-2xl border-2 p-3.5 text-left transition",
                      isTrc20Recharge
                        ? "border-[#df7334] bg-orange-50/60"
                        : canTransfer && !verifying && !switchingChain
                          ? "cursor-pointer border-slate-200 bg-white hover:border-[#df7334]/70 hover:bg-orange-50/30"
                          : "cursor-not-allowed border-slate-200/80 bg-slate-50/60 opacity-55"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5 text-sm font-bold text-slate-900">
                        <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-red-500" />
                        <span className="truncate">TRON Network</span>
                      </div>
                      <span
                        className={cn(
                          "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold",
                          isTrc20Recharge
                            ? "bg-[#df7334] text-white"
                            : canTransfer && !verifying
                              ? "bg-orange-100 text-[#c85e22]"
                              : "bg-slate-200 text-slate-500"
                        )}
                      >
                        {isTrc20Recharge ? (
                          "当前网络"
                        ) : switchingChain ? (
                          <>
                            <Loader2 className="h-3 w-3 animate-spin" />
                            切换中
                          </>
                        ) : canTransfer ? (
                          "点击切换"
                        ) : (
                          "非本单网络"
                        )}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-500">TRC20 · 交易所通用 · 约 30 秒到账</div>
                  </button>
                </div>
              </div>

              {!switchingChain && succeeded ? (
                <div className="mb-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
                  <div className="font-semibold">充值成功</div>
                  <div className="mt-1">已入账 {recharge.creditedCnyAmount ?? recharge.requestedCnyAmount ?? "—"} CNY。</div>
                  {returnTo ? (
                    <div className="mt-3">
                      <Button
                        type="button"
                        data-testid="recharge-success-return-order"
                        onClick={handleReturnToOrder}
                        className="bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-sm hover:from-orange-600 hover:to-orange-700"
                      >
                        返回继续支付原订单
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : !switchingChain && terminal ? (
                <div className="mb-5 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
                  当前充值单已结束：{rechargeStatusLabel(recharge.status)}。请勿继续转账，如已付款请联系客服。
                </div>
              ) : !switchingChain && !canTransfer ? (
                <div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                  当前充值正在处理或等待人工复核，请勿重复付款。页面会继续自动刷新状态。
                </div>
              ) : null}

              {canTransfer && recharge.paymentAddress ? (
                <div className="relative">
                  {switchingChain ? (
                    <div
                      role="status"
                      aria-live="polite"
                      className="absolute inset-0 z-10 flex items-center justify-center rounded-2xl bg-white/75 p-4 backdrop-blur-[2px]"
                    >
                      <div className="flex max-w-md items-center gap-3 rounded-2xl border border-orange-200 bg-orange-50/95 px-4 py-3.5 text-sm text-[#9a4618] shadow-lg shadow-orange-900/10">
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#df7334]" />
                        <div>
                          <div className="font-semibold">
                            正在切换至 {switchingTargetChain === "usdt_trc20" ? "TRON Network (TRC20)" : "BNB Smart Chain (BEP20)"}…
                          </div>
                          <div className="mt-0.5 text-xs text-[#9a4618]/80">
                            正在生成新网络收款地址与精确金额，加载完成后将自动刷新，请勿关闭页面。
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : null}
                <div className={cn("transition-opacity duration-200", switchingChain && "pointer-events-none opacity-45")}>
                  {/* 2. 倒计时进度条（独立下沉组件，避免每秒重渲染整页与二维码） */}
                  <UsdtCountdownProgressBar
                    expiresAt={recharge.expiresAt}
                    totalSeconds={rechargeCountdownTotal}
                    className="mb-3.5"
                  />

                  {/* 3. 二维码 + 精确金额与地址区 */}
                  <div className="grid items-center gap-5 sm:grid-cols-[200px_1fr]">
                    <div className="flex flex-col items-center rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs">
                      <LocalAddressQr value={recharge.paymentAddress} networkLabel={isTrc20Recharge ? "USDT-TRC20" : "USDT-BEP20"} />
                      <span className="mt-2.5 text-center text-[11px] font-medium leading-4 text-slate-500">
                        纯 {isTrc20Recharge ? "TRC20" : "BEP20"} 收款地址二维码
                        <br />
                        币安 / OKX / 钱包直接扫
                      </span>
                    </div>

                    <div className="space-y-3.5">
                      {/* 精确金额 */}
                      <div className="rounded-2xl border border-amber-200/90 bg-amber-50/50 p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-amber-900">精确应付金额（请勿四舍五入）</span>
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                            唯一识别尾数
                          </span>
                        </div>
                        <div className="mt-1.5 flex items-center justify-between gap-2">
                          <div className="flex items-baseline gap-1.5">
                            <span className="font-mono text-2xl font-black tracking-tight text-slate-950">
                              {recharge.expectedUsdtAmount ?? "—"}
                            </span>
                            <span className="text-sm font-bold text-slate-600">USDT</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => void copyRechargeText(recharge.expectedUsdtAmount ?? "")}
                            className="rounded-xl bg-[#df7334] px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#c85e22] active:scale-95"
                          >
                            复制金额
                          </button>
                        </div>
                        <p className="mt-1.5 text-[11px] text-amber-800/90">
                          ⚠️ 交易所提币会额外扣除网络手续费，请确保<strong>实际到账金额</strong>等于上方数字。
                        </p>
                      </div>

                      {/* 收款地址 */}
                      <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-600">
                            收款地址 (<span className="text-[#c85e22]">{isTrc20Recharge ? "TRC20" : "BEP20"}</span>)
                          </span>
                          <button
                            type="button"
                            onClick={() => void copyRechargeText(recharge.paymentAddress ?? "")}
                            className="rounded-lg border border-orange-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#c85e22] transition hover:bg-orange-50 active:scale-95"
                          >
                            复制地址
                          </button>
                        </div>
                        <div className="mt-1.5 break-all font-mono text-xs font-semibold leading-5 text-slate-900 select-all">
                          {recharge.paymentAddress}
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-200/70 pt-2 text-[11px] text-slate-500">
                          <span>USDT 合约核对：</span>
                          <button
                            type="button"
                            onClick={() => recharge.paymentTokenContract && void copyRechargeText(recharge.paymentTokenContract)}
                            className="truncate font-mono text-slate-600 hover:text-[#c85e22]"
                          >
                            {recharge.paymentTokenContract
                              ? `${recharge.paymentTokenContract.slice(0, 8)}...${recharge.paymentTokenContract.slice(-6)}`
                              : "—"}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 4. 三步极简指引 */}
                  <div className="mt-3.5 grid grid-cols-3 gap-2 rounded-2xl bg-slate-50 p-2 text-center text-xs">
                    <div className="rounded-xl bg-white p-2 shadow-2xs">
                      <div className="mx-auto mb-1 flex h-5 w-5 items-center justify-center rounded-full bg-orange-100 text-[11px] font-bold text-[#c85e22]">
                        1
                      </div>
                      <div className="font-semibold text-slate-800">扫码 / 复制地址</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">打开币安 / 欧易 / 钱包</div>
                    </div>
                    <div className="rounded-xl bg-white p-2 shadow-2xs">
                      <div className="mx-auto mb-1 flex h-5 w-5 items-center justify-center rounded-full bg-orange-100 text-[11px] font-bold text-[#c85e22]">
                        2
                      </div>
                      <div className="font-semibold text-slate-800">选对网络与金额</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        网络选 {isTrc20Recharge ? "TRC20" : "BEP20"}，填精确金额
                      </div>
                    </div>
                    <div className="rounded-xl bg-white p-2 shadow-2xs">
                      <div className="mx-auto mb-1 flex h-5 w-5 items-center justify-center rounded-full bg-orange-100 text-[11px] font-bold text-[#c85e22]">
                        3
                      </div>
                      <div className="font-semibold text-slate-800">等待自动入账</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">链上确认后自动充值</div>
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/70 bg-amber-50/50 px-3.5 py-1.5 text-[11px] text-amber-900">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                      首次使用 USDT 转账？
                    </span>
                    <Link href="/tutorials?topic=binance" className="inline-flex items-center gap-1 font-bold text-[#c85e22] hover:underline">
                      <BookOpen className="h-3.5 w-3.5" />
                      查看币安买币与提现教程 →
                    </Link>
                  </div>
                </div>
                </div>
              ) : null}

              {/* 5. 折叠的高级补单入口（紧凑单行，展开仍保持一页屏） */}
              {canSubmitRechargeTxHash ? (
                <details className="mt-2.5 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 text-xs">
                  <summary className="cursor-pointer select-none font-semibold text-slate-600">
                    已转账超过 3 分钟未自动识别？点击展开 TxHash fallback（可选）加速核验
                  </summary>
                  <div className="mt-2 space-y-1.5">
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        value={txHash}
                        onChange={(event) => setTxHash(event.target.value)}
                        placeholder={isTrc20Recharge ? "粘贴 64 位 TRON 交易哈希（不含 0x，正常转账无需填写）" : "粘贴 0x 开头的 66 位 BSC 交易哈希（正常充值无需填写）"}
                        className="h-8 min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs outline-none focus:border-[#df7334]"
                      />
                      <div className="flex gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          className="h-8 shrink-0 rounded-xl px-2.5 text-xs"
                          onClick={async () => {
                            try {
                              const text = (await navigator.clipboard.readText()).trim();
                              if (text) { setTxHash(text); toast.success("已粘贴交易哈希"); }
                            } catch {
                              toast.error("无法读取剪贴板，请手动粘贴");
                            }
                          }}
                        >
                          <ClipboardPaste className="mr-1 h-3.5 w-3.5" />
                          粘贴
                        </Button>
                        <Button
                          type="button"
                          onClick={() => void verifyRechargeTxHash()}
                          disabled={!txHashValid || verifying}
                          className="h-8 shrink-0 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800"
                        >
                          {verifying ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                          提交核验
                        </Button>
                      </div>
                    </div>
                    {txHash && !txHashValid ? (
                      <div className="text-xs text-red-600">
                        {isTrc20Recharge
                          ? "请输入合法的 64 位十六进制 TRON TxHash（不含 0x 前缀）。"
                          : "请输入合法的 0x 开头 64 位十六进制 TxHash。"}
                      </div>
                    ) : null}
                    {verifyMessage ? <div className="text-xs font-medium text-emerald-700">{verifyMessage}</div> : null}
                  </div>
                </details>
              ) : null}
            </div>

            {/* 右侧付款摘要玻璃卡 */}
            <div className="flex h-fit flex-col justify-between rounded-3xl border border-[#f0e4d8] bg-white/95 p-5 shadow-[0_20px_50px_-24px_rgba(133,82,43,0.18)] sm:p-6">
              <div>
                <h2 className="text-base font-bold text-slate-900">付款摘要</h2>
                <div className="mt-4 space-y-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="shrink-0 text-slate-500">业务单号</span>
                    <button
                      type="button"
                      onClick={() => void copyRechargeText(recharge.rechargeNo)}
                      className="inline-flex min-w-0 items-center gap-1 truncate font-mono font-semibold text-slate-800 hover:text-[#c85e22]"
                    >
                      <span className="truncate">{recharge.rechargeNo}</span>
                      <Copy className="h-3 w-3 shrink-0" />
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">充值金额</span>
                    <span className="font-semibold text-slate-900">
                      ¥{recharge.requestedCnyAmount ?? recharge.requestedAmount} CNY
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">锁定汇率</span>
                    <span className="font-semibold text-slate-700">
                      {recharge.lockedSettlementRate ? `1 USDT = ${recharge.lockedSettlementRate} CNY` : "—"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    <span className="text-slate-500">当前网络</span>
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-0.5 font-semibold",
                        isTrc20Recharge ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700"
                      )}
                    >
                      {isTrc20Recharge ? "TRON Network (TRC20)" : "BNB Smart Chain (BEP20)"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">应付 USDT</span>
                    <span className="font-mono text-base font-black text-[#c85e22]">
                      {recharge.expectedUsdtAmount ?? "—"} USDT
                    </span>
                  </div>
                  {recharge.actualReceivedUsdt ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">实际到账</span>
                      <span className="font-mono font-semibold text-emerald-700">{recharge.actualReceivedUsdt} USDT</span>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">当前状态</span>
                    <span className="rounded-full bg-orange-50 px-2.5 py-0.5 font-semibold text-[#c85e22]">
                      {switchingChain ? "切换网络中…" : rechargeStatusLabel(recharge.status)}
                    </span>
                  </div>
                </div>

                <div className="mt-5 rounded-2xl border border-red-100 bg-red-50/60 p-3.5 text-[11px] leading-5 text-red-800">
                  <div className="font-bold">防丢币提醒</div>
                  <ul className="mt-1 list-disc space-y-1 pl-4">
                    <li>切勿跨链转账（如把 TRC20 转到 BEP20 地址），资产将无法找回。</li>
                    <li>超时后请勿向旧金额/旧地址转账，请重新发起充值单。</li>
                  </ul>
                </div>
              </div>

              <div className="mt-6 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void loadRecharge({ silent: true });
                    toast.success("已触发链上入账状态刷新");
                  }}
                  className="h-10 w-full rounded-xl bg-slate-900 text-xs font-semibold text-white transition hover:bg-slate-800"
                >
                  我已完成转账，立即查账
                </button>
                <button
                  type="button"
                  onClick={openPublicSupport}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  遇到问题？联系在线客服
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </PublicLayout>
  );
}

function LiuhaoyiRechargePaymentPanel({
  recharge,
  onRechargeChanged,
}: {
  recharge: RechargeRecord;
  onRechargeChanged: () => Promise<RechargeRecord | null>;
}) {
  const [session, setSession] = useState<PaymentSession | null>(null);
  const [sessionStatus, setSessionStatus] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const createStarted = useRef(false);
  const channel = recharge.channelCode === "wechat_pay" ? "wechat" : recharge.channelCode;
  const completed = String(recharge.status) === "succeeded";
  const providerPaid = sessionStatus === "paid";
  const effectiveExpiresAt = session?.expiresAt ?? recharge.expiresAt;
  const expiredByClock = useExpiryFlag(effectiveExpiresAt);
  const expired = sessionStatus === "expired" || expiredByClock || isRechargePastDue(effectiveExpiresAt);

  useEffect(() => {
    if (completed || expired) {
      setLoading(false);
      return;
    }
    if (createStarted.current && session) {
      setLoading(false);
      return;
    }
    createStarted.current = true;
    let active = true;
    void (async () => {
      try {
        const response = await fetchWithTimeout("/api/payments/create", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ businessType: "recharge", businessNo: recharge.rechargeNo, channel }),
        });
        const payload = await response.json().catch(() => null) as (PaymentSession & { error?: string; code?: string }) | null;
        if (payload?.code === "SESSION_FAILED_REQUIRES_REVIEW") {
          if (active) setError("此前支付会话创建结果未确认，请勿重复创建或付款，请刷新充值记录或联系客服。");
          return; // No retry: createStarted is UX only; the RPC is the safety boundary.
        }
        if (!response.ok || !payload?.sessionNo) throw new Error(payload?.error ?? "付款会话创建失败");
        if (active) {
          setSession(payload);
          setSessionStatus(payload.status);
        }
      } catch (sessionError) {
        if (active) setError(getOrderErrorMessage(sessionError, "付款会话创建失败"));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
      if (!session) createStarted.current = false;
    };
  }, [channel, completed, expired, recharge.rechargeNo, session]);

  useEffect(() => {
    if (!session?.sessionNo || completed || expired) return;
    let stopped = false;
    let inFlight = false;
    let timer: number | null = null;
    const schedule = () => {
      if (stopped) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => void poll(), document.hidden ? 15000 : 4000);
    };
    const poll = async () => {
      if (stopped || inFlight) return;
      inFlight = true;
      try {
        const response = await fetchWithTimeout(`/api/payments/status/${encodeURIComponent(session.sessionNo)}`, { cache: "no-store" });
        const payload = await response.json().catch(() => null) as PaymentStatus | null;
        if (stopped || !response.ok || !payload) return;
        setSessionStatus(payload.status);
        if (payload.status === "paid") {
          await onRechargeChanged();
          return;
        }
      } catch {
        // Network error on a single poll must not throw unhandled rejection.
      } finally {
        inFlight = false;
      }
      schedule();
    };
    schedule();
    return () => {
      stopped = true;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [completed, expired, onRechargeChanged, session?.sessionNo]);

  if (completed) {
    return <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"><div className="font-semibold">充值成功</div><div className="mt-1">人民币余额入账由统一支付完成流程处理。</div></div>;
  }
  if (expired) return <ExpiredRechargeNotice rechargeNo={recharge.rechargeNo} />;
  if (loading) return <div className="flex items-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" />正在获取付款信息...</div>;
  if (error) return <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}。请返回充值记录确认状态后再重试，勿重复创建或付款。</div>;
  if (!session) return null;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">请核对金额后完成付款。支付结果以服务端异步回调和统一支付状态为准，请勿重复付款。</div>
      {session.providerExternalFeeDisclosure ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-900">{session.providerExternalFeeDisclosure}</div> : null}
      {providerPaid ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">支付渠道已确认付款，正在完成余额入账，请勿重复付款。</div> : null}
      {session.qrCodeValue ? (
        <LocalPaymentQr
          value={session.qrCodeValue}
          channelCode={recharge.channelCode}
          clientDevice={session.clientDevice}
        />
      ) : null}
      <div className="space-y-3 rounded-xl bg-slate-50 p-4 text-sm">
        <Info label="应付金额" value={`${session.payableAmount.toFixed(2)} CNY`} strong />
        <Info label="支付状态" value={getStatusText(sessionStatus || session.status)} />
        <Info label="支付截止时间" value={formatDate(session.expiresAt)} />
        <Info label="待支付剩余时间" value={<PaymentRemainingText expiresAt={effectiveExpiresAt} />} />
      </div>
      {session.paymentUrl ? <Button asChild className="w-full"><a href={session.paymentUrl} target="_blank" rel="noreferrer">打开付款页面<ExternalLink className="ml-2 h-4 w-4" /></a></Button> : null}
      {!providerPaid && session.submitForm ? <Button type="button" className="w-full" onClick={() => submitPaymentForm(session.submitForm)}>打开付款页面<ExternalLink className="ml-2 h-4 w-4" /></Button> : null}
      {session.deepLinkUrl ? <Button asChild className="w-full" variant="outline"><a href={session.deepLinkUrl}>{recharge.channelCode === "wechat" ? "打开微信支付" : (recharge.channelCode === "alipay" || recharge.channelCode === "alipay_invoice") ? "打开支付宝支付" : "在支付客户端中打开"}<ExternalLink className="ml-2 h-4 w-4" /></a></Button> : null}
      {!session.qrCodeValue && !session.paymentUrl && !session.deepLinkUrl && !session.submitForm ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">渠道未返回可展示的付款入口，请勿付款并联系客服。</div> : null}
    </div>
  );
}

function LocalPaymentQr({
  value,
  channelCode,
  clientDevice,
}: {
  value: string;
  channelCode?: string | null;
  clientDevice?: "pc" | "mobile" | "wechat" | "alipay";
}) {
  const mobileContext = clientDevice !== undefined && clientDevice !== "pc";
  const openAction = getQrPayloadOpenAction({ value, channelCode, clientDevice });
  const instruction = channelCode === "wechat"
    ? mobileContext
      ? "请使用微信打开支付"
      : "请使用微信扫一扫完成支付"
    : channelCode === "alipay" || channelCode === "alipay_invoice"
      ? mobileContext
        ? "请使用支付宝打开支付"
        : "请使用支付宝扫码完成支付"
      : "请使用对应的支付应用扫码";

  return (
    <div className="min-w-0 rounded-xl bg-slate-50 p-4 text-center">
      {openAction ? (
        <Button asChild className="mb-4 min-h-11 w-full">
          <a href={openAction.href}>{openAction.label}<ExternalLink className="ml-2 h-4 w-4" /></a>
        </Button>
      ) : null}
      <div className="mx-auto inline-flex max-w-full rounded-lg bg-white p-2" data-local-payment-qr="true">
        <QRCodeSVG
          value={value}
          size={240}
          level="L"
          marginSize={4}
          title="支付二维码"
          className="h-auto max-w-full"
        />
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{instruction}</p>
      {openAction ? <p className="mt-1 text-xs text-muted-foreground">{openAction.fallbackText}</p> : null}
    </div>
  );
}

function ExpiredRechargeNotice({ rechargeNo }: { rechargeNo: string }) {
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
      <div className="font-semibold">已过期 · 订单已自动关闭</div>
      <p className="mt-1">充值订单已超时关闭，请勿继续转账。如您已完成付款但会话已过期，请携带充值单号联系在线客服或提交工单处理。</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <code className="rounded bg-white px-2 py-1 text-xs">{rechargeNo}</code>
        <Button type="button" size="sm" variant="outline" onClick={() => void copyWithFeedback(rechargeNo)}>复制单号</Button>
        <Button type="button" size="sm" onClick={openPublicSupport}>联系在线客服</Button>
        <Button asChild size="sm" variant="outline">
          <Link href="/faq">提交工单</Link>
        </Button>
      </div>
    </div>
  );
}

function OrderPaymentPage({ orderNo }: { orderNo: string }) {
  const router = useRouter();
  const [order, setOrder] = useState<OrderRecord | null>(null);
  const [channels, setChannels] = useState<PaymentChannel[]>([]);
  const [selectedChannel, setSelectedChannel] = useState("");
  const [session, setSession] = useState<PaymentSession | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus | null>(null);
  const [bep20Session, setBep20Session] = useState<Bep20ChainSession | null>(null);
  const [txHash, setTxHash] = useState("");
  const [verifyingTx, setVerifyingTx] = useState(false);
  const [switchingChain, setSwitchingChain] = useState(false);
  const [loading, setLoading] = useState(true);
  const [creatingSession, setCreatingSession] = useState(false);
  const [error, setError] = useState("");
  const pollTimer = useRef<number | null>(null);
  const bep20PollTimer = useRef<number | null>(null);
  const bep20PollStartedAt = useRef(0);
  const bep20PollInFlight = useRef(false);
  const bep20VerifyInFlight = useRef(false);
  const switchChainInFlight = useRef(false);
  const orderSwitchEpochRef = useRef(0);
  const refreshedOverpaymentCredit = useRef<string | null>(null);
  const externalSessionStarted = useRef("");

  const firstItem = order?.order_items?.[0] ?? null;
  const orderStatus = normalizeOrderStatus(order?.status);
  const normalizedPaymentStatus = normalizePaymentStatus(order?.payment_status);
  const canPay =
    Boolean(order) &&
    orderStatus === "pending_payment" &&
    normalizedPaymentStatus === "unpaid";
  const currentStatus = normalizedPaymentStatus === "paid"
    ? "paid"
    : paymentStatus?.status ?? order?.payment_status ?? "unpaid";
  const sessionExpiredByClock = useExpiryFlag(session?.expiresAt);
  const sessionPaymentBlocked = Boolean(session) && (
    ["expired", "closed", "failed"].includes(String(paymentStatus?.status ?? ""))
    || sessionExpiredByClock
    || secondsLeft(session?.expiresAt) <= 0
  );
  const isBep20Order = order?.payment_method === "usdt_bep20";
  const isTrc20Order = order?.payment_method === "usdt_trc20";
  const isChainOrder = isBep20Order || isTrc20Order;
  const preferredExternalChannel = order?.payment_method === "wechat_pay" || order?.payment_method === "wechat"
    ? "wechat"
    : order?.payment_method === "alipay_invoice"
      ? "alipay_invoice"
      : order?.payment_method === "alipay"
        ? "alipay"
        : "";
  const bep20ExpiredByClock = useExpiryFlag(bep20Session?.expiresAt);
  const bep20Active = Boolean(bep20Session) && !bep20ExpiredByClock && secondsLeft(bep20Session?.expiresAt) > 0;

  const loadOrder = useCallback(async (options: { silent?: boolean } = {}) => {
    if (!orderNo) {
      setError("缺少订单编号");
      setLoading(false);
      return;
    }
    if (options.silent && switchChainInFlight.current) return;
    const requestEpoch = orderSwitchEpochRef.current;

    if (!options.silent) {
      setLoading(true);
      setError("");
    }
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(orderNo)}`, { cache: "no-store" });
      const result = (await response.json().catch(() => null)) as
        | { order?: OrderRecord; error?: string }
        | null;

      if (switchChainInFlight.current || requestEpoch !== orderSwitchEpochRef.current) return;

      if (response.status === 401) {
        router.push(`/login?redirect=${encodeURIComponent(`/payment?order=${orderNo}`)}`);
        return;
      }

      if (!response.ok) throw new Error(result?.error ?? "订单读取失败");
      setOrder(result?.order ?? null);
      const orderPaymentMethod = result?.order?.payment_method;
      if (orderPaymentMethod === "usdt_bep20") setSelectedChannel("usdt_bep20");
      else if (orderPaymentMethod === "usdt_trc20") setSelectedChannel("usdt_trc20");
      else if (orderPaymentMethod === "wechat_pay" || orderPaymentMethod === "wechat") setSelectedChannel("wechat");
      else if (orderPaymentMethod === "alipay_invoice") setSelectedChannel("alipay_invoice");
      else if (orderPaymentMethod === "alipay") setSelectedChannel("alipay");
    } catch (loadError) {
      if (!options.silent) setError(getOrderErrorMessage(loadError, "订单读取失败"));
    } finally {
      if (!options.silent) setLoading(false);
    }
  }, [orderNo, router]);

  const loadChannels = useCallback(async () => {
    try {
      const response = await fetch("/api/recharges/channels", { cache: "no-store" });
      const result = (await response.json().catch(() => null)) as
        | { channels?: PaymentChannel[]; error?: string }
        | null;
      if (!response.ok) throw new Error(result?.error ?? "支付渠道读取失败");
      const enabled = (result?.channels ?? []).filter((channel) => channel.enabled !== false);
      setChannels(enabled);
      setSelectedChannel((current) => current || enabled[0]?.code || enabled[0]?.channel_code || "");
    } catch (channelError) {
      setError(getOrderErrorMessage(channelError, "支付渠道读取失败"));
    }
  }, []);

  useEffect(() => {
    loadOrder();
    loadChannels();
  }, [loadChannels, loadOrder]);

  const selectedChannelInfo = useMemo(
    () => channels.find((channel) => (channel.code || channel.channel_code) === selectedChannel) ?? null,
    [channels, selectedChannel]
  );

  const createSessionInFlight = useRef(false);
  const [refreshingStatus, setRefreshingStatus] = useState(false);

  async function createSession(channelCode = selectedChannel) {
    if (!order || !channelCode || creatingSession || createSessionInFlight.current) return;
    createSessionInFlight.current = true;
    setCreatingSession(true);
    setError("");
    setSession(null);
    setPaymentStatus(null);
    try {
      const response = await fetchWithTimeout("/api/payments/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessType: "order",
          businessNo: order.order_no,
          channel: channelCode,
        }),
      });
      if (response.status === 401) {
        router.push(`/login?redirect=${encodeURIComponent(`/payment?order=${order.order_no}`)}`);
        return;
      }
      const result = (await response.json().catch(() => null)) as (PaymentSession & { error?: string }) | null;
      if (!response.ok) throw new Error(result?.error ?? "支付会话创建失败");
      setSession(result);
    } catch (sessionError) {
      externalSessionStarted.current = "";
      toast.error(getOrderErrorMessage(sessionError, "支付会话创建失败"));
    } finally {
      createSessionInFlight.current = false;
      setCreatingSession(false);
    }
  }

  useEffect(() => {
    if (!order?.order_no || !preferredExternalChannel || !canPay || session || creatingSession) return;
    if (externalSessionStarted.current === order.order_no) return;
    externalSessionStarted.current = order.order_no;
    void createSession(preferredExternalChannel);
  }, [canPay, creatingSession, order?.order_no, preferredExternalChannel, session]);

  const loadBep20Session = useCallback(async (options: { create?: boolean; silent?: boolean } = {}) => {
    if (!order?.order_no || creatingSession) return false;
    if (options.silent && switchChainInFlight.current) return false;
    const requestEpoch = orderSwitchEpochRef.current;
    const trc20 = order.payment_method === "usdt_trc20";
    const sessionEndpoint = trc20 ? "/api/payments/trc20/session" : "/api/payments/bep20/session";
    const defaultErr = trc20 ? "USDT-TRC20 支付单创建失败" : "USDT-BEP20 支付单创建失败";
    if (!options.silent) {
      setCreatingSession(true);
      setError("");
    }
    try {
      const response = options.create
        ? await fetch(sessionEndpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ order: order.order_no }),
          })
        : await fetch(`${sessionEndpoint}?order=${encodeURIComponent(order.order_no)}`, { cache: "no-store" });
      const result = (await response.json().catch(() => null)) as (Bep20ChainSession & { error?: string }) | null;
      if (switchChainInFlight.current || requestEpoch !== orderSwitchEpochRef.current) return false;
      if (!response.ok) throw new Error(result?.error ?? defaultErr);
      setBep20Session(result);
      if (result?.status === "paid") {
        void loadOrder({ silent: true });
      }
      if (options.silent) {
        if (result?.prefillSubmittedTxHash && result.submittedTxHash) {
          setTxHash((current) => current || result.submittedTxHash || "");
        }
      } else {
        setTxHash(result?.prefillSubmittedTxHash ? result.submittedTxHash ?? "" : "");
      }
      return true;
    } catch (sessionError) {
      if (!options.silent) {
        const message = getOrderErrorMessage(sessionError, defaultErr);
        if (options.create) toast.error(message);
        else setError(message);
      }
      return false;
    } finally {
      if (!options.silent) setCreatingSession(false);
    }
  }, [creatingSession, loadOrder, order?.order_no, order?.payment_method]);

  const verifyBep20TxHash = useCallback(async (options: { txHash?: string; silent?: boolean } = {}) => {
    const candidateTxHash = String(options.txHash ?? txHash).trim();
    const trc20 = order?.payment_method === "usdt_trc20";
    const hashValid = trc20
      ? /^[0-9a-fA-F]{64}$/.test(candidateTxHash)
      : /^0x[0-9a-fA-F]{64}$/.test(candidateTxHash);
    if (!order?.order_no || bep20VerifyInFlight.current || !hashValid) return false;
    bep20VerifyInFlight.current = true;
    if (!options.silent) {
      setVerifyingTx(true);
      setError("");
    }
    try {
      const verifyEndpoint = trc20 ? "/api/payments/trc20/verify" : "/api/payments/bep20/verify";
      const response = await fetch(verifyEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order: order.order_no,
          tx_hash: candidateTxHash,
        }),
      });
      const result = (await response.json().catch(() => null)) as (Bep20ChainSession & { error?: string }) | null;
      if (!response.ok) throw new Error(result?.error ?? "链上交易校验失败");
      setBep20Session(result);
      if (result?.status === "paid") {
        await loadOrder({ silent: true });
      }
      return true;
    } catch (verifyError) {
      if (!options.silent) toast.error(getOrderErrorMessage(verifyError, "链上交易校验失败"));
      return false;
    } finally {
      bep20VerifyInFlight.current = false;
      if (!options.silent) setVerifyingTx(false);
    }
  }, [loadOrder, order?.order_no, order?.payment_method, txHash]);

  const handleSwitchOrderChain = useCallback(async (targetChain: "usdt_bep20" | "usdt_trc20") => {
    if (
      !order?.order_no ||
      order.payment_method === targetChain ||
      switchingChain ||
      switchChainInFlight.current ||
      verifyingTx ||
      creatingSession
    ) {
      return;
    }
    switchChainInFlight.current = true;
    orderSwitchEpochRef.current += 1;
    toast.dismiss(USDT_SWITCH_TOAST_ID);
    if (bep20PollTimer.current !== null) {
      window.clearTimeout(bep20PollTimer.current);
      bep20PollTimer.current = null;
    }
    setSwitchingChain(true);
    setError("");
    try {
      const response = await fetchWithTimeout(
        `/api/orders/${encodeURIComponent(order.order_no)}/switch-usdt-chain`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ targetChain }),
        }
      );
      const payload = (await response.json().catch(() => null)) as
        | { ok?: boolean; paymentMethod?: string; session?: Bep20ChainSession; error?: string }
        | null;
      if (response.status === 401) {
        router.push(`/login?redirect=${encodeURIComponent(`/payment?order=${order.order_no}`)}`);
        return;
      }
      if (!response.ok || !payload?.ok || !payload.session) {
        throw new Error(payload?.error ?? "切换支付网络失败，请稍后重试");
      }
      setOrder((prev) => (prev ? { ...prev, payment_method: targetChain } : prev));
      setSelectedChannel(targetChain);
      setBep20Session(payload.session);
      setTxHash("");
      toast.success(
        targetChain === "usdt_trc20"
          ? "已切换为 TRON Network (TRC20)，请核对新的收款地址与金额"
          : "已切换为 BNB Smart Chain (BEP20)，请核对新的收款地址与金额",
        { id: USDT_SWITCH_TOAST_ID }
      );
    } catch (switchError) {
      toast.error(getOrderErrorMessage(switchError, "切换支付网络失败，请稍后重试"), {
        id: USDT_SWITCH_TOAST_ID,
      });
    } finally {
      switchChainInFlight.current = false;
      setSwitchingChain(false);
    }
  }, [creatingSession, order?.order_no, order?.payment_method, router, switchingChain, verifyingTx]);

  async function queryStatus(sessionNo: string) {
    const response = await fetchWithTimeout(`/api/payments/status/${encodeURIComponent(sessionNo)}`, { cache: "no-store" });
    if (response.status === 401 && order?.order_no) {
      router.push(`/login?redirect=${encodeURIComponent(`/payment?order=${order.order_no}`)}`);
      return null;
    }
    const result = (await response.json().catch(() => null)) as (PaymentStatus & { error?: string }) | null;
    if (!response.ok) throw new Error(result?.error ?? "支付状态查询失败");
    setPaymentStatus(result);
    if (result?.status === "paid") {
      await loadOrder();
    }
    return result;
  }

  async function handleManualRefreshStatus(sessionNo: string) {
    if (refreshingStatus) return;
    setRefreshingStatus(true);
    try {
      await queryStatus(sessionNo);
    } catch (refreshError) {
      toast.error(getOrderErrorMessage(refreshError, "支付状态查询失败，请稍后重试"));
    } finally {
      setRefreshingStatus(false);
    }
  }

  useEffect(() => {
    if (!session?.sessionNo) return;
    if (pollTimer.current) window.clearTimeout(pollTimer.current);

    let stopped = false;
    const tick = async () => {
      if (stopped) return;
      if (document.hidden) {
        pollTimer.current = window.setTimeout(tick, 8000);
        return;
      }

      try {
        const status = await queryStatus(session.sessionNo);
        if (stopped) return;
        if (["paid", "failed", "expired", "closed"].includes(String(status?.status))) return;
      } catch {
        // 单次状态查询失败不打断收银台，下一轮继续。
      }
      if (stopped) return;
      pollTimer.current = window.setTimeout(tick, 5000);
    };

    pollTimer.current = window.setTimeout(tick, 1000);
    return () => {
      stopped = true;
      if (pollTimer.current) window.clearTimeout(pollTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.sessionNo]);

  useEffect(() => {
    if (isChainOrder && order?.order_no && !bep20Session && !loading) {
      void loadBep20Session();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isChainOrder, order?.order_no, loading]);

  useEffect(() => {
    if (!isChainOrder || !order?.order_no || !bep20Session) return;
    const liveOrderStatus = normalizeOrderStatus(order.status);
    const livePaymentStatus = normalizePaymentStatus(order.payment_status);
    if (["delivered", "completed", "expired", "failed", "cancelled"].includes(liveOrderStatus)) return;

    let stopped = false;
    bep20PollStartedAt.current = Date.now();

    const schedule = () => {
      if (stopped) return;
      if (bep20PollTimer.current !== null) window.clearTimeout(bep20PollTimer.current);
      const elapsed = Date.now() - bep20PollStartedAt.current;
      const delay = document.hidden ? 15000 : elapsed < 120000 ? 4000 : 10000;
      bep20PollTimer.current = window.setTimeout(tick, delay);
    };
    const tick = async () => {
      if (stopped) return;
      if (!document.hidden && !bep20PollInFlight.current) {
        bep20PollInFlight.current = true;
        try {
          const submittedTxHash = String(bep20Session.submittedTxHash ?? "").trim();
          const validHash = isTrc20Order
            ? /^[0-9a-fA-F]{64}$/.test(submittedTxHash)
            : /^0x[0-9a-fA-F]{64}$/.test(submittedTxHash);
          const shouldRecheckSubmittedTransaction = !isTrc20Order
            && ["submitted", "confirming"].includes(bep20Session.status)
            && validHash;
          if (shouldRecheckSubmittedTransaction) {
            await verifyBep20TxHash({ txHash: submittedTxHash, silent: true });
          }
          await Promise.all([loadOrder({ silent: true }), loadBep20Session({ silent: true })]);
        } finally {
          bep20PollInFlight.current = false;
        }
      }
      schedule();
    };

    const handleVisibilityChange = () => {
      if (stopped || document.hidden) return;
      if (bep20PollTimer.current !== null) window.clearTimeout(bep20PollTimer.current);
      void tick();
    };

    // Keep polling through waiting, confirmation, manual review, and paid-but-not-delivered states.
    if (livePaymentStatus !== "paid" || liveOrderStatus !== "delivered") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
      schedule();
    }
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (bep20PollTimer.current !== null) window.clearTimeout(bep20PollTimer.current);
    };
  }, [
    bep20Session?.chainSessionId,
    bep20Session?.paymentAction,
    bep20Session?.status,
    isChainOrder,
    isTrc20Order,
    loadBep20Session,
    loadOrder,
    order?.order_no,
    order?.payment_status,
    order?.status,
    verifyBep20TxHash,
  ]);

  useEffect(() => {
    const processedAt = bep20Session?.overpaymentCredit?.processedAt ?? null;
    if (!processedAt || refreshedOverpaymentCredit.current === processedAt) return;
    refreshedOverpaymentCredit.current = processedAt;
    notifyAccountBalanceUpdated();
  }, [bep20Session?.overpaymentCredit?.processedAt]);

  async function copyText(value: string) {
    await copyWithFeedback(value);
  }

  const isPaidSuccessView = Boolean(order && normalizedPaymentStatus === "paid");
  const isDeliveredOrder = Boolean(
    order && (
      orderStatus === "delivered" ||
      order.fulfillment_status === "delivered" ||
      order.order_deliveries?.[0]?.delivery_status === "delivered"
    )
  );
  const isManualDeliveryOrder = Boolean(
    order && ["manual", "manual_delivery"].includes(String(order.delivery_type ?? firstItem?.delivery_type ?? ""))
  );
  const isShippingDeliveryOrder = Boolean(
    order && ["shipping", "physical"].includes(String(order.delivery_type ?? firstItem?.delivery_type ?? "").toLowerCase())
  );
  const paymentMethodLabel = useMemo(() => {
    const method = String(order?.payment_method ?? "").trim().toLowerCase();
    if (method === "balance") return "站内余额支付";
    if (method === "alipay") return "支付宝";
    if (method === "alipay_invoice") return "支付宝开票";
    if (method === "wechat" || method === "wechat_pay") return "微信支付";
    if (method === "usdt_bep20") return "USDT (BEP20)";
    if (method === "usdt_trc20") return "USDT (TRC20)";
    return method || "在线支付";
  }, [order?.payment_method]);

  const orderProductLinks = useMemo(() => {
    const snap =
      firstItem?.product_snapshot && typeof firstItem.product_snapshot === "object"
        ? (firstItem.product_snapshot as Record<string, unknown>)
        : null;
    const slugOrId =
      String(firstItem?.product_slug ?? snap?.slug ?? firstItem?.product_id ?? snap?.id ?? "").trim();
    const detailHref = slugOrId ? `/products/${encodeURIComponent(slugOrId)}` : null;

    const haystack = [
      firstItem?.product_name,
      firstItem?.sku_title,
      firstItem?.product_slug,
      firstItem?.category_name,
      typeof snap?.slug === "string" ? snap.slug : "",
      typeof snap?.category_name === "string" ? snap.category_name : "",
      typeof snap?.subcategory_slug === "string" ? snap.subcategory_slug : "",
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    let tutorial: { href: string; label: string } | null = null;
    if (/apple[\s-]?id|苹果[\s-]?id|小火箭|shadowrocket|quantumult|itunes|app\s*store/.test(haystack)) {
      tutorial = { href: "/tutorials?topic=apple-id", label: "Apple ID 使用教程" };
    } else if (/giffgaff/.test(haystack)) {
      tutorial = { href: "/tutorials?topic=giffgaff", label: "Giffgaff 使用教程" };
    } else if (/haha/.test(haystack)) {
      tutorial = { href: "/tutorials?topic=haha-sim", label: "Haha SIM 使用教程" };
    } else if (/one[\s-]?nz|新西兰/.test(haystack)) {
      tutorial = { href: "/tutorials?topic=one-nz", label: "One NZ 使用教程" };
    } else if (/rakuten|乐天/.test(haystack)) {
      tutorial = { href: "/tutorials?topic=rakuten-mobile", label: "日本乐天 SIM 教程" };
    } else if (/chatgpt|openai|codex/.test(haystack)) {
      tutorial = { href: "/tutorials?topic=chatgpt-guide", label: "ChatGPT 使用教程" };
    } else if (/gemini/.test(haystack)) {
      tutorial = { href: "/tutorials?topic=gemini", label: "Gemini 使用教程" };
    } else if (/gmail|google|谷歌/.test(haystack)) {
      tutorial = { href: "/tutorials?topic=google-region", label: "Google / Gmail 使用教程" };
    } else if (/facebook|\bfb\b|脸书/.test(haystack)) {
      tutorial = { href: "/tutorials?topic=facebook", label: "Facebook 使用教程" };
    } else if (/twitter|x-twitter|推特/.test(haystack)) {
      tutorial = { href: "/tutorials?topic=twitter", label: "X (Twitter) 使用教程" };
    }

    return { detailHref, tutorial };
  }, [firstItem]);

  const isUsdtOrderStage = Boolean(!isPaidSuccessView && isChainOrder && order);

  return (
    <PublicLayout mobileNavigationUntilLg>
      <div
        className={cn(
          "mx-auto w-full",
          isUsdtOrderStage
            ? "flex min-h-[calc(100dvh-108px)] max-w-[1100px] flex-col justify-center space-y-3"
            : "max-w-5xl space-y-4"
        )}
      >
        {!isPaidSuccessView ? (
          isChainOrder && order ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#e67b39] to-[#c85e22] text-sm font-black text-white shadow-sm">
                  JL
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-lg font-bold text-slate-900">Jianlian 收银台</h1>
                    <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-[11px] font-semibold text-[#c85e22]">
                      {isTrc20Order ? "USDT · TRC20" : "USDT · BEP20"}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    {isTrc20Order
                      ? "支持链上自动扫描入账 · 无需手动填写 TxHash"
                      : "锁定汇率与精确尾数 · 链上确认后自动发货"}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {bep20Active && normalizedPaymentStatus !== "paid" ? (
                  <div className="flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-semibold text-emerald-700">
                    <span className="relative flex h-2 w-2">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                      <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                    </span>
                    <span>实时监听链上转账中</span>
                  </div>
                ) : null}
                <Button variant="outline" size="sm" className="rounded-xl text-xs" asChild>
                  <Link href={`/account/orders/${encodeURIComponent(order.order_no)}`}>返回订单</Link>
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold text-foreground">收银台</h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  选择已开放的支付方式，创建真实支付会话后完成付款。
                </p>
              </div>
              {order ? (
                <Button variant="outline" asChild>
                  <Link href={`/account/orders/${encodeURIComponent(order.order_no)}`}>返回订单</Link>
                </Button>
              ) : null}
            </div>
          )
        ) : null}

        {error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        ) : null}

        {loading ? (
          <Card>
            <CardContent className="p-6 text-sm text-muted-foreground">正在读取订单...</CardContent>
          </Card>
        ) : !order ? (
          <Card>
            <CardContent className="space-y-4 p-6 text-center">
              <div className="text-sm text-muted-foreground">订单不存在或无权访问。</div>
              <Button variant="outline" onClick={() => void loadOrder()}>
                <RefreshCw className="mr-2 h-4 w-4" />
                重新加载
              </Button>
            </CardContent>
          </Card>
        ) : isPaidSuccessView ? (
          <div data-testid="payment-success-delivery-view" className="space-y-4">
            {/* 通用支付成功顶部英雄横幅 */}
            <section className="relative overflow-hidden rounded-[26px] border border-emerald-200/80 bg-gradient-to-br from-emerald-50/90 via-white to-[#fff7ee] p-5 shadow-[0_14px_38px_-24px_rgba(16,120,80,0.28)] sm:p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3.5 sm:items-center">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-md shadow-emerald-500/25">
                    {isDeliveredOrder ? (
                      <PackageCheck className="h-6 w-6" />
                    ) : (
                      <CheckCircle2 className="h-6 w-6" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h1 className="text-xl font-black tracking-tight text-slate-900 sm:text-2xl">
                        {isDeliveredOrder
                          ? "支付成功 · 已完成交付"
                          : isShippingDeliveryOrder
                            ? "支付成功 · 待安排物流发货"
                            : isManualDeliveryOrder
                              ? "支付成功 · 等待人工处理"
                              : "支付成功 · 正在为您交付"}
                      </h1>
                      <span className="inline-flex items-center rounded-full bg-emerald-100/90 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                        {paymentMethodLabel}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-5 text-slate-600 sm:text-sm">
                      {isDeliveredOrder
                        ? "交付内容已在下方就绪，请点击显示或一键复制并妥善保存。"
                        : isShippingDeliveryOrder
                          ? "您的实物订单已确认收款，我们将尽快安排物流发出，发货后可在订单详情查看快递单号。"
                          : isManualDeliveryOrder
                            ? "您的订单已确认收款，将由客服按顺序为您人工交付，请留意站内订单状态与预留邮箱。"
                            : "系统已确认收款，正在自动提取并校验商品交付内容，通常几秒内完成。"}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                  <Button variant="outline" size="sm" className="h-9 rounded-xl border-orange-200 bg-white/90 text-xs font-semibold hover:bg-orange-50" asChild>
                    <Link href={`/account/orders/${encodeURIComponent(order.order_no)}`}>订单详情</Link>
                  </Button>
                  <Button variant="outline" size="sm" className="h-9 rounded-xl border-orange-200 bg-white/90 text-xs font-semibold hover:bg-orange-50" asChild>
                    <Link href="/products/all">
                      <ShoppingBag className="mr-1.5 h-3.5 w-3.5 text-primary" />
                      继续逛逛
                    </Link>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={openPublicSupport}
                    className="h-9 rounded-xl bg-gradient-to-r from-[#e67b39] to-[#d96727] text-xs font-semibold text-white shadow-sm hover:opacity-95"
                  >
                    <Headphones className="mr-1.5 h-3.5 w-3.5" />
                    在线客服
                  </Button>
                </div>
              </div>
            </section>

            {/* 通用双栏主区：左侧核心交付区 + 右侧订单凭证摘要 */}
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1.45fr)_370px]">
              <div className="min-w-0 space-y-4">
                {isChainOrder && bep20Session?.overpaymentCredit ? (
                  <div className="rounded-[22px] border border-emerald-200 bg-emerald-50/90 p-4 text-sm leading-6 text-emerald-900 shadow-xs">
                    <div className="flex items-center gap-2 font-bold">
                      <Sparkles className="h-4 w-4 text-emerald-600" />
                      超额付款已自动折算入账
                    </div>
                    <p className="mt-1 text-xs leading-5 text-emerald-800 sm:text-sm">
                      链上超额到账 <strong>{bep20Session.overpaymentCredit.overpaidUsdt} USDT</strong>，已按锁定汇率折算为{" "}
                      <strong>¥{bep20Session.overpaymentCredit.creditedCny}</strong> 站内余额。
                    </p>
                    <div className="mt-1 text-[11px] text-emerald-700">
                      入账时间：{formatDate(bep20Session.overpaymentCredit.processedAt)}
                    </div>
                  </div>
                ) : null}

                <div className="rounded-[22px] border border-orange-100/90 bg-[#fffaf5] px-4 py-3.5 text-xs leading-6 text-slate-600">
                  <div className="flex items-center gap-1.5 font-bold text-[#9a552b]">
                    <ShieldCheck className="h-4 w-4 text-primary" />
                    交付与售后核验提醒
                  </div>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4">
                    <li>数字卡密与账号属于一次性商品，收到后请第一时间登录或兑换核验。</li>
                    <li>所有历史已购交付内容均可在左侧「订单查询」随时回查，无需担心关闭页面丢失。</li>
                    <li>如交付内容超过 1 分钟未刷新，请点击下方「刷新交付信息」，或携带订单编号联系在线客服。</li>
                    {orderProductLinks.detailHref || orderProductLinks.tutorial ? (
                      <li>
                        使用前建议先核对本商品说明与指引：
                        <span className="ml-1 inline-flex flex-wrap items-center gap-2.5 align-middle">
                          {orderProductLinks.detailHref ? (
                            <Link
                              href={orderProductLinks.detailHref}
                              className="inline-flex items-center gap-1 font-semibold text-[#c85e22] underline-offset-2 hover:underline"
                            >
                              查看商品详情页 →
                            </Link>
                          ) : null}
                          {orderProductLinks.tutorial ? (
                            <Link
                              href={orderProductLinks.tutorial.href}
                              className="inline-flex items-center gap-1 font-semibold text-[#c85e22] underline-offset-2 hover:underline"
                            >
                              <BookOpen className="h-3.5 w-3.5" />
                              {orderProductLinks.tutorial.label} →
                            </Link>
                          ) : null}
                        </span>
                      </li>
                    ) : null}
                  </ul>
                </div>

                <SecureOrderDelivery
                  className="!rounded-[26px] border-[#f0e4d8] p-5 shadow-[0_12px_34px_-22px_rgba(133,82,43,0.2)] sm:p-6"
                  orderNo={order.order_no}
                  paymentStatus={order.payment_status}
                  orderStatus={order.status}
                  fulfillmentStatus={order.fulfillment_status}
                  deliveryStatus={order.order_deliveries?.[0]?.delivery_status}
                  deliveryType={order.delivery_type ?? firstItem?.delivery_type}
                  pollUntilDelivered
                  onDelivered={() => loadOrder({ silent: true })}
                />
              </div>

              <Card className="h-fit !rounded-[26px] border-[#f0e4d8] bg-white/95 shadow-[0_12px_34px_-22px_rgba(133,82,43,0.2)]">
                <CardHeader className="border-b border-orange-100/70 pb-3.5">
                  <CardTitle className="flex items-center justify-between text-base font-bold text-slate-900">
                    <span>订单凭证摘要</span>
                    <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-[11px] font-bold text-emerald-700">
                      已确认收款
                    </Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 pt-4 text-sm">
                  <div className="rounded-xl border border-orange-100/80 bg-[#fffaf5] p-3">
                    <div className="font-bold leading-snug text-slate-900">{firstItem?.product_name ?? "订单商品"}</div>
                    {firstItem?.sku_title ? (
                      <div className="mt-1 text-xs text-slate-500">规格：{firstItem.sku_title}</div>
                    ) : null}
                  </div>
                  <Info label="订单编号" value={order.order_no} copyable onCopy={() => copyText(order.order_no)} />
                  <Info label="购买数量" value={`${firstItem?.quantity ?? 1} 件`} />
                  <Info label="实付金额" value={formatMoney(order.total_amount, order.currency)} strong />
                  <Info label="支付方式" value={paymentMethodLabel} />
                  <Info label="下单时间" value={formatDate(order.created_at)} />
                  {isChainOrder && bep20Session?.submittedTxHash ? (
                    <div className="pt-1">
                      <Button asChild type="button" size="sm" variant="outline" className="w-full rounded-xl text-xs">
                        <a
                          href={
                            isTrc20Order
                              ? `https://tronscan.org/#/transaction/${bep20Session.submittedTxHash}`
                              : `https://bscscan.com/tx/${bep20Session.submittedTxHash}`
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                          查看链上交易凭证
                        </a>
                      </Button>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
                    <span className="text-muted-foreground">订单状态</span>
                    <Badge variant="outline" className={cn("text-xs", ORDER_STATUS_STYLES[orderStatus])}>
                      {getOrderStatusLabel(order.status)}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground">支付状态</span>
                    <Badge variant="outline" className={cn("text-xs", PAYMENT_STATUS_STYLES[normalizedPaymentStatus])}>
                      {getPaymentStatusLabel(order.payment_status)}
                    </Badge>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        ) : isChainOrder ? (
          <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
            <div className="rounded-3xl border border-[#f0e4d8] bg-white/95 p-4 shadow-[0_20px_50px_-24px_rgba(133,82,43,0.18)] sm:p-5">
              <Bep20PaymentPanel
                session={bep20Session}
                isTrc20={isTrc20Order}
                orderStatus={order.status}
                paymentStatus={order.payment_status}
                loading={creatingSession}
                txHash={txHash}
                verifying={verifyingTx}
                switchingChain={switchingChain}
                expiredByClock={bep20ExpiredByClock}
                onCreate={() => loadBep20Session({ create: true })}
                onSwitchChain={(chain) => void handleSwitchOrderChain(chain)}
                onTxHashChange={setTxHash}
                onVerify={() => void verifyBep20TxHash()}
                onCopy={copyText}
              />
            </div>

            <div className="flex h-fit flex-col justify-between rounded-3xl border border-[#f0e4d8] bg-white/95 p-5 shadow-[0_20px_50px_-24px_rgba(133,82,43,0.18)] sm:p-6">
              <div>
                <h2 className="text-base font-bold text-slate-900">付款摘要</h2>
                <div className="mt-3 rounded-2xl border border-orange-100/80 bg-[#fffaf5] p-3">
                  <div className="text-xs font-bold leading-snug text-slate-900">{firstItem?.product_name ?? "订单商品"}</div>
                  {firstItem?.sku_title ? (
                    <div className="mt-1 text-[11px] text-slate-500">
                      规格：{firstItem.sku_title} × {firstItem?.quantity ?? 1}
                    </div>
                  ) : null}
                </div>
                <div className="mt-4 space-y-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="shrink-0 text-slate-500">业务单号</span>
                    <button
                      type="button"
                      onClick={() => void copyText(order.order_no)}
                      className="inline-flex min-w-0 items-center gap-1 truncate font-mono font-semibold text-slate-800 hover:text-[#c85e22]"
                    >
                      <span className="truncate">{order.order_no}</span>
                      <Copy className="h-3 w-3 shrink-0" />
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">订单金额</span>
                    <span className="font-semibold text-slate-900">{formatMoney(order.total_amount, order.currency)}</span>
                  </div>
                  {bep20Session?.exchangeRate ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">锁定汇率</span>
                      <span className="font-semibold text-slate-700">1 USDT = {bep20Session.exchangeRate} CNY</span>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    <span className="text-slate-500">当前网络</span>
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-0.5 font-semibold",
                        isTrc20Order ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700"
                      )}
                    >
                      {isTrc20Order ? "TRON Network (TRC20)" : "BNB Smart Chain (BEP20)"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">应付 USDT</span>
                    <span className="font-mono text-base font-black text-[#c85e22]">
                      {bep20Session?.expectedAmount ? `${bep20Session.expectedAmount} USDT` : "—"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">当前状态</span>
                    <span className="rounded-full bg-orange-50 px-2.5 py-0.5 font-semibold text-[#c85e22]">
                      {getPaymentStatusLabel(order.payment_status)}
                    </span>
                  </div>
                </div>

                <div className="mt-5 rounded-2xl border border-red-100 bg-red-50/60 p-3.5 text-[11px] leading-5 text-red-800">
                  <div className="font-bold">防丢币提醒</div>
                  <ul className="mt-1 list-disc space-y-1 pl-4">
                    <li>切勿跨链转账（如把 TRC20 转到 BEP20 地址），资产将无法找回。</li>
                    <li>超时后请勿向旧金额/旧地址转账，请重新发起订单。</li>
                  </ul>
                </div>
              </div>

              <div className="mt-6 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void loadOrder({ silent: true });
                    void loadBep20Session({ silent: true });
                    toast.success("已触发链上入账状态刷新");
                  }}
                  className="h-10 w-full rounded-xl bg-slate-900 text-xs font-semibold text-white transition hover:bg-slate-800"
                >
                  我已完成转账，立即查账
                </button>
                <button
                  type="button"
                  onClick={openPublicSupport}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  遇到问题？联系在线客服
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <ShieldCheck className="h-5 w-5 text-primary" />
                  支付方式
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                {normalizedPaymentStatus === "paid" ? (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
                    支付成功，正在准备交付内容
                  </div>
                ) : !canPay ? (
                  <div className="rounded-xl border bg-slate-50 p-4 text-sm text-muted-foreground">
                    当前订单状态不允许继续付款。
                  </div>
                ) : channels.length === 0 ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                    暂无已开放的支付方式，请稍后再试或联系在线客服。
                  </div>
                ) : (
                  <>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {channels.filter((channel) => !preferredExternalChannel || (channel.code || channel.channel_code) === preferredExternalChannel).map((channel) => {
                        const code = channel.code || channel.channel_code || "";
                        const selected = selectedChannel === code;
                        return (
                          <button
                            key={code}
                            type="button"
                            onClick={() => {
                              setSelectedChannel(code);
                              setSession(null);
                              setPaymentStatus(null);
                            }}
                            className={cn(
                              "rounded-xl border p-3 text-left text-sm transition-colors",
                              selected ? "border-primary bg-orange-50 text-primary" : "border-border bg-white hover:border-primary/50"
                            )}
                          >
                            <div className="font-medium">{channel.display_name || channel.name || code}</div>
                            <div className="mt-1 text-xs text-muted-foreground">
                              {channel.currency || "CNY"}
                              {channel.network ? ` · ${channel.network}` : ""}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {!sessionPaymentBlocked ? (
                      <Button
                        type="button"
                        disabled={!selectedChannel || creatingSession}
                        onClick={() => createSession()}
                        className="min-h-11"
                      >
                        {creatingSession ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                        {session ? "重新获取支付信息" : "创建支付会话"}
                      </Button>
                    ) : null}
                  </>
                )}

                {session ? (
                  <div className="space-y-4 rounded-xl border bg-slate-50 p-4">
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="text-muted-foreground">支付状态</span>
                      <Badge variant="outline">{getStatusText(currentStatus)}</Badge>
                    </div>
                    <Info label="支付单号" value={session.sessionNo} copyable onCopy={() => copyText(session.sessionNo)} />
                    <Info label="支付金额" value={formatMoney(session.payableAmount, session.currency)} strong />
                    {session.providerExternalFeeDisclosure ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-900">{session.providerExternalFeeDisclosure}</div> : null}
                    <Info label="支付币种" value={session.currency} />
                    {session.network ? <Info label="网络" value={session.network} /> : null}
                    <Info label="有效时间" value={formatDate(session.expiresAt)} />
                    <div className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm text-muted-foreground">
                      <Clock3 className="h-4 w-4" />
                      <PaymentRemainingText expiresAt={session.expiresAt} prefix="剩余 " />
                    </div>

                    {!sessionPaymentBlocked && session.qrCodeValue ? (
                      <LocalPaymentQr
                        value={session.qrCodeValue}
                        channelCode={selectedChannel}
                        clientDevice={session.clientDevice}
                      />
                    ) : null}

                    {!sessionPaymentBlocked && session.walletAddress ? (
                      <Info
                        label="收款地址"
                        value={session.walletAddress}
                        copyable
                        onCopy={() => copyText(session.walletAddress!)}
                      />
                    ) : null}

                    {!sessionPaymentBlocked && session.paymentUrl ? (
                      <Button asChild>
                        <a href={session.paymentUrl} target="_blank" rel="noreferrer">
                          打开支付页面
                        </a>
                      </Button>
                    ) : null}

                    {!sessionPaymentBlocked && session.submitForm ? (
                      <Button type="button" onClick={() => submitPaymentForm(session.submitForm)}>
                        打开支付页面
                      </Button>
                    ) : null}

                    {!sessionPaymentBlocked && session.deepLinkUrl ? (
                      <Button asChild variant="outline">
                        <a href={session.deepLinkUrl}>{selectedChannel === "wechat" ? "打开微信支付" : (selectedChannel === "alipay" || selectedChannel === "alipay_invoice") ? "打开支付宝支付" : "在支付客户端中打开"}</a>
                      </Button>
                    ) : null}

                    {sessionPaymentBlocked ? (
                      <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                        <div>该支付会话已超时关闭，不能继续扫码或付款。如您已完成付款，请携带订单编号联系在线客服或提交工单核实处理。</div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button type="button" size="sm" onClick={openPublicSupport}>
                            <Headphones className="mr-1.5 h-3.5 w-3.5" />
                            联系在线客服
                          </Button>
                          <Button asChild size="sm" variant="outline">
                            <Link href="/faq">提交工单</Link>
                          </Button>
                        </div>
                      </div>
                    ) : !session.qrCodeValue && !session.qrCodeUrl && !session.walletAddress && !session.paymentUrl && !session.deepLinkUrl && !session.submitForm ? (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                        该支付方式暂未返回可展示的支付信息，请更换支付方式或稍后重试。
                      </div>
                    ) : null}

                    <Button
                      variant="outline"
                      disabled={refreshingStatus}
                      onClick={() => session.sessionNo && void handleManualRefreshStatus(session.sessionNo)}
                    >
                      <RefreshCw className={cn("mr-2 h-4 w-4", refreshingStatus && "animate-spin")} />
                      {refreshingStatus ? "刷新中..." : "刷新支付状态"}
                    </Button>
                  </div>
                ) : selectedChannelInfo?.configured === false ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                    该支付方式暂未开放。
                  </div>
                ) : null}
              </CardContent>
            </Card>

            <Card className="h-fit">
              <CardHeader>
                <CardTitle className="text-base">订单摘要</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="font-medium text-foreground">{firstItem?.product_name ?? "订单商品"}</div>
                {firstItem?.sku_title ? <Info label="规格" value={firstItem.sku_title} /> : null}
                <Info label="订单编号" value={order.order_no} copyable onCopy={() => copyText(order.order_no)} />
                <Info label="数量" value={String(firstItem?.quantity ?? 1)} />
                <Info label="应付金额" value={formatMoney(order.total_amount, order.currency)} strong />
                <Info label="创建时间" value={formatDate(order.created_at)} />
                <div className="flex items-center justify-between gap-3 pt-2">
                  <span className="text-muted-foreground">订单状态</span>
                  <Badge variant="outline" className={cn("text-xs", ORDER_STATUS_STYLES[orderStatus])}>
                    {getOrderStatusLabel(order.status)}
                  </Badge>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">支付状态</span>
                  <Badge variant="outline" className={cn("text-xs", PAYMENT_STATUS_STYLES[normalizedPaymentStatus])}>
                    {getPaymentStatusLabel(order.payment_status)}
                  </Badge>
                </div>
              </CardContent>
            </Card>

            {isChainOrder ? (
              <Bep20PaymentNoticeCard isTrc20={isTrc20Order} />
            ) : null}

            {normalizedPaymentStatus === "paid" ? (
              <SecureOrderDelivery
                className="lg:col-span-2"
                orderNo={order.order_no}
                paymentStatus={order.payment_status}
                orderStatus={order.status}
                fulfillmentStatus={order.fulfillment_status}
                deliveryStatus={order.order_deliveries?.[0]?.delivery_status}
                deliveryType={order.delivery_type ?? firstItem?.delivery_type}
                pollUntilDelivered
                onDelivered={() => loadOrder({ silent: true })}
              />
            ) : null}
          </div>
        )}
      </div>
    </PublicLayout>
  );
}

function Bep20PaymentPanel({
  session,
  isTrc20 = false,
  orderStatus,
  paymentStatus,
  loading,
  txHash,
  verifying,
  switchingChain = false,
  expiredByClock = false,
  onCreate,
  onSwitchChain,
  onTxHashChange,
  onVerify,
  onCopy,
}: {
  session: Bep20ChainSession | null;
  isTrc20?: boolean;
  orderStatus: string | null | undefined;
  paymentStatus: string | null | undefined;
  loading: boolean;
  txHash: string;
  verifying: boolean;
  switchingChain?: boolean;
  expiredByClock?: boolean;
  onCreate: () => void;
  onSwitchChain?: (chain: "usdt_bep20" | "usdt_trc20") => void;
  onTxHashChange: (value: string) => void;
  onVerify: () => void;
  onCopy: (value: string) => void;
}) {
  const txHashValid = isTrc20
    ? /^[0-9a-fA-F]{64}$/.test(txHash.trim())
    : /^0x[0-9a-fA-F]{64}$/.test(txHash.trim());
  const normalizedOrderStatus = normalizeOrderStatus(orderStatus);

  if (!session) {
    if (["expired", "failed", "cancelled"].includes(normalizedOrderStatus)) {
      return (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm leading-6 text-slate-700">
          <div className="font-semibold">{normalizedOrderStatus === "expired" ? "已过期" : "支付已结束"}</div>
          <div>
            {normalizedOrderStatus === "expired"
              ? "本订单的链上支付会话已过期，请勿继续转账。如您已完成转账，请联系在线客服并提供订单号和 TxHash，由客服人工核验。"
              : "当前订单不能继续付款，如有疑问请联系在线客服。"}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={openPublicSupport}
            >
              <Headphones className="mr-2 h-4 w-4" />
              联系在线客服
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href="/faq">提交工单</Link>
            </Button>
          </div>
        </div>
      );
    }
    return (
      <div className="space-y-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
        <div className="font-semibold">{isTrc20 ? "USDT-TRC20 支付暂未准备好" : "USDT-BEP20 支付暂未准备好"}</div>
        <p>{isTrc20 ? "请先创建 TRON 链上支付单。未配置 TRON 节点或收款地址时不会生成假地址。" : "请先创建链上支付单。未配置 BSC RPC 或收款地址时不会生成假地址。"}</p>
        <Button type="button" onClick={onCreate} disabled={loading}>
          {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          {isTrc20 ? "创建 USDT-TRC20 支付单" : "创建 USDT-BEP20 支付单"}
        </Button>
      </div>
    );
  }

  const isReviewPending = session.status === "manual_review";
  const isRejected = session.paymentAction === "rejected";
  const isRenewable = session.paymentAction === "renew_payment_session";
  const normalizedPaymentStatus = normalizePaymentStatus(paymentStatus);
  const timingVisibility = getBep20TimingVisibility({
    chainStatus: session.status,
    paymentAction: session.paymentAction,
    submittedTxHash: session.submittedTxHash,
    orderStatus,
    paymentStatus,
  });
  const countdownExpired = Boolean(timingVisibility.showCountdown && (expiredByClock || secondsLeft(session.expiresAt) <= 0));
  const canSubmitTxHash = session.paymentAction === "continue_active_payment" && !countdownExpired;
  const showTransferInstructions = !timingVisibility.terminal
    && !timingVisibility.manualReview
    && !isRejected
    && !isRenewable
    && !countdownExpired;
  const terminalNotice = normalizedOrderStatus === "cancelled"
    ? "订单已取消，不能继续付款。"
    : normalizedOrderStatus === "expired" || session.status === "expired" || session.paymentAction === "closed" || countdownExpired
      ? "本订单的链上支付会话已过期，请勿继续转账。如您已完成转账，请联系在线客服并提供订单号和 TxHash，由客服人工核验。"
      : normalizedOrderStatus === "failed" || session.status === "payment_failed"
        ? "支付处理失败，请联系客服核查。"
        : normalizedPaymentStatus === "paid" ? null : null;

  const canSwitchChain =
    Boolean(onSwitchChain) &&
    showTransferInstructions &&
    !session.submittedTxHash &&
    !loading &&
    !verifying &&
    !switchingChain;

  return (
    <div className="space-y-4">
      {/* 1. 转账网络确认区（支持实时切换 BEP20 / TRC20） */}
      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold tracking-wider text-slate-500">
            1. 选择 / 核对转账网络（支持切换 BEP20 / TRC20，务必与提币网络一致）
          </span>
          <span className="shrink-0 text-xs text-slate-400">币种：{session.asset || "USDT"}</span>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            data-testid="order-chain-bep20"
            disabled={!isTrc20 || !canSwitchChain}
            onClick={() => onSwitchChain?.("usdt_bep20")}
            className={cn(
              "flex flex-col rounded-2xl border-2 p-3.5 text-left transition",
              !isTrc20
                ? "border-[#df7334] bg-orange-50/60"
                : canSwitchChain
                  ? "cursor-pointer border-slate-200 bg-white hover:border-[#df7334]/70 hover:bg-orange-50/30"
                  : "cursor-not-allowed border-slate-200/80 bg-slate-50/60 opacity-55"
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5 text-sm font-bold text-slate-900">
                <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-amber-500" />
                <span className="truncate">BNB Smart Chain</span>
              </div>
              <span
                className={cn(
                  "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold",
                  !isTrc20
                    ? "bg-[#df7334] text-white"
                    : canSwitchChain
                      ? "bg-orange-100 text-[#c85e22]"
                      : "bg-slate-200 text-slate-500"
                )}
              >
                {!isTrc20 ? (
                  "当前网络"
                ) : switchingChain ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" />
                    切换中
                  </>
                ) : canSwitchChain ? (
                  "点击切换"
                ) : (
                  "非本单网络"
                )}
              </span>
            </div>
            <div className="mt-1 text-xs text-slate-500">BEP20 · 手续费低 · 约 10 秒到账</div>
          </button>
          <button
            type="button"
            data-testid="order-chain-trc20"
            disabled={isTrc20 || !canSwitchChain}
            onClick={() => onSwitchChain?.("usdt_trc20")}
            className={cn(
              "flex flex-col rounded-2xl border-2 p-3.5 text-left transition",
              isTrc20
                ? "border-[#df7334] bg-orange-50/60"
                : canSwitchChain
                  ? "cursor-pointer border-slate-200 bg-white hover:border-[#df7334]/70 hover:bg-orange-50/30"
                  : "cursor-not-allowed border-slate-200/80 bg-slate-50/60 opacity-55"
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5 text-sm font-bold text-slate-900">
                <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-red-500" />
                <span className="truncate">TRON Network</span>
              </div>
              <span
                className={cn(
                  "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold",
                  isTrc20
                    ? "bg-[#df7334] text-white"
                    : canSwitchChain
                      ? "bg-orange-100 text-[#c85e22]"
                      : "bg-slate-200 text-slate-500"
                )}
              >
                {isTrc20 ? (
                  "当前网络"
                ) : switchingChain ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" />
                    切换中
                  </>
                ) : canSwitchChain ? (
                  "点击切换"
                ) : (
                  "非本单网络"
                )}
              </span>
            </div>
            <div className="mt-1 text-xs text-slate-500">TRC20 · 交易所通用 · 约 30 秒到账</div>
          </button>
        </div>
      </div>

      {!switchingChain && isRenewable ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-sm leading-6 text-amber-900">
          当前没有有效的支付会话。你可以重新生成支付单；如果已按旧支付单完成转账，请勿重复付款，并联系在线客服人工核验。
        </div>
      ) : !switchingChain && isReviewPending ? (
        <div className="rounded-2xl border border-blue-200 bg-blue-50 p-3.5 text-sm leading-6 text-blue-900">
          交易已收到，正在人工核验，请勿重复付款。
        </div>
      ) : !switchingChain && isRejected ? (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-sm leading-6 text-slate-700">
          该支付审核已结束，如有疑问请联系客服。
        </div>
      ) : !switchingChain && terminalNotice ? (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-sm leading-6 text-slate-700">
          <div>{terminalNotice}</div>
          {normalizedOrderStatus === "expired" || session.status === "expired" || session.paymentAction === "closed" || countdownExpired ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={openPublicSupport}>
                <Headphones className="mr-2 h-4 w-4" />
                联系在线客服
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/faq">提交工单</Link>
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {session.overpaymentCredit ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm leading-6 text-emerald-900">
          <div className="font-semibold">支付已完成</div>
          <div>
            超额到账 {session.overpaymentCredit.overpaidUsdt} USDT，已按本订单锁定汇率折算为
            ¥{session.overpaymentCredit.creditedCny} 站内余额。
          </div>
          <div className="mt-1 text-xs text-emerald-700">
            入账时间：{formatDate(session.overpaymentCredit.processedAt)}
          </div>
        </div>
      ) : null}

      {showTransferInstructions ? (
        <div className="relative">
          {switchingChain ? (
            <div
              role="status"
              aria-live="polite"
              className="absolute inset-0 z-10 flex items-center justify-center rounded-2xl bg-white/75 p-4 backdrop-blur-[2px]"
            >
              <div className="flex max-w-md items-center gap-3 rounded-2xl border border-orange-200 bg-orange-50/95 px-4 py-3.5 text-sm text-[#9a4618] shadow-lg shadow-orange-900/10">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#df7334]" />
                <div>
                  <div className="font-semibold">正在切换转账网络并生成新的收款地址与金额…</div>
                  <div className="mt-0.5 text-xs text-[#9a4618]/80">加载完成后会自动刷新收银台，请稍候。</div>
                </div>
              </div>
            </div>
          ) : null}
        <div className={cn("space-y-3 transition-opacity duration-200", switchingChain && "pointer-events-none opacity-45")}>
          {/* 2. 倒计时进度条（独立下沉组件，避免每秒重渲染父级页面与二维码） */}
          {timingVisibility.showCountdown ? (
            <UsdtCountdownProgressBar expiresAt={session.expiresAt} totalSeconds={15 * 60} />
          ) : null}

          {/* 3. 二维码 + 精确金额与地址区 */}
          <div className="grid items-center gap-5 sm:grid-cols-[200px_1fr]">
            <div className="flex flex-col items-center rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs">
              <LocalAddressQr value={session.receiveAddress} networkLabel={isTrc20 ? "USDT-TRC20" : "USDT-BEP20"} />
              <span className="mt-2.5 text-center text-[11px] font-medium leading-4 text-slate-500">
                纯 {isTrc20 ? "TRC20" : "BEP20"} 收款地址二维码
                <br />
                币安 / OKX / 钱包直接扫
              </span>
            </div>

            <div className="space-y-3.5">
              {/* 精确金额 */}
              <div className="rounded-2xl border border-amber-200/90 bg-amber-50/50 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-amber-900">精确应付金额（请勿四舍五入）</span>
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                    唯一识别尾数
                  </span>
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <div className="flex items-baseline gap-1.5">
                    <span className="font-mono text-2xl font-black tracking-tight text-slate-950">
                      {session.expectedAmount}
                    </span>
                    <span className="text-sm font-bold text-slate-600">{session.asset || "USDT"}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onCopy(session.expectedAmount)}
                    className="rounded-xl bg-[#df7334] px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#c85e22] active:scale-95"
                  >
                    复制金额
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] text-amber-800/90">
                  ⚠️ 交易所提币会额外扣除网络手续费，请确保<strong>实际到账金额</strong>等于上方数字。
                </p>
              </div>

              {/* 收款地址 */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600">
                    收款地址 (<span className="text-[#c85e22]">{isTrc20 ? "TRC20" : "BEP20"}</span>)
                  </span>
                  <button
                    type="button"
                    onClick={() => onCopy(session.receiveAddress)}
                    className="rounded-lg border border-orange-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#c85e22] transition hover:bg-orange-50 active:scale-95"
                  >
                    复制地址
                  </button>
                </div>
                <div className="mt-1.5 break-all font-mono text-xs font-semibold leading-5 text-slate-900 select-all">
                  {session.receiveAddress}
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-2 text-[11px] text-slate-500">
                  <span>{session.network} (Chain ID {session.chainId})</span>
                  {timingVisibility.showConfirmationProgress ? (
                    <span className="font-semibold text-emerald-700">
                      确认进度 {session.confirmationCount ?? 0}/{session.requiredConfirmations}
                    </span>
                  ) : (
                    <span>截止 {formatDate(session.expiresAt)}</span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* 4. 三步极简指引 */}
          <div className="grid grid-cols-3 gap-2 rounded-2xl bg-slate-50 p-2 text-center text-xs">
            <div className="rounded-xl bg-white p-2 shadow-2xs">
              <div className="mx-auto mb-1 flex h-5 w-5 items-center justify-center rounded-full bg-orange-100 text-[11px] font-bold text-[#c85e22]">
                1
              </div>
              <div className="font-semibold text-slate-800">扫码 / 复制地址</div>
              <div className="mt-0.5 text-[11px] text-slate-500">打开币安 / 欧易 / 钱包</div>
            </div>
            <div className="rounded-xl bg-white p-2 shadow-2xs">
              <div className="mx-auto mb-1 flex h-5 w-5 items-center justify-center rounded-full bg-orange-100 text-[11px] font-bold text-[#c85e22]">
                2
              </div>
              <div className="font-semibold text-slate-800">选对网络与金额</div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                网络选 {isTrc20 ? "TRC20" : "BEP20"}，填精确金额
              </div>
            </div>
            <div className="rounded-xl bg-white p-2 shadow-2xs">
              <div className="mx-auto mb-1 flex h-5 w-5 items-center justify-center rounded-full bg-orange-100 text-[11px] font-bold text-[#c85e22]">
                3
              </div>
              <div className="font-semibold text-slate-800">{isTrc20 ? "等待自动入账" : "提交哈希核验"}</div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {isTrc20 ? "链上确认后自动发卡" : "确认后秒级自动发卡"}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/70 bg-amber-50/50 px-3.5 py-1.5 text-[11px] text-amber-900">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
              首次使用 USDT 付款？
            </span>
            <Link href="/tutorials?topic=binance" className="inline-flex items-center gap-1 font-bold text-[#c85e22] hover:underline">
              <BookOpen className="h-3.5 w-3.5" />
              查看币安买币与提现教程 →
            </Link>
          </div>
        </div>
        </div>
      ) : null}

      {/* 5. 高级补单 / TxHash 核验区（紧凑单行，展开仍保持一页屏） */}
      {canSubmitTxHash ? (
        <details open={!isTrc20} className="rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 text-xs">
          <summary className="cursor-pointer select-none font-semibold text-slate-600">
            {isTrc20
              ? "已转账超过 3 分钟未自动识别？点击展开手动提交 TxHash 加速核验"
              : "转账完成后请粘贴交易哈希（TxHash）提交链上核验"}
          </summary>
          <div className="mt-2 space-y-1.5">
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                value={txHash}
                onChange={(event) => onTxHashChange(event.target.value)}
                placeholder={isTrc20 ? "粘贴 64 位 TRON 交易哈希（不含 0x）" : "粘贴 0x 开头的 66 位 BSC 交易哈希"}
                className="h-8 min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs outline-none focus:border-[#df7334]"
              />
              <div className="flex gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  className="h-8 shrink-0 rounded-xl px-2.5 text-xs"
                  onClick={async () => {
                    try {
                      const text = (await navigator.clipboard.readText()).trim();
                      if (text) { onTxHashChange(text); toast.success("已粘贴交易哈希"); }
                    } catch {
                      toast.error("无法读取剪贴板，请手动粘贴");
                    }
                  }}
                >
                  <ClipboardPaste className="mr-1 h-3.5 w-3.5" />
                  粘贴
                </Button>
                <Button
                  type="button"
                  onClick={onVerify}
                  disabled={!txHashValid || verifying}
                  className="h-9 shrink-0 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  {verifying ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                  提交链上校验
                </Button>
              </div>
            </div>
            {txHash && !txHashValid ? (
              <div className="text-xs text-red-600">
                {isTrc20
                  ? "请输入合法的 64 位十六进制 TRON TxHash（不含 0x 前缀）。"
                  : "请输入合法的 0x 开头 64 位十六进制 TxHash。"}
              </div>
            ) : null}
          </div>
        </details>
      ) : null}

      {session.message && !isReviewPending && normalizedPaymentStatus !== "paid" ? (
        <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">{session.message}</div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {session.canRenewPaymentSession ? (
          <Button type="button" size="sm" variant="outline" className="rounded-xl text-xs" onClick={onCreate} disabled={loading}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            重新生成支付单
          </Button>
        ) : null}
        {timingVisibility.hasSubmittedTxHash ? (
          <Button asChild type="button" size="sm" variant="outline" className="rounded-xl text-xs">
            <a
              href={
                isTrc20
                  ? `https://tronscan.org/#/transaction/${session.submittedTxHash}`
                  : `https://bscscan.com/tx/${session.submittedTxHash}`
              }
              target="_blank"
              rel="noopener noreferrer"
            >
              <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
              查看链上交易
            </a>
          </Button>
        ) : null}
        <Badge variant="outline" className="rounded-full text-[11px]">{getBep20SessionStatusText(session)}</Badge>
      </div>
    </div>
  );
}

function Bep20PaymentNoticeCard({ isTrc20 = false }: { isTrc20?: boolean }) {
  return (
    <Card className="lg:col-span-2">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">链上支付须知</CardTitle>
      </CardHeader>
      <CardContent>
        <ol className="list-decimal space-y-2 pl-5 text-sm leading-6 text-muted-foreground">
          <li>
            {isTrc20
              ? "仅支持 USDT 通过 TRON Network（TRC20）转账。"
              : "仅支持 USDT 通过 BNB Smart Chain（BEP20）转账。"}
          </li>
          <li>请保证收款地址实际到账金额与页面应付金额完全一致。</li>
          <li>交易所或钱包可能收取提现费、网络费，相关手续费需由付款方另行承担，不能从应付金额中扣除。</li>
          <li>订单创建时会锁定本单汇率、应付 USDT 和付款期限，请在有效期内完成转账。</li>
          <li>
            {isTrc20
              ? "TRC20 转账上链确认后系统将自动识别并秒级发卡，无需手动填写 TxHash。"
              : "超额到账部分将在核验后按订单规则转换为站内余额。"}
          </li>
          <li>订单过期后请勿继续转账；如已转账或遇到异常，请联系在线客服并提供订单号和 TxHash。</li>
          <li>
            {isTrc20
              ? "请勿通过 BEP20、ERC20、opBNB 或其他网络付款。"
              : "请勿通过 ERC20、TRC20、opBNB 或其他网络付款。"}
          </li>
        </ol>
      </CardContent>
    </Card>
  );
}

function Info({
  label,
  value,
  strong,
  copyable,
  onCopy,
}: {
  label: string;
  value: ReactNode;
  strong?: boolean;
  copyable?: boolean;
  onCopy?: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      {copyable ? (
        <button type="button" onClick={onCopy} className="inline-flex min-w-0 items-center gap-1 truncate font-mono font-medium text-foreground">
          <span className="truncate">{value}</span>
          <Copy className="h-3.5 w-3.5 shrink-0" />
        </button>
      ) : (
        <span className={cn("min-w-0 truncate text-right", strong && "font-semibold text-primary")}>{value}</span>
      )}
    </div>
  );
}
