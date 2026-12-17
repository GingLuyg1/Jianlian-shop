"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

export type CountdownState = {
  remainingMs: number;
  remainingSeconds: number;
  pct: number;
  formattedMmSs: string;
  expired: boolean;
};

export function parseDeadlineMs(expiresAt?: string | number | null): number | null {
  if (expiresAt === null || expiresAt === undefined || expiresAt === "") return null;
  if (typeof expiresAt === "number") {
    return Number.isFinite(expiresAt) ? expiresAt : null;
  }
  const parsed = Date.parse(expiresAt);
  return Number.isFinite(parsed) ? parsed : null;
}

export function computeCountdownState(
  deadlineMs: number | null,
  nowMs: number,
  totalSeconds: number,
): CountdownState {
  if (deadlineMs === null) {
    return {
      remainingMs: 0,
      remainingSeconds: 0,
      pct: 0,
      formattedMmSs: "00:00",
      expired: true,
    };
  }
  const remainingMs = Math.max(0, deadlineMs - nowMs);
  const remainingSeconds = remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0;
  const totalMs = Math.max(1, totalSeconds) * 1000;
  const pct = Math.max(0, Math.min(100, (remainingMs / totalMs) * 100));
  const mins = Math.floor(remainingSeconds / 60);
  const secs = remainingSeconds % 60;
  const formattedMmSs = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  return {
    remainingMs,
    remainingSeconds,
    pct,
    formattedMmSs,
    expired: remainingMs <= 0,
  };
}

/**
 * Single-shot expiry hook: schedules exactly one setTimeout for `deadlineMs`
 * so parent containers never re-render at 1Hz while still flipping state
 * immediately when a cooldown or payment window expires.
 */
export function useExpiryReached(expiresAt?: string | number | null): boolean {
  const deadlineMs = parseDeadlineMs(expiresAt);
  const [expired, setExpired] = useState<boolean>(() => {
    if (deadlineMs === null) return true;
    return deadlineMs <= Date.now();
  });

  useEffect(() => {
    if (deadlineMs === null) {
      setExpired(true);
      return;
    }
    const delta = deadlineMs - Date.now();
    if (delta <= 0) {
      setExpired(true);
      return;
    }
    setExpired(false);
    // Clamp timer delay below signed 32-bit int ceiling (~24.8 days)
    const clampedDelay = Math.min(delta + 60, 2_147_000_000);
    const timer = window.setTimeout(() => {
      setExpired(deadlineMs <= Date.now());
    }, clampedDelay);
    return () => window.clearTimeout(timer);
  }, [deadlineMs]);

  return expired;
}

/**
 * Isolated 1Hz countdown leaf component.
 * Keeps per-second state updates strictly inside this leaf so large pages,
 * forms, and lists do not re-render every second.
 */
export function CountdownTimer({
  expiresAt,
  totalSeconds = 20 * 60,
  format = "mm:ss",
  expiredText = "已到期",
  prefix = "",
  suffix = "",
  className,
  onExpire,
  render,
}: {
  expiresAt?: string | number | null;
  totalSeconds?: number;
  format?: "mm:ss" | "seconds";
  expiredText?: string;
  prefix?: string;
  suffix?: string;
  className?: string;
  onExpire?: () => void;
  render?: (state: CountdownState) => ReactNode;
}) {
  const deadlineMs = parseDeadlineMs(expiresAt);
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;
  const expiredNotifiedRef = useRef(false);

  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    expiredNotifiedRef.current = false;
    const initialNow = Date.now();
    setNowMs(initialNow);

    if (deadlineMs === null || deadlineMs <= initialNow) {
      return;
    }

    const timer = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= deadlineMs) {
        window.clearInterval(timer);
        if (!expiredNotifiedRef.current) {
          expiredNotifiedRef.current = true;
          onExpireRef.current?.();
        }
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [deadlineMs]);

  const state = computeCountdownState(deadlineMs, nowMs, totalSeconds);

  if (render) {
    return <>{render(state)}</>;
  }

  const label = state.expired
    ? expiredText
    : format === "seconds"
      ? `${prefix}${state.remainingSeconds}s${suffix}`
      : `${prefix}${state.formattedMmSs}${suffix}`;

  return <span className={className}>{label}</span>;
}

export default CountdownTimer;
