"use client";

import React from "react";
import Link from "next/link";
import { Space_Grotesk } from "next/font/google";
import { cn } from "@/lib/utils";
import styles from "./JianlianBrandLockup.module.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  weight: ["600"],
  display: "swap",
});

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
  const primaryColor = dark ? "#F8FAFC" : "#161D2F";
  const accentColor = dark ? "#3B82F6" : "#1D56D8";

  return (
    <Link
      href="/"
      data-no-translate="true"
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
