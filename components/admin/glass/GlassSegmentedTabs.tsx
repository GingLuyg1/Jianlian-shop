"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import styles from "./AdminLiquidGlass.module.css";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export type GlassSegmentedOption<T extends string = string> = {
  value: T;
  label: string;
  badge?: number | string | null;
  disabled?: boolean;
};

export interface GlassSegmentedTabsProps<T extends string = string> {
  options: readonly GlassSegmentedOption<T>[];
  value: T;
  onChange: (nextValue: T) => void;
  ariaLabel?: string;
  className?: string;
}

export function GlassSegmentedTabs<T extends string = string>({
  options,
  value,
  onChange,
  ariaLabel = "切换视图",
  className,
}: GlassSegmentedTabsProps<T>) {
  const trackRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);

  useIsomorphicLayoutEffect(() => {
    const track = trackRef.current;
    const indicator = indicatorRef.current;
    if (!track || !indicator) return;

    const updateIndicator = () => {
      const activeBtn = track.querySelector<HTMLButtonElement>('button[aria-selected="true"]');
      if (!activeBtn) {
        indicator.dataset.visible = "false";
        return;
      }
      const trackBox = track.getBoundingClientRect();
      const btnBox = activeBtn.getBoundingClientRect();
      if (trackBox.width === 0 || btnBox.width === 0) return;
      const left = btnBox.left - trackBox.left + track.scrollLeft;
      indicator.style.transform = `translate3d(${left}px, 0, 0)`;
      indicator.style.width = `${btnBox.width}px`;
      indicator.style.height = `${btnBox.height}px`;
      indicator.dataset.visible = "true";
    };

    updateIndicator();
    const ro = new ResizeObserver(updateIndicator);
    ro.observe(track);
    return () => ro.disconnect();
  }, [value, options]);

  return (
    <div
      ref={trackRef}
      role="tablist"
      aria-label={ariaLabel}
      className={cn(styles.segmentedTrack, className)}
    >
      <span ref={indicatorRef} aria-hidden="true" className={styles.segmentedIndicator} />
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={selected}
            disabled={option.disabled}
            onClick={() => {
              if (!option.disabled && option.value !== value) {
                onChange(option.value);
              }
            }}
            className={cn(styles.segmentedButton, option.disabled && "cursor-not-allowed opacity-50")}
          >
            <span>{option.label}</span>
            {option.badge !== undefined && option.badge !== null && option.badge !== 0 && (
              <span className="rounded-full bg-[#3f63dc]/12 px-1.5 py-0.5 font-mono text-[11px] leading-none text-[#2f51bc]">
                {option.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
