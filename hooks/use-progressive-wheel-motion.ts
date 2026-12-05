"use client";

import { useCallback, useRef } from "react";
import { useIsomorphicLayoutEffect } from "@/hooks/use-isomorphic-layout-effect";

import { centeredScrollTop, WHEEL_CONFIG } from "@/lib/motion/progressive-wheel";

type WheelMotionOptions = {
  activeId?: string;
  contentKey: string;
  resetKey?: string;
  minScale?: number;
};

/**
 * Lightweight scroll container controller for secondary rail and product list.
 * Progressive per-item scaling is intentionally disabled so scrolling runs
 * purely on the browser compositor without per-frame DOM style mutations.
 */
export function useProgressiveWheelMotion({ resetKey }: WheelMotionOptions) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const previousResetKey = useRef(resetKey);

  useIsomorphicLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    if (previousResetKey.current !== resetKey) {
      container.scrollTop = 0;
      previousResetKey.current = resetKey;
    }
  }, [resetKey]);

  const centerItem = useCallback((id: string) => {
    const container = containerRef.current;
    if (!container) return;
    const items = Array.from(container.querySelectorAll<HTMLElement>("[data-wheel-item]"));
    const index = items.findIndex((item) => item.dataset.wheelItem === id);
    if (index < 0) return;
    const item = items[index];
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    if (container.scrollWidth > container.clientWidth + 1 && container.scrollHeight <= container.clientHeight + 1) {
      const left = centeredScrollTop(
        item.offsetLeft,
        item.offsetWidth,
        container.clientWidth,
        container.scrollWidth - container.clientWidth,
        index,
        items.length,
      );
      container.scrollTo({ left, behavior });
    } else {
      const top = centeredScrollTop(
        item.offsetTop,
        item.offsetHeight,
        container.clientHeight,
        container.scrollHeight - container.clientHeight,
        index,
        items.length,
      );
      container.scrollTo({ top, behavior });
    }
  }, []);

  return { containerRef, centerItem };
}

export { WHEEL_CONFIG };
