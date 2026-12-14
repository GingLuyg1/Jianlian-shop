"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Copy,
  Globe2,
  Inbox,
  Loader2,
  Mail,
  Maximize2,
  MessageSquareText,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Smartphone,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";

import { usePublicAuthProfile } from "@/components/auth/AuthProfileProvider";
import { PaymentMethodSelect } from "@/components/checkout/CheckoutPaymentMethodSelect";
import { REQUIRED_AGREEMENT_TYPES } from "@/components/checkout/checkout-helpers";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import SecondarySlidingIndicator from "@/components/products/SecondarySlidingIndicator";
import selectionMotion from "@/components/ui/SelectionMotion.module.css";
import { useSlidingIndicator } from "@/components/ui/use-sliding-indicator";
import { useDynamicScrollFade } from "@/hooks/use-dynamic-scroll-fade";
import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import { notifyAccountBalanceUpdated } from "@/lib/account/balance-events";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { createSafeUuid } from "@/lib/browser/safe-storage";
import { loadPublicRechargeChannels, peekPublicRechargeChannels } from "@/lib/catalog/public-recharge-channels";
import { fetchCurrentLegalDocuments } from "@/lib/legal/client-legal-cache";
import { fetchWithTimeout } from "@/lib/network/fetch-with-timeout";
import type { PaymentChannel, PaymentSubmitForm } from "@/lib/payments/channel-types";
import type { PaymentMethodCode } from "@/lib/payments/payment-methods";
import { submitPaymentForm } from "@/lib/payments/submit-payment-form.mjs";
import { FIVESIM_POPULAR_PRODUCTS } from "@/lib/providers/fivesim/pricing.mjs";
import { cn } from "@/lib/utils";
import glass from "@/components/account/AccountGlass.module.css";

export type PopularProduct = {
  code: string;
  name: string;
  category: string;
  isHot: boolean;
  aliases: string[];
};

export type TempPhoneOffer = {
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

export type TempPhoneSms = {
  created_at: string | null;
  date: string | null;
  sender: string;
  text: string;
  code: string;
};

export type TempPhoneActivation = {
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

type SortMode = "recommended" | "price_asc" | "rate_desc" | "stock_desc";
type InboxFilter = "all" | "pending" | "received" | "refunded";
type AppCategoryFilter = "all" | "hot" | "ai" | "social" | "mail" | "shopping" | "finance" | "life";

const APP_CATEGORY_TABS: ReadonlyArray<{ id: AppCategoryFilter; label: string }> = [
  { id: "all", label: "全部" },
  { id: "hot", label: "热门" },
  { id: "ai", label: "AI/云" },
  { id: "social", label: "社媒" },
  { id: "shopping", label: "电商" },
  { id: "finance", label: "金融" },
  { id: "life", label: "影音/出行" },
];

const APP_BADGE_THEME: Record<string, { abbr: string; bg: string }> = {
  telegram: { abbr: "TG", bg: "bg-sky-500 text-white" },
  openai: { abbr: "AI", bg: "bg-emerald-600 text-white" },
  google: { abbr: "G", bg: "bg-blue-600 text-white" },
  googlevoice: { abbr: "GV", bg: "bg-emerald-500 text-white" },
  whatsapp: { abbr: "WA", bg: "bg-green-600 text-white" },
  discord: { abbr: "DC", bg: "bg-indigo-600 text-white" },
  claudeai: { abbr: "CL", bg: "bg-amber-600 text-white" },
  perplexity: { abbr: "PX", bg: "bg-teal-600 text-white" },
  poeai: { abbr: "PO", bg: "bg-violet-600 text-white" },
  deepseek: { abbr: "DS", bg: "bg-blue-700 text-white" },
  apple: { abbr: "AP", bg: "bg-slate-900 text-white" },
  tiktok: { abbr: "TT", bg: "bg-zinc-900 text-white" },
  twitter: { abbr: "X", bg: "bg-neutral-900 text-white" },
  instagram: { abbr: "IG", bg: "bg-pink-600 text-white" },
  facebook: { abbr: "FB", bg: "bg-blue-700 text-white" },
  redbook: { abbr: "红", bg: "bg-rose-600 text-white" },
  microsoft: { abbr: "MS", bg: "bg-cyan-600 text-white" },
  amazon: { abbr: "AZ", bg: "bg-orange-500 text-white" },
  line: { abbr: "LN", bg: "bg-emerald-500 text-white" },
  wechat: { abbr: "WX", bg: "bg-green-500 text-white" },
  tencentqq: { abbr: "QQ", bg: "bg-sky-600 text-white" },
  steam: { abbr: "ST", bg: "bg-slate-800 text-white" },
  paypal: { abbr: "PP", bg: "bg-blue-800 text-white" },
  wise: { abbr: "WS", bg: "bg-lime-600 text-white" },
  revolut: { abbr: "RV", bg: "bg-slate-900 text-white" },
  coinbase: { abbr: "CB", bg: "bg-blue-600 text-white" },
  cryptocom: { abbr: "CR", bg: "bg-indigo-900 text-white" },
  alipay: { abbr: "支", bg: "bg-sky-600 text-white" },
  uber: { abbr: "UB", bg: "bg-slate-900 text-white" },
  airbnb: { abbr: "AB", bg: "bg-rose-500 text-white" },
  grabtaxi: { abbr: "GR", bg: "bg-emerald-600 text-white" },
  netflix: { abbr: "NF", bg: "bg-red-600 text-white" },
  spotify: { abbr: "SP", bg: "bg-emerald-500 text-white" },
  twitch: { abbr: "TW", bg: "bg-purple-600 text-white" },
  bilibili: { abbr: "B", bg: "bg-pink-500 text-white" },
  snapchat: { abbr: "SC", bg: "bg-yellow-400 text-slate-950" },
  linkedin: { abbr: "IN", bg: "bg-sky-700 text-white" },
  reddit: { abbr: "RD", bg: "bg-orange-600 text-white" },
  bluesky: { abbr: "BS", bg: "bg-sky-500 text-white" },
  tinder: { abbr: "TD", bg: "bg-rose-500 text-white" },
  bumble: { abbr: "BM", bg: "bg-amber-400 text-slate-950" },
  ebay: { abbr: "EB", bg: "bg-red-500 text-white" },
  shopee: { abbr: "SH", bg: "bg-orange-600 text-white" },
  lazada: { abbr: "LZ", bg: "bg-indigo-600 text-white" },
  temu: { abbr: "TM", bg: "bg-orange-500 text-white" },
  shein: { abbr: "SN", bg: "bg-zinc-900 text-white" },
  taobao: { abbr: "淘", bg: "bg-orange-600 text-white" },
  jd: { abbr: "JD", bg: "bg-red-600 text-white" },
  yahoo: { abbr: "YH", bg: "bg-purple-700 text-white" },
  protonmail: { abbr: "PM", bg: "bg-violet-700 text-white" },
  naver: { abbr: "NV", bg: "bg-green-600 text-white" },
  kakaotalk: { abbr: "KK", bg: "bg-yellow-400 text-slate-950" },
  zalo: { abbr: "ZL", bg: "bg-blue-500 text-white" },
  signal: { abbr: "SG", bg: "bg-blue-600 text-white" },
  viber: { abbr: "VB", bg: "bg-purple-600 text-white" },
};

const FALLBACK_BADGE_PALETTE = [
  "bg-orange-500 text-white",
  "bg-sky-600 text-white",
  "bg-emerald-600 text-white",
  "bg-indigo-600 text-white",
  "bg-rose-500 text-white",
  "bg-teal-600 text-white",
  "bg-violet-600 text-white",
  "bg-amber-600 text-white",
];

function getAppBadge(code: string) {
  const exact = APP_BADGE_THEME[code];
  if (exact) return exact;
  let hash = 0;
  for (let i = 0; i < code.length; i += 1) {
    hash = (hash * 31 + code.charCodeAt(i)) >>> 0;
  }
  return {
    abbr: code.slice(0, 2).toUpperCase(),
    bg: FALLBACK_BADGE_PALETTE[hash % FALLBACK_BADGE_PALETTE.length],
  };
}

function OfferListSkeleton({ count = 8, leaving = false }: { count?: number; leaving?: boolean }) {
  return (
    <div
      data-testid={leaving ? "global-sms-offer-skeleton-leaving" : "global-sms-offer-skeleton"}
      role={leaving ? undefined : "status"}
      aria-hidden={leaving ? true : undefined}
      aria-label={leaving ? undefined : "正在加载全球国家与通道报价"}
      className={cn(
        "space-y-2",
        leaving && "catalog-placeholder-leaving pointer-events-none absolute inset-0 z-0 overflow-hidden pr-1"
      )}
    >
      {Array.from({ length: count }).map((_, index) => (
        <div
          key={index}
          data-testid="global-sms-offer-skeleton-row"
          className="catalog-placeholder flex h-[62px] items-center justify-between gap-2.5 rounded-2xl border border-[#ebd8c7]/75 px-3 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)]"
          style={{ animationDelay: `${index * 35}ms` }}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <div className="h-9 w-9 shrink-0 rounded-xl bg-[#f3e4d5]/85" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex items-center gap-1.5">
                <div className="h-3.5 w-16 rounded-md bg-[#eddaca]/90" />
                <div className="h-3.5 w-10 rounded-md bg-[#f2e5d8]/85" />
                <div className="h-4 w-14 rounded-full bg-[#f4e8dc]/80" />
              </div>
              <div className="h-2.5 w-32 rounded bg-[#f2e6da]/80" />
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <div className="h-4 w-16 rounded-md bg-[#eddaca]/90" />
            <div className="h-2.5 w-9 rounded bg-[#f2e6da]/80" />
          </div>
        </div>
      ))}
    </div>
  );
}

function OfferSummarySkeleton() {
  return (
    <div
      data-testid="global-sms-summary-skeleton"
      aria-hidden="true"
      className="catalog-placeholder rounded-2xl border border-[#ebd8c7]/80 p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="h-9 w-9 shrink-0 rounded-xl bg-[#f3e4d5]/85" />
          <div className="space-y-1.5">
            <div className="h-4 w-24 rounded-md bg-[#eddaca]/90" />
            <div className="h-3 w-32 rounded bg-[#f2e6da]/80" />
          </div>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <div className="h-5 w-14 rounded-md bg-[#eddaca]/90" />
          <div className="h-2.5 w-10 rounded bg-[#f2e6da]/80" />
        </div>
      </div>
      <div className="mt-2.5 flex items-center gap-1.5 border-t border-[#ebd8c7]/60 pt-2.5">
        <div className="h-5 w-16 rounded-full bg-[#f2e5d8]/85" />
        <div className="h-5 w-16 rounded-full bg-[#f2e5d8]/85" />
        <div className="h-5 w-14 rounded-full bg-[#f2e5d8]/85" />
      </div>
    </div>
  );
}

function statusMeta(act: TempPhoneActivation) {
  if (act.refunded) {
    return {
      key: "refunded" as const,
      label: "未收码已退款",
      badgeClass: "bg-slate-100/80 text-slate-600 ring-1 ring-slate-200/80",
      cardBorder: "border-[#ebd8c7]/75 opacity-95",
    };
  }
  if (act.status === "received" || act.latest_code) {
    return {
      key: "received" as const,
      label: "已收验证码",
      badgeClass: "bg-emerald-50/90 text-emerald-700 ring-1 ring-emerald-200/85",
      cardBorder: "border-emerald-300/75 shadow-[inset_0_1px_0_#fff,0_10px_24px_-16px_rgba(16,185,129,0.34)]",
    };
  }
  if (act.status === "finished") {
    return {
      key: "finished" as const,
      label: "已完成",
      badgeClass: "bg-sky-50/90 text-sky-700 ring-1 ring-sky-200/85",
      cardBorder: "border-[#ebd8c7]/75",
    };
  }
  if (act.status === "canceled") {
    return {
      key: "canceled" as const,
      label: "已取消",
      badgeClass: "bg-slate-100/80 text-slate-600 ring-1 ring-slate-200/80",
      cardBorder: "border-[#ebd8c7]/70 opacity-90",
    };
  }
  if (act.status === "timeout" || act.status === "banned") {
    return {
      key: "timeout" as const,
      label: "已超时关闭",
      badgeClass: "bg-amber-50/90 text-amber-700 ring-1 ring-amber-200/85",
      cardBorder: "border-amber-200/80",
    };
  }
  return {
    key: "pending" as const,
    label: "等待短信中",
    badgeClass: "bg-orange-50/90 text-[#c2410c] ring-1 ring-orange-200/85",
    cardBorder: "border-[#df7334]/55 shadow-[inset_0_1px_0_#fff,0_10px_24px_-16px_rgba(223,115,52,0.32)]",
  };
}

function formatCountdown(expiresAt: string | null, nowMs: number): { label: string; pct: number } {
  if (!expiresAt) return { label: "—", pct: 0 };
  if (!nowMs) return { label: "20:00", pct: 100 };
  const diffMs = Date.parse(expiresAt) - nowMs;
  if (!Number.isFinite(diffMs) || diffMs <= 0) return { label: "已到期", pct: 0 };
  const diffSec = Math.floor(diffMs / 1000);
  const m = Math.floor(diffSec / 60);
  const s = diffSec % 60;
  const pct = Math.max(0, Math.min(100, (diffMs / (20 * 60 * 1000)) * 100));
  return { label: `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`, pct };
}

async function copyText(text: string, label = "已复制") {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(label);
  } catch {
    toast.error("复制失败，请手动复制");
  }
}

function CountryIsoBadge({ iso, active }: { iso?: string; active?: boolean }) {
  return (
    <span
      className={cn(
        "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl font-mono text-xs font-black tracking-tight transition",
        active
          ? "bg-gradient-to-br from-[#df7334] to-[#ea580c] text-white shadow-[0_6px_14px_-8px_rgba(223,115,52,0.75)]"
          : "border border-[#f1dac4]/90 bg-gradient-to-br from-white/90 to-[#ffeedd]/75 text-[#b8561e] shadow-[inset_0_1px_0_#fff]"
      )}
    >
      {(iso || "GL").toUpperCase().slice(0, 2)}
    </span>
  );
}

function RatePill({ rate }: { rate: number | null }) {
  if (rate === null) return null;
  const high = rate >= 60;
  const mid = rate >= 35;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold tabular-nums backdrop-blur-xs",
        high
          ? "bg-emerald-50/85 text-emerald-700 ring-1 ring-emerald-200/80"
          : mid
            ? "bg-amber-50/85 text-amber-700 ring-1 ring-amber-200/80"
            : "bg-white/70 text-slate-600 ring-1 ring-slate-200/80"
      )}
    >
      <span
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          high ? "bg-emerald-500" : mid ? "bg-amber-500" : "bg-slate-400"
        )}
      />
      接码率 {rate.toFixed(0)}%
    </span>
  );
}

export default function TempPhoneWorkspaceClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, balance, authReady } = usePublicAuthProfile();
  const { isMobile } = useMobileStorefront();
  const isLoggedIn = Boolean(user && !isGuestAuthUser(user));

  const initialTab = searchParams?.get("tab") === "workbench" ? "workbench" : "buy";
  const [activeTab, setActiveTab] = useState<"buy" | "workbench">(initialTab);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [mobileAppPickerOpen, setMobileAppPickerOpen] = useState(false);
  const [mobileCheckoutOpen, setMobileCheckoutOpen] = useState(false);
  const [inboxFilter, setInboxFilter] = useState<InboxFilter>("all");

  const [selectedProduct, setSelectedProduct] = useState("telegram");
  const [appCategory, setAppCategory] = useState<AppCategoryFilter>("all");
  const [appSearch, setAppSearch] = useState("");
  const [countrySearch, setCountrySearch] = useState("");
  const [sortMode, setSortMode] = useState<SortMode>("recommended");

  const [popularProducts, setPopularProducts] = useState<PopularProduct[]>(
    () => FIVESIM_POPULAR_PRODUCTS as PopularProduct[]
  );
  const [offers, setOffers] = useState<TempPhoneOffer[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [skeletonLeaving, setSkeletonLeaving] = useState(false);
  const [offerBatchKey, setOfferBatchKey] = useState(0);
  const [catalogError, setCatalogError] = useState("");
  const [channelReady, setChannelReady] = useState(true);
  const catalogSeqRef = useRef(0);
  const skeletonLeaveTimerRef = useRef<number | null>(null);

  const [selectedOfferKey, setSelectedOfferKey] = useState<string>("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodCode>("balance");
  const [paymentSelectOpen, setPaymentSelectOpen] = useState(false);
  const paymentSelectRootRef = useRef<HTMLDivElement>(null);
  const [rechargeChannels, setRechargeChannels] = useState<PaymentChannel[]>(
    () => peekPublicRechargeChannels() ?? []
  );

  const [contactEmail, setContactEmail] = useState("");
  const [emailError, setEmailError] = useState(false);
  const emailAutoFilledRef = useRef(false);
  const emailInputRef = useRef<HTMLInputElement>(null);

  const [legalDocs, setLegalDocs] = useState<LegalDoc[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const [activations, setActivations] = useState<TempPhoneActivation[]>([]);
  const [activationsLoading, setActivationsLoading] = useState(false);
  const [pollingId, setPollingId] = useState<string | null>(null);
  const [actionId, setActionId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(0);
  const pollLockRef = useRef(false);
  const incomingOrderNo = (searchParams?.get("order") ?? "").trim();
  const [incomingOrderWaiting, setIncomingOrderWaiting] = useState(false);

  const appListFade = useDynamicScrollFade<HTMLDivElement>([appSearch, appCategory, popularProducts.length]);
  const offerListFade = useDynamicScrollFade<HTMLDivElement>([selectedProduct, countrySearch, sortMode, offers.length, catalogLoading, offerBatchKey]);
  const workbenchFade = useDynamicScrollFade<HTMLDivElement>([activeTab, inboxFilter, activations.length]);
  const drawerFade = useDynamicScrollFade<HTMLDivElement>([drawerOpen, activations.length]);

  const {
    containerRef: dualTabRef,
    setItemRef: setDualTabItemRef,
    indicator: dualTabIndicator,
  } = useSlidingIndicator<"buy" | "workbench">(activeTab, [activations.length]);

  // Sync URL ?tab=workbench
  useEffect(() => {
    if (searchParams?.get("tab") === "workbench") {
      setActiveTab("workbench");
    }
  }, [searchParams]);

  // Auto-fill contact email ONCE when logged in so user can freely clear/edit it
  useEffect(() => {
    if (user?.email && !emailAutoFilledRef.current) {
      emailAutoFilledRef.current = true;
      setContactEmail(user.email);
      setEmailError(false);
    }
  }, [user?.email]);

  useEffect(() => {
    setNowMs(Date.now());
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    void loadPublicRechargeChannels().then((list) => {
      if (Array.isArray(list)) setRechargeChannels(list);
    });
    void fetchCurrentLegalDocuments()
      .then((docs) => setLegalDocs(docs as LegalDoc[]))
      .catch(() => setLegalDocs([]));
  }, []);

  useEffect(() => {
    return () => {
      if (skeletonLeaveTimerRef.current !== null) {
        window.clearTimeout(skeletonLeaveTimerRef.current);
      }
    };
  }, []);

  const loadCatalog = useCallback(async (productCode: string) => {
    const seq = ++catalogSeqRef.current;
    if (skeletonLeaveTimerRef.current !== null) {
      window.clearTimeout(skeletonLeaveTimerRef.current);
      skeletonLeaveTimerRef.current = null;
    }
    setSkeletonLeaving(false);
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
      if (seq !== catalogSeqRef.current) return;
      if (!res.ok) throw new Error(payload?.error || "全球接码目录加载失败");
      if (payload && Array.isArray(payload.popularProducts) && payload.popularProducts.length > 0) {
        setPopularProducts(payload.popularProducts);
      }
      const nextOffers = payload && Array.isArray(payload.offers) ? payload.offers : [];
      setOffers(nextOffers);
      setChannelReady(payload?.autoPurchaseReady !== false);
      const firstOffer = nextOffers.find((o) => o.stock > 0) ?? nextOffers[0] ?? null;
      setSelectedOfferKey(
        firstOffer ? `${firstOffer.country}:${firstOffer.operator}:${firstOffer.product}` : ""
      );
      setOfferBatchKey((k) => k + 1);
    } catch (err) {
      if (seq !== catalogSeqRef.current) return;
      setCatalogError(err instanceof Error ? err.message : "全球接码目录加载失败");
      setOffers([]);
      setSelectedOfferKey("");
    } finally {
      if (seq === catalogSeqRef.current) {
        setSkeletonLeaving(true);
        setCatalogLoading(false);
        skeletonLeaveTimerRef.current = window.setTimeout(() => {
          setSkeletonLeaving(false);
          skeletonLeaveTimerRef.current = null;
        }, 280);
      }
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

  // Auto-poll newly paid online order (?order=JL...) until synced into inbox
  useEffect(() => {
    if (!incomingOrderNo || !isLoggedIn) {
      setIncomingOrderWaiting(false);
      return;
    }
    const alreadySynced = activations.some((a) => a.order_no === incomingOrderNo);
    if (alreadySynced) {
      setIncomingOrderWaiting(false);
      return;
    }
    setIncomingOrderWaiting(true);
    let attempts = 0;
    const timer = window.setInterval(() => {
      attempts += 1;
      void loadActivations();
      if (attempts >= 6) {
        window.clearInterval(timer);
        setIncomingOrderWaiting(false);
      }
    }, 2500);
    return () => window.clearInterval(timer);
  }, [activations, incomingOrderNo, isLoggedIn, loadActivations]);

  const pollActivation = useCallback(
    async (id: string, silent = false) => {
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
    },
    []
  );

  // Auto-poll pending activations every 4 seconds
  useEffect(() => {
    if (!isLoggedIn) return;
    const pendingList = activations.filter((a) => a.status === "pending" && !a.refunded);
    if (pendingList.length === 0) return;

    const timer = window.setInterval(() => {
      const target = pendingList[0];
      if (target) void pollActivation(target.id, true);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [activations, isLoggedIn, pollActivation]);

  const currentProductObj = useMemo(() => {
    return (
      popularProducts.find((p) => p.code === selectedProduct) ?? {
        code: selectedProduct,
        name: selectedProduct.toUpperCase(),
        category: "other",
        isHot: false,
        aliases: [],
      }
    );
  }, [popularProducts, selectedProduct]);

  const filteredProducts = useMemo(() => {
    const q = appSearch.trim().toLowerCase();
    // 输入关键词时跨全部分类搜索，避免误漏
    let list = popularProducts;
    if (!q && appCategory !== "all") {
      if (appCategory === "hot") {
        list = popularProducts.filter((p) => p.isHot);
      } else if (appCategory === "ai") {
        list = popularProducts.filter((p) => p.category === "ai" || p.category === "mail");
      } else if (appCategory === "life") {
        list = popularProducts.filter((p) => p.category === "media" || p.category === "life" || p.category === "other");
      } else {
        list = popularProducts.filter((p) => p.category === appCategory);
      }
    }
    if (!q) return list;
    return list.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q) ||
        p.aliases.some((a) => a.toLowerCase().includes(q))
    );
  }, [appCategory, appSearch, popularProducts]);

  const customQueryCandidate = useMemo(() => {
    const q = appSearch.trim().toLowerCase();
    if (!q || !/^[a-z0-9_-]{2,28}$/.test(q)) return null;
    if (popularProducts.some((p) => p.code === q)) return null;
    return q;
  }, [appSearch, popularProducts]);

  const filteredOffers = useMemo(() => {
    const q = countrySearch.trim().toLowerCase();
    let list = offers;
    if (q) {
      list = offers.filter(
        (o) =>
          o.countryLabel.toLowerCase().includes(q) ||
          o.countryEn.toLowerCase().includes(q) ||
          o.country.toLowerCase().includes(q) ||
          o.operator.toLowerCase().includes(q) ||
          o.prefix.includes(q) ||
          o.iso.toLowerCase().includes(q)
      );
    }
    const sorted = [...list];
    if (sortMode === "price_asc") {
      sorted.sort((a, b) => a.sellPriceCny - b.sellPriceCny);
    } else if (sortMode === "rate_desc") {
      sorted.sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1));
    } else if (sortMode === "stock_desc") {
      sorted.sort((a, b) => b.stock - a.stock);
    }
    return sorted;
  }, [countrySearch, offers, sortMode]);

  const selectedOffer = useMemo(() => {
    return (
      filteredOffers.find((o) => `${o.country}:${o.operator}:${o.product}` === selectedOfferKey) ??
      offers.find((o) => `${o.country}:${o.operator}:${o.product}` === selectedOfferKey) ??
      filteredOffers[0] ??
      offers[0] ??
      null
    );
  }, [filteredOffers, offers, selectedOfferKey]);

  const pendingCount = useMemo(
    () => activations.filter((a) => a.status === "pending" && !a.refunded).length,
    [activations]
  );

  const receivedCount = useMemo(
    () => activations.filter((a) => !a.refunded && (a.status === "received" || Boolean(a.latest_code))).length,
    [activations]
  );

  const refundedCount = useMemo(
    () => activations.filter((a) => a.refunded).length,
    [activations]
  );

  const filteredActivations = useMemo(() => {
    if (inboxFilter === "all") return activations;
    if (inboxFilter === "pending") return activations.filter((a) => a.status === "pending" && !a.refunded);
    if (inboxFilter === "received") {
      return activations.filter((a) => !a.refunded && (a.status === "received" || Boolean(a.latest_code)));
    }
    return activations.filter((a) => a.refunded);
  }, [activations, inboxFilter]);

  const availableBalance =
    typeof balance === "number" && Number.isFinite(balance) ? balance : null;
  const balanceInsufficient = Boolean(
    paymentMethod === "balance" &&
      availableBalance !== null &&
      selectedOffer &&
      availableBalance < selectedOffer.sellPriceCny
  );

  const handleCheckout = async () => {
    if (!selectedOffer || selectedOffer.stock <= 0) {
      toast.warning("请选择一个当前有库存的国家/运营商通道");
      return;
    }
    const cleanEmail = contactEmail.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setEmailError(true);
      emailInputRef.current?.focus();
      toast.warning("请填写有效的收货与查单邮箱");
      return;
    }
    setEmailError(false);

    if (!isLoggedIn) {
      toast.info("请先登录后再使用全球接码（未收码将自动全额退回站内余额）");
      router.push(`/login?redirect=${encodeURIComponent("/temp-phone")}`);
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
          customer_email: cleanEmail,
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
        throw new Error(payload?.error || "全球接码下单失败");
      }

      if (paymentMethod === "balance") {
        notifyAccountBalanceUpdated();
        setMobileCheckoutOpen(false);
        if (payload?.activation) {
          setActivations((prev) => [
            payload.activation!,
            ...prev.filter((a) => a.id !== payload.activation!.id),
          ]);
          toast.success(`取号成功：${payload.activation.phone}`);
          if (isMobile) setActiveTab("workbench");
          else setDrawerOpen(true);
        } else {
          toast.success("支付成功，正在同步接码号码...");
          await loadActivations();
          if (isMobile) setActiveTab("workbench");
          else setDrawerOpen(true);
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

  const renderActivationCard = (act: TempPhoneActivation, compact = false) => {
    const meta = statusMeta(act);
    const isPending = act.status === "pending" && !act.refunded;
    const canCancel =
      !act.refunded &&
      !act.latest_code &&
      (!act.sms_messages || act.sms_messages.length === 0) &&
      ["pending", "timeout"].includes(act.status);
    const canFinish =
      !act.refunded &&
      (act.status === "received" || Boolean(act.latest_code)) &&
      act.status !== "finished";
    const countdown = formatCountdown(act.expires_at, nowMs);
    const countryIso = offers.find((o) => o.country === act.country)?.iso || act.country.slice(0, 2);

    return (
      <div
        key={act.id}
        className={cn(
          glass.inset,
          "rounded-2xl backdrop-blur-md transition-all",
          meta.cardBorder,
          compact ? "space-y-2.5 p-3.5" : "space-y-3 p-4"
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <CountryIsoBadge iso={countryIso} active={isPending || meta.key === "received"} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="truncate text-xs font-extrabold text-slate-900">
                  {act.country_label || act.country} · {act.product_label || act.product_code}
                </span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold",
                    meta.badgeClass
                  )}
                >
                  {isPending ? <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-orange-500" /> : null}
                  {meta.label}
                </span>
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-slate-500">
                <span className="font-mono">{act.operator}</span>
                <span>·</span>
                <span className="truncate font-mono">{act.order_no}</span>
              </div>
            </div>
          </div>
          <span className="shrink-0 font-mono text-xs font-black text-slate-800">
            ¥{Number(act.sell_price_cny).toFixed(2)}
          </span>
        </div>

        {/* 手机号大卡片（通透磨砂内嵌） */}
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#ebd8c7]/80 bg-white/65 px-3 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] backdrop-blur-sm">
          <button
            type="button"
            onClick={() => void copyText(act.phone, `已复制号码 ${act.phone}`)}
            className="group flex min-w-0 items-center gap-2 text-left"
          >
            <span
              className={cn(
                "font-mono font-black tracking-wide text-slate-950 group-hover:text-primary",
                compact ? "text-sm" : "text-base"
              )}
            >
              {act.phone}
            </span>
            <span className="inline-flex items-center gap-0.5 rounded-md bg-white/85 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 ring-1 ring-[#ebd8c7] group-hover:text-primary">
              <Copy className="h-3 w-3" />
              复制
            </span>
          </button>
          {isPending ? (
            <span className="inline-flex shrink-0 items-center gap-1 font-mono text-xs font-bold text-[#c2410c]">
              <Clock3 className="h-3.5 w-3.5" />
              {countdown.label}
            </span>
          ) : null}
        </div>

        {/* 倒计时进度条 */}
        {isPending ? (
          <div className="space-y-1">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-orange-100/75">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#df7334] to-[#f59e0b] transition-all duration-700"
                style={{ width: `${countdown.pct}%` }}
              />
            </div>
            <p className="flex items-center justify-between text-[10.5px] text-slate-500">
              <span className="inline-flex items-center gap-1">
                <Radio className="h-3 w-3 animate-pulse text-orange-500" />
                每 4 秒自动监听短信到达…
              </span>
              <span>超时未收自动退余额</span>
            </p>
          </div>
        ) : null}

        {/* 验证码展示区 */}
        {act.latest_code || (act.sms_messages && act.sms_messages.length > 0) ? (
          <div className="space-y-1.5 rounded-xl border border-emerald-200/85 bg-emerald-50/65 p-2.5 backdrop-blur-xs">
            {act.latest_code ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-emerald-800">实时短信验证码</span>
                <button
                  type="button"
                  onClick={() => void copyText(act.latest_code!, `已复制验证码 ${act.latest_code}`)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/90 px-3 py-1 font-mono text-base font-black tracking-widest text-emerald-700 shadow-2xs ring-1 ring-emerald-200/90 transition hover:bg-emerald-600 hover:text-white"
                >
                  {act.latest_code}
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : null}
            {(act.sms_messages ?? []).map((sms, idx) => (
              <p key={idx} className="rounded-lg bg-white/75 px-2.5 py-1.5 text-[11px] leading-relaxed text-slate-700">
                {sms.sender ? <strong className="mr-1 text-slate-900">[{sms.sender}]</strong> : null}
                {sms.text || sms.code}
              </p>
            ))}
          </div>
        ) : act.refunded ? (
          <div className="flex items-center gap-1.5 rounded-xl border border-emerald-200/75 bg-emerald-50/55 px-2.5 py-2 text-[11px] font-medium text-emerald-800">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            未收到短信，实付 ¥{Number(act.sell_price_cny).toFixed(2)} 已全额退回站内余额
          </div>
        ) : null}

        {/* 操作按钮 */}
        {isPending || canCancel || canFinish ? (
          <div className="flex flex-wrap items-center justify-end gap-1.5 pt-0.5">
            {isPending ? (
              <button
                type="button"
                disabled={pollingId === act.id}
                onClick={() => void pollActivation(act.id, false)}
                className={cn(
                  glass.button,
                  "inline-flex h-7 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold text-slate-700 transition hover:border-orange-300 hover:text-primary disabled:opacity-50"
                )}
              >
                {pollingId === act.id ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <RefreshCw className="h-3 w-3" />
                )}
                立即查码
              </button>
            ) : null}
            {canCancel ? (
              <button
                type="button"
                disabled={actionId === act.id}
                onClick={() => void handleCancel(act)}
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-rose-200/85 bg-rose-50/75 px-2.5 text-[11px] font-semibold text-rose-600 transition hover:bg-rose-100/85 disabled:opacity-50"
              >
                {actionId === act.id ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <RotateCcw className="h-3 w-3" />
                )}
                取消秒退余额
              </button>
            ) : null}
            {canFinish ? (
              <button
                type="button"
                disabled={actionId === act.id}
                onClick={() => void handleFinish(act)}
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-emerald-200/85 bg-emerald-50/75 px-2.5 text-[11px] font-semibold text-emerald-700 transition hover:bg-emerald-100/85 disabled:opacity-50"
              >
                <CheckCircle2 className="h-3 w-3" />
                完成接码
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  };

  // =========================================================================
  // 手机端专属旗舰原生流式体验（彻底消灭三层嵌套滚动盒叠罗汉，两步直达一键取号）
  // =========================================================================
  if (isMobile) {
    const activeAppBadge = getAppBadge(currentProductObj.code);
    const mobileQuickApps = popularProducts.filter((p) => p.isHot).slice(0, 14);

    return (
      <div
        data-testid="temp-phone-workspace"
        data-mobile-view="true"
        className="relative flex min-h-0 flex-1 flex-col gap-3 pb-28"
      >
        {/* 移动端紧凑暖瓷玻璃顶卡 */}
        <section
          data-testid="global-sms-unified-header"
          className={cn(glass.surface, "shrink-0 overflow-hidden rounded-[24px] backdrop-blur-md")}
        >
          <div className={cn(glass.hero, "space-y-3 px-3.5 py-3")}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className={cn(glass.icon, "flex h-9 w-9 shrink-0")}>
                  <Globe2 className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <h1 className="truncate text-[17px] font-black tracking-tight text-[#17120E]">
                    {activeTab === "buy" ? "全球接码" : "全球接码实时工作台"}
                  </h1>
                  <p className="truncate text-[11px] font-medium text-[#7A685B]">
                    150+ 国家动态号池 · 4 秒自动收码
                  </p>
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200/90 bg-emerald-50/90 px-2.5 py-1 text-[10.5px] font-bold text-emerald-700">
                <ShieldCheck className="h-3 w-3" />
                未收退余额
              </span>
            </div>

            {/* 全宽等分双 Tab 切换器 */}
            <div
              ref={dualTabRef}
              className="relative flex w-full items-center rounded-2xl border border-[#ebd8c7]/85 bg-white/50 p-1 shadow-[inset_0_1px_2px_rgba(115,76,43,0.08)] backdrop-blur-md"
            >
              {dualTabIndicator.visible ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "pointer-events-none absolute bottom-1 top-1 rounded-xl border border-[#f2d6bc]/90 bg-gradient-to-b from-white via-[#fffdfa] to-[#fff7f0] shadow-[0_3px_10px_-3px_rgba(161,92,42,0.18),inset_0_1px_0_#fff]",
                    dualTabIndicator.animated &&
                      "transition-[left,width,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                  )}
                  style={{ left: `${dualTabIndicator.left}px`, width: `${dualTabIndicator.width}px` }}
                />
              ) : null}
              <button
                ref={setDualTabItemRef("buy")}
                type="button"
                onClick={() => setActiveTab("buy")}
                className={cn(
                  "relative z-10 inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl py-2.5 text-xs font-bold transition-colors",
                  activeTab === "buy" ? "text-slate-950" : "text-slate-600"
                )}
              >
                <Smartphone className={cn("h-3.5 w-3.5", activeTab === "buy" ? "text-primary" : "text-slate-500")} />
                选购接码号码
              </button>
              <button
                ref={setDualTabItemRef("workbench")}
                type="button"
                onClick={() => setActiveTab("workbench")}
                className={cn(
                  "relative z-10 inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl py-2.5 text-xs font-bold transition-colors",
                  activeTab === "workbench" ? "text-slate-950" : "text-slate-600"
                )}
              >
                <Inbox className={cn("h-3.5 w-3.5", activeTab === "workbench" ? "text-primary" : "text-slate-500")} />
                我的接码箱
                {activations.length > 0 ? (
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 font-mono text-[10px] font-black",
                      pendingCount > 0 ? "bg-rose-500 text-white" : "bg-orange-100 text-[#c2410c]"
                    )}
                  >
                    {activations.length}
                  </span>
                ) : null}
              </button>
            </div>
          </div>
        </section>

        {!channelReady ? (
          <div className="rounded-2xl border border-amber-200/90 bg-amber-50/90 px-3.5 py-2 text-[11.5px] font-medium text-amber-900">
            全球接码通道正在等待生产凭证启用，当前可先实时预览全球国家/运营商库存与价格。
          </div>
        ) : null}

        {activeTab === "buy" ? (
          <div data-testid="temp-phone-mobile-buy" className="space-y-3">
            {/* Step 1：紧凑当前应用条 + 热门应用横滑快选 + 一键展开全部应用抽屉 */}
            <div className={cn(glass.surface, "space-y-2.5 rounded-[22px] p-3 backdrop-blur-md")}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={cn(
                      "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-black shadow-sm",
                      activeAppBadge.bg
                    )}
                  >
                    {activeAppBadge.abbr}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[10.5px] font-bold text-[#8E7866]">第 1 步 · 已选应用</div>
                    <div className="truncate text-[14.5px] font-black text-[#17120E]">{currentProductObj.name}</div>
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="temp-phone-mobile-pick-app"
                  onClick={() => setMobileAppPickerOpen(true)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#ebd8c7] bg-white px-3 py-1.5 text-xs font-extrabold text-[#C24D18] shadow-sm active:scale-95"
                >
                  <Search className="h-3.5 w-3.5" />
                  <span>全部应用</span>
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* 热门应用横滑一键快选带 */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {mobileQuickApps.map((prod) => {
                  const active = selectedProduct === prod.code;
                  const badge = getAppBadge(prod.code);
                  return (
                    <button
                      key={prod.code}
                      type="button"
                      onClick={() => setSelectedProduct(prod.code)}
                      className={cn(
                        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1.5 text-[11.5px] font-bold transition active:scale-95",
                        active
                          ? "border-[#1C1917] bg-[#1C1917] text-white shadow-sm"
                          : "border-[#ebd8c7]/90 bg-white/80 text-[#3C2F26]"
                      )}
                    >
                      <span
                        className={cn(
                          "flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[8.5px] font-black",
                          badge.bg
                        )}
                      >
                        {badge.abbr}
                      </span>
                      <span>{prod.name}</span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setMobileAppPickerOpen(true)}
                  className="shrink-0 whitespace-nowrap rounded-full border border-dashed border-[#D96325]/50 bg-[#FAF0E4] px-3 py-1.5 text-[11.5px] font-bold text-[#C24D18]"
                >
                  更多应用…
                </button>
              </div>
            </div>

            {/* Step 2：全屏自然流式国家与运营商通道选择（彻底去除嵌套滚动框） */}
            <div className={cn(glass.surface, "space-y-2.5 rounded-[22px] p-3 backdrop-blur-md")}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-[#17120E]">第 2 步 · 选择国家与运营商通道</span>
                <div className="inline-flex items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50/90 px-2 py-0.5 text-[10.5px] font-bold text-emerald-800">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    可用 {catalogLoading ? "…" : filteredOffers.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => void loadCatalog(selectedProduct)}
                    disabled={catalogLoading}
                    aria-label="刷新实时报价"
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#ebd8c7] bg-white text-[#5A493C]"
                  >
                    <RefreshCw className={cn("h-3.5 w-3.5", catalogLoading && "animate-spin")} />
                  </button>
                </div>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9A7A62]" />
                <input
                  value={countrySearch}
                  onChange={(e) => setCountrySearch(e.target.value)}
                  placeholder="搜索国家、区号 (+44 / +1) 或运营商…"
                  className="h-10 w-full rounded-xl border border-[#ebd8c7]/90 bg-white/85 pl-9 pr-8 text-[13px] text-[#17120E] outline-none placeholder:text-[#9A8472] focus:border-[#D96325] focus:bg-white focus:ring-2 focus:ring-[#D96325]/20"
                />
                {countrySearch ? (
                  <button
                    type="button"
                    onClick={() => setCountrySearch("")}
                    aria-label="清空国家搜索"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9A7A62]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                ) : null}
              </div>

              {/* 4 项排序分段条 */}
              <div className="grid grid-cols-4 gap-1 rounded-xl border border-[#ebd8c7]/80 bg-white/60 p-1 text-[11.5px]">
                {(
                  [
                    { id: "recommended", label: "推荐" },
                    { id: "price_asc", label: "低价" },
                    { id: "rate_desc", label: "接码率" },
                    { id: "stock_desc", label: "库存" },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSortMode(s.id)}
                    className={cn(
                      "rounded-lg py-1.5 font-bold transition",
                      sortMode === s.id
                        ? "bg-gradient-to-r from-[#D96325] to-[#BC4715] text-white shadow-sm"
                        : "text-[#5A493C]"
                    )}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 国家与运营商实时报价卡片流 */}
            <div className="space-y-2">
              {catalogLoading ? (
                <OfferListSkeleton count={6} />
              ) : catalogError ? (
                <div className="rounded-2xl border border-rose-200 bg-rose-50/90 p-4 text-center text-xs font-semibold text-rose-700">
                  {catalogError}
                </div>
              ) : filteredOffers.length === 0 ? (
                <div className={cn(glass.surface, "rounded-2xl px-4 py-12 text-center text-xs text-[#7A685B]")}>
                  当前筛选条件下暂无可用通道，可切换其他应用或清空国家关键词。
                </div>
              ) : (
                filteredOffers.slice(0, 80).map((offer) => {
                  const key = `${offer.country}:${offer.operator}:${offer.product}`;
                  const active =
                    selectedOffer &&
                    `${selectedOffer.country}:${selectedOffer.operator}:${selectedOffer.product}` === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={Boolean(active)}
                      onClick={() => {
                        setSelectedOfferKey(key);
                        setMobileCheckoutOpen(true);
                      }}
                      className={cn(
                        "flex w-full items-center justify-between gap-2.5 rounded-[20px] border p-3 text-left transition-all active:scale-[0.99]",
                        active
                          ? "border-[#D96325]/65 bg-white shadow-[0_12px_28px_-18px_rgba(184,69,20,0.45)]"
                          : "border-white/95 bg-white/85 shadow-[0_6px_18px_-14px_rgba(89,56,30,0.22)]"
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <CountryIsoBadge iso={offer.iso} active={Boolean(active)} />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={cn(
                                "truncate text-[13.5px] font-black",
                                active ? "text-[#C24D18]" : "text-[#17120E]"
                              )}
                            >
                              {offer.countryLabel}
                            </span>
                            {offer.prefix ? (
                              <span className="font-mono text-[11px] font-bold text-[#7A685B]">{offer.prefix}</span>
                            ) : null}
                            <span className="rounded-md border border-[#ebd8c7] bg-[#FCF9F4] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#5A493C]">
                              {offer.operator}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] text-[#7A685B]">
                            <RatePill rate={offer.rate} />
                            <span>库 {offer.stock.toLocaleString("zh-CN")}</span>
                          </div>
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-mono text-[15px] font-black text-[#C24D18]">
                          ¥{offer.sellPriceCny.toFixed(2)}
                        </div>
                        <span className="mt-0.5 inline-flex items-center rounded-full bg-[#FAF0E4] px-2 py-0.5 text-[10px] font-bold text-[#9A4B24]">
                          点击取号
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* 固定底部暖瓷玻璃取号坞 */}
            <div
              data-testid="temp-phone-mobile-dock"
              className="fixed inset-x-0 bottom-0 z-40 border-t border-white/95 bg-[#fffaf4]/95 px-3.5 pb-[max(12px,env(safe-area-inset-bottom))] pt-2.5 shadow-[0_-14px_34px_-16px_rgba(89,56,30,0.32)] backdrop-blur-xl"
            >
              <div className="mx-auto flex max-w-[540px] items-center gap-2.5">
                <button
                  type="button"
                  data-testid="global-sms-open-inbox-drawer"
                  onClick={() => setActiveTab("workbench")}
                  className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#ebd8c7] bg-white text-[#9A4B24] shadow-sm active:scale-95"
                  aria-label="打开我的接码箱"
                >
                  <Inbox className="h-4 w-4" />
                  {activations.length > 0 ? (
                    <span
                      className={cn(
                        "absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[10px] font-black text-white ring-2 ring-white",
                        pendingCount > 0 ? "bg-rose-500" : "bg-emerald-500"
                      )}
                    >
                      {pendingCount > 0 ? pendingCount : activations.length}
                    </span>
                  ) : null}
                </button>

                <div className="min-w-0 flex-1">
                  {selectedOffer ? (
                    <>
                      <div className="truncate text-xs font-extrabold text-[#17120E]">
                        {selectedOffer.countryLabel} {selectedOffer.prefix} · {selectedOffer.productLabel}
                      </div>
                      <div className="font-mono text-[11.5px] font-bold text-[#C24D18]">
                        ¥{selectedOffer.sellPriceCny.toFixed(2)} / 次 · {selectedOffer.operator}
                      </div>
                    </>
                  ) : (
                    <div className="text-xs font-semibold text-[#7A685B]">请选择上方国家通道</div>
                  )}
                </div>

                <button
                  type="button"
                  data-testid="temp-phone-mobile-open-checkout"
                  disabled={!selectedOffer || selectedOffer.stock <= 0}
                  onClick={() => setMobileCheckoutOpen(true)}
                  className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-2xl bg-gradient-to-r from-[#D96325] to-[#BC4715] px-5 text-[13px] font-black text-white shadow-md active:scale-95 disabled:opacity-45"
                >
                  <Zap className="h-4 w-4" />
                  <span>立即取号</span>
                </button>
              </div>
            </div>

            {/* 手机端「全部应用」吸底搜索选择抽屉 */}
            <Dialog open={mobileAppPickerOpen} onOpenChange={setMobileAppPickerOpen}>
              <DialogContent
                overlayClassName="z-[100] bg-stone-950/42 backdrop-blur-[4px]"
                data-testid="temp-phone-mobile-app-sheet"
                className="!top-auto !bottom-0 !left-0 !right-0 !translate-x-0 !translate-y-0 z-[101] flex max-h-[84dvh] w-full max-w-none flex-col overflow-hidden rounded-t-[28px] rounded-b-none border-t border-white/95 bg-[#fffaf4] p-0 shadow-2xl"
              >
                <div className="mx-auto mt-2.5 h-1.5 w-11 shrink-0 rounded-full bg-[#D9C6B2]" />
                <DialogHeader className="shrink-0 space-y-2.5 border-b border-[#ebd8c7]/75 px-4 pb-3 pt-2 text-left">
                  <div>
                    <DialogTitle className="text-base font-black text-[#17120E]">选择接码应用</DialogTitle>
                    <DialogDescription className="text-xs text-[#7A685B]">
                      支持中文别名或英文代码搜索（如 tg / 小红书 / gpt）
                    </DialogDescription>
                  </div>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9A7A62]" />
                    <input
                      value={appSearch}
                      onChange={(e) => setAppSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && customQueryCandidate) {
                          setSelectedProduct(customQueryCandidate);
                          setMobileAppPickerOpen(false);
                        }
                      }}
                      placeholder="搜应用 / 别名 (tg/小红书/gpt)"
                      className="h-10 w-full rounded-xl border border-[#ebd8c7] bg-white pl-9 pr-8 text-[13px] text-[#17120E] outline-none focus:border-[#D96325]"
                    />
                    {appSearch ? (
                      <button
                        type="button"
                        onClick={() => setAppSearch("")}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9A7A62]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    {APP_CATEGORY_TABS.map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setAppCategory(tab.id)}
                        className={cn(
                          "shrink-0 whitespace-nowrap rounded-full border px-3 py-1 text-[11.5px] font-bold",
                          appCategory === tab.id
                            ? "border-[#1C1917] bg-[#1C1917] text-white"
                            : "border-[#ebd8c7] bg-white text-[#5A493C]"
                        )}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </DialogHeader>

                <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 pb-[max(20px,env(safe-area-inset-bottom))]">
                  {customQueryCandidate ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedProduct(customQueryCandidate);
                        setMobileAppPickerOpen(false);
                      }}
                      className="mb-2.5 flex w-full items-center justify-between rounded-xl border border-dashed border-orange-300 bg-orange-50/80 px-3 py-2.5 text-left text-xs font-bold text-[#C24D18]"
                    >
                      <span className="truncate">查任意应用：{customQueryCandidate}</span>
                      <ArrowRight className="h-4 w-4 shrink-0" />
                    </button>
                  ) : null}

                  <div className="grid grid-cols-2 gap-2">
                    {filteredProducts.map((prod) => {
                      const active = selectedProduct === prod.code;
                      const badge = getAppBadge(prod.code);
                      return (
                        <button
                          key={prod.code}
                          type="button"
                          onClick={() => {
                            setSelectedProduct(prod.code);
                            setMobileAppPickerOpen(false);
                          }}
                          className={cn(
                            "flex items-center gap-2 rounded-2xl border p-2.5 text-left transition active:scale-95",
                            active
                              ? "border-[#D96325] bg-[#FAF0E4]/80 text-[#C24D18]"
                              : "border-[#ebd8c7]/80 bg-white text-[#17120E]"
                          )}
                        >
                          <span
                            className={cn(
                              "flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[11px] font-black",
                              badge.bg
                            )}
                          >
                            {badge.abbr}
                          </span>
                          <span className="truncate text-xs font-extrabold">{prod.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </DialogContent>
            </Dialog>

            {/* 手机端「确认取号下单」吸底抽屉 */}
            <Dialog open={mobileCheckoutOpen} onOpenChange={setMobileCheckoutOpen}>
              <DialogContent
                overlayClassName="z-[100] bg-stone-950/42 backdrop-blur-[4px]"
                data-testid="temp-phone-mobile-checkout-sheet"
                className="!top-auto !bottom-0 !left-0 !right-0 !translate-x-0 !translate-y-0 z-[101] flex max-h-[88dvh] w-full max-w-none flex-col overflow-hidden rounded-t-[28px] rounded-b-none border-t border-white/95 bg-[#fffaf4] p-0 shadow-[0_-24px_60px_-20px_rgba(72,44,20,0.45)]"
              >
                <div className="mx-auto mt-2.5 h-1.5 w-11 shrink-0 rounded-full bg-[#D9C6B2]" />
                <DialogHeader className="shrink-0 border-b border-[#ebd8c7]/75 px-4 pb-3 pt-2 text-left">
                  <div className="pr-7">
                    <DialogTitle className="text-base font-black text-[#17120E]">确认取号并支付</DialogTitle>
                    <DialogDescription className="text-xs text-[#7A685B]">
                      有效期内未收到短信随时取消或超时自动全额退余额
                    </DialogDescription>
                  </div>
                </DialogHeader>

                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3.5">
                  {selectedOffer ? (
                    <div className="rounded-2xl border border-[#ebd8c7] bg-white p-3.5 shadow-sm">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <CountryIsoBadge iso={selectedOffer.iso} active />
                          <div className="min-w-0">
                            <div className="truncate text-sm font-black text-[#17120E]">
                              {selectedOffer.countryLabel} {selectedOffer.prefix}
                            </div>
                            <div className="truncate text-[11px] text-[#7A685B]">
                              {selectedOffer.productLabel} · <span className="font-mono">{selectedOffer.operator}</span>
                            </div>
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="font-mono text-lg font-black text-[#C24D18]">
                            ¥{selectedOffer.sellPriceCny.toFixed(2)}
                          </div>
                          <div className="text-[10px] text-[#7A685B]">单次接码</div>
                        </div>
                      </div>
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-[#EFE3D6] pt-2.5 text-[10.5px]">
                        <RatePill rate={selectedOffer.rate} />
                        <span className="rounded-full border border-[#ebd8c7] bg-[#FCF9F4] px-2 py-0.5 font-semibold text-[#5A493C]">
                          在库 {selectedOffer.stock.toLocaleString("zh-CN")}
                        </span>
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-bold text-emerald-700">
                          未收码秒退
                        </span>
                      </div>
                    </div>
                  ) : null}

                  <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-[#ebd8c7]/80 bg-white/85 p-2.5 text-center text-[10.5px]">
                    <div className="rounded-xl bg-[#FCF9F4] px-2 py-1.5">
                      <div className="font-extrabold text-[#17120E]">1. 秒级出号</div>
                      <div className="mt-0.5 text-[9.5px] text-[#7A685B]">支付即分号</div>
                    </div>
                    <div className="rounded-xl bg-[#FCF9F4] px-2 py-1.5">
                      <div className="font-extrabold text-[#17120E]">2. 自动收码</div>
                      <div className="mt-0.5 text-[9.5px] text-[#7A685B]">4 秒自动查码</div>
                    </div>
                    <div className="rounded-xl bg-[#FCF9F4] px-2 py-1.5">
                      <div className="font-extrabold text-[#17120E]">3. 自动退款</div>
                      <div className="mt-0.5 text-[9.5px] text-[#7A685B]">未收退余额</div>
                    </div>
                  </div>

                  <div className="space-y-3 rounded-2xl border border-[#ebd8c7] bg-white p-3.5 shadow-sm">
                    <div className="space-y-1.5">
                      <label className="text-xs font-extrabold text-[#17120E]">支付方式</label>
                      <PaymentMethodSelect
                        open={paymentSelectOpen}
                        rootRef={paymentSelectRootRef}
                        selected={paymentMethod}
                        onOpenChange={setPaymentSelectOpen}
                        onSelect={(m) => {
                          setPaymentMethod(m);
                          setPaymentSelectOpen(false);
                        }}
                        channels={rechargeChannels}
                        rechargeHref="/products/account-recharge?returnTo=%2Ftemp-phone"
                        isGuestUser={!isLoggedIn}
                        availableBalance={availableBalance}
                        balanceInsufficient={balanceInsufficient}
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-[#17120E]">
                        <span className="text-rose-500">*</span>
                        <span>收货与查单邮箱</span>
                        <span className="rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-600">
                          必填
                        </span>
                      </div>
                      <div className="relative">
                        <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9A7A62]" />
                        <input
                          ref={emailInputRef}
                          type="email"
                          value={contactEmail}
                          onChange={(e) => {
                            setContactEmail(e.target.value);
                            if (emailError) setEmailError(false);
                          }}
                          placeholder="用于查单与自动退款通知"
                          className={cn(
                            "h-10 w-full rounded-xl border bg-[#FCF9F4] pl-9 pr-3 text-xs text-[#17120E] outline-none transition focus:bg-white",
                            emailError
                              ? "border-rose-400 ring-2 ring-rose-200"
                              : "border-[#ebd8c7] focus:border-[#D96325] focus:ring-2 focus:ring-[#D96325]/20"
                          )}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="shrink-0 border-t border-[#ebd8c7]/80 bg-white/95 px-4 pb-[max(14px,env(safe-area-inset-bottom))] pt-3">
                  <button
                    type="button"
                    data-testid="temp-phone-mobile-checkout-submit"
                    disabled={submitting || !selectedOffer || selectedOffer.stock <= 0 || !channelReady}
                    onClick={() => void handleCheckout()}
                    className="inline-flex h-12 w-full items-center justify-center gap-1.5 rounded-2xl bg-gradient-to-r from-[#D96325] to-[#BC4715] text-sm font-black text-white shadow-md disabled:opacity-45"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        分配中…
                      </>
                    ) : selectedOffer ? (
                      <>
                        <Zap className="h-4 w-4" />
                        确认支付并取号 · ¥{selectedOffer.sellPriceCny.toFixed(2)}
                      </>
                    ) : (
                      "请选择通道"
                    )}
                  </button>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        ) : (
          /* 移动端接码箱工作台（自然流畅单列卡片流，零嵌套滚动） */
          <section data-testid="temp-phone-mobile-workbench" className="space-y-3">
            <div className={cn(glass.surface, "space-y-2.5 rounded-[22px] p-3")}>
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {(
                  [
                    { id: "all", label: `全部 (${activations.length})` },
                    { id: "pending", label: `等码 (${pendingCount})` },
                    { id: "received", label: `已出码 (${receivedCount})` },
                    { id: "refunded", label: `已退 (${refundedCount})` },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setInboxFilter(f.id)}
                    className={cn(
                      "shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-[11.5px] font-bold transition",
                      inboxFilter === f.id
                        ? "border-[#1C1917] bg-[#1C1917] text-white"
                        : "border-[#ebd8c7] bg-white/85 text-[#5A493C]"
                    )}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadActivations()}
                  disabled={activationsLoading}
                  className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#ebd8c7] bg-white text-xs font-bold text-[#3C2F26]"
                >
                  <RefreshCw className={cn("h-3.5 w-3.5", activationsLoading && "animate-spin")} />
                  刷新记录
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("buy")}
                  className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#D96325] to-[#BC4715] text-xs font-black text-white shadow-sm"
                >
                  <Zap className="h-3.5 w-3.5" />
                  继续取新号
                </button>
              </div>
            </div>

            {incomingOrderNo && incomingOrderWaiting ? (
              <div
                data-testid="global-sms-auto-import-banner"
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/90 px-3.5 py-2.5 text-xs text-emerald-900"
              >
                <div className="flex items-center gap-2 font-semibold">
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-emerald-600" />
                  <span>订单 {incomingOrderNo} 已支付，正在同步专属号码...</span>
                </div>
                <Link
                  href={`/order-success?order_no=${encodeURIComponent(incomingOrderNo)}&stay=1`}
                  className="rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-800"
                >
                  查看发货单
                </Link>
              </div>
            ) : null}

            <div className="space-y-2.5">
              {!isLoggedIn ? (
                <div className={cn(glass.surface, "flex flex-col items-center justify-center gap-3 rounded-[24px] px-5 py-12 text-center")}>
                  <div className={cn(glass.icon, "h-12 w-12")}>
                    <Inbox className="h-6 w-6" />
                  </div>
                  <p className="text-xs leading-5 text-[#6E5C4E]">
                    登录后可在此查看已购买的全球接码号码、实时接收短信验证码及一键取消秒退余额。
                  </p>
                  <Link
                    href="/login?redirect=%2Ftemp-phone%3Ftab%3Dworkbench"
                    className="inline-flex h-10 items-center rounded-2xl bg-gradient-to-r from-[#D96325] to-[#BC4715] px-5 text-xs font-black text-white shadow-sm"
                  >
                    立即登录查看接码箱
                  </Link>
                </div>
              ) : filteredActivations.length === 0 ? (
                <div className={cn(glass.surface, "flex flex-col items-center justify-center gap-2 rounded-[24px] px-5 py-12 text-center text-xs text-[#6E5C4E]")}>
                  <div className={cn(glass.icon, "h-11 w-11")}>
                    <Inbox className="h-5 w-5" />
                  </div>
                  <span>暂无符合条件的全球接码记录，点击上方「继续取新号」立即开始。</span>
                </div>
              ) : (
                filteredActivations.map((act) => renderActivationCard(act, false))
              )}
            </div>
          </section>
        )}
      </div>
    );
  }

  return (
    <div data-testid="temp-phone-workspace" className="relative flex min-h-0 flex-1 flex-col gap-3.5">
      {/* 统一通透磨砂玻璃顶栏（对标账号充值 / 推广中心 / API 接码家族） */}
      <section
        data-testid="global-sms-unified-header"
        className={cn(
          glass.surface,
          "shrink-0 overflow-hidden backdrop-blur-md"
        )}
      >
        <div
          className={cn(
            glass.hero,
            "flex flex-col justify-between gap-3 px-4 py-3 sm:px-5 lg:min-h-[82px] lg:flex-row lg:items-center"
          )}
        >
          <div className="flex min-w-0 items-center gap-3.5">
            <div className={cn(glass.icon, "hidden h-11 w-11 sm:flex")}>
              <Globe2 className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200/85 bg-emerald-50/80 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 backdrop-blur-xs">
                  <ShieldCheck className="h-3 w-3" />
                  未收码自动全额退余额
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-sky-200/85 bg-sky-50/80 px-2.5 py-0.5 text-[11px] font-bold text-sky-700 backdrop-blur-xs">
                  <Globe2 className="h-3 w-3" />
                  覆盖 150+ 国家/地区 · 秒级出号
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-[#ebd8c7]/90 bg-white/65 px-2.5 py-0.5 text-[11px] font-bold text-[#c2410c] backdrop-blur-xs">
                  每 4 秒自动收码
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h1 className="text-xl font-black tracking-tight text-slate-950 sm:text-2xl">
                  {activeTab === "buy" ? "全球接码专区" : "全球接码实时工作台"}
                </h1>
                <p className="text-xs text-slate-600 sm:text-[13px]">
                  {activeTab === "buy"
                    ? "按应用与国家/运营商快速检索，支付即分配真实海外号码接收短信验证码。"
                    : "实时监听已购号码短信到达，一键复制验证码；有效期内未收到短信随时取消秒退余额。"}
                </p>
              </div>
            </div>
          </div>

          {/* 统一磨砂滑动双 Tab 切换器 */}
          <div
            ref={dualTabRef}
            className="relative inline-flex shrink-0 items-center rounded-2xl border border-[#ebd8c7]/85 bg-white/45 p-1 shadow-[inset_0_1px_2px_rgba(115,76,43,0.08)] backdrop-blur-md"
          >
            {dualTabIndicator.visible ? (
              <span
                aria-hidden="true"
                className={cn(
                  "pointer-events-none absolute bottom-1 top-1 rounded-xl border border-[#f2d6bc]/90 bg-gradient-to-b from-white via-[#fffdfa] to-[#fff7f0] shadow-[0_3px_10px_-3px_rgba(161,92,42,0.18),inset_0_1px_0_#fff]",
                  dualTabIndicator.animated && "transition-[left,width,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                )}
                style={{ left: `${dualTabIndicator.left}px`, width: `${dualTabIndicator.width}px` }}
              />
            ) : null}
            <button
              ref={setDualTabItemRef("buy")}
              type="button"
              onClick={() => setActiveTab("buy")}
              className={cn(
                "relative z-10 inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-bold transition-colors duration-200 sm:text-[13px]",
                activeTab === "buy" ? "text-slate-950" : "text-slate-600 hover:text-slate-900"
              )}
            >
              <Smartphone
                className={cn(
                  "h-3.5 w-3.5 transition-colors duration-200",
                  activeTab === "buy" ? "text-primary" : "text-slate-500"
                )}
              />
              选购接码号码
            </button>
            <button
              ref={setDualTabItemRef("workbench")}
              type="button"
              onClick={() => setActiveTab("workbench")}
              className={cn(
                "relative z-10 inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-bold transition-colors duration-200 sm:text-[13px]",
                activeTab === "workbench" ? "text-slate-950" : "text-slate-600 hover:text-slate-900"
              )}
            >
              <Inbox
                className={cn(
                  "h-3.5 w-3.5 transition-colors duration-200",
                  activeTab === "workbench" ? "text-primary" : "text-slate-500"
                )}
              />
              我的接码箱
              {activations.length > 0 ? (
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.2 font-mono text-[10px] font-black",
                    pendingCount > 0
                      ? "bg-rose-500 text-white"
                      : "bg-orange-100/90 text-[#c2410c]"
                  )}
                >
                  {activations.length}
                </span>
              ) : null}
            </button>
          </div>
        </div>
      </section>

      {!channelReady ? (
        <div className="shrink-0 rounded-2xl border border-amber-200/85 bg-amber-50/80 px-4 py-2 text-xs font-medium text-amber-900 backdrop-blur-md">
          全球接码通道正在等待生产凭证启用，当前可先实时预览全球国家/运营商库存与价格。
        </div>
      ) : null}

      {activeTab === "buy" ? (
        /* 融合三列磨砂玻璃选购工作台：1. 应用雷达 (296px，较原版 +70px 等比放大) | 2. 国家与通道矩阵 (1fr，收窄 70px) | 3. 磨砂玻璃下单台 (358px) */
        <div className="grid min-h-0 flex-1 grid-cols-1 items-stretch gap-3.5 md:overflow-hidden lg:grid-cols-[296px_minmax(0,1fr)_358px]">
          {/* 列 1：选择应用 */}
          <section
            className={cn(
              glass.surface,
              "flex min-h-[280px] flex-col gap-3 p-4 backdrop-blur-md md:h-full md:min-h-0"
            )}
          >
            <div className="flex items-center justify-between px-1">
              <span className="text-sm font-black tracking-tight text-slate-900">1. 选择应用</span>
              <span className="rounded-full border border-[#ebd8c7]/80 bg-white/65 px-2.5 py-0.5 text-[11px] font-bold text-[#c2410c]">
                {filteredProducts.length} 项
              </span>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={appSearch}
                onChange={(e) => setAppSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && customQueryCandidate) {
                    setSelectedProduct(customQueryCandidate);
                  }
                }}
                placeholder="搜应用 / 别名 (tg/小红书/gpt)"
                className="h-10 w-full rounded-xl border border-[#ebd8c7]/85 bg-white/60 pl-9 pr-8 text-[13px] leading-normal text-slate-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] outline-none backdrop-blur-sm transition placeholder:text-slate-400 focus:border-primary focus:bg-white/90 focus:ring-2 focus:ring-primary/15"
              />
              {appSearch ? (
                <button
                  type="button"
                  onClick={() => setAppSearch("")}
                  aria-label="清空应用搜索"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : null}
            </div>

            {customQueryCandidate ? (
              <button
                type="button"
                onClick={() => setSelectedProduct(customQueryCandidate)}
                className="flex items-center justify-between rounded-xl border border-dashed border-orange-300/90 bg-orange-50/70 px-3 py-2.5 text-left text-xs font-bold text-[#c2410c] backdrop-blur-xs transition hover:bg-orange-100/75"
              >
                <span className="truncate">查任意应用：{customQueryCandidate}</span>
                <ArrowRight className="h-4 w-4 shrink-0" />
              </button>
            ) : null}

            <div
              ref={appListFade.ref}
              {...appListFade.scrollFadeProps}
              className="detail-scroll-fade sidebar-scroll relative min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5"
            >
              <SecondarySlidingIndicator
                containerRef={appListFade.ref}
                activeId={selectedProduct}
                ready={filteredProducts.length > 0}
                layoutKey={`${appSearch}:${filteredProducts.length}`}
              />
              {filteredProducts.map((prod, index) => {
                const active = selectedProduct === prod.code;
                const badge = getAppBadge(prod.code);
                return (
                  <div
                    key={prod.code}
                    data-wheel-item={prod.code}
                    className={index < 14 ? "catalog-enter-item" : undefined}
                    style={index < 14 ? { animationDelay: `${Math.min(index * 16, 192)}ms` } : undefined}
                  >
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedProduct(prod.code)}
                      className={cn(
                        selectionMotion.item,
                        "relative z-10 flex w-full items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 text-left text-[13px] font-bold transition-colors",
                        active
                          ? "border-transparent bg-transparent text-[#c2410c]"
                          : "border-slate-100/80 bg-white/70 text-slate-700 shadow-[0_2px_10px_-6px_rgba(15,23,42,0.08)]"
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={cn(
                            "flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-black shadow-2xs",
                            badge.bg
                          )}
                        >
                          {badge.abbr}
                        </span>
                        <span data-selection-title className="truncate">{prod.name}</span>
                      </span>
                      {prod.isHot ? (
                        <span
                          className={cn(
                            "shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-black",
                            active ? "bg-orange-100/90 text-[#c2410c]" : "bg-orange-50 text-[#c2410c]"
                          )}
                        >
                          HOT
                        </span>
                      ) : null}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 列 2：选择国家与通道 */}
          <section
            className={cn(
              glass.surface,
              "flex min-h-[380px] flex-col gap-2.5 p-3.5 sm:p-4 backdrop-blur-md md:h-full md:min-h-0"
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <h2 className="shrink-0 text-sm font-black text-slate-950">2. 选择国家与通道</h2>
                <span className="truncate rounded-full border border-[#f2d6bc]/90 bg-white/70 px-2.5 py-0.5 text-[11px] font-bold text-[#c2410c] shadow-[inset_0_1px_0_#fff]">
                  {currentProductObj.name}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <div className="inline-flex items-center gap-0.5 rounded-xl border border-[#ebd8c7]/80 bg-white/45 p-0.5 text-[11px] backdrop-blur-sm">
                  {(
                    [
                      { id: "recommended", label: "推荐" },
                      { id: "price_asc", label: "低价" },
                      { id: "rate_desc", label: "接码率" },
                      { id: "stock_desc", label: "库存" },
                    ] as const
                  ).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSortMode(s.id)}
                      className={cn(
                        "rounded-lg px-2 py-1 font-bold transition",
                        sortMode === s.id
                          ? "bg-gradient-to-r from-[#df7334] to-[#ea580c] text-white shadow-2xs"
                          : "text-slate-600 hover:bg-white/70 hover:text-primary"
                      )}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => void loadCatalog(selectedProduct)}
                  disabled={catalogLoading}
                  title="刷新实时报价"
                  className={cn(
                    glass.button,
                    "flex h-8 w-8 items-center justify-center rounded-xl border text-slate-600 backdrop-blur-sm transition hover:border-orange-300 hover:text-primary disabled:opacity-50"
                  )}
                >
                  <RefreshCw className={cn("h-3.5 w-3.5", catalogLoading && "animate-spin")} />
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={countrySearch}
                  onChange={(e) => setCountrySearch(e.target.value)}
                  placeholder="搜索国家、区号 (+44 / +1) 或运营商…"
                  className="h-9 w-full rounded-xl border border-[#ebd8c7]/85 bg-white/60 pl-8 pr-7 text-xs leading-normal text-slate-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] outline-none backdrop-blur-sm transition placeholder:text-slate-400 focus:border-primary focus:bg-white/90 focus:ring-2 focus:ring-primary/15"
                />
                {countrySearch ? (
                  <button
                    type="button"
                    onClick={() => setCountrySearch("")}
                    aria-label="清空国家搜索"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>

              <div className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-emerald-200/85 bg-emerald-50/75 px-2.5 py-2 text-[11px] font-bold text-emerald-800 shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] backdrop-blur-sm">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                </span>
                可用通道{" "}
                {catalogLoading ? (
                  <span className="inline-block h-3 w-7 animate-pulse rounded bg-emerald-200/80 align-middle" />
                ) : (
                  <strong className="font-mono">{filteredOffers.length}</strong>
                )}
              </div>
            </div>

            <div
              ref={offerListFade.ref}
              {...offerListFade.scrollFadeProps}
              className="detail-scroll-fade sidebar-scroll relative min-h-0 flex-1 overflow-y-auto pr-1"
            >
              {catalogLoading ? (
                <OfferListSkeleton count={8} />
              ) : (
                <div className="relative min-h-full">
                  {skeletonLeaving ? <OfferListSkeleton count={8} leaving /> : null}
                  {catalogError ? (
                    <div className="catalog-enter-item relative z-10 rounded-2xl border border-rose-200/85 bg-rose-50/85 p-4 text-center text-xs text-rose-700 backdrop-blur-sm">
                      {catalogError}
                    </div>
                  ) : filteredOffers.length === 0 ? (
                    <div className="catalog-enter-item relative z-10 rounded-2xl border border-dashed border-[#ebd8c7] bg-white/45 py-12 text-center text-xs text-slate-500">
                      当前筛选条件下暂无可用通道，请更换国家关键词或左侧应用。
                    </div>
                  ) : (
                    <div key={offerBatchKey} className="relative space-y-2">
                      <SecondarySlidingIndicator
                        containerRef={offerListFade.ref}
                        activeId={
                          selectedOffer
                            ? `${selectedOffer.country}:${selectedOffer.operator}:${selectedOffer.product}`
                            : ""
                        }
                        ready={!catalogLoading && filteredOffers.length > 0}
                        layoutKey={`${offerBatchKey}:${countrySearch}:${sortMode}:${filteredOffers.length}`}
                      />
                      {filteredOffers.slice(0, 80).map((offer, index) => {
                        const key = `${offer.country}:${offer.operator}:${offer.product}`;
                        const active =
                          selectedOffer &&
                          `${selectedOffer.country}:${selectedOffer.operator}:${selectedOffer.product}` === key;
                        return (
                          <div
                            key={key}
                            data-wheel-item={key}
                            className={index < 14 ? "catalog-enter-item" : undefined}
                            style={
                              index < 14
                                ? { animationDelay: `${Math.min(index * 18, 216)}ms` }
                                : undefined
                            }
                          >
                            <button
                              type="button"
                              aria-pressed={Boolean(active)}
                              onClick={() => setSelectedOfferKey(key)}
                              className={cn(
                                selectionMotion.item,
                                "relative z-10 flex w-full items-center justify-between gap-2.5 rounded-2xl border px-3 py-2.5 text-left transition-colors",
                                active
                                  ? "border-transparent bg-transparent text-[#c2410c]"
                                  : "border-slate-100/80 bg-white/70 shadow-[0_2px_10px_-6px_rgba(15,23,42,0.08)]"
                              )}
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <CountryIsoBadge iso={offer.iso} active={Boolean(active)} />
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span
                                      data-selection-title
                                      className={cn(
                                        "truncate text-xs font-extrabold",
                                        active ? "text-[#c2410c]" : "text-slate-900"
                                      )}
                                    >
                                      {offer.countryLabel}
                                    </span>
                                    {offer.prefix ? (
                                      <span className="font-mono text-[11px] font-semibold text-slate-500">
                                        {offer.prefix}
                                      </span>
                                    ) : null}
                                    <span className="rounded-md border border-[#ebd8c7]/70 bg-white/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                                      {offer.operator}
                                    </span>
                                    <RatePill rate={offer.rate} />
                                  </div>
                                  <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] text-slate-500">
                                    <span className="whitespace-nowrap">实时库存 {offer.stock.toLocaleString("zh-CN")} 个</span>
                                    <span>·</span>
                                    <span className="whitespace-nowrap">20 分钟有效</span>
                                  </div>
                                </div>
                              </div>
                              <div className="shrink-0 text-right">
                                <div className="font-mono text-sm font-black text-[#c85e22]">
                                  ¥{offer.sellPriceCny.toFixed(2)}
                                  <span className="ml-0.5 text-[10px] font-semibold text-slate-400">/ 次</span>
                                </div>
                                <div className="text-[10px] font-semibold text-emerald-600">秒出号</div>
                              </div>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* 列 3：磨砂玻璃下单台 + 7:3 接码箱快捷入口 */}
          <section
            className={cn(
              glass.surface,
              "flex flex-col justify-between gap-3 p-4 backdrop-blur-md md:h-full md:min-h-0"
            )}
          >
            <div className="space-y-2.5">
              {/* 已选摘要磨砂内嵌卡（加载期同款骨架占位，就绪后细腻覆盖动画） */}
              {catalogLoading ? (
                <OfferSummarySkeleton />
              ) : selectedOffer ? (
                <div
                  key={`${offerBatchKey}:${selectedOffer.country}:${selectedOffer.operator}:${selectedOffer.product}`}
                  className={cn(glass.inset, "catalog-enter-item rounded-2xl p-3.5 backdrop-blur-md")}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <CountryIsoBadge iso={selectedOffer.iso} active />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-black text-slate-950">
                          {selectedOffer.countryLabel} {selectedOffer.prefix}
                        </div>
                        <div className="truncate text-[11px] text-slate-500">
                          {selectedOffer.productLabel} · <span className="font-mono">{selectedOffer.operator}</span>
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-mono text-lg font-black text-[#c85e22]">
                        ¥{selectedOffer.sellPriceCny.toFixed(2)}
                      </div>
                      <div className="text-[10px] text-slate-500">单次接码</div>
                    </div>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-[#ebd8c7]/70 pt-2.5 text-[10.5px]">
                    <RatePill rate={selectedOffer.rate} />
                    <span className="rounded-full border border-[#ebd8c7]/80 bg-white/75 px-2 py-0.5 font-semibold text-slate-600">
                      在库 {selectedOffer.stock.toLocaleString("zh-CN")}
                    </span>
                    <span className="rounded-full bg-emerald-50/85 px-2 py-0.5 font-semibold text-emerald-700 ring-1 ring-emerald-200/80">
                      未收码秒退
                    </span>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-[#ebd8c7] bg-white/40 p-4 text-center text-xs text-slate-500">
                  请在左侧选择应用与国家通道
                </div>
              )}

              {/* 通透磨砂接码保障条 */}
              <div className={cn(glass.inset, "rounded-2xl px-3 py-2.5 text-xs backdrop-blur-md")}>
                <div className="flex items-center justify-between text-[11px] font-bold text-[#9a4b1f]">
                  <span>实时接码流程</span>
                  <span className="rounded-full bg-emerald-50/90 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200/80">
                    零损退款保障
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-1.5 text-[10.5px]">
                  <div className="rounded-xl border border-[#ebd8c7]/70 bg-white/60 px-2 py-1.5 shadow-[inset_0_1px_0_#fff]">
                    <div className="font-extrabold text-slate-900">1. 秒级出号</div>
                    <div className="mt-0.5 text-[9.5px] text-slate-500">支付即分号</div>
                  </div>
                  <div className="rounded-xl border border-[#ebd8c7]/70 bg-white/60 px-2 py-1.5 shadow-[inset_0_1px_0_#fff]">
                    <div className="font-extrabold text-slate-900">2. 自动收码</div>
                    <div className="mt-0.5 text-[9.5px] text-slate-500">4 秒自动查码</div>
                  </div>
                  <div className="rounded-xl border border-[#ebd8c7]/70 bg-white/60 px-2 py-1.5 shadow-[inset_0_1px_0_#fff]">
                    <div className="font-extrabold text-slate-900">3. 自动退款</div>
                    <div className="mt-0.5 text-[9.5px] text-slate-500">未收退余额</div>
                  </div>
                </div>
              </div>

              {/* 支付方式与必填邮箱（磨砂内嵌卡） */}
              <div className={cn(glass.inset, "space-y-2.5 rounded-2xl p-3 backdrop-blur-md")}>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-800">支付方式</label>
                  </div>
                  <PaymentMethodSelect
                    open={paymentSelectOpen}
                    rootRef={paymentSelectRootRef}
                    selected={paymentMethod}
                    onOpenChange={setPaymentSelectOpen}
                    onSelect={(m) => {
                      setPaymentMethod(m);
                      setPaymentSelectOpen(false);
                    }}
                    channels={rechargeChannels}
                    rechargeHref="/products/account-recharge?returnTo=%2Ftemp-phone"
                    isGuestUser={!isLoggedIn}
                    availableBalance={availableBalance}
                    balanceInsufficient={balanceInsufficient}
                  />
                </div>

                {/* 必填收货与查单邮箱 */}
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <span className="text-rose-500">*</span>
                    <span>收货与查单邮箱</span>
                    <span className="rounded-full bg-rose-50/90 px-1.5 py-0.2 text-[10px] font-bold text-rose-600 ring-1 ring-rose-200/80">
                      必填
                    </span>
                  </div>
                  <input
                    ref={emailInputRef}
                    type="email"
                    value={contactEmail}
                    onChange={(e) => {
                      setContactEmail(e.target.value);
                      if (emailError) setEmailError(false);
                    }}
                    placeholder="用于查单与自动退款通知"
                    className={cn(
                      "h-10 w-full rounded-xl border bg-white/65 px-3 text-xs leading-normal text-slate-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] outline-none backdrop-blur-sm transition placeholder:text-slate-400 focus:bg-white/95",
                      emailError
                        ? "border-rose-400 ring-2 ring-rose-200"
                        : "border-[#ebd8c7]/90 focus:border-primary focus:ring-2 focus:ring-primary/20"
                    )}
                  />
                </div>
              </div>
            </div>

            {/* 底部 7:3 行动按钮 */}
            <div className="grid grid-cols-[7fr_3fr] gap-2 border-t border-[#ebd8c7]/70 pt-2.5">
              <button
                type="button"
                disabled={submitting || !selectedOffer || selectedOffer.stock <= 0 || !channelReady}
                onClick={() => void handleCheckout()}
                className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#df7334] to-[#ea580c] px-3 text-sm font-black text-white shadow-md shadow-orange-500/20 transition hover:brightness-105 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    分配中…
                  </>
                ) : selectedOffer ? (
                  <>
                    <Zap className="h-4 w-4" />
                    立即取号 · ¥{selectedOffer.sellPriceCny.toFixed(2)}
                  </>
                ) : (
                  "请选择通道"
                )}
              </button>
              <button
                type="button"
                data-testid="global-sms-open-inbox-drawer"
                onClick={() => setDrawerOpen(true)}
                className={cn(
                  glass.button,
                  "relative inline-flex h-11 items-center justify-center gap-1 rounded-xl border px-2.5 text-xs font-bold text-[#9a4b1f] backdrop-blur-sm transition hover:border-primary hover:bg-white/95 hover:text-primary"
                )}
              >
                <Inbox className="h-4 w-4 text-primary" />
                接码箱
                {activations.length > 0 ? (
                  <span
                    className={cn(
                      "absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-[10px] font-black text-white ring-2 ring-white",
                      pendingCount > 0 ? "bg-rose-500" : "bg-emerald-500"
                    )}
                  >
                    {pendingCount > 0 ? pendingCount : activations.length}
                  </span>
                ) : null}
              </button>
            </div>
          </section>
        </div>
      ) : (
        /* 宽屏磨砂玻璃接码箱工作台 */
        <section
          data-testid="global-sms-workbench-panel"
          className={cn(glass.surface, "flex min-h-0 flex-1 flex-col gap-3 p-4 sm:p-5 backdrop-blur-md")}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: `全部 (${activations.length})` },
                  { id: "pending", label: `等待短信 (${pendingCount})` },
                  { id: "received", label: `已收验证码 (${receivedCount})` },
                  { id: "refunded", label: `已退款 (${refundedCount})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setInboxFilter(f.id)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-bold transition",
                    inboxFilter === f.id
                      ? "border-primary bg-gradient-to-r from-[#df7334] to-[#ea580c] text-white shadow-2xs"
                      : "border-[#ebd8c7]/80 bg-white/55 text-slate-600 backdrop-blur-xs hover:border-orange-300 hover:bg-white/85"
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void loadActivations()}
                disabled={activationsLoading}
                className={cn(
                  glass.button,
                  "inline-flex h-8 items-center gap-1 rounded-xl border px-3 text-xs font-bold text-slate-700 backdrop-blur-sm transition hover:border-primary hover:text-primary"
                )}
              >
                <RefreshCw className={cn("h-3.5 w-3.5", activationsLoading && "animate-spin")} />
                刷新记录
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("buy")}
                className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#df7334] to-[#ea580c] px-3.5 text-xs font-bold text-white shadow-xs transition hover:brightness-105"
              >
                <Zap className="h-3.5 w-3.5" />
                继续取新号
              </button>
            </div>
          </div>

          {incomingOrderNo && incomingOrderWaiting ? (
            <div
              data-testid="global-sms-auto-import-banner"
              className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200/85 bg-emerald-50/80 px-4 py-2.5 text-xs text-emerald-900 backdrop-blur-sm"
            >
              <div className="flex items-center gap-2 font-semibold">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-emerald-600" />
                <span>
                  订单 {incomingOrderNo} 已支付成功，正在同步您的全球接码专属号码...
                </span>
              </div>
              <Link
                href={`/order-success?order_no=${encodeURIComponent(incomingOrderNo)}&stay=1`}
                className="rounded-lg border border-emerald-200 bg-white/85 px-2.5 py-1 text-[11px] font-bold text-emerald-800 transition hover:bg-white"
              >
                查看发货单
              </Link>
            </div>
          ) : null}

          <div
            ref={workbenchFade.ref}
            {...workbenchFade.scrollFadeProps}
            className="detail-scroll-fade sidebar-scroll grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto pr-1 lg:grid-cols-2"
          >
            {!isLoggedIn ? (
              <div className={cn(glass.inset, "col-span-full flex flex-col items-center justify-center gap-3 rounded-2xl py-16 text-center backdrop-blur-md")}>
                <div className={cn(glass.icon, "h-12 w-12")}>
                  <Inbox className="h-6 w-6" />
                </div>
                <p className="text-xs font-medium text-slate-600">
                  登录后可在此查看已购买的全球接码号码、实时接收短信验证码及一键取消秒退余额。
                </p>
                <Link
                  href="/login?redirect=%2Ftemp-phone%3Ftab%3Dworkbench"
                  className="inline-flex h-9 items-center rounded-xl bg-gradient-to-r from-[#df7334] to-[#ea580c] px-4 text-xs font-bold text-white shadow-xs"
                >
                  立即登录查看接码箱
                </Link>
              </div>
            ) : filteredActivations.length === 0 ? (
              <div className={cn(glass.inset, "col-span-full flex flex-col items-center justify-center gap-2 rounded-2xl py-16 text-center text-xs text-slate-600 backdrop-blur-md")}>
                <div className={cn(glass.icon, "h-11 w-11")}>
                  <Inbox className="h-5 w-5" />
                </div>
                <span>暂无符合条件的全球接码记录，点击右上角「继续取新号」立即开始。</span>
              </div>
            ) : (
              filteredActivations.map((act) => renderActivationCard(act, false))
            )}
          </div>
        </section>
      )}

      {/* 右侧滑出通透磨砂玻璃接码箱抽屉 */}
      {drawerOpen ? (
        <div
          data-testid="global-sms-inbox-drawer"
          className="fixed inset-0 z-50 flex justify-end bg-stone-950/35 backdrop-blur-[3px]"
          onClick={() => setDrawerOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-[450px] flex-col border-l border-[#ebd8c7]/85 bg-[#fffaf4]/84 shadow-[inset_1px_0_0_rgba(255,255,255,0.85),-20px_0_48px_-24px_rgba(115,76,43,0.35)] backdrop-blur-2xl animate-in slide-in-from-right duration-200"
          >
            <div className={cn(glass.hero, "flex items-center justify-between border-b border-[#ebd8c7]/75 px-5 py-4")}>
              <div className="flex items-center gap-2.5">
                <div className={cn(glass.icon, "h-9 w-9")}>
                  <MessageSquareText className="h-4.5 w-4.5" />
                </div>
                <div>
                  <h2 className="flex items-center gap-2 text-base font-black text-slate-950">
                    我的全球接码箱
                    {pendingCount > 0 ? (
                      <span className="rounded-full bg-orange-100/90 px-2 py-0.5 text-[10.5px] font-bold text-[#c2410c]">
                        {pendingCount} 个等码中
                      </span>
                    ) : null}
                  </h2>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    每 4 秒自动监听短信 · 未收码随时取消并全额退余额
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  title="展开全屏工作台"
                  onClick={() => {
                    setDrawerOpen(false);
                    setActiveTab("workbench");
                  }}
                  className={cn(
                    glass.button,
                    "flex h-8 w-8 items-center justify-center rounded-xl border text-slate-600 transition hover:border-primary hover:text-primary"
                  )}
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="关闭接码箱"
                  onClick={() => setDrawerOpen(false)}
                  className={cn(
                    glass.button,
                    "flex h-8 w-8 items-center justify-center rounded-xl border text-slate-500 transition hover:text-slate-900"
                  )}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div
              ref={drawerFade.ref}
              {...drawerFade.scrollFadeProps}
              className="detail-scroll-fade sidebar-scroll flex-1 space-y-2.5 overflow-y-auto p-4"
            >
              {!isLoggedIn ? (
                <div className={cn(glass.inset, "flex flex-col items-center justify-center gap-3 rounded-2xl py-16 text-center backdrop-blur-md")}>
                  <div className={cn(glass.icon, "h-11 w-11")}>
                    <Inbox className="h-5 w-5" />
                  </div>
                  <p className="px-4 text-xs text-slate-600">登录后即可实时查看已购号码与短信验证码</p>
                  <Link
                    href="/login?redirect=%2Ftemp-phone"
                    className="inline-flex h-8 items-center rounded-xl bg-gradient-to-r from-[#df7334] to-[#ea580c] px-4 text-xs font-bold text-white"
                  >
                    前往登录
                  </Link>
                </div>
              ) : activations.length === 0 ? (
                <div className={cn(glass.inset, "flex flex-col items-center justify-center gap-2 rounded-2xl py-16 text-center text-xs text-slate-600 backdrop-blur-md")}>
                  <div className={cn(glass.icon, "h-11 w-11")}>
                    <Inbox className="h-5 w-5" />
                  </div>
                  <span>暂无接码记录，在左侧选择应用与国家后点击「立即取号」即可开始。</span>
                </div>
              ) : (
                activations.map((act) => renderActivationCard(act, true))
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
