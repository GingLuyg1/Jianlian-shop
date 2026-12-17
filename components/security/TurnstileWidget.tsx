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
  const [loadError, setLoadError] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);

  onVerifyRef.current = onVerify;
  onExpireRef.current = onExpire;

  useEffect(() => {
    if (!siteKey) return;
    let cancelled = false;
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

    if (window.turnstile) {
      renderWidget();
      return () => {
        cancelled = true;
        if (widgetIdRef.current && window.turnstile) {
          try {
            window.turnstile.remove(widgetIdRef.current);
          } catch {
            // Ignore cleanup error
          }
          widgetIdRef.current = null;
        }
      };
    }

    let script = document.getElementById(TURNSTILE_SCRIPT_ID) as HTMLScriptElement | null;
    const handleLoad = () => renderWidget();
    const handleError = () => setLoadError(true);

    if (!script) {
      script = document.createElement("script");
      script.id = TURNSTILE_SCRIPT_ID;
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }

    script.addEventListener("load", handleLoad);
    script.addEventListener("error", handleError);

    return () => {
      cancelled = true;
      script?.removeEventListener("load", handleLoad);
      script?.removeEventListener("error", handleError);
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
      const existingScript = document.getElementById(TURNSTILE_SCRIPT_ID);
      if (existingScript) {
        existingScript.remove();
      }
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
