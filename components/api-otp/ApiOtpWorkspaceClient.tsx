"use client";

import { Fragment, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  buildGuestLoginUrl,
  clearGuestDraft,
  GUEST_DRAFT_KEYS,
  loadGuestDraft,
  saveGuestDraft,
} from "@/lib/browser/guest-draft.mjs";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCopy,
  Download,
  ExternalLink,
  Loader2,
  Mail,
  Minus,
  Plus,
  RefreshCw,
  Search,
  ShoppingCart,
  Sparkles,
  Trash2,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";

import { usePublicAuthProfile } from "@/components/auth/AuthProfileProvider";
import { PaymentMethodSelect } from "@/components/checkout/CheckoutPaymentMethodSelect";
import { ORDER_ENABLED_PAYMENT_METHODS, REQUIRED_AGREEMENT_TYPES } from "@/components/checkout/checkout-helpers";
import { resolveCheckoutFeeSummary } from "@/lib/checkout/stock-button-state.mjs";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import SecondarySlidingIndicator from "@/components/products/SecondarySlidingIndicator";
import { TempPhoneAppLogo } from "@/components/temp-phone/TempPhoneAppLogo";
import selectionMotion from "@/components/ui/SelectionMotion.module.css";
import { useSlidingIndicator } from "@/components/ui/use-sliding-indicator";
import { useDynamicScrollFade } from "@/hooks/use-dynamic-scroll-fade";
import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import { notifyAccountBalanceUpdated } from "@/lib/account/balance-events";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { createSafeUuid } from "@/lib/browser/safe-storage";
import {
  peekApiOtpCatalog,
  prefetchApiOtpCatalog,
  type CachedApiOtpCatalogItem,
} from "@/lib/catalog/api-otp-catalog-cache";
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
import {
  getOtpExpiredReasonMeta,
  normalizeOtpExpiredReason,
  type FivemailOtpExpiredReason,
} from "@/lib/providers/fivemail/otp-expiry-ui.mjs";
import { FIVEMAIL_ALLOWED_SEPARATORS } from "@/lib/providers/fivemail/pricing.mjs";
import { cn } from "@/lib/utils";
import glass from "@/components/account/AccountGlass.module.css";

export type ApiOtpCatalogItem = CachedApiOtpCatalogItem;

type ApiOtpCartEntry = {
  code: string;
  quantity: number;
};

const API_OTP_CART_STORAGE_KEY = "jianlian_api_otp_cart_v1";
const CATALOG_POLL_INTERVAL_MS = 30_000;
const ORDER_SEARCH_DEBOUNCE_MS = 300;

function readSavedCart(): ApiOtpCartEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(API_OTP_CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((entry) => ({
        code: String(entry?.code ?? "").trim(),
        quantity: Math.max(0, Math.min(200, Math.floor(Number(entry?.quantity ?? 0)))),
      }))
      .filter((entry) => entry.code && entry.quantity > 0);
  } catch {
    return [];
  }
}

