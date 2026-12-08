"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ClipboardCopy,
  Download,
  ExternalLink,
  Loader2,
  Mail,
  RefreshCw,
  Search,
  ShoppingCart,
  Sparkles,
  Wrench,
  Zap,
} from "lucide-react";
import { toast } from "sonner";

import { usePublicAuthProfile } from "@/components/auth/AuthProfileProvider";
import { PaymentMethodSelect } from "@/components/checkout/CheckoutPaymentMethodSelect";
import { ORDER_ENABLED_PAYMENT_METHODS, REQUIRED_AGREEMENT_TYPES } from "@/components/checkout/checkout-helpers";
import { Button } from "@/components/ui/button";
import { useSlidingIndicator } from "@/components/ui/use-sliding-indicator";
import { useDynamicScrollFade } from "@/hooks/use-dynamic-scroll-fade";
import { notifyAccountBalanceUpdated } from "@/lib/account/balance-events";
import { loadPublicRechargeChannels, peekPublicRechargeChannels } from "@/lib/catalog/public-recharge-channels";
import { fetchCurrentLegalDocuments, type CachedLegalDocument } from "@/lib/legal/client-legal-cache";
import type { PaymentChannel, PaymentSubmitForm } from "@/lib/payments/channel-types";
import { getPaymentMethodOption, type PaymentMethodCode } from "@/lib/payments/payment-methods";
import { submitPaymentForm } from "@/lib/payments/submit-payment-form.mjs";
import {
  FIVEMAIL_CATEGORIES,
  matchesFivemailSearch,
  type FivemailServiceCategory,
} from "@/lib/providers/fivemail/catalog-seed";
import { FIVEMAIL_ALLOWED_SEPARATORS } from "@/lib/providers/fivemail/pricing.mjs";
import { cn } from "@/lib/utils";
import glass from "@/components/account/AccountGlass.module.css";

export type ApiOtpCatalogItem = {
  code: string;
  name: string;
  category: string;
  badge: string;
  description: string;
  abbr: string;
  color: string;
  aliases: string[];
  sellPriceUsd: number;
  sellPriceCny: number;
  exchangeRate: number;
  stock: number;
  isHot: boolean;
  productId: string | null;
  skuId: string | null;
};

type ApiOtpLatestMail = {
  subject: string;
  from: string;
  snippet: string;
  verifyUrl: string | null;
  date: number | null;
};

type ApiOtpMailbox = {
  id: string;
  seqNo: number;
  serviceCode: string;
  serviceName: string;
  email: string;
  proxyUrl: string;
  publicToken: string;
  otpCode: string | null;
  otpStatus: string;
  fetchCount: number;
  receivedAt: string | null;
  isInboxMailbox?: boolean;
  latestMail?: ApiOtpLatestMail | null;
};

type ApiOtpOrderGroup = {
  orderId: string;
  orderNo: string;
  serviceName: string;
  serviceCode: string;
  separator: string;
  totalAmount: number;
  customerEmail: string;
  createdAt: string;
  mailboxes: ApiOtpMailbox[];
};

const QUICK_QUANTITIES = [1, 5, 10, 20, 50, 100] as const;

const PREVIEW_SAMPLE_EMAILS = [
  "alex.chen8025@gmail.com",
  "mira.lin4855@gmail.com",
  "david.wu7730@gmail.com",
];

function formatDateTime(value: string) {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleString("zh-CN", { hour12: false });
  } catch {
    return value;
  }
}

async function copyTextSafe(text: string, okMsg: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(okMsg);
  } catch {
    toast.error("复制失败，请手动复制");
  }
}

