"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface DynamicScrollFadeState {
  fadeTop: boolean;
  fadeBottom: boolean;
}

/**
 * 动态顶底渐隐遮罩 Hook：
 * - 位于最顶部（scrollTop <= 2）时，顶部遮罩退出（fadeTop = false）
 * - 向下滚动离开顶部后，顶部遮罩细腻淡入（fadeTop = true）
 * - 下方仍有可滚内容时，底部遮罩平滑显现（fadeBottom = true）
 * - 滚到底部（剩余 <= 2px）或内容无需滚动时，底部遮罩细腻退出（fadeBottom = false）
 * 自动监听 scroll、ResizeObserver 与子树高度变化（例如支付方式下拉展开/收起）。
 */
export function useDynamicScrollFade<T extends HTMLElement = HTMLDivElement>(
  deps: readonly unknown[] = []
) {
  const ref = useRef<T | null>(null);
  const [state, setState] = useState<DynamicScrollFadeState>({
    fadeTop: false,
    fadeBottom: false,
  });

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const { scrollTop, scrollHeight, clientHeight } = el;
    const canScroll = scrollHeight - clientHeight > 3;
    const nextTop = canScroll && scrollTop > 2;
    const nextBottom = canScroll && scrollTop + clientHeight < scrollHeight - 2;

    setState((prev) =>
      prev.fadeTop === nextTop && prev.fadeBottom === nextBottom
        ? prev
        : { fadeTop: nextTop, fadeBottom: nextBottom }
    );
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let rafId: number | null = null;
    const scheduleMeasure = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        measure();
      });
    };

    measure();
    const timer = window.setTimeout(measure, 120);

    el.addEventListener("scroll", scheduleMeasure, { passive: true });
    window.addEventListener("resize", scheduleMeasure);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(scheduleMeasure);
      ro.observe(el);
      if (el.firstElementChild) {
        ro.observe(el.firstElementChild);
      }
    }

    let mo: MutationObserver | null = null;
    if (typeof MutationObserver !== "undefined") {
      mo = new MutationObserver(scheduleMeasure);
      mo.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "aria-expanded", "aria-hidden"] });
    }

    return () => {
      window.clearTimeout(timer);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      el.removeEventListener("scroll", scheduleMeasure);
      window.removeEventListener("resize", scheduleMeasure);
      ro?.disconnect();
      mo?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measure, ...deps]);

  return {
    ref,
    fadeTop: state.fadeTop,
    fadeBottom: state.fadeBottom,
    scrollFadeProps: {
      "data-scroll-fade-top": state.fadeTop ? "true" : "false",
      "data-scroll-fade-bottom": state.fadeBottom ? "true" : "false",
    } as const,
  };
}
