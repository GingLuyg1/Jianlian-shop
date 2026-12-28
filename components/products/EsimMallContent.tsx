"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ChevronDown,
  Globe,
  Headphones,
  QrCode,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Wifi,
  X,
  Zap,
} from "lucide-react";

import PublicLayout from "@/components/layout/PublicLayout";
import LiquidGlassCheckoutModal from "@/components/checkout/LiquidGlassCheckoutModal";
import {
  classifyEsimCatalogProduct,
  ESIM_HOT_COUNTRIES,
  ESIM_SCENE_OPTIONS,
  matchesEsimCountryFilter,
  normalizeEsimCountryFilter,
  normalizeEsimSceneFilter,
  type EsimCountryFilterCode,
  type EsimSceneFilterKey,
} from "@/lib/products/esim-catalog.mjs";
import { toPublicProductSlug } from "@/lib/products/public-slug.mjs";
import { isPreorderDeliveryMode, getPublicStockDisplay } from "@/lib/products/delivery-and-stock";
import {
  resolveProductImageSrc,
  setProductImageFallback,
} from "@/components/products/product-ui";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { convertCnyToUsd, DEFAULT_STOREFRONT_USDT_RATE } from "@/lib/i18n/storefront-currency";
import { cn } from "@/lib/utils";
import type { PublicCatalogProductRow } from "@/lib/supabase/public-catalog";

export interface EsimMallContentProps {
  locale?: "zh-CN" | "en";
  initialProducts: PublicCatalogProductRow[];
  initialSceneParam?: string;
  initialCountryParam?: string;
  heroH1?: string;
  heroIntro?: string;
  usdtRate?: number | null;
  translatedNamesById?: Record<string, string>;
}

type SortMode = "recommended" | "price_asc" | "price_desc";

export const ESIM_ZONE_FAQS = [
  {
    qZh: "国行 iPhone 或没有内置 eSIM 的安卓手机能用吗？",
    aZh: "国行双实体卡手机默认没有内置 eSIM 芯片，无法直接扫码写入。需自备外置 eSIM 写卡贴（如 9eSIM、eSIM.me、5ber 等）插在实体卡槽中，将本站发放的 LPA 激活码写入后即可使用。港版/澳版/海外版原生支持 eSIM 的设备直接扫码安装即可。",
    qEn: "Can Mainland China iPhones or non-eSIM Android phones use these?",
    aEn: "Devices without built-in eSIM hardware cannot scan QR codes directly. You will need a removable eSIM adapter card (e.g., 9eSIM, eSIM.me, or 5ber) to write the LPA activation code. Devices with native eSIM support can install directly via QR.",
  },
  {
    qZh: "国内漫游 eSIM 一定能打开 Claude / ChatGPT 吗？",
    aZh: "关键看套餐的「出口 IP 国家」。香港（HK）出口通常无法直连 Claude，本站卡片已明确标注出口 IP 提示：标注 SG / 非港出口的国内漫游套餐更适合访问 Claude/ChatGPT；如不确定，建议先购买小流量包实测 IP 表现。",
    qEn: "Will China roaming eSIMs work with Claude or ChatGPT?",
    aEn: "Access depends on the exit IP country. Hong Kong (HK) exits are generally blocked by Claude. Each card clearly displays its exit IP tag—plans marked SG or non-HK exit are better suited for Claude/ChatGPT. We recommend testing a small plan first if unsure.",
  },
  {
    qZh: "「自动秒发」和「人工发码」有什么区别？",
    aZh: "「自动秒发」套餐支付成功后由系统全自动下发标准 GSMA eSIM 二维码（站内离线渲染 PNG + LPA 激活串 + 邮件通知），7×24 小时即时可用；「人工发码」主要是长效年卡、大流量卡及带手机号/保号类 eSIM，由客服按队列人工处理发码。",
    qEn: "What is the difference between Instant QR and Manual QR?",
    aEn: "Instant QR plans deliver a standard GSMA eSIM QR code automatically right after payment (offline local PNG rendering, copyable LPA string, and email notice) 24/7. Manual QR applies mainly to long-term 180–365 day and native number-bearing eSIM plans.",
  },
  {
    qZh: "eSIM 二维码可以多次扫码安装吗？",
    aZh: "绝大多数 GSMA eSIM 安装码仅支持一次性绑定到 1 台设备。请在确认设备兼容、网络稳定后再扫码安装，安装后切勿随意删除 eSIM 描述文件，以免无法重新恢复。",
    qEn: "Can I scan the eSIM QR code more than once?",
    aEn: "Most GSMA eSIM profiles are single-use and bind to one device only. Please verify device compatibility and ensure a stable Wi-Fi connection before scanning, and avoid deleting the profile after installation.",
  },
];