function downloadTxtFile(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function ApiOtpWorkspaceClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, balance } = usePublicAuthProfile();

  const initialTab = searchParams.get("tab") === "workbench" ? "workbench" : "buy";
  const initialOrderParam = searchParams.get("order") ?? "";

  const [activeTab, setActiveTab] = useState<"buy" | "workbench">(initialTab);
  const [pendingImportOrderNo, setPendingImportOrderNo] = useState<string>(
    initialTab === "workbench" && initialOrderParam ? initialOrderParam : ""
  );
  const [pendingImportState, setPendingImportState] = useState<"idle" | "waiting" | "failed">(
    initialTab === "workbench" && initialOrderParam ? "waiting" : "idle"
  );
  const [pendingImportError, setPendingImportError] = useState("");
  const [catalog, setCatalog] = useState<ApiOtpCatalogItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogSource, setCatalogSource] = useState<"database" | "seed_preview">("seed_preview");
  const [autoPurchaseReady, setAutoPurchaseReady] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [category, setCategory] = useState<"all" | FivemailServiceCategory>("all");
  const [selectedCode, setSelectedCode] = useState("g_api_claude");
  const [quantity, setQuantity] = useState(10);
  const [separator, setSeparator] = useState<"----" | ":" | "|" | ",">("----");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodCode>("balance");
  const [paymentChannels, setPaymentChannels] = useState<PaymentChannel[]>(() => peekPublicRechargeChannels() ?? []);
  const [paymentDropdownOpen, setPaymentDropdownOpen] = useState(false);
  const paymentDropdownRef = useRef<HTMLDivElement>(null);
  const userPickedPaymentRef = useRef(false);
  const [contactEmail, setContactEmail] = useState("");
  const [legalDocuments, setLegalDocuments] = useState<CachedLegalDocument[]>([]);
  const [agreedToTerms, setAgreedToTerms] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Workbench / Order Query state
  const [orders, setOrders] = useState<ApiOtpOrderGroup[]>([]);
  const [ordersTotals, setOrdersTotals] = useState({ orders: 0, mailboxes: 0, done: 0, pending: 0 });
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersUnauthorized, setOrdersUnauthorized] = useState(false);
  const [orderSearch, setOrderSearch] = useState("");
  const [orderStatusFilter, setOrderStatusFilter] = useState<"all" | "pending" | "done">("all");
  const [selectedOrderNo, setSelectedOrderNo] = useState(initialOrderParam);
  const [pollingOrderNo, setPollingOrderNo] = useState<string | null>(null);
  const [pollingMailboxId, setPollingMailboxId] = useState<string | null>(null);
  const pollLoopRef = useRef<number | null>(null);

  useEffect(() => {
    if (user?.email && !contactEmail) {
      setContactEmail(user.email);
    }
  }, [contactEmail, user?.email]);

  useEffect(() => {
    let active = true;
    void fetchCurrentLegalDocuments()
      .then((docs) => {
        if (active && Array.isArray(docs)) setLegalDocuments(docs);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const loadChannels = () =>
      void loadPublicRechargeChannels()
        .then((channels) => {
          if (active) setPaymentChannels(channels);
        })
        .catch(() => {
          if (active) setPaymentChannels([]);
        });
    loadChannels();
    const revalidate = () => {
      if (document.visibilityState === "visible") loadChannels();
    };
    window.addEventListener("focus", revalidate);
    document.addEventListener("visibilitychange", revalidate);
    return () => {
      active = false;
      window.removeEventListener("focus", revalidate);
      document.removeEventListener("visibilitychange", revalidate);
    };
  }, []);

  useEffect(() => {
    if (!paymentDropdownOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (paymentDropdownRef.current && !paymentDropdownRef.current.contains(event.target as Node)) {
        setPaymentDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [paymentDropdownOpen]);

  useEffect(() => {
    if (userPickedPaymentRef.current) return;
    if (!user && paymentMethod === "balance") {
      const firstOnline = (["alipay", "wechat_pay", "usdt_bep20", "usdt_trc20"] as PaymentMethodCode[]).find((code) => {
        const option = getPaymentMethodOption(code);
        return Boolean(
          option &&
            ORDER_ENABLED_PAYMENT_METHODS.has(code) &&
            paymentChannels.some((ch) => option.channelCodes.includes(ch.code) && ch.enabled)
        );
      });
      setPaymentMethod(firstOnline ?? "alipay");
    }
  }, [paymentChannels, paymentMethod, user]);

  // Load catalog
  useEffect(() => {
    let active = true;
    void (async () => {
      setCatalogLoading(true);
      try {
        const res = await fetch("/api/api-otp/catalog", { cache: "no-store" });
        const payload = (await res.json().catch(() => null)) as {
          source?: "database" | "seed_preview";
          autoPurchaseReady?: boolean;
          items?: ApiOtpCatalogItem[];
        } | null;
        if (!active || !res.ok || !payload || !Array.isArray(payload.items)) return;
        setCatalog(payload.items);
        setCatalogSource(payload.source === "database" ? "database" : "seed_preview");
        setAutoPurchaseReady(Boolean(payload.autoPurchaseReady));
        if (payload.items.length > 0 && !payload.items.some((i) => i.code === selectedCode)) {
          setSelectedCode(payload.items[0].code);
        }
      } finally {
        if (active) setCatalogLoading(false);
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadOrders = useCallback(
    async (options: { silent?: boolean } = {}) => {
      if (!options.silent) setOrdersLoading(true);
      try {
        const params = new URLSearchParams();
        if (orderSearch.trim()) params.set("q", orderSearch.trim());
        if (orderStatusFilter !== "all") params.set("status", orderStatusFilter);
        const res = await fetch(`/api/api-otp/orders?${params.toString()}`, { cache: "no-store" });
        if (res.status === 401) {
          setOrdersUnauthorized(true);
          setOrders([]);
          setOrdersTotals({ orders: 0, mailboxes: 0, done: 0, pending: 0 });
          return;
        }
        const payload = (await res.json().catch(() => null)) as {
          orders?: ApiOtpOrderGroup[];
          totals?: { orders: number; mailboxes: number; done: number; pending: number };
        } | null;
        if (!res.ok) return;
        setOrdersUnauthorized(false);
        const list = payload?.orders ?? [];
        setOrders(list);
        if (payload?.totals) setOrdersTotals(payload.totals);
        setSelectedOrderNo((current) => {
          if (current && list.some((o) => o.orderNo === current)) return current;
          return list[0]?.orderNo ?? "";
        });
      } finally {
        if (!options.silent) setOrdersLoading(false);
      }
    },
    [orderSearch, orderStatusFilter]
  );

  useEffect(() => {
    const tabParam = searchParams.get("tab");
    const orderParam = (searchParams.get("order") ?? "").trim();
    if (tabParam === "workbench") {
      setActiveTab("workbench");
      if (orderParam) {
        setSelectedOrderNo(orderParam);
        setPendingImportOrderNo(orderParam);
        setPendingImportState("waiting");
        setPendingImportError("");
      }
    }
  }, [searchParams]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  useEffect(() => {
    if (!pendingImportOrderNo) return;
    const matched = orders.find((o) => o.orderNo === pendingImportOrderNo);
    if (matched) {
      setSelectedOrderNo(matched.orderNo);
      setPendingImportOrderNo("");
      setPendingImportState("idle");
      setPendingImportError("");
      toast.success(`已自动导入订单 ${matched.orderNo} 的 ${matched.mailboxes.length} 个原生 Gmail，可直接取码`);
      return;
    }

    let cancelled = false;
    let attempts = 0;
    const maxAttempts = 15;
    let timerId: number | null = null;

    const tick = async () => {
      if (cancelled) return;
      attempts += 1;
      await loadOrders({ silent: true });
      if (cancelled) return;

      // Also check order delivery status so genuine delivery failure shows immediately instead of spinning
      try {
        const res = await fetch(`/api/orders/${encodeURIComponent(pendingImportOrderNo)}`, {
          cache: "no-store",
        });
        if (res.ok && !cancelled) {
          const payload = (await res.json().catch(() => null)) as {
            order?: {
              status?: string;
              order_items?: Array<{ delivery_status?: string }>;
            };
          } | null;
          const itemDelivery = String(payload?.order?.order_items?.[0]?.delivery_status ?? "").toLowerCase();
          const ordStatus = String(payload?.order?.status ?? "").toLowerCase();
          if (itemDelivery === "failed" || ordStatus === "failed") {
            setPendingImportState("failed");
            setPendingImportError("自动分配邮箱暂时失败，请稍后刷新或携带订单号联系在线客服处理。");
            return;
          }
        }
      } catch {
        // Ignore transient network errors while polling
      }

      if (cancelled) return;
      if (attempts >= maxAttempts) {
        setPendingImportState("failed");
        setPendingImportError("发货内容同步耗时较长，请点击「刷新订单」或前往「订单查询」查看进度。");
        return;
      }
      timerId = window.setTimeout(() => {
        void tick();
      }, 1500);
    };

    timerId = window.setTimeout(() => {
      void tick();
    }, 900);

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [loadOrders, orders, pendingImportOrderNo]);

  useEffect(() => {
    return () => {
      if (pollLoopRef.current !== null) window.clearTimeout(pollLoopRef.current);
    };
  }, []);

  const filteredCatalog = useMemo(() => {
    return catalog.filter((item) => {
      if (category !== "all" && item.category !== category) return false;
      return matchesFivemailSearch(item, searchQuery);
    });
  }, [catalog, category, searchQuery]);

  const selectedService = useMemo(() => {
    return (
      catalog.find((item) => item.code === selectedCode) ??
      filteredCatalog[0] ??
      catalog[0] ??
      null
    );
  }, [catalog, filteredCatalog, selectedCode]);

  const estimatedTotalNum = useMemo(() => {
    if (!selectedService) return 0;
    return Number((selectedService.sellPriceCny * quantity).toFixed(2));
  }, [quantity, selectedService]);

  const estimatedTotalCny = useMemo(() => estimatedTotalNum.toFixed(2), [estimatedTotalNum]);

  const availableBalance = useMemo(() => {
    if (!user) return null;
    const numeric = Number(balance ?? 0);
    return Number.isFinite(numeric) ? numeric : 0;
  }, [balance, user]);

  const balanceInsufficient = useMemo(() => {
    if (availableBalance === null) return false;
    return availableBalance + 1e-6 < estimatedTotalNum;
  }, [availableBalance, estimatedTotalNum]);

  const {
    containerRef: tabSwitcherRef,
    setItemRef: setTabItemRef,
    indicator: tabIndicator,
  } = useSlidingIndicator<"buy" | "workbench">(activeTab, [ordersTotals.pending]);

  const selectedOrder = useMemo(() => {
    return orders.find((o) => o.orderNo === selectedOrderNo) ?? orders[0] ?? null;
  }, [orders, selectedOrderNo]);

  const catalogListFade = useDynamicScrollFade<HTMLDivElement>([
    activeTab,
    filteredCatalog.length,
    catalogLoading,
  ]);
  const workbenchFormFade = useDynamicScrollFade<HTMLDivElement>([
    activeTab,
    selectedService?.code,
    paymentDropdownOpen,
    quantity,
    separator,
  ]);
  const orderListFade = useDynamicScrollFade<HTMLDivElement>([
    activeTab,
    orders.length,
    ordersLoading,
  ]);
  const orderTableFade = useDynamicScrollFade<HTMLDivElement>([
    activeTab,
    selectedOrder?.orderNo,
    selectedOrder?.mailboxes.length,
  ]);

  async function handleCheckoutSubmit() {
    if (!selectedService) return;
    if (!user) {
      toast.info("请先登录后再下单购买 API 接码邮箱");
      router.push(`/login?redirect=${encodeURIComponent("/api-otp")}`);
      return;
    }
    const emailValue = (contactEmail || user.email || "").trim();
    if (!emailValue || !emailValue.includes("@")) {
      toast.error("请先填写有效的联系与查单邮箱");
      return;
    }
    if (!selectedService.productId || !selectedService.skuId) {
      toast.info("5mail 上游目录尚未完成初始化同步，请先配置 FIVEMAIL_API_KEY 并执行同步");
      return;
    }
    if (!agreedToTerms) {
      toast.error("请先勾选同意用户协议、退款政策与交付规则后再下单");
      return;
    }

    setSubmitting(true);
    try {
      let currentDocs = legalDocuments;
      if (
        !REQUIRED_AGREEMENT_TYPES.every((type) =>
          currentDocs.some((doc) => doc.document_type === type)
        )
      ) {
        currentDocs = await fetchCurrentLegalDocuments(true).catch(() => []);
        if (currentDocs.length > 0) setLegalDocuments(currentDocs);
      }

      const requiredAgreementDocs = REQUIRED_AGREEMENT_TYPES.map((type) =>
        currentDocs.find((doc) => doc.document_type === type)
      );
      if (!requiredAgreementDocs.every(Boolean)) {
        throw new Error("订单协议加载失败，请刷新页面后重试");
      }

      const agreementPayload = requiredAgreementDocs
        .filter((doc): doc is CachedLegalDocument => Boolean(doc))
        .map((doc) => ({
          document_type: doc.document_type,
          document_version_id: doc.id,
          content_hash: doc.content_hash,
        }));

      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          product_id: selectedService.productId,
          sku_id: selectedService.skuId,
          quantity,
          contact_email: emailValue,
          customer_email: emailValue,
          customer_note: `分隔符: ${separator}`,
          payment_method: paymentMethod,
          agreement_version_ids: agreementPayload,
          agreements: agreementPayload,
          client_request_id:
            typeof crypto !== "undefined" && crypto.randomUUID
              ? crypto.randomUUID()
              : `apiotp_${Date.now()}_${Math.random().toString(16).slice(2)}`,
        }),
      });

      const payload = (await res.json().catch(() => null)) as {
        order?: { order_no?: string; payment_status?: string };
        paymentSession?: {
          paymentType?: string;
          paymentUrl?: string | null;
          submitForm?: PaymentSubmitForm | null;
        } | null;
        error?: string;
      } | null;

      if (!res.ok || !payload?.order?.order_no) {
        throw new Error(payload?.error || "下单失败，请稍后重试");
      }

      const orderNo = payload.order.order_no;
      if (paymentMethod === "balance" || payload.order.payment_status === "paid") {
        notifyAccountBalanceUpdated();
        toast.success("支付成功！正在自动跳转批量接码工作台并导入发货内容...");
        setSelectedOrderNo(orderNo);
        setPendingImportOrderNo(orderNo);
        setPendingImportState("waiting");
        setPendingImportError("");
        setActiveTab("workbench");
        router.replace(`/api-otp?tab=workbench&order=${encodeURIComponent(orderNo)}`);
        void loadOrders({ silent: true });
      } else if (payload.paymentSession?.submitForm && submitPaymentForm(payload.paymentSession.submitForm)) {
        return;
      } else if (
        payload.paymentSession?.paymentType === "redirect" &&
        payload.paymentSession.paymentUrl
      ) {
        window.location.assign(payload.paymentSession.paymentUrl);
      } else {
        router.push(`/payment?order=${encodeURIComponent(orderNo)}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "下单失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePollOrder(orderNo: string, mailboxId?: string) {
    if (mailboxId) setPollingMailboxId(mailboxId);
    else setPollingOrderNo(orderNo);

    try {
      const res = await fetch(`/api/api-otp/orders/${encodeURIComponent(orderNo)}/poll`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mailboxId ? { mailboxId } : {}),
      });
      const payload = (await res.json().catch(() => null)) as {
        ok?: boolean;
        polled?: number;
        newlyReceived?: number;
        mailSummaries?: Record<string, ApiOtpLatestMail>;
        error?: string;
      } | null;

      if (!res.ok) {
        throw new Error(payload?.error || "取码失败，请稍后重试");
      }

      await loadOrders({ silent: true });
      if (payload?.mailSummaries && Object.keys(payload.mailSummaries).length > 0) {
        const summaries = payload.mailSummaries;
        setOrders((prev) =>
          prev.map((ord) =>
            ord.orderNo !== orderNo
              ? ord
              : {
                  ...ord,
                  mailboxes: ord.mailboxes.map((mb) =>
                    summaries[mb.id] ? { ...mb, latestMail: summaries[mb.id] } : mb
                  ),
                }
          )
        );
      }
      if ((payload?.newlyReceived ?? 0) > 0) {
        toast.success(`成功提取 ${payload?.newlyReceived} 条新验证码！`);
      } else if (mailboxId && payload?.mailSummaries?.[mailboxId]) {
        toast.success("已刷新最新邮件内容");
      } else {
        toast.info("暂未收到新验证码，发送邮件后等待 3 秒再次点击即可");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "取码失败，请稍后重试");
    } finally {
      setPollingOrderNo(null);
      setPollingMailboxId(null);
    }
  }

  function handleSendOrderToBatchTool(order: ApiOtpOrderGroup) {
    const lines = order.mailboxes
      .map((m) => `${m.email}${order.separator || "----"}${m.proxyUrl}`)
      .join("\n");
    try {
      window.sessionStorage.setItem("jianlian_api_otp_tool_import", lines);
    } catch {
      // Ignore storage failures
    }
    router.push("/tools?tool=api-otp");
  }

  function formatOrderLines(order: ApiOtpOrderGroup, mode: "email_api" | "email_otp") {
    const sep = order.separator || "----";
    if (mode === "email_api") {
      return order.mailboxes.map((m) => `${m.email}${sep}${m.proxyUrl}`).join("\n");
    }
    return order.mailboxes
      .filter((m) => Boolean(m.otpCode))
      .map((m) => `${m.email}${sep}${m.otpCode}`)
      .join("\n");
  }

  const dualTabSegment = (
    <div
      ref={tabSwitcherRef}
      role="tablist"
      aria-label="API 接码工作区切换"
      data-testid="api-otp-tab-switcher"
      className="relative inline-flex shrink-0 items-center rounded-2xl border border-orange-200/80 bg-[#f6ece2]/90 p-1 shadow-inner"
    >
      {tabIndicator.visible ? (
        <span
          aria-hidden="true"
          data-testid="api-otp-tab-indicator"
          className={cn(
            "pointer-events-none absolute top-1 bottom-1 rounded-xl border border-[#f2d6bc]/90 bg-gradient-to-b from-white via-[#fffdfa] to-[#fff7f0] shadow-[0_3px_10px_-3px_rgba(161,92,42,0.18),inset_0_1px_0_#fff]",
            tabIndicator.animated &&
              "transition-[left,width,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
          )}
          style={{
            left: `${tabIndicator.left}px`,
            width: `${tabIndicator.width}px`,
          }}
        />
      ) : null}
      <button
        ref={setTabItemRef("buy")}
        type="button"
        role="tab"
        aria-selected={activeTab === "buy"}
        data-testid="api-otp-tab-buy"
        onClick={() => setActiveTab("buy")}
        className={cn(
          "relative z-10 inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-bold transition-colors duration-200 sm:text-[13px]",
          activeTab === "buy" ? "text-slate-950" : "text-slate-600 hover:text-slate-900"
        )}
      >
        <ShoppingCart
          className={cn(
            "h-3.5 w-3.5 transition-colors duration-200",
            activeTab === "buy" ? "text-primary" : "text-slate-500"
          )}
        />
        选购 API 邮箱
      </button>
      <button
        ref={setTabItemRef("workbench")}
        type="button"
        role="tab"
        aria-selected={activeTab === "workbench"}
        data-testid="api-otp-tab-workbench"
        onClick={() => {
          setActiveTab("workbench");
          void loadOrders({ silent: true });
        }}
        className={cn(
          "relative z-10 inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-bold transition-colors duration-200 sm:text-[13px]",
          activeTab === "workbench" ? "text-slate-950" : "text-slate-600 hover:text-slate-900"
        )}
      >
        <Zap
          className={cn(
            "h-3.5 w-3.5 transition-colors duration-200",
            activeTab === "workbench" ? "text-primary" : "text-slate-500"
          )}
        />
        批量接码工作台
        {ordersTotals.pending > 0 ? (
          <span className="rounded-full bg-orange-100 px-1.5 py-0.2 text-[10px] font-extrabold text-[#c2410c]">
            {ordersTotals.pending}
          </span>
        ) : null}
      </button>
    </div>
  );

  return (
    <div
      data-testid="api-otp-workspace"
      className="flex min-h-0 w-full flex-1 flex-col gap-3.5"
    >
      {/* 共享稳定顶栏：两个 Tab 严格保持统一高度，切换滑块时顶栏零跳动 */}
      <section
        data-testid="api-otp-unified-header"
        className={cn(
          glass.surface,
          "flex shrink-0 flex-col justify-center rounded-2xl px-4 py-3.5 sm:px-5 lg:min-h-[82px]"
        )}
      >
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
          {activeTab === "buy" ? (
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  data-testid="api-otp-live-count-badge"
                  className="inline-flex items-center gap-1 rounded-full border border-orange-200/90 bg-orange-50 px-2.5 py-0.5 text-[11px] font-bold text-[#c2410c]"
                >
                  <Zap className="h-3 w-3" />
                  {catalog.length > 0 ? `${catalog.length} 项原生 Gmail 接码` : "实时原生 Gmail 接码"}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200/90 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                  自动并发出号 · 秒级直达
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-sky-200/90 bg-sky-50 px-2.5 py-0.5 text-[11px] font-bold text-sky-700">
                  发货格式：邮箱----API（独立安全中转）
                </span>
                <Link
                  href="/api-docs#api-otp-proxy"
                  className="inline-flex items-center gap-1 rounded-full border border-slate-200/90 bg-white/85 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 transition hover:border-orange-200 hover:bg-orange-50/70 hover:text-primary"
                >
                  <BookOpen className="h-3 w-3" />
                  API 文档
                </Link>
              </div>
              <div className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h1 className="text-xl font-black tracking-tight text-slate-950 sm:text-2xl">
                  API 邮箱接码专区
                </h1>
                <p className="text-xs text-slate-600 sm:text-[13px]">
                  支持多平台快速检索，支付后服务端并发分配原生 Gmail 与简联独立安全中转链接。
                </p>
              </div>
            </div>
          ) : (
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-full border border-sky-200/90 bg-sky-50 px-2.5 py-0.5 text-[11px] font-bold text-sky-700">
                  独立于普通商城订单
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200/90 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                  已出码 {ordersTotals.done} / {ordersTotals.mailboxes}
                </span>
                {ordersTotals.pending > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-orange-200/90 bg-orange-50 px-2.5 py-0.5 text-[11px] font-bold text-[#c2410c]">
                    待取码 {ordersTotals.pending} 个
                  </span>
                ) : null}
                <Link
                  href="/api-docs#api-otp-proxy"
                  className="inline-flex items-center gap-1 rounded-full border border-slate-200/90 bg-white/85 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 transition hover:border-orange-200 hover:bg-orange-50/70 hover:text-primary"
                >
                  <BookOpen className="h-3 w-3" />
                  API 文档
                </Link>
              </div>
              <div className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h1 className="text-xl font-black tracking-tight text-slate-950 sm:text-2xl">
                  API 接码专属订单查询
                </h1>
                <p className="text-xs text-slate-600 sm:text-[13px]">
                  支持按订单号 / 查单邮箱 / Gmail / 验证码精准检索，并在订单内一键并发取码与导出。
                </p>
              </div>
            </div>
          )}
          {dualTabSegment}
        </div>
      </section>

      {activeTab === "buy" ? (
        <>
          {/* 主工作区：严格左右等高且上下高度与账号充值页保持一致 */}
          <div className="grid min-h-0 flex-1 grid-cols-1 items-stretch gap-3.5 md:overflow-hidden lg:grid-cols-[minmax(0,1.42fr)_minmax(360px,1fr)]">
            {/* 左栏：搜索 + 5 分类胶囊 + 清爽单列平台列表 */}
            <section
              className={cn(
                glass.surface,
                "flex min-h-[420px] flex-col gap-2.5 rounded-2xl p-3.5 sm:p-4 md:h-full md:min-h-0"
              )}
            >
              <div className="flex items-center gap-2">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    data-testid="api-otp-search-input"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="搜索商品、平台或规格"
                    className="h-10 w-full rounded-xl border border-orange-200/80 bg-white/90 pl-9 pr-3 text-xs text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-primary focus:ring-2 focus:ring-primary/20 sm:text-sm"
                  />
                </div>
                <span className="shrink-0 rounded-full border border-orange-200/90 bg-orange-50 px-3 py-1.5 text-xs font-bold text-[#c2410c]">
                  共 {filteredCatalog.length} 项
                </span>
              </div>

              {/* 精简 5 个分类胶囊（已删「万能通用 / 成品号」） */}
              <div data-testid="api-otp-category-pills" className="flex flex-wrap gap-1.5">
                {FIVEMAIL_CATEGORIES.map((cat) => {
                  const active = category === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategory(cat.id)}
                      className={cn(
                        "rounded-full border px-3 py-1 text-xs font-semibold transition-all",
                        active
                          ? "border-primary bg-gradient-to-r from-[#df7334] to-[#ea580c] text-white shadow-xs"
                          : "border-orange-100/90 bg-white/80 text-slate-600 hover:border-orange-300 hover:text-primary"
                      )}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>

              {/* 单列平台列表（动态顶底渐隐遮罩：未滚动无顶部遮罩，滚到底部退出底部遮罩） */}
              <div
                ref={catalogListFade.ref}
                {...catalogListFade.scrollFadeProps}
                className="sidebar-scroll detail-scroll-fade min-h-0 flex-1 space-y-2 overflow-y-auto pr-1"
              >
                {catalogLoading ? (
                  <div className="flex h-40 items-center justify-center gap-2 text-sm text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin text-primary" />
                    正在加载接码项目...
                  </div>
                ) : filteredCatalog.length === 0 ? (
                  <div className="flex h-40 flex-col items-center justify-center gap-1.5 text-center text-sm text-slate-500">
                    <p className="font-semibold text-slate-700">未找到匹配「{searchQuery}」的接码项目</p>
                    <p className="text-xs text-slate-400">可尝试搜索「万能」或「AnyMail」使用全平台通用通道</p>
                  </div>
                ) : (
                  filteredCatalog.map((item) => {
                    const isSelected = selectedService?.code === item.code;
                    return (
                      <button
                        key={item.code}
                        type="button"
                        data-testid={`api-otp-service-${item.code}`}
                        onClick={() => setSelectedCode(item.code)}
                        className={cn(
                          "flex w-full items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition-all",
                          isSelected
                            ? "border-primary bg-gradient-to-r from-orange-50/95 via-amber-50/55 to-white shadow-[0_8px_22px_-14px_rgba(223,115,52,0.55)] ring-1 ring-primary/30"
                            : "border-white/85 bg-white/75 hover:border-orange-200 hover:bg-white/95"
                        )}
                      >
                        <span
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-black text-white shadow-xs"
                          style={{ background: item.color }}
                        >
                          {item.abbr}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-bold text-slate-900">{item.name}</span>
                            <span className="shrink-0 rounded-full border border-orange-100 bg-orange-50/90 px-2 py-0.2 text-[10px] font-semibold text-[#c2410c]">
                              {item.badge}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-[11.5px] text-slate-500">{item.description}</p>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="font-mono text-[15px] font-extrabold text-[#c85e22]">
                            ¥{item.sellPriceCny.toFixed(2)}
                          </div>
                          <div className="text-[10.5px] font-semibold text-emerald-600">
                            {item.stock > 0 ? "库存充足" : "补货中"}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </section>

            {/* 右栏：等高重构极速下单工作台（层次清晰轻玻璃卡片 + 动态顶底渐隐遮罩） */}
            <section
              data-testid="api-otp-order-workbench"
              className={cn(
                glass.surface,
                "flex flex-col justify-between gap-2.5 rounded-2xl p-3.5 sm:p-4 lg:h-full lg:min-h-0"
              )}
            >
              {selectedService ? (
                <>
                  {/* 顶部选中项目信息卡 */}
                  <div className="flex shrink-0 items-center gap-3 rounded-2xl border border-orange-200/65 bg-gradient-to-r from-orange-50/85 via-white/95 to-amber-50/55 px-3.5 py-2.5 shadow-2xs">
                    <span
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xs font-black text-white shadow-sm"
                      style={{ background: selectedService.color }}
                    >
                      {selectedService.abbr}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[15px] font-extrabold text-slate-950">
                          {selectedService.name}
                        </span>
                        <span className="shrink-0 rounded-full border border-emerald-200/90 bg-emerald-50 px-2 py-0.2 text-[10px] font-bold text-emerald-700">
                          自动发货
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-slate-500">
                        代码 <code className="font-mono font-semibold text-slate-700">{selectedService.code}</code> · 原生 @gmail.com
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-mono text-base font-black leading-none text-[#c85e22]">
                        ¥{selectedService.sellPriceCny.toFixed(2)}
                      </div>
                      <div className="mt-1 text-[10px] font-medium text-slate-400">单价 / 个</div>
                    </div>
                  </div>

                  {/* 中部可滚动参数区：挂载动态顶底渐隐遮罩（未滚无顶罩，下拉展开及滚动带细腻动画） */}
                  <div
                    ref={workbenchFormFade.ref}
                    {...workbenchFormFade.scrollFadeProps}
                    data-testid="api-otp-workbench-scroll"
                    className="sidebar-scroll detail-scroll-fade min-h-0 flex-1 space-y-2.5 overflow-y-auto px-0.5 py-0.5"
                  >
                    {/* 卡片 1：批量选购数量 & 分隔符 */}
                    <div className="rounded-2xl border border-orange-100/90 bg-white/80 p-3 shadow-2xs">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-800">选购数量与交付格式</span>
                      </div>
                      <div className="grid grid-cols-6 gap-1.5">
                        {QUICK_QUANTITIES.map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => setQuantity(q)}
                            className={cn(
                              "rounded-xl border py-1.5 text-center text-xs font-bold transition-all",
                              quantity === q
                                ? "border-primary bg-gradient-to-r from-[#df7334] to-[#ea580c] text-white shadow-xs"
                                : "border-orange-100/90 bg-[#fffaf6] text-slate-700 hover:border-orange-300 hover:bg-white"
                            )}
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-orange-100/70 pt-2.5">
                        <div className="flex items-center gap-1.5 text-xs text-slate-500">
                          <span className="font-medium">自定义</span>
                          <div className="inline-flex items-center overflow-hidden rounded-xl border border-[#ead9cc] bg-[#fffaf6]">
                            <button
                              type="button"
                              onClick={() => setQuantity((v) => Math.max(1, v - 1))}
                              className="flex h-7 w-7 items-center justify-center text-sm font-bold text-slate-700 transition hover:bg-orange-50"
                            >
                              −
                            </button>
                            <input
                              type="number"
                              min={1}
                              max={200}
                              value={quantity}
                              onChange={(e) =>
                                setQuantity(Math.max(1, Math.min(200, Number(e.target.value) || 1)))
                              }
                              className="h-7 w-12 border-x border-[#ead9cc]/80 bg-white text-center font-mono text-xs font-bold text-slate-900 outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => setQuantity((v) => Math.min(200, v + 1))}
                              className="flex h-7 w-7 items-center justify-center text-sm font-bold text-slate-700 transition hover:bg-orange-50"
                            >
                              +
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 text-xs text-slate-500">
                          <span className="font-medium">分隔符</span>
                          <div className="inline-flex items-center gap-1 rounded-xl border border-[#ead9cc]/80 bg-[#fffaf6] p-0.5">
                            {FIVEMAIL_ALLOWED_SEPARATORS.map((sep) => (
                              <button
                                key={sep}
                                type="button"
                                onClick={() => setSeparator(sep)}
                                className={cn(
                                  "rounded-lg px-2 py-0.5 font-mono text-[11px] font-bold transition",
                                  separator === sep
                                    ? "bg-white text-primary shadow-2xs ring-1 ring-orange-200/80"
                                    : "text-slate-500 hover:text-slate-800"
                                )}
                              >
                                {sep}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* 卡片 2：精炼深色终端发货格式预览（紧凑 2 行样本，释放下拉空间） */}
                    <div className="overflow-hidden rounded-2xl border border-slate-800/90 bg-[#0f172a] shadow-inner">
                      <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/90 px-3 py-1.5 text-[10.5px]">
                        <span className="font-semibold text-slate-300">
                          发货格式预览 · <code className="font-mono text-orange-300">邮箱{separator}API</code>
                        </span>
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                          独立安全中转
                        </span>
                      </div>
                      <div className="overflow-x-auto px-3 py-2 font-mono text-[11px] leading-[1.55] text-slate-200">
                        {PREVIEW_SAMPLE_EMAILS.slice(0, Math.min(2, quantity)).map((mail, idx) => (
                          <div key={mail} className="whitespace-nowrap">
                            <span className="text-sky-300">{mail}</span>
                            <span className="text-orange-400">{separator}</span>
                            <span className="text-emerald-300">
                              https://www.jianlian.shop/api/otp/k_{selectedService.code.slice(0, 3)}
                              {idx + 1}9f2a8c
                            </span>
                          </div>
                        ))}
                        <div className="mt-1 text-[10px] text-slate-400">
                          # 支付后并发生成完整 {quantity} 行，单号永久留存并支持工作台一键批量取码
                        </div>
                      </div>
                    </div>

                    {/* 卡片 3：支付方式（保持官方下单页 PaymentMethodSelect 不变）与接收邮箱 */}
                    <div className="space-y-2.5 rounded-2xl border border-orange-100/90 bg-white/80 p-3 shadow-2xs">
                      <div className="space-y-1.5">
                        <div className="text-xs font-bold text-slate-800">支付方式</div>
                        <PaymentMethodSelect
                          open={paymentDropdownOpen}
                          rootRef={paymentDropdownRef}
                          selected={paymentMethod}
                          onOpenChange={setPaymentDropdownOpen}
                          onSelect={(method) => {
                            userPickedPaymentRef.current = true;
                            setPaymentMethod(method);
                          }}
                          channels={paymentChannels}
                          rechargeHref="/products/account-recharge?returnTo=%2Fapi-otp"
                          isGuestUser={!user}
                          availableBalance={availableBalance}
                          balanceInsufficient={balanceInsufficient}
                          disabled={submitting}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-slate-600">收货与查单邮箱</label>
                        <div className="relative">
                          <Mail className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                          <input
                            type="email"
                            value={contactEmail}
                            onChange={(e) => setContactEmail(e.target.value)}
                            placeholder="接收发货邮件的联系邮箱"
                            className="h-9 w-full rounded-xl border border-[#ead9cc] bg-[#fffaf6] pl-8 pr-3 text-xs text-slate-900 outline-none transition focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/15"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 底部固定区：预计应付 + 下单双按钮 + 3 项实时状态指标（自然对齐左栏底边） */}
                  <div className="shrink-0 space-y-2 border-t border-orange-100/80 pt-2.5">
                    <div className="flex items-center justify-between rounded-xl border border-orange-200/75 bg-gradient-to-r from-[#fdf7f0] to-[#fffaf5] px-3.5 py-2">
                      <div>
                        <div className="text-xs font-bold text-slate-700">预计应付（{quantity} 个）</div>
                        <div className="text-[10.5px] text-slate-400">
                          {selectedService.name} · 实时在库自动发货
                        </div>
                      </div>
                      <span className="font-mono text-2xl font-black tracking-tight text-[#c85e22]">
                        ¥{estimatedTotalCny}
                      </span>
                    </div>

                    <div className="flex gap-2">
                      <Button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleCheckoutSubmit()}
                        className="h-10 flex-[1.55] rounded-xl bg-gradient-to-r from-[#df7334] to-[#ea580c] text-xs font-extrabold text-white shadow-sm shadow-orange-500/15 hover:opacity-95 sm:text-sm"
                      >
                        {submitting ? (
                          <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                        ) : null}
                        去结算下单 · ¥{estimatedTotalCny}
                        <ArrowRight className="ml-1.5 h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setActiveTab("workbench");
                          void loadOrders({ silent: true });
                        }}
                        className="h-10 flex-1 rounded-xl border-orange-200 bg-orange-50/75 text-xs font-bold text-[#c2410c] hover:bg-orange-100/80"
                      >
                        <Zap className="mr-1 h-3.5 w-3.5" />
                        批量接码
                      </Button>
                    </div>

                    <label className="flex cursor-pointer items-center gap-1.5 px-0.5 text-[11px] leading-4 text-slate-500 select-none">
                      <input
                        type="checkbox"
                        checked={agreedToTerms}
                        onChange={(e) => setAgreedToTerms(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-orange-300 text-primary accent-[#df7334] focus:ring-primary/30"
                      />
                      <span className="truncate">
                        我已阅读并同意
                        <Link
                          href="/terms"
                          target="_blank"
                          className="mx-0.5 font-medium text-primary hover:underline"
                        >
                          用户协议、退款政策与交付规则
                        </Link>
                      </span>
                    </label>

                    {/* 3 项实时状态胶囊条 */}
                    <div
                      data-testid="api-otp-workbench-metrics"
                      className="grid grid-cols-3 divide-x divide-orange-100/90 rounded-xl border border-white/85 bg-white/75 px-2 py-1.5 text-center"
                    >
                      <div className="px-1">
                        <div className="text-[10px] text-slate-400">可用接码项目</div>
                        <div className="mt-0.5 text-xs font-extrabold text-slate-900">
                          {catalog.length} 项{" "}
                          <span className="text-[10px] font-bold text-emerald-600">
                            {catalogSource === "database" && autoPurchaseReady ? "在线" : "就绪"}
                          </span>
                        </div>
                      </div>
                      <div className="px-1">
                        <div className="text-[10px] text-slate-400">标准发货格式</div>
                        <div className="mt-0.5 truncate font-mono text-[11px] font-extrabold text-[#9a3412]">
                          邮箱{separator}API
                        </div>
                      </div>
                      <div className="px-1">
                        <div className="text-[10px] text-slate-400">已下订单数</div>
                        <div className="mt-0.5 text-xs font-extrabold text-slate-900">
                          {ordersTotals.orders} 笔{" "}
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTab("workbench");
                              void loadOrders({ silent: true });
                            }}
                            className="text-[10px] font-bold text-primary hover:underline"
                          >
                            去查看
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <div className="flex flex-1 items-center justify-center text-sm text-slate-500">
                  请选择左侧接码平台
                </div>
              )}
            </section>
          </div>
        </>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          {/* 工作台筛选与订单搜索工具条（收纳在内容区内部，使两个 Tab 顶栏高度完全一致） */}
          <div className={cn(glass.surface, "flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-2xl px-4 py-2.5")}>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["all", `全部订单 (${ordersTotals.orders})`],
                  ["pending", "仍有待取码邮箱"],
                  ["done", "已全部出码"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setOrderStatusFilter(id)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-semibold transition",
                    orderStatusFilter === id
                      ? "border-primary bg-gradient-to-r from-[#df7334] to-[#ea580c] text-white"
                      : "border-orange-100 bg-white/80 text-slate-600 hover:border-orange-300"
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-80">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                placeholder="输入订单号、客户邮箱或 Gmail 搜索..."
                className="h-9 w-full rounded-xl border border-orange-200/80 bg-white/90 pl-8 pr-3 text-xs outline-none focus:border-primary"
              />
            </div>
          </div>

          {/* 刚支付成功的订单自动导入进度条 */}
          {pendingImportOrderNo && pendingImportState !== "idle" ? (
            <div
              data-testid="api-otp-auto-import-banner"
              className={cn(
                "flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-xs",
                pendingImportState === "failed"
                  ? "border-amber-200/90 bg-amber-50/90 text-amber-900"
                  : "border-emerald-200/90 bg-emerald-50/90 text-emerald-900"
              )}
            >
              <div className="flex items-center gap-2 font-semibold">
                {pendingImportState === "waiting" ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-emerald-600" />
                ) : (
                  <RefreshCw className="h-4 w-4 shrink-0 text-amber-600" />
                )}
                <span>
                  {pendingImportState === "waiting"
                    ? `订单 ${pendingImportOrderNo} 已支付成功，正在为您并发分配原生 Gmail 并自动导入工作台...`
                    : `订单 ${pendingImportOrderNo}：${pendingImportError}`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setPendingImportState("waiting");
                    setPendingImportError("");
                    void loadOrders({ silent: false });
                  }}
                  className="h-7 rounded-lg bg-white/90 text-[11px]"
                >
                  刷新订单
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  asChild
                  className="h-7 rounded-lg bg-white/90 text-[11px]"
                >
                  <Link href={`/order-success?order_no=${encodeURIComponent(pendingImportOrderNo)}&stay=1`}>
                    查看发货单
                  </Link>
                </Button>
              </div>
            </div>
          ) : null}

          {ordersUnauthorized ? (
            <section className={cn(glass.surface, "flex min-h-0 flex-1 flex-col items-center justify-center gap-3 rounded-2xl p-10 text-center")}>
              <div className="text-base font-bold text-slate-900">登录后查看您的 API 接码订单与实时取码</div>
              <p className="text-xs text-slate-500">所有已购原生 Gmail 与安全中转链接都会持久保存，支持随时一键并发出码。</p>
              <div className="flex gap-2">
                <Button asChild className="rounded-xl bg-gradient-to-r from-[#df7334] to-[#ea580c] text-xs font-bold text-white">
                  <Link href={`/login?redirect=${encodeURIComponent("/api-otp?tab=workbench")}`}>立即登录</Link>
                </Button>
                <Button variant="outline" asChild className="rounded-xl text-xs">
                  <Link href="/tools?tool=api-otp">直接粘贴链接批量取码</Link>
                </Button>
              </div>
            </section>
          ) : ordersLoading ? (
            <section className={cn(glass.surface, "flex min-h-0 flex-1 items-center justify-center gap-2 rounded-2xl text-sm text-slate-500")}>
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              正在加载您的 API 接码订单...
            </section>
          ) : orders.length === 0 ? (
            <section className={cn(glass.surface, "flex min-h-0 flex-1 flex-col items-center justify-center gap-3 rounded-2xl p-10 text-center")}>
              <div className="text-base font-bold text-slate-900">暂无 API 接码订单</div>
              <p className="text-xs text-slate-500">去「选购 API 邮箱」下单后，即可在此实时一键并发取码；也可直接使用实用工具粘贴外部链接取码。</p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  onClick={() => setActiveTab("buy")}
                  className="rounded-xl bg-gradient-to-r from-[#df7334] to-[#ea580c] text-xs font-bold text-white"
                >
                  去选购 API 邮箱
                </Button>
                <Button variant="outline" asChild className="rounded-xl text-xs">
                  <Link href="/tools?tool=api-otp">
                    <Wrench className="mr-1.5 h-3.5 w-3.5" />
                    打开批量接码工具
                  </Link>
                </Button>
              </div>
            </section>
          ) : (
            /* Q1 主从分栏等高工作台（上下高度与账号充值页一致，1280px 零横向滚动） */
            <div className="grid min-h-0 flex-1 grid-cols-1 items-stretch gap-3.5 md:overflow-hidden lg:grid-cols-[280px_minmax(0,1fr)]">
              {/* 左侧订单卡片流（动态顶底渐隐遮罩） */}
              <div
                ref={orderListFade.ref}
                {...orderListFade.scrollFadeProps}
                className="sidebar-scroll detail-scroll-fade flex flex-col gap-2.5 overflow-y-auto pr-1"
              >
                {orders.map((order) => {
                  const done = order.mailboxes.filter((m) => m.otpStatus === "done").length;
                  const total = order.mailboxes.length;
                  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
                  const isActive = selectedOrder?.orderNo === order.orderNo;
                  return (
                    <button
                      key={order.orderNo}
                      type="button"
                      onClick={() => setSelectedOrderNo(order.orderNo)}
                      className={cn(
                        glass.surface,
                        "flex flex-col gap-2 rounded-2xl p-3.5 text-left transition-all",
                        isActive
                          ? "border-primary bg-white/95 ring-1 ring-primary/30"
                          : "hover:border-orange-200"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-[11.5px] font-extrabold text-[#9a3412]">
                          {order.orderNo}
                        </span>
                        <span
                          className={cn(
                            "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold",
                            done === total
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-orange-50 text-[#c2410c]"
                          )}
                        >
                          {done}/{total} 出码
                        </span>
                      </div>
                      <div className="truncate text-xs font-bold text-slate-900">
                        {order.serviceName} × {total}
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-orange-100">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span className="truncate">{formatDateTime(order.createdAt)}</span>
                        <strong className="shrink-0 font-mono text-slate-900">
                          ¥{order.totalAmount.toFixed(2)}
                        </strong>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* 右侧实时接码明细工作台 */}
              {selectedOrder ? (
                <section
                  className={cn(
                    glass.surface,
                    "flex min-h-0 flex-col gap-3 rounded-2xl p-4 sm:p-5 lg:h-full"
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-orange-100/80 pb-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-black text-slate-950">
                          {selectedOrder.orderNo}
                        </span>
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                          已支付 ¥{selectedOrder.totalAmount.toFixed(2)}
                        </span>
                        <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 font-mono text-[10.5px] font-semibold text-slate-600">
                          分隔符：{selectedOrder.separator}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-slate-500">
                        {selectedOrder.serviceName} × {selectedOrder.mailboxes.length} ·{" "}
                        {selectedOrder.customerEmail} · {formatDateTime(selectedOrder.createdAt)}
                      </div>
                    </div>
                    <Button variant="outline" size="sm" asChild className="h-8 rounded-xl text-xs">
                      <Link href={`/order-success?order_no=${encodeURIComponent(selectedOrder.orderNo)}&stay=1`}>
                        打开完整发货单
                        <ExternalLink className="ml-1.5 h-3 w-3" />
                      </Link>
                    </Button>
                  </div>

                  {/* 工具栏 */}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={pollingOrderNo === selectedOrder.orderNo}
                      onClick={() => void handlePollOrder(selectedOrder.orderNo)}
                      className="h-8 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 text-xs font-bold text-white shadow-xs hover:opacity-95"
                    >
                      {pollingOrderNo === selectedOrder.orderNo ? (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Zap className="mr-1.5 h-3.5 w-3.5" />
                      )}
                      一键全部并发取码
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        void copyTextSafe(
                          formatOrderLines(selectedOrder, "email_api"),
                          `已复制 ${selectedOrder.mailboxes.length} 行 邮箱${selectedOrder.separator}API`
                        )
                      }
                      className="h-8 rounded-xl text-xs"
                    >
                      <ClipboardCopy className="mr-1.5 h-3.5 w-3.5" />
                      复制 邮箱{selectedOrder.separator}API
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const text = formatOrderLines(selectedOrder, "email_otp");
                        if (!text) return toast.info("当前订单暂无已出码结果");
                        void copyTextSafe(text, "已复制全部已出码的 邮箱----验证码");
                      }}
                      className="h-8 rounded-xl text-xs"
                    >
                      复制 邮箱{selectedOrder.separator}验证码
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        downloadTxtFile(
                          `${selectedOrder.orderNo}.txt`,
                          formatOrderLines(selectedOrder, "email_api")
                        )
                      }
                      className="h-8 rounded-xl text-xs"
                    >
                      <Download className="mr-1.5 h-3.5 w-3.5" />
                      导出 TXT
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => handleSendOrderToBatchTool(selectedOrder)}
                      className="h-8 rounded-xl text-xs font-semibold text-primary hover:bg-orange-50"
                    >
                      <Sparkles className="mr-1 h-3.5 w-3.5" />
                      导入批量工具
                    </Button>
                  </div>

                  {/* 紧凑无横滚表格（动态顶底渐隐遮罩，桌面端精准配比，1280px 零横向溢出） */}
                  <div
                    ref={orderTableFade.ref}
                    {...orderTableFade.scrollFadeProps}
                    className="sidebar-scroll detail-scroll-fade min-h-0 flex-1 overflow-y-auto rounded-xl border border-orange-100/80 bg-white/80"
                  >
                    <table className="w-full table-fixed text-left text-xs">
                      <thead className="sticky top-0 z-10 border-b border-orange-100 bg-[#fff9f2] text-[11px] font-bold text-slate-600">
                        <tr>
                          <th className="w-9 px-2.5 py-2.5 text-center">#</th>
                          <th className="w-[30%] px-2.5 py-2.5">原生 Gmail（点击复制）</th>
                          <th className="hidden w-[28%] px-2.5 py-2.5 xl:table-cell">安全中转 API（点击复制）</th>
                          <th className="w-[18%] px-2.5 py-2.5">状态</th>
                          <th className="w-[24%] px-2.5 py-2.5 text-right">验证码 / 操作</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-orange-100/60">
                        {selectedOrder.mailboxes.map((mb) => {
                          const isDone = mb.otpStatus === "done" && Boolean(mb.otpCode);
                          const isRefreshing = pollingMailboxId === mb.id || pollingOrderNo === selectedOrder.orderNo;
                          const safeVerifyUrl =
                            mb.latestMail?.verifyUrl && /^https?:\/\//i.test(mb.latestMail.verifyUrl)
                              ? mb.latestMail.verifyUrl
                              : null;
                          const hasMailDetail = Boolean(
                            mb.latestMail &&
                              (mb.latestMail.subject || mb.latestMail.from || mb.latestMail.snippet || safeVerifyUrl)
                          );
                          return (
                            <Fragment key={mb.id}>
                              <tr className="transition-colors hover:bg-orange-50/40">
                                <td className="px-2.5 py-2.5 text-center font-mono text-slate-400">
                                  {mb.seqNo}
                                </td>
                                <td className="px-2.5 py-2.5">
                                  <button
                                    type="button"
                                    onClick={() => void copyTextSafe(mb.email, `已复制邮箱 ${mb.email}`)}
                                    className="block w-full truncate text-left font-mono font-semibold text-slate-900 hover:text-primary"
                                    title={mb.email}
                                  >
                                    {mb.email}
                                  </button>
                                </td>
                                <td className="hidden px-2.5 py-2.5 xl:table-cell">
                                  <button
                                    type="button"
                                    onClick={() => void copyTextSafe(mb.proxyUrl, "已复制安全中转 API 链接")}
                                    className="block w-full truncate text-left font-mono text-[11px] text-slate-500 hover:text-primary"
                                    title={mb.proxyUrl}
                                  >
                                    {mb.proxyUrl}
                                  </button>
                                </td>
                                <td className="px-2.5 py-2.5">
                                  {isDone ? (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-bold text-emerald-700">
                                      <CheckCircle2 className="h-3 w-3" />
                                      已出码
                                    </span>
                                  ) : mb.otpStatus === "expired" ? (
                                    <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-semibold text-slate-500">
                                      已失效
                                    </span>
                                  ) : (
                                    <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-700">
                                      待取码
                                    </span>
                                  )}
                                </td>
                                <td className="px-2.5 py-2.5 text-right">
                                  {isDone ? (
                                    <div className="inline-flex items-center justify-end gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => void copyTextSafe(mb.otpCode!, `已复制验证码 ${mb.otpCode}`)}
                                        className="inline-flex max-w-[160px] items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-mono text-xs font-black text-emerald-700 transition hover:bg-emerald-100"
                                        title={mb.otpCode ?? undefined}
                                      >
                                        <span className="truncate">{mb.otpCode}</span>
                                        <ClipboardCopy className="h-3 w-3 shrink-0" />
                                      </button>
                                      {mb.isInboxMailbox ? (
                                        <button
                                          type="button"
                                          disabled={isRefreshing}
                                          onClick={() => void handlePollOrder(selectedOrder.orderNo, mb.id)}
                                          title="刷新收件箱最新邮件"
                                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-orange-200/80 bg-white text-slate-500 transition hover:bg-orange-50 hover:text-primary disabled:opacity-50"
                                        >
                                          <RefreshCw className={cn("h-3 w-3", isRefreshing && "animate-spin")} />
                                        </button>
                                      ) : null}
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={isRefreshing || mb.otpStatus === "expired"}
                                      onClick={() => void handlePollOrder(selectedOrder.orderNo, mb.id)}
                                      className="inline-flex items-center gap-1 rounded-lg border border-orange-200 bg-white px-2.5 py-1 text-[11px] font-bold text-[#c2410c] transition hover:bg-orange-50 disabled:opacity-50"
                                    >
                                      <RefreshCw className={cn("h-3 w-3", isRefreshing && "animate-spin")} />
                                      立即取码
                                    </button>
                                  )}
                                </td>
                              </tr>
                              {hasMailDetail && mb.latestMail ? (
                                <tr className="bg-orange-50/30">
                                  <td colSpan={5} className="px-3 pb-3 pt-1">
                                    <div
                                      data-testid="api-otp-mail-summary"
                                      className="rounded-xl border border-orange-200/75 bg-white/90 px-3 py-2.5 text-[11.5px] leading-relaxed text-slate-600 shadow-2xs"
                                    >
                                      <div className="flex flex-wrap items-start justify-between gap-2">
                                        <div className="min-w-0 flex-1 space-y-1">
                                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                            <span className="inline-flex items-center gap-1 rounded-md bg-orange-50 px-1.5 py-0.5 text-[10px] font-bold text-[#c2410c]">
                                              <Mail className="h-3 w-3" />
                                              最新邮件
                                            </span>
                                            {mb.latestMail.subject ? (
                                              <span className="font-bold text-slate-900 break-words">
                                                {mb.latestMail.subject}
                                              </span>
                                            ) : null}
                                          </div>
                                          {mb.latestMail.from ? (
                                            <div className="text-[11px] text-slate-500 break-all">
                                              发件人：<span className="font-mono text-slate-700">{mb.latestMail.from}</span>
                                            </div>
                                          ) : null}
                                          {mb.latestMail.snippet ? (
                                            <div className="text-[11px] text-slate-600 break-words">
                                              摘要：{mb.latestMail.snippet}
                                            </div>
                                          ) : null}
                                        </div>
                                        {safeVerifyUrl ? (
                                          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                                            <a
                                              href={safeVerifyUrl}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-[#df7334] to-[#ea580c] px-2.5 py-1 text-[11px] font-bold text-white shadow-2xs transition hover:opacity-95"
                                            >
                                              打开确认链接
                                              <ExternalLink className="h-3 w-3" />
                                            </a>
                                            <button
                                              type="button"
                                              onClick={() => void copyTextSafe(safeVerifyUrl, "已复制确认链接")}
                                              className="inline-flex items-center gap-1 rounded-lg border border-orange-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-orange-50"
                                            >
                                              <ClipboardCopy className="h-3 w-3" />
                                              复制链接
                                            </button>
                                          </div>
                                        ) : null}
                                      </div>
                                    </div>
                                  </td>
                                </tr>
                              ) : null}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              ) : null}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
