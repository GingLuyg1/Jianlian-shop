"use client";

import { type FormEvent, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useIsomorphicLayoutEffect } from "@/hooks/use-isomorphic-layout-effect";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronRight,
  Clipboard,
  ClipboardList,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Headphones,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  Mail,
  PackageCheck,
  Search,
  ShieldCheck,
  Sparkles,
  Truck,
  X,
} from "lucide-react";
import { toast } from "sonner";
import * as DialogPrimitive from "@radix-ui/react-dialog";

import { Bep20OrderPaymentSummary } from "@/components/account/orders/Bep20OrderPaymentSummary";
import { OrderAddonsSummaryCard } from "@/components/orders/OrderAddonsSummaryCard";
import { EsimDeliveryView } from "@/components/orders/EsimDeliveryView";
import { GiftCardDeliveryView } from "@/components/orders/GiftCardDeliveryView";
import {
  WhiteLabelReceiptButton,
  WhiteLabelReceiptModal,
} from "@/components/orders/WhiteLabelReceiptModal";
import { isOrderEligibleForWhiteLabelReceipt } from "@/lib/orders/white-label-receipt";
import { SecureOrderDelivery } from "@/components/account/orders/SecureOrderDelivery";
import { parseEsimDeliveryBlocks } from "@/lib/orders/esim-delivery";
import {
  extractFaceValueParts,
  isGiftCardOrderProduct,
  parseGiftCardDeliveries,
} from "@/lib/orders/gift-card-delivery";
import { formatOrderPaymentMethodLabel } from "@/lib/orders/payment-method-label";
import { usePublicAuthProfile } from "@/components/auth/AuthProfileProvider";
import TurnstileWidget from "@/components/security/TurnstileWidget";
import { CountdownTimer, useExpiryReached } from "@/components/ui/CountdownTimer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { GlassConfirmDialog } from "@/components/ui/GlassConfirmDialog";
import { Input } from "@/components/ui/input";
import { useSlidingIndicator } from "@/components/ui/use-sliding-indicator";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { fetchWithTimeout } from "@/lib/network/fetch-with-timeout";
import { getOrderErrorMessage } from "@/lib/orders/order-queries";
import { formatCustomerVisibleOrderNote } from "@/lib/orders/order-note-display.mjs";
import { normalizeOrderItemDeliveryType } from "@/lib/orders/order-fulfillment-status";
import {
  canUserCancelOrder,
  getBep20PaymentAction,
  getBep20PaymentNotice,
  getUserOrderDisplayStatus,
  normalizeOrderStatus,
  normalizePaymentStatus,
} from "@/lib/orders/order-status";
import type { OrderRecord } from "@/lib/orders/order-types";
import { isShippingOrderRecord, parseOrderShippingInfo } from "@/lib/orders/shipping-info";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { cn } from "@/lib/utils";
import glass from "@/components/account/AccountGlass.module.css";
import styles from "@/components/account/orders/OrdersGlass.module.css";
import { accountRecordPreload } from "@/lib/account/record-preload";
import { useAccountRecordIdentity } from "@/hooks/use-account-record-identity";

const PAGE_SIZE = 10;
const MEMBER_ORDER_SEARCH_DEBOUNCE_MS = 280;
const MEMBER_ORDER_CACHE_TTL_MS = 20_000;
const MEMBER_ORDER_CACHE_MAX_ENTRIES = 40;

type MemberOrderCacheEntry = {
  orders: OrderRecord[];
  count: number;
  scopeCounts?: { mall: number; otp: number };
  savedAt: number;
};

type GuestLookupDelivery = {
  id: string;
  orderItemId: string | null;
  deliveryType: string | null;
  deliveryStatus: string;
  content: string | null;
  deliveryNote: string | null;
  deliveredAt: string | null;
};