function formatPriceCny(price: number): string {
  const safe = Number.isFinite(price) ? price : 0;
  return `¥${safe.toFixed(2)}`;
}

function getCountryChipFlag(code: EsimCountryFilterCode): string {
  switch (code) {
    case "CN":
      return "🇨🇳";
    case "GB":
      return "🇬🇧";
    case "SG":
      return "🇸🇬";
    case "US":
      return "🇺🇸";
    case "JP":
      return "🇯🇵";
    case "PK":
      return "🇵🇰";
    case "HK":
      return "🇭🇰";
    case "OTHER":
      return "🌏";
    default:
      return "🌐";
  }
}

export default function EsimMallContent({
  locale = "zh-CN",
  initialProducts,
  initialSceneParam,
  initialCountryParam,
  heroH1,
  heroIntro,
  usdtRate,
  translatedNamesById,
}: EsimMallContentProps) {
  const isEn = locale === "en";
  const basePath = isEn ? "/en/products/esim" : "/products/esim";
  const router = useRouter();
  const searchParams = useSearchParams();
  const rate = usdtRate && Number.isFinite(usdtRate) && usdtRate > 0
    ? usdtRate
    : DEFAULT_STOREFRONT_USDT_RATE;

  const [sceneFilter, setSceneFilter] = useState<EsimSceneFilterKey>(() =>
    normalizeEsimSceneFilter(initialSceneParam ?? searchParams.get("scene"))
  );
  const [countryFilter, setCountryFilter] = useState<EsimCountryFilterCode>(() =>
    normalizeEsimCountryFilter(initialCountryParam ?? searchParams.get("country"))
  );
  const [keyword, setKeyword] = useState("");
  const [inStockOnly, setInStockOnly] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>("recommended");
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [quickCheckoutProduct, setQuickCheckoutProduct] = useState<string | null>(() => {
    const initial = searchParams.get("p") || searchParams.get("product") || "";
    return initial.trim() || null;
  });

  useEffect(() => {
    const requested = searchParams.get("p") || searchParams.get("product") || "";
    if (requested.trim()) {
      setQuickCheckoutProduct((current) => current || requested.trim());
    }
  }, [searchParams]);

  const updateUrlParams = useCallback(
    (nextScene: EsimSceneFilterKey, nextCountry: EsimCountryFilterCode) => {
      if (typeof window === "undefined") return;
      try {
        const url = new URL(window.location.href);
        if (nextScene && nextScene !== "all") {
          url.searchParams.set("scene", nextScene);
        } else {
          url.searchParams.delete("scene");
        }
        if (nextCountry && nextCountry !== "ALL") {
          url.searchParams.set("country", nextCountry);
        } else {
          url.searchParams.delete("country");
        }
        window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
      } catch {
        // Ignore history update failures in restricted webviews.
      }
    },
    []
  );

  const handleSelectScene = useCallback(
    (next: EsimSceneFilterKey) => {
      setSceneFilter(next);
      updateUrlParams(next, countryFilter);
    },
    [countryFilter, updateUrlParams]
  );

  const handleSelectCountry = useCallback(
    (next: EsimCountryFilterCode) => {
      setCountryFilter(next);
      updateUrlParams(sceneFilter, next);
    },
    [sceneFilter, updateUrlParams]
  );

  const handleResetFilters = useCallback(() => {
    setSceneFilter("all");
    setCountryFilter("ALL");
    setKeyword("");
    setInStockOnly(false);
    setSortMode("recommended");
    updateUrlParams("all", "ALL");
  }, [updateUrlParams]);

  const handleOpenProduct = useCallback((slugOrId: string) => {
    setQuickCheckoutProduct(slugOrId);
    if (typeof window !== "undefined") {
      try {
        const url = new URL(window.location.href);
        url.searchParams.set("p", slugOrId);
        window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
      } catch {
        // Ignore history errors.
      }
    }
  }, []);

  const handleCloseProduct = useCallback(() => {
    setQuickCheckoutProduct(null);
    if (typeof window !== "undefined") {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete("p");
        url.searchParams.delete("product");
        window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
      } catch {
        // Ignore history errors.
      }
    }
  }, []);

  const enrichedProducts = useMemo(() => {
    return initialProducts.map((product) => {
      const classification = classifyEsimCatalogProduct(product);
      const deliveryMode =
        typeof product.metadata?.delivery_mode === "string"
          ? product.metadata.delivery_mode
          : product.delivery_type;
      const isPreorder = isPreorderDeliveryMode(deliveryMode, product.metadata);
      const stockNum = Number(product.effective_stock ?? product.stock ?? 0);
      const isOutOfStock = !isPreorder && (product.status === "sold_out" || stockNum <= 0);
      const publicSlug = toPublicProductSlug(product.slug) || product.id;
      const displayName = isEn
        ? translatedNamesById?.[product.id] || product.name
        : product.name;
      return {
        product,
        classification,
        isPreorder,
        isOutOfStock,
        stockNum,
        publicSlug,
        displayName,
        priceNum: Number(product.price ?? product.min_price ?? 0),
        maxPriceNum: Number(product.max_price ?? product.price ?? 0),
      };
    });
  }, [initialProducts, isEn, translatedNamesById]);

  const sceneCounts = useMemo(() => {
    const counts: Record<EsimSceneFilterKey, number> = {
      all: enrichedProducts.length,
      cn_roaming: 0,
      travel_auto: 0,
      long_term_number: 0,
    };
    for (const item of enrichedProducts) {
      counts[item.classification.scene] += 1;
    }
    return counts;
  }, [enrichedProducts]);

  const countryCounts = useMemo(() => {
    const pool =
      sceneFilter === "all"
        ? enrichedProducts
        : enrichedProducts.filter((item) => item.classification.scene === sceneFilter);
    const counts = new Map<EsimCountryFilterCode, number>();
    for (const option of ESIM_HOT_COUNTRIES) {
      if (option.code === "ALL") {
        counts.set("ALL", pool.length);
      } else {
        counts.set(
          option.code,
          pool.filter((item) => matchesEsimCountryFilter(item.classification.countryCodes, option.code)).length
        );
      }
    }
    return counts;
  }, [enrichedProducts, sceneFilter]);

  const filteredProducts = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    const matched = enrichedProducts.filter((item) => {
      if (sceneFilter !== "all" && item.classification.scene !== sceneFilter) return false;
      if (!matchesEsimCountryFilter(item.classification.countryCodes, countryFilter)) return false;
      if (inStockOnly && item.isOutOfStock) return false;
      if (q) {
        const hay = `${item.product.name} ${item.displayName} ${item.publicSlug} ${item.classification.ipExportLabelZh} ${item.classification.ipExportLabelEn} ${item.classification.countryCodes.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortMode === "price_asc") {
      return [...matched].sort((a, b) => (a.isOutOfStock ? 1 : 0) - (b.isOutOfStock ? 1 : 0) || a.priceNum - b.priceNum);
    }
    if (sortMode === "price_desc") {
      return [...matched].sort((a, b) => (a.isOutOfStock ? 1 : 0) - (b.isOutOfStock ? 1 : 0) || b.priceNum - a.priceNum);
    }
    return matched;
  }, [enrichedProducts, sceneFilter, countryFilter, inStockOnly, keyword, sortMode]);

  const resolvedTitle = heroH1 || (isEn ? "Global Data eSIM" : "全球流量 eSIM");
  const resolvedIntro =
    heroIntro ||
    (isEn
      ? "Filter by China roaming (SG exit, Claude-ready), instant travel QR data plans, or long-term number-bearing eSIMs."
      : "按场景精选国内漫游（SG 出口可开 Claude）、出国大流量自动秒发与长效带号保号 eSIM，支付后站内离线出码。");

  return (
    <PublicLayout mobileNavigationUntilLg>
      <div className="mx-auto w-full max-w-[1260px] space-y-5 px-3 pb-10 pt-2 sm:px-5 lg:px-6">
        {/* Hero Header */}
        <section className="overflow-hidden rounded-[26px] border border-orange-200/80 bg-gradient-to-br from-[#fffaf3] via-[#fff5e8] to-[#ffeed9] p-4 shadow-[0_14px_38px_rgba(120,68,20,0.08)] sm:p-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-3xl space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-300/70 bg-white/85 px-3 py-1 text-xs font-semibold text-[#9a4611]">
                  <Globe className="h-3.5 w-3.5 text-primary" />
                  {isEn ? "White-Label Offline QR" : "白标本地离线出码"}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/90 bg-emerald-50/90 px-3 py-1 text-xs font-semibold text-emerald-800">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {isEn ? "Clear Exit IP & Delivery Labels" : "出口 IP / 发货方式明示"}
                </span>
              </div>
              <h1 className="text-2xl font-extrabold tracking-tight text-[#241b15] sm:text-3xl">
                {resolvedTitle}
              </h1>
              <p className="text-xs leading-6 text-[#6b5848] sm:text-sm">
                {resolvedIntro}
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2 text-xs text-[#6b5848]">
              <div className="inline-flex items-center gap-1.5 rounded-xl border border-orange-200/70 bg-white/80 px-3 py-2 font-medium">
                <QrCode className="h-4 w-4 text-primary" />
                <span>{isEn ? `${enrichedProducts.length} Active Plans` : `当前 ${enrichedProducts.length} 款套餐`}</span>
              </div>
              <button
                type="button"
                onClick={() => openPublicSupport()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#241b15]/15 bg-[#241b15] px-3.5 py-2 text-xs font-semibold text-[#faf6ef] transition hover:bg-[#3a2c22]"
              >
                <Headphones className="h-3.5 w-3.5" />
                <span>{isEn ? "Need Help Choosing?" : "不确定选哪款？问客服"}</span>
              </button>
            </div>
          </div>

          {/* Anti-Mistake Banner */}
          <div className="mt-4 flex flex-col gap-2 rounded-2xl border border-amber-300/80 bg-amber-50/90 p-3 text-xs leading-5 text-amber-950 sm:flex-row sm:items-center sm:gap-3 sm:px-4">
            <div className="flex shrink-0 items-center gap-1.5 font-bold text-amber-900">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              <span>{isEn ? "Before You Buy:" : "防买错必看："}</span>
            </div>
            <p className="min-w-0 flex-1 text-[11.5px] sm:text-xs">
              {isEn
                ? "Mainland China dual-SIM phones without built-in eSIM require an external eSIM adapter card (e.g. 9eSIM / eSIM.me). HK exit IPs generally cannot access Claude — look for the SG / non-HK exit badge below."
                : "国行无内置 eSIM 手机需搭配外置写卡贴（如 9eSIM / eSIM.me）使用；香港出口 IP 通常无法直连 Claude，需要用 Claude 请认准下方「SG / 非港出口 · 可开 Claude」标签。"}
            </p>
          </div>
        </section>

        {/* 3 Scenario Tabs */}
        <section
          aria-label={isEn ? "eSIM Scenario Filter" : "eSIM 场景筛选"}
          className="grid grid-cols-2 gap-2.5 lg:grid-cols-4"
        >
          {ESIM_SCENE_OPTIONS.map((option) => {
            const active = sceneFilter === option.key;
            const count = sceneCounts[option.key] ?? 0;
            const Icon =
              option.key === "cn_roaming"
                ? Sparkles
                : option.key === "travel_auto"
                  ? Zap
                  : option.key === "long_term_number"
                    ? Smartphone
                    : Globe;
            return (
              <button
                key={option.key}
                type="button"
                data-testid={`esim-scene-${option.key}`}
                aria-pressed={active}
                onClick={() => handleSelectScene(option.key)}
                className={cn(
                  "flex min-h-[52px] items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-left transition-all [-webkit-tap-highlight-color:transparent]",
                  active
                    ? "border-primary bg-gradient-to-r from-[#ea580c] to-[#f97316] text-white shadow-[0_8px_20px_rgba(234,88,12,0.24)]"
                    : "border-orange-200/80 bg-white/85 text-[#34281f] hover:border-orange-300 hover:bg-[#fffaf3]"
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className={cn(
                      "flex h-7 w-7 shrink-0 items-center justify-center rounded-xl",
                      active ? "bg-white/20 text-white" : "bg-orange-100 text-primary"
                    )}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="truncate text-xs font-bold sm:text-[13px]">
                    {isEn ? option.labelEn : option.labelZh}
                  </span>
                </span>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold",
                    active ? "bg-white/20 text-white" : "bg-orange-100/80 text-[#9a4611]"
                  )}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </section>

        {/* Country Chips + Search Toolbar */}
        <section className="space-y-3 rounded-2xl border border-orange-200/75 bg-white/82 p-3 shadow-xs backdrop-blur-sm sm:p-4">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {ESIM_HOT_COUNTRIES.map((country) => {
              const active = countryFilter === country.code;
              const count = countryCounts.get(country.code) ?? 0;
              return (
                <button
                  key={country.code}
                  type="button"
                  data-testid={`esim-country-${country.code}`}
                  aria-pressed={active}
                  onClick={() => handleSelectCountry(country.code)}
                  className={cn(
                    "inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-semibold transition [-webkit-tap-highlight-color:transparent]",
                    active
                      ? "border-[#241b15] bg-[#241b15] text-[#faf6ef]"
                      : "border-orange-200/80 bg-[#fffaf3] text-[#4c3c30] hover:border-orange-300"
                  )}
                >
                  <span aria-hidden="true">{getCountryChipFlag(country.code)}</span>
                  <span>{isEn ? country.labelEn : country.labelZh}</span>
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.2 text-[10.5px]",
                      active ? "bg-white/20 text-white" : "bg-orange-100/90 text-[#8a4518]"
                    )}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9a8675]" />
              <input
                type="search"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder={isEn ? "Search country, GB, SG exit, or plan name..." : "搜索国家、流量、SG 出口、带号保号或套餐名..."}
                className="h-10 w-full rounded-xl border border-orange-200/90 bg-[#fffdf9] pl-9 pr-9 text-xs text-[#241b15] outline-none transition focus:border-primary focus:ring-2 focus:ring-orange-200/70 sm:text-sm"
              />
              {keyword ? (
                <button
                  type="button"
                  onClick={() => setKeyword("")}
                  aria-label={isEn ? "Clear search" : "清空搜索"}
                  className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-[#8c7868] hover:bg-orange-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-orange-200/80 bg-[#fffdf9] px-3 text-xs font-medium text-[#4c3c30]">
                <input
                  type="checkbox"
                  checked={inStockOnly}
                  onChange={(e) => setInStockOnly(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-primary"
                />
                <span>{isEn ? "In stock only" : "仅看有货"}</span>
              </label>

              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                aria-label={isEn ? "Sort plans" : "排序方式"}
                className="h-10 rounded-xl border border-orange-200/80 bg-[#fffdf9] px-3 text-xs font-medium text-[#4c3c30] outline-none focus:border-primary"
              >
                <option value="recommended">{isEn ? "Recommended" : "推荐排序"}</option>
                <option value="price_asc">{isEn ? "Price: Low to High" : "价格从低到高"}</option>
                <option value="price_desc">{isEn ? "Price: High to Low" : "价格从高到低"}</option>
              </select>
            </div>
          </div>
        </section>

        {/* Product List */}
        {filteredProducts.length === 0 ? (
          <section className="rounded-3xl border border-dashed border-orange-300/80 bg-white/80 px-5 py-12 text-center shadow-xs">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-100 text-primary">
              <Wifi className="h-6 w-6" />
            </div>
            <h2 className="mt-3 text-base font-bold text-[#241b15]">
              {sceneFilter === "cn_roaming" || sceneFilter === "travel_auto"
                ? isEn
                  ? "This instant QR batch is being stocked"
                  : "该分区首批精选自动秒发套餐正在筹备上架中"
                : isEn
                  ? "No matching eSIM plans found"
                  : "未找到符合条件的 eSIM 套餐"}
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-xs leading-6 text-[#6f5d4e]">
              {sceneFilter === "cn_roaming" || sceneFilter === "travel_auto"
                ? isEn
                  ? "We are finalizing supply checks for instant QR plans (SG exit Claude-ready & travel data). You can browse all live long-term eSIMs or contact support."
                  : "我们正在完成首批直连秒发套餐（国内 SG 出口可开 Claude 与出国大流量）的供货核验。您可先浏览全部在售长效 eSIM 或联系客服咨询。"
                : isEn
                  ? "Try clearing your country or keyword filter to see all live eSIM plans."
                  : "您可以清空关键词或切换筛选条件查看全部在售 eSIM 套餐。"}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex min-h-[40px] items-center justify-center rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:opacity-95"
              >
                {isEn ? "View All eSIMs" : "查看全部 eSIM"}
              </button>
              <button
                type="button"
                onClick={() => openPublicSupport()}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-orange-200 bg-[#fffaf3] px-4 py-2 text-xs font-semibold text-[#4c3c30] transition hover:bg-orange-50"
              >
                <Headphones className="h-3.5 w-3.5" />
                <span>{isEn ? "Contact Support" : "联系客服"}</span>
              </button>
            </div>
          </section>
        ) : (
          <section
            aria-label={isEn ? "eSIM Product List" : "eSIM 商品列表"}
            className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3"
          >
            {filteredProducts.map((item) => {
              const { product, classification, isOutOfStock, isPreorder, stockNum, publicSlug, displayName, priceNum, maxPriceNum } = item;
              const detailHref = isEn
                ? `/en/products/${encodeURIComponent(publicSlug)}`
                : `/products/${encodeURIComponent(publicSlug)}`;
              const stockText = getPublicStockDisplay(stockNum, {
                deliveryType: product.delivery_type,
                metadata: product.metadata,
              });
              const usdApprox = isEn ? convertCnyToUsd(priceNum, rate) : null;
              const hasPriceRange = Number.isFinite(maxPriceNum) && maxPriceNum > priceNum + 0.01;
              const imageSrc = resolveProductImageSrc(product.image_url, {
                name: product.name,
                slug: product.slug,
                category: "sim-cards",
              });

              return (
                <a
                  key={product.id}
                  href={detailHref}
                  data-testid="esim-product-card"
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
                      return;
                    }
                    event.preventDefault();
                    handleOpenProduct(publicSlug);
                  }}
                  className={cn(
                    "group flex h-full flex-col justify-between gap-3 rounded-2xl border bg-white/92 p-4 shadow-[0_6px_22px_rgba(92,50,18,0.05)] transition-all hover:-translate-y-0.5 hover:border-orange-300 hover:shadow-[0_12px_28px_rgba(120,68,20,0.1)] [-webkit-tap-highlight-color:transparent]",
                    isOutOfStock ? "border-slate-200/90 opacity-85" : "border-orange-200/80"
                  )}
                >
                  <div className="space-y-3">
                    {/* Card Header */}
                    <div className="flex items-start gap-3">
                      <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-orange-100 bg-[#fff8ef]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={imageSrc}
                          alt={displayName}
                          onError={(e) => setProductImageFallback(e.currentTarget)}
                          className="h-full w-full object-cover"
                          loading="lazy"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h2 className="line-clamp-2 text-[14px] font-bold leading-5 text-[#241b15] group-hover:text-primary">
                          {displayName}
                        </h2>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold",
                              classification.isAutoDelivery
                                ? "bg-emerald-100/90 text-emerald-800"
                                : "bg-amber-100/90 text-amber-800"
                            )}
                          >
                            {classification.isAutoDelivery ? (
                              <Zap className="h-3 w-3" />
                            ) : (
                              <QrCode className="h-3 w-3" />
                            )}
                            {classification.isAutoDelivery
                              ? isEn
                                ? "Instant QR"
                                : "自动秒发"
                              : isEn
                                ? "Manual QR"
                                : "人工发码"}
                          </span>

                          <span
                            className={cn(
                              "inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-semibold",
                              isOutOfStock
                                ? "bg-slate-100 text-slate-600"
                                : "bg-orange-50 text-[#9a4611]"
                            )}
                          >
                            {isOutOfStock
                              ? isEn
                                ? "Sold Out"
                                : "已售罄"
                              : isPreorder
                                ? isEn
                                  ? "Pre-Order"
                                  : "预约"
                                : stockText?.label || (isEn ? "In Stock" : "有货")}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Exit IP & Claude Readiness Tag */}
                    <div
                      className={cn(
                        "flex items-start gap-1.5 rounded-xl border px-2.5 py-2 text-[11.5px] leading-4",
                        classification.supportsClaude === true
                          ? "border-sky-200 bg-sky-50/90 text-sky-900"
                          : classification.supportsClaude === false
                            ? "border-rose-200/80 bg-rose-50/75 text-rose-900"
                            : "border-orange-100 bg-[#fff9f1] text-[#5e4d40]"
                      )}
                    >
                      <Wifi className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span className="font-semibold">
                        {isEn ? classification.ipExportLabelEn : classification.ipExportLabelZh}
                      </span>
                    </div>

                    {/* Device Adapter Reminder */}
                    <div className="flex items-center gap-1.5 text-[11px] text-[#7a6757]">
                      <Smartphone className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                      <span>{isEn ? classification.writeCardHintEn : classification.writeCardHintZh}</span>
                    </div>
                  </div>

                  {/* Card Footer: Price + CTA */}
                  <div className="flex items-end justify-between border-t border-orange-100/80 pt-3">
                    <div>
                      <div className="flex items-baseline gap-1">
                        <span className="text-lg font-extrabold tracking-tight text-[#c2410c]">
                          {formatPriceCny(priceNum)}
                        </span>
                        {hasPriceRange ? (
                          <span className="text-[11px] font-medium text-[#8c7868]">
                            {isEn ? "+" : "起"}
                          </span>
                        ) : null}
                      </div>
                      {isEn && usdApprox !== null ? (
                        <p className="text-[10.5px] text-[#8c7868]">
                          ≈ ${usdApprox.toFixed(2)} USD (CNY settlement)
                        </p>
                      ) : null}
                    </div>

                    <span
                      className={cn(
                        "inline-flex min-h-[34px] items-center justify-center rounded-xl px-3 py-1.5 text-xs font-semibold transition",
                        isOutOfStock
                          ? "bg-slate-100 text-slate-500"
                          : "bg-orange-100 text-[#9a4611] group-hover:bg-primary group-hover:text-white"
                      )}
                    >
                      {isOutOfStock
                        ? isEn
                          ? "Out of Stock"
                          : "暂缺"
                        : isEn
                          ? "View Plans"
                          : "查看套餐"}
                    </span>
                  </div>
                </a>
              );
            })}
          </section>
        )}

        {/* FAQ Accordion */}
        <section className="rounded-3xl border border-orange-200/75 bg-white/85 p-4 shadow-xs sm:p-6">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-base font-extrabold text-[#241b15] sm:text-lg">
              {isEn ? "eSIM Frequently Asked Questions" : "eSIM 选购与安装常见问题"}
            </h2>
            <button
              type="button"
              onClick={() => router.push(isEn ? "/en/products/sim-cards" : "/products/sim-cards")}
              className="shrink-0 text-xs font-semibold text-primary underline-offset-4 hover:underline"
            >
              {isEn ? "Physical SIM Cards →" : "查看实体 SIM 卡 →"}
            </button>
          </div>
          <div className="divide-y divide-orange-100/90">
            {ESIM_ZONE_FAQS.map((faq, idx) => {
              const open = openFaqIdx === idx;
              return (
                <div key={idx} className="py-2.5">
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenFaqIdx(open ? null : idx)}
                    className="flex w-full items-center justify-between gap-3 py-1 text-left text-xs font-bold text-[#2f241c] sm:text-sm"
                  >
                    <span>{isEn ? faq.qEn : faq.qZh}</span>
                    <ChevronDown
                      className={cn(
                        "h-4 w-4 shrink-0 text-[#8a7565] transition-transform",
                        open && "rotate-180"
                      )}
                    />
                  </button>
                  {open ? (
                    <p className="mt-1.5 pr-6 text-xs leading-6 text-[#68574a]">
                      {isEn ? faq.aEn : faq.aZh}
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <LiquidGlassCheckoutModal
        productId={quickCheckoutProduct}
        returnTo={basePath}
        onClose={handleCloseProduct}
      />
    </PublicLayout>
  );
}
