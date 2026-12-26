"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { copyWithFeedback } from "@/lib/ui/copy-feedback";
import { useExpiryFlag } from "@/components/payment/PaymentCountdown";
import { notifyAccountBalanceUpdated } from "@/lib/account/balance-events";
import { getOrderErrorMessage } from "@/lib/orders/order-queries";
import { isRechargePastDue } from "@/lib/payments/recharge-expiry.mjs";
import type { RechargeRecord } from "@/lib/payments/recharge-utils";
import { fetchWithTimeout } from "@/lib/network/fetch-with-timeout";
import {
  RECHARGE_RETURN_TO_STORAGE_KEY,
  RECHARGE_TERMINAL_STATUSES,
  sanitizePaymentReturnTo,
  secondsLeft,
  USDT_SWITCH_TOAST_ID,
} from "@/components/payment/payment-helpers";

export function useRechargePayment({
  rechargeNo,
  returnToParam = "",
}: {
  rechargeNo: string;
  returnToParam?: string;
}) {
  const router = useRouter();
  const [returnTo, setReturnTo] = useState(() => sanitizePaymentReturnTo(returnToParam));
  const [record, setRecharge] = useState<RechargeRecord | null>(null);
  const [switchedRechargeNo, setSwitchedRechargeNo] = useState<string | null>(null);
  // Keep displaying the newly switched recharge seamlessly while router.replace updates the URL query param.
  const activeRechargeNo = switchedRechargeNo ?? rechargeNo;
  const recharge =
    record && (record.rechargeNo === activeRechargeNo || record.rechargeNo === rechargeNo)
      ? record
      : null;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [txHash, setTxHash] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [switchingChain, setSwitchingChain] = useState(false);
  const [switchingTargetChain, setSwitchingTargetChain] = useState<"usdt_bep20" | "usdt_trc20" | null>(null);
  const [verifyMessage, setVerifyMessage] = useState("");
  const pollTimer = useRef<number | null>(null);
  const pollStartedAt = useRef(0);
  const [pollGeneration, restartPoll] = useState(0);
  const expectedNetwork = useRef<{ no: string; chain: string } | null>(null);
  const statusRef = useRef("");
  const verifyRechargeInFlight = useRef(false);
  const switchRechargeInFlight = useRef(false);
  const switchEpochRef = useRef(0);
  const activeRechargeNoRef = useRef(rechargeNo);
  const seamlessSwitchRechargeNoRef = useRef("");
  const balanceNotificationRechargeRef = useRef("");

  useEffect(() => {
    if (switchedRechargeNo && rechargeNo === switchedRechargeNo) {
      setSwitchedRechargeNo(null);
    }
    if (!switchedRechargeNo) {
      activeRechargeNoRef.current = rechargeNo;
    }
  }, [rechargeNo, switchedRechargeNo]);

  const loadRecharge = useCallback(async (options: { silent?: boolean } = {}) => {
    const targetNo = activeRechargeNoRef.current || rechargeNo;
    if (options.silent && switchRechargeInFlight.current) {
      return null;
    }
    const requestEpoch = switchEpochRef.current;
    if (!options.silent) {
      setLoading(true);
      setError("");
    }
    try {
      const response = await fetch(`/api/recharges/${encodeURIComponent(targetNo)}`, { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as
        | { data?: RechargeRecord; error?: string; requestId?: string }
        | null;

      // Ignore stale responses from an old rechargeNo while/after switching USDT chains
      if (
        switchRechargeInFlight.current ||
        requestEpoch !== switchEpochRef.current ||
        activeRechargeNoRef.current !== targetNo
      ) {
        return null;
      }

      if (response.status === 401) {
        router.push(`/login?redirect=${encodeURIComponent(`/payment?recharge=${targetNo}`)}`);
        return null;
      }
      if (!response.ok || !payload?.data) {
        throw new Error(payload?.error ?? "充值单读取失败");
      }

      const expected = expectedNetwork.current;
      if (payload.data.rechargeNo !== targetNo ||
          (expected?.no === targetNo && payload.data.channelCode !== expected.chain)) {
        throw new Error("充值单号或网络不匹配，请重新读取");
      }
      setError("");
      statusRef.current = String(payload.data.status);
      setRecharge(payload.data);
      return payload.data;
    } catch (loadError) {
      if (
        !options.silent &&
        !switchRechargeInFlight.current &&
        requestEpoch === switchEpochRef.current &&
        activeRechargeNoRef.current === targetNo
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
    let pollInFlight = false;
    statusRef.current = "";
    pollStartedAt.current = Date.now();

    const schedule = () => {
      if (stopped || switchRechargeInFlight.current || RECHARGE_TERMINAL_STATUSES.has(statusRef.current)) return;
      if (["pending", "waiting_payment"].includes(statusRef.current) && isRechargePastDue(recharge?.expiresAt)) return;
      if (pollTimer.current !== null) window.clearTimeout(pollTimer.current);
      const elapsed = Date.now() - pollStartedAt.current;
      const delay = document.hidden ? 30000 : elapsed < 120000 ? 4000 : 10000;
      pollTimer.current = window.setTimeout(() => void tick(true), delay);
    };
    const tick = async (silent: boolean) => {
      if (stopped || pollInFlight || switchRechargeInFlight.current) return;
      pollInFlight = true;
      try {
        const latest = await loadRecharge({ silent });
        if (stopped || switchRechargeInFlight.current) return;
        if (latest && RECHARGE_TERMINAL_STATUSES.has(String(latest.status))) return;
      } finally {
        pollInFlight = false;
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
  }, [loadRecharge, rechargeNo, pollGeneration]);

  const rechargeStatus = String(recharge?.status ?? "");
  const terminal = RECHARGE_TERMINAL_STATUSES.has(rechargeStatus);
  const succeeded = rechargeStatus === "succeeded";
  const isCnyGatewayRecharge = ["alipay", "alipay_invoice", "wechat", "wechat_pay"].includes(recharge?.channelCode ?? "");
  const rechargeExpiredByClock = useExpiryFlag(recharge?.expiresAt);
  const expiredByTime = Boolean(
    ["pending", "waiting_payment"].includes(rechargeStatus) &&
      recharge?.expiresAt &&
      (rechargeExpiredByClock || isRechargePastDue(recharge.expiresAt))
  );
  const canTransfer = !switchingChain && ["pending", "waiting_payment"].includes(rechargeStatus) && !rechargeExpiredByClock && secondsLeft(recharge?.expiresAt) > 0;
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
    const currentNo = recharge.rechargeNo;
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
    let switchedSuccessfully = false;
    try {
      const switchRes = await (() => {
        const rechargeNo = currentNo;
        return fetchWithTimeout(
          `/api/recharges/${encodeURIComponent(rechargeNo)}/switch-usdt-chain`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ targetChain }),
          }
        );
      })();
      if (activeRechargeNoRef.current !== currentNo) return;
      const switchPayload = (await switchRes.json().catch(() => null)) as
        | {
            ok?: boolean;
            alreadyOnTarget?: boolean;
            newRechargeNo?: string;
            recharge?: RechargeRecord | null;
            requestedCnyAmount?: string | null;
            customerNote?: string;
            error?: string;
          }
        | null;
      if (switchRes.status === 401) {
        router.push(`/login?redirect=${encodeURIComponent(`/payment?recharge=${currentNo}`)}`);
        return;
      }
      if (!switchRes.ok || !switchPayload?.ok) {
        throw new Error(switchPayload?.error ?? "切换支付网络失败，请稍后重试");
      }
      if (switchPayload.alreadyOnTarget) {
        return;
      }

      // Single-round-trip atomic switch response: swap recharge in-place with zero flicker
      // and keep the original countdown deadline intact.
      let newRechargeNo = switchPayload.newRechargeNo ?? "";
      let nextRecord: RechargeRecord | null = switchPayload.recharge ?? null;

      if (!newRechargeNo) {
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
        newRechargeNo = createPayload?.data?.rechargeNo ?? createPayload?.rechargeNo ?? "";
        if (!createRes.ok || !newRechargeNo || newRechargeNo === currentNo) {
          throw new Error(createPayload?.error ?? "新网络充值单创建失败，请返回充值页重试");
        }
      }

      if (!nextRecord || nextRecord.rechargeNo !== newRechargeNo || nextRecord.channelCode !== targetChain) {
        const freshRes = await fetchWithTimeout(`/api/recharges/${encodeURIComponent(newRechargeNo)}`, {
          cache: "no-store",
        }).catch(() => null);
        const freshPayload = freshRes
          ? ((await freshRes.json().catch(() => null)) as { data?: RechargeRecord } | null)
          : null;
        if (freshRes?.ok && freshPayload?.data?.rechargeNo === newRechargeNo && freshPayload.data.channelCode === targetChain) {
          nextRecord = freshPayload.data;
        }
      }

      if (activeRechargeNoRef.current !== currentNo) return;
      activeRechargeNoRef.current = newRechargeNo;
      expectedNetwork.current = { no: newRechargeNo, chain: targetChain };
      setSwitchedRechargeNo(newRechargeNo);
      setTxHash("");
      switchedSuccessfully = true;
      if (nextRecord) {
        seamlessSwitchRechargeNoRef.current = newRechargeNo;
        statusRef.current = String(nextRecord.status);
        setRecharge(nextRecord);
        toast.success(
          targetChain === "usdt_trc20"
            ? "已无痛切换至 TRON Network (TRC20)，请核对新的收款地址与金额"
            : "已无痛切换至 BNB Smart Chain (BEP20)，请核对新的收款地址与金额",
          { id: USDT_SWITCH_TOAST_ID }
        );
      } else {
        setError("新充值单暂未读取，请刷新后核对转账网络与地址");
      }
      const nextParams = new URLSearchParams({ recharge: newRechargeNo });
      if (returnTo) nextParams.set("returnTo", returnTo);
      router.replace(`/payment?${nextParams.toString()}`, { scroll: false });
    } catch (switchError) {
      toast.error(getOrderErrorMessage(switchError, "切换支付网络失败，请稍后重试"), {
        id: USDT_SWITCH_TOAST_ID,
      });
    } finally {
      switchRechargeInFlight.current = false;
      setSwitchingChain(false);
      setSwitchingTargetChain(null);
      if (!switchedSuccessfully && activeRechargeNoRef.current === currentNo) {
        restartPoll((generation) => generation + 1);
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
      const targetNo = recharge?.rechargeNo || activeRechargeNo;
      const verifyEndpoint = isTrc20Recharge
        ? `/api/recharges/${encodeURIComponent(targetNo)}/trc20/verify`
        : `/api/recharges/${encodeURIComponent(targetNo)}/bep20/verify`;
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



  return {
    router,
    returnTo,
    recharge,
    loading,
    error,
    txHash,
    setTxHash,
    verifying,
    switchingChain,
    switchingTargetChain,
    verifyMessage,
    loadRecharge,
    rechargeStatus,
    terminal,
    succeeded,
    isCnyGatewayRecharge,
    rechargeExpiredByClock,
    expiredByTime,
    canTransfer,
    isTrc20Recharge,
    isUsdtChainRecharge,
    canSubmitRechargeTxHash,
    txHashValid,
    handleReturnToOrder,
    copyRechargeText,
    handleSwitchRechargeChain,
    verifyRechargeTxHash,
    rechargeCountdownTotal,
    isUsdtRechargeStage,
  };
}
