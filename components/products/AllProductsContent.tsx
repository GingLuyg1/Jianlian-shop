"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowUpDown, Check, ChevronDown, ChevronLeft, ChevronRight, Search, X } from "lucide-react";

import PublicLayout from "@/components/layout/PublicLayout";
import LiquidGlassCheckoutModal from "@/components/checkout/LiquidGlassCheckoutModal";
import OptionLoadingSpinner from "@/components/ui/OptionLoadingSpinner";
import { rememberProductCardPreview } from "@/lib/catalog/public-product-preview";
import { loadPublicRechargeChannels } from "@/lib/catalog/public-recharge-channels";
import { fetchCurrentLegalDocuments } from "@/lib/legal/client-legal-cache";
import { setRouteDocumentTitle } from "@/lib/navigation/document-title";
import { usePublicSettings } from "@/components/settings/SettingsProvider";
import { useDynamicScrollFade } from "@/hooks/use-dynamic-scroll-fade";
import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import { usePublicCategorySnapshot } from "@/lib/catalog/public-category-snapshot";
import { getPublicProductPage, peekPublicProductPage } from "@/lib/catalog/public-product-query-cache";
import {
  findVisibleStorefrontPrimaryCategory,
  storefrontCategoryPaths,
} from "@/lib/catalog/visible-storefront-category-routes";
import { checkoutHref } from "@/lib/products/checkout-navigation";
import { toPublicProductSlug } from "@/lib/products/public-slug.mjs";
import { formatStorefrontProductName, resolveProductCardDescription } from "@/lib/products/sim-brand-presentation";
import { prewarmSimCarrierIcons, prewarmStorefrontCategoryIcons } from "@/lib/catalog/storefront-icon-preloader";
import { getPublicStockDisplay } from "@/lib/products/delivery-and-stock";
import {
  computeProductSalesCount,
  getErrorText,
  mapPublicProductToProduct,
  type PublicCatalogProductRow,
  type PublicCategory,
} from "@/lib/supabase/public-catalog";
import type { Product, ProductCategory } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import HoverMarqueeText from "@/components/ui/HoverMarqueeText";
import { Input } from "@/components/ui/input";
import { MarqueePlaceholderInput } from "@/components/ui/MarqueePlaceholderInput";
import {
  mallContentClassName,
  resolveProductImageSrc,
  setProductImageFallback,
} from "./product-ui";
import { stripProductSubcategoryPrefix } from "./SupabaseMallContent";

type SortMode = "recommended" | "sales" | "price_asc" | "price_desc";

const PAGE_SIZE = 48;
const ALL_PRODUCTS_COUNT_HINTS_KEY = "jianlian_all_products_count_hints";

