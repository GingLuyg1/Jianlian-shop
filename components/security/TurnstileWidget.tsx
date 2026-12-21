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
          appearance?: "always" | "execute" | "interaction-only";
          action?: string;
          callback?: (token: string) => void;
          "expired-callback"?: () => void;
          "error-callback"?: () => void;
          "before-interactive-callback"?: () => void;
          "after-interactive-callback"?: () => void;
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
  onBeforeInteractive,
  onAfterInteractive,
  onError,
  appearance = "always",
  action,
  resetSignal = 0,
}: {
  siteKey: string;
  onVerify: (token: string) => void;
  onExpire?: () => void;
  onBeforeInteractive?: () => void;
  onAfterInteractive?: () => void;
  onError?: () => void;
  appearance?: "always" | "execute" | "interaction-only";
  action?: string;
  resetSignal?: number;
}) {
  const outerRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onVerifyRef = useRef(onVerify);
  const onExpireRef = useRef(onExpire);
  const onBeforeInteractiveRef = useRef(onBeforeInteractive);
  const onAfterInteractiveRef = useRef(onAfterInteractive);
  const onErrorRef = useRef(onError);
  const forceReloadNextRef = useRef(false);
  const [loadError, setLoadError] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [widgetScale, setWidgetScale] = useState(1);

  useEffect(() => {
    const outer = outerRef.current;
    if (!outer) return;
    const MIN_TURNSTILE_WIDTH = 300;
    const updateScale = () => {
      const width = outer.clientWidth;
      if (width > 0 && width < MIN_TURNSTILE_WIDTH) {
        const nextScale = Math.max(0.75, Math.min(1, Number((width / MIN_TURNSTILE_WIDTH).toFixed(4))));
        setWidgetScale((prev) => (Math.abs(prev - nextScale) < 0.005 ? prev : nextScale));
      } else {
        setWidgetScale((prev) => (prev === 1 ? prev : 1));
      }
    };
    updateScale();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateScale);
    observer.observe(outer);
    return () => observer.disconnect();
  }, []);

  onVerifyRef.current = onVerify;
  onExpireRef.current = onExpire;
  onBeforeInteractiveRef.current = onBeforeInteractive;
  onAfterInteractiveRef.current = onAfterInteractive;
  onErrorRef.current = onError;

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
        appearance,
        ...(action ? { action } : {}),
        callback: (token) => {
          setLoadError(false);
          onAfterInteractiveRef.current?.();
          onVerifyRef.current(token);
        },
        "expired-callback": () => onExpireRef.current?.(),
        "before-interactive-callback": () => onBeforeInteractiveRef.current?.(),
        "after-interactive-callback": () => onAfterInteractiveRef.current?.(),
        "error-callback": () => {
          // Never invoke onExpireRef here: callers may reset the widget on expiry,
          // which would create an infinite reset loop when Cloudflare errors.
          setLoadError(true);
          onErrorRef.current?.();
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
          onErrorRef.current?.();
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
  }, [siteKey, retryNonce, appearance, action]);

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

  const isSilentMode = appearance === "interaction-only" || appearance === "execute";
  const isScaled = widgetScale < 0.999;

  return (
    <div
      ref={outerRef}
      data-testid="turnstile-widget-root"
      className={isSilentMode && !loadError ? "relative isolate w-full min-w-0 overflow-hidden" : "relative isolate w-full min-w-0 space-y-1.5 overflow-hidden"}
    >
      <div
        className="w-full min-w-0 overflow-hidden"
        style={
          isScaled && !isSilentMode
            ? {
                height: `${Math.ceil(68 * widgetScale)}px`,
              }
            : undefined
        }
      >
        <div
          ref={containerRef}
          className={isSilentMode ? "w-full min-w-0 rounded-lg" : "min-h-[65px] w-full min-w-0 rounded-lg bg-white"}
          style={
            isScaled
              ? {
                  width: "300px",
                  transform: `scale(${widgetScale})`,
                  transformOrigin: "left top",
                }
              : undefined
          }
        />
      </div>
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
