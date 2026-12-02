"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, Lock, Share2, X } from "lucide-react";
import { toast } from "sonner";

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
  maxWidthClass = "max-w-[960px]",
  shareToolId,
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
  shareToolId?: string;
  testId?: string;
  children: ReactNode;
}) {
  const [mounted, setMounted] = useState(false);
  const [closing, setClosing] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const shareTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setMounted(true);
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (open) {
      setClosing(false);
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    }
  }, [open]);

  const requestClose = useCallback(() => {
    if (closing) return;
    setClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setClosing(false);
      onClose();
    }, 150);
  }, [closing, onClose]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") requestClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, requestClose]);

  const handleShareTool = async () => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (shareToolId) {
      url.searchParams.set("tool", shareToolId);
    }
    const ok = await copyToolText(url.toString());
    if (!ok) {
      toast.error("链接复制失败，请手动复制浏览器地址栏");
      return;
    }
    setShareCopied(true);
    if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
    shareTimerRef.current = window.setTimeout(() => {
      shareTimerRef.current = null;
      setShareCopied(false);
    }, 1800);
    toast.success("已复制工具直达链接");
  };

  if (!mounted || !open) return null;

  return createPortal(
    <div
      className={cn(styles.backdrop, closing && styles.backdropClosing)}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
      role="presentation"
      data-testid={testId ? `${testId}-backdrop` : undefined}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid={testId}
        className={cn(styles.shell, closing && styles.shellClosing, maxWidthClass)}
        style={{
          width: "min(960px, calc(100vw - 32px))",
          height: "auto",
          maxHeight: "min(88dvh, 840px)",
        }}
      >
        <div className={styles.dragHandle} aria-hidden="true" />

        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-orange-200/55 bg-white/55 px-4 py-3.5 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className={cn(
                "flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br text-white shadow-sm",
                iconGradient,
              )}
            >
              {icon}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-base font-bold tracking-tight text-slate-950 sm:text-lg">{title}</h2>
                <span className="hidden items-center gap-1 rounded-full border border-emerald-200/90 bg-emerald-50/90 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 sm:inline-flex">
                  <Lock className="h-3 w-3" />
                  {badge}
                </span>
              </div>
              <p className="mt-0.5 truncate text-xs text-slate-500">{subtitle}</p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void handleShareTool()}
              aria-label="分享工具"
              className={styles.shareActionBtn}
            >
              {shareCopied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  <span className="hidden sm:inline">已复制</span>
                </>
              ) : (
                <>
                  <Share2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">分享工具</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={requestClose}
              aria-label="关闭工具弹窗"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200/80 bg-white/85 text-slate-600 shadow-sm transition hover:border-orange-300 hover:bg-orange-50 hover:text-slate-950"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5 sidebar-scroll">
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
