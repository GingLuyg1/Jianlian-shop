"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { copyWithFeedback } from "@/lib/ui/copy-feedback";
import { useExpiryFlag } from "@/components/payment/PaymentCountdown";
import { notifyAccountBalanceUpdated } from "@/lib/account/balance-events";
import { getOrderErrorMessage } from "@/lib/orders/order-queries";
import {
  normalizeOrderStatus,
  normalizePaymentStatus,
} from "@/lib/orders/order-status";
import type { OrderRecord } from "@/lib/orders/order-types";
import { submitPaymentForm } from "@/lib/payments/submit-payment-form.mjs";
import { toPublicProductSlug } from "@/lib/products/public-slug.mjs";
import { fetchWithTimeout } from "@/lib/network/fetch-with-timeout";
import {
  secondsLeft,
  USDT_SWITCH_TOAST_ID,
  type Bep20ChainSession,
  type PaymentChannel,
  type PaymentSession,
  type PaymentStatus,
} from "@/components/payment/payment-helpers";

export function useOrderPayment({ orderNo }: { orderNo: string }) {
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
  const activeSessionNoRef = useRef("");
  activeSessionNoRef.current = session?.sessionNo ?? "";
  const refreshedOverpaymentCredit = useRef<string | null>(null);
  const externalSessionStarted = useRef("");

  useEffect(() => {
    orderSwitchEpochRef.current += 1;
    externalSessionStarted.current = "";
    setSession(null);
    setPaymentStatus(null);
    setBep20Session(null);
    setTxHash("");
    setOrder(null);
    setSelectedChannel("");
  }, [orderNo]);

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
      if (!result?.order || result.order.order_no !== orderNo) throw new Error("订单编号不匹配，请刷新后重试");
      setOrder(result.order);
      const orderPaymentMethod = result?.order?.payment_method;
      if (orderPaymentMethod === "usdt_bep20") setSelectedChannel("usdt_bep20");
      else if (orderPaymentMethod === "usdt_trc20") setSelectedChannel("usdt_trc20");
      else if (orderPaymentMethod === "wechat_pay" || orderPaymentMethod === "wechat") setSelectedChannel("wechat");
      else if (orderPaymentMethod === "alipay_invoice") setSelectedChannel("alipay_invoice");
      else if (orderPaymentMethod === "alipay") setSelectedChannel("alipay");
    } catch (loadError) {
      if (!options.silent && requestEpoch === orderSwitchEpochRef.current) {
        setOrder(null);
        setError(getOrderErrorMessage(loadError, "订单读取失败"));
      }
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

  const [sessionReviewOrder, setSessionReviewOrder] = useState("");
  const sessionRequiresReview = Boolean(order && sessionReviewOrder === order.order_no);
  const createSession = useCallback(async (channelCode = selectedChannel) => {
    if (!order || !canPay || !channelCode || creatingSession || createSessionInFlight.current || sessionRequiresReview) return;
    if (order.order_no !== orderNo) return;
    const epoch = orderSwitchEpochRef.current;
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
      const result = (await response.json().catch(() => null)) as (PaymentSession & { error?: string; code?: string }) | null;
      if (epoch !== orderSwitchEpochRef.current) return;
      if (result?.code === "SESSION_FAILED_REQUIRES_REVIEW") setSessionReviewOrder(order.order_no);
      if (!response.ok) throw new Error(result?.error ?? "支付会话创建失败");
      if (epoch !== orderSwitchEpochRef.current) return;
      if (!result?.sessionNo) throw new Error("支付会话无效，请手动重试");
      setSession(result);
    } catch (sessionError) {
      // A failed automatic POST must wait for an explicit retry.
      if (epoch !== orderSwitchEpochRef.current) return;
      setError(getOrderErrorMessage(sessionError, "支付会话创建失败，请稍后重试。"));
    } finally {
      createSessionInFlight.current = false;
      setCreatingSession(false);
    }
  }, [order, orderNo, selectedChannel, creatingSession, router, canPay, sessionRequiresReview]);

  useEffect(() => {
    if (!order?.order_no || order.order_no !== orderNo || !preferredExternalChannel || !canPay || session || creatingSession) return;
    if (externalSessionStarted.current === order.order_no) return;
    externalSessionStarted.current = order.order_no;
    void createSession(preferredExternalChannel);
  }, [canPay, createSession, creatingSession, order?.order_no, orderNo, preferredExternalChannel, session]);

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
    if (!order?.order_no || switchChainInFlight.current || bep20VerifyInFlight.current || !hashValid) return false;
    const requestEpoch = orderSwitchEpochRef.current;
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
      if (switchChainInFlight.current || requestEpoch !== orderSwitchEpochRef.current) return false;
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
      if (!response.ok || !payload?.ok || payload.paymentMethod !== targetChain || !payload.session) {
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
      // A timed-out switch may already have committed. Reload the authoritative
      // order before exposing any payment address again.
      setBep20Session(null);
      setTxHash("");
      switchChainInFlight.current = false;
      await loadOrder();
      toast.error(getOrderErrorMessage(switchError, "切换支付网络失败，请稍后重试"), {
        id: USDT_SWITCH_TOAST_ID,
      });
    } finally {
      switchChainInFlight.current = false;
      setSwitchingChain(false);
    }
  }, [creatingSession, loadOrder, order?.order_no, order?.payment_method, router, switchingChain, verifyingTx]);

  async function queryStatus(sessionNo: string) {
    const requestEpoch = orderSwitchEpochRef.current;
    const response = await fetchWithTimeout(`/api/payments/status/${encodeURIComponent(sessionNo)}`, { cache: "no-store" });
    if (requestEpoch !== orderSwitchEpochRef.current) return null;
    if (activeSessionNoRef.current && activeSessionNoRef.current !== sessionNo) return null;
    if (response.status === 401 && order?.order_no) {
      router.push(`/login?redirect=${encodeURIComponent(`/payment?order=${order.order_no}`)}`);
      return null;
    }
    const result = (await response.json().catch(() => null)) as (PaymentStatus & { error?: string }) | null;
    if (requestEpoch !== orderSwitchEpochRef.current) return null;
    if (activeSessionNoRef.current && activeSessionNoRef.current !== sessionNo) return null;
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
    if (pollTimer.current) {
      window.clearTimeout(pollTimer.current);
      pollTimer.current = null;
    }
    if (
      !session?.sessionNo ||
      sessionExpiredByClock ||
      sessionPaymentBlocked ||
      secondsLeft(session?.expiresAt) <= 0
    ) {
      return;
    }

    const FIAT_POLL_BACKOFF_MS = [5000, 8000, 12000, 20000] as const;
    let stopped = false;
    let consecutiveFailures = 0;

    const tick = async () => {
      if (stopped) return;
      if (secondsLeft(session?.expiresAt) <= 0) return;
      if (document.hidden) {
        pollTimer.current = window.setTimeout(tick, 8000);
        return;
      }

      let nextDelay: number = FIAT_POLL_BACKOFF_MS[0];
      try {
        const status = await queryStatus(session.sessionNo);
        if (stopped) return;
        consecutiveFailures = 0;
        if (["paid", "failed", "expired", "closed"].includes(String(status?.status))) return;
        if (secondsLeft(session?.expiresAt) <= 0) return;
      } catch {
        // 单次状态查询失败不打断收银台，按 5s -> 8s -> 12s -> 20s 退避重试。
        consecutiveFailures += 1;
        nextDelay =
          FIAT_POLL_BACKOFF_MS[Math.min(consecutiveFailures - 1, FIAT_POLL_BACKOFF_MS.length - 1)];
      }
      if (stopped || secondsLeft(session?.expiresAt) <= 0) return;
      pollTimer.current = window.setTimeout(tick, nextDelay);
    };

    pollTimer.current = window.setTimeout(tick, 1000);
    return () => {
      stopped = true;
      if (pollTimer.current) {
        window.clearTimeout(pollTimer.current);
        pollTimer.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.sessionNo, session?.expiresAt, sessionExpiredByClock, sessionPaymentBlocked]);

  useEffect(() => {
    if (!switchingChain && isChainOrder && order?.order_no && !bep20Session && !loading) {
      void loadBep20Session();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isChainOrder, order?.order_no, loading, switchingChain]);

  const chainStatus = bep20Session?.status;
  const submittedHash = bep20Session?.submittedTxHash;
  useEffect(() => {
    if (switchingChain || !isChainOrder || !order?.order_no || !chainStatus) return;
    const liveOrderStatus = normalizeOrderStatus(order.status);
    const livePaymentStatus = normalizePaymentStatus(order.payment_status);
    if (["delivered", "completed", "expired", "failed", "cancelled", "refunded"].includes(liveOrderStatus)) return;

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
          const submittedTxHash = String(submittedHash ?? "").trim();
          const validHash = isTrc20Order
            ? /^[0-9a-fA-F]{64}$/.test(submittedTxHash)
            : /^0x[0-9a-fA-F]{64}$/.test(submittedTxHash);
          const shouldRecheckSubmittedTransaction = !isTrc20Order
            && ["submitted", "confirming"].includes(chainStatus)
            && validHash;
          if (shouldRecheckSubmittedTransaction) {
            await verifyBep20TxHash({ txHash: submittedTxHash, silent: true });
          }
          if (stopped) return;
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
    chainStatus,
    submittedHash,
    switchingChain,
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

  const isPaidSuccessView = Boolean(
    order && ["paid", "partially_refunded"].includes(normalizedPaymentStatus)
  );
  const isApiOtpOrder = useMemo(() => {
    const snap =
      firstItem?.product_snapshot && typeof firstItem.product_snapshot === "object"
        ? (firstItem.product_snapshot as Record<string, unknown>)
        : null;
    const binding =
      snap?.supplier_binding && typeof snap.supplier_binding === "object"
        ? (snap.supplier_binding as Record<string, unknown>)
        : null;
    return Boolean(
      firstItem?.product_slug === "api-otp-gmail-service" ||
        String(snap?.slug ?? "") === "api-otp-gmail-service" ||
        String(binding?.supplier ?? "").trim() === "fivemail"
    );
  }, [firstItem?.product_slug, firstItem?.product_snapshot]);

  const isTempPhoneOrder = useMemo(() => {
    const snap =
      firstItem?.product_snapshot && typeof firstItem.product_snapshot === "object"
        ? (firstItem.product_snapshot as Record<string, unknown>)
        : null;
    const binding =
      snap?.supplier_binding && typeof snap.supplier_binding === "object"
        ? (snap.supplier_binding as Record<string, unknown>)
        : null;
    return Boolean(
      firstItem?.product_slug === "temp-phone-5sim-service" ||
        firstItem?.product_slug === "global-sms-verification" ||
        String(snap?.slug ?? "") === "temp-phone-5sim-service" ||
        String(snap?.slug ?? "") === "global-sms-verification" ||
        String(binding?.supplier ?? "").trim() === "fivesim"
    );
  }, [firstItem?.product_slug, firstItem?.product_snapshot]);

  const redirectedWorkbenchOrderRef = useRef("");
  const refundedBalanceNotifiedRef = useRef("");
  useEffect(() => {
    if (!order?.order_no) return;
    if (orderStatus !== "refunded" && normalizedPaymentStatus !== "refunded") return;
    if (refundedBalanceNotifiedRef.current === order.order_no) return;
    refundedBalanceNotifiedRef.current = order.order_no;
    notifyAccountBalanceUpdated();
  }, [normalizedPaymentStatus, order?.order_no, orderStatus]);

  useEffect(() => {
    if (!isPaidSuccessView || (!isApiOtpOrder && !isTempPhoneOrder) || !order?.order_no) return;
    if (["cancelled", "expired", "failed", "refunded"].includes(orderStatus)) return;
    if (String(order.fulfillment_status ?? "").toLowerCase() === "delivery_failed") return;
    if (redirectedWorkbenchOrderRef.current === order.order_no) return;
    redirectedWorkbenchOrderRef.current = order.order_no;
    if (isTempPhoneOrder) {
      router.replace(`/temp-phone?tab=workbench&order=${encodeURIComponent(order.order_no)}`);
      return;
    }
    router.replace(`/api-otp?tab=workbench&order=${encodeURIComponent(order.order_no)}`);
  }, [isApiOtpOrder, isPaidSuccessView, isTempPhoneOrder, order?.fulfillment_status, order?.order_no, orderStatus, router]);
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

    if (isTempPhoneOrder || /temp[\s-]?phone|global[\s-]?sms[\s-]?verification|5sim|全球接码|临时号码/.test(haystack)) {
      return { detailHref: "/temp-phone", tutorial: null };
    }

    if (isApiOtpOrder || /api[\s-]?otp|api\s*原生|接码|fivemail/.test(haystack)) {
      return { detailHref: "/api-otp", tutorial: null };
    }

    const publicSlugOrId = toPublicProductSlug(slugOrId) || slugOrId;
    const detailHref = publicSlugOrId ? `/products/${encodeURIComponent(publicSlugOrId)}` : null;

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
  }, [firstItem, isApiOtpOrder, isTempPhoneOrder]);

  const isUsdtOrderStage = Boolean(!isPaidSuccessView && isChainOrder && order);



  return {
    router,
    order,
    channels,
    selectedChannel,
    setSelectedChannel,
    session,
    setSession,
    paymentStatus,
    setPaymentStatus,
    bep20Session,
    txHash,
    setTxHash,
    verifyingTx,
    switchingChain,
    loading,
    creatingSession,
    sessionRequiresReview,
    error,
    firstItem,
    orderStatus,
    normalizedPaymentStatus,
    canPay,
    currentStatus,
    sessionExpiredByClock,
    sessionPaymentBlocked,
    isBep20Order,
    isTrc20Order,
    isChainOrder,
    preferredExternalChannel,
    bep20ExpiredByClock,
    bep20Active,
    loadOrder,
    loadChannels,
    selectedChannelInfo,
    refreshingStatus,
    createSession,
    loadBep20Session,
    verifyBep20TxHash,
    handleSwitchOrderChain,
    queryStatus,
    handleManualRefreshStatus,
    copyText,
    isPaidSuccessView,
    isDeliveredOrder,
    isManualDeliveryOrder,
    isShippingDeliveryOrder,
    paymentMethodLabel,
    orderProductLinks,
    isUsdtOrderStage,
  };
}