function writeSavedCart(entries: ApiOtpCartEntry[]) {
  if (typeof window === "undefined") return;
  try {
    if (entries.length === 0) window.sessionStorage.removeItem(API_OTP_CART_STORAGE_KEY);
    else window.sessionStorage.setItem(API_OTP_CART_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota errors
  }
}

function ApiOtpQuerySync({
  onSync,
}: {
  onSync: (tab: string | null, orderNo: string) => void;
}) {
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const orderParam = (searchParams.get("order") ?? "").trim();
  useEffect(() => {
    onSync(tabParam, orderParam);
  }, [onSync, tabParam, orderParam]);
  return null;
}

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
  expiredReason?: FivemailOtpExpiredReason | null;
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
  const pathname = usePathname();
  const { user, balance } = usePublicAuthProfile();
  const isGuestUser = !user || isGuestAuthUser(user);
  const { isMobile } = useMobileStorefront();
  const guestDraftRestoredRef = useRef(false);
  const guestDraftPendingQtyRef = useRef<number | null>(null);
  const catalogSyncRef = useRef<((force: boolean) => Promise<void>) | null>(null);
  const [mobileCheckoutOpen, setMobileCheckoutOpen] = useState(false);
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false);
  const [mobileOrderDetailOpen, setMobileOrderDetailOpen] = useState(false);

  const initialCachedCatalogRef = useRef<ReturnType<typeof peekApiOtpCatalog> | undefined>(undefined);
  if (initialCachedCatalogRef.current === undefined) {
    initialCachedCatalogRef.current = peekApiOtpCatalog();
  }
  const initialCachedCatalog = initialCachedCatalogRef.current;

  const [activeTab, setActiveTab] = useState<"buy" | "workbench">("buy");
  const [pendingImportOrderNo, setPendingImportOrderNo] = useState<string>("");
  const [pendingImportState, setPendingImportState] = useState<"idle" | "waiting" | "failed">("idle");
  const [pendingImportError, setPendingImportError] = useState("");
  const [catalog, setCatalog] = useState<ApiOtpCatalogItem[]>(() => initialCachedCatalog?.items ?? []);
  const [catalogLoading, setCatalogLoading] = useState(() => !(initialCachedCatalog && initialCachedCatalog.items.length > 0));
  const [availableCountFromServer, setAvailableCountFromServer] = useState<number | null>(
    () => initialCachedCatalog?.availableCount ?? null
  );
  const [upstreamBalanceOk, setUpstreamBalanceOk] = useState<boolean>(
    () => initialCachedCatalog?.upstreamBalanceOk !== false
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [category, setCategory] = useState<"all" | FivemailServiceCategory>("all");
  const [selectedCode, setSelectedCode] = useState("g_api_claude");
  const [quantity, setQuantity] = useState(0);
  const [cartItems, setCartItems] = useState<ApiOtpCartEntry[]>([]);
  const [cartHydrated, setCartHydrated] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [separator, setSeparator] = useState<"----" | ":" | "|" | ",">("----");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodCode>("balance");
  const [paymentChannels, setPaymentChannels] = useState<PaymentChannel[]>(() => peekPublicRechargeChannels() ?? []);
  const [paymentDropdownOpen, setPaymentDropdownOpen] = useState(false);
  const paymentDropdownRef = useRef<HTMLDivElement>(null);
  const contactEmailInputRef = useRef<HTMLInputElement>(null);
  const emailAutoFilledRef = useRef(false);
  const userPickedPaymentRef = useRef(false);
  const [contactEmail, setContactEmail] = useState("");
  const [emailError, setEmailError] = useState(false);
  const [legalDocuments, setLegalDocuments] = useState<CachedLegalDocument[]>([]);
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const checkoutIdempotencyRef = useRef<{ fingerprint: string; requestId: string } | null>(null);

  // Workbench / Order Query state
  const [orders, setOrders] = useState<ApiOtpOrderGroup[]>([]);
  const [ordersTotals, setOrdersTotals] = useState({ orders: 0, mailboxes: 0, done: 0, pending: 0 });
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersUnauthorized, setOrdersUnauthorized] = useState(false);
  const [orderSearch, setOrderSearch] = useState("");
  const [debouncedOrderSearch, setDebouncedOrderSearch] = useState("");
  const ordersRequestSeqRef = useRef(0);
  const ordersAbortRef = useRef<AbortController | null>(null);
  const [orderStatusFilter, setOrderStatusFilter] = useState<"all" | "pending" | "done">("all");
  const [selectedOrderNo, setSelectedOrderNo] = useState("");
  const [pollingOrderNo, setPollingOrderNo] = useState<string | null>(null);
  const [pollingMailboxId, setPollingMailboxId] = useState<string | null>(null);

  const handleSyncQuery = useCallback((tabParam: string | null, orderParam: string) => {
    if (tabParam === "workbench") {
      setActiveTab("workbench");
      if (orderParam) {
        setSelectedOrderNo(orderParam);
        setMobileOrderDetailOpen(true);
        setPendingImportOrderNo(orderParam);
        setPendingImportState("waiting");
        setPendingImportError("");
      }
    }
  }, []);

  useEffect(() => {
    setCartItems(readSavedCart());
    setCartHydrated(true);
  }, []);

  useEffect(() => {
    if (!cartHydrated) return;
    writeSavedCart(cartItems);
  }, [cartHydrated, cartItems]);

  useEffect(() => {
    if (isGuestAuthUser(user)) {
      const metadataContactEmail =
        typeof user?.user_metadata?.contact_email === "string"
          ? user.user_metadata.contact_email.trim()
          : "";
      setContactEmail((prev) => {
        if (prev.toLowerCase().endsWith("@guest.jianlian.shop")) {
          return metadataContactEmail && !metadataContactEmail.toLowerCase().endsWith("@guest.jianlian.shop")
            ? metadataContactEmail
            : "";
        }
        return prev;
      });
      return;
    }
    if (user?.email && !emailAutoFilledRef.current) {
      emailAutoFilledRef.current = true;
      setContactEmail((prev) => (prev ? prev : user.email ?? ""));
    }
  }, [user]);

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
    if (userPickedPaymentRef.current && !(isGuestUser && paymentMethod === "balance")) return;
    if (isGuestUser && paymentMethod === "balance") {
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
  }, [isGuestUser, paymentChannels, paymentMethod]);

  // Load & continuously refresh catalog so live available count & stock stay accurate
  useEffect(() => {
    let active = true;

    const applySnapshot = (snap: Awaited<ReturnType<typeof prefetchApiOtpCatalog>>) => {
      if (!active || !snap || !Array.isArray(snap.items)) return;
      setCatalog(snap.items);
      setAvailableCountFromServer(snap.availableCount);
      setUpstreamBalanceOk(snap.upstreamBalanceOk !== false);
      setCatalogLoading(false);
      setSelectedCode((curr) => {
        const nextCode =
          snap.items.length > 0 && !snap.items.some((i) => i.code === curr)
            ? snap.items[0].code
            : curr;
        const targetItem = snap.items.find((i) => i.code === nextCode);
        if (targetItem && targetItem.stock > 0) {
          const maxQty = Math.min(200, targetItem.stock);
          const pendingQty = guestDraftPendingQtyRef.current;
          if (pendingQty !== null) {
            guestDraftPendingQtyRef.current = null;
            setQuantity(Math.max(1, Math.min(maxQty, Math.floor(pendingQty))));
          } else {
            setQuantity((q) => (q > 0 ? Math.min(q, maxQty) : 1));
          }
        }
        return nextCode;
      });
    };

    const syncCatalog = async (force: boolean) => {
      if (!peekApiOtpCatalog()) setCatalogLoading(true);
      try {
        const snap = await prefetchApiOtpCatalog(force);
        applySnapshot(snap);
      } finally {
        if (active) setCatalogLoading(false);
      }
    };

    catalogSyncRef.current = syncCatalog;
    void syncCatalog(true);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void syncCatalog(true);
      }
    }, CATALOG_POLL_INTERVAL_MS);

    const onRevalidate = () => {
      if (document.visibilityState === "visible") {
        void syncCatalog(true);
      }
    };
    window.addEventListener("focus", onRevalidate);
    document.addEventListener("visibilitychange", onRevalidate);

    return () => {
      active = false;
      catalogSyncRef.current = null;
      window.clearInterval(intervalId);
      window.removeEventListener("focus", onRevalidate);
      document.removeEventListener("visibilitychange", onRevalidate);
    };
  }, []);

  useEffect(() => {
    const trimmed = orderSearch.trim();
    if (!trimmed) {
      setDebouncedOrderSearch("");
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedOrderSearch(trimmed);
    }, ORDER_SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [orderSearch]);

  const loadOrders = useCallback(
    async (options: { silent?: boolean } = {}) => {
      ordersAbortRef.current?.abort();
      const controller = new AbortController();
      ordersAbortRef.current = controller;
      const reqSeq = ++ordersRequestSeqRef.current;

      if (!options.silent) setOrdersLoading(true);
      try {
        const params = new URLSearchParams();
        if (debouncedOrderSearch) params.set("q", debouncedOrderSearch);
        if (orderStatusFilter !== "all") params.set("status", orderStatusFilter);
        const scopedOrderNo = (
          pendingImportOrderNo ||
          selectedOrderNo ||
          (typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("order") ?? "" : "")
        ).trim();
        if (scopedOrderNo) params.set("order", scopedOrderNo);
        const res = await fetch(`/api/api-otp/orders?${params.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (reqSeq !== ordersRequestSeqRef.current || controller.signal.aborted) return;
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
        if (reqSeq !== ordersRequestSeqRef.current || controller.signal.aborted) return;
        if (!res.ok) return;
        setOrdersUnauthorized(false);
        const list = payload?.orders ?? [];
        setOrders(list);
        if (payload?.totals) setOrdersTotals(payload.totals);
        setSelectedOrderNo((current) => {
          if (current && list.some((o) => o.orderNo === current)) return current;
          return list[0]?.orderNo ?? "";
        });
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
      } finally {
        if (!options.silent && reqSeq === ordersRequestSeqRef.current) {
          setOrdersLoading(false);
        }
      }
    },
    [debouncedOrderSearch, orderStatusFilter]
  );

  useEffect(() => {
    void loadOrders();
    return () => {
      ordersAbortRef.current?.abort();
    };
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
              payment_status?: string;
              refunded_amount?: number;
              total_amount?: number;
              order_items?: Array<{ delivery_status?: string }>;
            };
          } | null;
          const itemDelivery = String(payload?.order?.order_items?.[0]?.delivery_status ?? "").toLowerCase();
          const ordStatus = String(payload?.order?.status ?? "").toLowerCase();
          const payStatus = String(payload?.order?.payment_status ?? "").toLowerCase();
          if (ordStatus === "refunded" || payStatus === "refunded") {
            notifyAccountBalanceUpdated();
            setPendingImportState("failed");
            const refundedText = Number(payload?.order?.refunded_amount || payload?.order?.total_amount || 0).toFixed(2);
            setPendingImportError(
              isGuestUser
                ? `当前项目暂时缺货，实付 ¥${refundedText} 已自动退回账户余额；您当前为游客身份，请注册/登录同邮箱账号自动归并退款余额后重新选购。`
                : `当前项目暂时缺货，实付 ¥${refundedText} 已自动全额退回您的站内余额，请返回选择其他有货项目。`
            );
            return;
          }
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
  }, [isGuestUser, loadOrders, orders, pendingImportOrderNo]);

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

  const catalogByCode = useMemo(() => {
    const map = new Map<string, ApiOtpCatalogItem>();
    for (const item of catalog) map.set(item.code, item);
    return map;
  }, [catalog]);

  const liveAvailableCount = useMemo(() => {
    if (catalog.length > 0) {
      return catalog.filter((item) => item.stock > 0).length;
    }
    return availableCountFromServer ?? 0;
  }, [availableCountFromServer, catalog]);

  const resolvedCartLines = useMemo(() => {
    return cartItems
      .map((entry) => {
        const service = catalogByCode.get(entry.code);
        if (!service) return null;
        const maxAllowed = service.stock > 0 ? Math.min(200, service.stock) : 0;
        const safeQty = Math.max(0, Math.min(entry.quantity, maxAllowed || entry.quantity));
        return {
          code: entry.code,
          quantity: safeQty,
          service,
          subtotal: Number((service.sellPriceCny * safeQty).toFixed(2)),
          outOfStock: service.stock <= 0 || entry.quantity > service.stock,
        };
      })
      .filter((line): line is NonNullable<typeof line> => Boolean(line && line.quantity > 0));
  }, [cartItems, catalogByCode]);

  const cartQtyByCode = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of cartItems) {
      map.set(entry.code, (map.get(entry.code) ?? 0) + entry.quantity);
    }
    return map;
  }, [cartItems]);

  const cartTotalQty = useMemo(
    () => resolvedCartLines.reduce((sum, line) => sum + line.quantity, 0),
    [resolvedCartLines]
  );

  const cartTotalNum = useMemo(
    () => Number(resolvedCartLines.reduce((sum, line) => sum + line.subtotal, 0).toFixed(2)),
    [resolvedCartLines]
  );

  const checkoutLines = useMemo(() => {
    if (resolvedCartLines.length > 0) {
      return resolvedCartLines.map((line) => ({
        service: line.service,
        quantity: line.quantity,
        subtotal: line.subtotal,
      }));
    }
    if (selectedService && quantity > 0) {
      return [
        {
          service: selectedService,
          quantity,
          subtotal: Number((selectedService.sellPriceCny * quantity).toFixed(2)),
        },
      ];
    }
    return [];
  }, [quantity, resolvedCartLines, selectedService]);

  const checkoutItemCount = checkoutLines.length;
  const checkoutTotalQty = useMemo(
    () => checkoutLines.reduce((sum, line) => sum + line.quantity, 0),
    [checkoutLines]
  );

  const estimatedTotalNum = useMemo(
    () => Number(checkoutLines.reduce((sum, line) => sum + line.subtotal, 0).toFixed(2)),
    [checkoutLines]
  );

  const estimatedTotalCny = useMemo(() => estimatedTotalNum.toFixed(2), [estimatedTotalNum]);
  const apiOtpFeeSummary = useMemo(
    () => resolveCheckoutFeeSummary({ paymentMethod, principal: estimatedTotalNum }),
    [estimatedTotalNum, paymentMethod]
  );
  const apiOtpSubmitTotalCny = apiOtpFeeSummary ? apiOtpFeeSummary.cashierTotalEstimate : estimatedTotalCny;

  const selectedMaxQty = useMemo(() => {
    if (!selectedService) return 0;
    return selectedService.stock > 0 ? Math.min(200, selectedService.stock) : 0;
  }, [selectedService]);

  const handleSelectService = useCallback(
    (code: string) => {
      setSelectedCode(code);
      const target = catalog.find((i) => i.code === code);
      setQuantity(target && target.stock > 0 ? 1 : 0);
    },
    [catalog]
  );

  const handleMobileSelectService = useCallback((item: ApiOtpCatalogItem) => {
    setSelectedCode(item.code);
    setQuantity((prev) => {
      if (item.stock <= 0) return 0;
      return prev > 0 ? Math.min(prev, Math.min(200, item.stock)) : 1;
    });
    setMobileCheckoutOpen(true);
  }, []);

  const handleAddToCart = useCallback(
    (item: ApiOtpCatalogItem, addQty: number, options?: { resetRightQty?: boolean }) => {
      if (item.stock <= 0) {
        toast.error(`「${item.name}」当前暂无可用库存，请选择其他项目`);
        return;
      }
      const cleanQty = Math.floor(addQty);
      if (cleanQty <= 0) {
        toast.info("请先选择大于 0 的数量再加入购物车");
        return;
      }
      const currentTotal = cartItems.reduce((sum, e) => sum + e.quantity, 0);
      if (currentTotal + cleanQty > 200) {
        toast.error("单笔合并下单最多支持 200 个邮箱，请适当减少数量");
        return;
      }
      const existingQty = cartItems.find((e) => e.code === item.code)?.quantity ?? 0;
      const maxForItem = Math.min(200, item.stock);
      if (existingQty + cleanQty > maxForItem) {
        toast.error(`「${item.name}」当前最多可购买 ${maxForItem} 个`);
        return;
      }
      setCartItems((prev) => {
        const idx = prev.findIndex((e) => e.code === item.code);
        if (idx >= 0) {
          return prev.map((e, i) => (i === idx ? { ...e, quantity: e.quantity + cleanQty } : e));
        }
        return [...prev, { code: item.code, quantity: cleanQty }];
      });
      if (options?.resetRightQty) {
        setQuantity(item.stock > 0 ? 1 : 0);
      }
      toast.success(`已将 ${item.name} × ${cleanQty} 加入购物车`);
    },
    [cartItems]
  );

  const handleUpdateCartQty = useCallback(
    (code: string, nextQty: number) => {
      const svc = catalogByCode.get(code);
      const maxForItem = svc && svc.stock > 0 ? Math.min(200, svc.stock) : 200;
      const clamped = Math.max(0, Math.min(maxForItem, Math.floor(nextQty)));
      setCartItems((prev) => {
        if (clamped <= 0) return prev.filter((e) => e.code !== code);
        const otherTotal = prev.filter((e) => e.code !== code).reduce((s, e) => s + e.quantity, 0);
        const capped = Math.min(clamped, Math.max(1, 200 - otherTotal));
        return prev.map((e) => (e.code === code ? { ...e, quantity: capped } : e));
      });
    },
    [catalogByCode]
  );

  const handleRemoveCartItem = useCallback((code: string) => {
    setCartItems((prev) => prev.filter((e) => e.code !== code));
  }, []);

  const handleClearCart = useCallback(() => {
    setCartItems([]);
    toast.info("购物车已清空");
  }, []);

  const availableBalance = useMemo(() => {
    if (isGuestUser) return null;
    const numeric = Number(balance ?? 0);
    return Number.isFinite(numeric) ? numeric : 0;
  }, [balance, isGuestUser]);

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
  const cartListFade = useDynamicScrollFade<HTMLDivElement>([
    cartOpen,
    resolvedCartLines.length,
    cartTotalQty,
  ]);

  const redirectGuestToLogin = useCallback(() => {
    saveGuestDraft(GUEST_DRAFT_KEYS.API_OTP, {
      selectedCode,
      quantity,
      separator,
      paymentMethod,
      contactEmail,
      agreedToTerms,
    });
    const search = typeof window !== "undefined" ? window.location.search : "";
    toast.info("已为您暂存选购配置，登录后自动恢复");
    router.push(buildGuestLoginUrl(pathname || "/api-otp", search));
  }, [agreedToTerms, contactEmail, pathname, paymentMethod, quantity, router, selectedCode, separator]);

  // Restore saved guest selection once logged in and catalog is ready
  useEffect(() => {
    if (!user || isGuestUser || guestDraftRestoredRef.current || catalog.length === 0) return;
    guestDraftRestoredRef.current = true;
    const draft = loadGuestDraft<{
      selectedCode?: string;
      quantity?: number;
      separator?: "----" | ":" | "|" | ",";
      paymentMethod?: PaymentMethodCode;
      contactEmail?: string;
      agreedToTerms?: boolean;
    }>(GUEST_DRAFT_KEYS.API_OTP);
    if (!draft) return;

    const matched = draft.selectedCode ? catalog.find((item) => item.code === draft.selectedCode) : null;
    if (matched) {
      setSelectedCode(matched.code);
      if (matched.stock > 0 && typeof draft.quantity === "number" && Number.isFinite(draft.quantity)) {
        const clamped = Math.max(1, Math.min(Math.min(200, matched.stock), Math.floor(draft.quantity)));
        guestDraftPendingQtyRef.current = clamped;
        setQuantity(clamped);
      }
    }
    if (draft.separator && ["----", ":", "|", ","].includes(draft.separator)) {
      setSeparator(draft.separator);
    }
    if (draft.paymentMethod) {
      userPickedPaymentRef.current = true;
      setPaymentMethod(draft.paymentMethod);
    }
    if (typeof draft.contactEmail === "string" && draft.contactEmail.trim()) {
      emailAutoFilledRef.current = true;
      setContactEmail(draft.contactEmail.trim());
    }
    if (typeof draft.agreedToTerms === "boolean") {
      setAgreedToTerms(draft.agreedToTerms);
    }
    toast.success("已恢复登录前的选购配置");
  }, [catalog, isGuestUser, user]);

  async function handleCheckoutSubmit() {
    if (submittingRef.current || submitting) return;
    if (checkoutLines.length === 0 || checkoutTotalQty <= 0) {
      toast.info("请先选择数量加入购物车，或在右侧选择需要购买的数量");
      return;
    }
    if (!user) {
      redirectGuestToLogin();
      return;
    }
    if (isGuestUser && paymentMethod === "balance") {
      toast.warning("余额支付需先登录正式账号");
      return;
    }
    const emailValue = contactEmail.trim();
    if (
      !emailValue ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailValue) ||
      emailValue.toLowerCase().endsWith("@guest.jianlian.shop")
    ) {
      setEmailError(true);
      contactEmailInputRef.current?.focus();
      toast.error("请先填写有效的收货与查单邮箱（必填）");
      return;
    }
    setEmailError(false);

    const outOfStockLine = checkoutLines.find(
      (line) => line.service.stock <= 0 || line.quantity > line.service.stock
    );
    if (outOfStockLine) {
      toast.error(`项目「${outOfStockLine.service.name}」当前库存不足，请调整数量后再结算`);
      return;
    }
    if (checkoutLines.some((line) => !line.service.productId || !line.service.skuId)) {
      toast.info("接码目录正在初始化同步，请稍后重试");
      return;
    }
    if (!agreedToTerms) {
      toast.error("请先勾选同意用户协议、退款政策与交付规则后再下单");
      return;
    }

    const intentFingerprint = `${checkoutLines
      .map((line) => `${line.service.code}:${line.quantity}`)
      .sort()
      .join(",")}|${separator}|${paymentMethod}|${emailValue.toLowerCase()}`;
    if (
      !checkoutIdempotencyRef.current ||
      checkoutIdempotencyRef.current.fingerprint !== intentFingerprint
    ) {
      checkoutIdempotencyRef.current = {
        fingerprint: intentFingerprint,
        requestId: createSafeUuid(),
      };
    }
    const clientRequestId = checkoutIdempotencyRef.current.requestId;

    submittingRef.current = true;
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

      const usedCart = resolvedCartLines.length > 0;
      const isSingleItem = checkoutLines.length === 1;
      const endpoint = isSingleItem ? "/api/orders" : "/api/api-otp/checkout";
      const requestBody = isSingleItem
        ? {
            product_id: checkoutLines[0].service.productId,
            sku_id: checkoutLines[0].service.skuId,
            quantity: checkoutLines[0].quantity,
            contact_email: emailValue,
            customer_email: emailValue,
            customer_note: `分隔符: ${separator}`,
            payment_method: paymentMethod,
            agreement_version_ids: agreementPayload,
            agreements: agreementPayload,
            client_request_id: clientRequestId,
          }
        : {
            items: checkoutLines.map((line) => ({
              service_code: line.service.code,
              quantity: line.quantity,
            })),
            separator,
            contact_email: emailValue,
            customer_email: emailValue,
            payment_method: paymentMethod,
            agreement_version_ids: agreementPayload,
            agreements: agreementPayload,
            client_request_id: clientRequestId,
          };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
      });

      const payload = (await res.json().catch(() => null)) as {
        order?: {
          order_no?: string;
          payment_status?: string;
          status?: string;
          fulfillment_status?: string;
          refunded_amount?: number;
          auto_refunded?: boolean;
          delivery_error?: string | null;
        };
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

      checkoutIdempotencyRef.current = null;

      if (
        paymentMethod === "balance" &&
        (payload.order.auto_refunded ||
          payload.order.status === "refunded" ||
          payload.order.payment_status === "refunded" ||
          payload.order.fulfillment_status === "delivery_failed" ||
          Boolean(payload.order.delivery_error))
      ) {
        notifyAccountBalanceUpdated();
        toast.error(
          payload.order.delivery_error ||
            "当前所选项目暂时缺货或分配失败，请刷新库存或更换其他项目重试",
          { duration: 6000 }
        );
        return;
      }

      clearGuestDraft(GUEST_DRAFT_KEYS.API_OTP);
      if (usedCart) {
        setCartItems([]);
        setCartOpen(false);
      } else {
        setQuantity(selectedService && selectedService.stock > 0 ? 1 : 0);
      }
      setMobileCheckoutOpen(false);

      const orderNo = payload.order.order_no;
      if (paymentMethod === "balance" || payload.order.payment_status === "paid") {
        notifyAccountBalanceUpdated();
        toast.success("支付成功！正在自动跳转批量接码工作台并导入发货内容...");
        setSelectedOrderNo(orderNo);
        setMobileOrderDetailOpen(true);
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
      const message = err instanceof Error ? err.message : "下单失败，请稍后重试";
      toast.error(message);
      if (/售罄|库存不足|不可售|规格/.test(message)) {
        void catalogSyncRef.current?.(true);
      }
    } finally {
      submittingRef.current = false;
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
        transientErrorCount?: number;
        warning?: string | null;
        mailSummaries?: Record<string, ApiOtpLatestMail>;
        expiredReasons?: Record<string, FivemailOtpExpiredReason>;
        primaryExpiredReason?: FivemailOtpExpiredReason | null;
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
      const targetExpiredReason = normalizeOtpExpiredReason(
        (mailboxId ? payload?.expiredReasons?.[mailboxId] : null) ?? payload?.primaryExpiredReason
      );
      if ((payload?.newlyReceived ?? 0) > 0) {
        toast.success(`成功提取 ${payload?.newlyReceived} 条新验证码！`);
      } else if (mailboxId && payload?.mailSummaries?.[mailboxId]) {
        toast.success("已刷新最新邮件内容");
      } else if ((payload?.polled ?? 0) === 0 && targetExpiredReason) {
        toast.warning(getOtpExpiredReasonMeta(targetExpiredReason).message);
      } else if (payload?.warning) {
        toast.warning(payload.warning);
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
      className={cn(
        "relative inline-flex max-w-full shrink-0 items-center rounded-2xl border border-[#ebd8c7]/85 bg-white/45 p-1 shadow-[inset_0_1px_2px_rgba(115,76,43,0.08)]",
        isMobile && "flex w-full"
      )}
    >
      {tabIndicator.visible ? (
        <span
          aria-hidden="true"
          data-testid="api-otp-tab-indicator"
          className={cn(
            "pointer-events-none absolute top-1 bottom-1 rounded-xl border border-[#f2d6bc]/90 bg-gradient-to-b from-white via-[#fffdfa] to-[#fff7f0] shadow-[0_3px_10px_-3px_rgba(161,92,42,0.18),inset_0_1px_0_#fff]",
            tabIndicator.animated &&
              "transition-[left,width,transform] duration-300 ease-apple motion-reduce:transition-none"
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
          "relative z-10 inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-2 text-[12px] font-bold transition-colors duration-200 sm:px-3.5 sm:text-[13px]",
          isMobile && "flex-1 py-2.5",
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
          "relative z-10 inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-2 text-[12px] font-bold transition-colors duration-200 sm:px-3.5 sm:text-[13px]",
          isMobile && "flex-1 py-2.5",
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
          <span className="rounded-full bg-orange-100 px-1.5 py-0.5 text-[10px] font-extrabold text-[#c2410c]">
            {ordersTotals.pending}
          </span>
        ) : null}
      </button>
    </div>
  );

  // =========================================================================
  // 手机端专属旗舰原生流式体验（消除嵌套滚动盒与滑几十屏才见下单台的痛点）
  // =========================================================================
  if (isMobile) {
    return (
      <div
        data-testid="api-otp-workspace"
        data-mobile-view="true"
        className="flex min-h-0 w-full flex-1 flex-col gap-3 pb-28"
      >
        <Suspense fallback={null}>
          <ApiOtpQuerySync onSync={handleSyncQuery} />
        </Suspense>

        {/* 移动端紧凑暖瓷玻璃顶卡 */}
        <section
          data-testid="api-otp-unified-header"
          className={cn(glass.surface, "shrink-0 overflow-hidden rounded-[24px]")}
        >
          <div className={cn(glass.hero, "space-y-3 px-3.5 py-3")}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className={cn(glass.icon, "flex h-9 w-9 shrink-0")}>
                  <Zap className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <h1 className="truncate text-[17px] font-black tracking-tight text-[#17120E]">
                    {activeTab === "buy" ? "API 邮箱接码" : "API 接码工作台"}
                  </h1>
                  <p className="truncate text-[11px] font-medium text-[#7A685B]">
                    {activeTab === "buy"
                      ? "原生 Gmail · 独立安全中转 · 付款并发出号"
                      : `已出码 ${ordersTotals.done}/${ordersTotals.mailboxes} · 一键并发取码`}
                  </p>
                </div>
              </div>
              <Link
                href="/api-docs#api-otp-proxy"
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#ebd8c7] bg-white/80 px-2.5 py-1.5 text-[11px] font-bold text-[#6E5C4E] shadow-sm transition active:scale-95"
              >
                <BookOpen className="h-3 w-3 text-[#C24D18]" />
                <span>API 文档</span>
              </Link>
            </div>
            {dualTabSegment}
          </div>
        </section>

        {activeTab === "buy" ? (
          <div data-testid="api-otp-mobile-buy" className="space-y-3">
            {/* 搜索栏 + 实时在库状态 + 5 大分类横滑筛选 */}
            <div className={cn(glass.surface, "space-y-2.5 rounded-[22px] p-3")}>
              <div className="flex items-center gap-2">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9A7A62]" />
                  <input
                    data-testid="api-otp-search-input"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="搜索商品、平台或规格"
                    className="h-10 w-full rounded-xl border border-[#ebd8c7]/90 bg-white/80 pl-9 pr-8 text-[13px] text-[#17120E] outline-none placeholder:text-[#9A8472] focus:border-[#D96325] focus:bg-white focus:ring-2 focus:ring-[#D96325]/20"
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      aria-label="清空搜索"
                      onClick={() => setSearchQuery("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9A7A62]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  ) : null}
                </div>
                <div
                  data-testid="api-otp-available-projects-badge"
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-2.5 text-[11px] font-bold",
                    liveAvailableCount > 0 && upstreamBalanceOk
                      ? "border-emerald-200/90 bg-emerald-50/85 text-emerald-800"
                      : "border-amber-200/90 bg-amber-50/85 text-amber-800"
                  )}
                >
                  <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                    <span
                      className={cn(
                        "absolute inline-flex h-full w-full animate-ping rounded-full opacity-75",
                        liveAvailableCount > 0 && upstreamBalanceOk ? "bg-emerald-400" : "bg-amber-400"
                      )}
                    />
                    <span
                      className={cn(
                        "relative inline-flex h-2 w-2 rounded-full",
                        liveAvailableCount > 0 && upstreamBalanceOk ? "bg-emerald-500" : "bg-amber-500"
                      )}
                    />
                  </span>
                  <span className="font-mono font-black">{liveAvailableCount} 项</span>
                </div>
              </div>

              {/* 5 大业务分类横滑胶囊 */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {FIVEMAIL_CATEGORIES.map((cat) => {
                  const active = category === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategory(cat.id)}
                      className={cn(
                        "shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-[11.5px] font-bold transition",
                        active
                          ? "border-[#1C1917] bg-[#1C1917] text-white shadow-sm"
                          : "border-[#ebd8c7]/90 bg-white/75 text-[#5A493C] active:scale-95"
                      )}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 整页顺滑项目卡片流（无嵌套滚动陷阱，点卡片即拉起吸底快速下单抽屉） */}
            <div className="space-y-2">
              {catalogLoading ? (
                <div className={cn(glass.surface, "flex h-44 items-center justify-center gap-2 rounded-[22px] text-sm text-slate-500")}>
                  <Loader2 className="h-4 w-4 animate-spin text-primary" />
                  正在加载接码项目...
                </div>
              ) : filteredCatalog.length === 0 ? (
                <div className={cn(glass.surface, "flex flex-col items-center justify-center gap-1.5 rounded-[22px] px-4 py-12 text-center text-sm text-slate-500")}>
                  <p className="font-bold text-[#17120E]">未找到匹配「{searchQuery}」的接码项目</p>
                  <p className="text-xs text-[#7A685B]">可尝试清空关键词或切换上方全部分类</p>
                </div>
              ) : (
                filteredCatalog.map((item) => {
                  const isSelected = selectedService?.code === item.code;
                  const inCartQty = cartQtyByCode.get(item.code) ?? 0;
                  const isOutOfStock = item.stock <= 0;
                  return (
                    <div
                      key={item.code}
                      className={cn(
                        "relative flex items-center gap-2.5 rounded-[20px] border p-3 transition-all",
                        isSelected
                          ? "border-[#D96325]/60 bg-white shadow-[0_12px_28px_-18px_rgba(184,69,20,0.45)]"
                          : "border-white/95 bg-white/85 shadow-[0_6px_18px_-14px_rgba(89,56,30,0.25)]"
                      )}
                    >
                      <button
                        type="button"
                        data-testid={`api-otp-service-${item.code}`}
                        onClick={() => handleMobileSelectService(item)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left active:scale-[0.99]"
                      >
                        <span
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xs font-black text-white shadow-sm"
                          style={{ background: item.color }}
                        >
                          {item.abbr}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-[13.5px] font-extrabold text-[#17120E]">
                              {item.name}
                            </span>
                            <span className="shrink-0 rounded-full bg-[#FAF0E4] px-2 py-0.5 text-[9.5px] font-bold text-[#9A4B24]">
                              {item.badge}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-[11px] text-[#7A685B]">{item.description}</p>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="font-mono text-[15px] font-black text-[#C24D18]">
                            {`¥${item.sellPriceCny.toFixed(2)}`}
                          </div>
                          <div
                            className={cn(
                              "text-[10px] font-bold tabular-nums",
                              isOutOfStock
                                ? "text-slate-400"
                                : item.stock <= 50
                                  ? "text-amber-600"
                                  : "text-emerald-600"
                            )}
                          >
                            {isOutOfStock ? "暂缺" : `库 ${item.stock.toLocaleString("zh-CN")}`}
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        disabled={isOutOfStock}
                        data-testid={`api-otp-quick-cart-${item.code}`}
                        aria-label={`加入购物车：${item.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleAddToCart(item, 1);
                        }}
                        className={cn(
                          "relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition active:scale-95",
                          isOutOfStock
                            ? "border-slate-200 bg-slate-100/80 text-slate-300"
                            : inCartQty > 0
                              ? "border-[#241B15] bg-[#241B15] text-[#FFF9F2] shadow-[0_8px_18px_-8px_rgba(36,27,21,0.55)] hover:bg-[#3A2B21]"
                              : "border-[#ebd8c7] bg-[#FCF9F4] text-[#9A4B24]"
                        )}
                      >
                        <ShoppingCart className="h-4 w-4" />
                        {inCartQty > 0 ? (
                          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9.5px] font-extrabold leading-none text-white ring-2 ring-white">
                            {inCartQty > 99 ? "99+" : inCartQty}
                          </span>
                        ) : null}
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {/* 固定底部暖瓷玻璃结算坞：随时一键打开下单抽屉或购物车 */}
            <div
              data-testid="api-otp-mobile-dock"
              className="fixed inset-x-0 bottom-0 z-40 border-t border-white/95 bg-[#fffaf4]/95 px-3.5 pb-[max(12px,env(safe-area-inset-bottom))] pt-2.5 shadow-[0_-14px_34px_-16px_rgba(89,56,30,0.32)] backdrop-blur-xl"
            >
              <div className="mx-auto flex max-w-[540px] items-center gap-2.5">
                <button
                  type="button"
                  data-testid="api-otp-cart-button"
                  onClick={() => setCartOpen(true)}
                  className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#ebd8c7] bg-white text-[#9A4B24] shadow-sm active:scale-95"
                  aria-label="打开购物车"
                >
                  <ShoppingCart className="h-4 w-4" />
                  {cartTotalQty > 0 ? (
                    <span
                      data-testid="api-otp-cart-badge"
                      className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-black leading-none text-white ring-2 ring-white"
                    >
                      {cartTotalQty > 99 ? "99+" : cartTotalQty}
                    </span>
                  ) : null}
                </button>

                <div className="min-w-0 flex-1">
                  {resolvedCartLines.length > 0 ? (
                    <>
                      <div className="truncate text-[11px] font-bold text-[#7A685B]">
                        购物车已选 {resolvedCartLines.length} 项 · 共 {cartTotalQty} 个
                      </div>
                      <div className="font-mono text-base font-black text-[#C24D18]">
                        ¥{cartTotalNum.toFixed(2)}
                      </div>
                    </>
                  ) : selectedService ? (
                    <>
                      <div className="truncate text-xs font-extrabold text-[#17120E]">
                        {selectedService.name}
                      </div>
                      <div className="font-mono text-[11.5px] font-bold text-[#C24D18]">
                        ¥{selectedService.sellPriceCny.toFixed(2)} / 个 · 点击选量下单
                      </div>
                    </>
                  ) : (
                    <div className="text-xs font-semibold text-[#7A685B]">轻点上方任意项目开始下单</div>
                  )}
                </div>

                <Button
                  type="button"
                  data-testid="api-otp-mobile-open-checkout"
                  disabled={!selectedService && resolvedCartLines.length === 0}
                  onClick={() => {
                    if (resolvedCartLines.length === 0 && selectedService && quantity <= 0 && selectedService.stock > 0) {
                      setQuantity(1);
                    }
                    setMobileCheckoutOpen(true);
                  }}
                  className="h-11 shrink-0 rounded-2xl bg-gradient-to-r from-[#D96325] to-[#BC4715] px-5 text-[13px] font-black text-white shadow-md active:scale-95"
                >
                  <span>{resolvedCartLines.length > 0 ? "去结算" : "立即选购"}</span>
                  <ArrowRight className="ml-1 h-4 w-4" />
                </Button>
              </div>
            </div>

            {/* 手机端暖瓷玻璃吸底极速下单抽屉 */}
            <Dialog open={mobileCheckoutOpen} onOpenChange={setMobileCheckoutOpen}>
              <DialogContent
                overlayClassName="z-[100] bg-stone-950/45 backdrop-blur-[4px]"
                data-testid="api-otp-mobile-checkout-sheet"
                className="!top-auto !bottom-0 !left-0 !right-0 !translate-x-0 !translate-y-0 z-[101] flex max-h-[88dvh] w-full max-w-none flex-col overflow-hidden rounded-t-[28px] rounded-b-none border-t border-white/95 bg-[#fffaf4] p-0 shadow-[0_-24px_60px_-20px_rgba(72,44,20,0.45)]"
              >
                <div className="mx-auto mt-2.5 h-1.5 w-11 shrink-0 rounded-full bg-[#D9C6B2]" />
                <DialogHeader className="shrink-0 border-b border-[#ebd8c7]/75 px-4 pb-3 pt-2.5 text-left">
                  <div className="flex items-center justify-between gap-2.5 pr-7">
                    {selectedService ? (
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xs font-black text-white shadow-sm"
                          style={{ background: selectedService.color }}
                        >
                          {selectedService.abbr}
                        </span>
                        <div className="min-w-0">
                          <DialogTitle className="truncate text-[15px] font-black text-[#17120E]">
                            {selectedService.name}
                          </DialogTitle>
                          <DialogDescription className="mt-0.5 font-mono text-xs font-bold text-[#C24D18]">
                            ¥{selectedService.sellPriceCny.toFixed(2)} / 个 · 库存 {selectedService.stock.toLocaleString("zh-CN")}
                          </DialogDescription>
                        </div>
                      </div>
                    ) : (
                      <DialogTitle className="text-base font-black text-[#17120E]">确认订单</DialogTitle>
                    )}
                  </div>
                </DialogHeader>

                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3.5">
                  {resolvedCartLines.length > 0 ? (
                    <div className="rounded-2xl border border-orange-200/80 bg-[#fff9f2] p-3 text-xs shadow-sm">
                      <div className="mb-1.5 font-extrabold text-[#9A4B24]">
                        本次结算明细（{resolvedCartLines.length} 项 · 共 {cartTotalQty} 个）
                      </div>
                      <div className="max-h-28 space-y-1 overflow-y-auto pr-1">
                        {resolvedCartLines.map((line) => (
                          <div key={line.code} className="flex items-center justify-between gap-2 text-[11px] text-[#4A3B30]">
                            <span className="truncate">{line.service.name} × {line.quantity}</span>
                            <span className="shrink-0 font-mono font-bold text-[#C24D18]">
                              ¥{line.subtotal.toFixed(2)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  {selectedService ? (
                    <>
                      {/* 数量与分隔符 */}
                      <div className="rounded-2xl border border-[#ebd8c7]/85 bg-white p-3.5 shadow-sm">
                        <div className="mb-2 flex items-center justify-between">
                          <span className="text-xs font-extrabold text-[#17120E]">选择数量</span>
                          <button
                            type="button"
                            disabled={quantity <= 0 || selectedMaxQty <= 0}
                            onClick={() => {
                              handleAddToCart(selectedService, quantity, { resetRightQty: false });
                            }}
                            className="inline-flex items-center gap-1 rounded-full bg-[#FAF0E4] px-2.5 py-1 text-[11px] font-bold text-[#C24D18] disabled:opacity-45"
                          >
                            <ShoppingCart className="h-3 w-3" />
                            <span>加入购物车{quantity > 0 ? ` (+${quantity})` : ""}</span>
                          </button>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                          {QUICK_QUANTITIES.map((q) => (
                            <button
                              key={q}
                              type="button"
                              disabled={selectedMaxQty > 0 && q > selectedMaxQty}
                              onClick={() => setQuantity(q)}
                              className={cn(
                                "rounded-xl border py-2 text-center font-mono text-xs font-extrabold transition disabled:opacity-40",
                                quantity === q
                                  ? "border-[#D96325] bg-gradient-to-r from-[#D96325] to-[#BC4715] text-white shadow-sm"
                                  : "border-[#ebd8c7] bg-[#FCF9F4] text-[#3C2F26]"
                              )}
                            >
                              {q}
                            </button>
                          ))}
                        </div>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFE3D6] pt-3">
                          <div className="flex items-center gap-1.5 text-xs text-[#6E5C4E]">
                            <span className="font-semibold">自定义</span>
                            <div className="inline-flex items-center overflow-hidden rounded-xl border border-[#ebd8c7] bg-[#FCF9F4]">
                              <button
                                type="button"
                                onClick={() => setQuantity((v) => Math.max(0, v - 1))}
                                className="flex h-8 w-8 items-center justify-center font-bold text-[#3C2F26]"
                              >
                                −
                              </button>
                              <input
                                type="number"
                                min={0}
                                max={selectedMaxQty || 200}
                                value={quantity}
                                onChange={(e) => {
                                  const parsed = Math.floor(Number(e.target.value));
                                  setQuantity(
                                    Number.isFinite(parsed)
                                      ? Math.max(0, Math.min(selectedMaxQty || 200, parsed))
                                      : 0
                                  );
                                }}
                                className="h-8 w-12 border-x border-[#ebd8c7] bg-white text-center font-mono text-xs font-black text-[#17120E] outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => setQuantity((v) => Math.min(selectedMaxQty || 200, v + 1))}
                                className="flex h-8 w-8 items-center justify-center font-bold text-[#3C2F26]"
                              >
                                +
                              </button>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 text-xs text-[#6E5C4E]">
                            <span className="font-semibold">分隔符</span>
                            <div className="inline-flex items-center gap-0.5 rounded-xl border border-[#ebd8c7] bg-[#FCF9F4] p-0.5">
                              {FIVEMAIL_ALLOWED_SEPARATORS.map((sep) => (
                                <button
                                  key={sep}
                                  type="button"
                                  onClick={() => setSeparator(sep)}
                                  className={cn(
                                    "rounded-lg px-2 py-1 font-mono text-[11px] font-bold",
                                    separator === sep
                                      ? "bg-white text-[#C24D18] shadow-sm ring-1 ring-[#D96325]/25"
                                      : "text-[#7A685B]"
                                  )}
                                >
                                  {sep}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>

                        {/* 可折叠暖瓷交付格式预览 */}
                        <div className="mt-3 border-t border-[#EFE3D6] pt-2.5">
                          <button
                            type="button"
                            onClick={() => setMobilePreviewOpen((v) => !v)}
                            className="flex w-full items-center justify-between text-[11.5px] font-bold text-[#7A685B]"
                          >
                            <span>
                              交付格式预览：<code className="font-mono text-[#C24D18]">邮箱{separator}API</code>
                            </span>
                            <ChevronDown
                              className={cn("h-4 w-4 transition-transform", mobilePreviewOpen && "rotate-180")}
                            />
                          </button>
                          {mobilePreviewOpen ? (
                            <div className="mt-2 overflow-x-auto rounded-xl border border-[#E6D8C8] bg-[#FCF9F4] p-2.5 font-mono text-[10.5px] leading-5 text-[#3C2F26]">
                              {PREVIEW_SAMPLE_EMAILS.slice(0, 2).map((mail, idx) => (
                                <div key={mail} className="whitespace-nowrap">
                                  <span className="font-semibold text-[#17120E]">{mail}</span>
                                  <span className="text-[#C24D18]">{separator}</span>
                                  <span className="text-emerald-700">
                                    https://www.jianlian.shop/api/otp/k_{selectedService.code.slice(0, 3)}
                                    {idx + 1}9f2a8c
                                  </span>
                                </div>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      </div>

                      {/* 支付方式与必填接收邮箱 */}
                      <div className="space-y-3 rounded-2xl border border-[#ebd8c7]/85 bg-white p-3.5 shadow-sm">
                        <div className="space-y-1.5">
                          <div className="text-xs font-extrabold text-[#17120E]">支付方式</div>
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
                            isGuestUser={isGuestUser}
                            availableBalance={availableBalance}
                            balanceInsufficient={balanceInsufficient}
                            disabled={submitting}
                          />
                        </div>

                        <div className="space-y-1">
                          <label
                            htmlFor="api-otp-mobile-contact-email"
                            className="flex items-center gap-1.5 text-xs font-bold text-[#17120E]"
                          >
                            <span>
                              <span className="mr-0.5 text-red-500">*</span>
                              收货与查单邮箱
                            </span>
                            <span className="rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-bold text-red-600">
                              必填
                            </span>
                          </label>
                          <div className="relative">
                            <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9A7A62]" />
                            <input
                              id="api-otp-mobile-contact-email"
                              ref={contactEmailInputRef}
                              type="email"
                              required
                              aria-required="true"
                              value={contactEmail}
                              onChange={(e) => {
                                setContactEmail(e.target.value);
                                if (emailError && e.target.value.trim()) setEmailError(false);
                              }}
                              placeholder="必填：接收发货邮件与查单凭证"
                              className={cn(
                                "h-10 w-full rounded-xl border bg-[#FCF9F4] pl-9 pr-3 text-xs text-[#17120E] outline-none transition focus:bg-white focus:ring-2",
                                emailError
                                  ? "border-red-400 ring-2 ring-red-200"
                                  : "border-[#ebd8c7] focus:border-[#D96325] focus:ring-[#D96325]/20"
                              )}
                            />
                          </div>
                        </div>

                        <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[#6E5C4E] select-none">
                          <input
                            type="checkbox"
                            checked={agreedToTerms}
                            onChange={(e) => setAgreedToTerms(e.target.checked)}
                            className="h-4 w-4 rounded border-orange-300 accent-[#D96325]"
                          />
                          <span className="truncate">
                            我已阅读并同意
                            <Link href="/terms" target="_blank" className="mx-0.5 font-bold text-[#C24D18] underline">
                              用户协议、退款政策与交付规则
                            </Link>
                          </span>
                        </label>
                      </div>
                    </>
                  ) : null}
                </div>

                {/* 抽屉底部行动按钮 */}
                <div className="shrink-0 border-t border-[#ebd8c7]/80 bg-white/95 px-4 pb-[max(14px,env(safe-area-inset-bottom))] pt-3">
                  <Button
                    type="button"
                    data-testid="api-otp-mobile-checkout-submit"
                    disabled={submitting || checkoutTotalQty <= 0}
                    onClick={() => void handleCheckoutSubmit()}
                    className="h-12 w-full rounded-2xl bg-gradient-to-r from-[#D96325] to-[#BC4715] text-sm font-black text-white shadow-md"
                  >
                    {submitting ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                    <span>
                      结算下单 · {checkoutItemCount}项 · {checkoutTotalQty}个 · ¥{apiOtpSubmitTotalCny}
                    </span>
                    <ArrowRight className="ml-1.5 h-4 w-4" />
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        ) : (
          /* 移动端接码订单工作台：清晰 Master-Detail 卡片式视图，告别移动端挤爆表格 */
          <div data-testid="api-otp-mobile-workbench" className="space-y-3">
            {pendingImportOrderNo && pendingImportState !== "idle" ? (
              <div
                data-testid="api-otp-auto-import-banner"
                className={cn(
                  "space-y-2 rounded-2xl border px-3.5 py-3 text-xs",
                  pendingImportState === "failed"
                    ? "border-amber-200 bg-amber-50/90 text-amber-900"
                    : "border-emerald-200 bg-emerald-50/90 text-emerald-900"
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
                      ? `订单 ${pendingImportOrderNo} 已支付成功，正在并发分配原生 Gmail...`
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
                    className="h-8 rounded-xl bg-white text-xs"
                  >
                    刷新订单
                  </Button>
                  <Button type="button" size="sm" variant="outline" asChild className="h-8 rounded-xl bg-white text-xs">
                    <Link href={`/order-success?order_no=${encodeURIComponent(pendingImportOrderNo)}&stay=1`}>
                      查看发货单
                    </Link>
                  </Button>
                </div>
              </div>
            ) : null}

            {ordersUnauthorized ? (
              <section className={cn(glass.surface, "flex flex-col items-center justify-center gap-3 rounded-[24px] px-5 py-12 text-center")}>
                <div className="text-base font-black text-[#17120E]">登录后查看您的 API 接码订单</div>
                <p className="text-xs leading-5 text-[#7A685B]">所有已购原生 Gmail 与安全中转链接都会持久保存，支持手机端一键并发取码。</p>
                <div className="flex w-full flex-col gap-2 pt-1">
                  <Button asChild className="h-11 rounded-2xl bg-gradient-to-r from-[#D96325] to-[#BC4715] text-xs font-black text-white">
                    <Link href={`/login?redirect=${encodeURIComponent("/api-otp?tab=workbench")}`}>立即登录</Link>
                  </Button>
                  <Button variant="outline" asChild className="h-10 rounded-2xl bg-white/80 text-xs font-bold">
                    <Link href="/tools?tool=api-otp">直接粘贴链接批量取码</Link>
                  </Button>
                </div>
              </section>
            ) : ordersLoading ? (
              <section className={cn(glass.surface, "flex h-44 items-center justify-center gap-2 rounded-[24px] text-sm text-slate-500")}>
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                正在加载您的 API 接码订单...
              </section>
            ) : orders.length === 0 ? (
              <section className={cn(glass.surface, "flex flex-col items-center justify-center gap-3 rounded-[24px] px-5 py-12 text-center")}>
                <div className="text-base font-black text-[#17120E]">暂无 API 接码订单</div>
                <p className="text-xs leading-5 text-[#7A685B]">去「选购 API 邮箱」下单后，即可在此实时一键并发取码。</p>
                <div className="flex w-full gap-2 pt-1">
                  <Button
                    type="button"
                    onClick={() => setActiveTab("buy")}
                    className="h-10 flex-1 rounded-2xl bg-gradient-to-r from-[#D96325] to-[#BC4715] text-xs font-black text-white"
                  >
                    去选购 API 邮箱
                  </Button>
                  <Button variant="outline" asChild className="h-10 flex-1 rounded-2xl bg-white/80 text-xs font-bold">
                    <Link href="/tools?tool=api-otp">批量接码工具</Link>
                  </Button>
                </div>
              </section>
            ) : mobileOrderDetailOpen && selectedOrder ? (
              /* 移动端订单取码详情卡片流 */
              <div className="space-y-3">
                <div className={cn(glass.surface, "space-y-3 rounded-[22px] p-3.5")}>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setMobileOrderDetailOpen(false)}
                      className="inline-flex items-center gap-1 rounded-full border border-[#ebd8c7] bg-white px-3 py-1.5 text-xs font-bold text-[#3C2F26]"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      <span>订单列表</span>
                    </button>
                    <Link
                      href={`/order-success?order_no=${encodeURIComponent(selectedOrder.orderNo)}&stay=1`}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#C24D18]"
                    >
                      <span>完整发货单</span>
                      <ExternalLink className="h-3 w-3" />
                    </Link>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-sm font-black text-[#17120E]">{selectedOrder.orderNo}</span>
                      <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                        已支付 ¥{selectedOrder.totalAmount.toFixed(2)}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#7A685B]">
                      {selectedOrder.serviceName.replace(/\s*[（(]\s*g_(?:api|account)_[a-z0-9_-]+\s*[)）]\s*/gi, " ").replace(/\s+/g, " ").trim()} × {selectedOrder.mailboxes.length}
                    </p>
                  </div>

                  <Button
                    type="button"
                    disabled={pollingOrderNo === selectedOrder.orderNo}
                    onClick={() => void handlePollOrder(selectedOrder.orderNo)}
                    className="h-11 w-full rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 text-xs font-black text-white shadow-sm"
                  >
                    {pollingOrderNo === selectedOrder.orderNo ? (
                      <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                    ) : (
                      <Zap className="mr-1.5 h-4 w-4" />
                    )}
                    一键全部并发取码
                  </Button>

                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    <button
                      type="button"
                      onClick={() =>
                        void copyTextSafe(
                          formatOrderLines(selectedOrder, "email_api"),
                          `已复制 ${selectedOrder.mailboxes.length} 行 邮箱${selectedOrder.separator}API`
                        )
                      }
                      className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#ebd8c7] bg-white px-3 py-1.5 text-[11px] font-bold text-[#3C2F26]"
                    >
                      <ClipboardCopy className="h-3 w-3 text-[#C24D18]" />
                      复制 邮箱{selectedOrder.separator}API
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const text = formatOrderLines(selectedOrder, "email_otp");
                        if (!text) return toast.info("当前订单暂无已出码结果");
                        void copyTextSafe(text, "已复制全部已出码结果");
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#ebd8c7] bg-white px-3 py-1.5 text-[11px] font-bold text-[#3C2F26]"
                    >
                      复制验证码
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTxtFile(`${selectedOrder.orderNo}.txt`, formatOrderLines(selectedOrder, "email_api"))
                      }
                      className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#ebd8c7] bg-white px-3 py-1.5 text-[11px] font-bold text-[#3C2F26]"
                    >
                      <Download className="h-3 w-3" />
                      导出 TXT
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSendOrderToBatchTool(selectedOrder)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#ebd8c7] bg-[#FAF0E4] px-3 py-1.5 text-[11px] font-bold text-[#C24D18]"
                    >
                      <Sparkles className="h-3 w-3" />
                      批量工具
                    </button>
                  </div>
                </div>

                {/* 单列暖瓷邮箱取码卡片流 */}
                <div className="space-y-2.5">
                  {selectedOrder.mailboxes.map((mb) => {
                    const expiredReason = normalizeOtpExpiredReason(mb.expiredReason);
                    const isExpired = mb.otpStatus === "expired" || Boolean(expiredReason);
                    const isDone = !isExpired && mb.otpStatus === "done" && Boolean(mb.otpCode);
                    const expiredMeta = isExpired ? getOtpExpiredReasonMeta(expiredReason) : null;
                    const isRefreshing = pollingMailboxId === mb.id || pollingOrderNo === selectedOrder.orderNo;
                    const safeVerifyUrl =
                      mb.latestMail?.verifyUrl && /^https?:\/\//i.test(mb.latestMail.verifyUrl)
                        ? mb.latestMail.verifyUrl
                        : null;
                    const hasMailDetail = Boolean(
                      !isExpired &&
                        mb.latestMail &&
                        (mb.latestMail.subject || mb.latestMail.from || mb.latestMail.snippet || safeVerifyUrl)
                    );
                    return (
                      <div key={mb.id} className="space-y-2.5 rounded-[20px] border border-white/95 bg-white/90 p-3.5 shadow-sm">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-bold text-[#9A7A62]">#{mb.seqNo}</span>
                          {isDone ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10.5px] font-bold text-emerald-700">
                              <CheckCircle2 className="h-3 w-3" />
                              已出码
                            </span>
                          ) : expiredMeta ? (
                            <span
                              data-expired-reason={expiredReason ?? "expired"}
                              className={cn(
                                "rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold",
                                expiredMeta.tone === "rose"
                                  ? "bg-rose-50 text-rose-700"
                                  : expiredMeta.tone === "amber"
                                    ? "bg-amber-50 text-amber-800"
                                    : "bg-slate-100 text-slate-600"
                              )}
                            >
                              {expiredMeta.badge}
                            </span>
                          ) : (
                            <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[10.5px] font-bold text-amber-700">
                              待取码
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => void copyTextSafe(mb.email, `已复制邮箱 ${mb.email}`)}
                          className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#EFE3D6] bg-[#FCF9F4] px-3 py-2 text-left"
                        >
                          <span className="truncate font-mono text-xs font-extrabold text-[#17120E]">{mb.email}</span>
                          <ClipboardCopy className="h-3.5 w-3.5 shrink-0 text-[#9A7A62]" />
                        </button>

                        {expiredMeta ? (
                          <div
                            data-testid="api-otp-expired-notice"
                            data-expired-reason={expiredReason ?? "expired"}
                            className={cn(
                              "rounded-xl border px-3 py-2 text-[11px] leading-4",
                              expiredMeta.tone === "rose"
                                ? "border-rose-200 bg-rose-50/70 text-rose-700"
                                : expiredMeta.tone === "amber"
                                  ? "border-amber-200 bg-amber-50/70 text-amber-800"
                                  : "border-slate-200 bg-slate-50 text-slate-600"
                            )}
                          >
                            {expiredMeta.message}
                          </div>
                        ) : null}

                        <div className="flex items-center gap-2">
                          {isDone ? (
                            <button
                              type="button"
                              onClick={() => void copyTextSafe(mb.otpCode!, `已复制验证码 ${mb.otpCode}`)}
                              className="flex h-10 flex-1 items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 font-mono text-sm font-black tracking-widest text-emerald-700"
                            >
                              <span className="truncate">{mb.otpCode}</span>
                              <ClipboardCopy className="h-3.5 w-3.5 shrink-0" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isRefreshing || isExpired}
                              onClick={() => void handlePollOrder(selectedOrder.orderNo, mb.id)}
                              className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#FAF0E4] text-xs font-extrabold text-[#C24D18] disabled:opacity-50"
                            >
                              <RefreshCw className={cn("h-3.5 w-3.5", isRefreshing && "animate-spin")} />
                              <span>{expiredMeta ? expiredMeta.badge : "立即取码"}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void copyTextSafe(mb.proxyUrl, "已复制安全中转 API 链接")}
                            className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border border-[#ebd8c7] bg-white px-3 text-[11px] font-bold text-[#5A493C]"
                          >
                            复制 API
                          </button>
                        </div>

                        {hasMailDetail && mb.latestMail ? (
                          <div
                            data-testid="api-otp-mail-summary"
                            className="space-y-1.5 rounded-xl border border-[#EFE3D6] bg-[#FCF9F4] p-2.5 text-[11px] text-[#5A493C]"
                          >
                            {mb.latestMail.subject ? (
                              <div className="font-bold text-[#17120E] break-words">{mb.latestMail.subject}</div>
                            ) : null}
                            {mb.latestMail.snippet ? (
                              <div className="break-words text-[#6E5C4E]">{mb.latestMail.snippet}</div>
                            ) : null}
                            {safeVerifyUrl ? (
                              <a
                                href={safeVerifyUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg bg-[#D96325] px-2.5 py-1 text-[11px] font-bold text-white"
                              >
                                打开确认链接
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              /* 移动端订单列表视图 */
              <div className="space-y-2.5">
                <div className={cn(glass.surface, "space-y-2.5 rounded-[22px] p-3")}>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9A7A62]" />
                    <input
                      value={orderSearch}
                      onChange={(e) => setOrderSearch(e.target.value)}
                      placeholder="搜订单号、邮箱或 Gmail..."
                      className="h-9 w-full rounded-xl border border-[#ebd8c7] bg-white/85 pl-8 pr-3 text-xs outline-none focus:border-[#D96325]"
                    />
                  </div>
                  <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    {(
                      [
                        ["all", `全部 (${ordersTotals.orders})`],
                        ["pending", "待取码"],
                        ["done", "已全部出码"],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setOrderStatusFilter(id)}
                        className={cn(
                          "shrink-0 rounded-full border px-3 py-1 text-[11.5px] font-bold",
                          orderStatusFilter === id
                            ? "border-[#1C1917] bg-[#1C1917] text-white"
                            : "border-[#ebd8c7] bg-white/80 text-[#5A493C]"
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {orders.map((order) => {
                  const done = order.mailboxes.filter((m) => m.otpStatus === "done").length;
                  const total = order.mailboxes.length;
                  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
                  return (
                    <button
                      key={order.orderNo}
                      type="button"
                      onClick={() => {
                        setSelectedOrderNo(order.orderNo);
                        setMobileOrderDetailOpen(true);
                      }}
                      className="flex w-full flex-col gap-2 rounded-[20px] border border-white/95 bg-white/90 p-3.5 text-left shadow-sm active:scale-[0.99]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-xs font-black text-[#9A4B24]">{order.orderNo}</span>
                        <span
                          className={cn(
                            "shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-bold",
                            done === total ? "bg-emerald-50 text-emerald-700" : "bg-orange-50 text-[#C24D18]"
                          )}
                        >
                          {`${done}/${total} 出码`}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-extrabold text-[#17120E]">
                          {order.serviceName.replace(/\s*[（(]\s*g_(?:api|account)_[a-z0-9_-]+\s*[)）]\s*/gi, " ").replace(/\s+/g, " ").trim()} × {total}
                        </span>
                        <ChevronRight className="h-4 w-4 shrink-0 text-[#9A7A62]" />
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-orange-100">
                        <div className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-500" style={{ width: `${pct}%` }} />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-[#7A685B]">
                        <span>{formatDateTime(order.createdAt)}</span>
                        <strong className="font-mono text-[#17120E]">¥{order.totalAmount.toFixed(2)}</strong>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 购物车明细弹窗（适配手机端吸底） */}
        <Dialog open={cartOpen} onOpenChange={setCartOpen}>
          <DialogContent
            overlayClassName="z-[100] bg-stone-950/40 backdrop-blur-[4px]"
            className="!top-auto !bottom-0 !left-0 !right-0 !translate-x-0 !translate-y-0 z-[101] flex max-h-[85dvh] w-full max-w-none flex-col overflow-hidden rounded-t-[28px] rounded-b-none border-t border-white/95 bg-[#fffaf4] p-0 shadow-2xl"
          >
            <div className="mx-auto mt-2.5 h-1.5 w-11 shrink-0 rounded-full bg-[#D9C6B2]" />
            <DialogHeader className="shrink-0 border-b border-[#ebd8c7]/75 px-4 py-3 text-left">
              <div className="flex items-center justify-between pr-6">
                <div>
                  <DialogTitle className="text-base font-black text-[#17120E]">API 接码购物车</DialogTitle>
                  <DialogDescription className="text-xs text-[#7A685B]">多项目合并结算</DialogDescription>
                </div>
                {resolvedCartLines.length > 0 ? (
                  <button
                    type="button"
                    onClick={handleClearCart}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-[#7A685B]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    清空
                  </button>
                ) : null}
              </div>
            </DialogHeader>
            <div className="min-h-[200px] flex-1 space-y-2 overflow-y-auto px-4 py-3">
              {resolvedCartLines.length === 0 ? (
                <div className="flex h-40 flex-col items-center justify-center gap-2 text-center text-xs text-[#7A685B]">
                  <ShoppingCart className="h-6 w-6 text-[#C24D18]" />
                  <p className="font-bold text-[#17120E]">购物车还是空的</p>
                </div>
              ) : (
                resolvedCartLines.map((line) => (
                  <div key={line.code} className="flex items-center gap-2.5 rounded-2xl border border-[#ebd8c7]/80 bg-white p-2.5">
                    <span
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[10px] font-black text-white"
                      style={{ background: line.service.color }}
                    >
                      {line.service.abbr}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-extrabold text-[#17120E]">{line.service.name}</div>
                      <div className="font-mono text-[11px] font-bold text-[#C24D18]">¥{line.subtotal.toFixed(2)}</div>
                    </div>
                    <div className="inline-flex items-center overflow-hidden rounded-lg border border-[#ebd8c7] bg-[#FCF9F4]">
                      <button
                        type="button"
                        onClick={() => handleUpdateCartQty(line.code, line.quantity - 1)}
                        className="flex h-7 w-7 items-center justify-center text-[#3C2F26]"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="w-8 text-center font-mono text-xs font-black text-[#17120E]">{line.quantity}</span>
                      <button
                        type="button"
                        onClick={() => handleUpdateCartQty(line.code, line.quantity + 1)}
                        className="flex h-7 w-7 items-center justify-center text-[#3C2F26]"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveCartItem(line.code)}
                      className="flex h-7 w-7 items-center justify-center text-[#9A7A62]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
            <div className="flex shrink-0 items-center justify-between gap-3 border-t border-[#ebd8c7] bg-white px-4 pb-[max(14px,env(safe-area-inset-bottom))] pt-3">
              <div className="font-mono text-lg font-black text-[#C24D18]">¥{cartTotalNum.toFixed(2)}</div>
              <Button
                type="button"
                disabled={submitting || resolvedCartLines.length === 0}
                onClick={() => {
                  setCartOpen(false);
                  setMobileCheckoutOpen(true);
                }}
                className="h-10 rounded-xl bg-gradient-to-r from-[#D96325] to-[#BC4715] px-5 text-xs font-black text-white"
              >
                去核对并结算 · {cartTotalQty} 个
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  return (
    <div
      data-testid="api-otp-workspace"
      className="flex min-h-0 w-full flex-1 flex-col gap-3.5"
    >
      <Suspense fallback={null}>
        <ApiOtpQuerySync onSync={handleSyncQuery} />
      </Suspense>

      {/* 共享稳定磨砂玻璃顶栏：与全球接码/账号充值保持完全统一的通透玻璃材质 */}
      <section
        data-testid="api-otp-unified-header"
        className={cn(
          glass.surface,
          "shrink-0 overflow-hidden"
        )}
      >
        <div
          className={cn(
            glass.hero,
            "flex flex-col justify-between gap-2.5 px-4 py-2.5 sm:px-5 lg:min-h-[72px] lg:flex-row lg:items-center"
          )}
        >
          {activeTab === "buy" ? (
            <div className="flex min-w-0 items-center gap-3">
              <div className={cn(glass.icon, "hidden h-10 w-10 sm:flex")}>
                <Zap className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-emerald-200/85 bg-emerald-50/80 px-2 py-0.5 text-[10.5px] font-bold text-emerald-700">
                    自动并发出号 · 秒级直达
                  </span>
                  <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-sky-200/85 bg-sky-50/80 px-2 py-0.5 text-[10.5px] font-bold text-sky-700">
                    发货格式：邮箱----API（独立安全中转）
                  </span>
                  <Link
                    href="/api-docs#api-otp-proxy"
                    className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#ebd8c7]/90 bg-white/65 px-2 py-0.5 text-[10.5px] font-semibold text-slate-600 transition hover:border-orange-300 hover:bg-white/90 hover:text-primary"
                  >
                    <BookOpen className="h-3 w-3" />
                    API 文档
                  </Link>
                </div>
                <div className="mt-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                  <h1 className="text-lg font-black tracking-tight text-slate-950 sm:text-xl">
                    API 邮箱接码专区
                  </h1>
                  <p className="text-xs text-slate-600">
                    支持多平台快速检索，支付后服务端并发分配原生 Gmail 与 Jianlian 独立安全中转链接。
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex min-w-0 items-center gap-3.5">
              <div className={cn(glass.icon, "hidden h-11 w-11 sm:flex")}>
                <Zap className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded-full border border-sky-200/85 bg-sky-50/80 px-2.5 py-0.5 text-[11px] font-bold text-sky-700">
                    独立于普通商城订单
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200/85 bg-emerald-50/80 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                    {`已出码 ${ordersTotals.done} / ${ordersTotals.mailboxes}`}
                  </span>
                  {ordersTotals.pending > 0 ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-orange-200/85 bg-orange-50/80 px-2.5 py-0.5 text-[11px] font-bold text-[#c2410c]">
                      {`待取码 ${ordersTotals.pending} 个`}
                    </span>
                  ) : null}
                  <Link
                    href="/api-docs#api-otp-proxy"
                    className="inline-flex items-center gap-1 rounded-full border border-[#ebd8c7]/90 bg-white/65 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 transition hover:border-orange-300 hover:bg-white/90 hover:text-primary"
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
            </div>
          )}
          {dualTabSegment}
        </div>
      </section>

      {activeTab === "buy" ? (
        <>
          {/* 主工作区：1280px+ 双栏等高，1024-1279px 上下流防止列表项压成单字母及标签遮挡价格 */}
          <div className="grid min-h-0 flex-1 grid-cols-1 items-stretch gap-3.5 xl:overflow-hidden xl:grid-cols-[minmax(0,1fr)_428px] 2xl:grid-cols-[minmax(0,1fr)_488px]">
            {/* 左栏：搜索 + 5 分类胶囊 + 通透磨砂单列平台列表 */}
            <section
              className={cn(
                glass.surface,
                "catalog-secondary-enter flex min-h-[420px] flex-col gap-2.5 p-3.5 sm:p-4 md:h-full md:min-h-0"
              )}
              style={{ animationDelay: "40ms" }}
            >
              <div className="flex items-center gap-2">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    data-testid="api-otp-search-input"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="搜索商品、平台或规格"
                    className="h-10 w-full rounded-xl border border-[#ebd8c7]/85 bg-white/60 pl-9 pr-3 text-xs leading-normal text-slate-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] outline-none transition placeholder:text-slate-400 focus:border-primary focus:bg-white/90 focus:ring-2 focus:ring-primary/20 sm:text-sm"
                  />
                </div>
                <div
                  data-testid="api-otp-available-projects-badge"
                  title="每 30 秒实时同步在库与可发状态，避免下单发不出货"
                  className={cn(
                    "inline-flex shrink-0 items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold shadow-[inset_0_1px_0_rgba(255,255,255,0.75)]",
                    liveAvailableCount > 0 && upstreamBalanceOk
                      ? "border-emerald-200/85 bg-emerald-50/75 text-emerald-800"
                      : "border-amber-200/85 bg-amber-50/80 text-amber-800"
                  )}
                >
                  <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
                    <span
                      className={cn(
                        "absolute inline-flex h-full w-full animate-ping rounded-full opacity-75",
                        liveAvailableCount > 0 && upstreamBalanceOk ? "bg-emerald-400" : "bg-amber-400"
                      )}
                    />
                    <span
                      className={cn(
                        "relative inline-flex h-2.5 w-2.5 rounded-full",
                        liveAvailableCount > 0 && upstreamBalanceOk ? "bg-emerald-500" : "bg-amber-500"
                      )}
                    />
                  </span>
                  <span className="whitespace-nowrap">
                    可用接码项目{" "}
                    <strong className="font-mono font-black">{liveAvailableCount} 项</strong>
                  </span>
                </div>
              </div>

              {/* 单列平台列表（动态顶底渐隐遮罩 + 一级选项同款丝滑滑块与细腻进场动画） */}
              <div
                ref={catalogListFade.ref}
                {...catalogListFade.scrollFadeProps}
                className="sidebar-scroll detail-scroll-fade relative isolate min-h-0 flex-1 space-y-2 overflow-y-auto pr-1"
              >
                {catalogLoading ? (
                  <div className="space-y-2 py-1" role="status" aria-label="正在加载接码项目">
                    {Array.from({ length: 7 }).map((_, index) => (
                      <div
                        key={index}
                        className="catalog-placeholder flex h-[60px] items-center justify-between gap-3 rounded-2xl border px-3.5"
                        style={{ animationDelay: `${Math.min(index * 110, 660)}ms` }}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-50/90">
                            <span className="h-2 w-2 rounded-full bg-[#ea580c]/35" />
                          </div>
                          <div className="min-w-0 flex-1 space-y-2">
                            <div className="h-3.5 rounded-md bg-gradient-to-r from-[#f3e5d7] to-[#faf2ea]" style={{ width: `${[54, 66, 60, 48, 62][index % 5]}%` }} />
                            <div className="h-2.5 rounded-md bg-[#f7eee4]" style={{ width: `${[36, 44, 40, 32, 42][index % 5]}%` }} />
                          </div>
                        </div>
                        <div className="h-5 w-14 shrink-0 rounded-full bg-orange-50/95" />
                      </div>
                    ))}
                  </div>
                ) : filteredCatalog.length === 0 ? (
                  <div className="flex h-40 flex-col items-center justify-center gap-1.5 text-center text-sm text-slate-500">
                    <p className="font-semibold text-slate-700">未找到匹配「{searchQuery}」的接码项目</p>
                    <p className="text-xs text-slate-400">可尝试搜索「万能」或「AnyMail」使用全平台通用通道</p>
                  </div>
                ) : (
                  filteredCatalog.map((item, index) => {
                    const isSelected = selectedService?.code === item.code;
                    const inCartQty = cartQtyByCode.get(item.code) ?? 0;
                    const isOutOfStock = item.stock <= 0;
                    return (
                      <div
                        key={item.code}
                        data-wheel-item={item.code}
                        className={cn("relative z-10", index < 14 && "catalog-enter-item")}
                        style={index < 14 ? { animationDelay: `${Math.min(index * 18, 216)}ms` } : undefined}
                      >
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          data-testid={`api-otp-service-${item.code}`}
                          onClick={() => handleSelectService(item.code)}
                          className={cn(
                            selectionMotion.item,
                            "relative z-10 flex w-full cursor-pointer items-center gap-3 rounded-2xl border py-2.5 pl-3.5 pr-14 text-left transition-colors",
                            isSelected
                              ? "border-transparent bg-transparent"
                              : "border-slate-100/80 bg-white/70 shadow-[0_2px_10px_-6px_rgba(15,23,42,0.08)]"
                          )}
                        >
                          <TempPhoneAppLogo
                            code={item.code}
                            name={item.name}
                            size="lg"
                            fallbackAbbr={item.abbr}
                            fallbackColor={item.color}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                data-selection-title
                                className={cn(
                                  "truncate text-sm font-bold",
                                  isSelected ? "text-[#c2410c]" : "text-slate-900"
                                )}
                              >
                                {item.name}
                              </span>
                              <span className="shrink-0 rounded-full border border-[#f2d6bc]/80 bg-white/75 px-2 py-0.5 text-[10px] font-semibold text-[#c2410c]">
                                {item.badge}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate text-[11.5px] text-slate-500">{item.description}</p>
                          </div>
                          <div className="shrink-0 text-right">
                            <div className="font-mono text-[15px] font-extrabold text-[#c85e22]">
                              {`¥${item.sellPriceCny.toFixed(2)}`}
                            </div>
                            <div
                              className={cn(
                                "text-[10.5px] font-semibold tabular-nums",
                                isOutOfStock
                                  ? "text-slate-400"
                                  : item.stock <= 50
                                    ? "text-amber-600"
                                    : "text-emerald-600"
                              )}
                            >
                              {isOutOfStock ? "暂时缺货" : `库存 ${item.stock.toLocaleString("zh-CN")}`}
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          disabled={isOutOfStock}
                          data-testid={`api-otp-quick-cart-${item.code}`}
                          title={isOutOfStock ? "暂时缺货" : `加入购物车：${item.name}`}
                          aria-label={`加入购物车：${item.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAddToCart(item, 1);
                          }}
                          className={cn(
                            "absolute right-3 top-1/2 z-20 flex h-9 w-9 -translate-y-1/2 shrink-0 items-center justify-center rounded-xl border transition-all active:scale-95",
                            isOutOfStock
                              ? "cursor-not-allowed border-slate-200/80 bg-slate-100/70 text-slate-300"
                              : inCartQty > 0
                                ? "border-[#241B15] bg-[#241B15] text-[#FFF9F2] shadow-[0_8px_18px_-8px_rgba(36,27,21,0.55)] hover:bg-[#3A2B21]"
                                : "border-[#ebd8c7]/90 bg-white/85 text-[#c85e22] shadow-[inset_0_1px_0_#fff] hover:border-primary hover:bg-white"
                          )}
                        >
                          <ShoppingCart className="h-4 w-4" />
                          {inCartQty > 0 ? (
                            <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9.5px] font-extrabold leading-none text-white shadow-xs ring-2 ring-white">
                              {inCartQty > 99 ? "99+" : inCartQty}
                            </span>
                          ) : null}
                        </button>
                      </div>
                    );
                  })
                )}
                <SecondarySlidingIndicator
                  containerRef={catalogListFade.ref}
                  activeId={selectedService?.code ?? ""}
                  ready={!catalogLoading && filteredCatalog.length > 0}
                  layoutKey={`${searchQuery}:${filteredCatalog.length}`}
                />
              </div>
            </section>

            {/* 右栏：等高重构极速下单磨砂玻璃工作台（动态顶底渐隐遮罩） */}
            <section
              data-testid="api-otp-order-workbench"
              className={cn(
                glass.surface,
                "flex flex-col justify-between gap-2.5 p-3.5 sm:p-4 lg:h-full lg:min-h-0"
              )}
            >
              {selectedService ? (
                <>
                  {/* 顶部选中项目磨砂内嵌卡 */}
                  {!user ? (
                    <div className="flex shrink-0 items-center justify-between gap-2 rounded-xl border border-amber-200/90 bg-amber-50/85 px-3 py-2 text-[11.5px] text-amber-900">
                      <span className="truncate">登录后即可结算，当前所选项目与数量将自动保留</span>
                      <button
                        type="button"
                        onClick={redirectGuestToLogin}
                        className="shrink-0 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-amber-700 cursor-pointer"
                      >
                        去登录
                      </button>
                    </div>
                  ) : null}
                  <div className={cn(glass.inset, "flex shrink-0 items-center gap-3 rounded-2xl px-3.5 py-2.5")}>
                    <TempPhoneAppLogo
                      code={selectedService.code}
                      name={selectedService.name}
                      size="xl"
                      fallbackAbbr={selectedService.abbr}
                      fallbackColor={selectedService.color}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[15px] font-extrabold text-slate-950">
                          {selectedService.name}
                        </span>
                        <span className="shrink-0 rounded-full border border-emerald-200/85 bg-emerald-50/85 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                          自动发货
                        </span>
                      </div>
                    </div>
                    <div className="shrink-0 whitespace-nowrap font-mono text-base font-black text-[#c85e22]">
                      {`¥${selectedService.sellPriceCny.toFixed(2)}`}
                      <span className="ml-0.5 text-xs font-semibold text-slate-500">/ 个</span>
                    </div>
                  </div>

                  {/* 中部可滚动参数区：挂载动态顶底渐隐遮罩（未滚无顶罩，下拉展开及滚动带细腻动画） */}
                  <div
                    ref={workbenchFormFade.ref}
                    {...workbenchFormFade.scrollFadeProps}
                    data-testid="api-otp-workbench-scroll"
                    className="sidebar-scroll detail-scroll-fade min-h-0 flex-1 space-y-2 overflow-y-auto px-0.5 py-0.5 pb-2"
                  >
                    {/* 卡片 1：批量选购数量、加入购物车 & 分隔符（磨砂内嵌） */}
                    <div className={cn(glass.inset, "rounded-2xl p-2.5")}>
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-800">选购数量与交付格式</span>
                        <button
                          type="button"
                          data-testid="api-otp-add-to-cart-btn"
                          disabled={quantity <= 0 || selectedMaxQty <= 0}
                          onClick={() => handleAddToCart(selectedService, quantity, { resetRightQty: true })}
                          className={cn(
                            "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition-all",
                            quantity > 0 && selectedMaxQty > 0
                              ? "bg-gradient-to-r from-[#df7334] to-[#ea580c] text-white shadow-2xs hover:opacity-95"
                              : "cursor-not-allowed border border-[#ebd8c7]/75 bg-white/45 text-slate-400"
                          )}
                        >
                          <ShoppingCart className="h-3 w-3" />
                          加入购物车{quantity > 0 ? ` (+${quantity})` : ""}
                        </button>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                        {QUICK_QUANTITIES.map((q) => (
                          <button
                            key={q}
                            type="button"
                            disabled={selectedMaxQty > 0 && q > selectedMaxQty}
                            onClick={() => setQuantity(q)}
                            className={cn(
                              "rounded-xl border py-1.5 text-center text-xs font-bold transition-all disabled:cursor-not-allowed disabled:opacity-45",
                              quantity === q
                                ? "border-primary bg-gradient-to-r from-[#df7334] to-[#ea580c] text-white shadow-xs"
                                : "border-[#ebd8c7]/80 bg-white/60 text-slate-700 shadow-[inset_0_1px_0_#fff] hover:border-orange-300 hover:bg-white/95"
                            )}
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#ebd8c7]/65 pt-2.5">
                        <div className="flex items-center gap-1.5 text-xs text-slate-500">
                          <span className="font-medium">自定义</span>
                          <div className="inline-flex items-center overflow-hidden rounded-xl border border-[#ebd8c7]/90 bg-white/60 shadow-[inset_0_1px_0_#fff]">
                            <button
                              type="button"
                              onClick={() => setQuantity((v) => Math.max(0, v - 1))}
                              className="flex h-7 w-7 items-center justify-center text-sm font-bold text-slate-700 transition hover:bg-white/90"
                            >
                              −
                            </button>
                            <input
                              type="number"
                              min={0}
                              max={selectedMaxQty || 200}
                              value={quantity}
                              onChange={(e) => {
                                const parsed = Math.floor(Number(e.target.value));
                                setQuantity(
                                  Number.isFinite(parsed)
                                    ? Math.max(0, Math.min(selectedMaxQty || 200, parsed))
                                    : 0
                                );
                              }}
                              className="h-7 w-12 border-x border-[#ebd8c7]/80 bg-white/80 text-center font-mono text-xs font-bold text-slate-900 outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => setQuantity((v) => Math.min(selectedMaxQty || 200, v + 1))}
                              className="flex h-7 w-7 items-center justify-center text-sm font-bold text-slate-700 transition hover:bg-white/90"
                            >
                              +
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 text-xs text-slate-500">
                          <span className="font-medium">分隔符</span>
                          <div className="inline-flex items-center gap-1 rounded-xl border border-[#ebd8c7]/85 bg-white/55 p-0.5 shadow-[inset_0_1px_0_#fff]">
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

                    {/* 卡片 2：暖瓷玻璃发货格式预览（清晰语法高亮，与全站通透暖瓷风格统一） */}
                    <div className="overflow-hidden rounded-2xl border border-[#ebd8c7]/90 bg-white/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_2px_10px_-6px_rgba(145,92,48,0.14)]">
                      <div className="flex items-center justify-between gap-2 border-b border-[#f0dfd0]/85 bg-gradient-to-r from-[#fff6ec] via-[#fff9f2] to-[#fffaf5] px-3 py-1.5 text-[11px]">
                        <span className="inline-flex items-center gap-1.5 font-bold text-slate-800">
                          <span className="h-1.5 w-1.5 rounded-full bg-[#ea580c]" aria-hidden="true" />
                          <span>发货格式预览</span>
                          <code className="rounded-md bg-orange-100/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#c2410c]">
                            邮箱{separator}API
                          </code>
                        </span>
                        <span className="shrink-0 rounded-full border border-emerald-200/85 bg-emerald-50/90 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                          独立安全中转
                        </span>
                      </div>
                      <div className="overflow-x-auto bg-[#fffdf9]/90 px-3 py-2 font-mono text-[10.5px] leading-[1.65] xl:text-[11px]">
                        {PREVIEW_SAMPLE_EMAILS.slice(0, Math.min(2, Math.max(1, checkoutTotalQty || quantity || 2))).map((mail, idx) => (
                          <div key={mail} className="flex items-baseline gap-2 whitespace-nowrap">
                            <span className="select-none text-[10px] font-semibold text-slate-300">
                              0{idx + 1}
                            </span>
                            <span>
                              <span className="font-semibold text-[#0369a1]">{mail}</span>
                              <span className="font-black text-[#ea580c]">{separator}</span>
                              <span className="font-medium text-[#047857]">
                                https://www.jianlian.shop/api/otp/k_{selectedService.code.slice(0, 3)}
                                {idx + 1}9f2a8c
                              </span>
                            </span>
                          </div>
                        ))}
                        <div className="mt-1.5 border-t border-dashed border-[#efe2d5] pt-1.5 font-sans text-[10.5px] text-slate-500">
                          支付后并发生成完整 <strong className="font-mono font-bold text-[#c2410c]">{Math.max(1, checkoutTotalQty)}</strong> 行，单号永久留存并支持工作台一键批量取码
                        </div>
                      </div>
                    </div>

                    {/* 卡片 3：支付方式与必填接收邮箱（磨砂内嵌卡） */}
                    <div className={cn(glass.inset, "space-y-2 rounded-2xl p-2.5")}>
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
                          isGuestUser={isGuestUser}
                          availableBalance={availableBalance}
                          balanceInsufficient={balanceInsufficient}
                          disabled={submitting}
                        />
                      </div>
                      <div className="space-y-1">
                        <label
                          htmlFor="api-otp-contact-email"
                          className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700"
                        >
                          <span>
                            <span className="mr-0.5 text-red-500">*</span>
                            收货与查单邮箱
                          </span>
                          <span className="rounded bg-red-50/90 px-1.5 py-0.5 text-[10px] font-bold text-red-600 ring-1 ring-red-200/75">
                            必填
                          </span>
                        </label>
                        <div className="relative">
                          <Mail className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                          <input
                            id="api-otp-contact-email"
                            ref={contactEmailInputRef}
                            type="email"
                            required
                            aria-required="true"
                            value={contactEmail}
                            onChange={(e) => {
                              setContactEmail(e.target.value);
                              if (emailError && e.target.value.trim()) setEmailError(false);
                            }}
                            placeholder="必填：接收发货邮件与查单凭证的邮箱"
                            className={cn(
                              "h-9 w-full rounded-xl border bg-white/65 pl-8 pr-3 text-xs leading-normal text-slate-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] outline-none transition focus:bg-white/95 focus:ring-2",
                              emailError
                                ? "border-red-400 ring-2 ring-red-200 focus:border-red-500 focus:ring-red-200"
                                : "border-[#ebd8c7]/90 focus:border-primary focus:ring-primary/15"
                            )}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 底部固定区：7/3 结算下单 + 购物车双按钮 */}
                  <div className="shrink-0 space-y-2 border-t border-[#ebd8c7]/70 pt-2.5">
                    <div className="grid grid-cols-[7fr_3fr] gap-2">
                      <Button
                        type="button"
                        data-testid="api-otp-checkout-submit-btn"
                        disabled={submitting || checkoutTotalQty <= 0}
                        onClick={() => void handleCheckoutSubmit()}
                        className="h-10 min-w-0 rounded-xl bg-gradient-to-r from-[#df7334] to-[#ea580c] px-3 text-xs font-extrabold text-white shadow-sm shadow-orange-500/15 hover:opacity-95 sm:text-[13px]"
                      >
                        {submitting ? (
                          <Loader2 className="mr-1.5 h-4 w-4 shrink-0 animate-spin" />
                        ) : null}
                        <span className="truncate">
                          结算下单 · {checkoutItemCount}项 · {checkoutTotalQty}个 · ¥{apiOtpSubmitTotalCny}
                        </span>
                        <ArrowRight className="ml-1 h-4 w-4 shrink-0" />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        data-testid="api-otp-cart-button"
                        onClick={() => setCartOpen(true)}
                        className={cn(
                          glass.button,
                          "relative h-10 min-w-0 overflow-visible rounded-xl px-2 text-xs font-bold text-[#9a4b1f] hover:border-primary hover:bg-white/95 hover:text-primary"
                        )}
                      >
                        <ShoppingCart className="mr-1 h-3.5 w-3.5 shrink-0 text-primary" />
                        <span className="truncate">购物车</span>
                        {cartTotalQty > 0 ? (
                          <span
                            data-testid="api-otp-cart-badge"
                            className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 text-[10.5px] font-extrabold leading-none text-white shadow-sm ring-2 ring-white"
                          >
                            {cartTotalQty > 99 ? "99+" : cartTotalQty}
                          </span>
                        ) : null}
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
          {/* 工作台筛选与订单搜索工具条（磨砂玻璃条） */}
          <div className={cn(glass.surface, "flex shrink-0 flex-wrap items-center justify-between gap-2.5 px-4 py-2.5")}>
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
                      ? "border-primary bg-gradient-to-r from-[#df7334] to-[#ea580c] text-white shadow-2xs"
                      : "border-[#ebd8c7]/80 bg-white/55 text-slate-600 hover:border-orange-300 hover:bg-white/85"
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
                className="h-9 w-full rounded-xl border border-[#ebd8c7]/85 bg-white/60 pl-8 pr-3 text-xs leading-normal shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] outline-none transition focus:border-primary focus:bg-white/90"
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
                        glass.inset,
                        "flex flex-col gap-2 rounded-2xl p-3.5 text-left transition-all",
                        isActive
                          ? "border-[#df7334]/85 bg-gradient-to-r from-[#fff3e6]/90 via-white/85 to-[#fff7ee]/80 ring-1 ring-[#df7334]/25"
                          : "hover:border-orange-300/80 hover:bg-white/80"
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
                          {`${done}/${total} 出码`}
                        </span>
                      </div>
                      <div className="truncate text-xs font-bold text-slate-900">
                        {order.serviceName.replace(/\s*[（(]\s*g_(?:api|account)_[a-z0-9_-]+\s*[)）]\s*/gi, " ").replace(/\s+/g, " ").trim()} × {total}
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
                          {`¥${order.totalAmount.toFixed(2)}`}
                        </strong>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* 右侧实时接码明细磨砂工作台 */}
              {selectedOrder ? (
                <section
                  className={cn(
                    glass.surface,
                    "flex min-h-0 flex-col gap-3 p-4 sm:p-5 lg:h-full"
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#ebd8c7]/70 pb-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-black text-slate-950">
                          {selectedOrder.orderNo}
                        </span>
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                          {`已支付 ¥${selectedOrder.totalAmount.toFixed(2)}`}
                        </span>
                        <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 font-mono text-[10.5px] font-semibold text-slate-600">
                          {`分隔符：${selectedOrder.separator}`}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-slate-500">
                        {selectedOrder.serviceName.replace(/\s*[（(]\s*g_(?:api|account)_[a-z0-9_-]+\s*[)）]\s*/gi, " ").replace(/\s+/g, " ").trim()} × {selectedOrder.mailboxes.length} ·{" "}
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

                  {/* 紧凑无横滚磨砂玻璃表格（动态顶底渐隐遮罩，桌面端精准配比，1280px 零横向溢出） */}
                  <div
                    ref={orderTableFade.ref}
                    {...orderTableFade.scrollFadeProps}
                    className={cn(
                      glass.table,
                      "sidebar-scroll detail-scroll-fade min-h-0 flex-1 overflow-x-auto overflow-y-auto rounded-2xl"
                    )}
                  >
                    <table className="min-w-[540px] w-full table-fixed text-left text-xs">
                      <thead className="sticky top-0 z-10 border-b border-[#eee1d4] bg-[#faf5ef]/90 text-[11px] font-bold text-[#8b7868]">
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
                          const expiredReason = normalizeOtpExpiredReason(mb.expiredReason);
                          const isExpired = mb.otpStatus === "expired" || Boolean(expiredReason);
                          const isDone = !isExpired && mb.otpStatus === "done" && Boolean(mb.otpCode);
                          const expiredMeta = isExpired ? getOtpExpiredReasonMeta(expiredReason) : null;
                          const isRefreshing = pollingMailboxId === mb.id || pollingOrderNo === selectedOrder.orderNo;
                          const safeVerifyUrl =
                            mb.latestMail?.verifyUrl && /^https?:\/\//i.test(mb.latestMail.verifyUrl)
                              ? mb.latestMail.verifyUrl
                              : null;
                          const hasMailDetail = Boolean(
                            !isExpired &&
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
                                  {mb.serviceName && mb.serviceName !== "API 原生 Gmail 接码邮箱" ? (
                                    <div className="mt-0.5 truncate text-[10px] font-medium text-slate-400">
                                      {mb.serviceName.replace(/\s*[（(]\s*g_(?:api|account)_[a-z0-9_-]+\s*[)）]\s*/gi, " ").replace(/\s+/g, " ").trim()}
                                    </div>
                                  ) : null}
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
                                  ) : expiredMeta ? (
                                    <span
                                      data-expired-reason={expiredReason ?? "expired"}
                                      title={expiredMeta.message}
                                      className={cn(
                                        "inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-semibold",
                                        expiredMeta.tone === "rose"
                                          ? "bg-rose-50 text-rose-700"
                                          : expiredMeta.tone === "amber"
                                            ? "bg-amber-50 text-amber-800"
                                            : "bg-slate-100 text-slate-600"
                                      )}
                                    >
                                      {expiredMeta.badge}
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
                                      disabled={isRefreshing || isExpired}
                                      onClick={() => void handlePollOrder(selectedOrder.orderNo, mb.id)}
                                      className="inline-flex items-center gap-1 rounded-lg border border-orange-200 bg-white px-2.5 py-1 text-[11px] font-bold text-[#c2410c] transition hover:bg-orange-50 disabled:opacity-50"
                                    >
                                      <RefreshCw className={cn("h-3 w-3", isRefreshing && "animate-spin")} />
                                      {expiredMeta ? expiredMeta.badge : "立即取码"}
                                    </button>
                                  )}
                                </td>
                              </tr>
                              {expiredMeta ? (
                                <tr className="bg-slate-50/40">
                                  <td colSpan={5} className="px-3 pb-2.5 pt-0.5">
                                    <div
                                      data-testid="api-otp-expired-notice"
                                      data-expired-reason={expiredReason ?? "expired"}
                                      className={cn(
                                        "rounded-lg border px-2.5 py-1.5 text-[11px] leading-4",
                                        expiredMeta.tone === "rose"
                                          ? "border-rose-200/80 bg-rose-50/70 text-rose-700"
                                          : expiredMeta.tone === "amber"
                                            ? "border-amber-200/80 bg-amber-50/70 text-amber-800"
                                            : "border-slate-200/80 bg-slate-50 text-slate-600"
                                      )}
                                    >
                                      {expiredMeta.message}
                                    </div>
                                  </td>
                                </tr>
                              ) : null}
                              {hasMailDetail && mb.latestMail ? (
                                <tr className="bg-orange-50/30">
                                  <td colSpan={5} className="px-3 pb-3 pt-1">
                                    <div
                                      data-testid="api-otp-mail-summary"
                                      className={cn(
                                        glass.inset,
                                        "rounded-xl px-3 py-2.5 text-[11.5px] leading-relaxed text-slate-600"
                                      )}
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

      {/* 磨砂玻璃购物车明细弹窗（默认 6 行高度 + 顶底动态遮罩动画 + 可点编辑数量 + 无重复汇总） */}
      <Dialog open={cartOpen} onOpenChange={setCartOpen}>
        <DialogContent
          overlayClassName="z-[100] bg-stone-950/40 backdrop-blur-[4px]"
          className="z-[101] flex max-h-[86dvh] w-[calc(100%-32px)] max-w-[540px] flex-col overflow-hidden rounded-[26px] border border-[#ebd8c7]/90 bg-[#fffaf4]/95 p-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_28px_60px_-20px_rgba(115,76,43,0.38)] sm:rounded-[26px]"
        >
          <DialogHeader className={cn(glass.hero, "shrink-0 border-b border-[#ebd8c7]/75 px-5 py-3.5 text-left")}>
            <div className="flex items-center justify-between gap-3 pr-6">
              <div className="flex items-center gap-2.5">
                <span className={cn(glass.icon, "h-9 w-9")}>
                  <ShoppingCart className="h-4 w-4" />
                </span>
                <div>
                  <DialogTitle className="text-base font-extrabold text-slate-950">
                    API 接码购物车
                  </DialogTitle>
                  <DialogDescription className="text-xs text-slate-500">
                    支持多项目合并结算 · 点击数量可直接编辑
                  </DialogDescription>
                </div>
              </div>
              {resolvedCartLines.length > 0 ? (
                <button
                  type="button"
                  onClick={handleClearCart}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 transition hover:bg-red-50/80 hover:text-red-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  清空
                </button>
              ) : null}
            </div>
          </DialogHeader>

          <div
            ref={cartListFade.ref}
            {...cartListFade.scrollFadeProps}
            data-testid="api-otp-cart-scroll-list"
            className="h-[396px] max-h-[54dvh] space-y-2 overflow-y-auto px-5 py-3 sidebar-scroll modal-scroll-fade"
          >
            {resolvedCartLines.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                <div className={cn(glass.icon, "h-11 w-11")}>
                  <ShoppingCart className="h-5 w-5" />
                </div>
                <div className="text-sm font-bold text-slate-700">购物车还是空的</div>
                <p className="text-xs text-slate-500">
                  点击列表右侧的购物图标，或在右侧选择数量后点击「加入购物车」即可合并结算。
                </p>
              </div>
            ) : (
              resolvedCartLines.map((line) => (
                <div
                  key={line.code}
                  data-testid={`api-otp-cart-row-${line.code}`}
                  className={cn(glass.inset, "flex h-[54px] items-center gap-3 rounded-xl px-3")}
                >
                  <TempPhoneAppLogo
                    code={line.service.code}
                    name={line.service.name}
                    size="md"
                    fallbackAbbr={line.service.abbr}
                    fallbackColor={line.service.color}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-bold text-slate-900">
                      {line.service.name}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] font-semibold text-slate-500">
                      {`¥${line.service.sellPriceCny.toFixed(2)} / 个`}
                    </div>
                  </div>
                  <div className="inline-flex items-center overflow-hidden rounded-lg border border-[#ebd8c7]/90 bg-white/65 shadow-[inset_0_1px_0_#fff]">
                    <button
                      type="button"
                      onClick={() => handleUpdateCartQty(line.code, line.quantity - 1)}
                      className="flex h-7 w-7 items-center justify-center text-slate-600 transition hover:bg-white/90"
                      aria-label="减少数量"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={Math.min(200, Math.max(1, line.service.stock))}
                      value={line.quantity}
                      aria-label={`${line.service.name} 数量`}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw === "") return;
                        const parsed = Math.floor(Number(raw));
                        if (Number.isFinite(parsed) && parsed > 0) {
                          handleUpdateCartQty(line.code, parsed);
                        }
                      }}
                      className="h-7 w-12 border-x border-[#ebd8c7]/80 bg-white/85 text-center font-mono text-xs font-bold text-slate-900 outline-none focus:bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => handleUpdateCartQty(line.code, line.quantity + 1)}
                      className="flex h-7 w-7 items-center justify-center text-slate-600 transition hover:bg-white/90"
                      aria-label="增加数量"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                  <div className="w-16 shrink-0 text-right font-mono text-xs font-extrabold text-[#c85e22]">
                    {`¥${line.subtotal.toFixed(2)}`}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveCartItem(line.code)}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-red-50/80 hover:text-red-500"
                    aria-label={`移除 ${line.service.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>

          <div className={cn(glass.footer, "flex shrink-0 items-center justify-between gap-3 border-t px-5 py-3.5")}>
            <div className="font-mono text-xl font-black text-[#c85e22]">
              {`¥${cartTotalNum.toFixed(2)}`}
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCartOpen(false)}
                className={cn(glass.button, "h-9 rounded-xl text-xs")}
              >
                继续选购
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={submitting || resolvedCartLines.length === 0}
                onClick={() => {
                  setCartOpen(false);
                  void handleCheckoutSubmit();
                }}
                className="h-9 rounded-xl bg-gradient-to-r from-[#df7334] to-[#ea580c] px-4 text-xs font-extrabold text-white shadow-xs hover:opacity-95"
              >
                {`结算下单 · ${resolvedCartLines.length}项 · ${cartTotalQty}个 · ¥${cartTotalNum.toFixed(2)}`}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
