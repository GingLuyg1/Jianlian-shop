"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  Clock3,
  Copy,
  Loader2,
  MessageSquareText,
  RefreshCcw,
  RotateCcw,
  Search,
  ShieldCheck,
  Smartphone,
  Wallet,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { usePublicAuthProfile } from "@/components/auth/AuthProfileProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { notifyAccountBalanceUpdated } from "@/lib/account/balance-events";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { createSafeUuid } from "@/lib/browser/safe-storage";
import { fetchCurrentLegalDocuments } from "@/lib/legal/client-legal-cache";
import { fetchWithTimeout } from "@/lib/network/fetch-with-timeout";
import { submitPaymentForm } from "@/lib/payments/submit-payment-form.mjs";
import type { PaymentSubmitForm } from "@/lib/payments/channel-types";
import { cn } from "@/lib/utils";

type PopularProduct = {
  code: string;
  name: string;
  category: string;
  isHot: boolean;
  aliases: string[];
};

type TempPhoneOffer = {
  country: string;
  countryLabel: string;
  countryEn: string;
  iso: string;
  prefix: string;
  operator: string;
  product: string;
  productLabel: string;
  stock: number;
  rate: number | null;
  sellPriceCny: number;
};

type TempPhoneSms = {
  created_at: string | null;
  date: string | null;
  sender: string;
  text: string;
  code: string;
};

type TempPhoneActivation = {
  id: string;
  order_id: string;
  order_no: string;
  phone: string;
  country: string;
  country_label: string;
  operator: string;
  product_code: string;
  product_label: string;
  status: string;
  upstream_status: string;
  sell_price_cny: number;
  sms_messages: TempPhoneSms[];
  latest_code: string | null;
  received_at: string | null;
  expires_at: string | null;
  refunded: boolean;
  refund_reason: string | null;
  refunded_at: string | null;
  last_polled_at: string | null;
  created_at: string;
};

type LegalDoc = {
  id: string;
  document_type: string;
  content_hash: string;
};

const PAYMENT_OPTIONS = [
  { code: "balance", label: "账户余额（秒出号）" },
  { code: "alipay", label: "支付宝" },
  { code: "wechat_pay", label: "微信支付" },
  { code: "usdt_bep20", label: "USDT (BEP20)" },
  { code: "usdt_trc20", label: "USDT (TRC20)" },
] as const;

const REQUIRED_AGREEMENT_TYPES = [
  "terms_of_service",
  "privacy_policy",
  "refund_policy",
  "delivery_policy",
];

function statusMeta(act: TempPhoneActivation) {
  if (act.refunded) {
    return { label: "已退回余额", className: "border-emerald-200 bg-emerald-50 text-emerald-700" };
  }
  if (act.status === "received" || act.latest_code) {
    return { label: "已收验证码", className: "border-emerald-200 bg-emerald-50 text-emerald-700" };
  }
  if (act.status === "finished") {
    return { label: "已完成", className: "border-blue-200 bg-blue-50 text-blue-700" };
  }
  if (act.status === "canceled") {
    return { label: "已取消", className: "border-slate-200 bg-slate-100 text-slate-600" };
  }
  if (act.status === "timeout" || act.status === "banned") {
    return { label: "已超时关闭", className: "border-amber-200 bg-amber-50 text-amber-700" };
  }
  return { label: "等待短信中", className: "border-orange-200 bg-orange-50 text-orange-700" };
}

function formatRemaining(expiresAt: string | null, nowMs: number): string {
  if (!expiresAt) return "—";
  const diff = Math.floor((Date.parse(expiresAt) - nowMs) / 1000);
  if (!Number.isFinite(diff) || diff <= 0) return "已到期";
  const m = Math.floor(diff / 60);
  const s = diff % 60;
  return `${m}分${String(s).padStart(2, "0")}秒`;
}

