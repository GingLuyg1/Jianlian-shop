"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";
import { dispatchAdminNavStart } from "./admin-nav-events";
import glass from "./v2/AdminPremiumGlass.module.css";
import {
  adminNavigationItems,
  getAdminNavigationGroup,
  isAdminNavigationGroupActive,
  isAdminNavigationLinkActive,
  type AdminNavigationGroupKey,
} from "./admin-navigation";
import { toggleNavigationGroup } from "./admin-navigation-state.mjs";
import { clearLegacyLocalTickets } from "@/lib/tickets/types";
import { invalidateAdminTicketSummaryCache } from "@/lib/admin/ticket-summary-client";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const prefetchedAdminHrefs = new Map<string, number>();
const ADMIN_PREFETCH_TTL_MS = 60_000;

let lastAdminSliderGeometry: { top: number; left: number; width: number; height: number } | null = null;

export default function AdminSidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const prefetchAdminHref = useCallback((href: string) => {
    if (!href || typeof window === "undefined") return;
    const now = Date.now();
    const prev = prefetchedAdminHrefs.get(href) ?? 0;
    if (now - prev < ADMIN_PREFETCH_TTL_MS) return;
    prefetchedAdminHrefs.set(href, now);
    router.prefetch(href);
  }, [router]);
  const searchParams = useSearchParams();
  const productView = searchParams.get("view");
  const agentTab = searchParams.get("tab");
  const routeGroup = getAdminNavigationGroup(pathname);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const item of adminNavigationItems) {
      if (item.type === "group") {
        initial[item.key] = true;
      }
    }
    if (routeGroup) {
      initial[routeGroup] = true;
    }
    return initial;
  });
  const [pendingBadges, setPendingBadges] = useState<{
    apiApplications: number;
    tickets: number;
    privacyRequests: number;
    refunds: number;
  }>({
    apiApplications: 0,
    tickets: 0,
    privacyRequests: 0,
    refunds: 0,
  });

  const navRef = useRef<HTMLElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const lastBadgesFetchAtRef = useRef<number>(0);
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  useEffect(() => {
    setPendingHref(null);
  }, [pathname, productView, agentTab]);

  useEffect(() => {
    if (!pendingHref) return;
    const timer = window.setTimeout(() => setPendingHref(null), 5000);
    return () => window.clearTimeout(timer);
  }, [pendingHref]);

  const handleNavClick = (event: React.MouseEvent<HTMLAnchorElement>, href: string) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    setPendingHref(href);
    dispatchAdminNavStart(href);
  };

  const syncPendingBadges = useCallback(async (options?: { forceFresh?: boolean }) => {
    if (typeof window === "undefined") return;
    if (!options?.forceFresh && typeof document !== "undefined" && document.visibilityState === "hidden") {
      return;
    }
    lastBadgesFetchAtRef.current = Date.now();
    clearLegacyLocalTickets();
    try {
      const endpoint = options?.forceFresh ? "/api/admin/pending-badges?fresh=1" : "/api/admin/pending-badges";
      const res = await fetch(endpoint, { cache: "no-store" });
      if (!res.ok) return;
      const payload = (await res.json().catch(() => null)) as {
        apiApplications?: number;
        tickets?: number;
        privacyRequests?: number;
        refunds?: number;
      } | null;
      if (!payload) return;
      setPendingBadges({
        apiApplications: Number(payload.apiApplications ?? 0),
        tickets: Number(payload.tickets ?? 0),
        privacyRequests: Number(payload.privacyRequests ?? 0),
        refunds: Number(payload.refunds ?? 0),
      });
    } catch {
      // Fail quietly; keep previous counts until next refresh.
    }
  }, []);

  useEffect(() => {
    const FOCUS_THROTTLE_MS = 30_000;
    void syncPendingBadges();
    const onRefresh = () => {
      invalidateAdminTicketSummaryCache();
      void syncPendingBadges({ forceFresh: true });
    };
    const onFocusOrVisible = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (Date.now() - lastBadgesFetchAtRef.current < FOCUS_THROTTLE_MS) return;
      void syncPendingBadges();
    };
    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void syncPendingBadges();
    }, 60_000);
    window.addEventListener("jianlian-admin-badges-updated", onRefresh);
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("jianlian-admin-badges-updated", onRefresh);
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
  }, [syncPendingBadges]);

  useEffect(() => {
    if (routeGroup) {
      setOpenSections((prev) => ({ ...prev, [routeGroup]: true }));
    }
  }, [pathname, routeGroup]);

  useIsomorphicLayoutEffect(() => {
    const nav = navRef.current;
    const indicator = indicatorRef.current;
    if (!nav || !indicator) return;

    const updateIndicator = () => {
      const pageLinks = Array.from(nav.querySelectorAll<HTMLElement>('[aria-current="page"]'));
      const visibleActiveLink = pageLinks.find((el) => !el.closest('[data-open="false"]')) ?? null;
      const activeLink =
        visibleActiveLink ??
        nav.querySelector<HTMLElement>('[data-group-active="true"]');
      if (!activeLink) {
        indicator.dataset.visible = "false";
        delete nav.dataset.slidingReady;
        return;
      }
      const navBox = nav.getBoundingClientRect();
      const linkBox = activeLink.getBoundingClientRect();
      if (navBox.width === 0 || linkBox.width === 0) return;

      const target = {
        top: linkBox.top - navBox.top + nav.scrollTop,
        left: linkBox.left - navBox.left + nav.scrollLeft,
        width: linkBox.width,
        height: linkBox.height,
      };

      const applyGeo = (geo: typeof target) => {
        indicator.style.transform = `translate3d(${geo.left}px, ${geo.top}px, 0)`;
        indicator.style.width = `${geo.width}px`;
        indicator.style.height = `${geo.height}px`;
      };

      if (indicator.dataset.ready !== "true") {
        indicator.style.transition = "none";
        applyGeo(lastAdminSliderGeometry ?? target);
        indicator.getBoundingClientRect();
        indicator.style.transition = "";
        indicator.dataset.ready = "true";
      }

      applyGeo(target);
      indicator.dataset.visible = "true";
      nav.dataset.slidingReady = "true";
      lastAdminSliderGeometry = target;
    };

    updateIndicator();
    const ro = new ResizeObserver(updateIndicator);
    ro.observe(nav);
    for (const groupNode of Array.from(nav.querySelectorAll<HTMLElement>("[data-open]"))) {
      ro.observe(groupNode);
    }
    const onTransitionEnd = (event: TransitionEvent) => {
      if (event.propertyName === "grid-template-rows") updateIndicator();
    };
    nav.addEventListener("transitionend", onTransitionEnd);
    return () => {
      ro.disconnect();
      nav.removeEventListener("transitionend", onTransitionEnd);
    };
  }, [pathname, productView, agentTab, openSections]);

  const getGroupBadgeCount = (key: AdminNavigationGroupKey) => {
    if (key === "trade") return pendingBadges.refunds;
    if (key === "users") return pendingBadges.tickets + pendingBadges.apiApplications + pendingBadges.privacyRequests;
    return 0;
  };

  const getChildBadgeCount = (href: string) => {
    if (href === "/admin/agents" || href === "/admin/agents?tab=applications") return pendingBadges.apiApplications;
    if (href === "/admin/users" || href === "/admin/privacy-requests") return pendingBadges.privacyRequests;
    if (href === "/admin/tickets") return pendingBadges.tickets;
    if (href === "/admin/refunds") return pendingBadges.refunds;
    return 0;
  };

  return (
    <aside data-admin-shell-sidebar className="flex h-full w-[var(--admin-sidebar-width)] shrink-0 flex-col overflow-hidden border-r border-[var(--admin-v2-border)] bg-[var(--admin-v2-surface)]">
      <div className="flex h-[var(--admin-header-height)] items-center border-b border-[var(--admin-v2-border)] px-4">
        <Link prefetch={false} href="/admin" className="flex min-w-0 items-center gap-2 rounded-[var(--admin-v2-control-radius)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-v2-primary)] focus-visible:ring-offset-2">
          <div className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] text-xs font-bold text-white", glass.brandMark)}>
            JL
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-[var(--admin-v2-text-primary)]">Jianlian 运营后台</div>
            <div className="text-xs leading-[18px] text-[var(--admin-v2-text-muted)]">管理后台</div>
          </div>
        </Link>
      </div>

      <nav ref={navRef} className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 py-3" aria-label="后台主导航">
        <span ref={indicatorRef} aria-hidden="true" className={glass.sidebarSlideIndicator} />
        {adminNavigationItems.map((item) => {
          const Icon = item.icon;
          if (item.type === "group") {
            const active = isAdminNavigationGroupActive(pathname, item);
            const openSection = openSections[item.key] ? item.key : null;
            const open = openSection === item.key;
            const groupBadge = getGroupBadgeCount(item.key);
            return (
              <div key={item.key}>
                <button
                  type="button"
                  aria-expanded={open}
                  data-group-active={active && !open ? "true" : undefined}
                  aria-controls={`admin-sidebar-group-${item.key}`}
                  onClick={() =>
                    setOpenSections((prev) => {
                      const current = prev[item.key] ? item.key : null;
                      const nextGroup = toggleNavigationGroup(current, item.key);
                      return {
                        ...prev,
                        [item.key]: Boolean(nextGroup),
                      };
                    })
                  }
                  className={cn(
                    "mx-auto flex min-h-[43px] w-[calc(100%-5px)] min-w-0 items-center gap-2.5 rounded-[var(--admin-v2-control-radius)] px-2.5 py-2 text-left text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-v2-primary)] focus-visible:ring-inset",
                    active
                      ? "bg-[var(--admin-v2-selected)] text-[var(--admin-v2-primary)]"
                      : "text-[var(--admin-v2-text-secondary)] hover:bg-[var(--admin-v2-surface-muted)] hover:text-[var(--admin-v2-text-primary)]"
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0 stroke-[1.75]" />
                  <span className="min-w-0 flex-1 whitespace-nowrap">{item.label}</span>
                  {groupBadge > 0 && (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-red-500 px-1.5 font-mono text-[10px] font-bold leading-none text-white">
                      {groupBadge}
                    </span>
                  )}
                  <ChevronDown className={cn("ml-auto h-4 w-4 shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]", open && "rotate-180")} />
                </button>
                <div
                  className={glass.navGroupCollapse}
                  data-open={open ? "true" : "false"}
                  aria-hidden={!open}
                >
                  <div className={glass.navGroupInner}>
                    <div className="mt-1 space-y-0.5 border-l border-[var(--admin-v2-border)] pl-6" id={`admin-sidebar-group-${item.key}`}>
                      {item.children.map((child) => {
                        const childActive =
                          pendingHref === child.href ||
                          (!pendingHref && isAdminNavigationLinkActive(pathname, child.href, productView, agentTab));
                        const childBadge = getChildBadgeCount(child.href);
                        return (
                          <Link
                            key={child.href}
                            prefetch={false}
                            href={child.href}
                            onMouseEnter={() => prefetchAdminHref(child.href)}
                            onFocus={() => prefetchAdminHref(child.href)}
                            onClick={(event) => handleNavClick(event, child.href)}
                            tabIndex={open ? undefined : -1}
                            aria-current={childActive ? "page" : undefined}
                            className={cn(
                              "mx-auto flex items-center justify-between min-h-[43px] w-[calc(100%-5px)] min-w-0 truncate rounded-[var(--admin-v2-control-radius)] px-2.5 py-[9.5px] text-[13px] leading-6 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-v2-primary)] focus-visible:ring-inset",
                              childActive
                                ? "bg-[var(--admin-v2-selected)] font-medium text-[var(--admin-v2-primary)]"
                                : "text-[var(--admin-v2-text-secondary)] hover:bg-[var(--admin-v2-surface-muted)] hover:text-[var(--admin-v2-text-primary)]"
                            )}
                          >
                            <span className="truncate">{child.label}</span>
                            {childBadge > 0 && (
                              <span className="ml-1.5 inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-red-500 px-1.5 font-mono text-[10px] font-bold leading-none text-white">
                                {childBadge}
                              </span>
                            )}
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            );
          }

          const active =
            pendingHref === item.href ||
            (!pendingHref && isAdminNavigationLinkActive(pathname, item.href, productView, agentTab));
          return (
            <Link
              key={item.href}
              prefetch={false}
              href={item.href}
              onMouseEnter={() => prefetchAdminHref(item.href)}
              onFocus={() => prefetchAdminHref(item.href)}
              onClick={(event) => handleNavClick(event, item.href)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "mx-auto flex min-h-[43px] w-[calc(100%-5px)] min-w-0 items-center gap-2.5 rounded-[var(--admin-v2-control-radius)] px-2.5 py-2 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-v2-primary)] focus-visible:ring-inset",
                active ? "bg-[var(--admin-v2-selected)] text-[var(--admin-v2-primary)]" : "text-[var(--admin-v2-text-secondary)] hover:bg-[var(--admin-v2-surface-muted)] hover:text-[var(--admin-v2-text-primary)]"
              )}
            >
              <Icon className="h-4 w-4 shrink-0 stroke-[1.75]" />
              <span className="min-w-0 flex-1 whitespace-nowrap">{item.label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="shrink-0 border-t border-[var(--admin-v2-border)] px-3 py-3 text-xs leading-[18px] text-[var(--admin-v2-text-muted)]">
        <span className="font-medium text-[var(--admin-v2-text-secondary)]">Jianlian</span>
        <span className="ml-2">运营工作台</span>
      </div>
    </aside>
  );
}







