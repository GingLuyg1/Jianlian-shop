import { ReactNode } from "react";

import { cn } from "@/lib/utils";

export type AdminStatusTone = "success" | "warning" | "danger" | "info" | "neutral";
export type AdminStatusBadgeSize = "default" | "compact";

const toneClasses: Record<AdminStatusTone, string> = {
  success: "bg-[var(--admin-v2-success-background)] text-[var(--admin-v2-success-foreground)] ring-1 ring-inset ring-emerald-200/80",
  warning: "bg-[var(--admin-v2-warning-background)] text-[var(--admin-v2-warning-foreground)] ring-1 ring-inset ring-amber-200/90",
  danger: "bg-[var(--admin-v2-danger-background)] text-[var(--admin-v2-danger-foreground)] ring-1 ring-inset ring-rose-200/90",
  info: "bg-[var(--admin-v2-info-background)] text-[var(--admin-v2-info-foreground)] ring-1 ring-inset ring-blue-300/90 font-semibold",
  neutral: "bg-[var(--admin-v2-neutral-background)] text-[var(--admin-v2-neutral-foreground)] ring-1 ring-inset ring-slate-200/90",
};

export default function AdminStatusBadge({
  children,
  tone = "neutral",
  size = "default",
  className,
}: {
  children: ReactNode;
  tone?: AdminStatusTone;
  size?: AdminStatusBadgeSize;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-[var(--admin-v2-status-radius)] font-medium shadow-none",
        size === "compact" ? "min-h-5 px-1.5 text-xs leading-[18px]" : "min-h-[22px] px-2 text-xs leading-[18px]",
        toneClasses[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