function readAllProductsCountHints(): Record<string, number> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.sessionStorage.getItem(ALL_PRODUCTS_COUNT_HINTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, number> = {};
    for (const [key, val] of Object.entries(parsed ?? {})) {
      if (typeof val === "number" && Number.isFinite(val) && val >= 0) {
        clean[key] = Math.floor(val);
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function writeAllProductsCountHint(key: string, count: number) {
  if (typeof window === "undefined" || !key) return;
  try {
    const current = readAllProductsCountHints();
    current[key] = Math.max(0, Math.floor(count));
    const keys = Object.keys(current);
    while (keys.length > 32) {
      const oldest = keys.shift();
      if (oldest) delete current[oldest];
    }
    window.sessionStorage.setItem(ALL_PRODUCTS_COUNT_HINTS_KEY, JSON.stringify(current));
  } catch {
    /* Ignore storage quota errors */
  }
}

function AllProductSkeletonItem({ idx, isMobile }: { idx: number; isMobile: boolean }) {
  if (isMobile) {
    return (
      <div
        data-testid="mobile-all-product-skeleton-card"
        className="catalog-placeholder flex w-full flex-col rounded-2xl border border-[#efe2d5] px-3.5 py-3"
        style={{ animationDelay: `${Math.min((idx % 8) * 90, 540)}ms` }}
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[24%] bg-orange-50/90">
            <span className="h-2.5 w-2.5 rounded-full bg-[#ea580c]/35" />
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-3.5 rounded-md bg-gradient-to-r from-[#f3e5d7] to-[#faf2ea]" style={{ width: `${[68, 76, 62, 72, 64][idx % 5]}%` }} />
            <div className="h-2.5 rounded-md bg-[#f7eee4]" style={{ width: `${[46, 54, 42, 50, 44][idx % 5]}%` }} />
          </div>
        </div>
        <div className="mt-2.5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 border-t border-orange-100/75 pt-2">
          <div className="h-4 w-16 rounded-md bg-orange-50/90" />
          <div className="h-4 w-14 rounded-md bg-[#efe0d0]" />
          <div className="h-4 w-14 rounded-full bg-[#f7eee4]" />
          <div className="h-4 w-12 rounded-full bg-orange-50/90" />
        </div>
      </div>
    );
  }

  return (
    <div
      className="catalog-placeholder flex h-[74px] items-center gap-3 rounded-2xl border px-4"
      style={{ animationDelay: `${Math.min((idx % 10) * 95, 665)}ms` }}
    >
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-orange-50/90">
        <span className="h-2.5 w-2.5 rounded-full bg-[#ea580c]/35" />
      </div>
      <div className="flex-1 space-y-2">
        <div className="h-3.5 rounded-md bg-gradient-to-r from-[#f3e5d7] to-[#faf2ea]" style={{ width: `${[60, 68, 74, 54, 64][idx % 5]}%` }} />
        <div className="h-2.5 rounded-md bg-[#f7eee4]" style={{ width: `${[40, 48, 52, 36, 44][idx % 5]}%` }} />
      </div>
      <div className="h-5 w-16 rounded-full bg-orange-50/95" />
    </div>
  );
}

const SORT_OPTIONS: Array<{ value: SortMode; label: string; desc: string }> = [
  { value: "recommended", label: "推荐排序", desc: "综合热销与常用推荐" },
  { value: "sales", label: "按销量排序", desc: "全站热销商品优先展示" },
  { value: "price_asc", label: "价格从低到高", desc: "按起售价由低到高排列" },
  { value: "price_desc", label: "价格从高到低", desc: "按起售价由高到低排列" },
];

const HOT_SEARCH_TAGS = [
  "美区苹果",
  "土区礼品卡",
  "Giffgaff",
  "ChatGPT",
  "Netflix",
  "Gmail 老号",
  "PSN 日区",
  "Xbox",
  "美国话费",
];

function formatPrimaryLabel(rawName: string) {
  return rawName
    .replace(/国际\s*sim\s*卡|国际电话卡|国际通讯卡/gi, "国际通讯卡")
    .replace(/数字\s*\/\s*社媒账号/g, "数字 / 社媒账号")
    .replace(/礼品卡\s*\/\s*充值卡/g, "礼品卡 / 充值卡");
}

function extractCategoryBadge(categoryPath: string) {
  const parts = String(categoryPath || "")
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean);
  return parts[parts.length - 1] || "商品";
}

function isGiftCardPrimaryCategory(category: PublicCategory | null | undefined) {
  if (!category) return false;
  return /礼品卡|充值卡|gift-?cards?|recharge-?cards?/i.test(`${category.slug ?? ""} ${category.name ?? ""}`);
}

function isGiftCardProductRow(product: Product) {
  const categorySlug = String(product.metadata?.categorySlug ?? "").trim().toLowerCase();
  const categoryId = String(product.metadata?.categoryId ?? "").trim();
  const labelAndSlug = `${product.categoryLabel ?? ""} ${categorySlug}`;
  return (
    product.category === "gift-cards" ||
    categoryId === "94319387-0291-4e58-b9fd-e25fbdfbfaf1" ||
    categorySlug === "balance" ||
    /礼品卡|充值卡|话费充值|sim\s*卡服务|gift-?cards?|recharge-?cards?/i.test(labelAndSlug)
  );
}

function inferProductCategoryFromRow(row: { category_path?: string | null; slug?: string | null; name?: string | null }): ProductCategory {
  const text = `${row.category_path ?? ""} ${row.slug ?? ""} ${row.name ?? ""}`.toLowerCase();
  if (/礼品卡|充值卡|gift-?card|recharge-?card|(?:^|[\s-])(?:bitrefill-)?(?:google-play|steam|netflix|playstation|psn|xbox|nintendo|amazon|airbnb|minecraft|blizzard|twitch|itunes|app-store|openai-gift|roblox|valorant|riot-games|riot-points|uber|doordash|walmart|shopee|nordvpn|nord-vpn|flightgift|flight-gift|discord-nitro|discord-gift)/i.test(text)) {
    return "gift-cards";
  }
  if (/ai\s*会员|chatgpt|claude|gemini|grok|cursor|midjourney/i.test(text)) {
    return "ai-membership";
  }
  if (/国际通讯卡|国际\s*sim|sim\s*卡服务|\be-?sim\b|实体卡|电话卡|话费充值|giffgaff|one-?nz|haha-?sim|rakuten-?mobile|t-?mobile|vodafone|telekom|\bo2(?:-|\s)|orange|movistar|ultra-?mobile|air-?mobile|lucky2|enc-?mobile|lebara|lyca|amaysim|kena|simple-?mobile|red-?pocket|verizon|atandt|at&t/i.test(text)) {
    return "sim-cards";
  }
  return "digital-accounts";
}

function buildPaginationItems(currentPage: number, totalPages: number): Array<number | "ellipsis"> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, idx) => idx + 1);
  }
  const pages = new Set<number>([1, totalPages, currentPage]);
  if (currentPage > 1) pages.add(currentPage - 1);
  if (currentPage < totalPages) pages.add(currentPage + 1);
  if (currentPage <= 3) {
    pages.add(2);
    pages.add(3);
    pages.add(4);
  }
  if (currentPage >= totalPages - 2) {
    pages.add(totalPages - 1);
    pages.add(totalPages - 2);
    pages.add(totalPages - 3);
  }
  const sorted = Array.from(pages)
    .filter((p) => p >= 1 && p <= totalPages)
    .sort((a, b) => a - b);
  const output: Array<number | "ellipsis"> = [];
  for (let i = 0; i < sorted.length; i += 1) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) {
      output.push("ellipsis");
    }
    output.push(sorted[i]);
  }
  return output;
}

export interface AllProductsContentProps {
  locale?: "zh-CN" | "en";
  initialCategories?: PublicCategory[];
  initialProducts?: PublicCatalogProductRow[];
  initialTotal?: number;
  initialTotalPages?: number;
  initialPage?: number;
  initialKeyword?: string;
  heroH1?: string;
}

