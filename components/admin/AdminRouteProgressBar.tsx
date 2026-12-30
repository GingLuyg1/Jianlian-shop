"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

import { ADMIN_NAV_START_EVENT, type AdminNavStartDetail } from "./admin-nav-events";

const SAFETY_RESET_MS = 8000;

function normalizeTargetPath(rawHref: string | null | undefined): string | null {
  if (!rawHref || typeof window === "undefined") return null;
  try {
    const target = new URL(rawHref, window.location.origin);
    if (target.origin !== window.location.origin) return null;
    if (!target.pathname.startsWith("/admin")) return null;
    return `${target.pathname}${target.search}`;
  } catch {
    return null;
  }
}

/**
 * Lightweight 2px top progress bar for all admin navigations.
 * Zero layout shift, instant click feedback, and automatic timeout fail-safe.
 */
export default function AdminRouteProgressBar() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = `${pathname}${searchParams.toString() ? `?${searchParams.toString()}` : ""}`;
  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);
  const trickleTimerRef = useRef<number | null>(null);
  const finishTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);
  const currentRouteRef = useRef(routeKey);

  const clearTimers = () => {
    if (trickleTimerRef.current !== null) {
      window.clearInterval(trickleTimerRef.current);
      trickleTimerRef.current = null;
    }
    if (finishTimerRef.current !== null) {
      window.clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (routeKey === currentRouteRef.current) return;
    currentRouteRef.current = routeKey;
    clearTimers();
    setProgress(100);
    finishTimerRef.current = window.setTimeout(() => {
      setVisible(false);
      setProgress(0);
    }, 180);
  }, [routeKey]);

  useEffect(() => {
    const startProgress = (href?: string) => {
      const target = normalizeTargetPath(href);
      if (href && (!target || target === currentRouteRef.current)) return;

      clearTimers();
      setVisible(true);
      setProgress(22);

      window.requestAnimationFrame(() => {
        setProgress((prev) => (prev > 0 && prev < 48 ? 48 : prev));
      });

      trickleTimerRef.current = window.setInterval(() => {
        setProgress((prev) => {
          if (prev >= 88) return prev;
          return Math.min(88, prev + (prev < 68 ? 9 : 3));
        });
      }, 280);

      safetyTimerRef.current = window.setTimeout(() => {
        clearTimers();
        setVisible(false);
        setProgress(0);
      }, SAFETY_RESET_MS);
    };

    const onNavEvent = (event: Event) => {
      const detail = (event as CustomEvent<AdminNavStartDetail>).detail;
      startProgress(detail?.href);
    };

    const onDocumentClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const anchor = target?.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const href = anchor.getAttribute("href");
      if (!href || !href.startsWith("/admin")) return;
      startProgress(href);
    };

    window.addEventListener(ADMIN_NAV_START_EVENT, onNavEvent);
    document.addEventListener("click", onDocumentClick, true);
    return () => {
      clearTimers();
      window.removeEventListener(ADMIN_NAV_START_EVENT, onNavEvent);
      document.removeEventListener("click", onDocumentClick, true);
    };
  }, []);

  if (!visible && progress === 0) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed left-0 right-0 top-0 z-[120] h-[2px] overflow-hidden bg-transparent"
    >
      <div
        className="h-full origin-left bg-gradient-to-r from-[#2563eb] via-[#38bdf8] to-[#2563eb] shadow-[0_0_8px_rgba(37,99,235,0.55)] transition-[width,opacity] duration-200 ease-out"
        style={{
          width: `${progress}%`,
          opacity: visible ? 1 : 0,
        }}
      />
    </div>
  );
}