async function copyText(text: string, label = "已复制") {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(label);
  } catch {
    toast.error("复制失败，请手动复制");
  }
}

export default function TempPhoneWorkspaceClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, balance, authReady } = usePublicAuthProfile();
  const isLoggedIn = Boolean(user && !isGuestAuthUser(user));

  const [selectedProduct, setSelectedProduct] = useState("telegram");
  const [customProductInput, setCustomProductInput] = useState("");
  const [countrySearch, setCountrySearch] = useState("");
  const [popularProducts, setPopularProducts] = useState<PopularProduct[]>([]);
  const [offers, setOffers] = useState<TempPhoneOffer[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState("");
  const [channelReady, setChannelReady] = useState(true);

  const [selectedOffer, setSelectedOffer] = useState<TempPhoneOffer | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<(typeof PAYMENT_OPTIONS)[number]["code"]>("balance");
  const [contactEmail, setContactEmail] = useState("");
  const [legalDocs, setLegalDocs] = useState<LegalDoc[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const [activations, setActivations] = useState<TempPhoneActivation[]>([]);
  const [activationsLoading, setActivationsLoading] = useState(false);
  const [pollingId, setPollingId] = useState<string | null>(null);
  const [actionId, setActionId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const pollLockRef = useRef(false);

  useEffect(() => {
    if (user?.email && !contactEmail) {
      setContactEmail(user.email);
    }
  }, [contactEmail, user?.email]);

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    void fetchCurrentLegalDocuments()
      .then((docs) => setLegalDocs(docs as LegalDoc[]))
      .catch(() => setLegalDocs([]));
  }, []);

  const loadCatalog = useCallback(async (productCode: string) => {
    setCatalogLoading(true);
    setCatalogError("");
    try {
      const res = await fetchWithTimeout(
        `/api/temp-phone/catalog?product=${encodeURIComponent(productCode)}`,
        { cache: "no-store" }
      );
      const payload = (await res.json().catch(() => null)) as {
        popularProducts?: PopularProduct[];
        offers?: TempPhoneOffer[];
        autoPurchaseReady?: boolean;
        error?: string;
      } | null;
      if (!res.ok) throw new Error(payload?.error || "临时号码目录加载失败");
      if (payload && Array.isArray(payload.popularProducts)) setPopularProducts(payload.popularProducts);
      const nextOffers = payload && Array.isArray(payload.offers) ? payload.offers : [];
      setOffers(nextOffers);
      setChannelReady(payload?.autoPurchaseReady !== false);
      setSelectedOffer(nextOffers.find((o) => o.stock > 0) ?? nextOffers[0] ?? null);
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : "临时号码目录加载失败");
      setOffers([]);
      setSelectedOffer(null);
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  const loadActivations = useCallback(async () => {
    if (!isLoggedIn) {
      setActivations([]);
      return;
    }
    setActivationsLoading(true);
    try {
      const res = await fetchWithTimeout("/api/temp-phone/activations", { cache: "no-store" });
      const payload = (await res.json().catch(() => null)) as {
        activations?: TempPhoneActivation[];
      } | null;
      if (res.ok && payload && Array.isArray(payload.activations)) {
        setActivations(payload.activations);
      }
    } catch {
      // Ignore transient refresh failure
    } finally {
      setActivationsLoading(false);
    }
  }, [isLoggedIn]);

  useEffect(() => {
    void loadCatalog(selectedProduct);
  }, [loadCatalog, selectedProduct]);

  useEffect(() => {
    if (authReady) {
      void loadActivations();
    }
  }, [authReady, loadActivations, searchParams]);

  const pollActivation = useCallback(async (id: string, silent = false) => {
    if (pollLockRef.current && silent) return;
    pollLockRef.current = true;
    if (!silent) setPollingId(id);
    try {
      const res = await fetchWithTimeout(`/api/temp-phone/activations/${id}/poll`, {
        method: "POST",
      });
      const payload = (await res.json().catch(() => null)) as {
        activation?: TempPhoneActivation;
        autoRefunded?: boolean;
        error?: string;
      } | null;
      if (!res.ok) {
        if (!silent) toast.error(payload?.error || "拉取短信失败");
        return;
      }
      if (payload?.activation) {
        setActivations((prev) =>
          prev.map((item) => (item.id === id ? payload.activation! : item))
        );
        if (payload.autoRefunded) {
          notifyAccountBalanceUpdated();
          toast.success("号码超时未收码，实付金额已自动全额退回您的站内余额");
        } else if (!silent && payload.activation.latest_code) {
          toast.success(`已收到验证码：${payload.activation.latest_code}`);
        }
      }
    } finally {
      pollLockRef.current = false;
      if (!silent) setPollingId(null);
    }
  }, []);

  // Auto-poll pending activations every 4 seconds
  useEffect(() => {
    if (!isLoggedIn) return;
    const pendingList = activations.filter(
      (a) => a.status === "pending" && !a.refunded
    );
    if (pendingList.length === 0) return;

    const timer = window.setInterval(() => {
      const target = pendingList[0];
      if (target) void pollActivation(target.id, true);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [activations, isLoggedIn, pollActivation]);

  const filteredOffers = useMemo(() => {
    const q = countrySearch.trim().toLowerCase();
    if (!q) return offers;
    return offers.filter(
      (o) =>
        o.countryLabel.toLowerCase().includes(q) ||
        o.countryEn.toLowerCase().includes(q) ||
        o.country.toLowerCase().includes(q) ||
        o.operator.toLowerCase().includes(q) ||
        o.prefix.includes(q)
    );
  }, [countrySearch, offers]);

  const handleCheckout = async () => {
    if (!isLoggedIn) {
      toast.info("请先登录后再获取临时号码（未收码将自动全额退回站内余额）");
      router.push(`/login?redirect=${encodeURIComponent("/temp-phone")}`);
      return;
    }
    if (!selectedOffer || selectedOffer.stock <= 0) {
      toast.warning("请选择一个当前有库存的国家/运营商");
      return;
    }
    if (!contactEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim())) {
      toast.warning("请填写有效的联系邮箱");
      return;
    }
    const agreementPayload = REQUIRED_AGREEMENT_TYPES.map((t) =>
      legalDocs.find((d) => d.document_type === t)
    )
      .filter((d): d is LegalDoc => Boolean(d))
      .map((d) => ({
        document_type: d.document_type,
        document_version_id: d.id,
        content_hash: d.content_hash,
      }));

    if (agreementPayload.length < REQUIRED_AGREEMENT_TYPES.length) {
      toast.error("协议版本加载中，请稍候重试");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetchWithTimeout("/api/temp-phone/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          country: selectedOffer.country,
          operator: selectedOffer.operator,
          product: selectedOffer.product,
          payment_method: paymentMethod,
          customer_email: contactEmail.trim(),
          client_request_id: `tp-${createSafeUuid()}`,
          agreements: agreementPayload,
          agreement_version_ids: agreementPayload,
        }),
      });
      const payload = (await res.json().catch(() => null)) as {
        order?: { order_no?: string; payment_status?: string; status?: string };
        activation?: TempPhoneActivation | null;
        paymentSession?: { paymentType?: string; paymentUrl?: string; submitForm?: PaymentSubmitForm };
        error?: string;
      } | null;

      if (!res.ok) {
        throw new Error(payload?.error || "临时号码下单失败");
      }

      if (paymentMethod === "balance") {
        notifyAccountBalanceUpdated();
        if (payload?.activation) {
          setActivations((prev) => [
            payload.activation!,
            ...prev.filter((a) => a.id !== payload.activation!.id),
          ]);
          toast.success(`取号成功：${payload.activation.phone}`);
        } else {
          toast.success("支付成功，正在同步临时号码...");
          await loadActivations();
        }
        return;
      }

      if (payload?.paymentSession?.submitForm && submitPaymentForm(payload.paymentSession.submitForm)) {
        return;
      }
      if (payload?.paymentSession?.paymentType === "redirect" && payload.paymentSession.paymentUrl) {
        window.location.assign(payload.paymentSession.paymentUrl);
        return;
      }
      if (payload?.order?.order_no) {
        router.push(`/payment?order=${encodeURIComponent(payload.order.order_no)}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "下单失败，请重试");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (act: TempPhoneActivation) => {
    setActionId(act.id);
    try {
      const res = await fetchWithTimeout(`/api/temp-phone/activations/${act.id}/cancel`, {
        method: "POST",
      });
      const payload = (await res.json().catch(() => null)) as {
        activation?: TempPhoneActivation;
        refunded?: boolean;
        message?: string;
        error?: string;
      } | null;
      if (!res.ok) {
        if (payload?.activation) {
          setActivations((prev) => prev.map((x) => (x.id === act.id ? payload.activation! : x)));
        }
        throw new Error(payload?.error || "取消失败");
      }
      if (payload?.activation) {
        setActivations((prev) => prev.map((x) => (x.id === act.id ? payload.activation! : x)));
      }
      if (payload?.refunded) {
        notifyAccountBalanceUpdated();
      }
      toast.success(payload?.message || "已取消号码");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "取消失败");
    } finally {
      setActionId(null);
    }
  };

  const handleFinish = async (act: TempPhoneActivation) => {
    setActionId(act.id);
    try {
      const res = await fetchWithTimeout(`/api/temp-phone/activations/${act.id}/finish`, {
        method: "POST",
      });
      const payload = (await res.json().catch(() => null)) as {
        activation?: TempPhoneActivation;
        error?: string;
      } | null;
      if (!res.ok) throw new Error(payload?.error || "操作失败");
      if (payload?.activation) {
        setActivations((prev) => prev.map((x) => (x.id === act.id ? payload.activation! : x)));
      }
      toast.success("已完结本次接码");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "操作失败");
    } finally {
      setActionId(null);
    }
  };

  return (
    <div data-testid="temp-phone-workspace" className="flex min-h-0 flex-1 flex-col gap-3">
      {/* 顶部摘要条 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-orange-100 bg-white/90 px-4 py-3 shadow-xs">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-100 text-primary">
            <Smartphone className="h-5 w-5" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-extrabold text-slate-900">临时号码 · 实时短信接码</h1>
              <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-[11px] text-emerald-700">
                未收码自动退余额
              </Badge>
            </div>
            <p className="text-xs text-slate-500">
              覆盖 150+ 国家/地区实时临时手机号，支持余额秒取号与支付宝/微信/USDT；有效期内未收到短信取消或超时自动全额退回站内余额。
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {isLoggedIn ? (
            <Button variant="outline" size="sm" asChild className="h-8 rounded-xl text-xs">
              <Link href="/products/account-recharge?returnTo=%2Ftemp-phone">
                <Wallet className="mr-1.5 h-3.5 w-3.5 text-primary" />
                余额 ¥{Number(balance ?? 0).toFixed(2)} · 充值
              </Link>
            </Button>
          ) : (
            <Button size="sm" asChild className="h-8 rounded-xl text-xs">
              <Link href="/login?redirect=%2Ftemp-phone">登录使用临时号码</Link>
            </Button>
          )}
        </div>
      </div>

      {!channelReady ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          临时号码通道正在等待生产凭证启用，当前可先实时预览全球国家/运营商库存与价格。
        </div>
      ) : null}

      {/* 双栏主工作区 */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.15fr)_minmax(340px,0.85fr)]">
        {/* 左栏：选应用 + 选国家运营商 + 下单 */}
        <Card className="flex min-h-0 flex-col overflow-hidden rounded-2xl border-orange-100/90 bg-white">
          <CardHeader className="shrink-0 space-y-2.5 border-b border-slate-100 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-sm font-bold text-slate-900">1. 选择接码应用与国家</CardTitle>
              <div className="flex items-center gap-1.5">
                <Input
                  value={customProductInput}
                  onChange={(e) => setCustomProductInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && customProductInput.trim()) {
                      setSelectedProduct(customProductInput.trim().toLowerCase());
                    }
                  }}
                  placeholder="输入任意应用英文名，如 discord"
                  className="h-8 w-48 rounded-lg text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 rounded-lg px-2.5 text-xs"
                  onClick={() => {
                    if (customProductInput.trim()) {
                      setSelectedProduct(customProductInput.trim().toLowerCase());
                    } else {
                      void loadCatalog(selectedProduct);
                    }
                  }}
                >
                  查询
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {popularProducts.slice(0, 14).map((prod) => {
                const active = selectedProduct === prod.code;
                return (
                  <button
                    key={prod.code}
                    type="button"
                    onClick={() => {
                      setSelectedProduct(prod.code);
                      setCustomProductInput("");
                    }}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-xs font-medium transition",
                      active
                        ? "border-primary bg-primary text-white shadow-2xs"
                        : "border-slate-200 bg-slate-50 text-slate-700 hover:border-orange-200 hover:bg-orange-50/70"
                    )}
                  >
                    {prod.name}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <Input
                  value={countrySearch}
                  onChange={(e) => setCountrySearch(e.target.value)}
                  placeholder="搜索国家/区号/运营商（如 英国、美国、+44、virtual）"
                  className="h-8 rounded-lg pl-8 text-xs"
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 rounded-lg text-xs"
                onClick={() => void loadCatalog(selectedProduct)}
                disabled={catalogLoading}
              >
                <RefreshCcw className={cn("mr-1 h-3.5 w-3.5", catalogLoading && "animate-spin")} />
                刷新报价
              </Button>
            </div>
          </CardHeader>

          <CardContent className="flex min-h-0 flex-1 flex-col gap-3 p-3">
            {/* 国家/运营商实时报价列表 */}
            <div className="min-h-[260px] flex-1 space-y-1.5 overflow-y-auto pr-1">
              {catalogLoading ? (
                <div className="flex items-center justify-center py-12 text-xs text-slate-500">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin text-primary" />
                  正在实时查询全球号码库存与报价...
                </div>
              ) : catalogError ? (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-center text-xs text-red-700">
                  {catalogError}
                </div>
              ) : filteredOffers.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-500">
                  当前筛选条件下暂无可用号码，请更换应用或国家关键词。
                </div>
              ) : (
                filteredOffers.slice(0, 80).map((offer) => {
                  const key = `${offer.country}:${offer.operator}:${offer.product}`;
                  const isSelected =
                    selectedOffer?.country === offer.country &&
                    selectedOffer?.operator === offer.operator &&
                    selectedOffer?.product === offer.product;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setSelectedOffer(offer)}
                      className={cn(
                        "flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left transition",
                        isSelected
                          ? "border-primary bg-orange-50/70 shadow-2xs"
                          : "border-slate-200/80 bg-white hover:border-orange-200 hover:bg-slate-50/70"
                      )}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-bold text-slate-900">{offer.countryLabel}</span>
                          {offer.prefix ? (
                            <span className="font-mono text-[11px] text-slate-500">{offer.prefix}</span>
                          ) : null}
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                            {offer.operator}
                          </span>
                          {offer.rate !== null ? (
                            <span
                              className={cn(
                                "rounded px-1.5 py-0.5 text-[10px] font-semibold",
                                offer.rate >= 40
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-amber-50 text-amber-700"
                              )}
                            >
                              接码率 {offer.rate.toFixed(0)}%
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          实时库存 {offer.stock.toLocaleString("zh-CN")} 个 · {offer.productLabel}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-mono text-sm font-extrabold text-[#c85e22]">
                          ¥{offer.sellPriceCny.toFixed(2)}
                        </div>
                        <div className="text-[10px] text-emerald-600">可立即取号</div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* 底部快捷下单栏 */}
            <div className="shrink-0 space-y-2.5 rounded-xl border border-orange-100 bg-orange-50/40 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-800">
                  {selectedOffer
                    ? `已选：${selectedOffer.countryLabel} (${selectedOffer.operator}) · ${selectedOffer.productLabel}`
                    : "请在上方选择一个国家/运营商"}
                </span>
                {selectedOffer ? (
                  <span className="font-mono text-base font-black text-primary">
                    ¥{selectedOffer.sellPriceCny.toFixed(2)}
                  </span>
                ) : null}
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Input
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="联系邮箱（用于查单与通知）"
                  className="h-9 rounded-xl bg-white text-xs"
                />
                <select
                  aria-label="支付方式"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as (typeof PAYMENT_OPTIONS)[number]["code"])}
                  className="h-9 rounded-xl border border-input bg-white px-2.5 text-xs font-medium text-slate-800"
                >
                  {PAYMENT_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <Button
                type="button"
                className="h-10 w-full rounded-xl text-sm font-bold"
                disabled={submitting || !selectedOffer || selectedOffer.stock <= 0 || !channelReady}
                onClick={() => void handleCheckout()}
              >
                {submitting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    正在分配临时号码...
                  </>
                ) : selectedOffer ? (
                  `立即取号 · ¥${selectedOffer.sellPriceCny.toFixed(2)}`
                ) : (
                  "请先选择国家/运营商"
                )}
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* 右栏：我的临时号码实时接码台 */}
        <Card className="flex min-h-0 flex-col overflow-hidden rounded-2xl border-orange-100/90 bg-white">
          <CardHeader className="flex shrink-0 flex-row items-center justify-between border-b border-slate-100 px-4 py-3">
            <div>
              <CardTitle className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <MessageSquareText className="h-4 w-4 text-primary" />
                2. 实时短信验证码工作台
              </CardTitle>
              <p className="mt-0.5 text-[11px] text-slate-500">
                等待中号码每 4 秒自动刷新短信；未收码随时可取消并秒退余额
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 rounded-lg text-xs"
              onClick={() => void loadActivations()}
              disabled={activationsLoading}
            >
              <RefreshCcw className={cn("mr-1 h-3.5 w-3.5", activationsLoading && "animate-spin")} />
              刷新
            </Button>
          </CardHeader>

          <CardContent className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
            {!isLoggedIn ? (
              <div className="rounded-xl border border-dashed border-slate-200 px-4 py-12 text-center text-xs text-slate-500">
                登录后可在此查看已购买的临时号码、实时接收短信验证码及一键取消退款。
              </div>
            ) : activations.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 px-4 py-12 text-center text-xs text-slate-500">
                暂无临时号码记录，在左侧选择应用与国家后点击「立即取号」即可开始接码。
              </div>
            ) : (
              activations.map((act) => {
                const badge = statusMeta(act);
                const canCancel =
                  !act.refunded &&
                  !act.latest_code &&
                  (!act.sms_messages || act.sms_messages.length === 0) &&
                  ["pending", "timeout"].includes(act.status);
                const canFinish =
                  (act.status === "received" || Boolean(act.latest_code)) &&
                  act.status !== "finished";

                return (
                  <div
                    key={act.id}
                    className="space-y-2 rounded-xl border border-slate-200/90 bg-slate-50/50 p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-slate-900">
                          {act.country_label || act.country} · {act.product_label || act.product_code}
                        </span>
                        <Badge variant="outline" className={cn("text-[10px]", badge.className)}>
                          {badge.label}
                        </Badge>
                      </div>
                      <span className="font-mono text-[11px] font-semibold text-slate-700">
                        ¥{Number(act.sell_price_cny).toFixed(2)}
                      </span>
                    </div>

                    {/* 号码大卡片 */}
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-orange-200/80 bg-white px-3 py-2">
                      <div className="min-w-0">
                        <div className="text-[10px] text-slate-400">临时手机号（点击复制）</div>
                        <button
                          type="button"
                          onClick={() => void copyText(act.phone, `已复制号码 ${act.phone}`)}
                          className="mt-0.5 flex items-center gap-1.5 font-mono text-base font-black tracking-wide text-slate-950 hover:text-primary"
                        >
                          <span>{act.phone}</span>
                          <Copy className="h-3.5 w-3.5 text-slate-400" />
                        </button>
                      </div>
                      {act.status === "pending" && !act.refunded ? (
                        <div className="shrink-0 text-right">
                          <div className="flex items-center justify-end gap-1 text-[11px] font-semibold text-orange-600">
                            <Clock3 className="h-3.5 w-3.5" />
                            {formatRemaining(act.expires_at, nowMs)}
                          </div>
                          <div className="text-[10px] text-slate-400">{act.operator}</div>
                        </div>
                      ) : null}
                    </div>

                    {/* 短信验证码展示区 */}
                    {act.latest_code || (act.sms_messages && act.sms_messages.length > 0) ? (
                      <div className="space-y-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5">
                        {act.latest_code ? (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-emerald-800">短信验证码</span>
                            <button
                              type="button"
                              onClick={() => void copyText(act.latest_code!, `已复制验证码 ${act.latest_code}`)}
                              className="inline-flex items-center gap-1 rounded-md bg-white px-2.5 py-1 font-mono text-sm font-black text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-50"
                            >
                              {act.latest_code}
                              <Copy className="h-3 w-3" />
                            </button>
                          </div>
                        ) : null}
                        {(act.sms_messages ?? []).map((sms, idx) => (
                          <div key={idx} className="rounded bg-white/90 px-2 py-1.5 text-[11px] text-slate-700">
                            {sms.sender ? <span className="mr-1 font-semibold text-slate-900">[{sms.sender}]</span> : null}
                            <span>{sms.text || sms.code}</span>
                          </div>
                        ))}
                      </div>
                    ) : act.refunded ? (
                      <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/60 px-2.5 py-1.5 text-[11px] text-emerald-800">
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                        <span>未收到短信，实付 ¥{Number(act.sell_price_cny).toFixed(2)} 已全额退回站内余额</span>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span>暂未收到短信，请在目标应用发送验证码后等待数秒...</span>
                      </div>
                    )}

                    {/* 操作按钮 */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <span className="font-mono text-[10px] text-slate-400">单号：{act.order_no}</span>
                      <div className="flex items-center gap-1.5">
                        {act.status === "pending" && !act.refunded ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 rounded-lg px-2.5 text-[11px]"
                            disabled={pollingId === act.id}
                            onClick={() => void pollActivation(act.id, false)}
                          >
                            {pollingId === act.id ? (
                              <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                            ) : (
                              <RefreshCcw className="mr-1 h-3 w-3" />
                            )}
                            立即查码
                          </Button>
                        ) : null}
                        {canCancel ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 rounded-lg border-rose-200 px-2.5 text-[11px] text-rose-600 hover:bg-rose-50"
                            disabled={actionId === act.id}
                            onClick={() => void handleCancel(act)}
                          >
                            {actionId === act.id ? (
                              <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                            ) : (
                              <RotateCcw className="mr-1 h-3 w-3" />
                            )}
                            取消并退余额
                          </Button>
                        ) : null}
                        {canFinish ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 rounded-lg border-emerald-200 px-2.5 text-[11px] text-emerald-700 hover:bg-emerald-50"
                            disabled={actionId === act.id}
                            onClick={() => void handleFinish(act)}
                          >
                            <CheckCircle2 className="mr-1 h-3 w-3" />
                            完成接码
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
