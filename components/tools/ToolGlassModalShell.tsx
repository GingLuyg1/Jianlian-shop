"use client";

import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Lock, X } from "lucide-react";

import { cn } from "@/lib/utils";
import styles from "@/components/checkout/LiquidGlassCheckoutModal.module.css";

export async function copyToolText(value: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = value;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function downloadTextFile(filename: string, content: string, mime = "text/plain;charset=utf-8") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function ToolGlassModalShell({
  open,
  onClose,
  title,
  subtitle,
  badge = "纯浏览器本地运算 · 零上传",
  icon,
  iconGradient = "from-[#df7334] to-[#ea580c]",
  maxWidthClass = "max-w-[920px]",
  testId,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle: string;
  badge?: string;
  icon: ReactNode;
  iconGradient?: string;
  maxWidthClass?: string;
  testId?: string;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className={cn(styles.overlay, "items-center justify-center p-2.5 sm:p-5")}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid={testId}
    >
      <div
        className={cn(
          styles.modal,
          "relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-[26px]",
          maxWidthClass,
        )}
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-orange-100/80 bg-white/75 px-4 py-3.5 backdrop-blur-md sm:items-center sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className={cn(
                "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm",
                iconGradient,
              )}
            >
              {icon}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-base font-bold text-slate-950 sm:text-lg">{title}</h2>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200/90 bg-emerald-50/90 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                  <Lock className="h-3 w-3" />
                  {badge}
                </span>
              </div>
              <p className="mt-0.5 truncate text-xs text-slate-500">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭工具弹窗"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200/80 bg-white/80 text-slate-500 transition hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5 sidebar-scroll">
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