export default function AllProductsContent({
  locale,
  initialCategories,
  initialProducts,
  initialTotal,
  initialTotalPages,
  initialPage = 1,
  initialKeyword = "",
  heroH1,
}: AllProductsContentProps = {}) {
  const pathname = usePathname();
  const router = useRouter();
  const isEnLocale = locale === "en" || pathname === "/en" || Boolean(pathname?.startsWith("/en/"));
  const localePrefix = isEnLocale ? "/en" : "";
  const { settings } = usePublicSettings();
  const { isMobile } = useMobileStorefront();
  const categorySnapshot = usePublicCategorySnapshot();

  const normalizedInitialPage = Math.max(1, Math.trunc(Number(initialPage) || 1));
  const normalizedInitialKeyword = String(initialKeyword ?? "").trim();

  const [primaryCategoryId, setPrimaryCategoryId] = useState("");
  const [sortMode, setSortMode] = useState<SortMode>("recommended");
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [inStockOnly, setInStockOnly] = useState(false);
  const [draftSearch, setDraftSearch] = useState(normalizedInitialKeyword);
  const [appliedSearch, setAppliedSearch] = useState(normalizedInitialKeyword);
  const [page, setPage] = useState(normalizedInitialPage);

  const initialQuery = {
    primaryCategoryId: undefined,
    sort: "recommended" as SortMode,
    inStockOnly: false,
    keyword: normalizedInitialKeyword,
    page: normalizedInitialPage,
    pageSize: PAGE_SIZE,
  };
  const initialCachedRef = useRef<ReturnType<typeof peekPublicProductPage> | undefined>(undefined);
  if (initialCachedRef.current === undefined) {
    initialCachedRef.current = peekPublicProductPage(initialQuery);
  }
  const initialCached = initialCachedRef.current;
  const initialRenderKey = `all-recommended-0-${normalizedInitialKeyword}-${normalizedInitialPage}`;
  const hasSsrSeed =
    !initialCached &&
    !normalizedInitialKeyword &&
    Array.isArray(initialProducts) &&
    initialProducts.length > 0;
  const hasInitialData = Boolean(initialCached || hasSsrSeed);

  const [products, setProducts] = useState<Product[]>(() =>
    initialCached
      ? initialCached.products.map((row) =>
          mapPublicProductToProduct(row, inferProductCategoryFromRow(row), row.category_path || "全部商品")
        )
      : hasSsrSeed
        ? initialProducts!.map((row) =>
            mapPublicProductToProduct(row, inferProductCategoryFromRow(row), row.category_path || "全部商品")
          )
        : []
  );
  const [total, setTotal] = useState(() => initialCached?.total ?? (hasSsrSeed ? (initialTotal ?? initialProducts!.length) : 0));
  const [totalPages, setTotalPages] = useState(() => initialCached?.totalPages ?? (hasSsrSeed ? (initialTotalPages ?? 1) : 1));
  const [loading, setLoading] = useState(() => !hasInitialData);
  const [showOverlayLoader, setShowOverlayLoader] = useState(false);
  const [loadedRenderKey, setLoadedRenderKey] = useState(() => (hasInitialData ? initialRenderKey : ""));
  const [error, setError] = useState("");
  const [retryNonce, setRetryNonce] = useState(0);
  const [countHints, setCountHints] = useState<Record<string, number>>({});

  useEffect(() => {
    setCountHints(readAllProductsCountHints());
  }, []);

  const requestIdRef = useRef(0);
  const lastCommittedRef = useRef<{ key: string; result: unknown } | null>(
    initialCached ? { key: initialRenderKey, result: initialCached } : null
  );
  const appliedSearchRef = useRef(normalizedInitialKeyword);
  const isComposingRef = useRef(false);
  const searchDebounceRef = useRef<number | null>(null);
  const productListFade = useDynamicScrollFade<HTMLDivElement>([loadedRenderKey, products.length, page, isMobile]);
  const scrollRef = productListFade.ref;
  const sortDropdownRef = useRef<HTMLDivElement | null>(null);
  const tabTrackRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [tabSlider, setTabSlider] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  // Strictly only show the four storefront catalog categories in Resource Center.
  // Never append legacy/non-catalog level-1 DB rows such as "账号充值" or "推广赚钱".
  const primaryCategories = useMemo<PublicCategory[]>(() => {
    const rows = categorySnapshot.rows ?? (initialCategories && initialCategories.length > 0 ? initialCategories : null);
    if (!rows) return [];
    const seen = new Set<string>();
    const ordered: PublicCategory[] = [];
    for (const path of storefrontCategoryPaths) {
      const matched = findVisibleStorefrontPrimaryCategory(path, rows);
      if (matched && !seen.has(matched.id)) {
        seen.add(matched.id);
        ordered.push(matched);
      }
    }
    return ordered;
  }, [categorySnapshot.rows, initialCategories]);

  const activeTabKey = primaryCategoryId || "__all__";

  const updateTabSlider = useCallback(() => {
    const track = tabTrackRef.current;
    const activeEl = tabRefs.current[activeTabKey];
    if (!track || !activeEl) return;
    const left = activeEl.offsetLeft;
    const width = activeEl.offsetWidth;
    setTabSlider((prev) =>
      prev.ready && Math.abs(prev.left - left) < 0.5 && Math.abs(prev.width - width) < 0.5
        ? prev
        : { left, width, ready: true }
    );
  }, [activeTabKey]);

  useLayoutEffect(() => {
    updateTabSlider();
  }, [updateTabSlider, primaryCategories.length]);

  useEffect(() => {
    const track = tabTrackRef.current;
    if (!track || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => updateTabSlider());
    ro.observe(track);
    return () => ro.disconnect();
  }, [updateTabSlider]);

  useEffect(() => {
    if (!sortMenuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (sortDropdownRef.current && !sortDropdownRef.current.contains(event.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSortMenuOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [sortMenuOpen]);

  useEffect(() => {
    if (!heroH1) {
      setRouteDocumentTitle("全部商品 · 商城 | Jianlian Shop");
    }
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const urlKeyword = (params.get("keyword") ?? params.get("q") ?? "").trim();
      if (urlKeyword && urlKeyword !== appliedSearchRef.current) {
        setDraftSearch(urlKeyword);
        appliedSearchRef.current = urlKeyword;
        setAppliedSearch(urlKeyword);
        setPage(1);
      }
    }
  }, [heroH1]);

  const scheduleSearchCommit = useCallback((rawValue: string, immediate = false) => {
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
    searchDebounceRef.current = window.setTimeout(commit, 260);
  }, []);

  useEffect(() => {
    if (isComposingRef.current) return;
    scheduleSearchCommit(draftSearch, draftSearch === "");
    return () => {
      if (searchDebounceRef.current !== null) {
        window.clearTimeout(searchDebounceRef.current);
        searchDebounceRef.current = null;
      }
    };
  }, [draftSearch, scheduleSearchCommit]);

  const listRenderKey = `${primaryCategoryId || "all"}-${sortMode}-${inStockOnly ? "1" : "0"}-${appliedSearch}-${page}`;
  const isSwitchingView = loading && loadedRenderKey !== listRenderKey;

  useEffect(() => {
    if (!isSwitchingView) {
      setShowOverlayLoader(false);
      return;
    }
    const timer = window.setTimeout(() => setShowOverlayLoader(true), 120);
    return () => window.clearTimeout(timer);
  }, [isSwitchingView]);

  useEffect(() => {
    let mounted = true;
    const reqId = requestIdRef.current + 1;
    requestIdRef.current = reqId;
    const currentKey = listRenderKey;
    const controller = new AbortController();

    const query = {
      primaryCategoryId: primaryCategoryId || undefined,
      sort: sortMode,
      inStockOnly,
      keyword: appliedSearch,
      page,
      pageSize: PAGE_SIZE,
    };

    const cached = peekPublicProductPage(query);
    const hasCurrentSsrList = loadedRenderKey === currentKey && products.length > 0;
    if (cached) {
      const alreadyCommitted =
        lastCommittedRef.current?.key === currentKey &&
        lastCommittedRef.current?.result === cached;
      if (!alreadyCommitted) {
        setProducts(
          cached.products.map((row) =>
            mapPublicProductToProduct(row, inferProductCategoryFromRow(row), row.category_path || "全部商品")
          )
        );
        setTotal(cached.total);
        setTotalPages(cached.totalPages);
        setLoadedRenderKey(currentKey);
        setLoading(false);
        setError("");
        lastCommittedRef.current = { key: currentKey, result: cached };
      }
    } else if (!hasCurrentSsrList) {
      lastCommittedRef.current = null;
      setLoading(true);
      setError("");
    }

    void getPublicProductPage(query, false, { signal: controller.signal })
      .then((result) => {
        if (!mounted || controller.signal.aborted || reqId !== requestIdRef.current) return;
        if (
          lastCommittedRef.current?.key === currentKey &&
          lastCommittedRef.current?.result === result
        ) {
          return;
        }
        setProducts(
          result.products.map((row) =>
            mapPublicProductToProduct(row, inferProductCategoryFromRow(row), row.category_path || "全部商品")
          )
        );
        setTotal(result.total);
        setTotalPages(result.totalPages);
        writeAllProductsCountHint(currentKey, result.products.length);
        setCountHints((prev) =>
          prev[currentKey] === result.products.length ? prev : { ...prev, [currentKey]: result.products.length }
        );
        if (result.page && result.page !== page) {
          setPage(result.page);
        }
        setLoadedRenderKey(currentKey);
        setError("");
        lastCommittedRef.current = { key: currentKey, result };
      })
      .catch((loadError) => {
        if (
          !mounted ||
          controller.signal.aborted ||
          (loadError as { name?: string })?.name === "AbortError" ||
          reqId !== requestIdRef.current
        ) {
          return;
        }
        // Keep already-rendered SSR products intact on transient client refresh failure
        // so crawlers and visitors never see a false "商品读取失败" placeholder.
        if (hasCurrentSsrList) {
          return;
        }
        lastCommittedRef.current = null;
        setProducts([]);
        setTotal(0);
        setTotalPages(1);
        setLoadedRenderKey(currentKey);
        setError(getErrorText(loadError, "商品读取失败，请稍后重试。"));
      })
      .finally(() => {
        if (mounted && !controller.signal.aborted && reqId === requestIdRef.current) {
          setLoading(false);
        }
      });

    return () => {
      mounted = false;
      controller.abort();
    };
  }, [primaryCategoryId, sortMode, inStockOnly, appliedSearch, page, retryNonce, listRenderKey]);

  const [quickCheckoutProduct, setQuickCheckoutProduct] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      const sp = new URLSearchParams(window.location.search);
      return (sp.get("p") || sp.get("product") || "").trim() || null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    prewarmStorefrontCategoryIcons();
    prewarmSimCarrierIcons();
  }, []);

  // Prewarm only lightweight metadata in the background; avoid eagerly downloading the
  // heavy checkout bundle on list mount (LiquidGlassCheckoutModal loads it on demand).
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchCurrentLegalDocuments().catch(() => undefined);
      void loadPublicRechargeChannels().catch(() => undefined);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, []);

  const [hoveredProductId, setHoveredProductId] = useState("");

  const handleCloseQuickCheckout = useCallback(() => {
    setQuickCheckoutProduct(null);
    setHoveredProductId("");
    if (typeof document !== "undefined") {
      const activeEl = document.activeElement;
      if (activeEl instanceof HTMLElement && activeEl.tagName === "BUTTON") {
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

  const handleOpenProduct = (product: Product) => {
    rememberProductCardPreview(product);
    const slugOrId = toPublicProductSlug(product.slug) || product.id;
    setQuickCheckoutProduct(slugOrId);
    if (typeof window !== "undefined") {
      try {
        const url = new URL(window.location.href);
        url.searchParams.set("p", slugOrId);
        url.searchParams.delete("product");
        window.history.pushState({ jianlianQuickCheckout: slugOrId }, "", `${url.pathname}${url.search}${url.hash}`);
      } catch {
        // Ignore URL sync failures
      }
    }
  };

  const handlePageChange = (nextPage: number) => {
    setPage(nextPage);
    if (isMobile && typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  };

  const selectedPrimaryCategory = useMemo(
    () => primaryCategories.find((cat) => cat.id === primaryCategoryId) ?? null,
    [primaryCategories, primaryCategoryId]
  );
  const isGiftCardTabActive = isGiftCardPrimaryCategory(selectedPrimaryCategory);
  const visibleSortOptions = useMemo(
    () => (isGiftCardTabActive ? SORT_OPTIONS.filter((opt) => opt.value !== "sales") : SORT_OPTIONS),
    [isGiftCardTabActive]
  );

  useEffect(() => {
    if (isGiftCardTabActive && sortMode === "sales") {
      setSortMode("recommended");
    }
  }, [isGiftCardTabActive, sortMode]);

  const currentSortOption = visibleSortOptions.find((item) => item.value === sortMode) ?? visibleSortOptions[0];
  const expectedSkeletonCount = useMemo(() => {
    const hinted = countHints[listRenderKey];
    const maxVisible = isMobile ? 8 : 16;
    if (hinted !== undefined) {
      return Math.min(hinted, maxVisible);
    }
    if (products.length > 0 && !appliedSearch) {
      return Math.min(Math.max(products.length, 2), isMobile ? 6 : 12);
    }
    return isMobile ? 5 : 10;
  }, [appliedSearch, countHints, isMobile, listRenderKey, products.length]);

  return (
    <PublicLayout contentClassName={cn(mallContentClassName, isMobile && "!px-3 !py-2.5 !overflow-visible")}>
      <Card
        data-testid="storefront-all-products"
        className={cn(
          "min-h-0 overflow-hidden !rounded-[26px] border-[#ead8c8] bg-transparent bg-[linear-gradient(155deg,rgba(255,255,255,0.52),rgba(255,250,245,0.48))] [contain:layout_style] shadow-[0_14px_40px_-20px_rgba(133,82,43,0.26),inset_0_1px_0_rgba(255,255,255,0.62)]",
          !isMobile && "lg:mx-auto lg:h-[calc(100dvh-84px)] lg:w-full xl:w-[calc(100%-130px)] lg:max-w-[1680px]",
          isMobile && "!h-auto !overflow-visible min-h-[calc(100dvh-72px)] !rounded-2xl"
        )}
      >
        <CardContent className={cn("flex min-h-0 flex-col p-4 sm:p-5", !isMobile && "h-full", isMobile && "!h-auto !p-3")}>
          {/* 顶部筛选与排序区 */}
          <div className="shrink-0 space-y-3 border-b border-orange-100/80 pb-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-lg font-black tracking-tight text-slate-900 sm:text-xl">
                    {heroH1 || "全部商品"}
                  </h1>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200/70">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    {loading && products.length === 0 ? "商品加载中..." : `当前共 ${total} 个商品`}
                  </span>
                </div>
              </div>

              <div className={cn("flex min-w-0 flex-wrap items-center gap-2", isMobile && "w-full")}>
                <div className={cn("relative w-full min-w-[160px] flex-1", !isMobile && "sm:w-64 sm:flex-none xl:w-72")}>
                  <Search className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-[#7d6355]" />
                  <MarqueePlaceholderInput
                    value={draftSearch}
                    onChange={(event) => setDraftSearch(event.target.value)}
                    onCompositionStart={() => {
                      isComposingRef.current = true;
                    }}
                    onCompositionEnd={(event) => {
                      isComposingRef.current = false;
                      scheduleSearchCommit(event.currentTarget.value);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Escape" && draftSearch) {
                        event.preventDefault();
                        setDraftSearch("");
                        scheduleSearchCommit("", true);
                      } else if (event.key === "Enter" && !isComposingRef.current) {
                        event.preventDefault();
                        scheduleSearchCommit(draftSearch, true);
                      }
                    }}
                    placeholder={
                      selectedPrimaryCategory
                        ? `搜${formatPrimaryLabel(selectedPrimaryCategory.name)}`
                        : "搜商品、国家或平台"
                    }
                    className="h-9 rounded-xl border-[#ead9cc] bg-[#fffaf6] pl-9 pr-8 text-base md:text-sm text-[#6f5a4d] placeholder:text-[#8a6f60] focus-visible:ring-primary/25 sm:h-10"
                    overlayClassName="pl-9 pr-8 text-xs sm:text-sm text-[#8a6f60]"
                  />
                  {draftSearch ? (
                    <button
                      type="button"
                      aria-label="清空搜索关键词"
                      onClick={() => {
                        setDraftSearch("");
                        scheduleSearchCommit("", true);
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-[#9a7d6c] transition hover:bg-orange-100/70 hover:text-[#c85e22]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>

                <label className="flex h-9 cursor-pointer select-none items-center gap-1.5 rounded-xl border border-[#ead9cc] bg-white px-3 text-xs font-semibold text-slate-700 transition hover:border-orange-300 hover:bg-orange-50/40 sm:h-10">
                  <input
                    type="checkbox"
                    checked={inStockOnly}
                    onChange={(event) => {
                      setInStockOnly(event.target.checked);
                      setPage(1);
                    }}
                    className="h-3.5 w-3.5 accent-[#df7334]"
                  />
                  <span>仅看有货</span>
                </label>

                {/* 美化后的自定义下拉排序栏 */}
                <div ref={sortDropdownRef} className="relative z-30">
                  <button
                    type="button"
                    aria-haspopup="listbox"
                    aria-expanded={sortMenuOpen}
                    aria-label="排序方式"
                    onClick={() => setSortMenuOpen((open) => !open)}
                    className={cn(
                      "flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 text-xs font-semibold transition-all duration-200 sm:h-10",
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
                      "absolute right-0 top-[calc(100%+8px)] w-52 origin-top-right rounded-2xl border border-orange-100/90 bg-white/95 p-1.5 shadow-[0_18px_42px_-12px_rgba(124,72,32,0.22),0_4px_12px_-4px_rgba(15,23,42,0.06)] ring-1 ring-white/90 backdrop-blur-xl transition-all duration-300 ease-apple",
                      sortMenuOpen
                        ? "pointer-events-auto translate-y-0 scale-100 opacity-100"
                        : "pointer-events-none -translate-y-1.5 scale-95 opacity-0"
                    )}
                  >
                    {visibleSortOptions.map((option) => {
                      const active = sortMode === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          role="option"
                          aria-selected={active}
                          onClick={() => {
                            setSortMode(option.value);
                            setSortMenuOpen(false);
                            setPage(1);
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

            {/* 一级大类滑块切换条 + 热门快捷搜索标签 */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="overflow-x-auto pb-0.5">
              <div
                ref={tabTrackRef}
                role="tablist"
                aria-label="商品大类筛选"
                className="relative inline-flex items-center gap-1 rounded-full border border-[#ead9cc]/85 bg-[#fff8f1] p-1 shadow-[inset_0_1px_2px_rgba(140,86,42,0.06)]"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "pointer-events-none absolute top-1 bottom-1 left-0 rounded-full bg-gradient-to-r from-[#e67b39] to-[#d96727] shadow-[0_4px_12px_-3px_rgba(217,103,39,0.48)]",
                    tabSlider.ready
                      ? "opacity-100 transition-[transform,width] duration-360 ease-apple will-change-transform"
                      : "opacity-0"
                  )}
                  style={{
                    transform: `translate3d(${tabSlider.left}px, 0, 0)`,
                    width: `${tabSlider.width}px`,
                  }}
                />
                <button
                  ref={(el) => {
                    tabRefs.current.__all__ = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={!primaryCategoryId}
                  onClick={() => {
                    setPrimaryCategoryId("");
                    setPage(1);
                  }}
                  className={cn(
                    "relative z-10 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors duration-300",
                    !primaryCategoryId ? "text-white" : "text-slate-600 hover:text-[#c85e22]"
                  )}
                >
                  全部
                </button>
                {primaryCategories.map((category) => {
                  const active = primaryCategoryId === category.id;
                  return (
                    <button
                      key={category.id}
                      ref={(el) => {
                        tabRefs.current[category.id] = el;
                      }}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        setPrimaryCategoryId(category.id);
                        setPage(1);
                      }}
                      className={cn(
                        "relative z-10 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors duration-300",
                        active ? "text-white" : "text-slate-600 hover:text-[#c85e22]"
                      )}
                    >
                      {formatPrimaryLabel(category.name)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              className={cn(
                isMobile
                  ? "flex w-full items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                  : "hidden flex-wrap items-center gap-1.5 xl:flex"
              )}
            >
              <span className="shrink-0 text-[11px] font-medium text-slate-400">热搜：</span>
              {HOT_SEARCH_TAGS.map((tag) => {
                const active = appliedSearch === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => {
                      const next = active ? "" : tag;
                      setDraftSearch(next);
                      appliedSearchRef.current = next;
                      setAppliedSearch(next);
                      if (next && primaryCategoryId) {
                        setPrimaryCategoryId("");
                      }
                      setPage(1);
                    }}
                    className={cn(
                      "shrink-0 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-all duration-150",
                      active
                        ? "border-[#df7334] bg-[#fff1e4] text-[#c85e22]"
                        : "border-orange-100/90 bg-[#fffaf6] text-slate-600 hover:border-orange-300 hover:bg-orange-50/70 hover:text-[#c85e22]"
                    )}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
            </div>
          </div>

          {/* 商品滚动网格区 */}
          {error ? (
            <div data-nosnippet className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
              <button
                type="button"
                className="ml-3 font-semibold underline"
                onClick={() => setRetryNonce((value) => value + 1)}
              >
                重试
              </button>
            </div>
          ) : loading && products.length === 0 ? (
            expectedSkeletonCount === 0 ? (
              <div
                className="mt-3.5 flex min-h-[260px] flex-1 items-center justify-center rounded-2xl bg-white/70 p-8"
                role="status"
                aria-label="商品列表加载中"
              >
                <div className="w-full max-w-[300px] space-y-2.5 text-center">
                  <div className="catalog-placeholder mx-auto h-4 w-32 rounded-md border border-orange-100/70" />
                  <div className="catalog-placeholder mx-auto h-3 w-48 rounded-md border border-orange-100/60" />
                </div>
              </div>
            ) : (
              <div
                data-skeleton-count={expectedSkeletonCount}
                className={cn(
                  "mt-3.5 grid min-h-[320px] flex-1 grid-cols-1 content-start gap-2.5 overflow-hidden",
                  !isMobile && "xl:grid-cols-2"
                )}
                role="status"
                aria-label="商品列表加载中"
              >
                {Array.from({ length: expectedSkeletonCount }).map((_, idx) => (
                  <AllProductSkeletonItem key={idx} idx={idx} isMobile={isMobile} />
                ))}
              </div>
            )
          ) : products.length === 0 ? (
            <div className="flex min-h-[260px] flex-1 items-center justify-center rounded-2xl bg-white p-8 text-center">
              <div className="space-y-2">
                <p className="text-base font-bold text-primary">暂无符合条件的商品</p>
                <p className="text-xs text-slate-500">
                  {appliedSearch
                    ? selectedPrimaryCategory
                      ? `在「${formatPrimaryLabel(selectedPrimaryCategory.name)}」中未找到与“${appliedSearch}”相关的商品。`
                      : `没有找到与“${appliedSearch}”相关的商品。`
                    : "请切换分类或取消筛选条件后查看。"}
                </p>
                <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                  {appliedSearch && primaryCategoryId ? (
                    <Button
                      type="button"
                      size="sm"
                      className="rounded-xl bg-[#df7334] text-xs font-bold text-white hover:bg-[#c85e22]"
                      onClick={() => {
                        setPrimaryCategoryId("");
                        setPage(1);
                      }}
                    >
                      在「全部商品」中搜索“{appliedSearch}”
                    </Button>
                  ) : null}
                  {(appliedSearch || inStockOnly || primaryCategoryId) ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="rounded-xl border-orange-200 text-xs font-bold text-primary"
                      onClick={() => {
                        setDraftSearch("");
                        appliedSearchRef.current = "";
                        setAppliedSearch("");
                        setInStockOnly(false);
                        setPrimaryCategoryId("");
                        setSortMode("recommended");
                        setPage(1);
                      }}
                    >
                      重置筛选
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>
          ) : (
            <div className="relative mt-3.5 flex min-h-0 flex-1 flex-col">
              {showOverlayLoader ? (
                expectedSkeletonCount === 0 ? (
                  <div
                    data-testid="all-products-refresh-skeleton"
                    data-skeleton-count={0}
                    className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-2xl bg-[#fffdfa]/90 p-8 backdrop-blur-[2px]"
                    role="status"
                    aria-label="商品列表刷新中"
                  >
                    <div className="w-full max-w-[300px] space-y-2.5 text-center">
                      <div className="catalog-placeholder mx-auto h-4 w-32 rounded-md border border-orange-100/70" />
                      <div className="catalog-placeholder mx-auto h-3 w-48 rounded-md border border-orange-100/60" />
                    </div>
                  </div>
                ) : (
                  <div
                    data-testid="all-products-refresh-skeleton"
                    data-skeleton-count={expectedSkeletonCount}
                    className={cn(
                      "pointer-events-none absolute inset-0 z-20 grid grid-cols-1 content-start gap-2.5 overflow-hidden rounded-2xl bg-[#fffdfa]/95 backdrop-blur-[2px]",
                      !isMobile && "xl:grid-cols-2"
                    )}
                    role="status"
                    aria-label="商品列表刷新中"
                  >
                    {Array.from({ length: expectedSkeletonCount }).map((_, idx) => (
                      <AllProductSkeletonItem key={idx} idx={idx} isMobile={isMobile} />
                    ))}
                  </div>
                )
              ) : null}
            <div
              key={loadedRenderKey || listRenderKey}
              ref={scrollRef}
              {...(!isMobile ? productListFade.scrollFadeProps : {})}
              className={cn(
                "page-turn-enter grid min-h-0 flex-1 grid-cols-1 content-start gap-2.5 overflow-y-auto pr-1 sidebar-scroll",
                !isMobile && "xl:grid-cols-2 detail-scroll-fade",
                showOverlayLoader && "pointer-events-none opacity-0 transition-opacity duration-100",
                isMobile && "!grid-cols-1 !overflow-visible !pr-0"
              )}
            >
              {products.map((product, index) => {
                const stock = Number(product.stock ?? 0);
                const rawStockDisplay = getPublicStockDisplay(stock, { metadata: product.metadata });
                const hasStock =
                  rawStockDisplay.available && (product.stockStatus !== "out-of-stock" || rawStockDisplay.code === "preorder");
                const stockDisplay = hasStock ? rawStockDisplay : getPublicStockDisplay(0, { metadata: product.metadata });
                const minPrice = Number(product.metadata?.minPrice ?? product.price);
                const maxPrice = Number(product.metadata?.maxPrice ?? product.price);
                const matchedSkuPrice = Number(product.metadata?.matchedSkuPrice ?? 0);
                const hasSkus = Boolean(product.metadata?.hasSkus);
                const priceText =
                  Number.isFinite(matchedSkuPrice) && matchedSkuPrice > 0
                    ? `${settings.currency_symbol}${matchedSkuPrice.toFixed(2)}`
                    : hasSkus && maxPrice > minPrice
                      ? `${settings.currency_symbol}${minPrice.toFixed(2)} ~ ${settings.currency_symbol}${maxPrice.toFixed(2)}`
                      : `${settings.currency_symbol}${product.price.toFixed(2)}`;
                const hideSalesBadge = isGiftCardTabActive || isGiftCardProductRow(product);
                const rawSales = Number(product.metadata?.salesCount ?? 0);
                const salesCount = hideSalesBadge
                  ? 0
                  : computeProductSalesCount({
                      id: product.id,
                      slug: typeof product.metadata?.slug === "string" ? product.metadata.slug : product.id,
                      name: product.name,
                      category: product.categoryLabel,
                      price: product.price,
                      explicitSales: rawSales > 0 ? rawSales : null,
                    });
                const badge = extractCategoryBadge(product.categoryLabel);
                const cleanDesc = stripProductSubcategoryPrefix(resolveProductCardDescription(product));
                const imageSrc = resolveProductImageSrc(product.imageUrl, product);
                const displayName = formatStorefrontProductName(product.name, product);
                const rawSlugOrId =
                  (typeof product.slug === "string" && product.slug.trim()) ||
                  (typeof product.metadata?.slug === "string" && product.metadata.slug.trim()) ||
                  product.id;
                const slugOrId = toPublicProductSlug(rawSlugOrId) || product.id;
                const productDetailHref = `${localePrefix}/products/${encodeURIComponent(slugOrId)}`;
                const handleProductAnchorClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
                    rememberProductCardPreview(product);
                    return;
                  }
                  event.preventDefault();
                  handleOpenProduct(product);
                };

                return (
                  <div
                    data-analytics-product={product.id}
                    key={`${listRenderKey}-${product.id}`}
                  >
                    {isMobile ? (
                      <a
                        href={productDetailHref}
                        data-testid="mobile-all-product-card"
                        onClick={handleProductAnchorClick}
                        className="group flex w-full flex-col rounded-2xl border border-[#efe2d5] bg-white/95 px-3.5 py-3 text-left shadow-[0_4px_14px_-8px_rgba(91,62,38,0.18)] transition-[transform,border-color,background-color,box-shadow,opacity] duration-200 ease-apple active:scale-[0.985]"
                      >
                        {/* 上半部：图标 + 整行舒展商品标题与简述 */}
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="relative grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-[24%] bg-[#f6ede3]/75 ring-1 ring-inset ring-black/[0.07] shadow-[0_5px_10px_-6px_rgba(15,23,42,0.22),0_2px_4px_-2px_rgba(15,23,42,0.12)]">
                            <img
                              src={imageSrc}
                              alt={displayName}
                              width={44}
                              height={44}
                              loading={index < 8 ? "eager" : "lazy"}
                              decoding={index < 8 ? "sync" : "async"}
                              onError={(event) => setProductImageFallback(event.currentTarget)}
                              className="h-full w-full scale-[1.04] object-cover"
                            />
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 rounded-[24%] bg-gradient-to-br from-white/25 via-transparent to-black/[0.07] ring-1 ring-inset ring-white/20"
                            />
                          </span>
                          <div className="min-w-0 flex-1 text-left">
                            <div className="min-w-0 text-[13.5px] font-extrabold leading-snug text-slate-900">
                              {isMobile ? (
                                <span className="line-clamp-2 break-words">{displayName}</span>
                              ) : (
                                <HoverMarqueeText text={displayName} autoScroll={false} enabled={false} />
                              )}
                            </div>
                            {cleanDesc ? (
                              isMobile ? (
                                <p className="mt-0.5 line-clamp-1 truncate text-[11.5px] leading-snug text-slate-500">
                                  {cleanDesc}
                                </p>
                              ) : (
                                <HoverMarqueeText
                                  text={cleanDesc}
                                  autoScroll={false}
                                  enabled={false}
                                  className="mt-0.5 text-[11.5px] leading-snug text-slate-500"
                                />
                              )
                            ) : null}
                          </div>
                        </div>

                        {/* 下半部：严格 2×2 布局（左上分类标签、右上价格、左下库存状态、右下销量位于价格正下方） */}
                        <div
                          data-testid="mobile-all-product-meta-grid"
                          className="mt-2.5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 border-t border-orange-100/80 pt-2"
                        >
                          <div className="flex min-w-0 items-center">
                            <span className="inline-flex max-w-full items-center truncate whitespace-nowrap rounded-md bg-orange-50 px-2 py-0.5 text-[11px] font-bold text-[#c85e22]">
                              {badge}
                            </span>
                          </div>
                          <span
                            className={cn(
                              "shrink-0 whitespace-nowrap text-right font-mono text-[15px] font-black leading-none tracking-tight tabular-nums",
                              hasStock ? "text-slate-950" : "text-slate-400"
                            )}
                          >
                            {hasStock ? priceText : "暂无库存"}
                          </span>

                          {hasStock ? (
                            <>
                              <div className="flex min-w-0 items-center">
                                {settings.show_stock ? (
                                  <span
                                    className={cn(
                                      "inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[10.5px] font-semibold leading-none",
                                      stockDisplay.badgeClassName
                                    )}
                                  >
                                    {stockDisplay.label}
                                  </span>
                                ) : null}
                              </div>
                              <div className="flex shrink-0 items-center justify-end">
                                {!hideSalesBadge ? (
                                  <span className="inline-flex items-center whitespace-nowrap rounded-full bg-orange-50/90 px-2 py-0.5 text-[10.5px] font-semibold leading-none text-[#9a552b] ring-1 ring-inset ring-orange-200/60">
                                    销量 {salesCount}
                                  </span>
                                ) : null}
                              </div>
                            </>
                          ) : null}
                        </div>
                      </a>
                    ) : (
                      <a
                        href={productDetailHref}
                        onMouseEnter={() => {
                          setHoveredProductId(product.id);
                          rememberProductCardPreview(product);
                        }}
                        onMouseLeave={() => setHoveredProductId((prev) => (prev === product.id ? "" : prev))}
                        onFocus={() => {
                          setHoveredProductId(product.id);
                          rememberProductCardPreview(product);
                        }}
                        onBlur={() => setHoveredProductId((prev) => (prev === product.id ? "" : prev))}
                        onClick={handleProductAnchorClick}
                        className="group flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-100 bg-white px-3.5 py-3 text-left transition-[transform,border-color,background-color,box-shadow,opacity] duration-250 ease-apple hover:-translate-y-[1px] hover:border-orange-300/80 hover:shadow-[0_10px_24px_-14px_rgba(169,103,52,0.28)]"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <span className="relative grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-[24%] bg-[#f6ede3]/75 ring-1 ring-inset ring-black/[0.07] shadow-[0_6px_12px_-6px_rgba(15,23,42,0.22),0_2px_4px_-2px_rgba(15,23,42,0.12)] transition-transform duration-300 ease-apple group-hover:scale-[1.04]">
                            <img
                              src={imageSrc}
                              alt={displayName}
                              width={44}
                              height={44}
                              loading={index < 8 ? "eager" : "lazy"}
                              decoding={index < 8 ? "sync" : "async"}
                              onError={(event) => setProductImageFallback(event.currentTarget)}
                              className="h-full w-full scale-[1.04] object-cover"
                            />
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 rounded-[24%] bg-gradient-to-br from-white/25 via-transparent to-black/[0.07] ring-1 ring-inset ring-white/20"
                            />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="shrink-0 rounded-md bg-orange-50 px-1.5 py-0.5 text-[10px] font-bold text-[#c85e22]">
                                {badge}
                              </span>
                              <span className="line-clamp-2 min-w-0 text-sm font-bold leading-snug text-slate-900">
                                {displayName}
                              </span>
                            </div>
                            {cleanDesc ? (
                              <HoverMarqueeText
                                text={cleanDesc}
                                hovered={hoveredProductId === product.id}
                                autoScroll={false}
                                className="mt-1 text-xs text-slate-500"
                              />
                            ) : null}
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-col items-end justify-center gap-1 text-right">
                          <span
                            className={cn(
                              "whitespace-nowrap text-[15px] font-extrabold leading-tight tracking-tight tabular-nums",
                              hasStock ? "text-slate-950" : "text-slate-400"
                            )}
                          >
                            {hasStock ? priceText : "暂无库存"}
                          </span>
                          {hasStock && (settings.show_stock || !hideSalesBadge) ? (
                            <div className="hidden items-center justify-end gap-1.5 sm:flex">
                              {settings.show_stock ? (
                                <span
                                  className={cn(
                                    "whitespace-nowrap rounded-full border px-2 py-0.5 text-[10.5px] font-semibold leading-none",
                                    stockDisplay.badgeClassName
                                  )}
                                >
                                  {stockDisplay.label}
                                </span>
                              ) : null}
                              {!hideSalesBadge ? (
                                <span className="hidden whitespace-nowrap rounded-full bg-orange-50/90 px-2 py-0.5 text-[10.5px] font-semibold leading-none text-[#9a552b] ring-1 ring-inset ring-orange-200/60 md:inline-flex">
                                  销量 {salesCount}
                                </span>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
            </div>
          )}

          {/* 底部分页（紧凑省高，移动端单行不换行、零重叠） */}
          {totalPages > 1 ? (
            <div
              className={cn(
                "mt-2.5 flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-orange-100/80 pt-2.5 text-xs text-slate-500",
                isMobile && "flex-nowrap"
              )}
            >
              <span className="inline-flex min-w-0 items-center gap-2">
                <span className="truncate font-medium text-slate-600">
                  {isMobile ? `第 ${page} / ${totalPages} 页` : `第 ${page} / ${totalPages} 页（共 ${total} 个商品）`}
                </span>
                {loading ? <OptionLoadingSpinner active size="sm" /> : null}
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page <= 1 || loading}
                  onClick={() => handlePageChange(page - 1)}
                  className="h-7 rounded-lg border-orange-200/80 px-2 text-xs transition-all duration-200 ease-apple hover:-translate-x-0.5 hover:border-orange-300 hover:bg-orange-50/70 active:scale-95"
                >
                  <ChevronLeft className="mr-0.5 h-3.5 w-3.5" />
                  上一页
                </Button>
                {!isMobile ? (
                  <div className="hidden items-center gap-1 sm:flex">
                    {buildPaginationItems(page, totalPages).map((item, idx) =>
                      item === "ellipsis" ? (
                        <span key={`el-${idx}`} className="px-1 text-slate-400">
                          …
                        </span>
                      ) : (
                        <button
                          key={item}
                          type="button"
                          disabled={loading || item === page}
                          onClick={() => handlePageChange(item)}
                          className={cn(
                            "h-7 min-w-[28px] rounded-lg px-2 text-xs font-semibold transition-all duration-150",
                            item === page
                              ? "bg-[#df7334] text-white shadow-xs"
                              : "border border-orange-200/70 bg-white text-slate-600 hover:border-orange-300 hover:bg-orange-50/70 hover:text-[#c85e22]"
                          )}
                        >
                          {item}
                        </button>
                      )
                    )}
                  </div>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages || loading}
                  onClick={() => handlePageChange(page + 1)}
                  className="h-7 rounded-lg border-orange-200/80 px-2 text-xs transition-all duration-200 ease-apple hover:translate-x-0.5 hover:border-orange-300 hover:bg-orange-50/70 active:scale-95"
                >
                  下一页
                  <ChevronRight className="ml-0.5 h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>
      <LiquidGlassCheckoutModal
        productId={quickCheckoutProduct}
        returnTo={`${localePrefix}/products/all`}
        onClose={handleCloseQuickCheckout}
      />
    </PublicLayout>
  );
}
