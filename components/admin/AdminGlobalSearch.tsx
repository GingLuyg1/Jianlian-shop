"use client";
import { statusLabel } from '@/lib/admin/display-labels';


import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronUp, Loader2, Search, UserCheck, X } from "lucide-react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { dispatchAdminNavStart } from "./admin-nav-events";
import glass from "./v2/AdminPremiumGlass.module.css";

type SearchResult = {
  id: string;
  group: string;
  typeLabel: string;
  businessNo: string;
  title: string;
  subtitle: string | null;
  itemSummary?: string | null;
  userLabel: string | null;
  amountLabel: string | null;
  status: string | null;
  createdAt: string | null;
  href: string;
  exact: boolean;
};

type SearchGroup = {
  group: string;
  label: string;
  results: SearchResult[];
  error?: string;
};

type SearchPayload = {
  keyword: string;
  groups: SearchGroup[];
  total: number;
  error?: string;
};

function formatDate(value: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

const DEFAULT_GROUP_VISIBLE_COUNT = 5;

export default function AdminGlobalSearch() {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [keyword, setKeyword] = useState("");
  const [payload, setPayload] = useState<SearchPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  const visibleGroups = useMemo(() => {
    if (!payload) return [];
    return payload.groups.map((group) => {
      const expanded = Boolean(expandedGroups[group.group]);
      const limit = expanded || group.group === "users" ? group.results.length : DEFAULT_GROUP_VISIBLE_COUNT;
      return {
        ...group,
        totalCount: group.results.length,
        expanded,
        visibleResults: group.results.slice(0, limit),
      };
    });
  }, [payload, expandedGroups]);

  const flatResults = useMemo(() => visibleGroups.flatMap((group) => group.visibleResults), [visibleGroups]);

  useEffect(() => {
    setActiveIndex((prev) => {
      if (flatResults.length === 0) return 0;
      return Math.min(prev, flatResults.length - 1);
    });
  }, [flatResults.length]);

  useEffect(() => {
    const value = keyword.trim();
    setActiveIndex(0);
    setExpandedGroups({});
    if (value.length === 0) {
      setPayload(null);
      setError("");
      setLoading(false);
      return;
    }
    if (value.length < 2) {
      setPayload(null);
      setError("请输入至少 2 个字符");
      setLoading(false);
      setOpen(true);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError("");
      setOpen(true);
      try {
        const response = await fetch(`/api/admin/global-search?q=${encodeURIComponent(value)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const result = (await response.json().catch(() => null)) as SearchPayload | null;
        if (!response.ok) throw new Error(result?.error ?? "搜索失败");
        setPayload(result);
      } catch (searchError) {
        if ((searchError as { name?: string }).name === "AbortError") return;
        setPayload(null);
        setError(searchError instanceof Error ? searchError.message : "搜索失败");
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, 260);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [keyword]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
        if (keyword.trim()) setOpen(true);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [keyword]);

  function navigateToResult(href: string) {
    setOpen(false);
    dispatchAdminNavStart(href);
    router.push(href);
  }

  function openActiveResult() {
    const result = flatResults[activeIndex];
    if (!result) return;
    navigateToResult(result.href);
  }

  return (
    <div ref={containerRef} className="relative min-w-0 w-full max-w-xl flex-1">
      <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--admin-v2-text-muted)]" />
      <Input
        ref={inputRef}
        id="admin-global-search-input"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open && Boolean(keyword.trim())}
        aria-controls="admin-global-search-results"
        aria-activedescendant={open && flatResults[activeIndex] ? `admin-global-search-result-${activeIndex}` : undefined}
        value={keyword}
        onChange={(event) => {
          setKeyword(event.target.value);
          setOpen(true);
        }}
        onFocus={() => keyword.trim() && setOpen(true)}
        onKeyDown={(event) => {
          if (!open) return;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setActiveIndex((value) => Math.min(flatResults.length - 1, value + 1));
          }
          if (event.key === "ArrowUp") {
            event.preventDefault();
            setActiveIndex((value) => Math.max(0, value - 1));
          }
          if (event.key === "Enter") {
            event.preventDefault();
            openActiveResult();
          }
        }}
        placeholder="搜索订单号、支付/平台单号、用户邮箱、商品名称..."
        className="h-9 w-full rounded-[var(--admin-v2-control-radius)] border-[var(--admin-v2-border)] bg-[var(--admin-v2-surface-muted)] pl-9 pr-16 text-sm text-[var(--admin-v2-text-primary)] transition-[background-color,border-color,box-shadow] duration-200 placeholder:text-[var(--admin-v2-text-muted)] focus-visible:border-[var(--admin-v2-primary)] focus-visible:bg-[var(--admin-v2-surface)] focus-visible:ring-[var(--admin-v2-primary)]"
      />
      {loading ? (
        <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[var(--admin-v2-text-muted)]" />
      ) : keyword ? (
        <button
          type="button"
          aria-label="清空搜索"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            setKeyword("");
            setPayload(null);
            setError("");
            setOpen(false);
            inputRef.current?.focus();
          }}
          className="absolute right-2.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-[var(--admin-v2-text-muted)] transition-colors duration-150 hover:bg-[#e5ecf9] hover:text-[var(--admin-v2-text-primary)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      ) : (
        <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 items-center rounded-md border border-[#d6e0f0] bg-white/80 px-1.5 py-0.5 font-sans text-[10px] font-medium text-[var(--admin-v2-text-muted)] sm:inline-flex">
          Ctrl K
        </kbd>
      )}

      {open && keyword.trim() ? (
        <div id="admin-global-search-results" role="listbox" aria-label="全局搜索结果" className={cn(glass.searchPopover, "absolute left-0 right-0 top-11 z-50 max-h-[min(560px,calc(100dvh-88px))] overflow-hidden")}>
          {error ? (
            <div className="px-4 py-5 text-sm text-[var(--admin-v2-danger-foreground)]">{error}</div>
          ) : loading && !payload ? (
            <div className="flex items-center gap-2 px-4 py-5 text-sm text-[var(--admin-v2-text-muted)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>正在搜索...</span>
            </div>
          ) : payload && payload.total === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-[var(--admin-v2-text-muted)]">
              <div className="font-semibold text-[var(--admin-v2-text-primary)]">未找到相关业务记录</div>
              <div className="mt-1">请检查编号、邮箱或商品名称是否正确。</div>
            </div>
          ) : payload ? (
            <div className="max-h-[min(560px,calc(100dvh-88px))] overflow-y-auto py-2">
              {visibleGroups.map((group, groupIdx) => {
                if (!group.visibleResults.length && !group.error) return null;
                const hiddenCount = Math.max(0, group.totalCount - group.visibleResults.length);
                const isPinnedUsers = group.group === "users" && group.visibleResults.length > 0;
                return (
                  <div key={group.group} className={cn("py-1.5", groupIdx > 0 && "border-t border-[#e8eef8]/80")}>
                    <div className="flex items-center justify-between px-4 py-1 text-xs font-semibold text-[var(--admin-v2-text-muted)]">
                      <span className="inline-flex items-center gap-2">
                        <span>{group.label}</span>
                        {isPinnedUsers ? (
                          <span className={glass.userPinBadge}>
                            <UserCheck className="h-3 w-3" />
                            <span>账户直达</span>
                          </span>
                        ) : null}
                      </span>
                      {group.error ? <span className="text-[var(--admin-v2-danger-foreground)]">{group.error}</span> : <span className="font-mono text-[11px]">{group.totalCount}</span>}
                    </div>
                    <div className="space-y-1 px-2">
                      {group.visibleResults.map((result) => {
                        const index = flatResults.findIndex((item) => item.id === result.id && item.group === result.group);
                        return (
                          <Link
                            id={`admin-global-search-result-${index}`}
                            role="option"
                            aria-selected={index === activeIndex}
                            key={`${result.group}-${result.id}`}
                            prefetch={false}
                            href={result.href}
                            onClick={(event) => {
                              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
                                return;
                              }
                              event.preventDefault();
                              navigateToResult(result.href);
                            }}
                            className={cn(
                              glass.searchItem,
                              "block rounded-xl px-3 py-2 text-sm",
                              index === activeIndex
                                ? cn(glass.searchItemActive, "bg-[var(--admin-v2-selected)]")
                                : "hover:bg-[var(--admin-v2-surface-muted)]"
                            )}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="rounded-[var(--admin-v2-status-radius)] bg-[var(--admin-v2-surface-muted)] px-1.5 py-0.5 text-[11px] text-[var(--admin-v2-text-secondary)]">{result.typeLabel}</span>
                                  <span className="truncate font-semibold text-[var(--admin-v2-text-primary)]">{result.title}</span>
                                </div>
                                {result.group === "orders" && result.itemSummary ? (
                                  <div className="mt-1 truncate text-xs font-medium text-[var(--admin-v2-text-secondary)]">{result.itemSummary}</div>
                                ) : result.businessNo ? (
                                  <div className="mt-1 truncate font-mono text-xs text-[var(--admin-v2-text-muted)]">{result.businessNo}</div>
                                ) : null}
                                {result.subtitle ? <div className="mt-1 truncate text-xs text-[var(--admin-v2-text-muted)]">{result.subtitle}</div> : null}
                              </div>
                              <div className="shrink-0 text-right text-xs text-[var(--admin-v2-text-muted)]">
                                {result.amountLabel ? <div className="font-semibold text-[var(--admin-v2-primary)]">{result.amountLabel}</div> : null}
                                {result.status ? <div>{statusLabel(result.status)}</div> : null}
                                <div>{formatDate(result.createdAt)}</div>
                              </div>
                            </div>
                            {result.userLabel ? <div className="mt-1 truncate text-xs text-[var(--admin-v2-text-muted)]">用户：{result.userLabel}</div> : null}
                          </Link>
                        );
                      })}
                    </div>
                    {group.group !== "users" && group.totalCount > DEFAULT_GROUP_VISIBLE_COUNT ? (
                      <div className="px-3 pt-1.5">
                        <button
                          type="button"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() =>
                            setExpandedGroups((prev) => ({ ...prev, [group.group]: !prev[group.group] }))
                          }
                          className="inline-flex items-center gap-1 rounded-full border border-[#d9e3f4] bg-[#f4f7fd] px-3 py-1 text-xs font-medium text-[var(--admin-v2-primary)] transition-colors duration-150 hover:border-[#bdd0f5] hover:bg-[#e9f0ff]"
                        >
                          {group.expanded ? (
                            <>
                              <ChevronUp className="h-3.5 w-3.5" />
                              <span>收起</span>
                            </>
                          ) : (
                            <>
                              <ChevronDown className="h-3.5 w-3.5" />
                              <span>展开剩余 {hiddenCount} 条</span>
                            </>
                          )}
                        </button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
