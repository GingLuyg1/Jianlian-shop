"use client";

import { Suspense, type CSSProperties, type ReactNode, type RefObject, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useIsomorphicLayoutEffect } from "@/hooks/use-isomorphic-layout-effect";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  formatStorefrontProductName,
  resolveProductCardDescription,
} from "@/lib/products/sim-brand-presentation";
import {
  prewarmSimCarrierIcons,
  prewarmStorefrontCategoryIcons,
} from "@/lib/catalog/storefront-icon-preloader";
import { checkoutHref } from "@/lib/products/checkout-navigation";
import { prioritizeSimEsimSubcategories } from "@/lib/catalog/subcategory-order.mjs";
import { toPublicProductSlug } from "@/lib/products/public-slug.mjs";
import { getPublicStockDisplay } from "@/lib/products/delivery-and-stock";
import { sanitizePublicProductCopy } from "@/lib/products/public-copy-sanitizer";
import {
  ArrowUpDown,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  CreditCard,
  Gift,
  KeyRound,
  LayoutGrid,
  Loader2,
  MessageCircle,
  Phone,
  Search,
  Sparkles,
  Wallet,
  X,
} from "lucide-react";

import PublicLayout from "@/components/layout/PublicLayout";
import LiquidGlassCheckoutModal from "@/components/checkout/LiquidGlassCheckoutModal";
import { rememberProductCardPreview } from "@/lib/catalog/public-product-preview";
import { loadPublicRechargeChannels } from "@/lib/catalog/public-recharge-channels";
import { fetchCurrentLegalDocuments } from "@/lib/legal/client-legal-cache";
import { setRouteDocumentTitle } from "@/lib/navigation/document-title";
import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import { usePublicSettings } from "@/components/settings/SettingsProvider";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import HoverMarqueeText from "@/components/ui/HoverMarqueeText";
import RegionFlagBadge from "@/components/ui/RegionFlagBadge";
import { Input } from "@/components/ui/input";
import { MarqueePlaceholderInput } from "@/components/ui/MarqueePlaceholderInput";
import type { Product, ProductCategory } from "@/lib/types";
import { cn } from "@/lib/utils";
import { refreshPublicCategories, usePublicCategorySnapshot } from "@/lib/catalog/public-category-snapshot";
import { simRegionCode, fallbackCategoriesByPath, type StorefrontFallbackCategory } from "@/lib/catalog/storefront-category-visuals";
import { buildPublicProductCountKey, clearPublicProductCounts, forgetPublicProductCount, getPublicProductCount, getPublicProductCountForRoute, rememberPublicProductCount, retainVisiblePublicProductCounts, subscribePublicProductCounts, getPublicProductCountVersion, getServerPublicProductCountVersion } from "@/lib/catalog/public-product-count-cache";
import { forgetPublicProductPage, getPublicProductPage, peekPublicProductPage, prefetchPublicProductPage, publicProductQueryKey } from "@/lib/catalog/public-product-query-cache";
import {
  buildStorefrontBrowseCacheKey,
  getStorefrontBrowseCache,
  setStorefrontBrowseCache,
  updateStorefrontBrowseScrollTop,
} from "@/lib/catalog/storefront-browse-cache";
import { useProgressiveWheelMotion } from "@/hooks/use-progressive-wheel-motion";
import { WHEEL_CONFIG } from "@/lib/motion/progressive-wheel";
import { findVisibleStorefrontPrimaryCategory, storefrontCategoryPaths } from "@/lib/catalog/visible-storefront-category-routes";
import { clearCatalogRoutePending, consumeIntendedCatalogCategory, getCatalogRoutePending, getServerCatalogRoutePending, isRecentCatalogRouteHandoff, subscribeCatalogRoutePending } from "@/lib/motion/catalog-route-exit";
import {
  computeProductSalesCount,
  findPrimaryCategory,
  getChildCategories,
  getErrorText,
  mapPublicProductToProduct,
  normalizeText,
  type PublicCatalogConfig,
  type PublicCatalogProductRow,
  type PublicCategory,
} from "@/lib/supabase/public-catalog";
import CategoryContentBoundary from "./CategoryContentBoundary";
import SecondarySlidingIndicator from "./SecondarySlidingIndicator";
import OptionLoadingSpinner from "@/components/ui/OptionLoadingSpinner";
import selectionMotion from "@/components/ui/SelectionMotion.module.css";
import catalogMotion from "./CatalogSelectionMotion.module.css";
import {
  categoryListScrollClassName,
  categoryPanelInnerClassName,
  compactProductRowClassName,
  interactiveButtonClass,
  mallContentClassName,
  productImageFallbackSrc,
  productPanelContentClassName,
  resolveProductImageSrc,
  setProductImageFallback,
} from "./product-ui";

const iconMap = {
  bot: Bot,
  creditCard: CreditCard,
  gift: Gift,
  key: KeyRound,
  message: MessageCircle,
  phone: Phone,
  sparkles: Sparkles,
  wallet: Wallet,
};

export type SupabaseMallContentProps = PublicCatalogConfig & {
  locale?: "zh-CN" | "en";
  queryParam?: string;
  routeBasePath?: string;
  countRouteKey?: string;
  fallbackTitle: string;
  fallbackCategories: StorefrontFallbackCategory[];
  hideSales?: boolean;
  initialCategories?: PublicCategory[];
  initialProducts?: PublicCatalogProductRow[];
  initialTotal?: number;
  initialSelectedCategorySlug?: string;
  initialQueryParamValue?: string;
  defaultHeadingOverride?: string;
  filteredHeadingOverride?: string;
  defaultIntroText?: string;
  bottomSeoNode?: ReactNode;
};

type DisplayCategory = PublicCategory & {
  displayCode?: string;
  displayImage?: string;
  displayIcon?: keyof typeof iconMap;
};

type FilterState = {
  search: string;
  page: number;
  pageSize: number;
};

const CATALOG_PAGE_SIZE = 20;

export function extractProductSubcategoryLabel(product: {
  description?: string | null;
  detail?: string | null;
  metadata?: Record<string, unknown> | null;
}): string {
  const fromMeta =
    product.metadata && typeof product.metadata.subcategory === "string"
      ? product.metadata.subcategory.trim()
      : "";
  if (fromMeta) return fromMeta;
  const raw = sanitizePublicProductCopy(product.description || product.detail || "").trim();
  const match = raw.match(/^【([^】]{1,60})】/);
  return match?.[1]?.trim() ?? "";
}

