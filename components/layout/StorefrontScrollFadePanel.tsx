"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import { cn } from "@/lib/utils";

/**
 * 统一内容区滚动容器（与「全部商品 / 实用工具」完全一致）：
 * - 顶部高度与左侧「首页」选项齐平（py-3）
 * - 内容超出容器高度时自动启用上下边缘渐变蒙版遮罩（scroll-fade-y），避免底部生硬截断
 * - 仅滚动主内容区本身，顶部公告栏永久置顶固定
 */
export function StorefrontScrollFadePanel({
  children,
  className,
  innerClassName,
  testId,
}: {
  children: ReactNode;
  className?: string;
  innerClassName?: string;
  testId?: string;
}) {
  const { isMobile } = useMobileStorefront();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollEdges, setScrollEdges] = useState({ top: false, bottom: false });

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || isMobile) {
      setScrollEdges({ top: false, bottom: false });
      return;
    }

    let pendingRaf: number | null = null;
    const updateEdges = () => {
      pendingRaf = null;
      const top = el.scrollTop > 6;
      const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 6;
      setScrollEdges((prev) =>
        prev.top === top && prev.bottom === bottom ? prev : { top, bottom }
      );
    };
    const scheduleUpdate = () => {
      if (pendingRaf !== null) return;
      pendingRaf = window.requestAnimationFrame(updateEdges);
    };

    updateEdges();
    el.addEventListener("scroll", scheduleUpdate, { passive: true });
    const ro = new ResizeObserver(scheduleUpdate);
    ro.observe(el);
    const mo = new MutationObserver(scheduleUpdate);
    mo.observe(el, { childList: true, subtree: true });

    return () => {
      if (pendingRaf !== null) window.cancelAnimationFrame(pendingRaf);
      el.removeEventListener("scroll", scheduleUpdate);
      ro.disconnect();
      mo.disconnect();
    };
  }, [isMobile]);

  return (
    <div
      ref={scrollRef}
      data-testid={testId}
      style={
        !isMobile
          ? ({
              "--scroll-fade-top": scrollEdges.top ? "26px" : "0px",
              "--scroll-fade-bottom": scrollEdges.bottom ? "32px" : "0px",
            } as CSSProperties)
          : undefined
      }
      className={cn(
        "min-h-0 flex-1 w-full overflow-y-auto sidebar-scroll",
        !isMobile && "scroll-fade-y",
        isMobile && "!h-auto !overflow-visible",
        className
      )}
    >
      <div
        className={cn(
          "mx-auto flex w-full flex-col px-4 py-3 pb-6 md:px-6",
          isMobile && "!px-0 !py-0 !pb-6",
          innerClassName
        )}
      >
        {children}
      </div>
    </div>
  );
}
