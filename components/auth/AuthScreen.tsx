"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LockKeyhole,
  Mail,
  Sparkles,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  DISPOSABLE_EMAIL_BLOCK_MESSAGE,
  validateRegistrationEmail,
} from "@/lib/auth/disposable-email-policy";
import { getSafeInternalRedirect } from "@/lib/auth/redirect";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import {
  PASSWORD_POLICY_DESCRIPTION,
  getSafeAuthErrorMessage,
  getSafeNetworkAuthMessage,
  isEmailFormatValid,
  validateAuthPassword,
} from "@/lib/auth/password-policy";
import { cn } from "@/lib/utils";
import { createSafeUuid, safeLocalStorageGet, safeLocalStorageSet } from "@/lib/browser/safe-storage";
import AlternateLoginMethods from "@/components/auth/AlternateLoginMethods";
import AnimatedCharacters from "@/components/auth/AnimatedCharacters";
import StorefrontLocaleToggle from "@/components/i18n/StorefrontLocaleToggle";
import TurnstileWidget from "@/components/security/TurnstileWidget";
import {
  getOrCreateProfile,
  getSupabaseBrowserClient,
  getSupabaseConfigStatus,
  hasSupabaseConfig,
} from "@/lib/supabase/client";

type AuthMode = "login" | "register";

type AuthScreenProps = {
  mode: AuthMode;
  isAdminHost?: boolean;
};

async function getLoginRestrictionMessage(
  supabase: ReturnType<typeof getSupabaseBrowserClient>,
  userId: string,
  strict = true
) {
  try {
    const { data, error } = await supabase
      .from("profiles")
      .select("account_status,risk_status")
      .eq("id", userId)
      .maybeSingle();

    if (error || !data)
      return strict ? "暂时无法确认账户状态，请稍后登录。" : "";
    if (data?.account_status === "disabled")
      return "账户已被禁用，请联系客服。";
    if (data?.risk_status === "blocked")
      return "账户当前受限，请联系客服。";
    return "";
  } catch {
    return strict ? "暂时无法确认账户状态，请稍后登录。" : "";
  }
}

