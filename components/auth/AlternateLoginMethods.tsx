"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { hasSupabaseConfig } from "@/lib/supabase/client";
import { fetchWithTimeout } from "@/lib/network/fetch-with-timeout";

type Props = {
  mode: "login" | "register";
  redirectTo: string;
  inviteCode: string;
  acceptedTerms: boolean;
  onError?: (message: string) => void;
};

const googleEnabled = process.env.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED === "true";

function GoogleMark() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

export default function AlternateLoginMethods({
  mode,
  redirectTo,
  inviteCode,
  acceptedTerms,
  onError,
}: Props) {
  const isRegister = mode === "register";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const reportError = (msg: string) => {
    if (onError) {
      setError("");
      onError(msg);
    } else {
      setError(msg);
    }
  };

  useEffect(() => {
    const onPageShow = () => setBusy(false);
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  if (!googleEnabled) return null;

  async function googleLogin() {
    setError("");
    onError?.("");
    if (busy) return;
    if (isRegister && !acceptedTerms) {
      reportError("请先同意用户协议和隐私政策。");
      return;
    }
    if (!hasSupabaseConfig()) {
      reportError("登录服务尚未配置。");
      return;
    }
    setBusy(true);
    try {
      const response = await fetchWithTimeout("/api/auth/google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          next: redirectTo,
          invite: isRegister ? inviteCode : "",
          acceptedTerms,
        }),
      });
      const result = (await response.json().catch(() => null)) as {
        url?: unknown;
        error?: unknown;
      } | null;
      if (!response.ok || typeof result?.url !== "string") {
        const serverError =
          typeof result?.error === "string" && result.error.trim()
            ? result.error.trim()
            : "Google 登录暂时不可用，请使用邮箱登录。";
        reportError(serverError);
        setBusy(false);
        return;
      }
      window.location.assign(result.url);
      // Supabase redirects the browser to Google; completion happens in /auth/callback.
    } catch {
      reportError("Google 登录暂时不可用，请使用邮箱登录。");
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 space-y-2.5" data-testid="alternate-login-methods">
      <div className="flex items-center gap-3">
        <span className="h-px flex-1 bg-slate-200/80" aria-hidden="true" />
        <span className="shrink-0 text-[11px] font-medium tracking-wide text-slate-400">
          或使用快捷登录
        </span>
        <span className="h-px flex-1 bg-slate-200/80" aria-hidden="true" />
      </div>
      <button
        type="button"
        onClick={() => void googleLogin()}
        disabled={busy}
        className="flex h-10 w-full items-center justify-center gap-2.5 rounded-xl border border-slate-200/90 bg-gradient-to-b from-white to-slate-50/70 px-4 text-sm font-medium text-slate-700 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_2px_8px_-4px_rgba(15,23,42,0.12)] transition-all duration-150 hover:border-slate-300 hover:from-white hover:to-slate-50 hover:text-slate-900 hover:shadow-[0_4px_14px_-6px_rgba(15,23,42,0.18)] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-65"
      >
        {busy ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin text-slate-500" aria-hidden="true" />
            <span>正在跳转 Google...</span>
          </>
        ) : (
          <>
            <GoogleMark />
            <span>使用 Google 账号继续</span>
          </>
        )}
      </button>
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-rose-200/80 bg-rose-50/80 px-3 py-2 text-xs leading-relaxed text-rose-700"
        >
          {error}
        </p>
      )}
    </div>
  );
}
