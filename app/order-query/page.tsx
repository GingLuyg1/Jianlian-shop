"use client";

import { FormEvent, Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Check, ClipboardList, Copy, Eye, EyeOff, Headphones, KeyRound, Loader2, Mail, RefreshCw, Search, ShieldCheck } from "lucide-react";

import PublicLayout from "@/components/layout/PublicLayout";
import TurnstileWidget from "@/components/security/TurnstileWidget";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fetchWithTimeout } from "@/lib/network/fetch-with-timeout";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { cn } from "@/lib/utils";

type PublicOrderDelivery = {
  id: string;
  orderItemId: string | null;
  deliveryType: string | null;
  deliveryStatus: string;
  content: string | null;
  deliveryNote: string | null;
  deliveredAt: string | null;
};

type PublicOrder = {
  orderNo: string;
  status: string;
  paymentStatus: string;
  deliveryStatus: string;
  totalAmount: number;
  currency: string;
  createdAt: string;
  updatedAt: string;
  items: Array<{
    productName: string;
    skuTitle: string | null;
    skuCode: string | null;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  deliveries?: PublicOrderDelivery[];
};

type QueryTab = "email" | "token";

function formatMoney(value: number, currency: string) {
  return `${currency === "CNY" ? "¥" : `${currency} `}${Number(value ?? 0).toFixed(2)}`;
}

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("zh-CN", { hour12: false });
}

function statusLabel(value: string) {
  const map: Record<string, string> = {
    pending_payment: "待支付",
    paid: "已支付",
    processing: "处理中",
    delivered: "已发货",
    completed: "已完成",
    cancelled: "已取消",
    refunded: "已退款",
    failed: "处理失败",
    unpaid: "未支付",
    pending: "待处理",
  };
  return map[value] ?? (value || "—");
}

function statusBadgeTone(status: string) {
  if (status === "delivered" || status === "completed" || status === "paid") {
    return "border-emerald-200 bg-emerald-50 text-emerald-700";
  }
  if (status === "pending_payment" || status === "processing") {
    return "border-amber-200 bg-amber-50 text-amber-700";
  }
  if (status === "cancelled" || status === "failed") {
    return "border-slate-200 bg-slate-100 text-slate-600";
  }
  return "border-orange-200 bg-orange-50 text-orange-700";
}

export default function OrderQueryPage() {
  return (
    <Suspense fallback={<div className="px-5 py-8 text-center text-sm text-muted-foreground">订单查询加载中...</div>}>
      <OrderQueryContent />
    </Suspense>
  );
}

