"use client";

import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";
import styles from "./AdminLiquidGlass.module.css";

export type GlassCardVariant = "default" | "elevated" | "subtle";

export interface GlassCardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: GlassCardVariant;
  interactive?: boolean;
  padding?: "none" | "sm" | "md" | "lg";
  children: ReactNode;
}

const paddingClasses: Record<NonNullable<GlassCardProps["padding"]>, string> = {
  none: "",
  sm: "p-3",
  md: "p-4 sm:p-5",
  lg: "p-5 sm:p-6",
};

export function GlassCard({
  variant = "default",
  interactive = false,
  padding = "md",
  className,
  children,
  ...rest
}: GlassCardProps) {
  return (
    <div
      className={cn(
        styles.glassCard,
        variant === "elevated" && styles.glassCardElevated,
        variant === "subtle" && styles.glassCardSubtle,
        interactive && styles.glassCardInteractive,
        paddingClasses[padding],
        className
      )}
      {...rest}
    >
      {children}
    </div>
  );
}
