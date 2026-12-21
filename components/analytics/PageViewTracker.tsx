"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

import { track } from "@/lib/analytics/client";
export default function PageViewTracker() {
  const path = usePathname();
  useEffect(() => {
    if (!path || path.startsWith("/admin")) return;
    const page = () => {
      if (!document.hidden) {
        track("page");
        document.removeEventListener("visibilitychange", page);
      }
    };
    document.addEventListener("visibilitychange", page);
    page();
    const seen = new Set<string>();
    const selector = "[data-analytics-product]";
    function id(el: Element) {
      return el.getAttribute("data-analytics-product");
    }
    function click(e: MouseEvent) {
      const el = e.target instanceof Element && e.target.closest(selector);
      const key = el && id(el);
      if (key) track("click", key);
    }
    document.addEventListener("click", click, true);
    const io =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(
            (entries) => {
              for (const entry of entries) {
                const key = id(entry.target);
                if (entry.intersectionRatio >= 0.5 && key && !seen.has(key)) {
                  seen.add(key);
                  track("show", key);
                }
              }
            },
            { threshold: 0.5 },
          );
    const scan = (el: Element) => {
      if (el.matches(selector)) io?.observe(el);
      el.querySelectorAll(selector).forEach((node) => io?.observe(node));
    };
    scan(document.body);
    const mo = new MutationObserver((records) =>
      records.forEach((r) =>
        r.addedNodes.forEach((n) => {
          if (n instanceof Element) scan(n);
        }),
      ),
    );
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      mo.disconnect();
      io?.disconnect();
      document.removeEventListener("click", click, true);
      document.removeEventListener("visibilitychange", page);
    };
  }, [path]);
  return null;
}
