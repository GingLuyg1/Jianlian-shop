"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Space_Grotesk } from "next/font/google";
import { startStorefrontPageExit } from "@/lib/motion/storefront-page-transition";
import { cn } from "@/lib/utils";
import styles from "./JianlianBrandLockup.module.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  weight: ["600"],
  display: "swap",
});

const BRAND_ANIM_DURATION_MS = 5400;
const BRAND_ANIM_START_KEY = "jianlian_brand_anim_started_at";
let fallbackBrandAnimStart = Date.now();
let brandLockupHydrated = false;

function getBrandAnimationDelaySeconds(): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = Number(window.sessionStorage.getItem(BRAND_ANIM_START_KEY));
    const start = Number.isFinite(raw) && raw > 0 ? raw : Date.now();
    if (!raw) {
      window.sessionStorage.setItem(BRAND_ANIM_START_KEY, String(start));
    }
    const elapsed = (Date.now() - start) % BRAND_ANIM_DURATION_MS;
    return -(elapsed / 1000);
  } catch {
    const elapsed = (Date.now() - fallbackBrandAnimStart) % BRAND_ANIM_DURATION_MS;
    return -(elapsed / 1000);
  }
}

export interface JianlianBrandLockupProps {
  /** 图标尺寸 (px)，默认 32 */
  iconSize?: number;
  /** 文字字号 (px)，默认 22 */
  fontSize?: number;
  /** 是否为深色背景模式 */
  dark?: boolean;
  /** 是否开启周期描边动画，默认 true */
  animated?: boolean;
  /** 可选副标题 */
  subtitle?: string;
  className?: string;
}

export const JianlianBrandLockup: React.FC<JianlianBrandLockupProps> = ({
  iconSize = 32,
  fontSize = 22,
  dark = false,
  animated = true,
  subtitle,
  className = "",
}) => {
  const pathname = usePathname();
  const router = useRouter();
  const primaryColor = dark ? "#F8FAFC" : "#161D2F";
  const accentColor = dark ? "#3B82F6" : "#1D56D8";
  const [animDelay, setAnimDelay] = useState<number>(() =>
    animated && brandLockupHydrated ? getBrandAnimationDelaySeconds() : 0
  );

  useEffect(() => {
    brandLockupHydrated = true;
    if (!animated) return;
    setAnimDelay(getBrandAnimationDelaySeconds());
  }, [animated]);

  const animStyle = animated ? { animationDelay: `${animDelay}s` } : undefined;

  return (
    <Link
      href="/"
      data-no-translate="true"
      onMouseEnter={() => {
        if (pathname && pathname !== "/") router.prefetch("/");
      }}
      onFocus={() => {
        if (pathname && pathname !== "/") router.prefetch("/");
      }}
      onClick={(event) => {
        if (!pathname || pathname === "/") return;
        startStorefrontPageExit(
          event,
          pathname,
          "/",
          () => router.push("/"),
          () => router.prefetch("/")
        );
      }}
      className={cn(
        "inline-flex items-center justify-center gap-2.5 select-none rounded-xl px-2.5 py-1.5 transition-transform duration-200 hover:-translate-y-[1px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className
      )}
      aria-label="Jianlian Home"
    >
      <svg
        viewBox="0 0 100 100"
        width={iconSize}
        height={iconSize}
        className="shrink-0"
        aria-hidden="true"
      >
        <path
          className={animated ? styles.frame : undefined}
          style={animStyle}
          pathLength={100}
          d="M 58 16 H 34 A 18 18 0 0 0 16 34 V 66 A 18 18 0 0 0 34 84 H 66 A 18 18 0 0 0 84 66 V 42"
          fill="none"
          stroke={primaryColor}
          strokeWidth={7}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          className={animated ? styles.j : undefined}
          style={animStyle}
          pathLength={100}
          d="M 32 33 H 44 V 58 A 7.5 7.5 0 0 1 29 58 V 54"
          fill="none"
          stroke={primaryColor}
          strokeWidth={7}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          className={animated ? styles.l : undefined}
          style={animStyle}
          pathLength={100}
          d="M 57 33 V 65.5 H 69"
          fill="none"
          stroke={accentColor}
          strokeWidth={7}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect
          className={animated ? styles.node : undefined}
          style={animStyle}
          x={71}
          y={15}
          width={13}
          height={13}
          rx={3.5}
          fill={accentColor}
        />
      </svg>

      <span className="flex flex-col items-start justify-center">
        <span
          className={spaceGrotesk.className}
          style={{
            fontWeight: 600,
            fontSize: `${fontSize}px`,
            letterSpacing: "-0.03em",
            color: primaryColor,
            lineHeight: 1,
          }}
        >
          Jianlian
        </span>
        {subtitle ? (
          <span
            data-no-translate="false"
            className="mt-1 whitespace-nowrap text-[11px] leading-none text-muted-foreground"
          >
            {subtitle}
          </span>
        ) : null}
      </span>
    </Link>
  );
};

export default JianlianBrandLockup;