function normalizeSubcategoryMatch(value: string | null | undefined): string {
  return String(value ?? "")
    .trim()
    .replace(/[｢「『]/g, "「")
    .replace(/[｣」』]/g, "」")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function getDefaultSubcategoryForCategory(_category: DisplayCategory | null | undefined): string {
  return "";
}

export function stripProductSubcategoryPrefix(text: string | null | undefined): string {
  if (!text) return "";
  return text.replace(/^【[^】]{1,60}】\s*/, "").trim();
}

function attachVisualToCategory(
  category: PublicCategory,
  visuals: StorefrontFallbackCategory[]
): DisplayCategory {
  const normalizedSlug = normalizeText(category.slug);
  const normalizedName = normalizeText(category.name);
  const fallback = visuals.find((item) => {
    const aliases = [item.slug, item.name, ...(item.aliases ?? [])].map(normalizeText);
    return aliases.some(
      (alias) => alias === normalizedSlug || normalizedName.includes(alias) || alias.includes(normalizedName)
    );
  });

  return {
    ...category,
    displayCode:
      visuals === fallbackCategoriesByPath["/products/sim-cards"] && category.parent_id
        ? simRegionCode(category.slug, category.name)
        : undefined,
    displayImage: fallback?.image,
    displayIcon: fallback?.icon,
  };
}

function matchCategoryByRouteKey(category: DisplayCategory, rawRouteKey: string) {
  const key = normalizeText(rawRouteKey);
  if (!key) return false;
  const slug = normalizeText(category.slug);
  const name = normalizeText(category.name);
  const code = category.displayCode ? normalizeText(category.displayCode) : "";
  const strippedSlug = slug.replace(/^sim-cards?-|^digital-accounts?-|^ai-membership-|^gift-cards?-/, "");
  return (
    category.slug === rawRouteKey ||
    category.id === rawRouteKey ||
    slug === key ||
    strippedSlug === key ||
    name === key ||
    code === key ||
    (key === "giffgaff" && (code === "uk" || slug.includes("uk") || name.includes("英国"))) ||
    (key === "one-nz" && (code === "nz" || slug.includes("nz") || name.includes("新西兰"))) ||
    (key === "haha-sim" && (code === "hk" || slug.includes("hk") || name.includes("香港"))) ||
    (key === "rakuten-mobile" && (code === "jp" || slug.includes("jp") || name.includes("日本")))
  );
}

function useDelayedLoading(loading: boolean, delay = 140) {
  const [phase, setPhase] = useState<"hidden" | "visible" | "leaving">("hidden");
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  useEffect(() => {
    if (loading) {
      if (phaseRef.current === "leaving") setPhase("hidden");
      const timer = window.setTimeout(() => setPhase("visible"), delay);
      return () => window.clearTimeout(timer);
    }
    if (phaseRef.current === "visible") {
      setPhase("leaving");
      const timer = window.setTimeout(() => setPhase("hidden"), 120);
      return () => window.clearTimeout(timer);
    }
    setPhase("hidden");
  }, [loading, delay]);
  return phase;
}

function CatalogSearchParamsSync({ onRouteSearchChange }: { onRouteSearchChange: (search: string) => void }) {
  const searchParams = useSearchParams();
  const routeSearch = searchParams.toString();
  useEffect(() => {
    onRouteSearchChange(routeSearch);
  }, [onRouteSearchChange, routeSearch]);
  return null;
}

export default function SupabaseMallContent(props: SupabaseMallContentProps) {
  return <SupabaseMallContentInner {...props} />;
}

function SupabaseMallContentInner({
  locale,
  fallbackCategories,
  fallbackTitle,
  primaryNames,
  primarySlugs,
  productCategory,
  queryParam = "category",
  routeBasePath,
  countRouteKey,
  hideSales = false,
  initialCategories,
  initialProducts,
  initialTotal,
  initialSelectedCategorySlug,
  initialQueryParamValue,
  defaultHeadingOverride,
  filteredHeadingOverride,
  defaultIntroText,
  bottomSeoNode,
}: SupabaseMallContentProps) {
  const pathname = usePathname();
  const isEnLocale = locale === "en" || pathname === "/en" || Boolean(pathname?.startsWith("/en/"));
  const localePrefix = isEnLocale ? "/en" : "";
  const effectiveRouteBasePath = routeBasePath || `${localePrefix}/products/${productCategory}`;
  const effectiveCountRouteKey = countRouteKey || productCategory;
  const router = useRouter();
  const pendingRoute = useSyncExternalStore(subscribeCatalogRoutePending, getCatalogRoutePending, getServerCatalogRoutePending);
  const routeTargetBase = pendingRoute?.target ? pendingRoute.target.split("?")[0] : "";
  const routePending = pendingRoute?.source === pathname && routeTargetBase !== pathname ? pendingRoute : null;
  const [clientMounted, setClientMounted] = useState(false);
  useEffect(() => {
    setClientMounted(true);
  }, []);
  const [routeSearch, setRouteSearch] = useState(() => {
    if (initialQueryParamValue) {
      const sp = new URLSearchParams();
      sp.set(queryParam, initialQueryParamValue);
      return sp.toString();
    }
    return "";
  });
  const [localParams, setLocalParams] = useState(() => {
    const initial = new URLSearchParams(routeSearch);
    if (!initial.get(queryParam) && initialQueryParamValue) {
      initial.set(queryParam, initialQueryParamValue);
    }
    const intended = consumeIntendedCatalogCategory(pathname);
    if (intended && !initial.get(intended.queryParam)) {
      initial.set(intended.queryParam, intended.slug);
    }
    return initial;
  });
  const lastRouteSearchRef = useRef(routeSearch);
  const { settings } = usePublicSettings();
  const { isMobile } = useMobileStorefront();

  useEffect(() => {
    const intended = consumeIntendedCatalogCategory(pathname);
    clearCatalogRoutePending();
    const shell = document.querySelector<HTMLElement>('[data-testid="storefront-category-layout"]');
    shell?.removeAttribute("data-route-exiting");
    if (intended) {
      const next = new URLSearchParams(window.location.search);
      if (!next.get(intended.queryParam)) {
        next.set(intended.queryParam, intended.slug);
        window.history.replaceState(window.history.state, "", `${pathname}?${next.toString()}`);
        setLocalParams(next);
      }
    }
  }, [pathname]);
  const categorySnapshot = usePublicCategorySnapshot();
  const effectiveCategoryRows = useMemo(
    () =>
      categorySnapshot.rows ??
      (initialCategories && initialCategories.length > 0 ? initialCategories : null),
    [categorySnapshot.rows, initialCategories]
  );
  useSyncExternalStore(subscribePublicProductCounts, getPublicProductCountVersion, getServerPublicProductCountVersion);
  const handedOffFromCatalog = useRef(isRecentCatalogRouteHandoff(pathname)).current;
  const initialHydrationRef = useRef<{
    selected: DisplayCategory;
    subcategory: string;
    queryKey: string;
    cachedPage: ReturnType<typeof peekPublicProductPage>;
    seededFromSsr: boolean;
    products: Product[];
    total: number;
  } | null | undefined>(undefined);

  if (initialHydrationRef.current === undefined) {
    const rows = effectiveCategoryRows;
    if (!rows) {
      initialHydrationRef.current = null;
    } else {
      const initialConfig = { primaryNames, primarySlugs, productCategory };
      const initialPrimary = findPrimaryCategory(rows, initialConfig);
      if (!initialPrimary) {
        initialHydrationRef.current = null;
      } else {
        const initialSecondary = getChildCategories(rows, initialPrimary.id).map((category) =>
          attachVisualToCategory(category, fallbackCategories)
        );
        const initialRouteKey = localParams.get(queryParam) ?? initialSelectedCategorySlug ?? "";
        const initialFilters = readFilters(localParams);
        const initialSelected =
          initialSecondary.find((category) => matchCategoryByRouteKey(category, initialRouteKey)) ??
          (initialRouteKey === initialPrimary.slug || initialRouteKey === initialPrimary.id
            ? attachVisualToCategory(initialPrimary, fallbackCategories)
            : null) ??
          initialSecondary[0] ??
          attachVisualToCategory(initialPrimary, fallbackCategories);
        const initialSubcategory = getDefaultSubcategoryForCategory(initialSelected);
        const initialPrimaryId = initialSelected.level === 1 ? initialSelected.id : initialSelected.parent_id ?? "";
        const initialSecondaryId = initialSelected.level === 2 ? initialSelected.id : "";
        const initialQueryKey = buildPublicProductCountKey(
          effectiveCountRouteKey,
          initialSelected.id,
          initialSubcategory,
          initialFilters.search,
          initialFilters.page,
          initialFilters.pageSize
        );
        const initialCached = initialPrimaryId
          ? peekPublicProductPage({
              primaryCategoryId: initialPrimaryId,
              secondaryCategoryId: initialSecondaryId,
              subcategory: initialSubcategory,
              keyword: initialFilters.search,
              page: initialFilters.page,
              pageSize: initialFilters.pageSize,
            })
          : undefined;
        const canUseSsrProducts =
          !initialCached &&
          Array.isArray(initialProducts) &&
          initialProducts.length > 0 &&
          !initialFilters.search &&
          initialFilters.page === 1 &&
          (!initialSelectedCategorySlug ||
            normalizeText(initialSelected.slug) === normalizeText(initialSelectedCategorySlug));
        initialHydrationRef.current = {
          selected: initialSelected,
          subcategory: initialSubcategory,
          queryKey: initialQueryKey,
          cachedPage: initialCached,
          seededFromSsr: canUseSsrProducts,
          products: initialCached
            ? initialCached.products.map((row) =>
                mapPublicProductToProduct(row, productCategory, row.category_path || initialSelected.name)
              )
            : canUseSsrProducts
              ? initialProducts!.map((row) =>
                  mapPublicProductToProduct(row, productCategory, row.category_path || initialSelected.name)
                )
              : [],
          total: initialCached?.total ?? (canUseSsrProducts ? (initialTotal ?? initialProducts!.length) : 0),
        };
      }
    }
  }

  const initialHydration = initialHydrationRef.current;
  const hasInitialLoadedProducts = Boolean(initialHydration?.cachedPage || initialHydration?.seededFromSsr);
  const [activeCategory, setActiveCategory] = useState<DisplayCategory | null>(() => initialHydration?.selected ?? null);
  const activeCategoryRef = useRef<DisplayCategory | null>(activeCategory);
  activeCategoryRef.current = activeCategory;
  const [selectedCategoryId, setSelectedCategoryId] = useState(() => initialHydration?.selected.id ?? "");
  const [selectedSubcategory, setSelectedSubcategory] = useState(() => initialHydration?.subcategory ?? "");
  const [loadingCategoryId, setLoadingCategoryId] = useState("");
  const [products, setProducts] = useState<Product[]>(() => initialHydration?.products ?? []);
  const [total, setTotal] = useState(() => initialHydration?.total ?? 0);
  const [loadedPage, setLoadedPage] = useState(1);
  const [totalPages, setTotalPages] = useState(() =>
    Math.max(1, Math.ceil((initialHydration?.total ?? 0) / CATALOG_PAGE_SIZE))
  );
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const [inStockOnly, setInStockOnly] = useState(false);
  const [sortMode, setSortMode] = useState<"recommended" | "sales" | "price_asc" | "price_desc">("recommended");
  const [pendingRestoreScrollTop, setPendingRestoreScrollTop] = useState<number | null>(null);
  const [draftSearch, setDraftSearch] = useState(() => localParams.get("search") ?? "");
  const [isLoadingProducts, setIsLoadingProducts] = useState(() => !hasInitialLoadedProducts);
  const [productError, setProductError] = useState("");
  const [loadedProductKey, setLoadedProductKey] = useState(() => (hasInitialLoadedProducts ? initialHydration!.queryKey : ""));
  const [loadedCategoryId, setLoadedCategoryId] = useState(() => (hasInitialLoadedProducts ? initialHydration!.selected.id : ""));
  const [countReadyKey, setCountReadyKey] = useState(() => (hasInitialLoadedProducts ? initialHydration!.queryKey : ""));
  const [retryNonce, setRetryNonce] = useState(0);
  const productListTopRef = useRef<HTMLDivElement | null>(null);
  const productRequestIdRef = useRef(0);
  const pendingSelectTokenRef = useRef(0);
  const activeFetchAbortRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      activeFetchAbortRef.current?.abort();
      activeFetchAbortRef.current = null;
    };
  }, []);
  const lastCommittedQueryRef = useRef<{ key: string; result: unknown } | null>(
    initialHydration?.cachedPage
      ? { key: initialHydration.queryKey, result: initialHydration.cachedPage }
      : null
  );

  const routeCategoryKey = localParams.get(queryParam) ?? "";
  const filters = useMemo(() => readFilters(localParams), [localParams]);
  useEffect(() => {
    if (routeSearch === lastRouteSearchRef.current) return;
    lastRouteSearchRef.current = routeSearch;
    if (typeof window !== "undefined") {
      const currentWindowParams = new URLSearchParams(window.location.search);
      const nextRouteParams = new URLSearchParams(routeSearch);
      // Preserve an in-page replaceState category selection if Next.js emits an empty late routeSearch
      if (!nextRouteParams.get(queryParam) && currentWindowParams.get(queryParam)) {
        setLocalParams(currentWindowParams);
        return;
      }
      setLocalParams(nextRouteParams);
    } else {
      setLocalParams(new URLSearchParams(routeSearch));
    }
  }, [queryParam, routeSearch]);
  useEffect(() => {
    const sync = () => setLocalParams(new URLSearchParams(window.location.search));
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  const config = useMemo(
    () => ({ primaryNames, primarySlugs, productCategory }),
    [primaryNames, primarySlugs, productCategory]
  );

  const attachFallbackVisual = useCallback(
    (category: PublicCategory, visuals = fallbackCategories): DisplayCategory =>
      attachVisualToCategory(category, visuals),
    [fallbackCategories]
  );

  // Derive the rail directly from the shared, verified category snapshot. A
  // fresh route component must not render an empty local array before its
  // effect copies rows that are already available across routes.
  const secondaryCategories = useMemo(() => {
    const rows = effectiveCategoryRows;
    if (!rows) return [];
    const primary = findPrimaryCategory(rows, config);
    return primary ? getChildCategories(rows, primary.id).map((category) => attachFallbackVisual(category)) : [];
  }, [attachFallbackVisual, effectiveCategoryRows, config]);

  const isLoadingSecondaryCategories = !effectiveCategoryRows && categorySnapshot.status !== "error";
  const activeCategoryPool = secondaryCategories;
  const hideSecondaryRail =
    !isLoadingSecondaryCategories &&
    categorySnapshot.status !== "error" &&
    !routePending &&
    secondaryCategories.length === 0;

  // Avoid firing 14+ simultaneous category prefetches on mount; hover/focus
  // intent prefetch handles instant switching without saturating bandwidth.
  const pendingSecondaryCategories = useMemo(() => {
    if (!routePending?.target || !effectiveCategoryRows) return null;
    const targetPath = routePending.target.split("?")[0];
    const normalizedTargetPath = targetPath.replace(/^\/en(?=\/|$)/, "") || "/";
    const primary = findVisibleStorefrontPrimaryCategory(normalizedTargetPath, effectiveCategoryRows);
    return primary ? getChildCategories(effectiveCategoryRows, primary.id).map((category) => attachFallbackVisual(category, fallbackCategoriesByPath[normalizedTargetPath] ?? [])) : null;
  }, [attachFallbackVisual, effectiveCategoryRows, routePending?.target]);
  // A verified route's first child is available during render, before any
  // route-commit effect or product request. Never derive this from stale UI.
  const resolvedCategory = useMemo(() => {
    if (!effectiveCategoryRows) return null;
    const primary = findPrimaryCategory(effectiveCategoryRows, config);
    if (!primary) return null;
    const routeChoice = activeCategoryPool.find((category) => matchCategoryByRouteKey(category, routeCategoryKey));
    const currentChoice = activeCategoryPool.find((category) => category.id === activeCategory?.id);
    const initialChoice =
      !routeCategoryKey && initialSelectedCategorySlug
        ? activeCategoryPool.find((category) => matchCategoryByRouteKey(category, initialSelectedCategorySlug))
        : undefined;
    return routeChoice ?? currentChoice ?? initialChoice ?? secondaryCategories[0] ?? attachFallbackVisual(primary);
  }, [activeCategory?.id, activeCategoryPool, attachFallbackVisual, effectiveCategoryRows, config, initialSelectedCategorySlug, routeCategoryKey, secondaryCategories]);

  const updateUrl = useCallback(
    (patch: Partial<FilterState> & { categorySlug?: string | null }) => {
      const params = new URLSearchParams(window.location.search);
      if (patch.categorySlug !== undefined) {
        if (patch.categorySlug) params.set(queryParam, patch.categorySlug);
        else params.delete(queryParam);
      }
      updateOptionalParam(params, "search", patch.search);
      params.delete("priceMin");
      params.delete("priceMax");
      params.delete("stock");
      params.delete("deliveryType");
      params.delete("multiSku");
      params.delete("sort");
      if (patch.page !== undefined) {
        if (patch.page > 1) params.set("page", String(patch.page));
        else params.delete("page");
      }
      params.delete("pageSize");
      // A secondary-category change is local to this page. Avoid competing RSC
      // navigations when the user selects several categories quickly.
      const qs = params.toString();
      window.history.replaceState(
        window.history.state,
        "",
        qs ? `${effectiveRouteBasePath}?${qs}` : effectiveRouteBasePath
      );
      // Next 13 does not synchronize useSearchParams after native History calls.
      // Commit filters locally as well, preserving the last-click request guard.
      setLocalParams(params);
    },
    [effectiveRouteBasePath, queryParam]
  );

  useEffect(() => {
    setDraftSearch(filters.search);
  }, [filters.search]);

  useEffect(() => {
    if (defaultHeadingOverride && (!routeCategoryKey || normalizeText(resolvedCategory?.slug ?? "") === normalizeText(initialSelectedCategorySlug ?? ""))) {
      return;
    }
    const baseTitle = fallbackTitle || primaryNames[0] || "商品分类";
    const subTitle = resolvedCategory?.name
      ? selectedSubcategory
        ? `${selectedSubcategory} · ${resolvedCategory.name} · ${baseTitle}`
        : `${resolvedCategory.name} · ${baseTitle}`
      : baseTitle;
    setRouteDocumentTitle(`${subTitle} | Jianlian Shop`);
  }, [defaultHeadingOverride, fallbackTitle, initialSelectedCategorySlug, primaryNames, resolvedCategory?.name, resolvedCategory?.slug, routeCategoryKey, selectedSubcategory]);

  useEffect(() => {
    if (productCategory === "sim-cards") {
      prewarmSimCarrierIcons();
    } else {
      prewarmStorefrontCategoryIcons();
    }
  }, [productCategory]);

  useEffect(() => {
    const rows = categorySnapshot.rows;
    if (!rows) {
      if (categorySnapshot.status === "error") {
        // Keep already-rendered SSR categories & products intact on transient
        // client refresh failure so crawlers and visitors never see a blank list.
        if (initialCategories && initialCategories.length > 0) {
          return;
        }
        clearPublicProductCounts();
        setActiveCategory(null);
        setSelectedCategoryId("");
        setProducts([]);
        setTotal(0);
        setProductError("");
        setIsLoadingProducts(false);
      }
      return;
    }
    retainVisiblePublicProductCounts(new Set(rows.map((row) => row.id)));

    const primary = findPrimaryCategory(rows, config);
    if (!primary) {
      setActiveCategory(null);
      setSelectedCategoryId("");
      setProducts([]);
      setTotal(0);
      setLoadedProductKey("");
      setLoadedCategoryId("");
      setProductError("");
      setIsLoadingProducts(false);
      return;
    }

    const selected =
      activeCategoryPool.find((category) => matchCategoryByRouteKey(category, routeCategoryKey)) ??
      (routeCategoryKey === primary.slug || routeCategoryKey === primary.id ? attachFallbackVisual(primary) : null) ??
      (!routeCategoryKey && initialSelectedCategorySlug
        ? activeCategoryPool.find((category) => matchCategoryByRouteKey(category, initialSelectedCategorySlug)) ?? null
        : null) ??
      (!routeCategoryKey && activeCategoryRef.current
        ? activeCategoryPool.find((category) => category.id === activeCategoryRef.current?.id) ?? null
        : null) ??
      secondaryCategories[0] ??
      attachFallbackVisual(primary);

    setActiveCategory((current) =>
      current?.id === selected.id &&
      current.name === selected.name &&
      current.parent_id === selected.parent_id &&
      current.level === selected.level &&
      current.slug === selected.slug
        ? current
        : selected
    );
    setSelectedCategoryId((prev) => {
      if (prev !== selected.id) {
        setSelectedSubcategory(getDefaultSubcategoryForCategory(selected));
      }
      return selected.id;
    });
  }, [activeCategoryPool, attachFallbackVisual, categorySnapshot.rows, categorySnapshot.status, config, initialCategories, initialSelectedCategorySlug, routeCategoryKey, secondaryCategories]);

  const effectiveSubcategory = useMemo(() => {
    if (selectedCategoryId && resolvedCategory?.id === selectedCategoryId) {
      return selectedSubcategory;
    }
    return selectedSubcategory || getDefaultSubcategoryForCategory(resolvedCategory);
  }, [resolvedCategory, selectedCategoryId, selectedSubcategory]);

  const productQueryKey = buildPublicProductCountKey(
    effectiveCountRouteKey,
    resolvedCategory?.id ?? "",
    effectiveSubcategory,
    `${filters.search}|${inStockOnly ? "stock1" : "stock0"}|${sortMode}`,
    1,
    filters.pageSize
  );
  const browseCacheKey = buildStorefrontBrowseCacheKey({
    routeBasePath: effectiveRouteBasePath,
    categoryId: resolvedCategory?.id ?? "",
    subcategory: effectiveSubcategory,
    keyword: filters.search,
    inStockOnly,
    sortMode,
  });
  const browseCacheKeyRef = useRef(browseCacheKey);
  browseCacheKeyRef.current = browseCacheKey;

  useEffect(() => {
    if (!resolvedCategory || loadedProductKey !== productQueryKey) return;
    const query = {
      primaryCategoryId: resolvedCategory.level === 1 ? resolvedCategory.id : resolvedCategory.parent_id ?? "",
      secondaryCategoryId: resolvedCategory.level === 2 ? resolvedCategory.id : "",
      subcategory: effectiveSubcategory,
      inStockOnly,
      sort: sortMode,
      keyword: filters.search, page: 1, pageSize: filters.pageSize,
    };
    const revalidateIfStale = () => {
      if (document.visibilityState === "visible" && !peekPublicProductPage(query)) setRetryNonce((value) => value + 1);
    };
    window.addEventListener("focus", revalidateIfStale);
    document.addEventListener("visibilitychange", revalidateIfStale);
    return () => {
      window.removeEventListener("focus", revalidateIfStale);
      document.removeEventListener("visibilitychange", revalidateIfStale);
    };
  }, [effectiveSubcategory, filters.page, filters.pageSize, filters.search, loadedProductKey, productQueryKey, resolvedCategory]);

  const resolvedCategoryId = resolvedCategory?.id ?? "";
  const resolvedCategoryLevel = resolvedCategory?.level ?? 0;
  const resolvedCategoryParentId = resolvedCategory?.parent_id ?? "";
  const resolvedCategoryName = resolvedCategory?.name ?? "";

  const [discoveredSubcategoriesByCategory, setDiscoveredSubcategoriesByCategory] = useState<
    Record<string, Array<{ name: string; slug: string; sort_order: number }>>
  >({});

  const mergeServerSubcategories = useCallback(
    (categoryId: string, serverSubcats?: string[] | null) => {
      if (!categoryId || !Array.isArray(serverSubcats) || serverSubcats.length === 0) return;
      const items = serverSubcats
        .map((raw, idx) => ({ name: String(raw ?? "").trim(), slug: String(raw ?? "").trim(), sort_order: (idx + 1) * 10 }))
        .filter((it) => Boolean(it.name));
      if (items.length === 0) return;
      setDiscoveredSubcategoriesByCategory((prev) => {
        const existing = prev[categoryId];
        if (
          existing &&
          existing.length === items.length &&
          existing.every((it, idx) => normalizeSubcategoryMatch(it.name) === normalizeSubcategoryMatch(items[idx]?.name ?? ""))
        ) {
          return prev;
        }
        return { ...prev, [categoryId]: items };
      });
    },
    []
  );

  useEffect(() => {
    if (!resolvedCategoryId) {
      setIsLoadingProducts(false);
      return;
    }

    const currentQueryKey = productQueryKey;
    const currentBrowseKey = browseCacheKey;
    let mounted = true;
    activeFetchAbortRef.current?.abort();
    const fetchController = new AbortController();
    activeFetchAbortRef.current = fetchController;
    const requestId = productRequestIdRef.current + 1;
    productRequestIdRef.current = requestId;

    async function loadProducts() {
      setProductError("");
      setIsLoadingMore(false);
      setLoadMoreError(false);
      try {
        const primaryCategoryId = resolvedCategoryLevel === 1 ? resolvedCategoryId : resolvedCategoryParentId;
        const secondaryCategoryId = resolvedCategoryLevel === 2 ? resolvedCategoryId : "";
        if (!primaryCategoryId) {
          forgetPublicProductCount(currentQueryKey);
          setProducts([]);
          setTotal(0);
          setLoadedPage(1);
          setTotalPages(1);
          return;
        }

        // 1. Check browse-memory cache first: preserves accumulated pages & scrollTop
        // when switching categories or returning from product detail pages.
        const browseHit = getStorefrontBrowseCache(currentBrowseKey);
        if (browseHit && retryNonce === 0 && browseHit.products.length > 0) {
          if (browseHit.availableSubcategories.length > 0) {
            setDiscoveredSubcategoriesByCategory((prev) =>
              prev[resolvedCategoryId] ? prev : { ...prev, [resolvedCategoryId]: browseHit.availableSubcategories }
            );
          }
          setCountReadyKey(currentQueryKey);
          setProducts(browseHit.products);
          setTotal(browseHit.total);
          setLoadedPage(browseHit.loadedPage);
          setTotalPages(browseHit.totalPages);
          setLoadedProductKey(currentQueryKey);
          setLoadedCategoryId(resolvedCategoryId);
          setIsLoadingProducts(false);
          setPendingRestoreScrollTop(browseHit.scrollTop);
          rememberPublicProductCount(currentQueryKey, `${window.location.pathname}${window.location.search}`, resolvedCategoryId, browseHit.total);
          return;
        }

        const query = {
          primaryCategoryId,
          secondaryCategoryId,
          subcategory: effectiveSubcategory,
          keyword: filters.search,
          inStockOnly,
          sort: sortMode,
          page: 1,
          pageSize: CATALOG_PAGE_SIZE,
        };
        const cachedPage = peekPublicProductPage(query);
        const cacheHit = Boolean(cachedPage);
        const hasCurrentSsrData =
          !inStockOnly &&
          sortMode === "recommended" &&
          !effectiveSubcategory &&
          loadedProductKey === currentQueryKey &&
          loadedCategoryId === resolvedCategoryId &&
          products.length > 0;

        if (cachedPage) {
          const mapped = cachedPage.products.map((row) =>
            mapPublicProductToProduct(row, productCategory, row.category_path || resolvedCategoryName)
          );
          if (cachedPage.availableSubcategories) {
            mergeServerSubcategories(resolvedCategoryId, cachedPage.availableSubcategories);
          }
          rememberPublicProductCount(currentQueryKey, `${window.location.pathname}${window.location.search}`, resolvedCategoryId, cachedPage.total);
          setCountReadyKey(currentQueryKey);
          setProducts(mapped);
          setTotal(cachedPage.total);
          setLoadedPage(cachedPage.page || 1);
          setTotalPages(cachedPage.totalPages || Math.max(1, Math.ceil(cachedPage.total / CATALOG_PAGE_SIZE)));
          setLoadedProductKey(currentQueryKey);
          setLoadedCategoryId(resolvedCategoryId);
          setIsLoadingProducts(false);
          setPendingRestoreScrollTop(0);
          setStorefrontBrowseCache(currentBrowseKey, {
            products: mapped,
            total: cachedPage.total,
            loadedPage: cachedPage.page || 1,
            totalPages: cachedPage.totalPages || Math.max(1, Math.ceil(cachedPage.total / CATALOG_PAGE_SIZE)),
            scrollTop: 0,
            availableSubcategories: (cachedPage.availableSubcategories ?? []).map((name, idx) => ({
              name,
              slug: name,
              sort_order: (idx + 1) * 10,
            })),
          });
          lastCommittedQueryRef.current = { key: currentQueryKey, result: cachedPage };
        } else if (!hasCurrentSsrData) {
          lastCommittedQueryRef.current = null;
          setIsLoadingProducts(true);
          setCountReadyKey("");
          setLoadedProductKey("");
          setLoadedCategoryId("");
          setProducts([]);
          setTotal(0);
          setLoadedPage(1);
          setTotalPages(1);
        }

        const result = await getPublicProductPage(query, retryNonce > 0, {
          signal: fetchController.signal,
        });
        if (!mounted || requestId !== productRequestIdRef.current || fetchController.signal.aborted) return;
        const mapped = result.products.map((row) =>
          mapPublicProductToProduct(row, productCategory, row.category_path || resolvedCategoryName)
        );
        if (result.availableSubcategories) {
          mergeServerSubcategories(resolvedCategoryId, result.availableSubcategories);
        }
        const nextTotalPages = result.totalPages || Math.max(1, Math.ceil(result.total / CATALOG_PAGE_SIZE));
        rememberPublicProductCount(currentQueryKey, `${window.location.pathname}${window.location.search}`, resolvedCategoryId, result.total);
        if (
          lastCommittedQueryRef.current?.key === currentQueryKey &&
          lastCommittedQueryRef.current?.result === result
        ) {
          return;
        }
        setCountReadyKey(currentQueryKey);
        if (!cacheHit && !hasCurrentSsrData && mapped.length > 0 && document.visibilityState === "visible") {
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          if (!mounted || requestId !== productRequestIdRef.current) return;
        }
        setProducts(mapped);
        setTotal(result.total);
        setLoadedPage(result.page || 1);
        setTotalPages(nextTotalPages);
        setLoadedProductKey(currentQueryKey);
        setLoadedCategoryId(resolvedCategoryId);
        setPendingRestoreScrollTop(0);
        setStorefrontBrowseCache(currentBrowseKey, {
          products: mapped,
          total: result.total,
          loadedPage: result.page || 1,
          totalPages: nextTotalPages,
          scrollTop: 0,
          availableSubcategories: (result.availableSubcategories ?? []).map((name, idx) => ({
            name,
            slug: name,
            sort_order: (idx + 1) * 10,
          })),
        });
        lastCommittedQueryRef.current = { key: currentQueryKey, result };
      } catch (loadError) {
        if (!mounted || requestId !== productRequestIdRef.current) return;
        if (
          fetchController.signal.aborted ||
          (loadError as { name?: string })?.name === "AbortError"
        ) {
          return;
        }
        if (loadedProductKey === currentQueryKey && products.length > 0) {
          return;
        }
        lastCommittedQueryRef.current = null;
        forgetPublicProductCount(currentQueryKey);
        setProducts([]);
        setTotal(0);
        setLoadedPage(1);
        setTotalPages(1);
        setProductError(getErrorText(loadError, "商品读取失败，请稍后重试。"));
      } finally {
        if (activeFetchAbortRef.current === fetchController) {
          activeFetchAbortRef.current = null;
        }
        if (mounted && requestId === productRequestIdRef.current) {
          setIsLoadingProducts(false);
        }
      }
    }

    void loadProducts();

    return () => {
      mounted = false;
      fetchController.abort();
    };
  }, [resolvedCategoryId, resolvedCategoryLevel, resolvedCategoryParentId, resolvedCategoryName, effectiveSubcategory, filters.search, inStockOnly, sortMode, productCategory, productQueryKey, browseCacheKey, retryNonce, mergeServerSubcategories]);

  const handleLoadMore = useCallback(() => {
    if (!resolvedCategoryId || isLoadingProducts || isLoadingMore) return;
    if (loadedPage >= totalPages || products.length >= total) return;
    const primaryCategoryId = resolvedCategoryLevel === 1 ? resolvedCategoryId : resolvedCategoryParentId;
    const secondaryCategoryId = resolvedCategoryLevel === 2 ? resolvedCategoryId : "";
    if (!primaryCategoryId) return;

    const nextPage = loadedPage + 1;
    const requestId = productRequestIdRef.current;
    const currentBrowseKey = browseCacheKey;
    setIsLoadingMore(true);
    setLoadMoreError(false);

    void getPublicProductPage({
      primaryCategoryId,
      secondaryCategoryId,
      subcategory: effectiveSubcategory,
      keyword: filters.search,
      inStockOnly,
      sort: sortMode,
      page: nextPage,
      pageSize: CATALOG_PAGE_SIZE,
    })
      .then((result) => {
        if (!isMountedRef.current || requestId !== productRequestIdRef.current) return;
        const incoming = result.products.map((row) =>
          mapPublicProductToProduct(row, productCategory, row.category_path || resolvedCategoryName)
        );
        const nextTotalPages = result.totalPages || Math.max(1, Math.ceil(result.total / CATALOG_PAGE_SIZE));
        setProducts((prev) => {
          const seen = new Set(prev.map((item) => item.id));
          const merged = [...prev];
          for (const item of incoming) {
            if (!seen.has(item.id)) {
              seen.add(item.id);
              merged.push(item);
            }
          }
          setStorefrontBrowseCache(currentBrowseKey, {
            products: merged,
            total: result.total,
            loadedPage: result.page || nextPage,
            totalPages: nextTotalPages,
            scrollTop: getStorefrontBrowseCache(currentBrowseKey)?.scrollTop ?? 0,
            availableSubcategories:
              (result.availableSubcategories ?? []).map((name, idx) => ({
                name,
                slug: name,
                sort_order: (idx + 1) * 10,
              })) ||
              getStorefrontBrowseCache(currentBrowseKey)?.availableSubcategories ||
              [],
          });
          return merged;
        });
        setTotal(result.total);
        setLoadedPage(result.page || nextPage);
        setTotalPages(nextTotalPages);
      })
      .catch(() => {
        // Pause IntersectionObserver auto-retry until user explicitly clicks retry or changes filter.
        if (isMountedRef.current && requestId === productRequestIdRef.current) {
          setLoadMoreError(true);
        }
      })
      .finally(() => {
        if (isMountedRef.current && requestId === productRequestIdRef.current) {
          setIsLoadingMore(false);
        }
      });
  }, [
    browseCacheKey,
    effectiveSubcategory,
    filters.search,
    inStockOnly,
    isLoadingMore,
    isLoadingProducts,
    loadedPage,
    productCategory,
    products.length,
    resolvedCategoryId,
    resolvedCategoryLevel,
    resolvedCategoryName,
    resolvedCategoryParentId,
    sortMode,
    total,
    totalPages,
  ]);

  function handleCategorySelect(category: DisplayCategory, initialSubcategory = "") {
    clearCatalogRoutePending();
    const shell = document.querySelector<HTMLElement>('[data-testid="storefront-category-layout"]');
    shell?.removeAttribute("data-route-exiting");
    const defaultSubcategory = getDefaultSubcategoryForCategory(category);
    const resolvedInitialSub = initialSubcategory || defaultSubcategory;
    if (selectedCategoryId === category.id && !filters.search) {
      pendingSelectTokenRef.current += 1;
      setLoadingCategoryId("");
      if (initialSubcategory) {
        setSelectedSubcategory((current) =>
          current === initialSubcategory ? (defaultSubcategory ? current : "") : initialSubcategory
        );
      } else if (selectedSubcategory && !defaultSubcategory) {
        setSelectedSubcategory("");
      }
      return;
    }

    const primaryCategoryId = category.level === 1 ? category.id : category.parent_id ?? "";
    const secondaryCategoryId = category.level === 2 ? category.id : "";
    const query = {
      primaryCategoryId,
      secondaryCategoryId,
      subcategory: resolvedInitialSub,
      keyword: "",
      inStockOnly,
      sort: sortMode,
      page: 1,
      pageSize: CATALOG_PAGE_SIZE,
    };
    const nextProductKey = buildPublicProductCountKey(
      effectiveCountRouteKey,
      category.id,
      resolvedInitialSub,
      `|${inStockOnly ? "stock1" : "stock0"}|${sortMode}`,
      1,
      CATALOG_PAGE_SIZE
    );

    const commitLoadedCategory = (result: Awaited<ReturnType<typeof getPublicProductPage>>) => {
      productRequestIdRef.current += 1;
      const mapped = result.products.map((row) =>
        mapPublicProductToProduct(row, productCategory, row.category_path || category.name)
      );
      const nextTotalPages = result.totalPages || Math.max(1, Math.ceil(result.total / CATALOG_PAGE_SIZE));
      if (result.availableSubcategories) {
        mergeServerSubcategories(category.id, result.availableSubcategories);
      }
      const targetBrowseKey = buildStorefrontBrowseCacheKey({
        routeBasePath: effectiveRouteBasePath,
        categoryId: category.id,
        subcategory: resolvedInitialSub,
        keyword: "",
        inStockOnly,
        sortMode,
      });
      setStorefrontBrowseCache(targetBrowseKey, {
        products: mapped,
        total: result.total,
        loadedPage: result.page || 1,
        totalPages: nextTotalPages,
        scrollTop: 0,
        availableSubcategories: (result.availableSubcategories ?? []).map((name, idx) => ({
          name,
          slug: name,
          sort_order: (idx + 1) * 10,
        })),
      });
      setLoadingCategoryId("");
      setSelectedCategoryId(category.id);
      setSelectedSubcategory(resolvedInitialSub);
      setActiveCategory(category);
      setProductError("");
      setProducts(mapped);
      setTotal(result.total);
      setLoadedPage(result.page || 1);
      setTotalPages(nextTotalPages);
      setIsLoadingProducts(false);
      setIsLoadingMore(false);
      setLoadedCategoryId(category.id);
      setLoadedProductKey(nextProductKey);
      setCountReadyKey(nextProductKey);
      setPendingRestoreScrollTop(0);
      lastCommittedQueryRef.current = { key: nextProductKey, result };
      rememberPublicProductCount(
        nextProductKey,
        `${effectiveRouteBasePath}?${queryParam}=${category.slug}`,
        category.id,
        result.total
      );
      updateUrl({ categorySlug: category.slug, search: "", page: 1 });
    };

    const nextBrowseKey = buildStorefrontBrowseCacheKey({
      routeBasePath: effectiveRouteBasePath,
      categoryId: category.id,
      subcategory: resolvedInitialSub,
      keyword: "",
      inStockOnly,
      sortMode,
    });
    const browseHit = getStorefrontBrowseCache(nextBrowseKey);
    if (browseHit && browseHit.products.length > 0) {
      pendingSelectTokenRef.current += 1;
      productRequestIdRef.current += 1;
      setLoadingCategoryId("");
      setSelectedCategoryId(category.id);
      setSelectedSubcategory(resolvedInitialSub);
      setActiveCategory(category);
      setProductError("");
      setProducts(browseHit.products);
      setTotal(browseHit.total);
      setLoadedPage(browseHit.loadedPage);
      setTotalPages(browseHit.totalPages);
      setIsLoadingProducts(false);
      setIsLoadingMore(false);
      setLoadedCategoryId(category.id);
      setLoadedProductKey(nextProductKey);
      setCountReadyKey(nextProductKey);
      setPendingRestoreScrollTop(browseHit.scrollTop);
      updateUrl({ categorySlug: category.slug, search: "", page: 1 });
      return;
    }

    const cached = peekPublicProductPage(query);
    if (cached) {
      pendingSelectTokenRef.current += 1;
      commitLoadedCategory(cached);
      return;
    }

    if (!primaryCategoryId) {
      pendingSelectTokenRef.current += 1;
      setLoadingCategoryId("");
      setSelectedCategoryId(category.id);
      setSelectedSubcategory(resolvedInitialSub);
      setActiveCategory(category);
      setProductError("");
      setProducts([]);
      setTotal(0);
      setIsLoadingProducts(false);
      setLoadedCategoryId(category.id);
      setLoadedProductKey(nextProductKey);
      updateUrl({ categorySlug: category.slug, search: "", page: 1 });
      return;
    }

    // Immediate transition: abort any previous in-flight request and switch L2/URL right away
    // so the UI never freezes waiting on a slow API response. The unified loadProducts effect
    // handles fetching with AbortController + 10s timeout protection and displays the list skeleton.
    activeFetchAbortRef.current?.abort();
    activeFetchAbortRef.current = null;
    pendingSelectTokenRef.current += 1;
    productRequestIdRef.current += 1;
    lastCommittedQueryRef.current = null;
    setLoadingCategoryId("");
    setSelectedCategoryId(category.id);
    setSelectedSubcategory(resolvedInitialSub);
    setActiveCategory(category);
    setProductError("");
    setLoadedCategoryId("");
    setLoadedProductKey("");
    setCountReadyKey("");
    setProducts([]);
    setTotal(0);
    setLoadedPage(1);
    setTotalPages(1);
    setIsLoadingMore(false);
    setLoadMoreError(false);
    setIsLoadingProducts(true);
    updateUrl({ categorySlug: category.slug, search: "", page: 1 });
  }

  function submitSearch() {
    const next = draftSearch.trim();
    productRequestIdRef.current += 1;
    lastCommittedQueryRef.current = null;
    setRetryNonce((value) => value + 1);
    setIsLoadingProducts(true);
    setLoadedProductKey("");
    setLoadedCategoryId("");
    setProducts([]);
    setTotal(0);
    updateUrl({ search: next, page: 1 });
    productListTopRef.current?.scrollIntoView({ block: "nearest" });
  }

  function resetFilters() {
    setDraftSearch("");
    productRequestIdRef.current += 1;
    lastCommittedQueryRef.current = null;
    setRetryNonce((value) => value + 1);
    setIsLoadingProducts(true);
    setLoadedProductKey("");
    setLoadedCategoryId("");
    setProducts([]);
    setTotal(0);
    updateUrl({
      search: "",
      page: 1,
      pageSize: CATALOG_PAGE_SIZE,
    });
  }

  function retryLoad() {
    if (categorySnapshot.status === "error") {
      void refreshPublicCategories(true).catch(() => undefined);
    } else {
      if (resolvedCategory) {
        forgetPublicProductPage({
          primaryCategoryId: resolvedCategory.level === 1 ? resolvedCategory.id : resolvedCategory.parent_id ?? "",
          secondaryCategoryId: resolvedCategory.level === 2 ? resolvedCategory.id : "",
          subcategory: effectiveSubcategory,
          keyword: filters.search,
          page: filters.page,
          pageSize: filters.pageSize,
        });
      }
      setRetryNonce((value) => value + 1);
    }
  }

  const pendingCountCategory = pendingSecondaryCategories?.[0];
  const pendingFilters = readFilters(new URLSearchParams(routePending?.target.split("?")[1] ?? ""));
  const pendingRouteSlug = routePending?.target.split(/[?#]/)[0].split("/").pop() ?? "";
  const pendingCountKey = pendingCountCategory
    ? buildPublicProductCountKey(
        pendingRouteSlug,
        pendingCountCategory.id,
        getDefaultSubcategoryForCategory(pendingCountCategory),
        pendingFilters.search,
        pendingFilters.page,
        pendingFilters.pageSize
      )
    : "";

  const availableSubcategories = useMemo(() => {
    const cached = resolvedCategory?.id ? (discoveredSubcategoriesByCategory[resolvedCategory.id] ?? []) : [];
    const configured = resolvedCategory?.metadata?.subcategories ?? [];
    const seenLower = new Set<string>();
    const list: Array<{ name: string; slug: string; sort_order: number }> = [];
    const appendUnique = (item: { name: string; slug: string; sort_order: number }) => {
      const name = item.name.trim();
      const lower = normalizeSubcategoryMatch(name);
      if (!name || seenLower.has(lower)) return;
      seenLower.add(lower);
      list.push({ ...item, name });
    };
    // Fix directory-jumping bug: once populated subcategories are returned by the server
    // (or cached for this category), NEVER re-inject stale empty configured subcategories
    // when clicking into a subdirectory.
    if (cached.length > 0) {
      // Respect configured sort order when present, but only keep items actually populated.
      const cachedSet = new Set(cached.map((item) => normalizeSubcategoryMatch(item.name)));
      for (const item of configured) {
        if (cachedSet.has(normalizeSubcategoryMatch(item.name))) {
          appendUnique(item);
        }
      }
      for (const item of cached) appendUnique(item);
      return productCategory === "sim-cards"
        ? prioritizeSimEsimSubcategories(list, (item) => item.name)
        : list;
    }
    const populatedFromProducts = new Set<string>();
    for (const prod of products) {
      const label = extractProductSubcategoryLabel(prod);
      const norm = normalizeSubcategoryMatch(label);
      if (norm) populatedFromProducts.add(norm);
    }
    if (populatedFromProducts.size > 0) {
      for (const item of configured) {
        if (populatedFromProducts.has(normalizeSubcategoryMatch(item.name))) {
          appendUnique(item);
        }
      }
      for (const prod of products) {
        const label = extractProductSubcategoryLabel(prod);
        if (label) {
          appendUnique({ name: label, slug: label, sort_order: (list.length + 1) * 10 });
        }
      }
      return productCategory === "sim-cards"
        ? prioritizeSimEsimSubcategories(list, (item) => item.name)
        : list;
    }
    return productCategory === "sim-cards"
      ? prioritizeSimEsimSubcategories(list, (item) => item.name)
      : list;
  }, [
    resolvedCategory?.id,
    resolvedCategory?.metadata?.subcategories,
    discoveredSubcategoriesByCategory,
    products,
    productCategory,
  ]);

  const filteredProducts = useMemo(() => {
    const isPinnedAllSub = (prod: Product) =>
      Boolean(prod.metadata?.pin_all_subcategories || prod.metadata?.pinned_top);
    const isOutOfStock = (prod: Product) => {
      const sd = getPublicStockDisplay(prod.stock, { metadata: prod.metadata });
      return !sd.available || (prod.stockStatus === "out-of-stock" && sd.code !== "preorder");
    };
    if (effectiveSubcategory) {
      const targetNorm = normalizeSubcategoryMatch(effectiveSubcategory);
      return products
        .filter((prod) => {
          if (isPinnedAllSub(prod)) return true;
          const label = extractProductSubcategoryLabel(prod);
          return !label || normalizeSubcategoryMatch(label) === targetNorm;
        })
        .map((prod, index) => ({
          prod,
          index,
          pinned: isPinnedAllSub(prod) ? 0 : 1,
          out: isOutOfStock(prod) ? 1 : 0,
        }))
        .sort((a, b) => a.pinned - b.pinned || a.out - b.out || a.index - b.index)
        .map((entry) => entry.prod);
    }
    const subOrder = new Map<string, number>();
    availableSubcategories.forEach((sub, idx) => {
      subOrder.set(normalizeSubcategoryMatch(sub.name), idx);
    });
    const fallbackRank = availableSubcategories.length;
    return products
      .map((prod, index) => ({
        prod,
        index,
        pinned: isPinnedAllSub(prod) ? 0 : 1,
        out: isOutOfStock(prod) ? 1 : 0,
        rank: subOrder.get(normalizeSubcategoryMatch(extractProductSubcategoryLabel(prod))) ?? fallbackRank,
      }))
      .sort((a, b) => a.pinned - b.pinned || a.out - b.out || a.rank - b.rank || a.index - b.index)
      .map((entry) => entry.prod);
  }, [products, effectiveSubcategory, availableSubcategories]);

  useEffect(() => {
    // Subcategory discovery is now driven strictly by server-computed populated subcategories
    // (mergeServerSubcategories). Nothing to re-overwrite here.
  }, [resolvedCategory?.id, availableSubcategories]);

  const [quickCheckoutProduct, setQuickCheckoutProduct] = useState<string | null>(() => {
    const initial = localParams.get("p") || localParams.get("product") || "";
    return initial.trim() || null;
  });
  useEffect(() => {
    const requested = localParams.get("p") || localParams.get("product") || "";
    if (requested.trim()) {
      setQuickCheckoutProduct((current) => current || requested.trim());
    }
  }, [localParams]);

  // Prewarm only lightweight metadata in the background; avoid eagerly downloading the
  // heavy checkout bundle on list mount (LiquidGlassCheckoutModal loads it on demand).
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchCurrentLegalDocuments().catch(() => undefined);
      void loadPublicRechargeChannels().catch(() => undefined);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, []);

  const handleOpenQuickCheckout = useCallback((slugOrId: string, product?: Product) => {
    if (product) rememberProductCardPreview(product);
    setQuickCheckoutProduct(slugOrId);
    if (typeof window !== "undefined") {
      try {
        const url = new URL(window.location.href);
        url.searchParams.set("p", slugOrId);
        url.searchParams.delete("product");
        window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
      } catch {
        // Ignore URL sync failures
      }
    }
  }, []);

  const handleCloseQuickCheckout = useCallback(() => {
    setQuickCheckoutProduct(null);
    if (typeof document !== "undefined") {
      const activeEl = document.activeElement;
      if (activeEl instanceof HTMLElement && activeEl.hasAttribute("data-catalog-card")) {
        activeEl.blur();
      }
    }
    if (typeof window !== "undefined") {
      try {
        const url = new URL(window.location.href);
        if (url.searchParams.has("p") || url.searchParams.has("product")) {
          url.searchParams.delete("p");
          url.searchParams.delete("product");
          const nextSearch = url.searchParams.toString();
          window.history.replaceState(
            window.history.state,
            "",
            `${url.pathname}${nextSearch ? `?${nextSearch}` : ""}${url.hash}`
          );
        }
      } catch {
        // Ignore URL sync failures
      }
    }
  }, []);

  const handleSubcategoryToggle = useCallback(
    (subName: string) => {
      const fallbackSub = getDefaultSubcategoryForCategory(resolvedCategory);
      setSelectedSubcategory((current) =>
        normalizeSubcategoryMatch(current) === normalizeSubcategoryMatch(subName)
          ? (fallbackSub ? current : "")
          : subName
      );
      productListTopRef.current?.scrollIntoView({ block: "nearest" });
    },
    [resolvedCategory]
  );

  return (
    <PublicLayout mobileViewportLocked contentClassName={cn(mallContentClassName, isMobile && "!px-1.5 !pt-2 !pb-1 !overflow-hidden")}>
      {clientMounted ? (
        <Suspense fallback={null}>
          <CatalogSearchParamsSync onRouteSearchChange={setRouteSearch} />
        </Suspense>
      ) : null}
      <CategoryContentBoundary hideSecondaryRail={hideSecondaryRail}>
        {!hideSecondaryRail ? (
          <CategoryPanel
            pageRoute={effectiveRouteBasePath}
            skipMountEnterAnimation={handedOffFromCatalog}
            categories={activeCategoryPool}
            disabled={isLoadingSecondaryCategories}
            error={categorySnapshot.status === "error"}
            isLoading={isLoadingSecondaryCategories}
            isLoadingProducts={
              isLoadingProducts ||
              Boolean(resolvedCategory && loadedProductKey !== productQueryKey)
            }
            loadingCategoryId={loadingCategoryId}
            pendingDestination={false}
            selectionReady={!routePending && (getPublicProductCount(productQueryKey) !== undefined || countReadyKey === productQueryKey || (!isLoadingProducts && loadedProductKey === productQueryKey)) && !productError}
            selectedCategoryId={resolvedCategory?.id ?? ""}
            selectedSubcategory={effectiveSubcategory}
            activeCategorySubcategories={availableSubcategories}
            discoveredSubcategoriesByCategory={discoveredSubcategoriesByCategory}
            onSelectCategory={handleCategorySelect}
            onSelectSubcategory={handleSubcategoryToggle}
            onPrefetchCategory={(category) => {
              void prefetchPublicProductPage({
                primaryCategoryId: category.level === 1 ? category.id : category.parent_id ?? "",
                secondaryCategoryId: category.level === 2 ? category.id : "",
                subcategory: getDefaultSubcategoryForCategory(category),
                keyword: "",
                page: 1,
                pageSize: CATALOG_PAGE_SIZE,
              });
            }}
            onRetry={retryLoad}
          />
        ) : null}
        <ProductPanel
          pageRoute={effectiveRouteBasePath}
          localePrefix={localePrefix}
          activeCategory={resolvedCategory}
          fallbackHeading={fallbackTitle}
          headingOverride={
            filteredHeadingOverride &&
            routeCategoryKey &&
            initialQueryParamValue &&
            normalizeText(routeCategoryKey) === normalizeText(initialQueryParamValue)
              ? filteredHeadingOverride
              : !resolvedCategory?.name && defaultHeadingOverride
                ? defaultHeadingOverride
                : undefined
          }
          introText={
            defaultIntroText && !routeCategoryKey
              ? defaultIntroText
              : undefined
          }
          bottomSeoNode={bottomSeoNode}
          selectedSubcategory={effectiveSubcategory}
          availableSubcategories={availableSubcategories}
          onSelectSubcategory={handleSubcategoryToggle}
          currencySymbol={settings.currency_symbol}
          draftSearch={draftSearch}
          appliedSearch={filters.search}
          error={!effectiveCategoryRows && categorySnapshot.status === "error" ? "商品分类读取失败，请稍后重试。" : productError}
          isLoading={
            isLoadingProducts ||
            (!effectiveCategoryRows && categorySnapshot.status !== "error") ||
            Boolean(resolvedCategory && loadedProductKey !== productQueryKey)
          }
          loadedProductKey={loadedProductKey}
          loadedCategoryId={loadedCategoryId}
          selectedCategoryId={resolvedCategory?.id ?? ""}
          routeCategoryKey={routeCategoryKey}
          currentProductKey={productQueryKey}
          knownProductCount={getPublicProductCount(productQueryKey)}
          knownRouteProductCount={pendingCountKey ? getPublicProductCount(pendingCountKey) : routePending?.target ? getPublicProductCountForRoute(routePending.target) : undefined}
          products={filteredProducts}
          routePendingTarget={routePending?.target ?? ""}
          productListTopRef={productListTopRef}
          showStock={settings.show_stock}
          hideSales={
            hideSales ||
            /sim\s*卡服务/i.test(resolvedCategory?.name ?? "") ||
            (productCategory === "sim-cards" && String(resolvedCategory?.slug ?? "").toLowerCase() === "balance") ||
            resolvedCategory?.id === "94319387-0291-4e58-b9fd-e25fbdfbfaf1"
          }
          total={total}
          hasMore={loadedPage < totalPages && products.length < total}
          isLoadingMore={isLoadingMore}
          loadMoreError={loadMoreError}
          inStockOnly={inStockOnly}
          sortMode={sortMode}
          onInStockOnlyChange={(next) => setInStockOnly(next)}
          onSortModeChange={(next) => setSortMode(next)}
          onLoadMore={handleLoadMore}
          restoreScrollTop={pendingRestoreScrollTop}
          onScrollTopRestored={() => setPendingRestoreScrollTop(null)}
          onPersistScrollTop={(top) => updateStorefrontBrowseScrollTop(browseCacheKeyRef.current, top)}
          onDraftSearchChange={setDraftSearch}
          onResetFilters={resetFilters}
          onSearchSubmit={submitSearch}
          onRetry={retryLoad}
          onOpenProduct={handleOpenQuickCheckout}
          activeModalProductId={quickCheckoutProduct}
        />
      </CategoryContentBoundary>
      <LiquidGlassCheckoutModal
        productId={quickCheckoutProduct}
        returnTo={(() => {
          if (typeof window === "undefined") return effectiveRouteBasePath;
          try {
            const url = new URL(window.location.href);
            url.searchParams.delete("p");
            url.searchParams.delete("product");
            const qs = url.searchParams.toString();
            return `${url.pathname}${qs ? `?${qs}` : ""}`;
          } catch {
            return effectiveRouteBasePath;
          }
        })()}
        onClose={handleCloseQuickCheckout}
      />
    </PublicLayout>
  );
}

function CategoryPanel({
  pageRoute,
  skipMountEnterAnimation = false,
  categories,
  disabled,
  error,
  isLoading,
  isLoadingProducts = false,
  loadingCategoryId = "",
  pendingDestination,
  selectionReady,
  selectedCategoryId,
  selectedSubcategory = "",
  activeCategorySubcategories = [],
  discoveredSubcategoriesByCategory = {},
  onPrefetchCategory,
  onSelectCategory,
  onSelectSubcategory,
  onRetry,
}: {
  pageRoute: string;
  skipMountEnterAnimation?: boolean;
  categories: DisplayCategory[];
  disabled: boolean;
  error: boolean;
  isLoading: boolean;
  isLoadingProducts?: boolean;
  loadingCategoryId?: string;
  pendingDestination: boolean;
  selectionReady: boolean;
  selectedCategoryId: string;
  selectedSubcategory?: string;
  activeCategorySubcategories?: Array<{ name: string; slug: string; sort_order: number }>;
  discoveredSubcategoriesByCategory?: Record<string, Array<{ name: string; slug: string; sort_order: number }>>;
  onPrefetchCategory: (category: DisplayCategory) => void;
  onSelectCategory: (category: DisplayCategory, initialSubcategory?: string) => void;
  onSelectSubcategory?: (subName: string) => void;
  onRetry: () => void;
}) {
  const placeholderPhase = useDelayedLoading(isLoading);
  const { isMobile } = useMobileStorefront();
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const [visualSelectionId, setVisualSelectionId] = useState(() => (!error && selectedCategoryId ? selectedCategoryId : ""));
  const [clickedCategoryId, setClickedCategoryId] = useState("");
  const [clickPulseId, setClickPulseId] = useState("");
  const [navigatingProductCategoryId, setNavigatingProductCategoryId] = useState("");
  const [expandedCategoryIds, setExpandedCategoryIds] = useState<string[]>(() =>
    selectedCategoryId ? [selectedCategoryId] : []
  );
  const lastExpandedRouteRef = useRef(pageRoute);
  const lastAutoExpandedSelectionRef = useRef(selectedCategoryId);

  useEffect(() => {
    if (lastExpandedRouteRef.current !== pageRoute) {
      lastExpandedRouteRef.current = pageRoute;
      lastAutoExpandedSelectionRef.current = selectedCategoryId;
      setExpandedCategoryIds(selectedCategoryId ? [selectedCategoryId] : []);
      return;
    }
    if (selectedCategoryId && selectedCategoryId !== lastAutoExpandedSelectionRef.current) {
      lastAutoExpandedSelectionRef.current = selectedCategoryId;
      // Clean single-open accordion: switching categories smoothly collapses the previous sub-tree.
      setExpandedCategoryIds([selectedCategoryId]);
    }
  }, [pageRoute, selectedCategoryId]);

  useEffect(() => {
    const handleProductNavStart = (event: Event) => {
      const custom = event as CustomEvent<{ categoryId?: string }>;
      const targetCatId = custom.detail?.categoryId || selectedCategoryId || visualSelectionId;
      if (targetCatId) {
        setNavigatingProductCategoryId(targetCatId);
      }
    };
    window.addEventListener("jianlian:product-navigation-start", handleProductNavStart);
    return () => {
      window.removeEventListener("jianlian:product-navigation-start", handleProductNavStart);
    };
  }, [selectedCategoryId, visualSelectionId]);

  useEffect(() => {
    setNavigatingProductCategoryId("");
  }, [selectedCategoryId, pageRoute]);

  useEffect(() => {
    if (!clickedCategoryId) return;
    if (!isLoadingProducts && selectedCategoryId === clickedCategoryId) {
      const timer = window.setTimeout(() => setClickedCategoryId(""), 60);
      return () => window.clearTimeout(timer);
    }
    const maxTimer = window.setTimeout(() => setClickedCategoryId(""), 3500);
    return () => window.clearTimeout(maxTimer);
  }, [clickedCategoryId, isLoadingProducts, selectedCategoryId]);

  useIsomorphicLayoutEffect(() => {
    // Immediately reflect the clicked secondary category so selection feedback is 0ms instant
    if (!error && selectedCategoryId) setVisualSelectionId(selectedCategoryId);
    else setVisualSelectionId((current) => categories.some((category) => category.id === current) ? current : "");
  }, [categories, selectedCategoryId, selectionReady, error]);
  // Cached rows are already verified. Never cover them with the exit phase of
  // an earlier placeholder or replay their entrance animation on route mount.
  const initialPageRouteRef = useRef(pageRoute);
  const hadCategoriesAtMount = useRef(categories.length > 0);
  const animatedInitialRows = useRef(categories.length > 0);
  useEffect(() => {
    if (categories.length > 0) animatedInitialRows.current = true;
  }, [categories]);
  const skipEnterAnimation = Boolean(
    skipMountEnterAnimation &&
    hadCategoriesAtMount.current &&
    pageRoute === initialPageRouteRef.current
  );
  const showPlaceholder = isLoading && categories.length === 0;
    const { containerRef, centerItem } = useProgressiveWheelMotion({
    activeId: selectedCategoryId,
    contentKey: categories.map((category) => category.id).join(","),
    minScale: WHEEL_CONFIG.secondaryMinScale,
  });
  useEffect(() => {
    if (selectedCategoryId && !isMobile) {
      centerItem(selectedCategoryId);
    }
  }, [centerItem, isMobile, selectedCategoryId]);
  const [secondaryScrollEdges, setSecondaryScrollEdges] = useState({ top: false, bottom: false });
  useEffect(() => {
    const el = containerRef.current;
    if (!el || isMobile) {
      setSecondaryScrollEdges({ top: false, bottom: false });
      return;
    }
    const updateEdges = () => {
      const top = el.scrollTop > 6;
      const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 6;
      setSecondaryScrollEdges((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }));
    };
    updateEdges();
    const rafId = window.requestAnimationFrame(updateEdges);
    const timer = window.setTimeout(updateEdges, 400);
    el.addEventListener("scroll", updateEdges, { passive: true });
    const ro = new ResizeObserver(updateEdges);
    ro.observe(el);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timer);
      el.removeEventListener("scroll", updateEdges);
      ro.disconnect();
    };
  }, [containerRef, isMobile, categories.length, expandedCategoryIds]);
  return (
    <Card data-testid="storefront-secondary-categories" data-catalog-secondary-route={pageRoute} data-catalog-secondary-ready={!isLoading && !error && !showPlaceholder ? "true" : "false"} data-placeholder-phase={placeholderPhase} className={cn("relative min-h-0 overflow-hidden border-[#ead8c8] bg-transparent bg-[linear-gradient(155deg,rgba(255,255,255,0.52),rgba(255,250,245,0.48))] shadow-[0_14px_40px_-20px_rgba(133,82,43,0.26),inset_0_1px_0_rgba(255,255,255,0.62)] [contain:layout_style] lg:h-full", isMobile && "!border-orange-100/80 !shadow-xs !rounded-2xl !h-full !max-h-full !self-stretch !overflow-hidden flex flex-col")}>
      <CardContent className={cn("h-full min-h-0 p-2.5", isMobile && "!p-1 !h-full !min-h-0 !overflow-hidden flex flex-col")}>
        <div className={cn(categoryPanelInnerClassName, isMobile && "!bg-transparent !h-full !min-h-0 !overflow-hidden")}>
          {isMobile && categories.length > 0 ? (
            <div className="mb-1.5 flex shrink-0 flex-wrap items-center justify-center gap-x-1 gap-y-0.5 border-b border-orange-100/80 px-0.5 pb-1.5 pt-0.5 text-center">
              <span className="max-w-full truncate text-[11px] font-bold leading-tight text-slate-700">分类</span>
              <span className="rounded-full bg-orange-100/90 px-1.5 py-0 text-[10px] font-bold leading-4 text-primary">
                {categories.length}
              </span>
            </div>
          ) : null}
          <div
            ref={containerRef}
            data-wheel-container="secondary"
            style={
              !isMobile
                ? ({
                    "--scroll-fade-top": secondaryScrollEdges.top ? "26px" : "0px",
                    "--scroll-fade-bottom": secondaryScrollEdges.bottom ? "32px" : "0px",
                  } as CSSProperties)
                : undefined
            }
            className={cn(
              categoryListScrollClassName,
              "relative",
              !isMobile && "scroll-fade-y",
              isMobile && "!flex !flex-1 !min-h-0 !flex-col !gap-2 !overflow-y-auto !overflow-x-hidden overscroll-y-contain touch-pan-y [-webkit-overflow-scrolling:touch] !space-y-0 !p-1 !pb-4"
            )}
          >
            {error ? (
              <div className="rounded-xl border border-red-200 bg-red-50 p-2 text-center text-xs text-red-700">
                失败 <button type="button" className="font-semibold underline" onClick={onRetry}>重试</button>
              </div>
            ) : categories.length === 0 && !isLoading ? (
              <div className="rounded-xl border border-dashed bg-white p-3 text-center text-xs text-muted-foreground">
                暂无分类
              </div>
            ) : categories.length > 0 ? categories.map((category, index) => {
              const isSelected = visualSelectionId === category.id;
              const cachedSubItems = discoveredSubcategoriesByCategory[category.id];
              const subItems = isSelected && !isLoadingProducts
                ? activeCategorySubcategories
                : (cachedSubItems !== undefined ? cachedSubItems : (category.metadata?.subcategories ?? []));
              // Only show expandable sub-directory when a category has 2 or more populated subcategories.
              const hasSubcategories = subItems.length >= 2;
              const isExpanded = hasSubcategories && expandedCategoryIds.includes(category.id);
              return (
              <div key={`${pageRoute}-${category.id}`} data-wheel-item={category.id} className={cn("catalog-wheel-item relative z-10 shrink-0 lg:shrink", isMobile && "!w-full")}>
                <div className={isMobile ? undefined : "catalog-secondary-enter"} style={isMobile ? undefined : { animationDelay: `${Math.min(index * 28, 280)}ms` }}>
                  <CategoryButton
                    category={category}
                    active={isSelected}
                    hasSubcategories={hasSubcategories}
                    expanded={isExpanded}
                    loading={
                      loadingCategoryId === category.id ||
                      clickPulseId === category.id ||
                      navigatingProductCategoryId === category.id ||
                      (Boolean(navigatingProductCategoryId) && isSelected) ||
                      (!loadingCategoryId && (clickedCategoryId === category.id || (!clickedCategoryId && isSelected)) && isLoadingProducts)
                    }
                    disabled={disabled}
                    isMobile={isMobile}
                    mobileExpanded={false}
                    onIntent={() => onPrefetchCategory(category)}
                    onClick={() => {
                      if (hasSubcategories && !isMobile && isSelected) {
                        if (selectedSubcategory) {
                          setExpandedCategoryIds([category.id]);
                          onSelectCategory(category);
                          return;
                        }
                        setExpandedCategoryIds((prev) =>
                          prev.includes(category.id)
                            ? prev.filter((id) => id !== category.id)
                            : [category.id]
                        );
                        return;
                      }
                      if (isSelected) {
                        onSelectCategory(category);
                        return;
                      }
                      setClickedCategoryId(category.id);
                      setClickPulseId(category.id);
                      window.setTimeout(() => {
                        setClickPulseId((curr) => (curr === category.id ? "" : curr));
                      }, 120);
                      onSelectCategory(category);
                    }}
                  />
                  {hasSubcategories && !isMobile ? (
                    <div
                      data-testid="storefront-subcategory-tree"
                      aria-hidden={!isExpanded}
                      className={cn(
                        "grid transition-[grid-template-rows,opacity,margin] duration-380 ease-apple",
                        isExpanded
                          ? "mt-1.5 mb-2 grid-rows-[1fr] opacity-100"
                          : "mt-0 mb-0 grid-rows-[0fr] opacity-0 pointer-events-none"
                      )}
                    >
                      <div className="min-h-0 overflow-hidden">
                        <SubcategorySlidingList
                          subItems={subItems}
                          isSelected={isSelected}
                          isExpanded={isExpanded}
                          selectedSubcategory={selectedSubcategory}
                          onPick={(subName) => {
                            if (isSelected) {
                              onSelectSubcategory?.(subName);
                            } else {
                              setClickedCategoryId(category.id);
                              onSelectCategory(category, subName);
                            }
                          }}
                        />
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
              );
            }) : null}
            {!isMobile && categories.length > 0 ? (
              <SecondarySlidingIndicator
                containerRef={containerRef}
                activeId={visualSelectionId}
                ready={!isLoading && !error && Boolean(visualSelectionId)}
                layoutKey={`${pageRoute}:${categories.map((c) => c.id).join(",")}:${expandedCategoryIds.join(",")}:${selectedSubcategory}`}
              />
            ) : null}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function SubcategorySlidingList({
  subItems,
  isSelected,
  isExpanded,
  selectedSubcategory,
  onPick,
}: {
  subItems: Array<{ name: string; slug: string; sort_order: number }>;
  isSelected: boolean;
  isExpanded: boolean;
  selectedSubcategory: string;
  onPick: (subName: string) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const [hoveredSubKey, setHoveredSubKey] = useState("");
  const activeIdx = isSelected
    ? subItems.findIndex(
        (sub) => normalizeSubcategoryMatch(selectedSubcategory) === normalizeSubcategoryMatch(sub.name)
      )
    : -1;

  useIsomorphicLayoutEffect(() => {
    const list = listRef.current;
    const indicator = indicatorRef.current;
    if (!list || !indicator) return;
    const sync = () => {
      if (activeIdx < 0 || !isExpanded) {
        indicator.style.opacity = "0";
        return;
      }
      const buttons = list.querySelectorAll<HTMLButtonElement>("button[data-sub-item]");
      const target = buttons[activeIdx];
      if (!target || target.offsetHeight <= 0) {
        indicator.style.opacity = "0";
        return;
      }
      indicator.style.transform = `translate3d(0, ${target.offsetTop}px, 0)`;
      indicator.style.height = `${target.offsetHeight}px`;
      if (indicator.dataset.ready !== "true") {
        indicator.getBoundingClientRect();
        indicator.dataset.ready = "true";
      }
      indicator.style.opacity = "1";
    };
    sync();
    const frame = requestAnimationFrame(sync);
    return () => cancelAnimationFrame(frame);
  }, [activeIdx, isExpanded, subItems.length]);

  return (
    <div
      ref={listRef}
      className={cn(
        "relative ml-6 space-y-1 border-l border-[#ead7c5] pl-2.5 py-0.5 transition-[transform,opacity] duration-360 ease-apple origin-top",
        isExpanded ? "translate-y-0 scale-100 opacity-100" : "-translate-y-2 scale-[0.985] opacity-0"
      )}
    >
      {subItems.map((sub, subIdx) => {
        const subActive = subIdx === activeIdx;
        const subKey = sub.slug || sub.name;
        return (
          <button
            key={subKey}
            data-sub-item={sub.name}
            type="button"
            tabIndex={isExpanded ? 0 : -1}
            style={{
              transitionDelay: isExpanded ? `${Math.min(subIdx * 28, 224)}ms` : "0ms",
              animationDelay: isExpanded ? `${40 + Math.min(subIdx * 28, 224)}ms` : undefined,
            }}
            onMouseEnter={() => setHoveredSubKey(subKey)}
            onMouseLeave={() => setHoveredSubKey((prev) => (prev === subKey ? "" : prev))}
            onFocus={() => setHoveredSubKey(subKey)}
            onBlur={() => setHoveredSubKey((prev) => (prev === subKey ? "" : prev))}
            onClick={() => onPick(sub.name)}
            className={cn(
              "group relative z-10 flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs sm:text-[13px] transition-[transform,opacity,background-color,color] duration-200 ease-apple",
              isExpanded ? "catalog-subitem-enter translate-y-0 opacity-100" : "-translate-y-1.5 opacity-0",
              subActive
                ? "font-bold text-[#ac5624]"
                : "font-medium text-slate-600 hover:translate-x-[2px] hover:bg-[#fff5eb]/65 hover:text-[#332920]"
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "relative grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full transition-all duration-300 ease-apple",
                subActive
                  ? "bg-orange-500/18 shadow-[0_0_0_2px_rgba(249,115,22,0.14)]"
                  : "bg-slate-200/55 group-hover:bg-orange-400/18"
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full transition-all duration-300 ease-apple",
                  subActive
                    ? "scale-110 bg-gradient-to-br from-[#fb923c] to-[#ea580c] shadow-[0_1px_4px_rgba(234,88,12,0.55)]"
                    : "bg-slate-400/80 group-hover:scale-110 group-hover:bg-[#f08338]"
                )}
              />
            </span>
            <HoverMarqueeText
              text={sub.name}
              hovered={hoveredSubKey === subKey}
              enabled={isExpanded}
              className="leading-snug"
            />
          </button>
        );
      })}
      <span
        ref={indicatorRef}
        aria-hidden="true"
        className="pointer-events-none !mt-0 block absolute left-2.5 right-0 top-0 z-0 rounded-xl border border-orange-400/30 border-l-[3px] border-l-orange-500 bg-gradient-to-r from-[#ffebd8]/95 to-[#fff7ef]/80 opacity-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_2px_8px_rgba(249,115,22,0.12)] transition-[transform,height,opacity] duration-320 ease-apple"
      />
    </div>
  );
}

function CategoryLoadingPlaceholder({ count }: { count: number }) {
  const widths = ["w-16 lg:w-28", "w-14 lg:w-24", "w-20 lg:w-32", "w-16 lg:w-24", "w-14 lg:w-28"];
  return (
    <div className="flex gap-2 overflow-hidden lg:block lg:space-y-2.5" role="status" aria-label="二级分类加载中，数量待确认">
      {Array.from({ length: count }).map((_, index) => (
        <div
          key={index}
          data-testid="catalog-secondary-skeleton-item"
          className="catalog-placeholder flex h-12 shrink-0 items-center gap-2.5 rounded-xl border px-3 py-2 lg:h-[70px] lg:gap-3 lg:px-3.5 lg:py-3"
          style={{ animationDelay: `${Math.min(index * 110, 660)}ms` }}
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-orange-50/90 lg:h-11 lg:w-11 lg:rounded-xl">
            <span className="h-2 w-2 rounded-full bg-[#ea580c]/35" />
          </div>
          <div className={cn("h-3.5 rounded-md bg-gradient-to-r from-[#f3e5d7] to-[#faf2ea]", widths[index % widths.length])} />
        </div>
      ))}
    </div>
  );
}

function CategoryButton({
  active,
  loading = false,
  hasSubcategories = false,
  expanded = false,
  category,
  disabled,
  isMobile = false,
  mobileExpanded = false,
  onIntent,
  onClick,
}: {
  active: boolean;
  loading?: boolean;
  hasSubcategories?: boolean;
  expanded?: boolean;
  category: DisplayCategory;
  disabled: boolean;
  isMobile?: boolean;
  mobileExpanded?: boolean;
  onIntent: () => void;
  onClick: () => void;
}) {
  const Icon = category.displayIcon ? iconMap[category.displayIcon] : KeyRound;
  const [hovered, setHovered] = useState(false);

  if (isMobile) {
    return (
      <button
        onMouseEnter={onIntent}
        onFocus={onIntent}
        type="button"
        aria-pressed={active}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          interactiveButtonClass,
          "relative flex w-full flex-col items-center justify-center rounded-xl px-1.5 py-2 text-center transition-colors [-webkit-tap-highlight-color:transparent]",
          active
            ? "border border-orange-300 bg-orange-50 font-bold text-primary shadow-xs"
            : "border border-orange-100/60 bg-white/85 text-slate-700 hover:bg-slate-50"
        )}
      >
        <OptionLoadingSpinner active={loading} size="sm" className="absolute right-1 top-1" />
        {category.displayCode ? (
          <RegionFlagBadge code={category.displayCode} label={category.name} size="md" active={active} />
        ) : category.displayImage ? (
          <span
            className={cn(
              "relative grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-[24%] bg-transparent ring-1 ring-inset ring-black/[0.08] transition-all duration-200",
              active
                ? "scale-[1.03] shadow-[0_7px_13px_-7px_rgba(216,90,22,0.36),0_2px_5px_-2px_rgba(15,23,42,0.14)] ring-orange-400/45"
                : "shadow-[0_5px_10px_-6px_rgba(15,23,42,0.22),0_2px_4px_-2px_rgba(15,23,42,0.12)]"
            )}
          >
            <img
              src={category.displayImage}
              alt={category.name}
              loading="eager"
              fetchPriority="high"
              decoding="sync"
              onError={(event) => setProductImageFallback(event.currentTarget)}
              className="h-full w-full scale-[1.04] object-cover"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-[24%] bg-gradient-to-br from-white/25 via-transparent to-black/[0.08] ring-1 ring-inset ring-white/20"
            />
          </span>
        ) : (
          <div
            className={cn(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-all duration-200",
              active
                ? "bg-gradient-to-br from-[#f38d42] to-[#d85a16] text-white shadow-[0_6px_14px_-5px_rgba(216,90,22,0.55),inset_0_1px_0_rgba(255,255,255,0.38)]"
                : "border border-orange-200/75 bg-gradient-to-br from-white to-orange-50/90 text-[#c9581a] shadow-[inset_0_1px_0_#fff,0_4px_10px_-6px_rgba(125,78,38,0.28)]"
            )}
          >
            <Icon className="h-4 w-4" strokeWidth={2} />
          </div>
        )}
        <span
          className={cn(
            "mt-1 line-clamp-2 w-full break-words text-center text-[10px] leading-tight",
            active ? "font-bold text-primary" : "font-semibold text-slate-800"
          )}
        >
          {category.name}
        </span>
      </button>
    );
  }

  return (
    <button
      onMouseEnter={() => {
        setHovered(true);
        onIntent();
      }}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => {
        setHovered(true);
        onIntent();
      }}
      onBlur={() => setHovered(false)}
      type="button"
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        interactiveButtonClass,
        selectionMotion.item,
        "flex items-center justify-between gap-1.5 rounded-[14px] px-2.5 py-2 text-left disabled:cursor-default lg:w-full lg:px-2.5 lg:py-2.5 [-webkit-tap-highlight-color:transparent] transition-colors duration-200",
        active
          ? "border border-transparent bg-transparent text-[#ac5624] font-bold"
          : "border border-slate-100/80 bg-white/75 text-foreground hover:border-orange-200/55 hover:bg-[#fff7f0]/85"
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2 lg:gap-2.5">
        {category.displayCode ? (
          <RegionFlagBadge code={category.displayCode} label={category.name} size="lg" active={active} />
        ) : category.displayImage ? (
          <span
            className={cn(
              "relative grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-[24%] bg-transparent ring-1 ring-inset ring-black/[0.08] transition-all duration-200 lg:h-9 lg:w-9",
              active
                ? "scale-[1.03] shadow-[0_7px_14px_-7px_rgba(216,90,22,0.36),0_3px_6px_-3px_rgba(15,23,42,0.14)] ring-orange-400/45"
                : "shadow-[0_6px_12px_-6px_rgba(15,23,42,0.22),0_2px_4px_-2px_rgba(15,23,42,0.12)] group-hover:scale-[1.03]"
            )}
          >
            <img
              src={category.displayImage}
              alt={category.name}
              loading="eager"
              fetchPriority="high"
              decoding="sync"
              onError={(event) => setProductImageFallback(event.currentTarget)}
              className="h-full w-full scale-[1.04] object-cover"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-[24%] bg-gradient-to-br from-white/25 via-transparent to-black/[0.08] ring-1 ring-inset ring-white/20"
            />
          </span>
        ) : (
          <div
            className={cn(
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-all duration-200 lg:h-9 lg:w-9 lg:rounded-[12px]",
              active
                ? "bg-gradient-to-br from-[#f38d42] to-[#d85a16] text-white shadow-[0_8px_18px_-7px_rgba(216,90,22,0.58),inset_0_1px_0_rgba(255,255,255,0.4)]"
                : "border border-orange-200/75 bg-gradient-to-br from-white via-[#fffcf8] to-[#ffefe0]/85 text-[#c9581a] shadow-[inset_0_1px_0_#fff,0_5px_12px_-7px_rgba(125,78,38,0.3)]"
            )}
          >
            <Icon className="h-4 w-4 lg:h-4.5 lg:w-4.5" strokeWidth={1.95} />
          </div>
        )}
        <span
          title={category.name}
          className="min-w-0 flex-1 whitespace-normal break-words text-left text-xs font-semibold leading-[1.3] sm:text-[13px] lg:text-[13.5px]"
        >
          {category.name}
        </span>
      </div>
      <div className="relative flex h-4 w-4 shrink-0 items-center justify-center">
        {hasSubcategories ? (
          <ChevronDown
            className={cn(
              "hidden h-4 w-4 shrink-0 lg:block transition-transform duration-300 ease-spring-pop",
              active ? "text-primary" : "text-muted-foreground/60",
              !expanded && "-rotate-90",
              loading && "opacity-0"
            )}
          />
        ) : (
          <ChevronRight className={cn("hidden h-4 w-4 shrink-0 lg:block transition-[opacity,transform] duration-200 ease-out", active ? "text-primary" : "text-muted-foreground/60", loading && "opacity-0")} />
        )}
        {loading && (
          <div className="absolute inset-0 flex items-center justify-center">
            <OptionLoadingSpinner active size="sm" />
          </div>
        )}
      </div>
    </button>
  );
}

function ProductPanel({
  pageRoute,
  localePrefix = "",
  activeCategory,
  fallbackHeading = "",
  headingOverride,
  introText,
  bottomSeoNode,
  selectedSubcategory = "",
  availableSubcategories = [],
  onSelectSubcategory,
  currencySymbol,
  draftSearch,
  appliedSearch,
  error,
  isLoading,
  loadedProductKey,
  loadedCategoryId,
  selectedCategoryId,
  routeCategoryKey,
  currentProductKey,
  knownProductCount,
  knownRouteProductCount,
  products,
  routePendingTarget,
  productListTopRef,
  showStock,
  hideSales = false,
  total,
  hasMore = false,
  isLoadingMore = false,
  loadMoreError = false,
  inStockOnly,
  sortMode,
  onInStockOnlyChange,
  onSortModeChange,
  onLoadMore,
  restoreScrollTop = null,
  onScrollTopRestored,
  onPersistScrollTop,
  onDraftSearchChange,
  onResetFilters,
  onSearchSubmit,
  onRetry,
  onOpenProduct,
  activeModalProductId,
}: {
  pageRoute: string;
  localePrefix?: string;
  activeCategory: DisplayCategory | null;
  fallbackHeading?: string;
  headingOverride?: string;
  introText?: string;
  bottomSeoNode?: ReactNode;
  selectedSubcategory?: string;
  availableSubcategories?: Array<{ name: string; slug: string; sort_order: number }>;
  onSelectSubcategory?: (subName: string) => void;
  currencySymbol: string;
  draftSearch: string;
  appliedSearch: string;
  error: string;
  isLoading: boolean;
  loadedProductKey: string;
  loadedCategoryId: string;
  selectedCategoryId: string;
  routeCategoryKey: string;
  currentProductKey: string;
  knownProductCount: number | undefined;
  knownRouteProductCount: number | undefined;
  products: Product[];
  routePendingTarget: string;
  productListTopRef: RefObject<HTMLDivElement>;
  showStock: boolean;
  hideSales?: boolean;
  total: number;
  hasMore?: boolean;
  isLoadingMore?: boolean;
  loadMoreError?: boolean;
  inStockOnly: boolean;
  sortMode: "recommended" | "sales" | "price_asc" | "price_desc";
  onInStockOnlyChange: (next: boolean) => void;
  onSortModeChange: (next: "recommended" | "sales" | "price_asc" | "price_desc") => void;
  onLoadMore: () => void;
  restoreScrollTop?: number | null;
  onScrollTopRestored?: () => void;
  onPersistScrollTop?: (scrollTop: number) => void;
  onDraftSearchChange: (query: string) => void;
  onResetFilters: () => void;
  onSearchSubmit: () => void;
  onRetry: () => void;
  onOpenProduct?: (slugOrId: string, product?: Product) => void;
  activeModalProductId?: string | null;
}) {
  const [selectedProductId, setSelectedProductId] = useState("");
  const [routeStalled, setRouteStalled] = useState(false);
  const [scrollEdges, setScrollEdges] = useState({ top: false, bottom: false });
  const { isMobile } = useMobileStorefront();
  useEffect(() => {
    if (!activeModalProductId) {
      setSelectedProductId("");
    }
  }, [activeModalProductId]);
  useEffect(() => {
    setRouteStalled(false);
    if (!routePendingTarget) return;
    const timer = window.setTimeout(() => setRouteStalled(true), 10000);
    return () => window.clearTimeout(timer);
  }, [routePendingTarget]);
  const { containerRef, centerItem } = useProgressiveWheelMotion({
    activeId: selectedProductId,
    contentKey: loadedProductKey,
    resetKey: activeCategory?.id,
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el || isMobile) {
      setScrollEdges({ top: false, bottom: false });
      return;
    }
    const updateEdges = () => {
      const top = el.scrollTop > 8;
      const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 8;
      setScrollEdges((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }));
    };
    updateEdges();
    el.addEventListener("scroll", updateEdges, { passive: true });
    const ro = new ResizeObserver(updateEdges);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", updateEdges);
      ro.disconnect();
    };
  }, [containerRef, products.length, isMobile, loadedProductKey]);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const sortDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || restoreScrollTop === null) return;
    const raf = window.requestAnimationFrame(() => {
      el.scrollTop = Math.max(0, restoreScrollTop);
      onScrollTopRestored?.();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [containerRef, restoreScrollTop, loadedProductKey, onScrollTopRestored]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !onPersistScrollTop) return;
    const onScroll = () => onPersistScrollTop(el.scrollTop);
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [containerRef, onPersistScrollTop]);

  useEffect(() => {
    const sentinel = loadMoreSentinelRef.current;
    const root = containerRef.current;
    if (!sentinel || !hasMore || isLoading || isLoadingMore || loadMoreError) return;
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          onLoadMore();
        }
      },
      { root: isMobile ? null : root, rootMargin: "260px 0px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [containerRef, hasMore, isLoading, isLoadingMore, loadMoreError, isMobile, onLoadMore, products.length]);

  useEffect(() => {
    if (!sortMenuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (sortDropdownRef.current && !sortDropdownRef.current.contains(event.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [sortMenuOpen]);

  const sortOptions = useMemo(() => {
    const base: Array<{ value: "recommended" | "sales" | "price_asc" | "price_desc"; label: string; desc: string }> = [
      { value: "recommended", label: "推荐排序", desc: "综合热销与常用推荐" },
      { value: "sales", label: "按销量排序", desc: "热销商品优先展示" },
      { value: "price_asc", label: "价格从低到高", desc: "按起售价由低到高排列" },
      { value: "price_desc", label: "价格从高到低", desc: "按起售价由高到低排列" },
    ];
    return hideSales ? base.filter((o) => o.value !== "sales") : base;
  }, [hideSales]);

  const currentSortOption = sortOptions.find((o) => o.value === sortMode) ?? sortOptions[0];

  const routeMatchesCategory =
    !routeCategoryKey ||
    Boolean(activeCategory && matchCategoryByRouteKey(activeCategory, routeCategoryKey));
  const resultReady = !isLoading && !routePendingTarget && !!activeCategory &&
    selectedCategoryId === activeCategory.id && loadedCategoryId === activeCategory.id &&
    loadedProductKey === currentProductKey && routeMatchesCategory;

  const categoryMismatch = Boolean(activeCategory && loadedCategoryId && loadedCategoryId !== activeCategory.id);
  const currentProducts = useMemo(() => {
    if (categoryMismatch || products.length === 0) return [];
    const list = inStockOnly
      ? products.filter((p) => p.stockStatus !== "out-of-stock")
      : products;
    if (sortMode === "recommended") {
      return list;
    }
    const effectivePrice = (p: Product) => {
      const minPrice = Number(p.metadata?.minPrice ?? p.price);
      return Number.isFinite(minPrice) ? minPrice : Number(p.price ?? 0);
    };
    const effectiveSales = (p: Product) => {
      const rawSales = Number(p.metadata?.salesCount ?? 0);
      return computeProductSalesCount({
        id: p.id,
        slug: typeof p.metadata?.slug === "string" ? p.metadata.slug : p.id,
        name: p.name,
        category: `${activeCategory?.name ?? ""} ${p.categoryLabel ?? ""}`,
        price: p.price,
        explicitSales: rawSales > 0 ? rawSales : null,
      });
    };
    return [...list].sort((a, b) => {
      const aOut = a.stockStatus === "out-of-stock" ? 1 : 0;
      const bOut = b.stockStatus === "out-of-stock" ? 1 : 0;
      if (aOut !== bOut) return aOut - bOut;
      if (sortMode === "sales") return effectiveSales(b) - effectiveSales(a);
      if (sortMode === "price_asc") return effectivePrice(a) - effectivePrice(b);
      if (sortMode === "price_desc") return effectivePrice(b) - effectivePrice(a);
      return 0;
    });
  }, [categoryMismatch, products, inStockOnly, sortMode, activeCategory?.name]);

  const resultText = resultReady
    ? String(total)
    : products.length > 0
      ? String(total || currentProducts.length)
      : "/";

  return (
    <Card data-testid="storefront-product-list" data-catalog-route={pageRoute} data-catalog-page-ready={resultReady && !error ? "true" : "false"} aria-busy={isLoading} className={cn("min-h-0 overflow-hidden border-[#ead8c8] bg-transparent bg-[linear-gradient(155deg,rgba(255,255,255,0.52),rgba(255,250,245,0.48))] shadow-[0_14px_40px_-20px_rgba(133,82,43,0.26),inset_0_1px_0_rgba(255,255,255,0.62)] [contain:layout_style] lg:h-full", isMobile && "!h-full !max-h-full !overflow-hidden !rounded-2xl flex flex-col")}>
      <CardContent className={cn(productPanelContentClassName, isMobile && "!p-2 !h-full !min-h-0 !overflow-hidden flex flex-col")}>
        <div ref={productListTopRef} className={cn("mb-2 flex min-w-0 flex-col justify-between gap-2 sm:mb-3 sm:gap-2.5", !isMobile && "2xl:flex-row 2xl:items-start")}>
          <div className={cn("flex min-w-0 flex-col gap-1", !isMobile && "2xl:min-w-0 2xl:flex-1 2xl:max-w-[560px]")}>
            <div className={cn("flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1", !isMobile && "2xl:flex-col 2xl:items-start 2xl:gap-1.5")}>
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                <h1 className={cn("min-h-6 min-w-0 break-keep text-base font-bold leading-snug sm:min-h-7 sm:text-xl", !headingOverride && "sm:whitespace-nowrap", resultReady && "catalog-title-enter")}>
                  {headingOverride || activeCategory?.name || fallbackHeading}
                </h1>
                {selectedSubcategory ? (
                  <span className="inline-flex max-w-full items-center truncate rounded-full border border-[#e6a679]/60 bg-[#fef0e4] px-2.5 py-0.5 text-xs font-bold text-[#c85e22]">
                    {selectedSubcategory}
                  </span>
                ) : null}
              </div>
              <div data-testid="catalog-product-result-bar" className="flex min-h-4 shrink-0 items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground xl:gap-2">
                <span data-testid="catalog-product-result-dot" className="h-2.5 w-2.5 shrink-0 rounded-full bg-green-500" />
                <span className="whitespace-nowrap">
                  {resultText === "/" ? "商品加载中..." : `当前 ${resultText} 个商品`}
                </span>
              </div>
            </div>
            {introText ? (
              <p className="max-w-[560px] line-clamp-2 text-xs leading-5 text-slate-600">
                {introText}
              </p>
            ) : null}
          </div>
          <div className={cn("flex w-full min-w-0 flex-wrap items-center gap-2", !isMobile && "2xl:min-w-0 2xl:max-w-[700px] 2xl:flex-1 2xl:justify-end")}>
            <div className="relative min-w-[140px] flex-1 sm:min-w-[160px]">
              <Search className={cn("pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-[#7d6355]", isMobile ? "h-3.5 w-3.5" : "left-3.5 sm:left-4 h-4 w-4")} />
              <MarqueePlaceholderInput
                disabled={Boolean(routePendingTarget)}
                value={draftSearch}
                onChange={(event) => onDraftSearchChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") onSearchSubmit();
                }}
                placeholder="搜索商品或规格"
                className={cn(
                  "rounded-lg border-[#ead9cc] bg-[#fffaf6] text-base text-[#6f5a4d] placeholder:text-[#8a6f60] focus-visible:ring-primary/25 md:text-sm",
                  isMobile ? "h-[34px] pl-9 pr-7" : "h-10 pl-10 pr-8 sm:pl-11"
                )}
                overlayClassName={cn(
                  "text-[#8a6f60]",
                  isMobile ? "pl-9 pr-7 text-xs" : "pl-10 pr-8 sm:pl-11 text-sm"
                )}
              />
              {draftSearch ? (
                <button
                  type="button"
                  aria-label="清空搜索关键词"
                  onClick={() => onDraftSearchChange("")}
                  className="absolute right-2.5 top-1/2 z-10 -translate-y-1/2 rounded-full p-0.5 text-[#9a7d6c] transition hover:bg-orange-100/70 hover:text-[#c85e22]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
            <Button
              type="button"
              disabled={Boolean(routePendingTarget)}
              onClick={onSearchSubmit}
              className={cn(
                "shrink-0 rounded-lg bg-[#df7334] font-medium hover:bg-[#d7672a]",
                isMobile ? "h-[34px] min-w-14 px-3 text-xs" : "h-10 min-w-[68px] px-3.5 text-sm sm:min-w-[76px]"
              )}
            >
              搜索
            </Button>

            <label
              className={cn(
                "flex shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-xl border border-[#ead9cc] bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:border-orange-300 hover:bg-orange-50/40",
                isMobile ? "h-[34px]" : "h-10 px-3"
              )}
            >
              <input
                type="checkbox"
                checked={inStockOnly}
                onChange={(event) => onInStockOnlyChange(event.target.checked)}
                className="h-3.5 w-3.5 accent-[#df7334]"
              />
              <span>仅看有货</span>
            </label>

            <div ref={sortDropdownRef} className={cn("relative z-30 shrink-0", isMobile && "ml-auto")}>
              <button
                type="button"
                aria-haspopup="listbox"
                aria-expanded={sortMenuOpen}
                aria-label="排序方式"
                onClick={() => setSortMenuOpen((open) => !open)}
                className={cn(
                  "flex max-w-full items-center gap-1.5 whitespace-nowrap rounded-xl border px-2.5 text-xs font-semibold transition-all duration-200",
                  isMobile ? "h-[34px]" : "h-10 px-3",
                  sortMenuOpen
                    ? "border-[#df7334] bg-[#fff3e8] text-[#c85e22] shadow-sm ring-2 ring-[#df7334]/15"
                    : "border-orange-200/90 bg-gradient-to-b from-[#fffaf5] to-[#fff2e6] text-[#c85e22] hover:border-[#df7334]/70 hover:shadow-xs"
                )}
              >
                <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-[#df7334]" />
                <span className="hidden text-[#9a552b] 2xl:inline">排序：</span>
                <span className="whitespace-nowrap font-bold">{currentSortOption.label}</span>
                <ChevronDown
                  className={cn(
                    "ml-0.5 h-3.5 w-3.5 shrink-0 text-[#c85e22]/80 transition-transform duration-300 ease-apple",
                    sortMenuOpen && "rotate-180"
                  )}
                />
              </button>

              <div
                role="listbox"
                aria-label="排序选项"
                className={cn(
                  "absolute right-0 top-[calc(100%+8px)] w-52 max-w-[calc(100vw-32px)] origin-top-right rounded-2xl border border-orange-100/90 bg-white/95 p-1.5 shadow-[0_18px_42px_-12px_rgba(124,72,32,0.22),0_4px_12px_-4px_rgba(15,23,42,0.06)] ring-1 ring-white/90 backdrop-blur-xl transition-all duration-300 ease-apple",
                  sortMenuOpen
                    ? "pointer-events-auto translate-y-0 scale-100 opacity-100"
                    : "pointer-events-none -translate-y-1.5 scale-95 opacity-0"
                )}
              >
                {sortOptions.map((option) => {
                  const active = sortMode === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onClick={() => {
                        onSortModeChange(option.value);
                        setSortMenuOpen(false);
                      }}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left transition-all duration-150",
                        active
                          ? "bg-gradient-to-r from-[#fde8d7] to-[#fff5ec] text-[#c85e22] shadow-2xs"
                          : "text-slate-700 hover:bg-orange-50/70 hover:text-[#b4531a]"
                      )}
                    >
                      <span className="min-w-0">
                        <span className="block text-xs font-bold leading-snug">{option.label}</span>
                        <span className="mt-0.5 block text-[10.5px] leading-tight text-slate-400">
                          {option.desc}
                        </span>
                      </span>
                      {active ? (
                        <span className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full bg-[#df7334] text-white">
                          <Check className="h-3 w-3" />
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {isMobile && availableSubcategories.length >= 2 && onSelectSubcategory ? (
          <div className="mb-2 flex items-center gap-1.5 overflow-x-auto pb-1">
            {availableSubcategories.map((sub) => {
              const subActive = normalizeSubcategoryMatch(selectedSubcategory) === normalizeSubcategoryMatch(sub.name);
              return (
                <button
                  key={sub.slug || sub.name}
                  type="button"
                  onClick={() => onSelectSubcategory(sub.name)}
                  className={cn(
                    "shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors",
                    subActive
                      ? "border-[#e6a679] bg-[#fef0e4] text-[#c85e22]"
                      : "border-slate-200 bg-white text-slate-600"
                  )}
                >
                  {sub.name}
                </button>
              );
            })}
          </div>
        ) : null}

        {routePendingTarget && routeStalled ? (
          <div className="mb-3 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-slate-700">
            <p className="font-medium">目标分类仍在加载。</p>
            <button type="button" className="mt-2 font-semibold text-primary underline" onClick={() => { clearCatalogRoutePending(); window.location.assign(routePendingTarget); }}>重试加载目标分类</button>
          </div>
        ) : null}
        {error ? (
          <div data-nosnippet className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
            <button type="button" className="ml-3 font-semibold underline" onClick={onRetry}>
              重试
            </button>
          </div>
        ) : isLoading && currentProducts.length === 0 ? (
          knownProductCount === 0 ? null : (
            <ProductSkeleton
              count={knownProductCount !== undefined ? Math.min(Math.max(knownProductCount, 1), 10) : 3}
            />
          )
        ) : currentProducts.length === 0 ? (
          <div className="min-h-0 flex-1 overflow-y-auto sidebar-scroll">
            <ProductEmptyState search={appliedSearch} onResetFilters={onResetFilters} />
            {bottomSeoNode}
          </div>
        ) : (
          <div className={cn("relative min-h-[260px] flex-1 lg:min-h-0 lg:overflow-hidden", isMobile && "!min-h-0 !flex-1 !overflow-hidden")}>
            <div
              ref={containerRef}
              data-wheel-container="products"
              style={
                !isMobile
                  ? ({
                      "--scroll-fade-top": scrollEdges.top ? "26px" : "0px",
                      "--scroll-fade-bottom": scrollEdges.bottom ? "32px" : "0px",
                    } as CSSProperties)
                  : undefined
              }
              className={cn("relative min-h-0 space-y-2.5 px-1 py-1 lg:h-full lg:overflow-y-auto lg:px-1.5 lg:pr-2 lg:sidebar-scroll", !isMobile && "scroll-fade-y", isMobile && "!h-full !overflow-y-auto overscroll-y-contain touch-pan-y [-webkit-overflow-scrolling:touch] !px-0 !space-y-1.5 !pb-6")}
            >
              {currentProducts.map((product, index) => (
                <div key={`${loadedProductKey || activeCategory?.id || "list"}-${product.id}`} data-analytics-product={product.id} data-wheel-item={product.id} className="catalog-wheel-item">
                  <div>
                    <ProductRowCompact
                      product={product}
                      category={activeCategory}
                      localePrefix={localePrefix}
                      currencySymbol={currencySymbol}
                      showStock={showStock}
                      hideSales={hideSales}
                      disabled={false}
                      selected={selectedProductId === product.id}
                      isMobile={isMobile}
                      priority={index < 8}
                      onSelect={() => {
                        setSelectedProductId(product.id);
                        centerItem(product.id);
                      }}
                      onOpenProduct={onOpenProduct}
                    />
                  </div>
                </div>
              ))}
              {hasMore ? (
                <div ref={loadMoreSentinelRef} className="flex flex-col items-center justify-center gap-2 py-4">
                  <button
                    type="button"
                    disabled={isLoadingMore}
                    onClick={onLoadMore}
                    className="inline-flex items-center gap-2 rounded-full border border-[#e6a679]/70 bg-white/95 px-5 py-2 text-xs font-semibold text-[#b4531a] shadow-xs transition hover:border-[#df7334] hover:bg-[#fff5eb] disabled:cursor-wait disabled:opacity-75"
                  >
                    {isLoadingMore ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#df7334]" />
                        <span>正在加载更多…（已展示 {products.length} / {total} 个）</span>
                      </>
                    ) : loadMoreError ? (
                      <span>加载失败，点击重试（已展示 {products.length} / {total} 个）</span>
                    ) : (
                      <span>加载更多（已展示 {products.length} / {total} 个）</span>
                    )}
                  </button>
                </div>
              ) : products.length > CATALOG_PAGE_SIZE ? (
                <div className="py-3 text-center text-xs text-muted-foreground">
                  已展示全部 {total || products.length} 个商品
                </div>
              ) : null}
              {bottomSeoNode}
            </div>
          </div>
        )}

      </CardContent>
    </Card>
  );
}

let activeNavigationTimer: number | null = null;
let navCancelListenersAttached = false;

function clearActiveNavigationTimer() {
  if (activeNavigationTimer !== null && typeof window !== "undefined") {
    window.clearTimeout(activeNavigationTimer);
    activeNavigationTimer = null;
  }
}

function safeNavigate(router: any, href: string, categoryId?: string) {
  if (typeof window === "undefined") return;
  if (!navCancelListenersAttached) {
    navCancelListenersAttached = true;
    window.addEventListener("popstate", clearActiveNavigationTimer);
    window.addEventListener("pagehide", clearActiveNavigationTimer);
  }
  window.dispatchEvent(new CustomEvent("jianlian:start-top-loading"));
  window.dispatchEvent(
    new CustomEvent("jianlian:product-navigation-start", {
      detail: { categoryId: categoryId || "" },
    })
  );
  clearActiveNavigationTimer();
  const originHref = window.location.href;
  const targetPath = href.split("?")[0];
  activeNavigationTimer = window.setTimeout(() => {
    activeNavigationTimer = null;
    if (window.location.href === originHref && window.location.pathname !== targetPath) {
      window.location.assign(href);
    }
  }, 2400);

  try {
    router.push(href);
  } catch {
    clearActiveNavigationTimer();
    window.location.assign(href);
  }
}

function ProductRow({ currencySymbol, product, showStock, localePrefix = "" }: { currencySymbol: string; product: Product; showStock: boolean; localePrefix?: string }) {
  const router = useRouter();
  const stock = product.stock ?? 0;
  const imageSrc = resolveProductImageSrc(product.imageUrl, product);
  const displayName = formatStorefrontProductName(product.name, product);
  const resolvedDescription = resolveProductCardDescription(product);
  const minPrice = Number(product.metadata?.minPrice ?? product.price);
  const maxPrice = Number(product.metadata?.maxPrice ?? product.price);
  const matchedSkuPrice = Number(product.metadata?.matchedSkuPrice ?? 0);
  const hasSkus = Boolean(product.metadata?.hasSkus);
  const priceText = Number.isFinite(matchedSkuPrice) && matchedSkuPrice > 0
    ? `${currencySymbol}${matchedSkuPrice.toFixed(2)}`
    : hasSkus && maxPrice > minPrice
      ? `${currencySymbol}${minPrice.toFixed(2)} ~ ${currencySymbol}${maxPrice.toFixed(2)}`
      : `${currencySymbol}${product.price.toFixed(2)}`;

  const publicTargetSlugOrId = toPublicProductSlug(product.slug) || product.id;
  const productDetailHref = `${localePrefix}/products/${encodeURIComponent(publicTargetSlugOrId)}`;

  return (
    <a
      href={productDetailHref}
      data-catalog-card
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        const href = checkoutHref(publicTargetSlugOrId, typeof window !== "undefined" ? window.location.pathname + window.location.search : "");
        safeNavigate(router, href);
      }}
      className={cn(compactProductRowClassName, selectionMotion.item, catalogMotion.card, "group block")}
    >
      <div className="flex h-full min-w-0 items-center gap-5">
        <img data-selection-icon src={imageSrc} alt={displayName} onError={(event) => setProductImageFallback(event.currentTarget)} className="h-12 w-12 shrink-0 rounded-xl bg-white object-cover" />
        <div className="min-w-0 flex-1 text-left">
          <div data-selection-title className="line-clamp-1 text-base font-semibold text-slate-700">{displayName}</div>
          {resolvedDescription ? <div className="mt-1 line-clamp-1 text-xs text-muted-foreground">{resolvedDescription}</div> : null}
          <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
            <span>{product.deliveryLabel}</span>

          </div>
        </div>
        {showStock && product.stockStatus !== "out-of-stock" ? (
          <div className="hidden shrink-0 items-center gap-2 text-sm text-slate-600 md:flex">
            {(() => {
              const sd = getPublicStockDisplay(stock, { metadata: product.metadata });
              return (
                <span className={cn("rounded-full border px-2 py-0.5 text-xs font-semibold", sd.badgeClassName)}>
                  {sd.label}
                </span>
              );
            })()}
          </div>
        ) : null}
        <div className={cn("shrink-0 text-lg font-bold", product.stockStatus === "out-of-stock" ? "text-slate-400" : "text-slate-950")}>
          {product.stockStatus === "out-of-stock" ? "暂无库存" : priceText}
        </div>
      </div>
    </a>
  );
}

function CatalogProductIcon({ product, category, isMobile, priority = false }: { product: Product; category: DisplayCategory | null; isMobile?: boolean; priority?: boolean }) {
  const [failed, setFailed] = useState<string[]>([]);
  const ownImage = resolveProductImageSrc(product.imageUrl?.trim(), {
    ...product,
    categoryLabel: product.categoryLabel || category?.name,
    categorySlug: category?.slug,
  });
  const source = [ownImage, category?.displayImage].find(value => value && !failed.includes(value));
  const Icon = category?.displayIcon ? iconMap[category.displayIcon] : KeyRound;
  const sizeClass = isMobile ? "h-9 w-9 shrink-0 rounded-[24%]" : "h-12 w-12 shrink-0 rounded-[24%]";
  const pxSize = isMobile ? 36 : 48;
  const iconSizeClass = isMobile ? "h-4.5 w-4.5 text-primary" : "h-6 w-6 text-primary";
  return source ? (
    <span
      data-selection-icon
      className={cn(
        sizeClass,
        "relative grid place-items-center overflow-hidden bg-[#f6ede3]/75 ring-1 ring-inset ring-black/[0.07] shadow-[0_6px_12px_-6px_rgba(15,23,42,0.22),0_2px_4px_-2px_rgba(15,23,42,0.12)] transition-transform duration-200 group-hover:scale-[1.04]"
      )}
    >
      <img
        src={source}
        alt={product.name}
        width={pxSize}
        height={pxSize}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding={priority ? "sync" : "async"}
        className="h-full w-full scale-[1.04] object-cover"
        onError={() => setFailed(values => [...values, source])}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[24%] bg-gradient-to-br from-white/25 via-transparent to-black/[0.08] ring-1 ring-inset ring-white/20"
      />
    </span>
  ) : (
    <span
      data-selection-icon
      className={cn(
        "flex items-center justify-center border border-orange-200/75 bg-gradient-to-br from-white via-[#fffcf8] to-[#ffefe0]/85 shadow-[inset_0_1px_0_#fff,0_6px_12px_-7px_rgba(125,78,38,0.28)]",
        sizeClass
      )}
    >
      <Icon className={iconSizeClass} aria-label={category?.name || "商品"} />
    </span>
  );
}

function ProductRowCompact({ currencySymbol, product, category, showStock, hideSales = false, disabled, selected, isMobile = false, priority = false, localePrefix = "", onSelect, onOpenProduct }: { currencySymbol: string; product: Product; category: DisplayCategory | null; showStock: boolean; hideSales?: boolean; disabled: boolean; selected: boolean; isMobile?: boolean; priority?: boolean; localePrefix?: string; onSelect: () => void; onOpenProduct?: (slugOrId: string, product?: Product) => void }) {
  const router = useRouter();
  const stock = Number(product.stock ?? 0);
  const rawSales = Number(product.metadata?.salesCount ?? 0);
  const salesCount = hideSales
    ? 0
    : computeProductSalesCount({
        id: product.id,
        slug: typeof product.metadata?.slug === "string" ? product.metadata.slug : product.id,
        name: product.name,
        category: `${category?.name ?? ""} ${product.categoryLabel ?? ""}`,
        price: product.price,
        explicitSales: rawSales > 0 ? rawSales : null,
      });
  const minPrice = Number(product.metadata?.minPrice ?? product.price);
  const maxPrice = Number(product.metadata?.maxPrice ?? product.price);
  const matchedSkuPrice = Number(product.metadata?.matchedSkuPrice ?? 0);
  const hasSkus = Boolean(product.metadata?.hasSkus);
  const rawStockDisplay = getPublicStockDisplay(stock, { metadata: product.metadata });
  const hasStock = rawStockDisplay.available && (product.stockStatus !== "out-of-stock" || rawStockDisplay.code === "preorder");
  const stockDisplay = hasStock ? rawStockDisplay : getPublicStockDisplay(0, { metadata: product.metadata });
  const priceText = Number.isFinite(matchedSkuPrice) && matchedSkuPrice > 0
    ? `${currencySymbol}${matchedSkuPrice.toFixed(2)}`
    : hasSkus && maxPrice > minPrice
      ? `${currencySymbol}${minPrice.toFixed(2)} ~ ${currencySymbol}${maxPrice.toFixed(2)}`
      : `${currencySymbol}${product.price.toFixed(2)}`;
  const displayName = formatStorefrontProductName(product.name, {
    ...product,
    categoryLabel: product.categoryLabel || category?.name,
    categorySlug: category?.slug,
  });
  const resolvedDescription = resolveProductCardDescription(product);

  const [hovered, setHovered] = useState(false);

  const handleCardHover = () => {
    setHovered(true);
    rememberProductCardPreview(product);
  };

  const targetSlugOrId = toPublicProductSlug(product.slug) || product.id;
  const productDetailHref = `${localePrefix}/products/${encodeURIComponent(targetSlugOrId)}`;

  const handleCardClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (disabled) {
      event.preventDefault();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      rememberProductCardPreview(product);
      return;
    }
    event.preventDefault();
    onSelect();
    rememberProductCardPreview(product);
    if (onOpenProduct) {
      onOpenProduct(targetSlugOrId, product);
      return;
    }
    const href = checkoutHref(
      targetSlugOrId,
      typeof window !== "undefined" ? window.location.pathname + window.location.search : ""
    );
    safeNavigate(router, href, category?.id);
  };

  if (isMobile) {
    return (
      <a
        href={productDetailHref}
        aria-disabled={disabled || undefined}
        data-catalog-card
        data-selected={selected ? "true" : undefined}
        data-analytics-product={product.id}
        onClick={handleCardClick}
        className={cn(
          compactProductRowClassName,
          selectionMotion.item,
          catalogMotion.card,
          "group block !h-auto !px-2.5 !py-2 shadow-[0_1px_6px_-2px_rgba(91,62,38,0.12)] rounded-xl"
        )}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <CatalogProductIcon product={product} category={category} isMobile={isMobile} priority={priority} />
          <div className="min-w-0 flex-1 text-left">
            <div data-selection-title className="min-w-0 text-[13px] font-bold leading-snug text-slate-900">
              {isMobile ? (
                <span className="line-clamp-2 break-words">{displayName}</span>
              ) : (
                <HoverMarqueeText text={displayName} autoScroll={false} enabled={false} />
              )}
            </div>
            {resolvedDescription ? (
              isMobile ? (
                <p className="mt-0.5 line-clamp-1 truncate text-[11px] leading-tight text-slate-500">
                  {resolvedDescription}
                </p>
              ) : (
                <HoverMarqueeText
                  text={resolvedDescription}
                  autoScroll={false}
                  enabled={false}
                  className="mt-0.5 text-[11px] leading-tight text-slate-500"
                />
              )
            ) : null}
          </div>
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-1.5 border-t border-orange-100/70 pt-1.5">
          <div className="flex flex-wrap items-center gap-1">
            {hasStock && showStock ? (
              <span
                className={cn(
                  "inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[10.5px] font-semibold",
                  stockDisplay.badgeClassName
                )}
              >
                <span>{stockDisplay.label}</span>
              </span>
            ) : null}
            {hasStock && !hideSales ? (
              <span className="inline-flex items-center rounded-full bg-orange-50/90 px-1.5 py-0.5 text-[10.5px] font-semibold text-[#9a552b] ring-1 ring-inset ring-orange-200/60">
                {`销量 ${salesCount}`}
              </span>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <span className={cn("text-[14px] sm:text-base font-extrabold tracking-tight", hasStock ? "text-slate-950" : "text-slate-400")}>
              {hasStock ? priceText : "暂无库存"}
            </span>
          </div>
        </div>
      </a>
    );
  }

  return (
    <a
      href={productDetailHref}
      aria-disabled={disabled || undefined}
      data-catalog-card
      data-selected={selected ? "true" : undefined}
      onMouseEnter={handleCardHover}
      onMouseLeave={() => setHovered(false)}
      onFocus={handleCardHover}
      onBlur={() => setHovered(false)}
      data-analytics-product={product.id}
      onClick={handleCardClick}
      className={cn(compactProductRowClassName, selectionMotion.item, catalogMotion.card, "group block")}
    >
      <div className="flex h-full min-w-0 items-center gap-3 sm:gap-4">
        <CatalogProductIcon product={product} category={category} priority={priority} />
        <div className="min-w-0 flex-1 text-left">
          <div data-selection-title className="min-w-0 line-clamp-2 text-sm font-semibold leading-snug text-slate-800 sm:text-[15px]">
            {displayName}
          </div>
          {resolvedDescription ? (
            <HoverMarqueeText
              text={resolvedDescription}
              hovered={hovered}
              enabled={!isMobile}
              className="mt-0.5 text-xs text-muted-foreground sm:mt-1"
            />
          ) : null}
          {hasStock && showStock ? (
            <div className="mt-1 flex items-center gap-1.5 text-[11px] font-medium md:hidden">
              <span className={stockDisplay.textClassName}>
                {stockDisplay.label}
              </span>
            </div>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col items-end justify-center gap-1 pr-1.5 text-right">
          <div
            className={cn(
              "whitespace-nowrap text-base font-extrabold leading-tight tracking-tight tabular-nums",
              hasStock ? "text-slate-950" : "text-slate-400"
            )}
          >
            {hasStock ? priceText : "暂无库存"}
          </div>
          {hasStock && (showStock || !hideSales) ? (
            <div className="hidden items-center justify-end gap-1.5 md:flex">
              {showStock ? (
                <span
                  className={cn(
                    "whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-none",
                    stockDisplay.badgeClassName
                  )}
                >
                  {stockDisplay.label}
                </span>
              ) : null}
              {!hideSales ? (
                <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-orange-50/90 px-2 py-0.5 text-[11px] font-semibold leading-none text-[#9a552b] ring-1 ring-inset ring-orange-200/60">
                  <span>销量</span>
                  <span className="tabular-nums">{salesCount}</span>
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </a>
  );
}

function ProductSkeleton({ count }: { count: number }) {
  const titleWidths = ["56%", "66%", "72%", "52%", "62%", "68%"];
  const subWidths = ["38%", "46%", "50%", "34%", "42%", "44%"];
  return (
    <div className="h-full space-y-2.5 overflow-hidden px-1.5 py-1 pr-2">
      {Array.from({ length: count }).map((_, index) => (
        <div
          key={index}
          data-testid="catalog-product-skeleton-item"
          className="catalog-placeholder flex h-[72px] items-center justify-between gap-3 rounded-xl border p-[11px] md:h-[84px] md:p-4"
          style={{ animationDelay: `${Math.min(index * 110, 660)}ms` }}
        >
          <div className="flex min-w-0 flex-1 items-center gap-3.5 md:gap-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-orange-50/90 md:h-12 md:w-12">
              <span className="h-2.5 w-2.5 rounded-full bg-[#ea580c]/35" />
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <div
                className="h-3.5 rounded-md bg-gradient-to-r from-[#f3e5d7] to-[#faf2ea] md:h-4"
                style={{ width: titleWidths[index % titleWidths.length] }}
              />
              <div
                className="h-2.5 rounded-md bg-[#f7eee4] md:h-3"
                style={{ width: subWidths[index % subWidths.length] }}
              />
            </div>
          </div>
          <div className="hidden shrink-0 items-center gap-3 md:flex">
            <div className="h-5 w-16 rounded-full bg-orange-50/90" />
            <div className="h-4 w-12 rounded-md bg-[#f7eee4]" />
          </div>
          <div className="h-5 w-16 shrink-0 rounded-full bg-orange-50/95 md:w-20" />
        </div>
      ))}
    </div>
  );
}

function ProductLoadingPlaceholder({ knownCount }: { knownCount: number | undefined }) {
  if (knownCount === 0) return null;
  if (knownCount !== undefined) return <ProductSkeleton count={knownCount} />;
  return <div data-testid="catalog-product-count-unknown" role="status" aria-label="商品加载中，实际数量待确认"><ProductSkeleton count={5} /></div>;
}

function ProductEmptyState({ search, onResetFilters }: { search: string; onResetFilters: () => void }) {
  return (
    <div className="flex h-full min-h-[260px] flex-1 items-center justify-center rounded-2xl bg-white p-8 text-center">
      <div className="max-w-sm space-y-2">
        <p className="text-base font-bold text-primary">暂无商品</p>
        <p className="break-words px-4 text-xs font-medium text-slate-600 leading-relaxed">{search ? `没有找到与“${search}”相关的商品。` : "当前分类还没有可售的商品。"}</p>
        {search ? <Button type="button" variant="outline" size="sm" className="mt-4 rounded-xl border-orange-200 bg-white/90 hover:bg-white text-xs font-bold text-primary" onClick={onResetFilters}>
          清空搜索
        </Button> : null}
      </div>
    </div>
  );
}

function readFilters(searchParams: URLSearchParams): FilterState {
  return {
    search: (searchParams.get("search") ?? "").trim(),
    page: Math.max(1, Number(searchParams.get("page") ?? 1) || 1),
    pageSize: CATALOG_PAGE_SIZE,
  };
}

function updateOptionalParam(params: URLSearchParams, key: string, value: unknown, defaultValue = "") {
  if (value === undefined) return;
  const next = String(value ?? "").trim();
  if (!next || next === defaultValue) params.delete(key);
  else params.set(key, next);
}




