"use client";

import { track, attributionHeaders } from "@/lib/analytics/client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { safeProductReturnTo } from "@/lib/products/checkout-navigation";
import { getPublicDeliveryLabel, getPublicStockDisplay, isPreorderDeliveryMode } from "@/lib/products/delivery-and-stock";
import { toPublicProductSlug } from "@/lib/products/public-slug.mjs";
import { findCheckoutSkuOption, mergeCheckoutSkuOptions } from "@/lib/products/checkout-sku-options.mjs";
import { usePublicAuthProfile } from "@/components/auth/AuthProfileProvider";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { createSafeUuid, safeSessionStorageGet, safeSessionStorageRemove, safeSessionStorageSet } from "@/lib/browser/safe-storage";
import { pushModalDocumentTitle, setRouteDocumentTitle } from "@/lib/navigation/document-title";
import { fetchWithTimeout } from "@/lib/network/fetch-with-timeout";
import { formatPromptMessageLines } from "@/lib/ui/format-prompt-lines.mjs";
import { fetchCurrentLegalDocuments } from "@/lib/legal/client-legal-cache";
import { isMuseInviteBoostProduct } from "@/lib/products/detail-matchers";
import {
  BITREFILL_MAX_ORDER_QUANTITY,
  isBitrefillMetadata,
} from "@/lib/providers/bitrefill/daily-spend-cap.mjs";
import {
  isOnlineCnyOverLimit,
  isOnlineFiatChannel,
  ONLINE_CNY_MAXIMUM,
} from "@/lib/payments/online-payment-policy.mjs";
import type {
  CheckoutRiskDialogState,
  ClientPaymentLimitProfile,
} from "@/components/checkout/CheckoutDialogs";
import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import { usePublicSettings } from "@/components/settings/SettingsProvider";
import {
  getErrorText,
  getPublicProductDetail,
  type PublicCategory,
  type PublicProductRow,
  type PublicProductSkuRow,
} from "@/lib/supabase/public-catalog";
import {
  computeOrderAmountsWithAddons,
  type PublicProductValueAddedService,
} from "@/lib/addons/value-added-service";
import {
  getPaymentMethodOption,
  type PaymentMethodCode,
} from "@/lib/payments/payment-methods";
import type { PaymentChannel, PaymentSubmitForm } from "@/lib/payments/channel-types";
import { submitPaymentForm } from "@/lib/payments/submit-payment-form.mjs";
import { useCheckoutModal } from "@/components/checkout/CheckoutModalContext";
import type { Product } from "@/lib/types";
import { ACCOUNT_BALANCE_UPDATED_EVENT, notifyAccountBalanceUpdated } from "@/lib/account/balance-events";
import { peekPublicProductPreview, peekPublicProductPreviewFromStorage } from "@/lib/catalog/public-product-preview";
import { loadPublicRechargeChannels, peekPublicRechargeChannels } from "@/lib/catalog/public-recharge-channels";
import { refreshPublicCategories } from "@/lib/catalog/public-category-snapshot";
import {
  resolveCheckoutFeeSummary,
  resolveCheckoutPurchaseAvailability,
} from "@/lib/checkout/stock-button-state.mjs";
import {
  classifyCheckoutOrderResponse,
  classifyRetainedCheckoutOrder,
  createCheckoutSubmissionGuard,
  evaluateCheckoutBalance,
  formatCnyFromCents,
  getBalanceSubmissionBlockReason,
  parseAccountAssetsBalance,
  parseRetainedCheckoutOrder,
} from "@/lib/checkout/balance-flow.mjs";
import {
  createCheckoutClientRequestId,
  getPriceLabel,
  isValidContactPhone,
  mapCheckoutProduct,
  ORDER_ENABLED_PAYMENT_METHODS,
  REQUIRED_AGREEMENT_TYPES,
  type AppliedCoupon,
  type BalanceLoadStatus,
  type LegalDocument,
  type PendingBalanceOrder,
  type SkuOption,
} from "@/components/checkout/checkout-helpers";
import { preloadProductDetailChunk } from "@/components/checkout/checkout-detail-registry";

export type ProductReadStatus = "loading" | "ready" | "not_found" | "read_failed";

export type UseCheckoutStateOptions = {
  /** 显式传入商品标识（id 或 slug），优先于 URL searchParams，供 `/products/[id]` 复用 */
  productId?: string;
  /** 服务端 SSR 预取的商品行，避免首屏回退到 loading */
  initialProduct?: PublicProductRow | null;
  /** 服务端 SSR 预取的公开 SKU 列表，确保首帧库存/价格/可买状态与客户端一致 */
  initialSkus?: PublicProductSkuRow[];
  /** 服务端 SSR 预取的分类列表，供面包屑即时渲染 */
  initialCategories?: PublicCategory[];
  /** 若提供自定义页面路径（例如 `/products/${slug}`），余额不足去充值回跳将保留在此路径 */
  checkoutPath?: string;
};

function mergeSkuMetadata(
  parentMeta: Record<string, unknown> | null | undefined,
  skuMeta: Record<string, unknown> | null | undefined
): Record<string, unknown> | null {
  const parent =
    parentMeta && typeof parentMeta === "object" && !Array.isArray(parentMeta)
      ? parentMeta
      : null;
  const child =
    skuMeta && typeof skuMeta === "object" && !Array.isArray(skuMeta)
      ? skuMeta
      : null;
  if (!parent && !child) return null;
  const merged: Record<string, unknown> = { ...(parent ?? {}) };
  if (child) {
    for (const [key, value] of Object.entries(child)) {
      if (value !== undefined && value !== null && value !== "") {
        merged[key] = value;
      }
    }
  }
  return Object.keys(merged).length > 0 ? merged : null;
}

export type CheckoutFieldErrors = {
  email?: string;
  museInviteCode?: string;
  customerName?: string;
  customerPhone?: string;
  shippingAddress?: string;
  agreement?: string;
};

function matchesProductIdentifier(row: PublicProductRow | null | undefined, identifier: string): boolean {
  if (!row || !identifier) return false;
  const normalizedPid = identifier.toLowerCase();
  const rowPublicSlug = toPublicProductSlug(row.slug);
  const identifierPublicSlug = toPublicProductSlug(identifier);
  return (
    row.id === identifier ||
    row.slug === identifier ||
    encodeURIComponent(row.slug) === identifier ||
    (Boolean(rowPublicSlug) && rowPublicSlug.toLowerCase() === identifierPublicSlug.toLowerCase()) ||
    (normalizedPid === "sim-001" && row.slug === "giffgaff-sim-blank") ||
    (normalizedPid === "sim-002" && row.slug === "giffgaff-sim-5gbp") ||
    (normalizedPid === "sim-003" && row.slug === "giffgaff-sim-active-15gbp")
  );
}