export default function AuthScreen({ mode: initialMode, isAdminHost = false }: AuthScreenProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isEnAuthPath = !isAdminHost && Boolean(pathname === "/en/login" || pathname === "/en/register" || pathname?.startsWith("/en/"));

  // 内部受控的当前登录/注册模式，平滑切换不刷新；后台独立域名下严禁切换到 C 端注册模式
  const [currentMode, setCurrentMode] = useState<AuthMode>(isAdminHost ? "login" : initialMode);
  const effectiveMode: AuthMode = isAdminHost ? "login" : currentMode;
  const isRegister = effectiveMode === "register";

  const redirectTo = useMemo(
    () => getSafeInternalRedirect(searchParams?.get("redirect") ?? null),
    [searchParams]
  );
  const resolvedAdminTarget = useMemo(() => {
    const normalized = redirectTo.toLowerCase();
    return normalized === "/admin" || normalized.startsWith("/admin/") ? redirectTo : "/admin";
  }, [redirectTo]);
  const authenticatedAutoTarget = useMemo(
    () => (isAdminHost ? resolvedAdminTarget : redirectTo === "/" ? "/account" : redirectTo),
    [isAdminHost, redirectTo, resolvedAdminTarget]
  );
  const postLoginTarget = useMemo(
    () => (isAdminHost ? resolvedAdminTarget : redirectTo && redirectTo !== "/" ? redirectTo : (isEnAuthPath ? "/en" : "/")),
    [isAdminHost, isEnAuthPath, redirectTo, resolvedAdminTarget]
  );
  const postSignupTarget = useMemo(
    () => (redirectTo && redirectTo !== "/" ? redirectTo : "/account"),
    [redirectTo]
  );
  const inviteFromUrl = useMemo(
    () => (searchParams?.get("invite") || searchParams?.get("salt") || "").trim().toUpperCase(),
    [searchParams]
  );

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [emailOtp, setEmailOtp] = useState("");
  const [otpCountdown, setOtpCountdown] = useState(0);
  const [otpSending, setOtpSending] = useState(false);
  const [inviteCode, setInviteCode] = useState(inviteFromUrl);

  useEffect(() => {
    const invitePattern = /^JL[A-Z0-9]{6,12}$/i;
    if (inviteFromUrl) {
      setInviteCode(inviteFromUrl);
      if (invitePattern.test(inviteFromUrl)) {
        safeLocalStorageSet("jianlian_invite_code", inviteFromUrl);
        if (typeof document !== "undefined") {
          document.cookie = `jl_invite_code=${encodeURIComponent(inviteFromUrl)}; Path=/; Max-Age=2592000; SameSite=Lax${window.location.protocol === "https:" ? "; Secure" : ""}`;
        }
      }
      return;
    }
    const storedInvite = (safeLocalStorageGet("jianlian_invite_code") || "").trim().toUpperCase();
    if (invitePattern.test(storedInvite)) {
      setInviteCode((prev) => prev || storedInvite);
      return;
    }
    if (typeof document !== "undefined") {
      const cookieMatch = document.cookie.match(/(?:^|;\s*)jl_invite_code=([^;]+)/);
      const cookieInvite = cookieMatch ? decodeURIComponent(cookieMatch[1]).trim().toUpperCase() : "";
      if (invitePattern.test(cookieInvite)) {
        setInviteCode((prev) => prev || cookieInvite);
      }
    }
  }, [inviteFromUrl]);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [turnstileSiteKey, setTurnstileSiteKey] = useState("");
  const [turnstileEnabled, setTurnstileEnabled] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileVerified, setTurnstileVerified] = useState(false);
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [turnstileConfigLoaded, setTurnstileConfigLoaded] = useState(false);
  const [otpSentEmail, setOtpSentEmail] = useState("");
  const cfRequiredForRegister = isRegister && turnstileEnabled && Boolean(turnstileSiteKey);
  const showInviteSlot = !cfRequiredForRegister || turnstileVerified || Boolean(otpSentEmail);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [blockedEmailDialog, setBlockedEmailDialog] = useState<{
    open: boolean;
    email: string;
    message: string;
  }>({ open: false, email: "", message: "" });
  const submitLockRef = useRef(false);
  const otpLockRef = useRef(false);

  // 卡通角色动效状态
  const [isTyping, setIsTyping] = useState(false);
  const [loginSuccess, setLoginSuccess] = useState(false);
  const authMainRef = useRef<HTMLElement>(null);
  const submitBtnRef = useRef<HTMLButtonElement>(null);

  const triggerSuccessWithButtonRipple = () => {
    setLoginSuccess(true);
  };

  // 当外部传入的 initialMode 变更时同步，并预热真实首页或后台路由
  useEffect(() => {
    setCurrentMode(isAdminHost ? "login" : initialMode);
  }, [initialMode, isAdminHost]);

  useEffect(() => {
    try {
      if (isAdminHost) {
        router.prefetch(resolvedAdminTarget);
      } else {
        router.prefetch("/");
        if (redirectTo && redirectTo !== "/") router.prefetch(redirectTo);
      }
    } catch {}
  }, [isAdminHost, redirectTo, resolvedAdminTarget, router]);

  useEffect(() => {
    if (otpCountdown <= 0) return;
    const timer = setInterval(() => {
      setOtpCountdown((c) => (c <= 1 ? 0 : c - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [otpCountdown]);

  useEffect(() => {
    if (!isRegister || turnstileConfigLoaded) return;
    let active = true;
    fetch("/api/auth/turnstile", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: { turnstileEnabled?: boolean; turnstileSiteKey?: string } | null) => {
        if (!active) return;
        setTurnstileConfigLoaded(true);
        if (payload?.turnstileEnabled && payload.turnstileSiteKey) {
          setTurnstileEnabled(true);
          setTurnstileSiteKey(String(payload.turnstileSiteKey));
        }
      })
      .catch(() => {
        if (active) setTurnstileConfigLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [isRegister, turnstileConfigLoaded]);

  const handleTurnstileVerify = (token: string) => {
    if (!token) return;
    setTurnstileToken(token);
    setTurnstileVerified(true);
    setError("");
  };

  const resetRegisterTurnstile = () => {
    setTurnstileToken("");
    setTurnstileVerified(false);
    setTurnstileResetSignal((value) => value + 1);
  };

  const openBlockedEmailPopup = (blockedEmail: string, detailMessage?: string) => {
    const resolvedMessage = detailMessage || DISPOSABLE_EMAIL_BLOCK_MESSAGE;
    setError(resolvedMessage);
    setMessage("");
    setBlockedEmailDialog({
      open: true,
      email: blockedEmail,
      message: resolvedMessage,
    });
  };

  const checkRegistrationEmailAllowed = async (normalizedEmail: string): Promise<boolean> => {
    const localVerdict = validateRegistrationEmail(normalizedEmail);
    if (!localVerdict.allowed) {
      openBlockedEmailPopup(normalizedEmail, localVerdict.message);
      return false;
    }

    try {
      const response = await fetch("/api/auth/check-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: normalizedEmail }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { allowed?: boolean; code?: string; error?: string }
        | null;
      if (payload && payload.allowed === false) {
        if (payload.code === "DISPOSABLE_EMAIL_BLOCKED") {
          openBlockedEmailPopup(normalizedEmail, payload.error || DISPOSABLE_EMAIL_BLOCK_MESSAGE);
        } else {
          setError(payload.error || "请输入正确的邮箱地址。");
        }
        return false;
      }
    } catch {
      // Static local disposable blocklist already ran synchronously above; keep UX resilient on transient network hiccup.
    }

    return true;
  };

  const handleSendRegisterOtp = async () => {
    if (otpLockRef.current || otpSending || otpCountdown > 0) return;
    const normalizedEmail = email.trim().toLowerCase();
    if (!isEmailFormatValid(normalizedEmail)) {
      setError("请输入正确的邮箱地址后再获取验证码。");
      return;
    }
    const localEmailCheck = validateRegistrationEmail(normalizedEmail);
    if (!localEmailCheck.allowed) {
      openBlockedEmailPopup(normalizedEmail, localEmailCheck.message);
      return;
    }
    if (cfRequiredForRegister && !turnstileToken) {
      setOtpSentEmail("");
      resetRegisterTurnstile();
      setError("请先完成下方安全验证后再获取邮箱验证码。");
      return;
    }

    otpLockRef.current = true;
    setError("");
    setMessage("");
    setOtpSending(true);
    try {
      const emailAllowed = await checkRegistrationEmailAllowed(normalizedEmail);
      if (!emailAllowed) {
        return;
      }

      const response = await fetch("/api/auth/register/send-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: normalizedEmail,
          turnstileToken: cfRequiredForRegister ? turnstileToken : undefined,
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        code?: string;
        message?: string;
        cooldownSeconds?: number;
        waitSeconds?: number;
      } | null;

      // One-time Turnstile token has been submitted to server; clear & refresh widget.
      if (cfRequiredForRegister) {
        resetRegisterTurnstile();
      }

      if (!response.ok || !payload?.ok) {
        if (payload?.code === "DISPOSABLE_EMAIL_BLOCKED") {
          openBlockedEmailPopup(normalizedEmail, payload.error || DISPOSABLE_EMAIL_BLOCK_MESSAGE);
          return;
        }
        if (typeof payload?.waitSeconds === "number" && payload.waitSeconds > 0) {
          setOtpCountdown(payload.waitSeconds);
        }
        setError(payload?.error || "验证码发送失败，请稍后重试。");
        return;
      }

      setOtpSentEmail(normalizedEmail);
      setOtpCountdown(typeof payload.cooldownSeconds === "number" ? payload.cooldownSeconds : 60);
      setMessage(payload.message || "验证码已发送至您的邮箱，请查收（如未收到请检查垃圾箱或拦截列表）。");
      toast.success("验证码已发送至您的邮箱，请查收。");
    } catch (sendException) {
      if (cfRequiredForRegister) {
        resetRegisterTurnstile();
      }
      setError(getSafeNetworkAuthMessage(sendException));
    } finally {
      otpLockRef.current = false;
      setOtpSending(false);
    }
  };

  // 模式切换平滑更新 URL，不刷新页面
  const switchMode = (nextMode: AuthMode) => {
    if (isAdminHost && nextMode === "register") return;
    if (currentMode === nextMode) return;
    setCurrentMode(nextMode);
    setError("");
    setMessage("");
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      const isEnPath = url.pathname === "/en/login" || url.pathname === "/en/register" || url.pathname.startsWith("/en/");
      url.pathname = isEnPath
        ? (nextMode === "register" ? "/en/register" : "/en/login")
        : (nextMode === "register" ? "/register" : "/login");
      window.history.replaceState(null, "", url.toString());
    }
  };

  useEffect(() => {
    const reason = searchParams?.get("auth_error");
    if (reason === "restricted")
      setError("账户已被禁用或暂时受限，请联系客服。");
    else if (reason === "invite")
      setError("邀请关系绑定失败，请联系客服核实。");
    else if (reason === "invalid_link")
      setError("登录链接已过期或无效，请重新登录。");
    else if (reason === "google_failed")
      setError("Google 授权验证失败，请稍后重试或改用邮箱登录。");
    else if (reason === "google_cancelled")
      setError("已取消 Google 登录，您可以重新尝试或改用邮箱登录。");
    else if (reason === "config") setError("登录服务暂时不可用。");
  }, [searchParams]);

  useEffect(() => {
    const invite = inviteFromUrl.trim();
    if (!invite || !hasSupabaseConfig()) return;

    async function recordPromotionVisit() {
      const visitorKey =
        safeLocalStorageGet("jianlian_visitor_key") ||
        createSafeUuid();
      safeLocalStorageSet("jianlian_visitor_key", visitorKey);

      try {
        const { error } = await getSupabaseBrowserClient().rpc(
          "record_promotion_visit",
          {
            input_invite_code: invite,
            input_visitor_key: visitorKey,
          }
        );

        if (error) {
          console.warn("[Promotion] Failed to record visit");
        }
      } catch {
        console.warn("[Promotion] Failed to record visit");
      }
    }

    recordPromotionVisit();
  }, [inviteFromUrl]);

  useEffect(() => {
    if (!hasSupabaseConfig()) return;
    let active = true;

    getSupabaseBrowserClient()
      .auth.getUser()
      .then(async ({ data }) => {
        if (!active || !data.user || isGuestAuthUser(data.user)) return;
        const restriction = await getLoginRestrictionMessage(
          getSupabaseBrowserClient(),
          data.user.id
        );
        if (!active) return;
        if (restriction) {
          await getSupabaseBrowserClient().auth.signOut({ scope: "local" });
          setError(restriction);
          return;
        }
        router.replace(authenticatedAutoTarget);
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [authenticatedAutoTarget, router]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitLockRef.current || loading) return;
    setError("");
    setMessage("");

    const config = getSupabaseConfigStatus();
    if (!config.ok) {
      const configMessage =
        config.message ?? "Supabase URL 或 Key 未配置，请检查环境变量。";
      console.warn("[Supabase Auth] Missing public config");
      setError(configMessage);
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!isEmailFormatValid(normalizedEmail)) {
      setError("请输入正确的邮箱地址。");
      return;
    }

    if (isRegister) {
      const passwordError = validateAuthPassword(password);
      if (passwordError) {
        setError(passwordError);
        return;
      }
      const localEmailCheck = validateRegistrationEmail(normalizedEmail);
      if (!localEmailCheck.allowed) {
        openBlockedEmailPopup(normalizedEmail, localEmailCheck.message);
        return;
      }
      if (!/^\d{6}$/.test(emailOtp.trim())) {
        setError("请先获取并输入邮箱收到的 6 位数字验证码。");
        return;
      }
      if (!acceptedTerms) {
        setError("请先阅读并同意用户协议。");
        return;
      }
    } else {
      // Login mode: only require non-empty password (do not block legacy accounts with <8 chars).
      if (!password) {
        setError("请输入密码。");
        return;
      }
      if (normalizedEmail.endsWith("@guest.jianlian.shop")) {
        setError("游客临时账号不支持直接登录，请注册正式账号。");
        return;
      }
    }

    submitLockRef.current = true;
    setLoading(true);

    try {
      const supabase = getSupabaseBrowserClient();

      if (isRegister) {
        const emailAllowed = await checkRegistrationEmailAllowed(normalizedEmail);
        if (!emailAllowed) {
          return;
        }
        const normalizedInviteCode = inviteCode.trim().toUpperCase();

        const completeRes = await fetch("/api/auth/register/complete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: normalizedEmail,
            code: emailOtp.trim(),
            password,
            inviteCode: normalizedInviteCode || undefined,
          }),
        });
        const completePayload = (await completeRes.json().catch(() => null)) as {
          ok?: boolean;
          error?: string;
          code?: string;
          inviteWarning?: string | null;
          message?: string;
        } | null;

        if (!completeRes.ok || !completePayload?.ok) {
          if (completePayload?.code === "DISPOSABLE_EMAIL_BLOCKED") {
            openBlockedEmailPopup(normalizedEmail, completePayload.error || DISPOSABLE_EMAIL_BLOCK_MESSAGE);
            return;
          }
          setError(completePayload?.error || "注册失败，请核对验证码和密码后重试。");
          return;
        }

        // Invalid invite code is strictly non-fatal: warn user via toast and continue login seamlessly.
        if (completePayload.inviteWarning) {
          toast.warning(completePayload.inviteWarning);
        }

        const { data: postRegisterSignIn, error: postRegisterSignInError } =
          await supabase.auth.signInWithPassword({
            email: normalizedEmail,
            password,
          });

        if (postRegisterSignInError || !postRegisterSignIn?.session || !postRegisterSignIn.user) {
          toast.success("账号注册成功，请直接使用邮箱和密码登录。");
          setEmailOtp("");
          setOtpSentEmail("");
          switchMode("login");
          return;
        }

        await getOrCreateProfile(supabase, postRegisterSignIn.user).catch(() =>
          console.warn("[Supabase Auth] Failed to prepare profile")
        );

        const postRegisterRestriction = await getLoginRestrictionMessage(
          supabase,
          postRegisterSignIn.user.id,
          true
        );
        if (postRegisterRestriction) {
          await supabase.auth.signOut({ scope: "local" });
          setError(postRegisterRestriction);
          return;
        }

        void fetch("/api/auth/record-ip", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ eventType: "register" }),
          keepalive: true,
        }).catch(() => undefined);

        toast.success("邮箱已验证，注册完成。");
        triggerSuccessWithButtonRipple();
        setEmailOtp("");
        setOtpSentEmail("");
        router.replace(postSignupTarget);
        window.setTimeout(() => {
          const curPath = window.location.pathname;
          if (curPath === "/login" || curPath === "/register" || curPath === "/en/login" || curPath === "/en/register") {
            window.location.replace(postSignupTarget);
          }
        }, 450);
        return;
      }

      const { data: signInData, error: signInError } =
        await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });

      if (signInError) {
        setError(
          getSafeAuthErrorMessage(signInError, "邮箱或密码不正确。")
        );
        setPassword("");
        return;
      }

      if (signInData?.user && isGuestAuthUser(signInData.user)) {
        await supabase.auth.signOut({ scope: "local" });
        setError("游客临时账号不支持直接登录，请注册正式账号。");
        setPassword("");
        return;
      }

      if (!signInData?.session || !signInData.user?.email_confirmed_at) {
        await supabase.auth.signOut({ scope: "local" });
        setError("邮箱尚未验证，请先完成注册验证。");
        return;
      }
      if (signInData.user) {
        await getOrCreateProfile(supabase, signInData.user).catch(() =>
          console.warn("[Supabase Auth] Failed to prepare profile")
        );

        const loginRestriction = await getLoginRestrictionMessage(
          supabase,
          signInData.user.id
        );
        if (loginRestriction) {
          await supabase.auth.signOut({ scope: "local" });
          setMessage("");
          setError(loginRestriction);
          return;
        }
        if (!isAdminHost) {
          void fetch("/api/auth/record-ip", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ eventType: "login" }),
            keepalive: true,
          }).catch(() => undefined);
        }
      }

      triggerSuccessWithButtonRipple();
      const targetUrl = postLoginTarget;
      router.replace(targetUrl);
      // 防止 Next.js 客户端导航偶发被阻塞，若 450ms 后仍滞留登录页则安全直跳真实目标页
      window.setTimeout(() => {
        const curPath = window.location.pathname;
        if (curPath === "/login" || curPath === "/register" || curPath === "/en/login" || curPath === "/en/register") {
          window.location.replace(targetUrl);
        }
      }, 450);
    } catch (authException) {
      console.warn("[Supabase Auth] Network or runtime exception");
      setError(getSafeNetworkAuthMessage(authException));
    } finally {
      submitLockRef.current = false;
      setLoading(false);
    }
  };

  return (
    <main ref={authMainRef} className="relative min-h-screen overflow-hidden bg-[#fff6ee] text-foreground">
      {error || message ? (
        <div
          data-testid="auth-top-alert"
          className="pointer-events-none fixed inset-x-0 top-5 z-50 flex justify-center px-4"
        >
          <div
            role={error ? "alert" : "status"}
            aria-live="polite"
            className={cn(
              "pointer-events-auto flex w-fit max-w-[min(480px,calc(100vw-32px))] items-center gap-2.5 rounded-2xl border px-4 py-2.5 text-sm font-medium shadow-[0_14px_40px_-10px_rgba(15,23,42,0.22)] backdrop-blur-md transition-all",
              error
                ? "border-rose-200/95 bg-white/95 text-rose-700 ring-1 ring-rose-100"
                : "border-emerald-200/95 bg-white/95 text-emerald-700 ring-1 ring-emerald-100"
            )}
          >
            {error ? (
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-500" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
            )}
            <span className="leading-5">{error || message}</span>
            <button
              type="button"
              onClick={() => {
                setError("");
                setMessage("");
              }}
              aria-label="关闭提示"
              className="ml-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : null}

      {/* 优化后的高级暖色微光背景 */}
      <div
        className="pointer-events-none fixed -left-32 -top-32 h-[520px] w-[520px] rounded-full opacity-70"
        style={{ background: "radial-gradient(circle, rgba(255,217,179,0.75) 0%, rgba(255,198,138,0.38) 42%, transparent 72%)" }}
      />
      <div
        className="pointer-events-none fixed -right-24 top-1/4 h-[560px] w-[560px] rounded-full opacity-65"
        style={{ background: "radial-gradient(circle, rgba(255,230,204,0.75) 0%, rgba(255,184,133,0.32) 45%, transparent 72%)" }}
      />
      <div
        className="pointer-events-none fixed bottom-[-160px] left-1/3 h-[460px] w-[460px] rounded-full opacity-55"
        style={{ background: "radial-gradient(circle, rgba(255,207,158,0.7) 0%, rgba(255,232,209,0.3) 48%, transparent 74%)" }}
      />

      <div className="relative mx-auto flex min-h-screen w-full max-w-6xl flex-col px-5 py-4">
        <div className="flex items-center justify-between gap-2">
          {isAdminHost ? (
            <div className="inline-flex items-center gap-2 rounded-full bg-white/80 px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm ring-1 ring-orange-200/60 backdrop-blur">
              <LockKeyhole className="h-4 w-4 text-primary" />
              管理后台安全入口
            </div>
          ) : (
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-full bg-white/80 px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm ring-1 ring-orange-200/60 backdrop-blur transition-all hover:scale-[1.02] hover:bg-white hover:text-primary"
            >
              <ArrowLeft className="h-4 w-4" />
              返回首页
            </Link>
          )}
          {!isAdminHost ? <StorefrontLocaleToggle variant="auth" /> : null}
        </div>

        <div className="grid flex-1 items-center gap-8 py-3 lg:grid-cols-[minmax(0,1fr)_430px] lg:py-4">
          {/* 左侧暖瓷液态玻璃互动角色舞台（静态直出，零加载塌陷，色温与全站暖瓷焦糖体系高度统一） */}
          <section className="hidden lg:block">
            <div
              data-testid="auth-warm-stage-card"
              className="relative max-w-xl overflow-hidden rounded-[36px] border border-white/95 bg-[linear-gradient(150deg,#FFFDF9_0%,#FDF5EB_46%,#F8EADB_100%)] p-8 shadow-[inset_0_2px_6px_rgba(255,255,255,0.98),0_28px_72px_-20px_rgba(145,86,40,0.22),0_10px_28px_-10px_rgba(217,99,37,0.12)] ring-1 ring-[#E8D2BD]/75"
            >
              {/* 顶部液态镜面高光带 */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-10 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-white/95 to-transparent"
              />
              {/* 建筑感暖棕空间微网格纹理 */}
              <div
                className="pointer-events-none absolute inset-0 opacity-[0.42]"
                style={{
                  backgroundImage:
                    "linear-gradient(to right, rgba(168, 108, 60, 0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(168, 108, 60, 0.08) 1px, transparent 1px)",
                  backgroundSize: "32px 32px",
                  maskImage:
                    "radial-gradient(ellipse 85% 75% at 50% 55%, #000 35%, transparent 100%)",
                  WebkitMaskImage:
                    "radial-gradient(ellipse 85% 75% at 50% 55%, #000 35%, transparent 100%)",
                }}
              />
              {/* 暖瓷焦糖弥散光晕（纯 radial-gradient，零实时模糊开销） */}
              <div
                className="pointer-events-none absolute -left-16 -top-16 h-80 w-80 rounded-full"
                style={{ background: "radial-gradient(circle, rgba(255,214,174,0.48) 0%, rgba(246,180,122,0.22) 45%, transparent 72%)" }}
              />
              <div
                className="pointer-events-none absolute -right-16 top-16 h-80 w-80 rounded-full"
                style={{ background: "radial-gradient(circle, rgba(248,204,160,0.38) 0%, rgba(242,166,110,0.16) 45%, transparent 72%)" }}
              />
              <div
                className="pointer-events-none absolute -bottom-20 left-1/4 h-72 w-96 rounded-full"
                style={{ background: "radial-gradient(ellipse, rgba(244,188,134,0.42) 0%, rgba(252,226,196,0.22) 48%, transparent 74%)" }}
              />

              <div className="relative">
                {/* 品牌微排版与 Xilu Hub 生态背书 */}
                <div className="relative z-10 mb-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="inline-flex items-center gap-2 rounded-full border border-[#E6C7A8]/85 bg-white/90 px-3.5 py-1 text-xs font-bold text-[#3D2E24] shadow-xs backdrop-blur-md">
                      <span className="relative flex h-2 w-2">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#E07638] opacity-75"></span>
                        <span className="relative inline-flex h-2 w-2 rounded-full bg-[#D96325]"></span>
                      </span>
                      <span>Xilu Hub · 全球数字商品与网络服务</span>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <h2 className="text-3xl font-black tracking-tight text-[#1C1612] sm:text-4xl">
                      开启你的数字体验
                    </h2>
                    <p className="text-sm font-medium leading-relaxed text-[#6E5B4D]">
                      安全、极速、放心的全球海外原生账户、国际通讯卡与数字化服务方案
                    </p>
                  </div>
                </div>

                {/* 互动卡通角色舞台（固定 min-h-[430px] 锁定舞台高度，彻底消除加载塌陷） */}
                <div className="mt-3 min-h-[430px]">
                  <AnimatedCharacters
                    email={email}
                    mode={effectiveMode}
                    isTyping={isTyping}
                    showPassword={showPassword}
                    passwordLength={password.length}
                    loginFailed={Boolean(error)}
                    loginSuccess={loginSuccess}
                  />
                </div>
              </div>
            </div>
          </section>

          {/* 右侧表单卡片 */}
          <section className="w-full">
            <div className="mx-auto max-w-[430px] rounded-[32px] border border-white/90 bg-white/80 p-2 shadow-[0_28px_90px_rgba(15,23,42,0.14)] ring-1 ring-orange-100/60 backdrop-blur-xl">
              <div className="rounded-[26px] border border-orange-50 bg-white/90 p-5 sm:p-6">
                <div className="mb-4 flex items-center gap-3">
                  <img
                    src="/assets/jianlian-brand-logo-96-v2.webp"
                    alt="Jianlian"
                    width={40}
                    height={40}
                    className="h-10 w-10 rounded-2xl object-cover shadow-xs ring-1 ring-orange-200/50"
                  />
                  <div>
                    <h1 className="text-xl font-black leading-tight tracking-tight text-slate-900">
                      Jianlian
                    </h1>
                    <div className="mt-0.5 text-xs font-medium text-muted-foreground">
                      数字商品服务
                    </div>
                  </div>
                </div>

                {/* 后台独立域名仅保留管理员邮箱登录，隐藏被 404 隔离的 C 端注册入口 */}
                {!isAdminHost ? (
                  <div className="relative mb-4 flex rounded-2xl bg-slate-100/90 p-1">
                    <div
                      className={cn(
                        "absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-xl bg-white shadow-sm transition-transform duration-300 ease-spring-soft",
                        isRegister
                          ? "translate-x-full"
                          : "translate-x-0"
                      )}
                    />
                    <button
                      type="button"
                      onClick={() => switchMode("login")}
                      className={cn(
                        "relative z-10 flex h-9 flex-1 items-center justify-center rounded-xl text-sm font-semibold transition-colors duration-200",
                        !isRegister
                          ? "text-primary"
                          : "text-slate-500 hover:text-slate-700"
                      )}
                    >
                      登录
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode("register")}
                      className={cn(
                        "relative z-10 flex h-9 flex-1 items-center justify-center rounded-xl text-sm font-semibold transition-colors duration-200",
                        isRegister
                          ? "text-primary"
                          : "text-slate-500 hover:text-slate-700"
                      )}
                    >
                      注册
                    </button>
                  </div>
                ) : null}

                {isAdminHost ? (
                  <div className="mb-4 transition-all duration-200">
                    <h2 className="text-2xl font-black text-slate-900">管理后台登录</h2>
                    <p className="mt-1 text-xs text-slate-500">
                      仅限已授权管理员使用邮箱与密码登录，登录后将按策略核验 2FA。
                    </p>
                  </div>
                ) : null}

                <>
                    <form
                      onSubmit={handleSubmit}
                      className={cn(
                        isRegister ? "space-y-3" : "space-y-4",
                        "transition-opacity duration-200"
                      )}
                    >
                      <div className="space-y-1.5">
                        <Label htmlFor="email">邮箱</Label>
                        <div className="group flex h-10 w-full items-center rounded-xl border border-slate-200/90 bg-white/95 px-3.5 shadow-xs transition-all focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/25">
                          <Mail className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-focus-within:text-primary mr-3" />
                          <input
                            id="email"
                            type="email"
                            value={email}
                            onChange={(event) => {
                              setEmail(event.target.value);
                              setIsTyping(true);
                            }}
                            onFocus={() => {
                              setIsTyping(true);
                            }}
                            onBlur={() => {
                              setIsTyping(false);
                            }}
                            placeholder="请输入邮箱"
                            className="flex-1 min-w-0 bg-transparent text-base md:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none border-none p-0"
                            autoComplete="email"
                            required
                          />
                        </div>
                      </div>

                      {/* 注册模式下：邮箱下方紧跟邮箱验证码（填完邮箱即可直接获取并输入验证码），验证码下方才是密码 */}
                      <div
                        className={cn(
                          "grid transition-all duration-350 ease-apple",
                          isRegister
                            ? "grid-rows-[1fr] opacity-100 translate-y-0"
                            : "grid-rows-[0fr] opacity-0 -translate-y-1 pointer-events-none !mt-0"
                        )}
                      >
                        <div className="min-h-0 overflow-hidden">
                          <div className="space-y-1.5 pt-0.5 pb-0.5 px-1 -mx-1">
                            <div className="flex items-center justify-between gap-2">
                              <Label htmlFor="emailOtp">邮箱验证码</Label>
                              {cfRequiredForRegister ? (
                                <span
                                  className={cn(
                                    "text-[11px] font-medium transition-colors",
                                    turnstileToken || otpSentEmail ? "text-emerald-600" : "text-amber-600"
                                  )}
                                >
                                  {turnstileToken
                                    ? "安全验证已通过，可获取验证码"
                                    : otpSentEmail
                                      ? "验证码已发送，重发前需重新验证"
                                      : "先完成下方安全验证后解锁"}
                                </span>
                              ) : null}
                            </div>
                            <div className="group flex h-10 w-full items-center rounded-xl border border-slate-200/90 bg-white/95 px-3.5 shadow-xs transition-all focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/25">
                              <KeyRound className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-focus-within:text-primary mr-3" />
                              <input
                                id="emailOtp"
                                type="text"
                                inputMode="numeric"
                                autoComplete="one-time-code"
                                value={emailOtp}
                                onChange={(event) =>
                                  setEmailOtp(event.target.value.replace(/\D/g, "").slice(0, 6))
                                }
                                placeholder="请输入 6 位邮箱验证码"
                                className="flex-1 min-w-0 bg-transparent font-mono text-base md:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none border-none p-0"
                                maxLength={6}
                                tabIndex={isRegister ? 0 : -1}
                              />
                              <button
                                type="button"
                                onClick={handleSendRegisterOtp}
                                disabled={
                                  otpSending ||
                                  otpCountdown > 0 ||
                                  !email.trim() ||
                                  (cfRequiredForRegister && !turnstileToken && !otpSentEmail)
                                }
                                tabIndex={isRegister ? 0 : -1}
                                className="shrink-0 ml-2 rounded-lg bg-orange-100/90 px-3 py-1.5 text-xs font-semibold text-primary shadow-2xs transition-colors hover:bg-orange-200/90 disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                {otpSending
                                  ? "发送中..."
                                  : otpCountdown > 0
                                  ? `${otpCountdown}s 后重发`
                                  : "获取验证码"}
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="password">密码</Label>
                        <div className="group flex h-10 w-full items-center rounded-xl border border-slate-200/90 bg-white/95 px-3.5 shadow-xs transition-all focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/25">
                          <LockKeyhole className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-focus-within:text-primary mr-3" />
                          <input
                            id="password"
                            type={showPassword ? "text" : "password"}
                            value={password}
                            onChange={(event) => {
                              setPassword(event.target.value);
                              setIsTyping(true);
                            }}
                            onFocus={() => {
                              setIsTyping(true);
                            }}
                            onBlur={() => {
                              setIsTyping(false);
                            }}
                            placeholder={isRegister ? "请设置 8–72 位密码" : "请输入密码"}
                            className="flex-1 min-w-0 bg-transparent text-base md:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none border-none p-0"
                            autoComplete={
                              isRegister ? "new-password" : "current-password"
                            }
                            required
                          />
                          <button
                            type="button"
                            className="shrink-0 ml-2.5 p-1 text-muted-foreground transition-colors hover:text-foreground focus:outline-none cursor-pointer"
                            onClick={() => setShowPassword((value) => !value)}
                            aria-label={showPassword ? "隐藏密码" : "显示密码"}
                          >
                            {showPassword ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                        {isRegister ? (
                          <p
                            className={cn(
                              "text-[11px] leading-4",
                              password.length > 0 && validateAuthPassword(password)
                                ? "text-red-600 font-medium"
                                : "text-slate-500"
                            )}
                          >
                            {password.length > 0 && validateAuthPassword(password)
                              ? validateAuthPassword(password)
                              : PASSWORD_POLICY_DESCRIPTION}
                          </p>
                        ) : null}
                        {/* 忘记密码移至密码右下角：后台独立域名隐藏 C 端忘记密码入口 */}
                        {!isAdminHost ? (
                          <div
                            className={cn(
                              "grid transition-all duration-350 ease-apple",
                              !isRegister
                                ? "grid-rows-[1fr] opacity-100 pt-0.5"
                                : "grid-rows-[0fr] opacity-0 pointer-events-none pt-0"
                            )}
                          >
                            <div className="min-h-0 overflow-hidden flex justify-end">
                              <Link
                                href="/forgot-password"
                                tabIndex={isRegister ? -1 : 0}
                                className="text-xs font-medium text-slate-500 transition-colors hover:text-primary"
                              >
                                忘记密码？
                              </Link>
                            </div>
                          </div>
                        ) : null}
                      </div>

                      {/* 密码下方的注册附加项：邀请码与用户协议 */}
                      <div
                        className={cn(
                          "grid transition-all duration-350 ease-apple",
                          isRegister
                            ? "grid-rows-[1fr] opacity-100 translate-y-0"
                            : "grid-rows-[0fr] opacity-0 -translate-y-1 pointer-events-none !mt-0"
                        )}
                      >
                        <div className="min-h-0 overflow-hidden">
                          <div className="space-y-3 pt-0.5 pb-0.5 px-1 -mx-1">
                          {/* 共享槽位：注册时若开启 Cloudflare Turnstile，先借用邀请码区域完成人机验证；验证通过后无缝过渡覆盖为「邀请码（选填）」输入框，零高度跳动 */}
                          <div className="relative min-h-[62px]">
                            {cfRequiredForRegister ? (
                              <div
                                aria-hidden={showInviteSlot}
                                className={cn(
                                  "transition-all duration-350 ease-apple",
                                  showInviteSlot
                                    ? "pointer-events-none absolute inset-0 -translate-y-1.5 scale-[0.985] opacity-0 blur-[1px]"
                                    : "relative translate-y-0 scale-100 opacity-100"
                                )}
                              >
                                <div className="rounded-xl border border-orange-200/80 bg-orange-50/40 px-3 py-2">
                                  <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-slate-600">
                                    <span>安全验证</span>
                                    <span className="text-slate-400">通过后自动切回「邀请码（选填）」</span>
                                  </div>
                                  <TurnstileWidget
                                    siteKey={turnstileSiteKey}
                                    resetSignal={turnstileResetSignal}
                                    onVerify={(token) => handleTurnstileVerify(token)}
                                    onExpire={() => {
                                      setTurnstileToken("");
                                      setTurnstileVerified(false);
                                    }}
                                  />
                                </div>
                              </div>
                            ) : null}

                            <div
                              aria-hidden={!showInviteSlot}
                              className={cn(
                                "space-y-1.5 transition-all duration-350 ease-apple",
                                showInviteSlot
                                  ? "relative translate-y-0 scale-100 opacity-100"
                                  : "pointer-events-none absolute inset-0 translate-y-1.5 scale-[0.985] opacity-0 blur-[1px]"
                              )}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <Label htmlFor="inviteCode">邀请码（选填）</Label>
                                {cfRequiredForRegister && (turnstileVerified || otpSentEmail) ? (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                                    <span>{turnstileToken ? "✓ 安全验证已通过" : "✓ 验证码已发送"}</span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOtpSentEmail("");
                                        resetRegisterTurnstile();
                                      }}
                                      className="ml-0.5 text-emerald-600 underline hover:text-emerald-800"
                                    >
                                      重验
                                    </button>
                                  </span>
                                ) : null}
                              </div>
                              <div className="group flex h-10 w-full items-center rounded-xl border border-slate-200/90 bg-white/95 px-3.5 shadow-xs transition-all focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/25">
                                <KeyRound className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-focus-within:text-primary mr-3" />
                                <input
                                  id="inviteCode"
                                  value={inviteCode}
                                  tabIndex={isRegister && showInviteSlot ? 0 : -1}
                                  onChange={(event) =>
                                    setInviteCode(event.target.value)
                                  }
                                  placeholder="请输入邀请码"
                                  className="flex-1 min-w-0 bg-transparent text-base md:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none border-none p-0"
                                />
                              </div>
                            </div>
                          </div>
                          <div className="flex items-start gap-3 rounded-xl border border-orange-100 bg-orange-50/60 px-3 py-2">
                            <Checkbox
                              id="acceptedTerms"
                              aria-label="我已阅读并同意用户协议和隐私政策"
                              checked={acceptedTerms}
                              onCheckedChange={(checked) =>
                                setAcceptedTerms(checked === true)
                              }
                              className="mt-0.5"
                            />
                            <Label
                              htmlFor="acceptedTerms"
                              className="cursor-pointer text-xs font-normal leading-5 text-slate-700"
                            >
                              我已阅读并同意
                              <Link
                                href="/terms"
                                className="mx-1 font-semibold text-primary hover:text-primary/80"
                              >
                                用户协议
                              </Link>
                              和
                              <Link
                                href="/privacy"
                                className="mx-1 font-semibold text-primary hover:text-primary/80"
                              >
                                隐私政策
                              </Link>
                            </Label>
                          </div>
                          </div>
                        </div>
                      </div>

                      <Button
                        ref={submitBtnRef}
                        type="submit"
                        className="h-10 w-full rounded-xl text-sm font-semibold"
                        disabled={loading}
                      >
                        {loading
                          ? "处理中..."
                          : isRegister
                          ? "注册"
                          : "登录"}
                      </Button>
                    </form>

                    {/* 后台独立域名隐藏 C 端第三方 Google 登录按钮（/api/auth/google 在后台白名单外） */}
                    {!isAdminHost ? (
                      <div className="mt-2.5">
                        <AlternateLoginMethods
                          mode={effectiveMode}
                          redirectTo={postLoginTarget}
                          inviteCode={inviteCode}
                          acceptedTerms={acceptedTerms}
                          onError={(errMsg) => {
                            setMessage("");
                            setError(errMsg);
                          }}
                        />
                      </div>
                    ) : null}
                  </>
              </div>
            </div>
          </section>
        </div>
      </div>

      <Dialog
        open={blockedEmailDialog.open}
        onOpenChange={(open) =>
          setBlockedEmailDialog((prev) => ({ ...prev, open }))
        }
      >
        <DialogContent className="sm:max-w-[420px] rounded-2xl border border-orange-200/90 bg-white p-6 shadow-2xl">
          <DialogHeader className="space-y-3">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 ring-1 ring-amber-200/80">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <DialogTitle className="text-center text-lg font-bold text-slate-900">
              此邮箱不可用
            </DialogTitle>
            <DialogDescription className="text-center text-sm leading-6 text-slate-600">
              {blockedEmailDialog.message || DISPOSABLE_EMAIL_BLOCK_MESSAGE}
            </DialogDescription>
          </DialogHeader>

          {blockedEmailDialog.email ? (
            <div className="rounded-xl border border-red-100 bg-red-50/70 px-3.5 py-2.5 text-center text-xs text-red-700 break-all">
              已拦截临时/一次性邮箱：
              <span className="ml-1 font-mono font-semibold">
                {blockedEmailDialog.email}
              </span>
            </div>
          ) : null}

          <p className="text-center text-xs leading-5 text-slate-500">
            为保障账号安全与自动发货通知正常送达，系统不支持临时或一次性邮箱获取验证码及注册。
          </p>
        </DialogContent>
      </Dialog>
    </main>
  );
}
