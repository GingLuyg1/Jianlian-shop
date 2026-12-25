"use client";

import { track } from "@/lib/analytics/client";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowRight, Loader2, Search, Sparkles, X } from "lucide-react";

import { startStorefrontPageExit } from "@/lib/motion/storefront-page-transition";
import { toPublicProductSlug } from "@/lib/products/public-slug.mjs";
import { cn } from "@/lib/utils";
import { resolveProductImageSrc } from "@/components/products/product-ui";
import { formatStorefrontProductName, resolveProductBrandImageUrl } from "@/lib/products/sim-brand-presentation";
import liquidStyles from "./LiquidGlassTopBar.module.css";

interface SearchPreviewItem {
  id: string;
  slug: string;
  name: string;
  categoryPath: string;
  priceText: string;
  imageUrl: string | null;
  inStock: boolean;
}

const HOT_SEARCH_QUERIES = [
  "美区 Apple ID",
  "ChatGPT",
  "Giffgaff",
  "Gemini",
  "Gmail",
  "Steam 礼品卡",
  "香港 Apple ID",
] as const;

interface LiquidGlobalSearchBarProps {
  className?: string;
  onActiveChange?: (active: boolean) => void;
  focusTrigger?: number;
}

export default function LiquidGlobalSearchBar({
  className,
  onActiveChange,
  focusTrigger = 0,
}: LiquidGlobalSearchBarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<SearchPreviewItem[]>([]);
  const [totalMatches, setTotalMatches] = useState(0);

  const trimmed = query.trim();

  useEffect(() => {
    onActiveChange?.(open || Boolean(trimmed));
  }, [open, trimmed, onActiveChange]);

  useEffect(() => {
    if (focusTrigger > 0) {
      inputRef.current?.focus();
      setOpen(true);
    }
  }, [focusTrigger]);

  const navigateWithTransition = useCallback(
    (targetHref: string) => {
      setOpen(false);
      const synthetic = {
        button: 0,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        preventDefault() {},
      };
      const handled = startStorefrontPageExit(
        synthetic,
        pathname,
        targetHref,
        () => router.push(targetHref),
        () => router.prefetch(targetHref)
      );
      if (!handled) {
        router.push(targetHref);
      }
    },
    [pathname, router]
  );

  // 点击外部或 Esc 收起浮层；支持 Ctrl/Cmd + K 快速聚焦
  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      } else if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        inputRef.current?.blur();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  // 220ms 防抖实时检索全站公开商品
  useEffect(() => {
    if (!trimmed) {
      setResults([]);
      setTotalMatches(0);
      setLoading(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setLoading(true);

    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({
        keyword: trimmed,
        pageSize: "6",
        page: "1",
      });
      fetch(`/api/catalog/products?${params.toString()}`, {
        cache: "no-store",
        signal: controller.signal,
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((payload: {
          success?: boolean;
          data?: {
            total?: number;
            products?: Array<{
              id?: string;
              slug?: string;
              name?: string;
              category_path?: string | null;
              price?: number;
              min_price?: number;
              image_url?: string | null;
              status?: string;
              effective_stock?: number;
              stock?: number;
            }>;
          };
        } | null) => {
          if (cancelled) return;
          const rows = payload?.data?.products;
          if (!payload?.success || !Array.isArray(rows)) {
            setResults([]);
            setTotalMatches(0);
            return;
          }
          const mapped: SearchPreviewItem[] = rows
            .filter((item) => typeof item.name === "string" && item.name.trim())
            .map((item) => {
              const slugOrId =
                (typeof item.slug === "string" && item.slug.trim()) ||
                (typeof item.id === "string" ? item.id.trim() : "");
              const rawPrice = Number(item.min_price ?? item.price ?? 0);
              const stockVal = Number(item.effective_stock ?? item.stock ?? 0);
              return {
                id: String(item.id ?? slugOrId),
                slug: slugOrId,
                name: String(item.name ?? "").trim(),
                categoryPath: String(item.category_path ?? "精选商品"),
                priceText: Number.isFinite(rawPrice) && rawPrice > 0 ? `¥${rawPrice.toFixed(2)}` : "查看详情",
                imageUrl: typeof item.image_url === "string" && item.image_url.trim() ? item.image_url : null,
                inStock: item.status !== "sold_out" && stockVal > 0,
              };
            });
          setResults(mapped);
          track(mapped.length ? "search" : "empty");
          setTotalMatches(Number(payload.data?.total ?? mapped.length));
        })
        .catch(() => {
          if (!cancelled) {
            setResults([]);
            setTotalMatches(0);
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const isEnPath = pathname === "/en" || pathname.startsWith("/en/");
    const allBase = isEnPath ? "/en/products/all" : "/products/all";
    if (!trimmed) {
      navigateWithTransition(allBase);
      return;
    }
    navigateWithTransition(`${allBase}?keyword=${encodeURIComponent(trimmed)}`);
  };

  return (
    <div
      ref={containerRef}
      data-testid="liquid-global-search"
      className={cn("relative z-20 w-full min-w-0", className)}
    >
      <form
        onSubmit={handleSubmit}
        role="search"
        aria-label="全站商品实时搜索"
        data-focused={open ? "true" : undefined}
        className={cn("w-full px-3.5", liquidStyles.liquidSearchShell)}
      >
        <Search className="h-4 w-4 shrink-0 text-[#8D6E57]" />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
          }}
          placeholder="搜索 Apple ID、ChatGPT、Giffgaff、礼品卡…"
          aria-label="搜索商品名称、地区或服务"
          className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-[13px] font-medium text-[#1E1713] placeholder:text-[#8E7A69] focus:outline-none [&::-webkit-search-cancel-button]:hidden"
        />
        {loading ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#C85A26]" />
        ) : query ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
            aria-label="清空搜索词"
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#241B15]/10 text-[#5C4B3E] transition hover:bg-[#241B15]/20 hover:text-[#1E1713]"
          >
            <X className="h-3 w-3" />
          </button>
        ) : (
          <kbd className="hidden shrink-0 items-center rounded-md border border-[#8A5E3A]/18 bg-white/75 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#8E7866] lg:inline-flex">
            ⌘K
          </kbd>
        )}
      </form>

      {/* 液态玻璃实时联想与热门搜索浮层 */}
      {open ? (
        <div
          data-testid="liquid-search-dropdown"
          className={cn("p-3", liquidStyles.liquidSearchDropdown)}
        >
          {!trimmed ? (
            <div className="space-y-2.5 px-1 py-0.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#8A7463]">
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="h-3 w-3 text-[#C85A26]" />
                  <span>热门搜索</span>
                </span>
                <span className="text-[10.5px] text-[#A28D7C]">输入关键词即刻检索全站商品</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {HOT_SEARCH_QUERIES.map((hot) => (
                  <button
                    key={hot}
                    type="button"
                    onClick={() => {
                      setQuery(hot);
                      inputRef.current?.focus();
                    }}
                    className="rounded-full border border-[#8A5E3A]/14 bg-white/86 px-3 py-1 text-xs font-semibold text-[#3C2F26] shadow-2xs transition hover:border-[#C85A26]/45 hover:bg-white hover:text-[#C24D18]"
                  >
                    {hot}
                  </button>
                ))}
              </div>
            </div>
          ) : loading && results.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-7 text-xs font-medium text-[#7A685B]">
              <Loader2 className="h-4 w-4 animate-spin text-[#C85A26]" />
              <span>正在检索「{trimmed}」…</span>
            </div>
          ) : results.length > 0 ? (
            <div className="space-y-1">
              <div className="flex items-center justify-between px-2 pb-1 text-[11px] font-medium text-[#8A7463]">
                <span>匹配商品</span>
                <span>共找到 {totalMatches} 款</span>
              </div>
              {results.map((item) => {
                const publicSlug = toPublicProductSlug(item.slug) || item.id;
                const isEnPath = pathname === "/en" || pathname.startsWith("/en/");
                const targetHref = `${isEnPath ? "/en" : ""}/products/${encodeURIComponent(publicSlug)}`;
                const resolvedImg = resolveProductBrandImageUrl(item.imageUrl, {
                  id: item.id,
                  slug: item.slug,
                  name: item.name,
                  categoryPath: item.categoryPath,
                });
                const displayName = formatStorefrontProductName(item.name, {
                  id: item.id,
                  slug: item.slug,
                  name: item.name,
                  categoryPath: item.categoryPath,
                });
                return (
                  <Link
                    key={item.id}
                    data-analytics-product={item.id}
                    href={targetHref}
                    onClick={(e) => {
                      e.preventDefault();
                      navigateWithTransition(targetHref);
                    }}
                    className="group flex items-center justify-between gap-3 rounded-2xl px-2.5 py-2 transition-colors hover:bg-[#FAF1E6]/90"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {resolvedImg ? (
                        <img
                          src={resolveProductImageSrc(resolvedImg)}
                          alt={displayName}
                          className="h-9 w-9 shrink-0 rounded-xl border border-[#8A5E3A]/12 bg-white object-cover"
                        />
                      ) : (
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#8A5E3A]/12 bg-[#FAF2E8] text-xs font-bold text-[#B45328]">
                          JL
                        </span>
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-bold text-[#1E1713] group-hover:text-[#C24D18]">
                          {displayName}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[#837062]">
                          <span className="truncate">{item.categoryPath}</span>
                          <span
                            className={cn(
                              "shrink-0 rounded-full px-1.5 py-0.2 text-[10px] font-semibold",
                              item.inStock
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-stone-100 text-stone-500"
                            )}
                          >
                            {item.inStock ? "有货" : "售罄"}
                          </span>
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[13px] font-extrabold text-[#C24D18]">
                      {item.priceText}
                    </span>
                  </Link>
                );
              })}

              <button
                type="button"
                onClick={() => navigateWithTransition(`${pathname === "/en" || pathname.startsWith("/en/") ? "/en" : ""}/products/all?keyword=${encodeURIComponent(trimmed)}`)}
                className="mt-1 flex w-full items-center justify-between rounded-xl border-t border-[#8A5E3A]/10 px-2.5 pb-1 pt-2.5 text-xs font-bold text-[#B45328] transition hover:text-[#9A3D12]"
              >
                <span>查看「{trimmed}」的全部 {totalMatches} 款商品</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <div className="py-6 text-center text-xs text-[#7A685B]">
              <div>未找到与「{trimmed}」直接匹配的商品</div>
              <button
                type="button"
                onClick={() => navigateWithTransition(`${pathname === "/en" || pathname.startsWith("/en/") ? "/en" : ""}/products/all?keyword=${encodeURIComponent(trimmed)}`)}
                className="mt-2 inline-flex items-center gap-1 font-semibold text-[#C24D18] hover:underline"
              >
                <span>前往全部商品页筛选</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
