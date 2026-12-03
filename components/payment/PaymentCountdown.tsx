"use client";

import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

function calcSecondsLeft(expiresAt?: string | null): number {
  if (!expiresAt) return 0;
  const ms = Date.parse(expiresAt);
  if (!Number.isFinite(ms)) return 0;
  return Math.max(0, Math.floor((ms - Date.now()) / 1000));
}

/**
 * Isolated 1-second countdown bar so parent payment views (and QR codes)
 * do not re-render every second.
 */
export function UsdtCountdownProgressBar({
  expiresAt,
  totalSeconds = 15 * 60,
  label = "请在倒计时结束前完成链上转账（汇率已锁定）",
  className,
}: {
  expiresAt?: string | null;
  totalSeconds?: number;
  label?: string;
  className?: string;
}) {
  const [remainingSeconds, setRemainingSeconds] = useState(() => calcSecondsLeft(expiresAt));

  useEffect(() => {
    setRemainingSeconds(calcSecondsLeft(expiresAt));
    if (!expiresAt) return;
    const timer = window.setInterval(() => {
      const next = calcSecondsLeft(expiresAt);
      setRemainingSeconds(next);
      if (next <= 0) {
        window.clearInterval(timer);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt]);

  const safeTotal = Math.max(1, totalSeconds);
  const pct = Math.max(0, Math.min(100, (remainingSeconds / safeTotal) * 100));
  const text = `${String(Math.floor(remainingSeconds / 60)).padStart(2, "0")}:${String(remainingSeconds % 60).padStart(2, "0")}`;
  const urgent = remainingSeconds <= 180;

  return (
    <div
      className={cn(
        "rounded-2xl border px-4 py-2.5",
        urgent ? "border-rose-200 bg-rose-50/70" : "border-orange-100 bg-[#fffaf5]",
        className
      )}
    >
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-slate-600">{label}</span>
        <span className={cn("font-mono text-sm font-bold", urgent ? "text-rose-600" : "text-[#c85e22]")}>
          {text}
        </span>
      </div>
      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-orange-100">
        <div
          className={cn(
            "h-full rounded-full transition-all duration-1000",
            urgent
              ? "bg-gradient-to-r from-rose-500 to-rose-400"
              : "bg-gradient-to-r from-[#df7334] to-amber-400"
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

/**
 * Isolated 1-second Chinese remaining time text.
 */
export function PaymentRemainingText({
  expiresAt,
  prefix = "",
}: {
  expiresAt?: string | null;
  prefix?: string;
}) {
  const [remainingSeconds, setRemainingSeconds] = useState(() => calcSecondsLeft(expiresAt));

  useEffect(() => {
    setRemainingSeconds(calcSecondsLeft(expiresAt));
    if (!expiresAt) return;
    const timer = window.setInterval(() => {
      const next = calcSecondsLeft(expiresAt);
      setRemainingSeconds(next);
      if (next <= 0) {
        window.clearInterval(timer);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt]);

  return (
    <>
      {prefix}
      {Math.floor(remainingSeconds / 60)} 分 {remainingSeconds % 60} 秒
    </>
  );
}

/**
 * Fires a single state flip exactly when `expiresAt` passes, avoiding 1 Hz
 * parent re-renders while still transitioning UI to expired immediately.
 */
export function useExpiryFlag(expiresAt?: string | null): boolean {
  const [expired, setExpired] = useState(() => {
    if (!expiresAt) return false;
    const ms = Date.parse(expiresAt);
    return Number.isFinite(ms) ? ms <= Date.now() : false;
  });

  useEffect(() => {
    if (!expiresAt) {
      setExpired(false);
      return;
    }
    const ms = Date.parse(expiresAt);
    if (!Number.isFinite(ms)) {
      setExpired(false);
      return;
    }
    const delta = ms - Date.now();
    if (delta <= 0) {
      setExpired(true);
      return;
    }
    setExpired(false);
    // Clamp timeout delay below 2^31-1 ms
    const delay = Math.min(delta + 250, 2_147_000_000);
    const timer = window.setTimeout(() => setExpired(true), delay);
    return () => window.clearTimeout(timer);
  }, [expiresAt]);

  return expired;
}