type GuestLookupOrder = {
  orderNo: string;
  status: string;
  paymentStatus: string;
  paymentMethod?: string | null;
  deliveryStatus: string;
  subtotal?: number;
  addonAmount?: number;
  discountAmount?: number;
  refundedAmount?: number;
  totalAmount: number;
  currency: string;
  customerEmail?: string | null;
  paidAt?: string | null;
  deliveredAt?: string | null;
  createdAt: string;
  updatedAt: string;
  items: Array<{
    productName: string;
    productSlug?: string | null;
    skuTitle: string | null;
    skuCode: string | null;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  deliveries?: GuestLookupDelivery[];
};

function formatMoney(value: number | string | null | undefined, currency = "CNY") {
  const prefix = currency === "CNY" ? "¥" : `${currency} `;
  return `${prefix}${Number(value ?? 0).toFixed(2)}`;
}

function formatDate(value: string | null | undefined) {
  if (!value) return "未记录";
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return "未记录";
  return dt.toLocaleString("zh-CN", { hour12: false });
}

type OrderScopeKey = "mall" | "otp";
type OrderFilterKey = "all" | "completed" | "pending_payment" | "processing" | "closed";

function getOrderFilterBucket(order: OrderRecord): Exclude<OrderFilterKey, "all"> {
  const orderStatus = normalizeOrderStatus(order.status);
  const paymentStatus = normalizePaymentStatus(order.payment_status);
  if (
    orderStatus === "cancelled" ||
    orderStatus === "expired" ||
    orderStatus === "refunded" ||
    paymentStatus === "refunded" ||
    paymentStatus === "partially_refunded"
  ) {
    return "closed";
  }
  if (orderStatus === "completed" || orderStatus === "delivered") {
    return "completed";
  }
  if (orderStatus === "pending_payment" && paymentStatus !== "paid") {
    return "pending_payment";
  }
  return "processing";
}

function getDeliveryLabel(deliveryType: string | null | undefined) {
  if (deliveryType === "automatic") return "自动发货";
  if (deliveryType === "shipping") return "物流发货";
  if (deliveryType === "card") return "卡密交付";
  if (deliveryType === "account") return "账号交付";
  return "人工处理";
}

function guestStatusLabel(value: string) {
  const map: Record<string, string> = {
    pending_payment: "待支付",
    paid: "已支付",
    processing: "处理中",
    delivered: "已发货",
    completed: "已完成",
    cancelled: "已取消",
    expired: "已过期",
    refunded: "已退款",
    partially_refunded: "部分退款",
    failed: "处理失败",
    unpaid: "未支付",
    pending: "待处理",
  };
  return map[value] ?? (value || "—");
}

function guestStatusBadgeClass(status: string) {
  if (status === "delivered" || status === "completed" || status === "paid") {
    return "border-emerald-200 bg-emerald-50 text-emerald-700";
  }
  if (status === "pending_payment" || status === "processing") {
    return "border-amber-200 bg-amber-50 text-amber-700";
  }
  if (status === "cancelled" || status === "expired" || status === "failed") {
    return "border-slate-200 bg-slate-100 text-slate-600";
  }
  return "border-orange-200 bg-orange-50 text-orange-700";
}

const ORDERS_LAYOUT_HINT_KEY = "jianlian_orders_layout_hint";

export default function MyOrdersPage() {
  return (
    <Suspense
      fallback={
        <div
          role="status"
          aria-label="订单页面加载中"
          className="flex min-h-[360px] flex-1 items-center justify-center rounded-[26px] border border-[#EAD8C8]/75 bg-white/55 p-6"
        >
          <div className="w-full max-w-[540px] rounded-[24px] border border-[#EAD8C8]/75 bg-white/80 p-6">
            <div className="catalog-placeholder mb-5 h-11 w-full rounded-full border border-[#EAD8C8]/75" />
            <div className="space-y-3.5">
              <div className="catalog-placeholder h-11 w-full rounded-xl border border-[#EAD8C8]/70" />
              <div className="catalog-placeholder h-11 w-full rounded-xl border border-[#EAD8C8]/70" />
              <div className="catalog-placeholder h-11 w-full rounded-full border border-[#EAD8C8]/75" />
            </div>
          </div>
        </div>
      }
    >
      <MyOrdersContent />
    </Suspense>
  );
}

function MyOrdersContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const identity = useAccountRecordIdentity();
  const { user: authUser, authReady } = usePublicAuthProfile();
  const isSignedInMember = authReady && Boolean(authUser) && !isGuestAuthUser(authUser);

  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [storedCount, setCount] = useState(0);
  const [scopeCounts, setScopeCounts] = useState<{ mall: number; otp: number }>({ mall: 0, otp: 0 });
  const [orderScope, setOrderScope] = useState<OrderScopeKey>("mall");
  const [hasLoadedMemberOnce, setHasLoadedMemberOnce] = useState(false);
  const [loadedEpoch, setLoadedEpoch] = useState(identity.epoch);
  const scopeSlider = useSlidingIndicator<OrderScopeKey>(orderScope, [scopeCounts.mall, scopeCounts.otp, isSignedInMember]);
  const [page, setPage] = useState(1);
  const [draftSearch, setDraftSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const appliedSearchRef = useRef("");
  const searchComposingRef = useRef(false);
  const searchDebounceRef = useRef<number | null>(null);
  const orderPageCacheRef = useRef<Map<string, MemberOrderCacheEntry>>(new Map());
  const [queryOpen, setQueryOpen] = useState(false);
  const [guestInitialEmail, setGuestInitialEmail] = useState("");
  const [guestInitialOrders, setGuestInitialOrders] = useState<GuestLookupOrder[] | null>(null);
  const [requestLoading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);
  const [selectedGuestOrder, setSelectedGuestOrder] = useState<GuestLookupOrder | null>(null);
  const [selectedGuestReceiptOrder, setSelectedGuestReceiptOrder] = useState<GuestLookupOrder | null>(null);
  const [cancelTargetOrder, setCancelTargetOrder] = useState<OrderRecord | null>(null);
  const [cancellingOrderNo, setCancellingOrderNo] = useState<string | null>(null);

  // Unified guest order lookup state (Email OTP tab + OrderNo+Token credential tab)
  const [guestQueryTab, setGuestQueryTab] = useState<"email" | "token">("email");
  const [guestEmailInput, setGuestEmailInput] = useState("");
  const [turnstileSiteKey, setTurnstileSiteKey] = useState("");
  const [turnstileEnabled, setTurnstileEnabled] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [guestOtpCode, setGuestOtpCode] = useState("");
  const [otpSending, setOtpSending] = useState(false);
  const [otpCooldownUntilMs, setOtpCooldownUntilMs] = useState<number | null>(null);
  const otpCoolingDown = !useExpiryReached(otpCooldownUntilMs);
  const [otpSentEmail, setOtpSentEmail] = useState("");
  const [guestSearching, setGuestSearching] = useState(false);
  const [guestError, setGuestErrorState] = useState("");
  const setGuestError = useCallback((message: string) => {
    setGuestErrorState(message);
    if (message.trim()) {
      toast.error(message);
    }
  }, []);

  // OrderNo + Security Token credential lookup state (merged from /order-query)
  const [tokenOrderNoInput, setTokenOrderNoInput] = useState("");
  const [tokenInput, setTokenInput] = useState("");
  const [tokenOrder, setTokenOrder] = useState<GuestLookupOrder | null>(null);
  const [tokenSearching, setTokenSearching] = useState(false);
  const [tokenError, setTokenErrorState] = useState("");
  const setTokenError = useCallback((message: string) => {
    setTokenErrorState(message);
    if (message.trim()) {
      toast.error(message);
    }
  }, []);
  const [revealedDeliveryIds, setRevealedDeliveryIds] = useState<Record<string, boolean>>({});
  const [copiedDeliveryId, setCopiedDeliveryId] = useState<string | null>(null);
  const autoTokenQueriedRef = useRef(false);

  const cfRequired = turnstileEnabled && Boolean(turnstileSiteKey);
  const hasTurnstileToken = Boolean(turnstileToken);
  const showOtpInput = !cfRequired || hasTurnstileToken || Boolean(otpSentEmail);

  const runTokenLookup = useCallback(async (targetOrderNo: string, targetToken: string, openModalForMember = false) => {
    const cleanOrderNo = targetOrderNo.trim();
    const cleanToken = targetToken.trim();
    if (!cleanOrderNo || !cleanToken) {
      setTokenError("请输入订单号和安全查询凭证。");
      return;
    }
    setTokenError("");
    setTokenSearching(true);
    try {
      const response = await fetchWithTimeout("/api/order-query", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ orderNo: cleanOrderNo, queryToken: cleanToken }),
      });
      const payload = (await response.json().catch(() => null)) as { order?: GuestLookupOrder; error?: string } | null;
      if (!response.ok || !payload?.order) {
        throw new Error(payload?.error || "订单信息或验证信息不正确");
      }
      setTokenOrder(payload.order);
      if (openModalForMember) {
        setSelectedGuestOrder(payload.order);
      }
    } catch (err) {
      setTokenOrder(null);
      setTokenError(err instanceof Error ? err.message : "订单查询失败，请稍后重试");
    } finally {
      setTokenSearching(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady) return;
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
      setTokenOrderNoInput((prev) => prev || initialOrderNo);
      if (initialToken) setTokenInput((prev) => prev || initialToken);
      setGuestQueryTab("token");
      if (initialToken && !autoTokenQueriedRef.current) {
        autoTokenQueriedRef.current = true;
        void runTokenLookup(initialOrderNo, initialToken, isSignedInMember);
      }
    } else if (initialEmail) {
      setGuestEmailInput((prev) => prev || initialEmail);
      setGuestQueryTab("email");
    }
  }, [authReady, isSignedInMember, runTokenLookup, searchParams]);

  async function handleCopyDeliveryContent(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedDeliveryId(id);
      toast.success("卡密内容已复制");
      window.setTimeout(() => setCopiedDeliveryId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      toast.error("复制失败，请手动选中复制");
    }
  }

  async function handleTokenFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (tokenSearching) return;
    await runTokenLookup(tokenOrderNoInput, tokenInput, isSignedInMember);
  }

  const listRequest = useRef<{ page: number; scope: OrderScopeKey; search: string; epoch: number; controller: AbortController; promise?: Promise<void> } | null>(null);
  const ownerMatches = loadedEpoch === identity.epoch;
  const count = ownerMatches ? storedCount : 0;
  const loading = isSignedInMember ? (requestLoading || !ownerMatches) : !authReady;

  const scheduleMemberSearchCommit = useCallback((rawValue: string, immediate = false) => {
    if (searchDebounceRef.current !== null) {
      window.clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }
    const commit = () => {
      const next = rawValue.trim();
      if (appliedSearchRef.current !== next) {
        appliedSearchRef.current = next;
        setAppliedSearch(next);
        setPage(1);
      }
    };
    if (immediate) {
      commit();
      return;
    }
    searchDebounceRef.current = window.setTimeout(commit, MEMBER_ORDER_SEARCH_DEBOUNCE_MS);
  }, []);

  useEffect(() => {
    if (searchComposingRef.current) return;
    scheduleMemberSearchCommit(draftSearch, draftSearch === "");
    return () => {
      if (searchDebounceRef.current !== null) {
        window.clearTimeout(searchDebounceRef.current);
        searchDebounceRef.current = null;
      }
    };
  }, [draftSearch, scheduleMemberSearchCommit]);

  useEffect(() => {
    orderPageCacheRef.current.clear();
    setSelectedOrder(null);
    setSelectedGuestOrder(null);
    setSelectedGuestReceiptOrder(null);
    setQueryOpen(false);
    setDraftSearch("");
    appliedSearchRef.current = "";
    setAppliedSearch("");
    setOrderScope("mall");
    setScopeCounts({ mall: 0, otp: 0 });
    setHasLoadedMemberOnce(false);
    setPage(1);
  }, [identity.epoch]);

  useEffect(() => {
    if (isSignedInMember) return;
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
  }, [isSignedInMember]);

  const totalPages = Math.max(1, Math.ceil(count / PAGE_SIZE));

  const loadOrders = useCallback((force = false) => {
    if (!isSignedInMember) {
      setLoading(false);
      setOrders([]);
      setCount(0);
      setLoadedEpoch(identity.epoch);
      return Promise.resolve();
    }
    const normalizedSearch = appliedSearch.trim();
    const cacheKey = `${identity.epoch}::${orderScope}::${page}::${normalizedSearch.toLowerCase()}`;
    if (force) {
      orderPageCacheRef.current.clear();
    } else {
      const cached = orderPageCacheRef.current.get(cacheKey);
      if (cached && Date.now() - cached.savedAt < MEMBER_ORDER_CACHE_TTL_MS) {
        // Refresh LRU recency
        orderPageCacheRef.current.delete(cacheKey);
        orderPageCacheRef.current.set(cacheKey, cached);
        listRequest.current?.controller.abort();
        listRequest.current = null;
        setOrders(cached.orders);
        setCount(cached.count);
        if (cached.scopeCounts) setScopeCounts(cached.scopeCounts);
        setHasLoadedMemberOnce(true);
        setLoadedEpoch(identity.epoch);
        setError("");
        setLoading(false);
        return Promise.resolve();
      }
    }

    const prior = listRequest.current;
    if (
      !force &&
      prior?.page === page &&
      prior.scope === orderScope &&
      prior.search === normalizedSearch &&
      prior.epoch === identity.epoch &&
      !prior.controller.signal.aborted
    ) {
      return prior.promise;
    }
    prior?.controller.abort();
    const request = {
      page,
      scope: orderScope,
      search: normalizedSearch,
      epoch: identity.epoch,
      controller: new AbortController(),
      promise: undefined as Promise<void> | undefined,
    };
    const epoch = request.epoch;
    listRequest.current = request;
    const isCurrent = () => listRequest.current === request && !request.controller.signal.aborted && accountRecordPreload.getSnapshot().epoch === epoch;
    setLoading(true);
    setError("");

    request.promise = (async () => {
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
        scope: orderScope,
      });
      if (normalizedSearch) {
        params.set("search", normalizedSearch);
      }
      const response = await fetch(`/api/orders?${params.toString()}`, { cache: "no-store", signal: request.controller.signal });
      const result = (await response.json().catch(() => null)) as {
        orders?: OrderRecord[];
        count?: number;
        scopeCounts?: { mall: number; otp: number };
        error?: string;
      } | null;
      if (!isCurrent()) return;

      if (response.status === 401) {
        setOrders([]);
        setCount(0);
        setScopeCounts({ mall: 0, otp: 0 });
        setLoadedEpoch(epoch);
        return;
      }

      if (!response.ok) {
        throw new Error(result?.error ?? "订单读取失败");
      }

      const nextOrders = result?.orders ?? [];
      const nextCount = Number(result?.count ?? 0);
      const nextScopeCounts = result?.scopeCounts;
      orderPageCacheRef.current.delete(cacheKey);
      orderPageCacheRef.current.set(cacheKey, {
        orders: nextOrders,
        count: nextCount,
        scopeCounts: nextScopeCounts,
        savedAt: Date.now(),
      });
      while (orderPageCacheRef.current.size > MEMBER_ORDER_CACHE_MAX_ENTRIES) {
        orderPageCacheRef.current.delete(orderPageCacheRef.current.keys().next().value!);
      }

      setOrders(nextOrders);
      setCount(nextCount);
      if (nextScopeCounts) setScopeCounts(nextScopeCounts);
      setHasLoadedMemberOnce(true);
      setLoadedEpoch(epoch);
      accountRecordPreload.rememberOrderProductNames(nextOrders);
    } catch (loadError) {
      if ((loadError as { name?: string })?.name === "AbortError") return;
      if (isCurrent()) { setOrders([]); setCount(0); setLoadedEpoch(epoch); setError(getOrderErrorMessage(loadError, "订单读取失败")); }
    } finally {
      if (isCurrent()) { setLoading(false); listRequest.current = null; }
    }
    })();
    return request.promise;
  }, [page, orderScope, appliedSearch, isSignedInMember, identity.epoch]);

  useEffect(() => {
    if (!authReady) return;
    void loadOrders();
    return () => { listRequest.current?.controller.abort(); listRequest.current = null; };
  }, [authReady, loadOrders]);

  const refreshSelectedOrder = useCallback(async (orderNo: string) => {
    const epoch = identity.epoch;
    const refreshDetail = async () => {
      const response = await fetch(`/api/orders/${encodeURIComponent(orderNo)}`, { cache: "no-store" });
      const result = (await response.json().catch(() => null)) as { order?: OrderRecord; error?: string } | null;
      if (!response.ok || !result?.order) {
        throw new Error(result?.error ?? "订单状态刷新失败");
      }
      if (accountRecordPreload.getSnapshot().epoch === epoch) setSelectedOrder((current) => current?.order_no === orderNo ? result.order! : current);
    };
    await Promise.all([refreshDetail(), loadOrders(true)]);
  }, [loadOrders, identity.epoch]);

  const handleConfirmCancelOrder = useCallback(async () => {
    if (!cancelTargetOrder || cancellingOrderNo) return;
    const targetNo = cancelTargetOrder.order_no;
    setCancellingOrderNo(targetNo);
    try {
      const response = await fetchWithTimeout(`/api/orders/${encodeURIComponent(targetNo)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: "user_cancelled" }),
      });
      const payload = (await response.json().catch(() => null)) as { error?: string; ok?: boolean } | null;
      if (!response.ok || payload?.ok === false) {
        toast.error(payload?.error || "取消订单失败，请稍后重试或联系客服。");
        return;
      }
      toast.success(`订单 ${targetNo} 已取消`);
      setCancelTargetOrder(null);
      await refreshSelectedOrder(targetNo);
    } catch (cancelErr) {
      toast.error(getOrderErrorMessage(cancelErr, "取消订单失败，请稍后重试。"));
    } finally {
      setCancellingOrderNo(null);
    }
  }, [cancelTargetOrder, cancellingOrderNo, refreshSelectedOrder]);

  const isOrderCancellableByMember = (order: OrderRecord, action: ReturnType<typeof getBep20PaymentAction>) =>
    canUserCancelOrder(order.status) &&
    normalizePaymentStatus(order.payment_status) === "unpaid" &&
    action?.kind !== "status";

  const getOrderOtpWorkspaceHref = (order: OrderRecord): string | null => {
    const payStatus = normalizePaymentStatus(order.payment_status);
    if (payStatus !== "paid" && payStatus !== "partially_refunded") return null;
    const item = order.order_items?.[0];
    const slug = String(item?.product_slug ?? "").trim().toLowerCase();
    const skuCode = String(item?.sku_code ?? "").trim().toLowerCase();
    if (slug === "api-otp-gmail-service" || skuCode.startsWith("fivemail:")) {
      return `/api-otp?tab=workbench&order=${encodeURIComponent(order.order_no)}`;
    }
    if (slug === "temp-phone-global-sms" || skuCode.startsWith("fivesim:")) {
      return `/temp-phone?tab=workbench&order=${encodeURIComponent(order.order_no)}`;
    }
    return null;
  };

  const [statusFilter, setStatusFilter] = useState<OrderFilterKey>("all");

  const rows = useMemo(() => (ownerMatches ? orders : []), [orders, ownerMatches]);

  const filterCounts = useMemo(() => {
    const counts: Record<OrderFilterKey, number> = {
      all: rows.length,
      completed: 0,
      pending_payment: 0,
      processing: 0,
      closed: 0,
    };
    for (const order of rows) {
      counts[getOrderFilterBucket(order)] += 1;
    }
    return counts;
  }, [rows]);

  const filteredRows = useMemo(() => {
    if (statusFilter === "all") return rows;
    return rows.filter((order) => getOrderFilterBucket(order) === statusFilter);
  }, [rows, statusFilter]);

  const showingOrderWorkspace = isSignedInMember;
  const [ordersLayoutHint, setOrdersLayoutHint] = useState<{ view: "guest" | "member"; count: number }>({
    view: "guest",
    count: 3,
  });

  useIsomorphicLayoutEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.sessionStorage.getItem(ORDERS_LAYOUT_HINT_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { view?: unknown; count?: unknown };
      const view = parsed?.view === "member" ? "member" : "guest";
      const count =
        typeof parsed?.count === "number" && Number.isFinite(parsed.count) && parsed.count >= 0
          ? Math.floor(parsed.count)
          : 3;
      setOrdersLayoutHint({ view, count });
    } catch {
      /* Ignore storage failures */
    }
  }, []);

  useEffect(() => {
    if (loading || typeof window === "undefined") return;
    const nextHint = {
      view: (showingOrderWorkspace ? "member" : "guest") as "guest" | "member",
      count: showingOrderWorkspace ? orders.length : 0,
    };
    setOrdersLayoutHint(nextHint);
    try {
      window.sessionStorage.setItem(ORDERS_LAYOUT_HINT_KEY, JSON.stringify(nextHint));
    } catch {
      /* Ignore storage failures */
    }
  }, [loading, orders.length, showingOrderWorkspace]);

  async function copyOrderNo(orderNo: string) {
    try { await navigator.clipboard.writeText(orderNo); toast.success("订单编号已复制"); }
    catch { toast.error("复制失败，请手动复制"); }
  }

  // Store fresh one-time Turnstile token directly without pre-consuming via mode: "verify_turnstile".
  const handleGuestTurnstileVerify = useCallback((token: string) => {
    if (!token) return;
    setTurnstileToken(token);
    setGuestError("");
  }, [setGuestError]);

  const resetGuestTurnstile = useCallback(() => {
    setTurnstileToken("");
    setTurnstileResetSignal((v) => v + 1);
  }, []);

  async function handleSendGuestOtp() {
    if (otpSending || otpCoolingDown) return;
    setGuestError("");
    const normalized = guestEmailInput.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      setGuestError("请先输入下单时填写的有效邮箱地址。");
      return;
    }
    if (cfRequired && !turnstileToken) {
      setOtpSentEmail("");
      setGuestError("请先完成 Cloudflare 安全验证后再获取邮箱验证码。");
      return;
    }
    const tokenToSend = turnstileToken;
    setOtpSending(true);
    try {
      const response = await fetchWithTimeout("/api/order-query", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "email_send_code",
          email: normalized,
          turnstileToken: tokenToSend || undefined,
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        message?: string;
        error?: string;
        waitSeconds?: number;
        code?: string;
      } | null;
      if (!response.ok || !payload?.ok) {
        if (payload?.waitSeconds && payload.waitSeconds > 0) {
          setOtpCooldownUntilMs(Date.now() + payload.waitSeconds * 1000);
        }
        throw new Error(payload?.error || "发送邮箱验证码失败，请稍后重试");
      }
      setOtpSentEmail(normalized);
      setOtpCooldownUntilMs(Date.now() + 60_000);
      toast.success(payload.message || "验证码已发送至邮箱，请查收");
    } catch (err) {
      setGuestError(err instanceof Error ? err.message : "发送邮箱验证码失败，请稍后重试");
    } finally {
      setOtpSending(false);
      if (cfRequired) {
        resetGuestTurnstile();
      }
    }
  }

  async function handleGuestInlineSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (guestSearching) return;
    setGuestError("");
    const normalized = guestEmailInput.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      setGuestError("请输入下单时填写的有效邮箱地址。");
      return;
    }
    const cleanCode = guestOtpCode.trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      if (cfRequired && !hasTurnstileToken && !otpSentEmail) {
        setGuestError("请先完成下方 Cloudflare 人机验证并获取邮箱验证码后再查询。");
        return;
      }
      setGuestError("请先获取并输入邮箱收到的 6 位数字验证码。");
      return;
    }
    setGuestSearching(true);
    try {
      const response = await fetchWithTimeout("/api/order-query", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "email",
          email: normalized,
          verificationCode: cleanCode,
        }),
      });
      const payload = (await response.json().catch(() => null)) as { orders?: GuestLookupOrder[]; error?: string } | null;
      if (!response.ok) {
        throw new Error(payload?.error || "订单查询失败，请稍后重试");
      }
      setGuestInitialEmail(normalized);
      setGuestInitialOrders(
        Array.isArray(payload?.orders)
          ? payload!.orders.map((item) => ({
              ...item,
              customerEmail: item.customerEmail || normalized,
            }))
          : []
      );
      setGuestOtpCode("");
      setQueryOpen(true);
    } catch (err) {
      setGuestError(err instanceof Error ? err.message : "订单查询失败，请稍后重试");
    } finally {
      setGuestSearching(false);
    }
  }

  return (
    <div
      data-testid="orders-glass-page"
      data-account-orders-ready={!loading}
      className={cn(styles.page, "flex min-h-0 min-w-0 flex-1 flex-col gap-3.5 overflow-hidden")}
    >
      {/* 顶部通栏：与账号充值页同款的高定暖瓷玻璃「订单中心」头卡 */}
      <header className={cn(styles.headerGlass, "shrink-0 rounded-[24px] px-5 py-4 sm:px-7 sm:py-4")}>
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <span
              aria-hidden="true"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#E27B3B] to-[#BC4715] text-white shadow-[0_10px_22px_-12px_rgba(217,99,37,0.72)]"
            >
              <ClipboardList className="h-5 w-5" strokeWidth={1.9} />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-[#1C1917] sm:text-xl">商城订单</h1>
                <span className="inline-flex items-center gap-1 rounded-full border border-[#10B981]/25 bg-[#10B981]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F766E]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                  7×24h 自动交付
                </span>
                <span className="hidden items-center rounded-full border border-[#EAD8C8] bg-white/80 px-2.5 py-0.5 text-[11px] font-medium text-[#6B5A4D] sm:inline-flex">
                  加密凭证取卡
                </span>
              </div>
              <p className="mt-1 truncate text-xs text-[#7A685B] sm:text-[13px]">
                {showingOrderWorkspace
                  ? "统一管理账号订单、实时支付状态与加密卡密，亦支持按任意下单邮箱快捷查单。"
                  : "无需登录，凭下单邮箱验证码或发货邮件安全凭证即可实时查单与一键取卡。"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isSignedInMember ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 rounded-full border-[#E6D3C1] bg-white/85 px-3.5 text-xs font-semibold text-[#3D2E24] shadow-[inset_0_1px_0_#fff] transition-colors hover:border-[#D96325]/50 hover:bg-white hover:text-[#C24D18]"
                onClick={() => setQueryOpen(true)}
              >
                <Mail className="mr-1.5 h-3.5 w-3.5 text-[#D96325]" />
                邮箱订单查询
              </Button>
            ) : null}

            {!isSignedInMember ? (
              <Button
                size="sm"
                className="h-9 rounded-full bg-[#1C1917] px-4 text-xs font-semibold text-white shadow-[0_8px_18px_-10px_rgba(28,25,23,0.65)] transition-colors hover:bg-[#C24D18]"
                asChild
              >
                <Link href={typeof pathname === "string" && pathname.startsWith("/en") ? "/en/login?redirect=%2Fen%2Forders" : "/login?redirect=/account/orders"}>
                  <LogIn className="mr-1.5 h-3.5 w-3.5" />
                  登录查看账号订单
                </Link>
              </Button>
            ) : null}

            <button
              type="button"
              onClick={openPublicSupport}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#E6D3C1] bg-white/85 px-3.5 text-xs font-semibold text-[#5C4B3E] shadow-[inset_0_1px_0_#fff] transition-colors hover:border-[#D96325]/50 hover:bg-white hover:text-[#C24D18]"
            >
              <Headphones className="h-3.5 w-3.5 text-[#D96325]" />
              <span>在线客服</span>
              <ArrowUpRight className="h-3 w-3 opacity-60" />
            </button>
          </div>
        </div>
      </header>

      {/* 主体区域：1:1 匹配骨架加载态 / 游客居中查单台 / 会员高定订单控制台 */}
      {loading && !(isSignedInMember && hasLoadedMemberOnce && ownerMatches) ? (
        (() => {
          const useMemberSkeleton =
            isSignedInMember || (!authReady && ordersLayoutHint.view === "member");
          const memberRowCount = Math.min(Math.max(ordersLayoutHint.count, 1), 6);
          if (!useMemberSkeleton) {
            return (
              <div
                data-testid="orders-loading-skeleton"
                data-orders-skeleton-variant="guest"
                role="status"
                aria-label="订单页面加载中"
                className={cn(
                  styles.panelGlass,
                  "flex min-h-[360px] min-w-0 flex-1 items-center justify-center rounded-[26px] px-4 py-6 sm:px-6"
                )}
              >
                <div className="w-full max-w-[540px] rounded-[24px] border border-[#EAD8C8]/75 bg-gradient-to-b from-white/88 to-[#FFFBF6]/80 p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.92)] sm:p-6">
                  <div className="catalog-placeholder mb-5 h-11 w-full rounded-full border border-[#EAD8C8]/75" />
                  <div className="mb-4 flex items-center gap-3">
                    <div className="catalog-placeholder h-10 w-10 shrink-0 rounded-xl border border-[#EAD8C8]/70" style={{ animationDelay: "55ms" }} />
                    <div className="flex-1 space-y-2">
                      <div className="catalog-placeholder h-4 w-40 rounded-md border border-[#EAD8C8]/70" style={{ animationDelay: "95ms" }} />
                      <div className="catalog-placeholder h-3 w-3/4 rounded-md border border-[#EAD8C8]/60" style={{ animationDelay: "135ms" }} />
                    </div>
                  </div>
                  <div className="space-y-3.5">
                    <div className="catalog-placeholder h-11 w-full rounded-xl border border-[#EAD8C8]/70" style={{ animationDelay: "175ms" }} />
                    <div className="catalog-placeholder h-11 w-full rounded-xl border border-[#EAD8C8]/70" style={{ animationDelay: "215ms" }} />
                    <div className="catalog-placeholder h-11 w-full rounded-full border border-[#EAD8C8]/75" style={{ animationDelay: "255ms" }} />
                  </div>
                </div>
              </div>
            );
          }

          return (
            <section
              data-testid="orders-loading-skeleton"
              data-orders-skeleton-variant={ordersLayoutHint.count === 0 ? "member-empty" : "member-list"}
              role="status"
              aria-label="订单列表加载中"
              className={cn(
                styles.panelGlass,
                "flex min-h-[360px] min-w-0 flex-1 flex-col overflow-hidden rounded-[26px]"
              )}
            >
              <div className="flex shrink-0 flex-col gap-3 border-b border-[#EAD8C8]/80 bg-white/45 px-4 py-3.5 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex items-center gap-1.5 overflow-hidden">
                  {[76, 66, 66, 66, 84].map((width, idx) => (
                    <div
                      key={idx}
                      className="catalog-placeholder h-8 shrink-0 rounded-full border border-[#EAD8C8]/70"
                      style={{ width: `${width}px`, animationDelay: `${idx * 45}ms` }}
                    />
                  ))}
                </div>
                <div
                  className="catalog-placeholder h-9 w-full rounded-full border border-[#EAD8C8]/70 lg:w-72 xl:w-80"
                  style={{ animationDelay: "160ms" }}
                />
              </div>

              {ordersLayoutHint.count === 0 ? (
                <div className="flex flex-1 items-center justify-center px-4 py-6 sm:px-6">
                  <div className="w-full max-w-[380px] rounded-[22px] border border-[#EAD8C8]/80 bg-white/75 px-7 py-8">
                    <div className="catalog-placeholder mx-auto h-12 w-12 rounded-2xl border border-[#EAD8C8]/70" />
                    <div className="catalog-placeholder mx-auto mt-4 h-4 w-28 rounded-md border border-[#EAD8C8]/70" style={{ animationDelay: "70ms" }} />
                    <div className="catalog-placeholder mx-auto mt-2.5 h-3 w-52 rounded-md border border-[#EAD8C8]/60" style={{ animationDelay: "130ms" }} />
                    <div className="mt-5 flex justify-center gap-2">
                      <div className="catalog-placeholder h-9 w-24 rounded-full border border-[#EAD8C8]/70" style={{ animationDelay: "180ms" }} />
                      <div className="catalog-placeholder h-9 w-28 rounded-full border border-[#EAD8C8]/70" style={{ animationDelay: "220ms" }} />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-1 flex-col gap-2.5 px-4 py-4 sm:px-6">
                  {Array.from({ length: memberRowCount }).map((_, index) => (
                    <div
                      key={index}
                      className="catalog-placeholder flex h-[84px] w-full items-center justify-between gap-4 rounded-2xl border border-[#EAD8C8]/75 px-4"
                      style={{ animationDelay: `${index * 70}ms` }}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <div className="h-10 w-10 shrink-0 rounded-xl bg-[#F3E5D7]/80" />
                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="h-3.5 w-48 max-w-[65%] rounded-md bg-[#EFE0D0]" />
                          <div className="h-3 w-36 max-w-[48%] rounded-md bg-[#F5EAE0]" />
                        </div>
                      </div>
                      <div className="hidden items-center gap-3 sm:flex">
                        <div className="h-5 w-16 rounded-full bg-[#F5EAE0]" />
                        <div className="h-5 w-20 rounded-md bg-[#EFE0D0]" />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          );
        })()
      ) : !showingOrderWorkspace ? (
        <div
          className={cn(
            styles.panelGlass,
            styles.orderScroll,
            "flex min-h-0 min-w-0 flex-1 overflow-y-auto rounded-[26px] px-4 py-6 sm:px-6",
            tokenOrder ? "items-start justify-center" : "items-center justify-center"
          )}
        >
          <div
            className={cn(
              "w-full",
              tokenOrder
                ? "grid max-w-[1020px] grid-cols-1 items-start gap-4 lg:grid-cols-[420px_minmax(0,1fr)]"
                : "mx-auto max-w-[540px]"
            )}
          >
            {/* 精炼居中高定查单卡（高度紧贴内容、静止态无生硬边框、悬停/聚焦显框） */}
            <section
              data-testid="guest-orders-query-card"
              className="w-full rounded-[24px] border border-transparent bg-gradient-to-b from-white/92 to-[#FFFBF6]/84 p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.94),0_18px_42px_-28px_rgba(124,82,43,0.28)] transition-colors duration-200 hover:border-[#dfbe9e]/80 sm:p-6"
            >
              {/* 黑曜石药丸滑块 Tab（与账号充值页右侧记录切换条严格同款） */}
              <div
                role="tablist"
                aria-label="游客查单方式"
                data-active-tab={guestQueryTab}
                className={cn(styles.modeTabs, "mb-5")}
              >
                <span aria-hidden="true" className={styles.modeIndicator} />
                <button
                  type="button"
                  role="tab"
                  aria-selected={guestQueryTab === "email"}
                  data-testid="order-query-tab-email"
                  onClick={() => {
                    setGuestQueryTab("email");
                    setTokenError("");
                  }}
                  className={cn(
                    "relative z-10 inline-flex h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[12.5px] font-semibold transition-colors duration-200 sm:gap-2 sm:px-4 sm:text-sm",
                    guestQueryTab === "email"
                      ? "text-white"
                      : "text-[#6B5A4D] hover:text-[#1C1917]"
                  )}
                >
                  <Mail className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
                  游客邮箱查单
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={guestQueryTab === "token"}
                  data-testid="order-query-tab-token"
                  onClick={() => {
                    setGuestQueryTab("token");
                    setGuestError("");
                  }}
                  className={cn(
                    "relative z-10 inline-flex h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[12.5px] font-semibold transition-colors duration-200 sm:gap-2 sm:px-4 sm:text-sm",
                    guestQueryTab === "token"
                      ? "text-white"
                      : "text-[#6B5A4D] hover:text-[#1C1917]"
                  )}
                >
                  <KeyRound className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
                  订单号+凭证查单
                </button>
              </div>

              {/* 纯 GPU 合成层滑动轨道：邮箱查单 <-> 凭证精准取卡 */}
              <div className="overflow-hidden">
                <div data-active-tab={guestQueryTab} className={styles.slideTrack}>
                  <div
                    aria-hidden={guestQueryTab !== "email"}
                    className={cn(
                      "w-1/2 shrink-0 pr-0.5 transition-opacity duration-200",
                      guestQueryTab === "email" ? "opacity-100" : "pointer-events-none opacity-30"
                    )}
                  >
                    <div className="mb-4 flex items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#FFF8F0] to-[#FBEAD6] text-[#D96325] shadow-[inset_0_1px_0_#fff]">
                        <Mail className="h-4.5 w-4.5" />
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-[15px] font-bold text-[#1C1917]">游客免登录邮箱查单</h2>
                        <p className="mt-0.5 text-xs leading-5 text-[#7A685B]">
                          输入下单邮箱并填入 6 位验证码，即可核对匹配订单与实时发货进度。
                        </p>
                      </div>
                    </div>

                    <form onSubmit={handleGuestInlineSubmit} className="space-y-3.5">
                      <div>
                        <label htmlFor="orders-guest-email" className="mb-1.5 block text-xs font-bold text-[#5C4B3E]">
                          下单邮箱
                        </label>
                        <div className="relative">
                          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9B8775]" />
                          <Input
                            id="orders-guest-email"
                            type="email"
                            value={guestEmailInput}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              setGuestEmailInput(nextVal);
                              if (otpSentEmail && nextVal.trim().toLowerCase() !== otpSentEmail) {
                                setGuestOtpCode("");
                                setOtpSentEmail("");
                              }
                              if (guestError) setGuestError("");
                            }}
                            placeholder="请输入下单时填写的邮箱地址"
                            className="h-11 rounded-2xl border-transparent bg-[#FAF5EE]/85 pl-10 text-sm text-[#1C1917] placeholder:text-[#A38F7E] transition-colors hover:border-[#dfbe9e] focus-visible:border-[#D96325] focus-visible:bg-white focus-visible:ring-[#D96325]/20"
                            autoComplete="email"
                          />
                        </div>
                      </div>

                      {/* 安全验证槽位：纯 GPU transform/opacity 切换，无 blur 掉帧 */}
                      <div className="relative min-h-[104px]">
                        {cfRequired ? (
                          <div
                            aria-hidden={showOtpInput}
                            className={cn(
                              "transition-[transform,opacity] duration-250 ease-out",
                              showOtpInput
                                ? "pointer-events-none absolute inset-0 -translate-y-1.5 opacity-0"
                                : "relative translate-y-0 opacity-100"
                            )}
                          >
                            <div className="rounded-2xl bg-[#FAF5EE]/80 p-3.5">
                              <div className="mb-1.5 flex items-center justify-between gap-2 text-xs font-semibold text-[#5C4B3E]">
                                <span>Cloudflare 人机验证</span>
                                <span className="text-[11px] font-normal text-[#8E7866]">
                                  通过后自动切入邮箱验证码
                                </span>
                              </div>
                              <TurnstileWidget
                                siteKey={turnstileSiteKey}
                                onVerify={handleGuestTurnstileVerify}
                                onExpire={() => {
                                  setTurnstileToken("");
                                }}
                                resetSignal={turnstileResetSignal}
                              />
                            </div>
                          </div>
                        ) : null}

                        <div
                          aria-hidden={!showOtpInput}
                          data-testid="guest-orders-otp-slot"
                          className={cn(
                            "transition-[transform,opacity] duration-250 ease-out",
                            showOtpInput
                              ? "relative translate-y-0 opacity-100"
                              : "pointer-events-none absolute inset-0 translate-y-1.5 opacity-0"
                          )}
                        >
                          <div className="rounded-2xl bg-[#FAF5EE]/80 p-3.5">
                            <div className="mb-2 flex items-center justify-between gap-2">
                              <label htmlFor="orders-guest-otp" className="text-xs font-bold text-[#5C4B3E]">
                                邮箱验证码
                              </label>
                              {cfRequired && hasTurnstileToken ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                                  <ShieldCheck className="h-3 w-3" />
                                  <span>人机验证已通过</span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOtpSentEmail("");
                                      resetGuestTurnstile();
                                    }}
                                    className="ml-0.5 text-emerald-600 underline hover:text-emerald-800"
                                  >
                                    重验
                                  </button>
                                </span>
                              ) : cfRequired && otpSentEmail ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOtpSentEmail("");
                                    resetGuestTurnstile();
                                  }}
                                  className="text-[11px] font-medium text-[#C24D18] underline hover:text-[#9A3A0E]"
                                >
                                  重新安全验证以重发
                                </button>
                              ) : (
                                <span className="text-[11px] text-[#8E7866]">需核验下单邮箱本人身份</span>
                              )}
                            </div>
                            <div className="flex gap-2">
                              <Input
                                id="orders-guest-otp"
                                type="text"
                                inputMode="numeric"
                                autoComplete="one-time-code"
                                maxLength={6}
                                tabIndex={showOtpInput ? 0 : -1}
                                value={guestOtpCode}
                                onChange={(e) => {
                                  setGuestOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6));
                                  if (guestError) setGuestError("");
                                }}
                                placeholder="请输入 6 位邮箱验证码"
                                className="h-10 rounded-xl border-transparent bg-white/95 font-mono text-sm tracking-[0.2em] text-[#1C1917] placeholder:font-sans placeholder:tracking-normal placeholder:text-[#A38F7E] transition-colors hover:border-[#dfbe9e] focus-visible:border-[#D96325]"
                              />
                              <Button
                                type="button"
                                variant="outline"
                                tabIndex={showOtpInput ? 0 : -1}
                                disabled={otpSending || otpCoolingDown || !showOtpInput || (cfRequired && !hasTurnstileToken)}
                                onClick={() => void handleSendGuestOtp()}
                                className="h-10 shrink-0 rounded-xl border-transparent bg-white/95 px-4 text-xs font-semibold text-[#C24D18] shadow-2xs transition-colors hover:border-[#dfbe9e] hover:bg-[#FFF6ED]"
                              >
                                {otpSending ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : otpCoolingDown ? (
                                  <CountdownTimer
                                    expiresAt={otpCooldownUntilMs}
                                    format="seconds"
                                    suffix=" 后重发"
                                    expiredText="获取验证码"
                                  />
                                ) : (
                                  "获取验证码"
                                )}
                              </Button>
                            </div>
                            {otpSentEmail ? (
                              <p className="mt-2 text-[11px] font-medium text-emerald-700">
                                验证码已发送至 {otpSentEmail}（10 分钟内有效），未收到请检查垃圾邮件箱。
                              </p>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                        <Button
                          type="submit"
                          className="h-11 flex-1 rounded-full bg-gradient-to-r from-[#D96325] to-[#BC4715] text-sm font-bold text-white shadow-[0_14px_24px_-14px_rgba(194,77,24,0.85)] transition-[filter,transform] hover:brightness-105"
                          disabled={guestSearching}
                        >
                          <Search className="mr-2 h-4 w-4" />
                          {guestSearching ? "查询中..." : "立即查询订单"}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          className="h-11 rounded-full border-transparent bg-[#FAF5EE]/85 px-5 text-xs font-semibold text-[#5C4B3E] transition-colors hover:border-[#dfbe9e] hover:bg-white"
                          onClick={openPublicSupport}
                        >
                          <Headphones className="mr-1.5 h-4 w-4 text-[#D96325]" />
                          联系客服
                        </Button>
                      </div>
                    </form>
                  </div>

                  <div
                    aria-hidden={guestQueryTab !== "token"}
                    className={cn(
                      "w-1/2 shrink-0 pl-0.5 transition-opacity duration-200",
                      guestQueryTab === "token" ? "opacity-100" : "pointer-events-none opacity-30"
                    )}
                  >
                    <div className="mb-4 flex items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#FFF8F0] to-[#FBEAD6] text-[#D96325] shadow-[inset_0_1px_0_#fff]">
                        <ShieldCheck className="h-4.5 w-4.5" />
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-[15px] font-bold text-[#1C1917]">凭证精准查单与一键取卡</h2>
                        <p className="mt-0.5 text-xs leading-5 text-[#7A685B]">
                          输入发货邮件中的订单号与 30 天安全凭证，免登录即可解锁并复制完整卡密。
                        </p>
                      </div>
                    </div>

                    <form onSubmit={handleTokenFormSubmit} className="space-y-3.5">
                      <div>
                        <label htmlFor="orders-token-order-no" className="mb-1.5 block text-xs font-bold text-[#5C4B3E]">
                          订单号
                        </label>
                        <Input
                          id="orders-token-order-no"
                          value={tokenOrderNoInput}
                          onChange={(e) => {
                            setTokenOrderNoInput(e.target.value);
                            if (tokenError) setTokenError("");
                          }}
                          placeholder="例如 JL202612..."
                          className="h-11 rounded-2xl border-transparent bg-[#FAF5EE]/85 font-mono text-sm text-[#1C1917] placeholder:font-sans placeholder:text-[#A38F7E] transition-colors hover:border-[#dfbe9e] focus-visible:border-[#D96325] focus-visible:bg-white"
                          autoComplete="off"
                        />
                      </div>
                      <div>
                        <label htmlFor="orders-token-secret" className="mb-1.5 block text-xs font-bold text-[#5C4B3E]">
                          安全查询凭证
                        </label>
                        <Input
                          id="orders-token-secret"
                          type="password"
                          value={tokenInput}
                          onChange={(e) => {
                            setTokenInput(e.target.value);
                            if (tokenError) setTokenError("");
                          }}
                          placeholder="请粘贴发货邮件中的安全查单凭证"
                          className="h-11 rounded-2xl border-transparent bg-[#FAF5EE]/85 font-mono text-sm text-[#1C1917] placeholder:font-sans placeholder:text-[#A38F7E] transition-colors hover:border-[#dfbe9e] focus-visible:border-[#D96325] focus-visible:bg-white"
                          autoComplete="off"
                        />
                        <p className="mt-1.5 text-[11px] leading-relaxed text-[#8E7866]">
                          点击发货邮件中的查单按钮会自动填入并解锁卡密；若遗失凭证请切回左侧「游客邮箱查单」。
                        </p>
                      </div>

                      <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                        <Button
                          type="submit"
                          className="h-11 flex-1 rounded-full bg-gradient-to-r from-[#D96325] to-[#BC4715] text-sm font-bold text-white shadow-[0_14px_24px_-14px_rgba(194,77,24,0.85)] transition-[filter,transform] hover:brightness-105"
                          disabled={tokenSearching}
                        >
                          {tokenSearching ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <KeyRound className="mr-2 h-4 w-4" />}
                          {tokenSearching ? "正在核验..." : "解锁查看订单与卡密"}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          className="h-11 rounded-full border-transparent bg-[#FAF5EE]/85 px-5 text-xs font-semibold text-[#5C4B3E] transition-colors hover:border-[#dfbe9e] hover:bg-white"
                          onClick={openPublicSupport}
                        >
                          <Headphones className="mr-1.5 h-4 w-4 text-[#D96325]" />
                          联系客服
                        </Button>
                      </div>
                    </form>
                  </div>
                </div>
              </div>

              {/* 紧凑 3 项安全与取卡微提示条（不额外占大块留白） */}
              <div
                data-testid="guest-orders-guide-panel"
                className="mt-5 grid grid-cols-1 gap-2 rounded-2xl bg-[#FAF5EE]/70 p-2.5 text-[11px] text-[#6B5A4D] sm:grid-cols-3"
              >
                <div className="flex items-center gap-1.5 rounded-xl bg-white/80 px-2.5 py-1.5">
                  <Mail className="h-3.5 w-3.5 shrink-0 text-[#D96325]" />
                  <span className="truncate font-medium">邮箱 6 位码查进度</span>
                </div>
                <div className="flex items-center gap-1.5 rounded-xl bg-white/80 px-2.5 py-1.5">
                  <KeyRound className="h-3.5 w-3.5 shrink-0 text-[#0F766E]" />
                  <span className="truncate font-medium">30 天凭证直取卡密</span>
                </div>
                <div className="flex items-center gap-1.5 rounded-xl bg-white/80 px-2.5 py-1.5">
                  <Lock className="h-3.5 w-3.5 shrink-0 text-[#5C4B3E]" />
                  <span className="truncate font-medium">单号防窥隐私保护</span>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#EAD8C8]/65 pt-3.5 text-xs text-[#7A685B]">
                <span>已有账号？登录后可统一查看历史全部订单与站内卡密</span>
                <Link
                  href={typeof pathname === "string" && pathname.startsWith("/en") ? "/en/login?redirect=%2Fen%2Forders" : "/login?redirect=/account/orders"}
                  className="inline-flex items-center gap-0.5 font-bold text-[#C24D18] transition-colors hover:text-[#9A380E]"
                >
                  <span>立即登录</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </section>

            {/* 凭证精准查单结果面板：查出订单时在右侧自然展开，未查出时不占空白 */}
            {tokenOrder ? (
              <section
                data-testid="guest-token-order-result"
                className={cn(
                  styles.guideGlass,
                  styles.orderScroll,
                  "flex min-h-0 min-w-0 flex-col rounded-[24px] p-5 sm:p-6"
                )}
              >
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#EAD8C8]/75 pb-3.5">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8E7866]">已核验订单号</div>
                    <button
                      type="button"
                      onClick={() => void copyOrderNo(tokenOrder.orderNo)}
                      className="mt-0.5 inline-flex items-center gap-1.5 font-mono text-base font-bold text-[#1C1917] transition-colors hover:text-[#C24D18]"
                    >
                      <span>{tokenOrder.orderNo}</span>
                      <Copy className="h-3.5 w-3.5 text-[#9B8775]" />
                    </button>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className={cn("inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold", guestStatusBadgeClass(tokenOrder.status))}>
                      {guestStatusLabel(tokenOrder.status)}
                    </span>
                    <span className="font-mono text-lg font-extrabold tabular-nums text-[#C24D18]">
                      {formatMoney(tokenOrder.totalAmount, tokenOrder.currency)}
                    </span>
                  </div>
                </div>

                <div className="mb-4 grid grid-cols-3 gap-1.5 rounded-2xl bg-white/80 p-2.5 text-[11px] sm:gap-2.5 sm:p-3 sm:text-xs">
                  <div>
                    <div className="text-[#8E7866]">支付状态</div>
                    <div className="mt-0.5 font-semibold text-[#1C1917]">{guestStatusLabel(tokenOrder.paymentStatus)}</div>
                  </div>
                  <div>
                    <div className="text-[#8E7866]">交付状态</div>
                    <div className="mt-0.5 font-semibold text-[#1C1917]">{guestStatusLabel(tokenOrder.deliveryStatus)}</div>
                  </div>
                  <div>
                    <div className="text-[#8E7866]">下单时间</div>
                    <div className="mt-0.5 font-mono text-[11.5px] font-semibold text-[#1C1917]">{formatDate(tokenOrder.createdAt)}</div>
                  </div>
                </div>

                <div className="mb-4 space-y-2 rounded-2xl bg-white/88 p-3.5">
                  {tokenOrder.items.map((item, idx) => (
                    <div key={`${tokenOrder.orderNo}-tok-${idx}`} className="flex items-start justify-between gap-3 text-sm">
                      <div className="min-w-0">
                        <div className="font-semibold text-[#1C1917]">{item.productName}</div>
                        {item.skuTitle ? <div className="mt-0.5 text-xs text-[#7A685B]">规格：{item.skuTitle}</div> : null}
                        {item.skuCode ? <div className="mt-0.5 font-mono text-[11px] text-[#9B8775]">SKU：{item.skuCode}</div> : null}
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-mono font-bold text-[#1C1917]">{formatMoney(item.lineTotal, tokenOrder.currency)}</div>
                        <div className="text-xs text-[#8E7866]">× {item.quantity}</div>
                      </div>
                    </div>
                  ))}
                </div>

                {Array.isArray(tokenOrder.deliveries) && tokenOrder.deliveries.length > 0 ? (() => {
                  const firstTokenItem = tokenOrder.items?.[0];
                  const tokenProductName = firstTokenItem?.productName || "数字礼品卡";
                  const tokenEsimItems = parseEsimDeliveryBlocks(
                    tokenOrder.deliveries.map((del, idx) => ({
                      id: del.id || `token-esim-${idx}`,
                      product_name: tokenProductName,
                      content: del.content,
                      delivered_at: del.deliveredAt,
                      delivery_note: del.deliveryNote,
                    })),
                    tokenProductName || "国际旅行流量 eSIM"
                  );

                  if (tokenEsimItems.length > 0) {
                    return (
                      <div className="mb-4">
                        <span className="sr-only">已解锁数字交付内容</span>
                        <EsimDeliveryView
                          compact
                          summary={{
                            orderNo: tokenOrder.orderNo,
                            productName: tokenProductName || "国际旅行流量 eSIM",
                          }}
                          items={tokenEsimItems}
                        />
                      </div>
                    );
                  }

                  const tokenGiftCards = isGiftCardOrderProduct({
                    productName: tokenProductName,
                    skuTitle: firstTokenItem?.skuTitle,
                  })
                    ? parseGiftCardDeliveries(
                        tokenOrder.deliveries.map((del, idx) => ({
                          id: del.id || `token-del-${idx}`,
                          product_name: tokenProductName,
                          content: del.content,
                          delivered_at: del.deliveredAt,
                          delivery_note: del.deliveryNote,
                        })),
                        tokenProductName,
                        Number(firstTokenItem?.unitPrice ?? tokenOrder.totalAmount)
                      )
                    : [];

                  if (tokenGiftCards.length > 0) {
                    const face = extractFaceValueParts(
                      `${tokenProductName} ${firstTokenItem?.skuTitle ?? ""}`,
                      Number(firstTokenItem?.unitPrice ?? tokenOrder.totalAmount)
                    );
                    return (
                      <div className="mb-4">
                        <span className="sr-only">已解锁数字交付内容</span>
                        <GiftCardDeliveryView
                          compact
                          summary={{
                            orderNo: tokenOrder.orderNo,
                            customerEmail: "已验证查单邮箱",
                            paymentMethodLabel: "在线支付",
                            purchasedAtLabel: formatDate(tokenOrder.createdAt),
                            productName: tokenProductName,
                            quantity: Math.max(1, Number(firstTokenItem?.quantity ?? tokenGiftCards.length) || 1),
                            unitFaceValueLabel: face.currency ? `${face.amount} ${face.currency} 面值` : face.amount,
                            totalAmountLabel: `¥${Number(tokenOrder.totalAmount ?? 0).toFixed(2)}`,
                          }}
                          cards={tokenGiftCards}
                        />
                      </div>
                    );
                  }

                  return (
                    <div className="mb-4 rounded-[20px] border border-[#241B15]/10 bg-gradient-to-b from-white/95 to-[#FCF8F3]/90 p-4 shadow-[0_10px_28px_-18px_rgba(36,27,21,0.2)]">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-2 text-[13.5px] font-bold text-[#1F1711]">
                          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-[#F08236] to-[#C85016] text-white">
                            <KeyRound className="h-3.5 w-3.5" />
                          </span>
                          <span>已解锁数字交付内容</span>
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            已解锁
                          </span>
                        </div>
                        <span className="text-[11px] font-medium text-[#8B7869]">请妥善保存，切勿泄露</span>
                      </div>
                      <div className="space-y-2.5">
                        {tokenOrder.deliveries.map((del, dIdx) => {
                          const visible = revealedDeliveryIds[del.id] ?? true;
                          const text = del.content || "";
                          return (
                            <div key={del.id || dIdx} className="rounded-[16px] border border-[#241B15]/8 bg-white/95 p-3.5 shadow-[0_4px_14px_-10px_rgba(36,27,21,0.16)]">
                              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-medium text-[#756456]">
                                  交付凭证 #{dIdx + 1} · {formatDate(del.deliveredAt)}
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    className="inline-flex h-7 items-center gap-1 rounded-full border border-[#241B15]/12 bg-[#FAF7F2] px-2.5 text-[11.5px] font-semibold text-[#3C2F25] transition hover:border-[#EA7D35]/40 hover:bg-white hover:text-[#C45C1D]"
                                    onClick={() => setRevealedDeliveryIds((prev) => ({ ...prev, [del.id]: !visible }))}
                                  >
                                    {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                                    {visible ? "隐藏" : "显示"}
                                  </button>
                                  <button
                                    type="button"
                                    className="inline-flex h-7 items-center gap-1 rounded-full bg-gradient-to-b from-[#EC7A30] to-[#CF5A19] px-3 text-[11.5px] font-semibold text-white shadow-xs transition hover:brightness-105"
                                    onClick={() => void handleCopyDeliveryContent(del.id, text)}
                                  >
                                    {copiedDeliveryId === del.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                                    {copiedDeliveryId === del.id ? "已复制" : "复制"}
                                  </button>
                                </div>
                              </div>
                              <pre className="min-h-[56px] max-h-[360px] overflow-auto whitespace-pre-wrap break-all rounded-2xl border border-[#241B15]/10 bg-[#FAF6F0]/90 px-3.5 py-2.5 font-mono text-[12.5px] leading-6 text-[#1F1711] select-all sidebar-scroll">
                                {visible ? text : "••••••••••••••••••••••••••••••••"}
                              </pre>
                              {del.deliveryNote ? (
                                <p className="mt-2 text-xs text-[#756456]">使用说明：{del.deliveryNote}</p>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })() : (
                  <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50/85 px-4 py-3 text-xs leading-5 text-amber-800">
                    {tokenOrder.status === "refunded" || tokenOrder.paymentStatus === "refunded"
                      ? "该订单已完成退款处理，无数字交付内容；如有疑问请联系在线客服。"
                      : tokenOrder.status === "cancelled" || tokenOrder.status === "expired"
                        ? "该订单已关闭或超时过期，未完成支付，无数字交付内容。"
                        : tokenOrder.status === "pending_payment" || tokenOrder.paymentStatus === "unpaid"
                          ? "该订单尚未完成支付，支付成功后系统将自动发货并展示交付内容。"
                          : "当前订单暂无可展示的数字交付内容（可能仍在自动发货处理中或属于人工交付），如有疑问请联系在线客服。"}
                  </div>
                )}

                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-[#EAD8C8]/75 pt-3 text-xs text-[#7A685B]">
                  <span>最近更新：{formatDate(tokenOrder.updatedAt)}</span>
                  <div className="flex flex-wrap items-center gap-2">
                    <WhiteLabelReceiptButton
                      order={tokenOrder}
                      allowRefunded={false}
                      label="英文电子收据"
                      className="h-8 rounded-full border-orange-200/90 bg-white/90 text-xs font-semibold text-[#9a3412] hover:bg-orange-50"
                    />
                    <Button type="button" variant="outline" size="sm" className="h-8 rounded-full border-transparent bg-white/85 text-xs hover:border-[#dfbe9e]" onClick={openPublicSupport}>
                      <Headphones className="mr-1.5 h-3.5 w-3.5 text-[#D96325]" />
                      联系客服
                    </Button>
                    <Button type="button" variant="ghost" size="sm" className="h-8 rounded-full text-xs text-[#7A685B] hover:bg-[#FAF1E6]" onClick={() => setTokenOrder(null)}>
                      收起结果
                    </Button>
                  </div>
                </div>
              </section>
            ) : null}
          </div>
        </div>
      ) : (
        <section
          className={cn(
            styles.panelGlass,
            "flex min-h-[360px] min-w-0 flex-1 flex-col overflow-hidden rounded-[26px]"
          )}
        >
          {/* 控制台顶部：一级订单大类（商城订单 / 接码订单）+ 二级状态筛选 + 实时订单搜索框 */}
          <div className="flex shrink-0 flex-col gap-3 border-b border-[#EAD8C8]/80 bg-white/45 px-4 py-3.5 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
            <div className={cn(styles.filterBar, "flex items-center gap-2 overflow-x-auto pb-0.5 lg:pb-0")}>
              <div
                ref={scopeSlider.containerRef}
                role="tablist"
                aria-label="订单类型切换"
                className="relative inline-flex shrink-0 items-center gap-1 rounded-full border border-[#F3CAA6] bg-[#FFF4EA] p-0.5"
              >
                {scopeSlider.indicator.visible ? (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "pointer-events-none absolute top-0.5 bottom-0.5 left-0 rounded-full border border-[#D96325] bg-gradient-to-r from-[#EA580C] to-[#D96325] shadow-[0_6px_14px_-8px_rgba(217,99,37,0.75)]",
                      scopeSlider.indicator.animated
                        ? "transition-[transform,width] duration-280 ease-apple motion-reduce:transition-none"
                        : ""
                    )}
                    style={{
                      width: `${scopeSlider.indicator.width}px`,
                      transform: `translate3d(${scopeSlider.indicator.left}px, 0, 0)`,
                    }}
                  />
                ) : null}
                {(
                  [
                    { key: "mall", label: "商城订单", count: scopeCounts.mall },
                    { key: "otp", label: "接码订单", count: scopeCounts.otp },
                  ] as Array<{ key: OrderScopeKey; label: string; count: number }>
                ).map((scopeTab) => {
                  const active = orderScope === scopeTab.key;
                  return (
                    <button
                      key={scopeTab.key}
                      ref={scopeSlider.setItemRef(scopeTab.key)}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      data-testid={`orders-scope-${scopeTab.key}`}
                      onClick={() => {
                        if (orderScope !== scopeTab.key) {
                          setOrderScope(scopeTab.key);
                          setStatusFilter("all");
                          setPage(1);
                        } else if (statusFilter !== "all") {
                          setStatusFilter("all");
                        }
                      }}
                      className={cn(
                        "relative z-10 inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition-colors duration-200",
                        active
                          ? scopeSlider.indicator.visible
                            ? "border-transparent bg-transparent text-white"
                            : "border-[#D96325] bg-gradient-to-r from-[#EA580C] to-[#D96325] text-white shadow-[0_6px_14px_-8px_rgba(217,99,37,0.75)]"
                          : "border-transparent bg-transparent text-[#9A4B24] hover:text-[#7C2D12]"
                      )}
                    >
                      <span>{scopeTab.label}</span>
                      <span
                        className={cn(
                          "rounded-full px-1.5 py-0.2 font-mono text-[10.5px] tabular-nums transition-colors duration-200",
                          active ? "bg-white/22 text-white" : "bg-[#FCE2C9] text-[#9A4B24]"
                        )}
                      >
                        {scopeTab.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <span className="h-4 w-px shrink-0 bg-[#E5D3C2]" aria-hidden="true" />

              <div role="tablist" aria-label="订单状态筛选" className="flex shrink-0 items-center gap-1.5">
                {(
                  [
                    { key: "completed", label: "已完成" },
                    { key: "pending_payment", label: "待支付" },
                    { key: "processing", label: "处理中" },
                    { key: "closed", label: "已关闭/退款" },
                  ] as Array<{ key: OrderFilterKey; label: string }>
                ).map((tab) => {
                  const active = statusFilter === tab.key;
                  const badgeCount = filterCounts[tab.key];
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      data-testid={`orders-status-filter-${tab.key}`}
                      onClick={() => setStatusFilter((curr) => (curr === tab.key ? "all" : tab.key))}
                      className={cn(
                        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors",
                        active
                          ? "border-[#1C1917] bg-[#1C1917] text-[#FFF9F2] shadow-[0_6px_14px_-8px_rgba(24,18,14,0.68)]"
                          : "border-[#E6D5C4] bg-white/85 text-[#5C4B3E] hover:border-[#CBB6A2] hover:bg-white hover:text-[#1C1917]"
                      )}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={cn(
                          "rounded-full px-1.5 py-0.2 font-mono text-[10.5px] tabular-nums",
                          active ? "bg-white/18 text-[#FFF9F2]" : "bg-[#F5ECE2] text-[#7A685B]"
                        )}
                      >
                        {badgeCount}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="relative w-full lg:w-72 xl:w-80">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 z-10 h-3.5 w-3.5 -translate-y-1/2 text-[#8E7866]" />
              <Input
                type="search"
                data-testid="member-orders-live-search"
                value={draftSearch}
                onChange={(event) => setDraftSearch(event.target.value)}
                onCompositionStart={() => {
                  searchComposingRef.current = true;
                }}
                onCompositionEnd={(event) => {
                  searchComposingRef.current = false;
                  scheduleMemberSearchCommit(event.currentTarget.value);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && draftSearch) {
                    event.preventDefault();
                    setDraftSearch("");
                    scheduleMemberSearchCommit("", true);
                  } else if (event.key === "Enter" && !searchComposingRef.current) {
                    event.preventDefault();
                    scheduleMemberSearchCommit(draftSearch, true);
                  }
                }}
                placeholder="搜索订单号、商品名称或规格..."
                aria-label="实时搜索订单"
                className="h-9 rounded-full border-[#E5D3C2] bg-white/95 pl-9 pr-8 text-xs text-[#1C1917] placeholder:text-[#9B8775] focus-visible:border-[#D96325] focus-visible:ring-[#D96325]/20 sm:text-[13px]"
              />
              {draftSearch ? (
                <button
                  type="button"
                  aria-label="清空订单搜索关键词"
                  onClick={() => {
                    setDraftSearch("");
                    scheduleMemberSearchCommit("", true);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-[#9B8775] transition-colors hover:bg-[#FFF0E0] hover:text-[#C24D18]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          </div>

          {/* 订单主体列表区 */}
          <div
            className={cn(
              styles.orderScroll,
              "flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-4 transition-opacity duration-200 sm:px-6",
              loading && "opacity-60"
            )}
          >
            {error ? (
              <div className="flex min-h-[260px] flex-1 items-center justify-center rounded-2xl border border-red-200/90 bg-red-50/80 p-6 text-sm text-red-700">
                <div className="text-center">
                  <div className="font-semibold">{error}</div>
                  <Button variant="outline" size="sm" className="mt-4 rounded-full bg-white" onClick={() => void loadOrders(true)}>
                    重新加载
                  </Button>
                </div>
              </div>
            ) : filteredRows.length === 0 ? (
              <div className="flex min-h-[280px] flex-1 items-center justify-center">
                <div className={cn(glass.empty, "w-full max-w-[380px] rounded-[22px] border border-[#EAD8C8] px-7 py-8 text-center")}>
                  <div className="mx-auto flex h-13 w-13 items-center justify-center rounded-2xl bg-gradient-to-br from-[#FFF9F2] to-[#FCE9D4] text-[#D96325] shadow-[inset_0_1px_0_#fff]">
                    <ClipboardList className="h-6 w-6" />
                  </div>
                  <h2 className="mt-4 text-lg font-bold text-[#1C1917]">
                    {appliedSearch
                      ? "未找到匹配订单"
                      : statusFilter !== "all"
                        ? "当前筛选下暂无订单"
                        : "暂无订单记录"}
                  </h2>
                  <p className="mt-1.5 text-xs leading-6 text-[#7A685B] sm:text-sm">
                    {appliedSearch
                      ? `没有找到包含「${appliedSearch}」的${orderScope === "otp" ? "接码订单" : "商城订单"}，请更换关键词或清空搜索条件。`
                      : statusFilter !== "all"
                        ? `当前页没有符合该状态的${orderScope === "otp" ? "接码订单" : "商城订单"}，可重置状态筛选查看完整记录。`
                        : orderScope === "otp"
                          ? "当前账号暂无接码订单记录（全球接码 / API 接码订单会独立归档在这里）。"
                          : "当前账号暂无商城订单记录，也可点击「邮箱订单查询」检索游客下单记录。"}
                  </p>
                  <div className="mt-5 flex flex-wrap justify-center gap-2">
                    {appliedSearch ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-9 rounded-full border-[#E6D3C1] bg-white px-4 text-xs font-semibold"
                        onClick={() => {
                          setDraftSearch("");
                          scheduleMemberSearchCommit("", true);
                        }}
                      >
                        清空搜索条件
                      </Button>
                    ) : statusFilter !== "all" ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-9 rounded-full border-[#E6D3C1] bg-white px-4 text-xs font-semibold"
                        onClick={() => setStatusFilter("all")}
                      >
                        查看全部{orderScope === "otp" ? "接码订单" : "商城订单"}
                      </Button>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-9 rounded-full border-[#E6D3C1] bg-white px-4 text-xs font-semibold"
                        onClick={() => setQueryOpen(true)}
                      >
                        按邮箱查单
                      </Button>
                    )}
                    <Button asChild size="sm" className="h-9 rounded-full bg-[#1C1917] px-5 text-xs font-semibold text-white hover:bg-[#C24D18]">
                      <Link href="/">浏览全部商品</Link>
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <div data-testid="orders-glass-table" className="space-y-2.5">
                {filteredRows.map((order) => {
                  const displayStatus = getUserOrderDisplayStatus(order);
                  const paymentAction = getBep20PaymentAction(order);
                  const isChainMethod = ["usdt_bep20", "usdt_trc20"].includes(String(order.payment_method ?? "").toLowerCase());
                  const canResumeNonChainPay =
                    !isChainMethod &&
                    normalizeOrderStatus(order.status) === "pending_payment" &&
                    normalizePaymentStatus(order.payment_status) === "unpaid";
                  const firstItem = order.order_items?.[0];
                  const productName = firstItem?.product_name ?? "订单商品";
                  const extraItemsCount = Math.max(0, (order.order_items?.length ?? 1) - 1);
                  const quantity = (order.order_items ?? []).reduce(
                    (sum, item) => sum + Number(item.quantity ?? 0),
                    0
                  );
                  const deliveryLabel = getDeliveryLabel(order.delivery_type ?? firstItem?.delivery_type);
                  const paymentMethodLabel = order.payment_method
                    ? formatOrderPaymentMethodLabel(order.payment_method)
                    : null;

                  return (
                    <article
                      key={order.id}
                      data-testid="order-list-card"
                      className={cn(
                        styles.orderRow,
                        "group grid grid-cols-1 gap-3 rounded-2xl px-4 py-3.5 sm:px-5 md:grid-cols-[minmax(0,1fr)_auto_auto_auto] md:items-center md:gap-5"
                      )}
                    >
                      {/* 第 1 段：完整商品信息 + 交付/支付微标 + 完整不截断订单号与下单时间 */}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3
                            className="min-w-0 text-[14px] font-bold leading-snug text-[#1C1917] sm:text-[14.5px]"
                            title={productName}
                          >
                            {productName}
                          </h3>
                          {extraItemsCount > 0 ? (
                            <span className="shrink-0 rounded-full border border-[#EAD8C8] bg-[#FAF4EC] px-2 py-0.5 text-[10.5px] font-semibold text-[#6B5A4D]">
                              等 {extraItemsCount + 1} 项
                            </span>
                          ) : null}
                          <span className="shrink-0 rounded-full border border-[#EAD8C8]/90 bg-[#FFF9F2] px-2 py-0.5 text-[10.5px] font-medium text-[#7A685B]">
                            {deliveryLabel}
                          </span>
                          {paymentMethodLabel ? (
                            <span className="shrink-0 rounded-full border border-[#EAD8C8]/75 bg-white/85 px-2 py-0.5 text-[10.5px] font-medium text-[#6B5A4D]">
                              {paymentMethodLabel}
                            </span>
                          ) : null}
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#8E7866]">
                          <button
                            type="button"
                            onClick={() => void copyOrderNo(order.order_no)}
                            title={`复制完整订单号：${order.order_no}`}
                            className="inline-flex items-center gap-1.5 rounded-md font-mono text-[11.5px] font-semibold text-[#5C4B3E] transition-colors hover:text-[#C24D18]"
                          >
                            <span>{order.order_no}</span>
                            <Copy className="h-3 w-3 opacity-45 transition-opacity group-hover:opacity-100" />
                          </button>

                          <span aria-hidden="true" className="hidden text-[#D6C4B4] sm:inline">·</span>

                          <span className="inline-flex items-center gap-1 font-mono text-[11.5px] tabular-nums text-[#8E7866]">
                            <Clock className="h-3 w-3 opacity-70" />
                            {formatDate(order.created_at)}
                          </span>
                        </div>
                      </div>

                      {/* 第 2 段：数量与实付金额（金融视觉锚点） */}
                      <div className="flex items-baseline justify-between gap-2 border-t border-[#F1E6DB] pt-2.5 md:block md:min-w-[104px] md:border-0 md:pt-0 md:text-right">
                        <div className="text-[11px] font-medium text-[#8E7866] md:hidden">订单金额</div>
                        <div className="flex items-baseline gap-2 md:block">
                          <div className="font-mono text-[15px] font-extrabold tabular-nums text-[#C24D18]">
                            {formatMoney(order.total_amount)}
                          </div>
                          <div className="font-mono text-[11px] text-[#8E7866]">
                            共 {quantity || 1} 件
                          </div>
                        </div>
                      </div>

                      {/* 第 3 段：语义状态徽章 */}
                      <div className="flex items-center justify-between md:min-w-[88px] md:justify-center">
                        <span className="text-[11px] font-medium text-[#8E7866] md:hidden">订单状态</span>
                        <Badge
                          variant="outline"
                          className={cn("whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold", displayStatus.className)}
                        >
                          {displayStatus.label}
                        </Badge>
                      </div>

                      {/* 第 4 段：操作按钮 */}
                      <div className="flex flex-wrap items-center justify-end gap-1.5 sm:flex-nowrap sm:whitespace-nowrap">
                        {paymentAction && paymentAction.kind !== "renew" ? (
                          <Button
                            asChild
                            size="sm"
                            className="h-8 rounded-full bg-gradient-to-r from-[#D96325] to-[#BC4715] px-3.5 text-xs font-semibold text-white hover:brightness-105"
                          >
                            <Link href={`/payment?order=${encodeURIComponent(order.order_no)}`}>{paymentAction.label}</Link>
                          </Button>
                        ) : canResumeNonChainPay ? (
                          <Button
                            asChild
                            size="sm"
                            className="h-8 rounded-full bg-[#1C1917] px-3.5 text-xs font-semibold text-white hover:bg-[#C24D18]"
                          >
                            <Link href={`/payment?order=${encodeURIComponent(order.order_no)}`}>继续支付</Link>
                          </Button>
                        ) : null}
                        {(() => {
                          const otpHref = getOrderOtpWorkspaceHref(order);
                          if (!otpHref) return null;
                          return (
                            <Button
                              asChild
                              size="sm"
                              className="h-8 rounded-full bg-gradient-to-r from-[#df7334] to-[#ea580c] px-3 text-xs font-semibold text-white hover:brightness-105"
                            >
                              <Link href={otpHref}>进入接码工作台</Link>
                            </Button>
                          );
                        })()}
                        {isOrderCancellableByMember(order, paymentAction) ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={cancellingOrderNo === order.order_no}
                            className="h-8 rounded-full border-rose-200 bg-rose-50/75 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100 hover:text-rose-800"
                            onClick={() => setCancelTargetOrder(order)}
                          >
                            {cancellingOrderNo === order.order_no ? "取消中..." : "取消订单"}
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 rounded-full border-[#E6D3C1] bg-[#FFF8F1] px-3.5 text-xs font-semibold text-[#B4531A] transition-colors hover:border-[#D96325]/60 hover:bg-[#FCEBD9] hover:text-[#9A3A0B]"
                          onClick={() => setSelectedOrder(order)}
                        >
                          查看详情
                          <ChevronRight className="ml-0.5 h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* 底部柔和暖瓷分页栏 */}
          {isSignedInMember ? (
            <footer className="flex min-h-[50px] shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[#EAD8C8]/80 bg-white/45 px-5 py-2.5 text-xs text-[#7A685B] sm:px-6">
              <span className="font-medium">
                {`共 ${count} 条${orderScope === "otp" ? "接码订单" : "商城订单"}${statusFilter !== "all" ? ` · 当前筛选显示 ${filteredRows.length} 条` : ""}`}
              </span>
              <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 rounded-full border-[#E3D0BE] bg-white/85 px-3 text-[11.5px] font-semibold text-[#3D2E24] hover:bg-white"
                    disabled={page <= 1}
                    onClick={() => setPage((value) => Math.max(1, value - 1))}
                  >
                    上一页
                  </Button>
                  <span className="px-2 font-mono text-[11.5px] font-bold tabular-nums text-[#5C4B3E]">
                    {page} / {totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 rounded-full border-[#E3D0BE] bg-white/85 px-3 text-[11.5px] font-semibold text-[#3D2E24] hover:bg-white"
                    disabled={page >= totalPages}
                    onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
                  >
                    下一页
                  </Button>
                </div>
            </footer>
          ) : null}
        </section>
      )}

      <OrderEmailQueryDialog
        key={`query-${identity.epoch}-${isSignedInMember ? "member" : "guest"}`}
        open={queryOpen}
        isSignedInMember={isSignedInMember}
        detailModalOpen={Boolean(selectedOrder || selectedGuestOrder || selectedGuestReceiptOrder)}
        initialEmail={guestInitialEmail}
        initialGuestOrders={guestInitialOrders}
        onClose={() => {
          setQueryOpen(false);
          setSelectedOrder(null);
          setSelectedGuestOrder(null);
          setSelectedGuestReceiptOrder(null);
        }}
        onCopyOrderNo={copyOrderNo}
        onViewMemberOrder={(order) => setSelectedOrder(order)}
        onViewGuestOrder={(order) => setSelectedGuestOrder(order)}
        onOpenGuestReceipt={(order) => setSelectedGuestReceiptOrder(order)}
      />

      <UserOrderDrawer
        key={`detail-${identity.epoch}`}
        order={ownerMatches ? selectedOrder : null}
        stacked={queryOpen}
        onClose={() => setSelectedOrder(null)}
        onCopyOrderNo={copyOrderNo}
        onOrderUpdated={refreshSelectedOrder}
        onRequestCancel={(order) => setCancelTargetOrder(order)}
        cancellingOrderNo={cancellingOrderNo}
      />

      <GlassConfirmDialog
        open={Boolean(cancelTargetOrder)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !cancellingOrderNo) setCancelTargetOrder(null);
        }}
        title="确认取消待支付订单？"
        description={
          cancelTargetOrder
            ? `取消后订单 ${cancelTargetOrder.order_no} 将立即关闭并释放锁定库存，如需购买请重新下单。`
            : ""
        }
        confirmLabel={cancellingOrderNo ? "正在取消..." : "确认取消"}
        cancelLabel="暂不取消"
        variant="destructive"
        loading={Boolean(cancellingOrderNo)}
        onConfirm={handleConfirmCancelOrder}
      />

      <GuestOrderDetailModal
        order={selectedGuestOrder}
        onClose={() => setSelectedGuestOrder(null)}
        onCopyOrderNo={copyOrderNo}
      />

      <WhiteLabelReceiptModal
        open={Boolean(selectedGuestReceiptOrder)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setSelectedGuestReceiptOrder(null);
        }}
        order={selectedGuestReceiptOrder}
        allowRefunded={false}
      />
    </div>
  );
}

function OrderEmailQueryDialog({
  open,
  isSignedInMember,
  detailModalOpen,
  initialEmail,
  initialGuestOrders,
  onClose,
  onCopyOrderNo,
  onViewMemberOrder,
  onViewGuestOrder,
  onOpenGuestReceipt,
}: {
  open: boolean;
  isSignedInMember: boolean;
  detailModalOpen: boolean;
  initialEmail: string;
  initialGuestOrders: GuestLookupOrder[] | null;
  onClose: () => void;
  onCopyOrderNo: (orderNo: string) => void | Promise<void>;
  onViewMemberOrder: (order: OrderRecord) => void;
  onViewGuestOrder: (order: GuestLookupOrder) => void;
  onOpenGuestReceipt: (order: GuestLookupOrder) => void;
}) {
  const [email, setEmail] = useState("");
  const [queryEmail, setQueryEmail] = useState("");
  const [memberOrders, setMemberOrders] = useState<OrderRecord[]>([]);
  const [guestOrders, setGuestOrders] = useState<GuestLookupOrder[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const queryRequest = useRef<AbortController | null>(null);
  useEffect(() => () => { queryRequest.current?.abort(); queryRequest.current = null; }, []);

  useEffect(() => {
    if (open && !isSignedInMember && initialEmail && initialGuestOrders !== null) {
      setEmail(initialEmail);
      setQueryEmail(initialEmail);
      setGuestOrders(initialGuestOrders);
      setCount(initialGuestOrders.length);
      setSubmitted(true);
      setError("");
      setLoading(false);
    }
  }, [open, isSignedInMember, initialEmail, initialGuestOrders]);

  const totalPages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const normalizedEmail = email.trim().toLowerCase();

  const queryOrders = useCallback(
    async (targetPage = page, emailToQuery = queryEmail) => {
      queryRequest.current?.abort();
      const controller = new AbortController();
      queryRequest.current = controller;
      const isCurrent = () => queryRequest.current === controller && !controller.signal.aborted;
      if (!emailToQuery) {
        setError("请输入下单邮箱");
        setMemberOrders([]);
        setGuestOrders([]);
        setCount(0);
        return;
      }

      if (!isSignedInMember) {
        setError("游客查单需要重新通过邮箱验证码验证。请返回上一页重新获取验证码查询。");
        return;
      }

      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          pageSize: String(PAGE_SIZE),
          email: emailToQuery,
        });
        const response = await fetch(`/api/orders?${params.toString()}`, { cache: "no-store", signal: controller.signal });
        const result = (await response.json().catch(() => null)) as {
          orders?: OrderRecord[];
          count?: number;
          error?: string;
        } | null;
        if (!isCurrent()) return;

        if (response.status === 401) {
          throw new Error("登录状态已失效，请重新登录。");
        }

        if (!response.ok) {
          throw new Error(result?.error ?? "订单查询失败");
        }

        setMemberOrders(result?.orders ?? []);
        setCount(Number(result?.count ?? 0));
      } catch (queryError) {
        if (!isCurrent()) return;
        setError(getOrderErrorMessage(queryError, "订单查询失败，请稍后重试"));
        setMemberOrders([]);
        setCount(0);
      } finally {
        if (isCurrent()) { setLoading(false); queryRequest.current = null; }
      }
    },
    [isSignedInMember, page, queryEmail]
  );

  useEffect(() => {
    if (!open || !queryEmail || !isSignedInMember) return;
    void queryOrders(page);
  }, [open, page, queryEmail, isSignedInMember, queryOrders]);

  useEffect(() => {
    if (open) return;
    queryRequest.current?.abort(); queryRequest.current = null;
    setLoading(false);
    setEmail("");
    setMemberOrders([]);
    setGuestOrders([]);
    setCount(0);
    setPage(1);
    setQueryEmail("");
    setError("");
    setSubmitted(false);
  }, [open]);

  if (!open) return null;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    if (!normalizedEmail) {
      setError("请输入下单邮箱");
      setMemberOrders([]);
      setGuestOrders([]);
      setCount(0);
      setQueryEmail("");
      return;
    }
    if (!isSignedInMember) {
      setQueryEmail(normalizedEmail);
      setPage(1);
      void queryOrders(1, normalizedEmail);
      return;
    }
    const shouldQueryNow = queryEmail === normalizedEmail && page === 1;
    setQueryEmail(normalizedEmail);
    setPage(1);
    if (shouldQueryNow) {
      void queryOrders(1, normalizedEmail);
    }
  }

  const displayedGuestOrders = guestOrders.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const activeCount = isSignedInMember ? memberOrders.length : displayedGuestOrders.length;

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !detailModalOpen) onClose();
      }}
    >
      <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className={styles.overlay} />
      <DialogPrimitive.Content
        data-testid="order-email-query-dialog"
        onInteractOutside={(event) => {
          if (detailModalOpen) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          if (detailModalOpen) event.preventDefault();
        }}
        onEscapeKeyDown={(event) => {
          if (detailModalOpen) event.preventDefault();
        }}
        className={cn(styles.queryDialog, "flex min-w-0 flex-col overflow-hidden")}
      >
        <div className={cn(styles.dialogHeader, "flex shrink-0 items-start justify-between gap-4 border-b px-5 py-4")}>
          <div>
            <DialogPrimitive.Title className="text-lg font-semibold text-slate-950">订单查询</DialogPrimitive.Title>
            <DialogPrimitive.Description className="mt-1 text-sm text-muted-foreground">
              {isSignedInMember
                ? "输入下单邮箱，查询匹配的订单记录；点击查看详情可在上层弹窗预览，点空白即可返回本列表。"
                : `邮箱 ${queryEmail || "—"} 下的订单列表；点击查看详情可在上层弹窗查看，点空白处返回本列表。`}
            </DialogPrimitive.Description>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={styles.dialogCloseBtn}
            aria-label="关闭订单查询"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {isSignedInMember ? (
          <form onSubmit={handleSubmit} className="flex shrink-0 flex-col gap-3 border-b px-5 py-4">
            <div className="flex flex-col gap-3 md:flex-row">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  type="email"
                  placeholder="输入下单邮箱"
                  className="pl-9"
                />
              </div>
              <Button type="submit" disabled={loading}>
                {loading ? "查询中..." : "查询"}
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-orange-50/35 px-5 py-3 text-xs text-slate-600">
            <div className="flex min-w-0 items-center gap-2">
              <Mail className="h-4 w-4 shrink-0 text-primary" />
              <span className="truncate">
                当前查询邮箱：<strong className="font-mono text-slate-900">{queryEmail || "—"}</strong>
              </span>
            </div>
            <Button type="button" variant="outline" size="sm" className="h-8 rounded-lg bg-white text-xs" onClick={onClose}>
              更换邮箱重查
            </Button>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-hidden px-5 py-4">
          {loading ? (
            <div className="space-y-2.5">
              {Array.from({ length: 6 }).map((_, index) => (
                <div key={index} className="h-12 rounded-xl bg-slate-100" />
              ))}
            </div>
          ) : error ? (
            <div className="flex h-full items-center justify-center rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
              <div className="text-center">
                <div>{error}</div>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-4"
                  onClick={() => {
                    if (!isSignedInMember) {
                      onClose();
                      return;
                    }
                    void queryOrders(page, queryEmail);
                  }}
                >
                  {!isSignedInMember ? "返回重新验证邮箱" : "重试"}
                </Button>
              </div>
            </div>
          ) : !submitted ? (
            <div className="flex h-full items-center justify-center rounded-xl border border-dashed bg-slate-50 text-sm text-muted-foreground">
              请输入邮箱后查询订单。
            </div>
          ) : activeCount === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-orange-200 bg-orange-50/50 p-6 text-center text-sm text-muted-foreground">
              <div>当前邮箱下没有可显示的订单。</div>
              <Button type="button" variant="outline" size="sm" onClick={openPublicSupport}>
                <Headphones className="mr-1.5 h-3.5 w-3.5" />
                联系在线客服核查
              </Button>
            </div>
          ) : (
            <div className={cn(glass.table, styles.list, "h-full overflow-auto rounded-2xl border")}>
              <table className="w-full min-w-[940px] table-fixed text-sm">
                  <colgroup>
                    <col className="w-[16%]" />
                    <col className="w-[27%]" />
                    <col className="w-[6%]" />
                    <col className="w-[8%]" />
                    <col className="w-[10%]" />
                    <col className="w-[15%]" />
                    <col className="w-[18%]" />
                  </colgroup>
                <thead className="sticky top-0 z-10 bg-slate-50 text-xs text-muted-foreground">
                  <tr className="border-b">
                    <th className="whitespace-nowrap px-3 py-3 text-center align-middle">订单编号</th>
                    <th className="whitespace-nowrap px-3 py-3 text-center align-middle">商品名称</th>
                    <th className="whitespace-nowrap px-3 py-3 text-center align-middle">数量</th>
                    <th className="whitespace-nowrap px-3 py-3 text-center align-middle">金额</th>
                    <th className="whitespace-nowrap px-3 py-3 text-center align-middle">状态</th>
                    <th className="whitespace-nowrap px-3 py-3 text-center align-middle">下单时间</th>
                    <th className="whitespace-nowrap px-3 py-3 text-center align-middle">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {isSignedInMember
                    ? memberOrders.map((order) => {
                        const firstItem = order.order_items?.[0];
                        const productName = firstItem?.product_name ?? "订单商品";
                        const quantity = (order.order_items ?? []).reduce(
                          (sum, item) => sum + Number(item.quantity ?? 0),
                          0
                        );
                        const displayStatus = getUserOrderDisplayStatus(order);

                        return (
                          <tr key={order.id} className="border-b hover:bg-slate-50">
                            <td data-label="订单编号" className="whitespace-nowrap px-3 py-2.5 text-center align-middle font-mono text-xs">
                              <button
                                type="button"
                                onClick={() => onCopyOrderNo(order.order_no)}
                                title={order.order_no}
                                className="inline-flex max-w-full items-center justify-center gap-1 rounded px-1 py-0.5 hover:bg-muted"
                              >
                                <span className="min-w-0 truncate">{order.order_no}</span>
                                <Clipboard className="h-3 w-3 shrink-0" />
                              </button>
                            </td>
                            <td data-label="商品名称" className="px-3 py-2.5 text-center align-middle font-medium">
                              <div className="mx-auto max-w-[260px] truncate whitespace-nowrap" title={productName}>
                                {productName}
                              </div>
                            </td>
                            <td data-label="数量" className="whitespace-nowrap px-3 py-2.5 text-center align-middle">{quantity || 1}</td>
                            <td data-label="金额" className="whitespace-nowrap px-3 py-2.5 text-center align-middle font-semibold text-primary">
                              {formatMoney(order.total_amount)}
                            </td>
                            <td data-label="状态" className="px-3 py-2.5 text-center align-middle">
                              <Badge variant="outline" className={cn("whitespace-nowrap text-xs", displayStatus.className)}>
                                {displayStatus.label}
                              </Badge>
                            </td>
                            <td data-label="下单时间" className="whitespace-nowrap px-3 py-2.5 text-center align-middle text-muted-foreground">
                              {formatDate(order.created_at)}
                            </td>
                            <td data-label="操作" className="px-3 py-2.5 text-center align-middle">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => onViewMemberOrder(order)}
                              >
                                查看详情
                              </Button>
                            </td>
                          </tr>
                        );
                      })
                    : displayedGuestOrders.map((order) => {
                        const firstItem = order.items?.[0];
                        const productName = firstItem?.productName ?? "订单商品";
                        const quantity = (order.items ?? []).reduce(
                          (sum, item) => sum + Number(item.quantity ?? 0),
                          0
                        );
                        return (
                          <tr key={order.orderNo} className="border-b hover:bg-slate-50">
                            <td data-label="订单编号" className="whitespace-nowrap px-3 py-2.5 text-center align-middle font-mono text-xs">
                              <button
                                type="button"
                                onClick={() => onCopyOrderNo(order.orderNo)}
                                title={order.orderNo}
                                className="inline-flex max-w-full items-center justify-center gap-1 rounded px-1 py-0.5 hover:bg-muted"
                              >
                                <span className="min-w-0 truncate">{order.orderNo}</span>
                                <Clipboard className="h-3 w-3 shrink-0" />
                              </button>
                            </td>
                            <td data-label="商品名称" className="px-3 py-2.5 text-center align-middle font-medium">
                              <div className="mx-auto max-w-[260px] truncate whitespace-nowrap" title={productName}>
                                {productName}
                              </div>
                            </td>
                            <td data-label="数量" className="whitespace-nowrap px-3 py-2.5 text-center align-middle">{quantity || 1}</td>
                            <td data-label="金额" className="whitespace-nowrap px-3 py-2.5 text-center align-middle font-semibold text-primary">
                              {formatMoney(order.totalAmount, order.currency)}
                            </td>
                            <td data-label="状态" className="px-3 py-2.5 text-center align-middle">
                              <Badge variant="outline" className={cn("whitespace-nowrap text-xs", guestStatusBadgeClass(order.status))}>
                                {guestStatusLabel(order.status)}
                              </Badge>
                            </td>
                            <td data-label="下单时间" className="whitespace-nowrap px-3 py-2.5 text-center align-middle text-muted-foreground">
                              {formatDate(order.createdAt)}
                            </td>
                            <td data-label="操作" className="px-3 py-2.5 text-center align-middle">
                              {(() => {
                                const orderWithEmail =
                                  queryEmail && !order.customerEmail
                                    ? { ...order, customerEmail: queryEmail }
                                    : order;
                                const canOpenReceipt = isOrderEligibleForWhiteLabelReceipt(orderWithEmail, {
                                  allowRefunded: false,
                                });
                                return (
                                  <div className="inline-flex flex-wrap items-center justify-center gap-1.5">
                                    {canOpenReceipt ? (
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        data-testid="guest-list-white-label-receipt-btn"
                                        onClick={() => onOpenGuestReceipt(orderWithEmail)}
                                        className="h-7 whitespace-nowrap border-orange-200/90 bg-white px-2.5 text-xs font-semibold text-[#9a3412] hover:bg-orange-50"
                                      >
                                        <FileText className="mr-1 h-3.5 w-3.5" />
                                        英文收据
                                      </Button>
                                    ) : null}
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => onViewGuestOrder(orderWithEmail)}
                                    >
                                      查看详情
                                    </Button>
                                  </div>
                                );
                              })()}
                            </td>
                          </tr>
                        );
                      })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t px-5 py-3 text-sm text-muted-foreground">
          <span>共 {count} 条订单</span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1 || loading || !queryEmail}
              onClick={() => setPage((value) => Math.max(1, value - 1))}
            >
              上一页
            </Button>
            <span>
              第 {page} / {totalPages} 页
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages || loading || !queryEmail}
              onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
            >
              下一页
            </Button>
          </div>
        </div>
      </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function GuestOrderDetailModal({
  order: requestedOrder,
  onClose,
  onCopyOrderNo,
}: {
  order: GuestLookupOrder | null;
  onClose: () => void;
  onCopyOrderNo: (orderNo: string) => void;
}) {
  const [closingOrder, setClosingOrder] = useState<GuestLookupOrder | null>(null);
  useEffect(() => {
    if (requestedOrder) setClosingOrder(requestedOrder);
    else if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) setClosingOrder(null);
  }, [requestedOrder]);
  const order = requestedOrder ?? closingOrder;
  if (!order) return null;

  return (
    <DialogPrimitive.Root open={Boolean(requestedOrder)} onOpenChange={(nextOpen) => { if (!nextOpen) onClose(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className={cn(styles.overlay, styles.detailOverlay)} />
        <DialogPrimitive.Content
          asChild
          onAnimationEnd={(event) => {
            if (event.target === event.currentTarget && event.currentTarget.dataset.state === "closed") {
              setClosingOrder(null);
            }
          }}
        >
          <aside
            data-testid="guest-order-detail-modal"
            className={cn(styles.detailDialog, styles.detailDialogTop, "flex min-w-0 flex-col overflow-hidden")}
          >
            <div className={cn(styles.dialogHeader, "flex min-w-0 max-w-full shrink-0 items-center justify-between gap-3 overflow-hidden border-b px-4 py-3.5 sm:gap-4 sm:px-5 sm:py-5 md:px-7")}>
              <div className="flex min-w-0 flex-1 items-center gap-3 overflow-hidden">
                <span aria-hidden="true" className={cn(glass.icon, "h-10 w-10 sm:h-11 sm:w-11")}>
                  <ClipboardList className="h-5 w-5" strokeWidth={1.6} />
                </span>
                <div className="min-w-0">
                  <DialogPrimitive.Title className="whitespace-nowrap text-base font-semibold text-slate-950 sm:text-lg">订单详情</DialogPrimitive.Title>
                  <DialogPrimitive.Description className="sr-only">查看游客订单商品、金额与状态信息。</DialogPrimitive.Description>
                  <button
                    type="button"
                    onClick={() => onCopyOrderNo(order.orderNo)}
                    className="mt-1 inline-flex max-w-full items-center gap-2 overflow-hidden rounded px-1 py-0.5 font-mono text-xs text-slate-500 hover:bg-muted"
                  >
                    <span className="min-w-0 truncate">{order.orderNo}</span>
                    <Clipboard className="h-3 w-3 shrink-0" />
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className={styles.dialogCloseBtn}
                aria-label="关闭订单详情"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className={cn(styles.detailBody, "flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-x-hidden overflow-y-auto overscroll-contain px-4 py-5 md:px-7 md:py-6 [&>*]:min-w-0 [&>*]:max-w-full [&>*]:shrink-0")}>
              {order.status === "pending_payment" && order.paymentStatus !== "paid" ? (
                <Button asChild className="w-full">
                  <Link href={`/payment?order=${encodeURIComponent(order.orderNo)}`}>前往支付</Link>
                </Button>
              ) : null}

              <section className={cn(styles.section, "min-w-0 max-w-full overflow-hidden rounded-2xl border")}>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#241B15]/8 bg-[#FAF6F0]/65 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className={cn("text-xs font-semibold", guestStatusBadgeClass(order.status))}>
                      {guestStatusLabel(order.status)}
                    </Badge>
                    <span className="inline-flex items-center rounded-full border border-[#241B15]/10 bg-white/90 px-2.5 py-0.5 text-[11.5px] font-medium text-[#5A4638]">
                      支付：{guestStatusLabel(order.paymentStatus)}
                    </span>
                  </div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-[11px] text-[#8B7869]">订单金额</span>
                    <span className="text-lg font-extrabold tabular-nums text-primary">
                      {formatMoney(order.totalAmount, order.currency)}
                    </span>
                  </div>
                </div>
                <div className="divide-y divide-[#241B15]/6">
                  {order.items.map((item, idx) => (
                    <div key={`${order.orderNo}-${idx}`} className="flex items-center justify-between gap-3 px-4 py-3.5 text-sm">
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold text-slate-950" title={item.productName}>{item.productName}</div>
                        {item.skuTitle ? (
                          <div className="mt-1 truncate text-xs text-muted-foreground">规格：{item.skuTitle}</div>
                        ) : null}
                        {item.skuCode ? (
                          <div className="mt-0.5 truncate text-xs text-muted-foreground">SKU：{item.skuCode}</div>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-2 text-xs">
                        {order.items.length > 1 || item.quantity > 1 ? (
                          <span className="font-semibold tabular-nums text-primary">{formatMoney(item.lineTotal, order.currency)}</span>
                        ) : null}
                        <span className="rounded-full bg-[#F5EFE7] px-2.5 py-0.5 font-semibold text-[#5A4638]">× {item.quantity}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <section className={cn(styles.section, "rounded-2xl border p-4 text-sm")}>
                <div className="mb-3 font-semibold">订单信息</div>
                <div className="grid gap-3 md:grid-cols-2">
                  <InfoLine label="交付状态" value={guestStatusLabel(order.deliveryStatus)} />
                  <InfoLine label="下单时间" value={formatDate(order.createdAt)} />
                  <InfoLine label="最近更新" value={formatDate(order.updatedAt)} />
                </div>
              </section>

              {Array.isArray(order.deliveries) && order.deliveries.length > 0 ? (
                (() => {
                  const firstGuestItem = order.items[0];
                  const guestEsimItems = parseEsimDeliveryBlocks(
                    order.deliveries.map((d) => ({
                      id: d.id,
                      product_name: firstGuestItem?.productName || "国际旅行流量 eSIM",
                      content: d.content,
                      delivery_note: d.deliveryNote,
                      delivered_at: d.deliveredAt,
                    })),
                    firstGuestItem?.productName || "国际旅行流量 eSIM"
                  );

                  if (guestEsimItems.length > 0) {
                    return (
                      <EsimDeliveryView
                        compact
                        summary={{
                          orderNo: order.orderNo,
                          productName: firstGuestItem?.productName || "国际旅行流量 eSIM",
                        }}
                        items={guestEsimItems}
                      />
                    );
                  }

                  const guestIsGiftCard = isGiftCardOrderProduct({
                    productName: firstGuestItem?.productName,
                    skuTitle: firstGuestItem?.skuTitle,
                  });
                  const guestParsedGiftCards = guestIsGiftCard
                    ? parseGiftCardDeliveries(
                        order.deliveries.map((d) => ({
                          id: d.id,
                          product_name: firstGuestItem?.productName || "数字礼品卡",
                          content: d.content,
                          delivery_note: d.deliveryNote,
                          delivered_at: d.deliveredAt,
                        })),
                        firstGuestItem?.productName || "数字礼品卡"
                      )
                    : [];

                  if (guestParsedGiftCards.length > 0) {
                    const pName = firstGuestItem?.productName || "数字礼品卡";
                    const face = extractFaceValueParts(
                      `${pName} ${firstGuestItem?.skuTitle ?? ""}`,
                      Number(firstGuestItem?.unitPrice ?? order.totalAmount)
                    );
                    return (
                      <GiftCardDeliveryView
                        compact
                        summary={{
                          orderNo: order.orderNo,
                          customerEmail: "游客订单",
                          paymentMethodLabel: "在线支付",
                          purchasedAtLabel: formatDate(order.createdAt),
                          productName: pName,
                          quantity: Math.max(1, Number(firstGuestItem?.quantity ?? 1) || 1),
                          unitFaceValueLabel: face.currency ? `${face.amount} ${face.currency} 面值` : face.amount,
                          totalAmountLabel: formatMoney(order.totalAmount, order.currency),
                        }}
                        cards={guestParsedGiftCards}
                      />
                    );
                  }

                  return (
                <section className="rounded-[20px] border border-[#241B15]/10 bg-gradient-to-b from-white/95 to-[#FCF8F3]/90 p-4 shadow-[0_10px_28px_-18px_rgba(36,27,21,0.2)]">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-2 text-[13.5px] font-bold text-[#1F1711]">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-[#F08236] to-[#C85016] text-white">
                        <KeyRound className="h-3.5 w-3.5" />
                      </span>
                      <span>卡密 / 交付信息</span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        已解锁
                      </span>
                    </div>
                    <span className="text-[11px] font-medium text-[#8B7869]">请妥善保存，切勿泄露</span>
                  </div>
                  <div className="space-y-2.5">
                    {order.deliveries.map((del, dIdx) => (
                      <div key={del.id || dIdx} className="rounded-[16px] border border-[#241B15]/8 bg-white/95 p-3.5 shadow-[0_4px_14px_-10px_rgba(36,27,21,0.16)]">
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-[#756456]">
                            交付凭证 #{dIdx + 1} · {formatDate(del.deliveredAt)}
                          </span>
                          <button
                            type="button"
                            className="inline-flex h-7 items-center gap-1 rounded-full bg-gradient-to-b from-[#EC7A30] to-[#CF5A19] px-3 text-[11.5px] font-semibold text-white shadow-xs transition hover:brightness-105"
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(del.content || "");
                                toast.success("卡密内容已复制");
                              } catch {
                                toast.error("复制失败，请手动选中复制");
                              }
                            }}
                          >
                            <Copy className="h-3.5 w-3.5" />
                            复制
                          </button>
                        </div>
                        <pre className="min-h-[56px] max-h-[360px] overflow-auto whitespace-pre-wrap break-all rounded-2xl border border-[#241B15]/10 bg-[#FAF6F0]/90 px-3.5 py-2.5 font-mono text-[12.5px] leading-6 text-[#1F1711] select-all sidebar-scroll">
                          {del.content || ""}
                        </pre>
                        {del.deliveryNote ? (
                          <p className="mt-2 text-xs text-[#756456]">使用说明：{del.deliveryNote}</p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </section>
                  );
                })()
              ) : (
                <div className="rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs leading-5 text-amber-800">
                  为保护您的隐私与卡密安全，未登录查单仅展示订单基本信息；支付成功后的数字卡密已自动发往您的下单邮箱。如需协助重发或售后处理，请联系在线客服。
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <WhiteLabelReceiptButton
                  order={order}
                  allowRefunded={false}
                  label="英文电子收据 / Receipt"
                  className="border-orange-200/90 bg-white text-xs font-semibold text-[#9a3412] hover:bg-orange-50"
                />
                <Button type="button" variant="outline" size="sm" onClick={openPublicSupport}>
                  <Headphones className="mr-1.5 h-4 w-4" />
                  联系在线客服
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={onClose}>
                  返回订单列表
                </Button>
              </div>
            </div>
          </aside>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function UserOrderDrawer({
  order: requestedOrder,
  stacked = false,
  onClose,
  onCopyOrderNo,
  onOrderUpdated,
  onRequestCancel,
  cancellingOrderNo,
}: {
  order: OrderRecord | null;
  stacked?: boolean;
  onClose: () => void;
  onCopyOrderNo: (orderNo: string) => void;
  onOrderUpdated: (orderNo: string) => Promise<void>;
  onRequestCancel: (order: OrderRecord) => void;
  cancellingOrderNo: string | null;
}) {
  const [closingOrder, setClosingOrder] = useState<OrderRecord | null>(null);
  useEffect(() => {
    if (requestedOrder) setClosingOrder(requestedOrder);
    else if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) setClosingOrder(null);
  }, [requestedOrder]);
  const order = requestedOrder ?? closingOrder;
  if (!order) return null;

  const paymentAction = getBep20PaymentAction(order);
  const paymentNotice = getBep20PaymentNotice(order);
  const isBep20Order = ["usdt_bep20", "usdt_trc20"].includes(String(order.payment_method ?? "").toLowerCase());
  const canResumeNonChainPay =
    !isBep20Order &&
    normalizeOrderStatus(order.status) === "pending_payment" &&
    normalizePaymentStatus(order.payment_status) === "unpaid";
  const displayStatus = getUserOrderDisplayStatus(order);
  const firstItem = order.order_items?.[0];
  const isShippingOrder =
    normalizeOrderItemDeliveryType(order.delivery_type ?? firstItem?.delivery_type) === "physical" ||
    isShippingOrderRecord(order);
  const shipping = parseOrderShippingInfo(order);
  const delivery = order.order_deliveries?.find((item) => item.delivery_status === "delivered") ?? order.order_deliveries?.[0];
  const hasDigitalDeliveryRows = Boolean(order.order_deliveries?.length);

  async function copyTrackingNo(value: string) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      toast.success("已复制快递单号");
    } catch {
      toast.error("复制失败，请手动选中复制");
    }
  }

  return (
    <DialogPrimitive.Root open={Boolean(requestedOrder)} onOpenChange={(nextOpen) => { if (!nextOpen) onClose(); }}>
      <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className={cn(styles.overlay, stacked && styles.detailOverlay)} />
      <DialogPrimitive.Content asChild onAnimationEnd={(event) => {
        if (event.target === event.currentTarget && event.currentTarget.dataset.state === "closed") setClosingOrder(null);
      }}>
      <aside
        data-testid="order-detail-drawer"
        className={cn(styles.detailDialog, stacked && styles.detailDialogTop, "flex min-w-0 flex-col overflow-hidden")}
      >
        <div className={cn(styles.dialogHeader, "flex min-w-0 max-w-full shrink-0 flex-col gap-2.5 overflow-hidden border-b px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5 sm:py-5 md:px-7")}>
          <div className="flex w-full min-w-0 items-center justify-between gap-3 sm:w-auto sm:flex-1">
            <div className="flex min-w-0 flex-1 items-center gap-3 overflow-hidden">
              <span aria-hidden="true" className={cn(glass.icon, "h-10 w-10 shrink-0 sm:h-11 sm:w-11")}><ClipboardList className="h-5 w-5" strokeWidth={1.6} /></span>
              <div className="min-w-0">
                <DialogPrimitive.Title className="whitespace-nowrap text-base font-semibold text-slate-950 sm:text-lg">订单详情</DialogPrimitive.Title>
                <DialogPrimitive.Description className="sr-only">查看订单商品、金额、交付与支付信息。</DialogPrimitive.Description>
                <button
                  type="button"
                  onClick={() => onCopyOrderNo(order.order_no)}
                  className="mt-1 inline-flex max-w-full items-center gap-1.5 overflow-hidden rounded px-1 py-0.5 font-mono text-xs text-slate-500 hover:bg-muted"
                >
                  <span className="min-w-0 truncate">{order.order_no}</span>
                  <Clipboard className="h-3 w-3 shrink-0" />
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className={cn(styles.dialogCloseBtn, "shrink-0 sm:hidden")}
              aria-label="关闭订单详情"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto sm:shrink-0 sm:flex-nowrap">
            {(() => {
              const payStatus = normalizePaymentStatus(order.payment_status);
              if (payStatus !== "paid" && payStatus !== "partially_refunded") return null;
              const item = order.order_items?.[0];
              const slug = String(item?.product_slug ?? "").trim().toLowerCase();
              const skuCode = String(item?.sku_code ?? "").trim().toLowerCase();
              const otpHref =
                slug === "api-otp-gmail-service" || skuCode.startsWith("fivemail:")
                  ? `/api-otp?tab=workbench&order=${encodeURIComponent(order.order_no)}`
                  : slug === "temp-phone-global-sms" || skuCode.startsWith("fivesim:")
                    ? `/temp-phone?tab=workbench&order=${encodeURIComponent(order.order_no)}`
                    : null;
              if (!otpHref) return null;
              return (
                <Button
                  asChild
                  size="sm"
                  className="h-8 whitespace-nowrap rounded-xl bg-gradient-to-r from-[#df7334] to-[#ea580c] px-2.5 text-xs font-semibold text-white hover:brightness-105"
                >
                  <Link href={otpHref}>进入接码工作台</Link>
                </Button>
              );
            })()}
            {canUserCancelOrder(order.status) &&
            normalizePaymentStatus(order.payment_status) === "unpaid" &&
            paymentAction?.kind !== "status" ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={cancellingOrderNo === order.order_no}
                onClick={() => onRequestCancel(order)}
                className="h-8 whitespace-nowrap rounded-xl border-rose-200 bg-rose-50/80 px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 hover:text-rose-800"
              >
                {cancellingOrderNo === order.order_no ? "取消中..." : "取消订单"}
              </Button>
            ) : null}
            <WhiteLabelReceiptButton
              order={order}
              label="英文收据"
              className="h-8 whitespace-nowrap rounded-xl border-orange-200/80 bg-white/85 px-2.5 text-xs font-semibold text-[#9a3412] hover:bg-orange-50"
            />
            <Button
              variant="outline"
              size="sm"
              className="h-8 whitespace-nowrap rounded-xl border-orange-200/80 bg-white/85 px-2.5 text-xs font-semibold text-[#9a3412] hover:bg-orange-50"
              asChild
            >
              <Link href={`/order-success?order_no=${encodeURIComponent(order.order_no)}&stay=1`} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="mr-1 h-3.5 w-3.5" />
                交付页
              </Link>
            </Button>
            <button
              type="button"
              onClick={onClose}
              className={cn(styles.dialogCloseBtn, "hidden shrink-0 sm:inline-flex")}
              aria-label="关闭订单详情"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div
          data-testid="order-detail-drawer-scroll"
          className={cn(styles.detailBody, "flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-x-hidden overflow-y-auto overscroll-contain px-4 py-5 md:px-7 md:py-6 [&>*]:min-w-0 [&>*]:max-w-full [&>*]:shrink-0")}
        >
          {paymentAction && !isBep20Order ? (
            <Button asChild className="w-full">
              <Link href={`/payment?order=${encodeURIComponent(order.order_no)}`}>{paymentAction.label}</Link>
            </Button>
          ) : canResumeNonChainPay ? (
            <Button asChild className="w-full">
              <Link href={`/payment?order=${encodeURIComponent(order.order_no)}`}>继续支付</Link>
            </Button>
          ) : null}
          {!paymentAction && !isBep20Order && paymentNotice ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              {paymentNotice}
            </div>
          ) : null}
          <section className={cn(styles.section, "min-w-0 max-w-full overflow-hidden rounded-2xl border")}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#241B15]/8 bg-[#FAF6F0]/65 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className={cn("text-xs font-semibold", displayStatus.className)}>
                  {displayStatus.label}
                </Badge>
                <span className="inline-flex items-center rounded-full border border-[#241B15]/10 bg-white/90 px-2.5 py-0.5 text-[11.5px] font-medium text-[#5A4638]">
                  {getDeliveryLabel(order.delivery_type ?? firstItem?.delivery_type)}
                </span>
                {order.payment_method ? (
                  <span className="inline-flex items-center rounded-full border border-[#241B15]/10 bg-white/90 px-2.5 py-0.5 text-[11.5px] font-medium text-[#5A4638]">
                    {formatOrderPaymentMethodLabel(order.payment_method)}
                  </span>
                ) : null}
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-[11px] text-[#8B7869]">实付</span>
                <span className="text-lg font-extrabold tabular-nums text-primary">{formatMoney(order.total_amount)}</span>
              </div>
            </div>
            <div className="divide-y divide-[#241B15]/6">
              {(order.order_items ?? []).map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-3 px-4 py-3.5 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold text-slate-950" title={item.product_name}>{item.product_name}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                      {item.sku_title ? <span className="truncate">{item.sku_title}</span> : null}
                      {item.sku_title && item.category_name ? <span aria-hidden="true">·</span> : null}
                      {item.category_name ? <span>{item.category_name}</span> : null}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 text-xs">
                    {(order.order_items ?? []).length > 1 || Number(item.quantity ?? 1) > 1 ? (
                      <span className="font-semibold tabular-nums text-primary">{formatMoney(item.unit_price)}</span>
                    ) : null}
                    <span className="rounded-full bg-[#F5EFE7] px-2.5 py-0.5 font-semibold text-[#5A4638]">× {item.quantity}</span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <OrderAddonsSummaryCard order={order} />

          <section className={cn(styles.section, "rounded-2xl border p-4 text-sm")}>
            <div className="mb-3 font-semibold">订单信息</div>
            <div className="grid gap-3 md:grid-cols-2">
              <InfoLine label="下单时间" value={formatDate(order.created_at)} />
              <InfoLine label="更新时间" value={formatDate(order.updated_at)} />
              {isShippingOrder ? (
                <InfoLine label="收货信息" value={formatShippingAddress(order)} wide />
              ) : null}
              {formatCustomerVisibleOrderNote(order.customer_note) ? (
                <InfoLine label="订单备注" value={formatCustomerVisibleOrderNote(order.customer_note)} wide />
              ) : null}
            </div>
          </section>

          {isShippingOrder ? (
            <section className={cn(styles.section, "rounded-2xl border p-4 text-sm")}>
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-slate-900">
                  <Truck className="h-4 w-4 text-primary" />
                  <span>物流配送与快递单号</span>
                </div>
                {shipping.trackingNo ? (
                  <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700">
                    已发货
                  </Badge>
                ) : order.payment_status === "paid" && !["cancelled", "expired", "refunded"].includes(String(order.status ?? "")) ? (
                  <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-700">
                    待发货
                  </Badge>
                ) : null}
              </div>

              {shipping.trackingNo ? (
                <div className="space-y-3 rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs text-slate-500">快递公司</div>
                      <div className="mt-0.5 font-semibold text-slate-900">{shipping.carrier || "快递配送"}</div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 border-emerald-200 bg-white text-xs text-emerald-800 hover:bg-emerald-50"
                      onClick={() => void copyTrackingNo(shipping.trackingNo)}
                    >
                      <Copy className="mr-1.5 h-3.5 w-3.5" />
                      复制快递单号
                    </Button>
                  </div>
                  <div className="rounded-lg bg-white/90 px-3 py-2 font-mono text-sm font-semibold tracking-wide text-slate-950">
                    {shipping.trackingNo}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                    {shipping.shippedAt ? <span>发货时间：{formatDate(shipping.shippedAt)}</span> : null}
                    {shipping.shippingNote?.trim() ? <span>商家备注：{shipping.shippingNote.trim()}</span> : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Button type="button" size="sm" variant="ghost" className="h-8 px-2.5 text-xs text-primary hover:bg-orange-50 hover:text-primary" asChild>
                      <Link href="/tutorials?topic=giffgaff">
                        <BookOpen className="mr-1.5 h-3.5 w-3.5" />
                        查看 SIM 卡使用与激活教程 →
                      </Link>
                    </Button>
                    <Button type="button" size="sm" variant="outline" className="h-8 px-2.5 text-xs" onClick={openPublicSupport}>
                      <Headphones className="mr-1.5 h-3.5 w-3.5" />
                      物流咨询客服
                    </Button>
                  </div>
                </div>
              ) : order.payment_status === "paid" && !["cancelled", "expired", "refunded"].includes(String(order.status ?? "")) ? (
                <div className="flex items-start gap-3 rounded-xl border border-amber-200/80 bg-amber-50/70 p-3.5 text-amber-900">
                  <PackageCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div className="space-y-1 text-xs leading-5 sm:text-sm">
                    <div className="font-semibold">订单已支付，仓库正在打包备货中</div>
                    <p className="text-amber-800">快递发出后，单号将实时显示在此页面，并同步发送邮件通知到您的下单邮箱。</p>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-slate-50 px-3.5 py-3 text-xs text-slate-500">
                  完成支付后将按您填写的收货地址安排实物快递寄出，并在此展示快递单号。
                </div>
              )}
            </section>
          ) : null}

          <Bep20OrderPaymentSummary
            order={order}
            compact
            onUpdated={async () => {
              await onOrderUpdated(order.order_no);
            }}
          />

          {!isShippingOrder || hasDigitalDeliveryRows ? (
            <SecureOrderDelivery
              className="flex flex-1 flex-col [&>[data-testid=card-secret-content]]:flex-1"
              orderNo={order.order_no}
              paymentStatus={order.payment_status}
              orderStatus={order.status}
              fulfillmentStatus={order.fulfillment_status}
              deliveryStatus={delivery?.delivery_status}
              deliveryType={order.delivery_type ?? firstItem?.delivery_type}
              fallbackProductName={firstItem?.product_name}
              compactGiftCardView
              giftCardSummary={
                isGiftCardOrderProduct({
                  productName: firstItem?.product_name,
                  productSlug: firstItem?.product_slug,
                  skuTitle: firstItem?.sku_title,
                })
                  ? (() => {
                      const pName = firstItem?.product_name || "数字礼品卡";
                      const face = extractFaceValueParts(
                        `${pName} ${firstItem?.sku_title ?? ""}`,
                        Number(firstItem?.unit_price ?? order.total_amount)
                      );
                      return {
                        orderNo: order.order_no,
                        customerEmail: order.customer_email || "未填写",
                        paymentMethodLabel: formatOrderPaymentMethodLabel(order.payment_method),
                        purchasedAtLabel: formatDate(order.paid_at ?? order.created_at),
                        productName: pName,
                        quantity: Math.max(1, Number(firstItem?.quantity ?? 1) || 1),
                        unitFaceValueLabel: face.currency ? `${face.amount} ${face.currency} 面值` : face.amount,
                        totalAmountLabel: `¥${Number(order.total_amount ?? 0).toFixed(2)}`,
                      };
                    })()
                  : null
              }
            />
          ) : null}
        </div>
      </aside>
      </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function InfoLine({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <div className={cn(wide && "md:col-span-2")}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 break-words font-medium text-slate-800">{value}</div>
    </div>
  );
}

function formatShippingAddress(order: OrderRecord) {
  const shipping = parseOrderShippingInfo(order);
  return [shipping.recipient, shipping.phone, shipping.address].filter(Boolean).join(" ") || "未填写";
}
