"use client";

import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";
import styles from "./AdminLiquidGlass.module.css";

export type GlassPillTone = "neutral" | "info" | "success" | "warning" | "danger";

export interface GlassPillProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: GlassPillTone;
  children: ReactNode;
}

export function GlassPill({ tone = "neutral", className, children, ...rest }: GlassPillProps) {
  return (
    <span data-tone={tone} className={cn(styles.pill, className)} {...rest}>
      {children}
    </span>
  );
}