export function useCheckoutState(options?: UseCheckoutStateOptions) {
  const modalCtx = useCheckoutModal();
  const isModal = Boolean(modalCtx?.isModal);
  const { isMobile, previewWidth } = useMobileStorefront();
  const [mobileOrderDrawerOpen, setMobileOrderDrawerOpen] = useState(false);
  const [portalMounted, setPortalMounted] = useState(false);
  const searchParams = useSearchParams();
  const router = useRouter();
  const { settings } = usePublicSettings();
  const productId =
    options?.productId !== undefined
      ? options.productId
      : isModal
        ? (modalCtx?.productId ?? "")
        : (searchParams.get("p") || searchParams.get("product") || "");
  const requestedSkuId = isModal ? "" : (searchParams.get("sku") ?? "");
  const initialProduct = options?.initialProduct ?? null;
  const rawInitialSkus = options?.initialSkus;
  const initialSkus = useMemo(
    () => (Array.isArray(rawInitialSkus) ? rawInitialSkus : []),
    [rawInitialSkus]
  );
  const hasMatchedInitialProduct = matchesProductIdentifier(initialProduct, productId);
  const hasReadyInitialCatalog =
    hasMatchedInitialProduct && (!initialProduct?.has_skus || initialSkus.length > 0);

  useEffect(() => {
    setPortalMounted(true);
  }, []);

  useEffect(() => {
    setMobileOrderDrawerOpen(false);
  }, [productId]);

  const [email, setEmail] = useState("");
  const [museInviteCode, setMuseInviteCode] = useState("");
  const [museInviteCodeTouched, setMuseInviteCodeTouched] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [shippingRegion, setShippingRegion] = useState("");
  const [shippingAddress, setShippingAddress] = useState("");
  const [customerNote, setCustomerNote] = useState("");
  const [quantity, setQuantity] = useState(() => {
    const rawQty = Number(searchParams.get("qty") || searchParams.get("quantity") || 1);
    return Number.isFinite(rawQty) && rawQty >= 1 ? Math.floor(rawQty) : 1;
  });
  const [quantityDraft, setQuantityDraft] = useState(() => {
    const rawQty = Number(searchParams.get("qty") || searchParams.get("quantity") || 1);
    return String(Number.isFinite(rawQty) && rawQty >= 1 ? Math.floor(rawQty) : 1);
  });
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodCode>("alipay");
  const [hasSelectedPaymentMethod, setHasSelectedPaymentMethod] = useState(true);
  const userPickedPaymentRef = useRef(false);
  const [balanceShortfallNotice, setBalanceShortfallNotice] = useState(false);
  const [paymentChannels, setPaymentChannels] = useState<PaymentChannel[]>(() => peekPublicRechargeChannels() ?? []);
  const [paymentDropdownOpen, setPaymentDropdownOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<CheckoutFieldErrors>({});
  const clearFieldError = useCallback((field: keyof CheckoutFieldErrors) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }, []);
  const focusFirstFieldError = useCallback((errors: CheckoutFieldErrors) => {
    if (typeof document === "undefined") return;
    const order: Array<{ key: keyof CheckoutFieldErrors; selector: string }> = [
      { key: "email", selector: "#checkout-email-input" },
      { key: "museInviteCode", selector: '[data-testid="muse-invite-code-field"] input, [data-testid="muse-invite-code-field"]' },
      { key: "customerName", selector: "#checkout-customer-name" },
      { key: "customerPhone", selector: "#checkout-customer-phone" },
      { key: "shippingAddress", selector: "#checkout-shipping-address" },
      { key: "agreement", selector: "#checkout-agreement-confirmation" },
    ];
    for (const item of order) {
      if (!errors[item.key]) continue;
      const el = document.querySelector<HTMLElement>(item.selector);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        if (typeof el.focus === "function") {
          window.setTimeout(() => el.focus({ preventScroll: true }), 80);
        }
        break;
      }
    }
  }, []);
  const [couponCode, setCouponCode] = useState(() => (searchParams.get("coupon") || "").trim().toUpperCase());
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(null);
  const couponGeneration = useRef(0);
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState("");
  const [termsOpen, setTermsOpen] = useState(false);
  const [bitrefillBulkDialogOpen, setBitrefillBulkDialogOpen] = useState(false);
  const [legalDocuments, setLegalDocuments] = useState<LegalDocument[]>([]);
  const [legalLoading, setLegalLoading] = useState(true);
  const [legalError, setLegalError] = useState("");
  const { user: authUser, authReady: publicAuthReady, balance: publicAuthBalance } = usePublicAuthProfile();
  const [selectedSkuId, setSelectedSkuId] = useState("");
  const [productRow, setProductRow] = useState<PublicProductRow | null>(() =>
    hasMatchedInitialProduct ? initialProduct : null
  );
  const [productSkus, setProductSkus] = useState<PublicProductSkuRow[]>(() =>
    hasMatchedInitialProduct ? initialSkus : []
  );
  const [availableAddons, setAvailableAddons] = useState<PublicProductValueAddedService[]>([]);
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>(() => {
    if (isModal) return [];
    const raw = (searchParams.get("addons") || "").trim();
    if (!raw) return [];
    return Array.from(new Set(raw.split(",").map((s) => s.trim()).filter(Boolean)));
  });
  const retainedAddonIdsRef = useRef<string[] | null>(null);
  const autoValidatedCouponKeyRef = useRef("");
  const lastValidatedOrderRef = useRef<{ productId: string; skuId: string; quantity: number; orderAmount: number; code: string } | null>(null);
  const prevCouponProductIdRef = useRef(productId);
  const pendingBalanceOrderRef = useRef<PendingBalanceOrder | null>(null);
  const appliedCouponRef = useRef<AppliedCoupon | null>(null);
  const [skuError, setSkuError] = useState("");
  const [categories, setCategories] = useState<PublicCategory[]>(() => options?.initialCategories ?? []);
  const [productLoading, setProductLoading] = useState(() => !hasReadyInitialCatalog);
  const [productReadStatus, setProductReadStatus] = useState<ProductReadStatus>(() =>
    hasMatchedInitialProduct ? "ready" : "loading"
  );
  const [productReloadNonce, setProductReloadNonce] = useState(0);
  const [detailReady, setDetailReady] = useState(() => hasReadyInitialCatalog);
  const productRowRef = useRef<PublicProductRow | null>(productRow);
  productRowRef.current = productRow;
  const productSkusRef = useRef<PublicProductSkuRow[]>(productSkus);
  productSkusRef.current = productSkus;
  const reloadProduct = useCallback(() => {
    setProductReloadNonce((n) => n + 1);
  }, []);
  const [storedReturnTo, setStoredReturnTo] = useState<string | null>(null);
  const [submitLoading, setSubmitLoading] = useState(false);
  const [error, setError] = useState("");
  const [balanceStatus, setBalanceStatus] = useState<BalanceLoadStatus>("loading");
  const [availableBalance, setAvailableBalance] = useState<number | null>(null);
  const availableBalanceRef = useRef<number | null>(null);
  availableBalanceRef.current = availableBalance;
  const publicAuthBalanceRef = useRef<number>(publicAuthBalance);
  publicAuthBalanceRef.current = publicAuthBalance;
  const authUserId = authUser?.id ?? null;
  const isGuestSession = isGuestAuthUser(authUser);
  const isGuestUser = !authUser || isGuestSession;
  const authUserEmail = !isGuestSession
    ? (authUser?.email ?? null)
    : (typeof authUser?.user_metadata?.contact_email === "string"
        ? authUser.user_metadata.contact_email
        : null);
  const [balanceError, setBalanceError] = useState("");
  const [balanceRequiresLogin, setBalanceRequiresLogin] = useState(false);
  const [pendingBalanceOrder, setPendingBalanceOrder] = useState<PendingBalanceOrder | null>(null);
  pendingBalanceOrderRef.current = pendingBalanceOrder;
  appliedCouponRef.current = appliedCoupon;
  const [balanceDialogOpen, setBalanceDialogOpen] = useState(false);
  const [amountLimitDialogOpen, setAmountLimitDialogOpen] = useState(false);
  const [paymentLimitProfile, setPaymentLimitProfile] = useState<ClientPaymentLimitProfile | null>(null);
  const [riskDialogState, setRiskDialogState] = useState<CheckoutRiskDialogState | null>(null);
  const [guestTurnstileEnabled, setGuestTurnstileEnabled] = useState(false);
  const [guestTurnstileSiteKey, setGuestTurnstileSiteKey] = useState("");
  const [guestTurnstileToken, setGuestTurnstileToken] = useState("");
  const [guestTurnstileResetSignal, setGuestTurnstileResetSignal] = useState(0);
  const needsGuestTurnstile =
    publicAuthReady &&
    !authUserId &&
    paymentMethod !== "balance" &&
    guestTurnstileEnabled &&
    Boolean(guestTurnstileSiteKey);

  useEffect(() => {
    if (!publicAuthReady) return;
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
  }, [publicAuthReady, authUserId]);

  useEffect(() => {
    if (!publicAuthReady || authUserId) return;
    let active = true;
    void fetch("/api/auth/turnstile", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: { turnstileEnabled?: boolean; turnstileSiteKey?: string } | null) => {
        if (!active || !payload) return;
        setGuestTurnstileEnabled(Boolean(payload.turnstileEnabled));
        setGuestTurnstileSiteKey(String(payload.turnstileSiteKey ?? ""));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [publicAuthReady, authUserId]);
  const prevProductIdRef = useRef(productId);
  const paymentDropdownRef = useRef<HTMLDivElement | null>(null);
  const clientRequestIdRef = useRef("");
  const lastConfigFingerprintRef = useRef("");
  const balanceRequestVersionRef = useRef(0);
  const lastBalanceFetchAtRef = useRef(0);
  const navigatingOutRef = useRef(false);
  const submissionGuardRef = useRef(createCheckoutSubmissionGuard());

  useEffect(() => {
    if (prevProductIdRef.current === productId) return;
    prevProductIdRef.current = productId;
    setSelectedSkuId(requestedSkuId || "");
    setConfirmed(false);
    setQuantity(1);
    setQuantityDraft("1");
    setMuseInviteCode("");
    setMuseInviteCodeTouched(false);
    setCustomerNote("");
    setCouponCode("");
    setAppliedCoupon(null);
    setCouponError("");
    setCouponLoading(false);
    couponGeneration.current += 1;
    userPickedPaymentRef.current = false;
    setGuestTurnstileToken("");
    setGuestTurnstileResetSignal((v) => v + 1);
    lastConfigFingerprintRef.current = "";
  }, [productId, requestedSkuId]);

  const checkoutSessionKey = useMemo(
    () => `jianlian:checkout-balance:${productId || "unknown"}`,
    [productId]
  );

  useEffect(() => {
    setStoredReturnTo(safeProductReturnTo(safeSessionStorageGet("checkout_return_to")));
    const cached = peekPublicProductPreview(productId);
    if (cached) setProductRow((current) => current ?? cached);
  }, [productId]);

  useEffect(() => {
    const onPageShow = () => {
      if (navigatingOutRef.current) {
        navigatingOutRef.current = false;
        submissionGuardRef.current.finish();
        setSubmitLoading(false);
      }
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  const loadAccountBalance = useCallback(async (force = false) => {
    if (publicAuthReady && (!authUserId || isGuestSession)) {
      setAvailableBalance(null);
      setBalanceStatus("error");
      setBalanceRequiresLogin(true);
      setBalanceError("余额支付需先登录；游客可直接选支付宝/微信/USDT下单");
      return;
    }
    const now = Date.now();
    if (!force && now - lastBalanceFetchAtRef.current < 15_000 && availableBalanceRef.current !== null) {
      return;
    }
    lastBalanceFetchAtRef.current = now;
    const requestVersion = balanceRequestVersionRef.current + 1;
    balanceRequestVersionRef.current = requestVersion;
    if (availableBalanceRef.current === null) {
      setBalanceStatus("loading");
    }
    setBalanceError("");
    setBalanceRequiresLogin(false);

    try {
      const response = await fetchWithTimeout("/api/account/assets?lite=1", { cache: "no-store" });
      const payload = await response.json().catch(() => null) as unknown;
      if (requestVersion !== balanceRequestVersionRef.current) return;
      if (!response.ok) {
        setAvailableBalance(null);
        setBalanceStatus("error");
        setBalanceRequiresLogin(response.status === 401);
        setBalanceError(response.status === 401 ? "请先登录后查看账户余额" : "账户余额读取失败，请重新加载");
        return;
      }

      const parsed = parseAccountAssetsBalance(payload);
      const profileEmail =
        payload && typeof payload === "object" && "profile" in payload && payload.profile && typeof payload.profile === "object" && "email" in payload.profile
          ? String((payload.profile as { email?: unknown }).email ?? "").trim()
          : "";
      if (profileEmail) {
        setEmail((current) => current.trim() ? current : profileEmail);
      }
      if (parsed.kind !== "ready") {
        setAvailableBalance(null);
        setBalanceStatus("error");
        setBalanceError("账户余额暂时无法确认，请重新加载");
        return;
      }
      setAvailableBalance(parsed.balance);
      setBalanceStatus("ready");
    } catch {
      if (requestVersion !== balanceRequestVersionRef.current) return;
      setAvailableBalance(null);
      setBalanceStatus("error");
      setBalanceRequiresLogin(false);
      setBalanceError("账户余额读取失败，请重新加载");
    }
  }, [authUserId, isGuestSession, publicAuthReady]);

  useEffect(() => {
    if (!paymentDropdownOpen) return;

    function handlePointerDown(event: MouseEvent) {
      const target = event.target;
      if (target instanceof Node && !paymentDropdownRef.current?.contains(target)) {
        setPaymentDropdownOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setPaymentDropdownOpen(false);
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [paymentDropdownOpen]);

  useEffect(() => {
    let active = true;
    clientRequestIdRef.current = createCheckoutClientRequestId();
    setPendingBalanceOrder(null);
    try {
      const raw = safeSessionStorageGet(checkoutSessionKey);
      const stored = raw ? parseRetainedCheckoutOrder(JSON.parse(raw)) : null;
      if (!stored) return;
      clientRequestIdRef.current = stored.requestId;
      setPendingBalanceOrder(stored);
      pendingBalanceOrderRef.current = stored;
      if (stored.skuId) setSelectedSkuId(stored.skuId);
      if (stored.customerEmail) setEmail(stored.customerEmail);
      if (typeof stored.quantity === "number" && Number.isSafeInteger(stored.quantity) && stored.quantity >= 1) {
        setQuantity(stored.quantity);
        setQuantityDraft(String(stored.quantity));
      }
      if (stored.couponCode) setCouponCode(stored.couponCode);
      if (stored.appliedCoupon) {
        setAppliedCoupon(stored.appliedCoupon);
        appliedCouponRef.current = stored.appliedCoupon;
      }
      if (Array.isArray(stored.addonIds) && stored.addonIds.length > 0) {
        retainedAddonIdsRef.current = stored.addonIds;
        setSelectedAddonIds(stored.addonIds);
      }
      setPaymentMethod("balance");

      void (async () => {
        try {
          const response = await fetchWithTimeout(`/api/orders/${encodeURIComponent(stored.orderNo)}`, { cache: "no-store" });
          const payload = await response.json().catch(() => null) as unknown;
          if (!active || !response.ok) return;
          const retained = classifyRetainedCheckoutOrder(payload, stored.orderNo);
          if (retained.kind === "terminal") {
            safeSessionStorageRemove(checkoutSessionKey);
            setPendingBalanceOrder(null);
            clientRequestIdRef.current = createCheckoutClientRequestId();
            return;
          }
          if (retained.kind !== "payable") return;
          const restoredOrder = { ...stored, customerEmail: retained.customerEmail ?? stored.customerEmail };
          if (restoredOrder.customerEmail) setEmail(restoredOrder.customerEmail);
          setPendingBalanceOrder(restoredOrder);
          safeSessionStorageSet(checkoutSessionKey, JSON.stringify(restoredOrder));
        } catch {
          // Keep the retained order locked to its original request identity. A failed
          // read must not create a replacement order or overwrite its contact data.
        }
      })();
    } catch {
      safeSessionStorageRemove(checkoutSessionKey);
    }

    return () => {
      active = false;
    };
  }, [checkoutSessionKey]);

  useEffect(() => {
    if (!publicAuthReady) return;
    if (authUserEmail) {
      setEmail((current) => (current.trim() ? current : authUserEmail));
    }
    if (!authUserId || isGuestSession) {
      setAvailableBalance(null);
      setBalanceStatus("error");
      setBalanceRequiresLogin(true);
      setBalanceError("余额支付需先登录；游客可直接选支付宝/微信/USDT下单");
      return;
    }
    if (Number.isFinite(publicAuthBalanceRef.current)) {
      setAvailableBalance((prev) => (prev === null ? publicAuthBalanceRef.current : prev));
      setBalanceStatus("ready");
    }
    void loadAccountBalance(true);
    const refreshBalanceOnFocus = () => void loadAccountBalance(false);
    const refreshBalanceForce = () => void loadAccountBalance(true);
    window.addEventListener("focus", refreshBalanceOnFocus);
    window.addEventListener(ACCOUNT_BALANCE_UPDATED_EVENT, refreshBalanceForce);
    return () => {
      window.removeEventListener("focus", refreshBalanceOnFocus);
      window.removeEventListener(ACCOUNT_BALANCE_UPDATED_EVENT, refreshBalanceForce);
      balanceRequestVersionRef.current += 1;
    };
  }, [authUserEmail, authUserId, isGuestSession, loadAccountBalance, publicAuthReady]);

  useEffect(() => {
    let active = true;

    async function loadProduct() {
      const cachedPreview = peekPublicProductPreview(productId) || peekPublicProductPreviewFromStorage(productId);
      const hasHydratedProduct = matchesProductIdentifier(productRowRef.current, productId);
      const hasHydratedSkus =
        hasHydratedProduct &&
        (!productRowRef.current?.has_skus || productSkusRef.current.length > 0);
      if (!hasHydratedSkus) {
        setDetailReady(false);
        setProductLoading(true);
      }
      if (!hasHydratedProduct) {
        setProductReadStatus("loading");
      }
      setError("");
      setSkuError("");
      if (cachedPreview) {
        setProductRow((current) => (matchesProductIdentifier(current, productId) ? current : cachedPreview));
      }
      if (!hasHydratedProduct) {
        setProductSkus([]);
        setAvailableAddons([]);
        if (!retainedAddonIdsRef.current) {
          setSelectedAddonIds([]);
        }
      }

      try {
        if (!productId.trim()) {
          setProductRow(null);
          setProductSkus([]);
          setAvailableAddons([]);
          setSelectedAddonIds([]);
          setProductReadStatus("read_failed");
          setError("缺少商品参数，请返回商品列表重新选择。");
          return;
        }

        const categoriesRead = refreshPublicCategories().catch(() => []);
        const detail = await getPublicProductDetail(productId);
        if (!active) return;
        if (!detail?.product) {
          setProductRow(null);
          setProductSkus([]);
          setAvailableAddons([]);
          setSelectedAddonIds([]);
          setProductReadStatus("not_found");
          void categoriesRead.then((cats) => {
            if (active && cats.length > 0) setCategories(cats);
          });
          return;
        }
        // 同步预加载对应详情子组件 chunk，避免弹窗先显示一次再二次闪出内联加载框
        await Promise.race([
          preloadProductDetailChunk(mapCheckoutProduct(detail.product)),
          new Promise<void>((resolve) => window.setTimeout(resolve, 1200)),
        ]);
        if (!active) return;
        const loadedAddons = Array.isArray(detail.valueAddedServices) ? detail.valueAddedServices : [];
        setProductRow(detail.product);
        setProductSkus(detail.skus ?? []);
        setAvailableAddons(loadedAddons);
        setSelectedAddonIds((current) => {
          const validIds = new Set(loadedAddons.map((service) => service.id));
          const candidate = retainedAddonIdsRef.current ?? current;
          retainedAddonIdsRef.current = null;
          return candidate.filter((id) => validIds.has(id));
        });
        setSkuError(detail.sku_error ?? "");
        setSelectedSkuId((current) => requestedSkuId || current);
        setProductReadStatus("ready");
        // Breadcrumb enrichment cannot hold the validated product/form hostage.
        void categoriesRead.then((fetchedCategories) => {
          if (!active) return;
          if (fetchedCategories.length > 0) {
            setCategories(fetchedCategories);
          }
          if (!detail.product.category_id) return;
          const path: string[] = [];
          const visited = new Set<string>();
          let category = fetchedCategories.find((item) => item.id === detail.product.category_id);
          while (category && !visited.has(category.id)) {
            visited.add(category.id);
            path.unshift(category.slug);
            category = fetchedCategories.find((item) => item.id === category?.parent_id);
          }
          if (path.length) {
            setProductRow((current) => {
              if (!current || current.id !== detail.product.id) return current;
              if (current.metadata?.category_slug === path[0] && current.metadata?.category_path === path.join("/")) {
                return current;
              }
              return { ...current, metadata: { ...current.metadata, category_slug: path[0], category_path: path.join("/") } };
            });
          }
        });
      } catch (loadError) {
        if (!active) return;
        setError(getErrorText(loadError, "商品读取失败，请返回商品列表重试"));
        if (!hasHydratedProduct) {
          setProductRow(null);
          setProductSkus([]);
          setProductReadStatus("read_failed");
        }
      } finally {
        if (active) {
          setProductLoading(false);
          setDetailReady(true);
        }
      }
    }

    loadProduct();

    return () => {
      active = false;
    };
  }, [productId, requestedSkuId, productReloadNonce]);

  useEffect(() => {
    let active = true;
    async function loadLegalDocuments() {
      setLegalLoading(true);
      setLegalError("");
      try {
        const docs = await fetchCurrentLegalDocuments();
        if (!active) return;
        setLegalDocuments(docs as LegalDocument[]);
      } catch (loadError) {
        if (!active) return;
        setLegalError(getErrorText(loadError, "协议读取失败，请稍后重试"));
        setLegalDocuments([]);
      } finally {
        if (active) setLegalLoading(false);
      }
    }
    void loadLegalDocuments();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const load = () => void loadPublicRechargeChannels()
      .then((channels) => { if (active) setPaymentChannels(channels); })
      .catch(() => { if (active) setPaymentChannels([]); });
    const revalidate = () => { if (document.visibilityState === "visible") load(); };
    load();
    window.addEventListener("focus", revalidate);
    document.addEventListener("visibilitychange", revalidate);
    return () => {
      active = false;
      window.removeEventListener("focus", revalidate);
      document.removeEventListener("visibilitychange", revalidate);
    };
  }, []);

  const product = useMemo(
    () => (matchesProductIdentifier(productRow, productId) && productRow ? mapCheckoutProduct(productRow) : null),
    [productRow, productId]
  );

  useEffect(() => {
    if (typeof document === "undefined" || !product?.name) return;
    const nextTitle = `${product.name} | Jianlian Shop`;
    if (isModal) {
      return pushModalDocumentTitle(nextTitle);
    }
    setRouteDocumentTitle(nextTitle);
  }, [isModal, product?.name]);

  const databaseSkuOptions: SkuOption[] = productSkus.map((sku) => ({
    id: sku.id,
    code: sku.sku_code,
    label: sku.sku_title || sku.sku_code || sku.id,
    rmb: Number(sku.price ?? productRow?.price ?? 0),
    stock: Number(sku.stock ?? 0),
    status: sku.status,
    isDatabaseSku: true,
    isPreorder: isPreorderDeliveryMode(
      sku.delivery_type || productRow?.delivery_type,
      sku.metadata ?? productRow?.metadata
    ),
  }));
  const skuOptions = product
    ? mergeCheckoutSkuOptions(
        databaseSkuOptions,
        [],
        { productHasSkus: productRow?.has_skus === true },
      )
    : [];
  const selectedSku =
    findCheckoutSkuOption(skuOptions, selectedSkuId) ??
    skuOptions.find(
      (sku) =>
        sku.status === "active" &&
        (Number(sku.stock ?? 0) > 0 || sku.isPreorder) &&
        productRow?.slug &&
        String(sku.code ?? "").trim().toLowerCase() === productRow.slug.trim().toLowerCase()
    ) ??
    skuOptions.find((sku) => sku.status === "active" && (Number(sku.stock ?? 0) > 0 || sku.isPreorder)) ??
    skuOptions[0];
  const hasSku = skuOptions.length > 0;
  const selectedDatabaseSkuId = selectedSku?.isDatabaseSku ? selectedSku.id : null;
  const viewedProduct = useRef("");
  useEffect(() => {
    if (productRow?.id && viewedProduct.current !== productRow.id) {
      viewedProduct.current = productRow.id;
      track("detail", productRow.id, selectedDatabaseSkuId);
    }
  }, [productRow?.id, selectedDatabaseSkuId]);
  const effectiveStock = selectedSku?.isCompatibilityPlaceholder
    ? 0
    : selectedSku?.isDatabaseSku
      ? Number(selectedSku.stock ?? 0)
      : Number(product?.stock ?? 0);

  const selectedDatabaseSkuRow = selectedDatabaseSkuId
    ? productSkus.find((sku) => sku.id === selectedDatabaseSkuId) ?? null
    : productSkus[0] ?? null;
  const effectiveMetadata = useMemo(
    () =>
      mergeSkuMetadata(
        productRow?.metadata ?? product?.metadata,
        selectedDatabaseSkuRow?.metadata as Record<string, unknown> | null | undefined
      ),
    [product?.metadata, productRow?.metadata, selectedDatabaseSkuRow?.metadata]
  );
  const rawEffectiveDeliveryType = String(
    selectedDatabaseSkuRow?.delivery_type || productRow?.delivery_type || ""
  ).trim().toLowerCase();
  const isPreorderItem = isPreorderDeliveryMode(
    rawEffectiveDeliveryType,
    effectiveMetadata
  );

  const isMuseBoostOrder = isMuseInviteBoostProduct(product);
  const rawMaxOrderLimit = Number(
    (selectedDatabaseSkuRow?.metadata as Record<string, unknown> | null | undefined)?.max_order_quantity ??
      (productRow?.metadata as Record<string, unknown> | null | undefined)?.max_order_quantity ??
      (product?.metadata as Record<string, unknown> | null | undefined)?.max_order_quantity ??
      0
  );
  const isBitrefillOrder =
    !isMuseBoostOrder &&
    (isBitrefillMetadata(
      selectedDatabaseSkuRow?.metadata as Record<string, unknown> | null | undefined,
      product?.slug ?? productRow?.slug
    ) ||
      isBitrefillMetadata(
        productRow?.metadata as Record<string, unknown> | null | undefined,
        product?.slug ?? productRow?.slug
      ) ||
      isBitrefillMetadata(
        product?.metadata as Record<string, unknown> | null | undefined,
        product?.slug ?? productRow?.slug
      ) ||
      (Number.isInteger(rawMaxOrderLimit) && rawMaxOrderLimit === BITREFILL_MAX_ORDER_QUANTITY));
  const productQuantityCap = isMuseBoostOrder
    ? 30
    : isBitrefillOrder
      ? BITREFILL_MAX_ORDER_QUANTITY
      : Number.isInteger(rawMaxOrderLimit) && rawMaxOrderLimit > 0
        ? rawMaxOrderLimit
        : 999;
  const maxOrderQuantity = Math.max(
    1,
    Math.min(
      isPreorderItem ? Math.max(effectiveStock, 99) : Math.max(effectiveStock || 1, 1),
      productQuantityCap
    )
  );

  useEffect(() => {
    setQuantity((current) => {
      const clamped = Math.max(1, Math.min(maxOrderQuantity, current));
      setQuantityDraft(String(clamped));
      return clamped;
    });
  }, [maxOrderQuantity]);

  const applyQuantityChange = useCallback(
    (nextVal: number, notifyCap = false) => {
      const safeInt = Number.isFinite(nextVal) ? Math.floor(nextVal) : 1;
      if (notifyCap && isMuseBoostOrder && safeInt > 30) {
        toast.warning("Muse 自动助力单笔上限 30 件\n已自动调整为 30 件");
      } else if (notifyCap && isBitrefillOrder && safeInt > BITREFILL_MAX_ORDER_QUANTITY) {
        setBitrefillBulkDialogOpen(true);
      } else if (notifyCap && safeInt > maxOrderQuantity) {
        toast.warning(`当前最多可购买 ${maxOrderQuantity} 件`);
      }
      const clamped = Math.max(1, Math.min(maxOrderQuantity, safeInt));
      setQuantity(clamped);
      setQuantityDraft(String(clamped));
    },
    [isBitrefillOrder, isMuseBoostOrder, maxOrderQuantity]
  );
  const requiredAgreementDocs = REQUIRED_AGREEMENT_TYPES.map((type) => legalDocuments.find((doc) => doc.document_type === type));
  const agreementsReady = requiredAgreementDocs.every(Boolean);
  const agreementPayload = requiredAgreementDocs.filter(Boolean).map((doc) => ({ document_type: doc!.document_type, document_version_id: doc!.id, content_hash: doc!.content_hash }));
  const isExplicitNonShippingDelivery = ["automatic", "manual", "card", "account", "digital"].includes(rawEffectiveDeliveryType);
  const isExplicitShippingDelivery =
    !isExplicitNonShippingDelivery &&
    (["shipping", "physical"].includes(rawEffectiveDeliveryType) ||
      ["shipping", "physical"].includes(String(productRow?.delivery_type ?? "").trim().toLowerCase()));
  const isAutomaticDelivery = rawEffectiveDeliveryType === "automatic";
  const isSimProduct = Boolean(
    !isExplicitNonShippingDelivery &&
    (
      (product?.category && ["sim-cards", "sim", "phone-cards"].includes(String(product.category))) ||
      (product?.slug &&
        !product.slug.includes("virtual") &&
        !product.slug.includes("gift") &&
        !product.slug.includes("topup") &&
        (product.slug.includes("sim") || product.slug.includes("mobile") || product.slug.includes("giffgaff") || product.slug.includes("lucky2") || product.slug.includes("t-mobile") || product.slug.includes("one-nz") || product.slug.includes("haha") || product.slug.includes("european"))) ||
      (product?.name && (product.name.toLowerCase().includes("sim") || product.name.toLowerCase().includes("mobile")))
    )
  );
  const isShippingProduct = isExplicitShippingDelivery || (!isExplicitNonShippingDelivery && isSimProduct);
  const effectiveDeliveryLabel = getPublicDeliveryLabel(
    rawEffectiveDeliveryType,
    effectiveMetadata
  );
  const effectiveStockDisplay = getPublicStockDisplay(effectiveStock, {
    deliveryType: rawEffectiveDeliveryType,
    metadata: effectiveMetadata,
  });
  const displayProduct = useMemo(
    (): Product | null =>
      product
        ? {
            ...product,
            deliveryLabel: effectiveDeliveryLabel,
            stock: effectiveStock,
            stockLabel: effectiveStockDisplay.label,
            stockStatus:
              effectiveStockDisplay.code === "out"
                ? "out-of-stock"
                : effectiveStockDisplay.code === "tight"
                  ? "low-stock"
                  : "in-stock",
          }
        : null,
    [product, effectiveDeliveryLabel, effectiveStock, effectiveStockDisplay]
  );
  const selectedPaymentChannel = paymentChannels.find((channel) =>
    getPaymentMethodOption(paymentMethod)?.channelCodes.includes(channel.code)) ?? null;
  const selectedPaymentUnavailable = !ORDER_ENABLED_PAYMENT_METHODS.has(paymentMethod)
    || (paymentMethod !== "balance" && selectedPaymentChannel?.enabled !== true);
  const purchaseAvailability = resolveCheckoutPurchaseAvailability({
    productLoading,
    product,
    productRow,
    hasSku,
    skuCount: skuOptions.length,
    selectedSku,
    isPreorderItem,
    effectiveStock,
    skuError,
  });
  const isPurchasable = purchaseAvailability.isPurchasable;
  const unavailableMessage =
    purchaseAvailability.state === "out_of_stock"
      ? "该商品已售罄"
      : purchaseAvailability.state === "inactive"
        ? "该商品目前不可购买"
        : purchaseAvailability.state === "sku_unavailable"
          ? "商品规格加载异常，请刷新重试"
          : "";
  const unitPrice = product ? (hasSku ? selectedSku?.rmb ?? product.price : product.price) : 0;
  const addonsDisabledByQuantity = quantity > 1;
  useEffect(() => {
    if (quantity > 1) {
      setSelectedAddonIds((current) => (current.length > 0 ? [] : current));
    }
  }, [quantity]);
  const selectedAddons = useMemo(
    () =>
      addonsDisabledByQuantity
        ? []
        : availableAddons.filter((service) => selectedAddonIds.includes(service.id)),
    [addonsDisabledByQuantity, availableAddons, selectedAddonIds]
  );
  const pricingSummary = useMemo(
    () =>
      computeOrderAmountsWithAddons({
        unitPrice,
        quantity,
        discountAmount: appliedCoupon ? appliedCoupon.appliedDiscount : 0,
        addonUnitPrices: selectedAddons.map((service) => service.price),
      }),
    [appliedCoupon, quantity, selectedAddons, unitPrice]
  );
  const orderAmount = pricingSummary.subtotal;
  const addonAmount = pricingSummary.addonAmount;
  const effectiveOrderAmount = pricingSummary.totalAmount;
  const paymentMaximum = selectedPaymentChannel?.maximumAmount;
  const effectiveFiatSingleLimitCny = paymentLimitProfile?.singleLimitCny ?? ONLINE_CNY_MAXIMUM;
  const paymentOverLimit = isOnlineFiatChannel(paymentMethod)
    ? isOnlineCnyOverLimit(effectiveOrderAmount, effectiveFiatSingleLimitCny)
    : selectedPaymentChannel?.currency === "CNY"
      && typeof paymentMaximum === "number"
      && Number.isFinite(paymentMaximum)
      && effectiveOrderAmount > paymentMaximum;
  const priceLabel = product ? getPriceLabel(product, selectedSku) : "";
  const balanceSummary = useMemo(
    () => evaluateCheckoutBalance(effectiveOrderAmount, availableBalance),
    [availableBalance, effectiveOrderAmount]
  );

  const pickDefaultThirdPartyMethod = useCallback((): PaymentMethodCode => {
    const preference: PaymentMethodCode[] = ["wechat_pay", "alipay", "usdt_bep20", "usdt_trc20"];
    for (const code of preference) {
      if (!ORDER_ENABLED_PAYMENT_METHODS.has(code)) continue;
      const option = getPaymentMethodOption(code);
      if (option && paymentChannels.some((ch) => option.channelCodes.includes(ch.code) && ch.enabled)) {
        return code;
      }
    }
    return "alipay";
  }, [paymentChannels]);

  useEffect(() => {
    if (userPickedPaymentRef.current || pendingBalanceOrder) return;
    if (!publicAuthReady) return;

    if (isGuestUser) {
      const nextThirdParty = pickDefaultThirdPartyMethod();
      setPaymentMethod(nextThirdParty);
      setHasSelectedPaymentMethod(true);
      setBalanceShortfallNotice(false);
      return;
    }

    if (balanceStatus === "ready" && balanceSummary.kind === "ready") {
      if (balanceSummary.sufficient) {
        setPaymentMethod("balance");
        setHasSelectedPaymentMethod(true);
        setBalanceShortfallNotice(false);
      } else {
        const nextThirdParty = pickDefaultThirdPartyMethod();
        setPaymentMethod(nextThirdParty);
        setHasSelectedPaymentMethod(true);
        setBalanceShortfallNotice(true);
      }
    }
  }, [
    balanceStatus,
    balanceSummary,
    isGuestUser,
    pendingBalanceOrder,
    pickDefaultThirdPartyMethod,
    publicAuthReady,
  ]);

  useEffect(() => {
    if (prevCouponProductIdRef.current !== productId) {
      prevCouponProductIdRef.current = productId;
      autoValidatedCouponKeyRef.current = "";
      lastValidatedOrderRef.current = null;
      if (!pendingBalanceOrderRef.current) {
        couponGeneration.current += 1;
        setCouponLoading(false);
        setAppliedCoupon(null);
        setCouponError("");
        const urlCoupon = (searchParams.get("coupon") || "").trim().toUpperCase();
        setCouponCode(urlCoupon);
      }
    }
  }, [productId, searchParams]);

  // URL ?coupon= auto-validation once per product load when product pricing is ready
  useEffect(() => {
    if (pendingBalanceOrder || productReadStatus !== "ready" || orderAmount <= 0) return;
    const urlCoupon = (searchParams.get("coupon") || "").trim().toUpperCase();
    if (!urlCoupon) return;
    if (appliedCouponRef.current?.code === urlCoupon) return;
    const autoKey = `${productId}:${urlCoupon}`;
    if (autoValidatedCouponKeyRef.current === autoKey) return;
    if (couponCode.trim().toUpperCase() !== urlCoupon) return;
    const currentSkuKey = selectedSku?.id ?? "";
    autoValidatedCouponKeyRef.current = autoKey;
    const generation = ++couponGeneration.current;
    setCouponLoading(true);
    setCouponError("");
    void (async () => {
      try {
        const response = await fetchWithTimeout("/api/coupons/validate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: urlCoupon, orderAmount }),
        });
        const payload = (await response.json().catch(() => null)) as {
          valid?: boolean;
          error?: string;
          coupon?: { code: string; name: string; appliedDiscount: number; finalAmount: number };
        } | null;
        if (generation !== couponGeneration.current) return;
        if (!response.ok || !payload?.valid || !payload.coupon) {
          setAppliedCoupon(null);
          setCouponError(payload?.error || "URL 预填优惠券不可用");
          return;
        }
        setCouponCode(payload.coupon.code);
        setAppliedCoupon(payload.coupon);
        setCouponError("");
        lastValidatedOrderRef.current = {
          productId,
          skuId: currentSkuKey,
          quantity,
          orderAmount,
          code: payload.coupon.code,
        };
      } catch {
        if (generation !== couponGeneration.current) return;
        setAppliedCoupon(null);
        setCouponError("优惠券自动核验失败，请点击「使用」重试");
      } finally {
        if (generation === couponGeneration.current) setCouponLoading(false);
      }
    })();
  }, [couponCode, orderAmount, pendingBalanceOrder, productId, productReadStatus, quantity, searchParams, selectedSku?.id]);

  // Re-validate applied coupon when SKU/quantity/orderAmount changes on the same product
  useEffect(() => {
    if (pendingBalanceOrder || productReadStatus !== "ready" || orderAmount <= 0) return;
    const activeApplied = appliedCouponRef.current;
    if (!activeApplied) return;
    const currentSkuKey = selectedSku?.id ?? "";
    const prev = lastValidatedOrderRef.current;
    if (
      prev &&
      prev.productId === productId &&
      prev.skuId === currentSkuKey &&
      prev.quantity === quantity &&
      prev.orderAmount === orderAmount &&
      prev.code === activeApplied.code
    ) {
      return;
    }
    const generation = ++couponGeneration.current;
    setCouponLoading(true);
    setCouponError("");
    void (async () => {
      try {
        const response = await fetchWithTimeout("/api/coupons/validate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: activeApplied.code, orderAmount }),
        });
        const payload = (await response.json().catch(() => null)) as {
          valid?: boolean;
          error?: string;
          coupon?: { code: string; name: string; appliedDiscount: number; finalAmount: number };
        } | null;
        if (generation !== couponGeneration.current) return;
        if (!response.ok || !payload?.valid || !payload.coupon) {
          const reason = payload?.error || "不满足当前商品或数量条件";
          setAppliedCoupon(null);
          setCouponError(`商品或数量变动后优惠券 ${activeApplied.code} 已失效：${reason}`);
          toast.warning(`优惠券 ${activeApplied.code} 已失效：${reason}`);
          return;
        }
        setAppliedCoupon(payload.coupon);
        setCouponError("");
        lastValidatedOrderRef.current = {
          productId,
          skuId: currentSkuKey,
          quantity,
          orderAmount,
          code: payload.coupon.code,
        };
      } catch {
        if (generation !== couponGeneration.current) return;
        setAppliedCoupon(null);
        setCouponError("商品或数量变动后优惠券重新核验失败，请点击「使用」重试");
        toast.warning("优惠券重新核验失败，请重新点击使用");
      } finally {
        if (generation === couponGeneration.current) setCouponLoading(false);
      }
    })();
  }, [orderAmount, pendingBalanceOrder, productId, productReadStatus, quantity, selectedSku?.id]);

  const handleApplyCoupon = async () => {
    const trimmed = couponCode.trim().toUpperCase();
    if (!trimmed) {
      setCouponError("请输入优惠券码");
      return;
    }
    if (orderAmount <= 0) return;
    const generation = ++couponGeneration.current;
    setCouponLoading(true);
    setCouponError("");
    try {
      const response = await fetchWithTimeout("/api/coupons/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: trimmed, orderAmount }),
      });
      const payload = (await response.json().catch(() => null)) as {
        valid?: boolean;
        error?: string;
        coupon?: { code: string; name: string; appliedDiscount: number; finalAmount: number };
      } | null;
      if (generation !== couponGeneration.current) return;
      if (!response.ok || !payload?.valid || !payload.coupon) {
        setAppliedCoupon(null);
        setCouponError(payload?.error || "优惠券不可用");
        return;
      }
      setCouponCode(payload.coupon.code);
      setAppliedCoupon(payload.coupon);
      setCouponError("");
      lastValidatedOrderRef.current = {
        productId,
        skuId: selectedSku?.id ?? "",
        quantity,
        orderAmount,
        code: payload.coupon.code,
      };
      toast.success(`已使用优惠券，立减 ¥${payload.coupon.appliedDiscount.toFixed(2)}`);
    } catch {
      if (generation !== couponGeneration.current) return;
      setAppliedCoupon(null);
      setCouponError("优惠券校验失败，请稍后重试");
    } finally {
      if (generation === couponGeneration.current) setCouponLoading(false);
    }
  };
  const balanceSubmissionBlockReason = hasSelectedPaymentMethod
    ? getBalanceSubmissionBlockReason({
        paymentMethod,
        balanceStatus,
        balanceSummary,
      })
    : null;
  const orderConfigurationLocked = productLoading || submitLoading || Boolean(pendingBalanceOrder);
  const toggleAddon = useCallback(
    (serviceId: string, checked: boolean) => {
      if (orderConfigurationLocked || quantity > 1) return;
      setSelectedAddonIds((current) => {
        if (checked) {
          return current.includes(serviceId) ? current : [...current, serviceId];
        }
        return current.filter((id) => id !== serviceId);
      });
    },
    [orderConfigurationLocked, quantity]
  );
  const checkoutFeeSummary = useMemo(
    () =>
      resolveCheckoutFeeSummary({
        paymentMethod,
        principal: effectiveOrderAmount,
      }),
    [effectiveOrderAmount, paymentMethod]
  );
  const submitButtonLabel = submitLoading
    ? "正在提交订单..."
    : pendingBalanceOrder
      ? "继续支付原订单"
      : !isPurchasable
        ? purchaseAvailability.buttonLabel
        : !hasSelectedPaymentMethod
          ? "提交订单"
          : selectedPaymentUnavailable
            ? "该支付方式暂未开放"
            : paymentOverLimit
              ? `超单笔上限 ¥${effectiveFiatSingleLimitCny}`
              : balanceSubmissionBlockReason === "BALANCE_INSUFFICIENT"
                ? "余额不足"
                : balanceSubmissionBlockReason === "BALANCE_LOADING"
                  ? "正在核对余额..."
                  : balanceSubmissionBlockReason
                    ? "余额未确认"
                    : "提交订单";
  const submitButtonDisabled =
    productLoading ||
    submitLoading ||
    couponLoading ||
    (!pendingBalanceOrder && purchaseAvailability.buttonDisabled) ||
    (!pendingBalanceOrder && selectedPaymentUnavailable) ||
    (Boolean(balanceSubmissionBlockReason) && balanceSubmissionBlockReason !== "BALANCE_INSUFFICIENT");
  const amountLabel = useMemo(() => {
    if (!product) return "";
    return `¥${effectiveOrderAmount.toFixed(2)}`;
  }, [effectiveOrderAmount, product]);
  const submitAmountLabel = useMemo(() => {
    if (!product) return "";
    if (checkoutFeeSummary) {
      return `¥${checkoutFeeSummary.cashierTotalEstimate}`;
    }
    return `¥${effectiveOrderAmount.toFixed(2)}`;
  }, [checkoutFeeSummary, effectiveOrderAmount, product]);
  const checkoutPath = options?.checkoutPath;
  const currentCheckoutUrl = useMemo(() => {
    const params = new URLSearchParams();
    if (!checkoutPath) {
      params.set("product", productId);
      const originalReturnTo = isModal ? (modalCtx?.returnTo ?? null) : searchParams.get("returnTo");
      if (originalReturnTo) params.set("returnTo", originalReturnTo);
    }
    if (selectedSku?.id) params.set("sku", selectedSku.id);
    if (quantity > 1) params.set("qty", String(quantity));
    const activeCoupon = appliedCoupon?.code || couponCode.trim().toUpperCase();
    if (activeCoupon) params.set("coupon", activeCoupon);
    if (quantity === 1 && selectedAddonIds.length > 0) params.set("addons", selectedAddonIds.join(","));
    const qs = params.toString();
    if (checkoutPath) {
      return qs ? `${checkoutPath}?${qs}` : checkoutPath;
    }
    return `/checkout?${qs}`;
  }, [appliedCoupon?.code, checkoutPath, couponCode, isModal, modalCtx?.returnTo, productId, quantity, searchParams, selectedAddonIds, selectedSku?.id]);
  const rechargeReturnTo = useMemo(() => {
    const shortfallAmount =
      balanceSummary.kind === "ready" && balanceSummary.shortfallCents > 0
        ? formatCnyFromCents(balanceSummary.shortfallCents)
        : effectiveOrderAmount > 0
          ? effectiveOrderAmount.toFixed(2)
          : "";
    return `/products/account-recharge?returnTo=${encodeURIComponent(currentCheckoutUrl)}${
      shortfallAmount ? `&amount=${encodeURIComponent(shortfallAmount)}` : ""
    }`;
  }, [balanceSummary, currentCheckoutUrl, effectiveOrderAmount]);

  const modalBackdropLocked = submitLoading || Boolean(pendingBalanceOrder);
  useEffect(() => {
    if (!isModal || !modalCtx?.onLockBackdropChange) return;
    modalCtx.onLockBackdropChange(modalBackdropLocked);
  }, [isModal, modalBackdropLocked, modalCtx]);

  const handleSelectPaymentMethod = (nextMethod: PaymentMethodCode) => {
    userPickedPaymentRef.current = true;
    setHasSelectedPaymentMethod(true);
    setPaymentMethod(nextMethod);
    if (nextMethod === "balance") {
      void loadAccountBalance(false);
    }
    if (pendingBalanceOrder && nextMethod !== "balance") {
      window.sessionStorage.removeItem(checkoutSessionKey);
      setPendingBalanceOrder(null);
      clientRequestIdRef.current = createCheckoutClientRequestId();
    }
  };

  const handleSubmit = async () => {
    if (productLoading) return;
    if (!productRow || !product || submitLoading || submissionGuardRef.current.isActive()) return;

    if (couponLoading) return;
    if (!pendingBalanceOrder && couponCode.trim() && !appliedCoupon) {
      setCouponError("已自动为您核验优惠码，请确认折扣后再次点击提交");
      void handleApplyCoupon();
      return;
    }
    track("buy", productRow.id, selectedDatabaseSkuId);
    if (hasSku && !selectedSku) {
      toast.warning("请选择 SKU");
      return;
    }

    if (!isPurchasable) {
      toast.error("该商品暂无库存");
      return;
    }

    if (!hasSelectedPaymentMethod && !pendingBalanceOrder) {
      toast.warning("请先选择支付方式");
      setPaymentDropdownOpen(true);
      return;
    }

    if (legalLoading || legalError || !agreementsReady) {
      toast.error(legalError || "协议版本未准备好，请刷新后重试");
      return;
    }

    const nextFieldErrors: CheckoutFieldErrors = {};
    const requiresMuseInviteCode = isMuseInviteBoostProduct(product);
    const cleanedMuseCode = museInviteCode.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();

    if (!email.trim()) {
      nextFieldErrors.email = "请填写联系邮箱（用于接收订单与卡密）";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nextFieldErrors.email = "请输入有效的邮箱地址（如 name@example.com）";
    }
    if (requiresMuseInviteCode && cleanedMuseCode.length !== 6) {
      setMuseInviteCodeTouched(true);
      nextFieldErrors.museInviteCode = "请填写完整的 6 位 Muse 邀请码";
    }
    if (isShippingProduct) {
      if (!customerName.trim()) nextFieldErrors.customerName = "请填写收件人姓名";
      if (!customerPhone.trim()) {
        nextFieldErrors.customerPhone = "请填写联系电话";
      } else if (!isValidContactPhone(customerPhone)) {
        nextFieldErrors.customerPhone = "请输入有效的联系电话";
      }
      if (!shippingRegion.trim() || !shippingAddress.trim()) {
        nextFieldErrors.shippingAddress = "请完整填写省市区和详细收货地址";
      }
    }
    if (!confirmed) {
      nextFieldErrors.agreement = "请先阅读并勾选同意上方订单协议";
    }

    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      const firstMessage =
        nextFieldErrors.email ||
        nextFieldErrors.museInviteCode ||
        nextFieldErrors.customerName ||
        nextFieldErrors.customerPhone ||
        nextFieldErrors.shippingAddress ||
        nextFieldErrors.agreement;
      if (firstMessage) toast.warning(firstMessage);
      focusFirstFieldError(nextFieldErrors);
      return;
    }
    setFieldErrors({});

    if (selectedPaymentUnavailable) {
      toast.warning("该支付方式暂未开放，请切换其他可用支付方式。");
      setPaymentDropdownOpen(true);
      return;
    }

    if (isOnlineFiatChannel(paymentMethod) && paymentLimitProfile?.blockFiatOrder) {
      setRiskDialogState({
        kind: "fiat_blocked",
        title: "当前账号暂不支持法币在线支付",
        message: "当前账号已开启微信 / 支付宝风控保护，暂无法使用在线法币支付。请联系客服核验处理，或切换余额 / USDT 支付。",
        code: "ACCOUNT_FIAT_ORDER_BLOCKED",
        limitCny: effectiveFiatSingleLimitCny,
        tierLabel: paymentLimitProfile.tierLabel,
        nextTierHint: paymentLimitProfile.nextTierHint,
        isNewAccountRisk: paymentLimitProfile.newAccountRestricted,
      });
      setAmountLimitDialogOpen(true);
      return;
    }

    if (paymentOverLimit) {
      const isNewRestricted = Boolean(paymentLimitProfile?.newAccountRestricted);
      setRiskDialogState({
        kind: isNewRestricted ? "new_account_risk" : "limit_exceeded",
        title: isNewRestricted
          ? `触发新账号风控保护（单笔上限 ¥${effectiveFiatSingleLimitCny}）`
          : `单笔支付金额超过 ¥${effectiveFiatSingleLimitCny}`,
        message: isNewRestricted
          ? `当前为新账号保护期，微信 / 支付宝单笔支付上限为 ¥${effectiveFiatSingleLimitCny}（不含手续费）。如需立即购买大额商品，请联系客服解除新账号风控，或切换余额 / USDT 支付（无上限）。`
          : `当前账号单笔法币支付上限为 ¥${effectiveFiatSingleLimitCny}（不含手续费）。请拆单支付、联系客服申请提额，或切换余额 / USDT 支付（无上限）。`,
        code: "ONLINE_PAYMENT_LIMIT_EXCEEDED",
        limitCny: effectiveFiatSingleLimitCny,
        tierLabel: paymentLimitProfile?.tierLabel ?? null,
        nextTierHint: paymentLimitProfile?.nextTierHint ?? null,
        isNewAccountRisk: isNewRestricted,
      });
      setAmountLimitDialogOpen(true);
      return;
    }

    if (balanceSubmissionBlockReason) {
      if (balanceSubmissionBlockReason === "BALANCE_INSUFFICIENT" && balanceSummary.kind === "ready") {
        setBalanceDialogOpen(true);
      } else if (balanceSubmissionBlockReason === "BALANCE_LOADING") {
        toast.info("正在读取账户余额，请稍候");
      } else {
        toast.error(balanceError || "账户余额暂时无法确认，请重新加载");
      }
      return;
    }

    if (requiresMuseInviteCode && quantity > 30) {
      applyQuantityChange(30, true);
      return;
    }

    if (isGuestUser && paymentMethod === "balance") {
      toast.warning("余额支付需先登录\n游客可直接选择支付宝 / 微信支付 / USDT 下单");
      return;
    }

    if (needsGuestTurnstile && !guestTurnstileToken) {
      toast.warning("请先完成下方 Cloudflare 安全验证后再提交订单");
      return;
    }

    if (!submissionGuardRef.current.tryStart()) return;
    setSubmitLoading(true);

    const resetGuestTurnstileToken = () => {
      if (needsGuestTurnstile || guestTurnstileToken) {
        setGuestTurnstileToken("");
        setGuestTurnstileResetSignal((v) => v + 1);
      }
    };

    try {
      if (!authUserId && paymentMethod !== "balance") {
        const guestRes = await fetchWithTimeout("/api/auth/guest-session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: email.trim(),
            turnstileToken: guestTurnstileToken || undefined,
          }),
        });
        const guestPayload = (await guestRes.json().catch(() => null)) as { error?: string } | null;
        if (!guestRes.ok) {
          resetGuestTurnstileToken();
          throw new Error(guestPayload?.error || "游客下单通道初始化失败，请稍后重试或登录购买");
        }
      }
      const activeCouponCode = appliedCoupon?.code ?? "";
      const activeAddonIds = quantity === 1 ? selectedAddons.map((s) => s.id) : [];
      const addonFingerprint = activeAddonIds.slice().sort().join(",");
      const configFingerprint = `${productRow.id}:${selectedDatabaseSkuId ?? ""}:${quantity}:${paymentMethod}:${activeCouponCode}:${addonFingerprint}`;
      if (!pendingBalanceOrder && lastConfigFingerprintRef.current && lastConfigFingerprintRef.current !== configFingerprint) {
        clientRequestIdRef.current = createCheckoutClientRequestId();
      }
      lastConfigFingerprintRef.current = configFingerprint;
      if (!clientRequestIdRef.current) {
        clientRequestIdRef.current = createSafeUuid();
      }
      safeSessionStorageSet(
        checkoutSessionKey,
        JSON.stringify({
          requestId: clientRequestIdRef.current,
          orderNo: pendingBalanceOrder?.orderNo ?? null,
          customerEmail: (pendingBalanceOrder?.customerEmail ?? email.trim()) || null,
          skuId: pendingBalanceOrder?.skuId ?? selectedDatabaseSkuId,
          quantity: pendingBalanceOrder?.quantity ?? quantity,
          couponCode: pendingBalanceOrder?.couponCode ?? (activeCouponCode || couponCode.trim().toUpperCase() || null),
          appliedCoupon: pendingBalanceOrder?.appliedCoupon ?? appliedCoupon,
          addonIds: pendingBalanceOrder?.addonIds ?? activeAddonIds,
        })
      );

      const response = await fetchWithTimeout("/api/orders", {
        method: "POST",
        headers: {
          ...attributionHeaders(),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          product_id: productRow.id,
          quantity,
          sku_id: selectedDatabaseSkuId,
          payment_method: paymentMethod,
          ...(activeCouponCode ? { coupon_code: activeCouponCode } : {}),
          ...(activeAddonIds.length > 0 ? { addon_ids: activeAddonIds } : {}),
          client_request_id: clientRequestIdRef.current,
          customer_email: email,
          customer_name: customerName,
          ...(isShippingProduct ? { customer_phone: customerPhone.trim() } : {}),
          shipping_address: isShippingProduct
            ? {
                recipient: customerName.trim(),
                phone: customerPhone.trim(),
                region: shippingRegion.trim(),
                address: shippingAddress.trim(),
              }
            : null,
          agreement_version_ids: agreementPayload,
          agreements: agreementPayload,
          customer_note: [
            skuOptions.length > 1 && selectedSku ? `SKU：${selectedSku.label}` : "",
            requiresMuseInviteCode ? `Muse 邀请码：${cleanedMuseCode}` : "",
            isShippingProduct
              ? `收货地址：${shippingRegion.trim() === shippingAddress.trim() ? shippingAddress.trim() : `${shippingRegion.trim()} ${shippingAddress.trim()}`.trim()}`
              : "",
            customerNote,
          ]
            .filter(Boolean)
            .join("\n"),
        }),
      });

      const result = (await response.json().catch(() => null)) as
        | {
            order?: { order_no?: string; payment_status?: string; status?: string };
            order_no?: string | null;
            error?: string;
            code?: string;
            request_id?: string;
            warning_code?: string;
            riskBlocked?: boolean;
            contactSupport?: boolean;
            isNewAccountRisk?: boolean;
            limitCny?: number | null;
            tierCode?: string | null;
            tierLabel?: string | null;
            nextTierHint?: string | null;
            paymentSession?: { paymentType?: string; paymentUrl?: string; submitForm?: PaymentSubmitForm };
          }
        | null;

      const orderNo = result?.order?.order_no ?? result?.order_no ?? null;
      const responseClassification = classifyCheckoutOrderResponse(response.status, result);
      if (responseClassification.kind === "existing_order_payment_error") track("payment_error", productRow.id, selectedDatabaseSkuId);

      if (!response.ok) {
        resetGuestTurnstileToken();
        const message = result?.error ?? "订单创建失败，请稍后重试";
        if (response.status === 401) {
          navigatingOutRef.current = true;
          router.push(`/login?redirect=${encodeURIComponent(currentCheckoutUrl)}`);
          return;
        }
        const riskBlockCodes = new Set([
          "ORDER_RISK_BLOCKED",
          "PAYMENT_RISK_BLOCKED",
          "ACCOUNT_FIAT_ORDER_BLOCKED",
          "ONLINE_PAYMENT_LIMIT_EXCEEDED",
          "LIUHAOYI_AMOUNT_LIMIT_EXCEEDED",
          "PROVIDER_AMOUNT_OR_CHANNEL_UNSUPPORTED",
        ]);
        if (!orderNo && (result?.riskBlocked || (result?.code && riskBlockCodes.has(result.code)))) {
          const isNewRisk = Boolean(result?.isNewAccountRisk ?? paymentLimitProfile?.newAccountRestricted);
          const resolvedLimit =
            typeof result?.limitCny === "number" && Number.isFinite(result.limitCny)
              ? result.limitCny
              : effectiveFiatSingleLimitCny;
          const isLimitCode =
            result?.code === "ONLINE_PAYMENT_LIMIT_EXCEEDED" ||
            result?.code === "LIUHAOYI_AMOUNT_LIMIT_EXCEEDED" ||
            result?.code === "PROVIDER_AMOUNT_OR_CHANNEL_UNSUPPORTED";
          const isFiatBlocked = result?.code === "ACCOUNT_FIAT_ORDER_BLOCKED";
          setRiskDialogState({
            kind: isFiatBlocked
              ? "fiat_blocked"
              : isNewRisk
                ? "new_account_risk"
                : isLimitCode
                  ? "limit_exceeded"
                  : "risk_blocked",
            title: isFiatBlocked
              ? "当前账号暂不支持法币在线支付"
              : isNewRisk
                ? "触发新账号风控保护"
                : isLimitCode
                  ? `单笔支付金额超过 ¥${resolvedLimit}`
                  : "已触发本站安全风控保护",
            message,
            code: result?.code ?? null,
            limitCny: resolvedLimit,
            tierLabel: result?.tierLabel ?? paymentLimitProfile?.tierLabel ?? null,
            nextTierHint: result?.nextTierHint ?? paymentLimitProfile?.nextTierHint ?? null,
            isNewAccountRisk: isNewRisk,
          });
          setAmountLimitDialogOpen(true);
          return;
        }
        if (responseClassification.kind === "balance_insufficient_existing_order") {
          const requestId = responseClassification.requestId ?? clientRequestIdRef.current;
          const existingOrder: PendingBalanceOrder = {
            orderNo: responseClassification.orderNo,
            requestId,
            customerEmail: email.trim() || null,
            skuId: selectedDatabaseSkuId,
            quantity,
            couponCode: activeCouponCode || couponCode.trim().toUpperCase() || null,
            appliedCoupon,
            addonIds: activeAddonIds,
          };
          clientRequestIdRef.current = requestId;
          setPendingBalanceOrder(existingOrder);
          setPaymentDropdownOpen(false);
          setPaymentMethod("balance");
          safeSessionStorageSet(checkoutSessionKey, JSON.stringify(existingOrder));
          setBalanceDialogOpen(true);
          void loadAccountBalance(true);
          return;
        }
        if (responseClassification.kind === "existing_order_payment_error" && paymentMethod === "balance") {
          const requestId = responseClassification.requestId ?? clientRequestIdRef.current;
          const existingOrder: PendingBalanceOrder = {
            orderNo: responseClassification.orderNo,
            requestId,
            customerEmail: email.trim() || null,
            skuId: selectedDatabaseSkuId,
            quantity,
            couponCode: activeCouponCode || couponCode.trim().toUpperCase() || null,
            appliedCoupon,
            addonIds: activeAddonIds,
          };
          clientRequestIdRef.current = requestId;
          setPendingBalanceOrder(existingOrder);
          setPaymentDropdownOpen(false);
          setPaymentMethod("balance");
          safeSessionStorageSet(checkoutSessionKey, JSON.stringify(existingOrder));
          toast.error(formatPromptMessageLines(message));
          return;
        }
        // Once the API confirms an order number, the idempotent order exists.
        // Continue with that order instead of inviting a second submission.
        if (orderNo) {
          navigatingOutRef.current = true;
          router.push(`/payment?order=${encodeURIComponent(orderNo)}`);
          safeSessionStorageRemove(checkoutSessionKey);
          setPendingBalanceOrder(null);
          return;
        }
        throw new Error(message);
      }

      if (!orderNo) throw new Error("订单创建失败，请稍后重试");

      safeSessionStorageRemove(checkoutSessionKey);
      setPendingBalanceOrder(null);
      navigatingOutRef.current = true;
      if (
        paymentMethod === "balance" &&
        (result?.order?.payment_status === "paid" ||
          ["paid", "processing", "delivered", "completed"].includes(String(result?.order?.status ?? "")))
      ) {
        notifyAccountBalanceUpdated();
        router.push(`/order-success?order_no=${encodeURIComponent(orderNo)}`);
        return;
      }
      if (result?.paymentSession?.submitForm
        && submitPaymentForm(result.paymentSession.submitForm)) return;
      if (
        result?.paymentSession?.paymentType === "redirect"
        && result.paymentSession.paymentUrl
      ) {
        window.location.assign(result.paymentSession.paymentUrl);
        return;
      }
      router.push(`/payment?order=${encodeURIComponent(orderNo)}`);
    } catch (submitError) {
      navigatingOutRef.current = false;
      resetGuestTurnstileToken();
      const submitMessage =
        submitError instanceof Error && submitError.message.trim()
          ? submitError.message.trim()
          : getErrorText(submitError, "订单创建失败，请稍后重试");
      toast.error(formatPromptMessageLines(submitMessage));
    } finally {
      if (!navigatingOutRef.current) {
        submissionGuardRef.current.finish();
        setSubmitLoading(false);
      }
    }
  };

  return {
    modalCtx,
    isModal,
    isMobile,
    previewWidth,
    mobileOrderDrawerOpen,
    setMobileOrderDrawerOpen,
    portalMounted,
    searchParams,
    router,
    settings,
    email,
    setEmail,
    museInviteCode,
    setMuseInviteCode,
    museInviteCodeTouched,
    setMuseInviteCodeTouched,
    customerName,
    setCustomerName,
    customerPhone,
    setCustomerPhone,
    shippingRegion,
    setShippingRegion,
    shippingAddress,
    setShippingAddress,
    customerNote,
    setCustomerNote,
    quantity,
    setQuantity,
    quantityDraft,
    setQuantityDraft,
    paymentMethod,
    setPaymentMethod,
    balanceShortfallNotice,
    paymentChannels,
    paymentDropdownOpen,
    setPaymentDropdownOpen,
    paymentDropdownRef,
    confirmed,
    setConfirmed,
    fieldErrors,
    clearFieldError,
    couponCode,
    setCouponCode,
    appliedCoupon,
    setAppliedCoupon,
    couponLoading,
    couponError,
    setCouponError,
    termsOpen,
    setTermsOpen,
    legalDocuments,
    legalLoading,
    legalError,
    setSelectedSkuId: (id: string) => {
      if (productRow) track("sku", productRow.id, id);
      setSelectedSkuId(id);
    },
    productRow,
    productSkus,
    selectedDatabaseSkuRow,
    skuError,
    categories,
    productLoading,
    productReadStatus,
    reloadProduct,
    detailReady,
    storedReturnTo,
    submitLoading,
    error,
    balanceStatus,
    availableBalance,
    isGuestUser,
    balanceError,
    balanceRequiresLogin,
    pendingBalanceOrder,
    balanceDialogOpen,
    setBalanceDialogOpen,
    amountLimitDialogOpen,
    setAmountLimitDialogOpen,
    bitrefillBulkDialogOpen,
    setBitrefillBulkDialogOpen,
    paymentLimitProfile,
    paymentOverLimit,
    effectiveFiatSingleLimitCny,
    riskDialogState,
    setRiskDialogState,
    guestTurnstileSiteKey,
    guestTurnstileToken,
    setGuestTurnstileToken,
    guestTurnstileResetSignal,
    setGuestTurnstileResetSignal,
    needsGuestTurnstile,
    loadAccountBalance,
    product,
    skuOptions,
    selectedSku,
    hasSku,
    isPreorderItem,
    purchaseAvailability,
    isPurchasable,
    effectiveStock,
    rawEffectiveDeliveryType,
    unitPrice,
    isMuseBoostOrder,
    isBitrefillOrder,
    maxOrderQuantity,
    applyQuantityChange,
    isAutomaticDelivery,
    isShippingProduct,
    displayProduct,
    selectedPaymentChannel,
    selectedPaymentUnavailable,
    unavailableMessage,
    orderAmount,
    addonAmount,
    effectiveOrderAmount,
    availableAddons,
    selectedAddonIds,
    selectedAddons,
    addonsDisabledByQuantity,
    toggleAddon,
    priceLabel,
    balanceSummary,
    handleApplyCoupon,
    balanceSubmissionBlockReason,
    orderConfigurationLocked,
    checkoutFeeSummary,
    submitButtonLabel,
    submitButtonDisabled,
    amountLabel,
    submitAmountLabel,
    currentCheckoutUrl,
    rechargeReturnTo,
    handleSelectPaymentMethod,
    handleSubmit,
  };
}

export type CheckoutState = ReturnType<typeof useCheckoutState>;
