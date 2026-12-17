"use client";

import { useEffect, useRef, useState } from "react";

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          theme?: "light" | "dark" | "auto";
          size?: "normal" | "flexible" | "compact";
          callback?: (token: string) => void;
          "expired-callback"?: () => void;
          "error-callback"?: () => void;
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

const TURNSTILE_SCRIPT_ID = "cf-turnstile-script";
const TURNSTILE_SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const TURNSTILE_SCRIPT_TIMEOUT_MS = 15_000;

type TurnstileScriptState = "idle" | "loading" | "loaded" | "error";
type TurnstileScriptListener = (state: "loaded" | "error") => void;

let turnstileScriptState: TurnstileScriptState = "idle";
let turnstileScriptTimeoutId: number | null = null;
const turnstileScriptListeners = new Set<TurnstileScriptListener>();

function clearTurnstileScriptTimeout() {
  if (turnstileScriptTimeoutId !== null && typeof window !== "undefined") {
    window.clearTimeout(turnstileScriptTimeoutId);
    turnstileScriptTimeoutId = null;
  }
}

function flushTurnstileScriptListeners(nextState: "loaded" | "error") {
  clearTurnstileScriptTimeout();
  turnstileScriptState = nextState;
  const listeners = Array.from(turnstileScriptListeners);
  turnstileScriptListeners.clear();
  for (const listener of listeners) {
    listener(nextState);
  }
}

function subscribeTurnstileScript(
  listener: TurnstileScriptListener,
  options?: { forceReload?: boolean }
): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return () => {};
  }

  if (window.turnstile) {
    turnstileScriptState = "loaded";
    listener("loaded");
    return () => {};
  }

  if (options?.forceReload) {
    clearTurnstileScriptTimeout();
    const existing = document.getElementById(TURNSTILE_SCRIPT_ID);
    if (existing) existing.remove();
    turnstileScriptState = "idle";
  }

  if (turnstileScriptState === "loaded") {
    if (window.turnstile) {
      listener("loaded");
      return () => {};
    }
    turnstileScriptState = "error";
  }

  if (turnstileScriptState === "error") {
    listener("error");
    return () => {};
  }

  turnstileScriptListeners.add(listener);

  if (turnstileScriptState === "idle") {
    turnstileScriptState = "loading";
    const existing = document.getElementById(TURNSTILE_SCRIPT_ID) as HTMLScriptElement | null;
    if (existing) existing.remove();

    const script = document.createElement("script");
    script.id = TURNSTILE_SCRIPT_ID;
    script.src = TURNSTILE_SCRIPT_SRC;
    script.async = true;
    script.defer = true;

    const handleLoad = () => {
      if (window.turnstile) {
        flushTurnstileScriptListeners("loaded");
      } else {
        script.remove();
        flushTurnstileScriptListeners("error");
      }
    };

    const handleError = () => {
      script.remove();
      flushTurnstileScriptListeners("error");
    };

    script.addEventListener("load", handleLoad, { once: true });
    script.addEventListener("error", handleError, { once: true });

    turnstileScriptTimeoutId = window.setTimeout(() => {
      if (!window.turnstile) {
        script.remove();
        flushTurnstileScriptListeners("error");
      } else {
        flushTurnstileScriptListeners("loaded");
      }
    }, TURNSTILE_SCRIPT_TIMEOUT_MS);

    document.head.appendChild(script);
  }

  return () => {
    turnstileScriptListeners.delete(listener);
  };
}

export default function TurnstileWidget({
  siteKey,
  onVerify,
  onExpire,
  resetSignal = 0,
}: {
  siteKey: string;
  onVerify: (token: string) => void;
  onExpire?: () => void;
  resetSignal?: number;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onVerifyRef = useRef(onVerify);
  const onExpireRef = useRef(onExpire);
  const forceReloadNextRef = useRef(false);
  const [loadError, setLoadError] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);

  onVerifyRef.current = onVerify;
  onExpireRef.current = onExpire;

  useEffect(() => {
    if (!siteKey) return;
    let cancelled = false;
    const forceReload = forceReloadNextRef.current;
    forceReloadNextRef.current = false;
    setLoadError(false);

    const renderWidget = () => {
      if (cancelled || !containerRef.current || !window.turnstile) return;
      if (widgetIdRef.current) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // Ignore remove failures
        }
        widgetIdRef.current = null;
      }
      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        theme: "light",
        size: "flexible",
        callback: (token) => {
          setLoadError(false);
          onVerifyRef.current(token);
        },
        "expired-callback": () => onExpireRef.current?.(),
        "error-callback": () => {
          // Never invoke onExpireRef here: callers may reset the widget on expiry,
          // which would create an infinite reset loop when Cloudflare errors.
          setLoadError(true);
        },
      });
    };

    const unsubscribe = subscribeTurnstileScript(
      (state) => {
        if (cancelled) return;
        if (state === "loaded") {
          renderWidget();
        } else {
          setLoadError(true);
        }
      },
      { forceReload }
    );

    return () => {
      cancelled = true;
      unsubscribe();
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // Ignore cleanup error
        }
        widgetIdRef.current = null;
      }
    };
  }, [siteKey, retryNonce]);

  useEffect(() => {
    if (resetSignal > 0 && widgetIdRef.current && window.turnstile) {
      setLoadError(false);
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        // Ignore reset failures
      }
    }
  }, [resetSignal]);

  const handleManualRetry = () => {
    setLoadError(false);
    if (window.turnstile && widgetIdRef.current) {
      try {
        window.turnstile.reset(widgetIdRef.current);
        return;
      } catch {
        // Fall through to full re-render
      }
    }
    if (!window.turnstile) {
      forceReloadNextRef.current = true;
    }
    setRetryNonce((prev) => prev + 1);
  };

  if (!siteKey) return null;

  return (
    <div className="relative isolate w-full min-w-0 space-y-1.5 overflow-hidden">
      <div
        ref={containerRef}
        className="min-h-[65px] w-full min-w-0 overflow-hidden rounded-lg bg-white"
      />
      {loadError ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-amber-700">
          <span>Cloudflare 验证组件加载异常，请关闭广告拦截或手动重试。</span>
          <button
            type="button"
            data-testid="turnstile-manual-retry-btn"
            onClick={handleManualRetry}
            className="shrink-0 font-semibold text-primary underline hover:opacity-80"
          >
            点击重试
          </button>
        </div>
      ) : null}
    </div>
  );
}