function OrderQueryContent() {
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<QueryTab>("email");
  const [email, setEmail] = useState("");
  const [turnstileSiteKey, setTurnstileSiteKey] = useState("");
  const [turnstileEnabled, setTurnstileEnabled] = useState(false);
  const [cfVerified, setCfVerified] = useState(false);
  const [cfVerifying, setCfVerifying] = useState(false);
  const [turnstilePass, setTurnstilePass] = useState("");
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [verificationCode, setVerificationCode] = useState("");
  const [otpSending, setOtpSending] = useState(false);
  const [otpCountdown, setOtpCountdown] = useState(0);
  const [otpSentEmail, setOtpSentEmail] = useState("");

  const cfRequired = turnstileEnabled && Boolean(turnstileSiteKey);
  const showOtpInput = !cfRequired || cfVerified;

  useEffect(() => {
    if (otpCountdown <= 0) return;
    const timer = window.setInterval(() => {
      setOtpCountdown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [otpCountdown]);

  const [orderNo, setOrderNo] = useState("");
  const [queryToken, setQueryToken] = useState("");
  const [orders, setOrders] = useState<PublicOrder[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const submitLockRef = useRef(false);
  const autoQueriedRef = useRef(false);

  const runTokenLookup = useCallback(async (targetOrderNo: string, targetToken: string) => {
    if (submitLockRef.current) return;
    setError("");
    setOrders([]);
    setHasSearched(false);
    submitLockRef.current = true;
    setLoading(true);
    try {
      const response = await fetchWithTimeout("/api/order-query", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ orderNo: targetOrderNo.trim(), queryToken: targetToken.trim() }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.order) {
        throw new Error(data.error || "订单信息或验证信息不正确");
      }
      setOrders([data.order]);
      setHasSearched(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "订单查询失败，请稍后重试");
    } finally {
      submitLockRef.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initialOrderNo = (
      searchParams.get("orderNo") ||
      searchParams.get("order_no") ||
      searchParams.get("order") ||
      ""
    ).trim();
    const initialToken = (
      searchParams.get("token") ||
      searchParams.get("queryToken") ||
      ""
    ).trim();
    const initialEmail = (searchParams.get("email") || "").trim();
    if (initialOrderNo) {
      setOrderNo((prev) => prev || initialOrderNo);
      if (initialToken) setQueryToken((prev) => prev || initialToken);
      setActiveTab("token");
      if (initialToken && !autoQueriedRef.current) {
        autoQueriedRef.current = true;
        void runTokenLookup(initialOrderNo, initialToken);
      }
    } else if (initialEmail) {
      setEmail((prev) => prev || initialEmail);
      setActiveTab("email");
    }
  }, [runTokenLookup, searchParams]);

  useEffect(() => {
    let active = true;
    void fetch("/api/order-query", { cache: "no-store" })
      .then((res) => res.json().catch(() => null))
      .then((payload: { turnstileEnabled?: boolean; turnstileSiteKey?: string } | null) => {
        if (!active || !payload) return;
        setTurnstileEnabled(Boolean(payload.turnstileEnabled));
        setTurnstileSiteKey(String(payload.turnstileSiteKey || ""));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const handleTurnstileVerify = useCallback(async (token: string) => {
    if (!token || cfVerifying) return;
    setCfVerifying(true);
    setError("");
    try {
      const response = await fetchWithTimeout("/api/order-query", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode: "verify_turnstile", turnstileToken: token }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        turnstilePass?: string;
        error?: string;
      };
      if (!response.ok || !data.ok) {
        setCfVerified(false);
        setTurnstilePass("");
        setTurnstileResetSignal((v) => v + 1);
        setError(data.error || "安全验证未通过，请重试");
        return;
      }
      setTurnstilePass(String(data.turnstilePass ?? ""));
      setCfVerified(true);
    } catch {
      setCfVerified(false);
      setTurnstilePass("");
      setTurnstileResetSignal((v) => v + 1);
      setError("安全验证连接超时，请重试");
    } finally {
      setCfVerifying(false);
    }
  }, [cfVerifying]);

  const resetTurnstile = useCallback(() => {
    setCfVerified(false);
    setTurnstilePass("");
    setTurnstileResetSignal((v) => v + 1);
  }, []);

  async function handleSendOtp() {
    if (otpSending || otpCountdown > 0) return;
    setError("");
    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError("请先输入下单时填写的有效联系邮箱。");
      return;
    }
    if (cfRequired && !cfVerified) {
      setError("请先完成 Cloudflare 人机验证后再获取邮箱验证码。");
      return;
    }
    setOtpSending(true);
    try {
      const response = await fetchWithTimeout("/api/order-query", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "email_send_code",
          email: normalizedEmail,
          turnstilePass: turnstilePass || undefined,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        waitSeconds?: number;
        code?: string;
      };
      if (!response.ok || !data.ok) {
        if (data.waitSeconds && data.waitSeconds > 0) {
          setOtpCountdown(data.waitSeconds);
        }
        if (data.code && data.code.startsWith("TURNSTILE_")) {
          resetTurnstile();
        }
        throw new Error(data.error || "发送邮箱验证码失败，请稍后重试");
      }
      setOtpSentEmail(normalizedEmail);
      setOtpCountdown(60);
    } catch (err) {
      setError(err instanceof Error ? err.message : "发送邮箱验证码失败，请稍后重试");
    } finally {
      setOtpSending(false);
    }
  }

  async function handleEmailSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || submitLockRef.current) return;
    setError("");
    setOrders([]);
    setHasSearched(false);

    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError("请输入下单时填写的有效联系邮箱。");
      return;
    }
    if (cfRequired && !cfVerified) {
      setError("请先完成下方 Cloudflare 人机验证并获取邮箱验证码后再查询。");
      return;
    }
    const cleanCode = verificationCode.trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      setError("请先获取并输入邮箱收到的 6 位数字验证码。");
      return;
    }

    submitLockRef.current = true;
    setLoading(true);
    try {
      const response = await fetchWithTimeout("/api/order-query", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "email",
          email: normalizedEmail,
          verificationCode: cleanCode,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "订单查询失败，请稍后重试");
      }
      setOrders(Array.isArray(data.orders) ? data.orders : []);
      setVerificationCode("");
      setHasSearched(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "订单查询失败，请稍后重试");
    } finally {
      submitLockRef.current = false;
      setLoading(false);
    }
  }

  async function handleTokenSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!orderNo.trim() || !queryToken.trim()) {
      setError("请输入订单号和查询凭证。");
      return;
    }
    await runTokenLookup(orderNo, queryToken);
  }

  async function handleCopyContent(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      // Fallback ignored
    }
  }

  return (
    <PublicLayout contentClassName="bg-[#fbf7f1] p-0">
      <div className="mx-auto min-h-[calc(100vh-78px)] max-w-5xl px-5 py-8">
        <div className="mb-5">
          <h1 className="text-2xl font-bold text-slate-950">订单查询</h1>
          <p className="mt-2 text-sm text-slate-500">
            游客可通过下单邮箱完成安全验证查询最近订单，或使用订单号 + 安全查询凭证查单。仅凭订单号无法查看订单。
          </p>
        </div>

        <div className="grid gap-5 lg:grid-cols-[420px_minmax(0,1fr)]">
          <section className="rounded-2xl border border-orange-100 bg-white p-5 shadow-sm">
            <div className="mb-4 grid grid-cols-2 gap-1.5 rounded-xl bg-orange-50/70 p-1">
              <button
                type="button"
                data-testid="order-query-tab-email"
                onClick={() => {
                  setActiveTab("email");
                  setError("");
                }}
                className={cn(
                  "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition",
                  activeTab === "email"
                    ? "bg-white text-primary shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                )}
              >
                <Mail className="h-3.5 w-3.5" />
                游客邮箱查单
              </button>
              <button
                type="button"
                data-testid="order-query-tab-token"
                onClick={() => {
                  setActiveTab("token");
                  setError("");
                }}
                className={cn(
                  "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition",
                  activeTab === "token"
                    ? "bg-white text-primary shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                )}
              >
                <KeyRound className="h-3.5 w-3.5" />
                订单号+凭证查单
              </button>
            </div>

            {activeTab === "email" ? (
              <form onSubmit={handleEmailSubmit} className="space-y-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-600">
                    <ShieldCheck className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="font-semibold text-slate-950">游客邮箱安全查单</div>
                    <div className="text-xs text-slate-500">输入下单邮箱，通过人机验证并填写 6 位邮箱验证码后即可查看订单进度。</div>
                  </div>
                </div>

                <div>
                  <label htmlFor="guest-query-email" className="mb-1 block text-sm font-medium text-slate-700">
                    下单邮箱
                  </label>
                  <Input
                    id="guest-query-email"
                    type="email"
                    value={email}
                    onChange={(event) => {
                      const nextVal = event.target.value;
                      setEmail(nextVal);
                      if (otpSentEmail && nextVal.trim().toLowerCase() !== otpSentEmail) {
                        setVerificationCode("");
                        setOtpSentEmail("");
                      }
                      if (error) setError("");
                    }}
                    placeholder="请输入下单时填写的邮箱地址"
                    autoComplete="email"
                  />
                </div>

                {/* 安全验证槽位：先展示 CF 人机验证，通过后平滑覆盖切入 6 位邮箱验证码 */}
                <div className="relative min-h-[104px]">
                  {cfRequired ? (
                    <div
                      aria-hidden={showOtpInput}
                      className={cn(
                        "transition-all duration-350 ease-[cubic-bezier(0.22,1,0.36,1)]",
                        showOtpInput
                          ? "pointer-events-none absolute inset-0 -translate-y-1.5 scale-[0.985] opacity-0 blur-[1px]"
                          : "relative translate-y-0 scale-100 opacity-100"
                      )}
                    >
                      <div className="rounded-xl border border-orange-200/80 bg-orange-50/40 p-3">
                        <div className="mb-1.5 flex items-center justify-between gap-2 text-xs font-medium text-slate-600">
                          <span>Cloudflare 人机验证</span>
                          <span className="text-[11px] text-slate-400">
                            {cfVerifying ? "正在核验..." : "通过后自动覆盖切入邮箱验证码"}
                          </span>
                        </div>
                        <TurnstileWidget
                          siteKey={turnstileSiteKey}
                          onVerify={(token) => void handleTurnstileVerify(token)}
                          onExpire={() => {
                            setCfVerified(false);
                            setTurnstilePass("");
                          }}
                          resetSignal={turnstileResetSignal}
                        />
                      </div>
                    </div>
                  ) : null}

                  <div
                    aria-hidden={!showOtpInput}
                    data-testid="order-query-otp-slot"
                    className={cn(
                      "transition-all duration-350 ease-[cubic-bezier(0.22,1,0.36,1)]",
                      showOtpInput
                        ? "relative translate-y-0 scale-100 opacity-100"
                        : "pointer-events-none absolute inset-0 translate-y-1.5 scale-[0.985] opacity-0 blur-[1px]"
                    )}
                  >
                    <div className="rounded-xl border border-orange-100 bg-orange-50/35 p-3">
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <label htmlFor="guest-query-otp" className="text-xs font-semibold text-slate-700">
                          邮箱验证码
                        </label>
                        {cfRequired && cfVerified ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                            <ShieldCheck className="h-3 w-3" />
                            <span>人机验证已通过</span>
                            <button
                              type="button"
                              onClick={resetTurnstile}
                              className="ml-0.5 text-emerald-600 underline hover:text-emerald-800"
                            >
                              重验
                            </button>
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-500">需验证邮箱本人身份</span>
                        )}
                      </div>
                      <div className="flex gap-2">
                        <Input
                          id="guest-query-otp"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={6}
                          tabIndex={showOtpInput ? 0 : -1}
                          value={verificationCode}
                          onChange={(event) => {
                            setVerificationCode(event.target.value.replace(/\D/g, "").slice(0, 6));
                            if (error) setError("");
                          }}
                          placeholder="请输入 6 位邮箱验证码"
                          className="h-10 bg-white font-mono tracking-[0.2em]"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          tabIndex={showOtpInput ? 0 : -1}
                          disabled={otpSending || otpCountdown > 0 || !showOtpInput}
                          onClick={() => void handleSendOtp()}
                          className="h-10 shrink-0 rounded-xl border-orange-200 bg-white px-3.5 text-xs font-semibold text-primary hover:bg-orange-50"
                        >
                          {otpSending ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : otpCountdown > 0 ? (
                            `${otpCountdown}s 后重发`
                          ) : (
                            "获取验证码"
                          )}
                        </Button>
                      </div>
                      {otpSentEmail ? (
                        <p className="mt-1.5 text-[11px] text-emerald-700">
                          验证码已发送至 {otpSentEmail}（10 分钟内有效），未收到请检查垃圾邮件箱。
                        </p>
                      ) : (
                        <p className="mt-1.5 text-[11px] text-slate-500">
                          点击「获取验证码」向上述下单邮箱发送 6 位一次性安全码。
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {error ? (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                    {error}
                  </div>
                ) : null}

                <Button className="w-full" type="submit" disabled={loading}>
                  {loading ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : <Search className="mr-2 h-4 w-4" />}
                  {loading ? "查询中..." : "查询邮箱订单"}
                </Button>
                <Button asChild variant="outline" className="w-full">
                  <Link href="/login?redirect=/account/orders">登录后查看完整订单与卡密</Link>
                </Button>
              </form>
            ) : (
              <form onSubmit={handleTokenSubmit} className="space-y-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-600">
                    <ShieldCheck className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="font-semibold text-slate-950">凭证精准查单</div>
                    <div className="text-xs text-slate-500">查询失败不会提示订单是否存在。</div>
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700">订单号</label>
                  <Input
                    value={orderNo}
                    onChange={(event) => setOrderNo(event.target.value)}
                    placeholder="例如 JL202606..."
                    autoComplete="off"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700">安全查询凭证</label>
                  <Input
                    value={queryToken}
                    onChange={(event) => setQueryToken(event.target.value)}
                    placeholder="请输入订单查询凭证"
                    type="password"
                    autoComplete="off"
                  />
                  <p className="mt-1 text-xs text-slate-500">
                    查询凭证不会以明文保存。历史订单如果未生成凭证，请使用左侧邮箱查单或登录用户中心查看。
                  </p>
                </div>
                {error ? (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                    {error}
                  </div>
                ) : null}
                <Button className="w-full" type="submit" disabled={loading}>
                  {loading ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : <Search className="mr-2 h-4 w-4" />}
                  {loading ? "查询中..." : "查询订单"}
                </Button>
                <Button asChild variant="outline" className="w-full">
                  <Link href="/login?redirect=/account/orders">登录后查看我的订单</Link>
                </Button>
              </form>
            )}
          </section>

          <section className="rounded-2xl border border-orange-100 bg-white p-5 shadow-sm">
            {!hasSearched ? (
              <div className="flex min-h-[360px] flex-col items-center justify-center text-center text-slate-500">
                <ClipboardList className="mb-3 h-10 w-10 text-orange-400" />
                <div className="font-semibold text-slate-900">等待查询</div>
                <p className="mt-2 max-w-sm text-sm">
                  输入下单邮箱或「订单号 + 查询凭证」即可查看订单状态。为保护隐私，未登录查单仅展示订单最小必要信息，卡密请查收邮件或联系客服核对。
                </p>
              </div>
            ) : orders.length === 0 ? (
              <div className="flex min-h-[360px] flex-col items-center justify-center text-center text-slate-500">
                <ClipboardList className="mb-3 h-10 w-10 text-slate-300" />
                <div className="font-semibold text-slate-900">未查询到相关订单</div>
                <p className="mt-2 max-w-sm text-sm">
                  请核对下单时填写的邮箱是否拼写一致；如已付款仍未查到，请联系在线客服并提供付款截图协助核查。
                </p>
                <Button variant="outline" size="sm" className="mt-4" onClick={openPublicSupport}>
                  <Headphones className="mr-1.5 h-3.5 w-3.5" />
                  联系在线客服
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-orange-100 pb-3">
                  <div className="text-sm font-semibold text-slate-900">
                    共查询到 {orders.length} 笔订单
                  </div>
                  <button
                    type="button"
                    onClick={openPublicSupport}
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                  >
                    <Headphones className="h-3.5 w-3.5" />
                    需要人工协助？联系客服
                  </button>
                </div>

                <div className="space-y-4">
                  {orders.map((order) => (
                    <div
                      key={order.orderNo}
                      className="space-y-4 rounded-2xl border border-orange-100 bg-[#fffdfb] p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-orange-100/80 pb-3">
                        <div>
                          <div className="text-xs text-slate-500">订单号</div>
                          <div className="mt-0.5 break-all font-mono text-base font-semibold text-slate-950">
                            {order.orderNo}
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <span
                            className={cn(
                              "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold",
                              statusBadgeTone(order.status)
                            )}
                          >
                            {statusLabel(order.status)}
                          </span>
                          <div className="text-lg font-bold text-orange-600">
                            {formatMoney(order.totalAmount, order.currency)}
                          </div>
                        </div>
                      </div>

                      <div className="grid gap-2.5 sm:grid-cols-3">
                        <Info label="支付状态" value={statusLabel(order.paymentStatus)} />
                        <Info label="交付状态" value={statusLabel(order.deliveryStatus)} />
                        <Info label="下单时间" value={formatDate(order.createdAt)} />
                      </div>

                      <div className="space-y-2">
                        {order.items.map((item, index) => (
                          <div
                            key={`${order.orderNo}-${item.productName}-${index}`}
                            className="rounded-xl border border-orange-100 bg-orange-50/30 p-3"
                          >
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                              <div className="min-w-0">
                                <div className="truncate font-medium text-slate-900">{item.productName}</div>
                                {item.skuTitle ? (
                                  <div className="mt-1 truncate text-xs text-slate-500">规格：{item.skuTitle}</div>
                                ) : null}
                                {item.skuCode ? (
                                  <div className="mt-0.5 truncate text-xs text-slate-500">SKU：{item.skuCode}</div>
                                ) : null}
                              </div>
                              <div className="shrink-0 text-sm sm:text-right">
                                <div className="font-semibold text-slate-900">
                                  {formatMoney(item.lineTotal, order.currency)}
                                </div>
                                <div className="text-xs text-slate-500">x {item.quantity}</div>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>

                      {Array.isArray(order.deliveries) && order.deliveries.length > 0 ? (
                        <div className="space-y-2.5 rounded-2xl border border-emerald-200/80 bg-emerald-50/40 p-3.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                              <ShieldCheck className="h-4 w-4 text-emerald-600" />
                              已解锁数字交付内容（安全凭证校验通过）
                            </div>
                            <span className="text-[11px] text-emerald-700">请妥善保存，切勿泄露</span>
                          </div>
                          {order.deliveries.map((d, dIdx) => {
                            const contentText = String(d.content ?? "");
                            const isRevealed = Boolean(revealedIds[d.id]);
                            const masked =
                              contentText.length <= 8
                                ? `${contentText.slice(0, 2)}••••••`
                                : `${contentText.slice(0, 4)} •••••••• ${contentText.slice(-4)}`;
                            return (
                              <div
                                key={d.id || `${order.orderNo}-delivery-${dIdx}`}
                                className="rounded-xl border border-emerald-200/70 bg-white p-3 shadow-2xs"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-xs font-medium text-slate-600">
                                    交付凭证 #{dIdx + 1}
                                    {d.deliveredAt ? ` · ${formatDate(d.deliveredAt)}` : ""}
                                  </span>
                                  <div className="flex items-center gap-1.5">
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      className="h-7 px-2 text-xs"
                                      onClick={() =>
                                        setRevealedIds((prev) => ({ ...prev, [d.id]: !prev[d.id] }))
                                      }
                                    >
                                      {isRevealed ? <EyeOff className="mr-1 h-3.5 w-3.5" /> : <Eye className="mr-1 h-3.5 w-3.5" />}
                                      {isRevealed ? "隐藏" : "显示完整卡密"}
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      className="h-7 px-2.5 text-xs"
                                      onClick={() => void handleCopyContent(d.id, contentText)}
                                    >
                                      {copiedId === d.id ? (
                                        <>
                                          <Check className="mr-1 h-3.5 w-3.5" />
                                          已复制
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="mr-1 h-3.5 w-3.5" />
                                          一键复制
                                        </>
                                      )}
                                    </Button>
                                  </div>
                                </div>
                                <pre className="mt-2 whitespace-pre-wrap break-all rounded-lg bg-slate-950 px-3 py-2.5 font-mono text-xs leading-relaxed text-emerald-300">
                                  {isRevealed ? contentText : masked}
                                </pre>
                                {d.deliveryNote ? (
                                  <div className="mt-2 text-xs text-slate-600">
                                    说明：{d.deliveryNote}
                                  </div>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      ) : null}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <span className="text-xs text-slate-500">
                          最近更新：{formatDate(order.updatedAt)}
                        </span>
                        <div className="flex items-center gap-2">
                          {order.status === "pending_payment" && order.paymentStatus !== "paid" ? (
                            <Button asChild size="sm">
                              <Link href={`/payment?order=${encodeURIComponent(order.orderNo)}`}>前往支付</Link>
                            </Button>
                          ) : null}
                          <Button type="button" size="sm" variant="outline" onClick={openPublicSupport}>
                            联系客服
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-800">
                  为保护隐私，未登录查询不会展示完整邮箱、手机号、用户 ID、支付原始参数、余额流水、后台备注或完整数字交付内容。发货成功后卡密会自动发送至您的下单邮箱；如需重发或核对，可登录账号或联系在线客服。
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </PublicLayout>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-slate-50 px-3 py-2.5">
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className="mt-0.5 text-sm font-medium text-slate-900">{value}</div>
    </div>
  );
}
