"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  LockKeyhole,
  Mail,
  Sparkles,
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
import { getAuthSiteOrigin } from "@/lib/auth/site-origin";
import {
  PENDING_SIGNUP_KEY,
  encodePendingSignup,
  decodePendingSignup,
  type PendingSignup,
} from "@/lib/auth/pending-signup";
import {
  PASSWORD_POLICY_DESCRIPTION,
  getSafeAuthErrorMessage,
  getSafeNetworkAuthMessage,
  isEmailFormatValid,
  isSamePasswordAuthError,
  validateAuthPassword,
} from "@/lib/auth/password-policy";
import { cn } from "@/lib/utils";
import { createSafeUuid, safeLocalStorageGet, safeLocalStorageSet } from "@/lib/browser/safe-storage";
import dynamic from "next/dynamic";
import AlternateLoginMethods from "@/components/auth/AlternateLoginMethods";
import EmailVerificationForm from "@/components/auth/EmailVerificationForm";
import StorefrontLocaleToggle from "@/components/i18n/StorefrontLocaleToggle";
import TurnstileWidget from "@/components/security/TurnstileWidget";

const AnimatedCharacters = dynamic(() => import("@/components/auth/AnimatedCharacters"), { ssr: false });
import {
  getOrCreateProfile,
  getSupabaseBrowserClient,
  getSupabaseConfigStatus,
  hasSupabaseConfig,
} from "@/lib/supabase/client";

type AuthMode = "login" | "register";

type AuthScreenProps = {
  mode: AuthMode;
};

const features = ["安全账号", "快速下单", "订单查询"];

function getAuthRedirectUrl(path: string) {
  const origin = getAuthSiteOrigin(
    typeof window === "undefined" ? undefined : window.location.origin
  );
  return `${origin}${path}`;
}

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

export default function AuthScreen({ mode: initialMode }: AuthScreenProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  // 内部受控的当前登录/注册模式，平滑切换不刷新
  const [currentMode, setCurrentMode] = useState<AuthMode>(initialMode);
  const isRegister = currentMode === "register";

  const redirectTo = useMemo(
    () => getSafeInternalRedirect(searchParams?.get("redirect") ?? null),
    [searchParams]
  );
  const postSignupTarget = useMemo(
    () => (redirectTo && redirectTo !== "/" ? redirectTo : "/account"),
    [redirectTo]
  );
  const inviteFromUrl = useMemo(
    () => searchParams?.get("invite") || searchParams?.get("salt") || "",
    [searchParams]
  );

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [emailOtp, setEmailOtp] = useState("");
  const [otpCountdown, setOtpCountdown] = useState(0);
  const [otpSending, setOtpSending] = useState(false);
  const [inviteCode, setInviteCode] = useState(inviteFromUrl);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [turnstileSiteKey, setTurnstileSiteKey] = useState("");
  const [turnstileEnabled, setTurnstileEnabled] = useState(false);
  const [turnstileVerified, setTurnstileVerified] = useState(false);
  const [turnstileVerifying, setTurnstileVerifying] = useState(false);
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [turnstileConfigLoaded, setTurnstileConfigLoaded] = useState(false);
  const cfRequiredForRegister = isRegister && turnstileEnabled && Boolean(turnstileSiteKey);
  const showInviteSlot = !cfRequiredForRegister || turnstileVerified;
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [registration, setRegistration] = useState<PendingSignup | null>(null);
  const [inlinePendingSignup, setInlinePendingSignup] = useState<PendingSignup | null>(null);
  const [blockedEmailDialog, setBlockedEmailDialog] = useState<{
    open: boolean;
    email: string;
    message: string;
  }>({ open: false, email: "", message: "" });
  const pendingDesiredPasswordRef = useRef<string>("");
  const signUpBootstrapPasswordRef = useRef<{ email: string; password: string } | null>(null);
  const submitLockRef = useRef(false);
  const otpLockRef = useRef(false);

  // 卡通角色动效状态
  const [isEmailFocused, setIsEmailFocused] = useState(false);
  const [isPasswordFocused, setIsPasswordFocused] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [loginSuccess, setLoginSuccess] = useState(false);
  const authMainRef = useRef<HTMLElement>(null);
  const submitBtnRef = useRef<HTMLButtonElement>(null);

  const triggerSuccessWithButtonRipple = () => {
    setLoginSuccess(true);
  };

  // 当外部传入的 initialMode 变更时同步，并预热真实首页路由
  useEffect(() => {
    setCurrentMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    try {
      router.prefetch("/");
      if (redirectTo && redirectTo !== "/") router.prefetch(redirectTo);
    } catch {}
  }, [redirectTo, router]);

  useEffect(() => {
    if (!isRegister) return;
    try {
      const pending = decodePendingSignup(window.sessionStorage.getItem(PENDING_SIGNUP_KEY));
      if (pending) setRegistration(pending);
      else window.sessionStorage.removeItem(PENDING_SIGNUP_KEY);
    } catch {
      /* Verification remains usable when browser storage is unavailable. */
    }
  }, [isRegister]);

  function forgetPendingSignup() {
    try {
      window.sessionStorage.removeItem(PENDING_SIGNUP_KEY);
    } catch {
      /* No credentials are stored. */
    }
  }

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

  const handleTurnstileVerify = async (token: string) => {
    if (!token || turnstileVerifying) return;
    setTurnstileVerifying(true);
    setError("");
    try {
      const response = await fetch("/api/auth/turnstile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const payload = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !payload?.ok) {
        setTurnstileVerified(false);
        setTurnstileResetSignal((value) => value + 1);
        setError(payload?.error || "人机验证未通过，请重试。");
        return;
      }
      setTurnstileVerified(true);
    } catch {
      setTurnstileVerified(false);
      setTurnstileResetSignal((value) => value + 1);
      setError("人机验证网络异常，请重试。");
    } finally {
      setTurnstileVerifying(false);
    }
  };

  const resetRegisterTurnstile = () => {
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
    if (cfRequiredForRegister && !turnstileVerified) {
      setError("请先完成下方安全验证后再获取邮箱验证码。");
      return;
    }
    const config = getSupabaseConfigStatus();
    if (!config.ok) {
      setError("登录服务暂时不可用，请稍后重试。");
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
      const supabase = getSupabaseBrowserClient();
      const normalizedInviteCode = inviteCode.trim().toUpperCase();

      // 若同一邮箱已通过本表单发起过 signUp，则调用 resend 重发验证码
      if (inlinePendingSignup && inlinePendingSignup.email === normalizedEmail) {
        const { error: resendError } = await supabase.auth.resend({
          type: "signup",
          email: normalizedEmail,
        });
        if (resendError) {
          setError(
            getSafeAuthErrorMessage(
              resendError,
              "验证码发送过于频繁或服务暂不可用，请稍后重试。"
            )
          );
          return;
        }
        setOtpCountdown(60);
        setMessage("验证码已重新发送至您的邮箱，请查收（如未收到请检查垃圾箱）。");
        toast.success("验证码已重新发送至您的邮箱，请查收。");
        return;
      }

      // 允许用户仅填写邮箱即可先获取验证码：若此时尚未填写8位密码，先使用一次性高强度临时密码发起 signUp，待用户点击注册验证成功后自动同步更新为用户填写的真实密码
      const hasValidTypedPassword = !validateAuthPassword(password);
      const bootstrapPassword = hasValidTypedPassword
        ? password
        : `Jl_${
            typeof crypto !== "undefined" && "randomUUID" in crypto
              ? crypto.randomUUID()
              : `${Date.now()}_${Math.random().toString(36).slice(2)}`
          }_9A!`;

      const { data, error: signUpError } = await supabase.auth.signUp({
        email: normalizedEmail,
        password: bootstrapPassword,
        options: {
          emailRedirectTo: getAuthRedirectUrl(
            `/auth/callback?next=${encodeURIComponent(postSignupTarget)}`
          ),
          data: {
            ...(normalizedInviteCode
              ? { invite_code: normalizedInviteCode }
              : {}),
          },
        },
      });

      if (signUpError) {
        setError(
          getSafeAuthErrorMessage(
            signUpError,
            "验证码发送失败，请稍后重试。"
          )
        );
        return;
      }

      if (data.session) {
        await supabase.auth.signOut({ scope: "local" });
        setError("注册服务尚未启用邮箱确认，请稍后重试。");
        return;
      }

      if (!data.user) {
        setError("无法发起邮箱验证，请稍后重试。");
        return;
      }

      // Supabase GoTrue returns HTTP 200 with an empty `identities` array (and sends ZERO emails)
      // when signUp() is called for an already-registered confirmed email. Never show fake "sent"!
      if (Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        forgetPendingSignup();
        setInlinePendingSignup(null);
        setError("该邮箱已注册，请直接登录；如忘记密码请点击「忘记密码」重置。");
        return;
      }

      signUpBootstrapPasswordRef.current = {
        email: normalizedEmail,
        password: bootstrapPassword,
      };
      const pending: PendingSignup = {
        email: normalizedEmail,
        userId: data.user.id,
        invite: normalizedInviteCode,
      };
      setInlinePendingSignup(pending);
      try {
        window.sessionStorage.setItem(
          PENDING_SIGNUP_KEY,
          encodePendingSignup(pending)
        );
      } catch {
        /* No password/token persistence. */
      }

      setOtpCountdown(60);
      setMessage("验证码已发送至您的邮箱，请查收（如未收到请检查垃圾箱或拦截列表）。");
      toast.success("验证码已发送至您的邮箱，请查收。");
    } catch (sendException) {
      setError(getSafeNetworkAuthMessage(sendException));
    } finally {
      otpLockRef.current = false;
      setOtpSending(false);
    }
  };

  // 模式切换平滑更新 URL，不刷新页面
  const switchMode = (nextMode: AuthMode) => {
    if (currentMode === nextMode) return;
    setCurrentMode(nextMode);
    setError("");
    setMessage("");
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.pathname = nextMode === "register" ? "/register" : "/login";
      window.history.replaceState(null, "", url.toString());
    }
  };

  async function verifyRegistration(
    code: string,
    overridePending?: PendingSignup,
    desiredPassword?: string
  ) {
    const activeTarget = overridePending ?? registration;
    if ((!overridePending && loading) || !activeTarget) return;
    return verifyPendingRegistration(code, activeTarget, desiredPassword);
  }

  async function verifyPendingRegistration(
    code: string,
    registration: PendingSignup,
    desiredPassword?: string
  ) {
    setError("");
    setMessage("");
    submitLockRef.current = true;
    setLoading(true);
    const supabase = getSupabaseBrowserClient();
    try {
      const { data, error: verifyError } = await supabase.auth.verifyOtp({
        email: registration.email,
        token: code,
        type: "signup",
      });
      if (verifyError) {
        setError(
          getSafeAuthErrorMessage(
            verifyError,
            "验证码无效或已过期，请重新获取。"
          )
        );
        return;
      }
      if (!data.session || data.user?.id !== registration.userId || !data.user.email_confirmed_at) {
        if (data.session) await supabase.auth.signOut({ scope: "local" });
        setError("无法确认此注册，请重新开始。");
        return;
      }
      const effectiveDesiredPassword = desiredPassword || pendingDesiredPasswordRef.current;
      const matchesBootstrapPassword = Boolean(
        effectiveDesiredPassword &&
          signUpBootstrapPasswordRef.current &&
          signUpBootstrapPasswordRef.current.email === registration.email &&
          signUpBootstrapPasswordRef.current.password === effectiveDesiredPassword
      );
      if (effectiveDesiredPassword && !validateAuthPassword(effectiveDesiredPassword) && !matchesBootstrapPassword) {
        const { error: updatePwdError } = await supabase.auth.updateUser({
          password: effectiveDesiredPassword,
        });
        if (updatePwdError && !isSamePasswordAuthError(updatePwdError)) {
          // Account email is already confirmed by verifyOtp above; clear stale pending signup so user
          // is never trapped in a silent-200 resend loop if they retry.
          forgetPendingSignup();
          setInlinePendingSignup(null);
          setRegistration(null);
          await supabase.auth.signOut({ scope: "local" });
          setError(
            getSafeAuthErrorMessage(
              updatePwdError,
              "密码设置失败，请调整为 8–72 位字符后通过「忘记密码」重置或直接登录。"
            )
          );
          return;
        }
      }
      pendingDesiredPasswordRef.current = "";
      signUpBootstrapPasswordRef.current = null;
      await getOrCreateProfile(supabase, data.user);
      const restriction = await getLoginRestrictionMessage(supabase, data.user.id, true);
      if (restriction) {
        await supabase.auth.signOut({ scope: "local" });
        setError(restriction);
        return;
      }
      if (registration.invite) {
        const { error: bindError } = await supabase.rpc(
          "bind_referrer_by_code",
          {
            input_invite_code: registration.invite,
          }
        );
        if (bindError) {
          await supabase.auth.signOut({ scope: "local" });
          setError("注册邮箱已验证，邀请码绑定失败，请联系客服。");
          return;
        }
      }
      void fetch("/api/auth/record-ip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventType: "register" }),
        keepalive: true,
      }).catch(() => undefined);
      toast.success("邮箱已验证，注册完成。");
      triggerSuccessWithButtonRipple();
      setRegistration(null);
      setInlinePendingSignup(null);
      forgetPendingSignup();
      router.replace(postSignupTarget);
      window.setTimeout(() => {
        if (window.location.pathname === "/login" || window.location.pathname === "/register") {
          window.location.replace(postSignupTarget);
        }
      }, 450);
    } catch {
      await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
      setError("注册验证暂时不可用，请稍后重试。");
    } finally {
      submitLockRef.current = false;
      setLoading(false);
    }
  }

  async function resendRegistrationCode() {
    if (submitLockRef.current || loading || !registration) return;
    setError("");
    setMessage("");
    submitLockRef.current = true;
    setLoading(true);
    try {
      const emailAllowed = await checkRegistrationEmailAllowed(registration.email);
      if (!emailAllowed) {
        return;
      }
      const { error: resendError } = await getSupabaseBrowserClient().auth.resend({
        type: "signup",
        email: registration.email,
      });
      if (resendError) {
        setError(
          getSafeAuthErrorMessage(
            resendError,
            "暂时无法重发验证码，请稍后重试。"
          )
        );
        return;
      }
      setMessage("验证码已重新发送，请使用最新一封邮件。");
    } catch {
      setError("暂时无法重发验证码，请稍后重试。");
    } finally {
      submitLockRef.current = false;
      setLoading(false);
    }
  }

  useEffect(() => {
    const reason = searchParams?.get("auth_error");
    if (reason === "restricted")
      setError("账户已被禁用或暂时受限，请联系客服。");
    else if (reason === "invite")
      setError("邀请关系绑定失败，请联系客服核实。");
    else if (reason === "invalid_link")
      setError("登录链接已过期或无效，请重新登录。");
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
        forgetPendingSignup();
        router.replace(redirectTo === "/" ? "/account" : redirectTo);
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [redirectTo, router]);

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

    const passwordError = validateAuthPassword(password);
    if (passwordError) {
      setError(passwordError);
      return;
    }

    if (isRegister) {
      const localEmailCheck = validateRegistrationEmail(normalizedEmail);
      if (!localEmailCheck.allowed) {
        openBlockedEmailPopup(normalizedEmail, localEmailCheck.message);
        return;
      }
      if (cfRequiredForRegister && !turnstileVerified) {
        setError("请先完成安全验证后再注册。");
        return;
      }
      if (!acceptedTerms) {
        setError("请先阅读并同意用户协议。");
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

        // 若用户已点击「获取验证码」完成了 signUp，则直接校验验证码并将用户输入的密码同步写入账户
        if (inlinePendingSignup && inlinePendingSignup.email === normalizedEmail) {
          const pendingWithInvite: PendingSignup = {
            ...inlinePendingSignup,
            invite: normalizedInviteCode || inlinePendingSignup.invite,
          };
          const typedPassword = password;
          pendingDesiredPasswordRef.current = typedPassword;
          if (emailOtp.trim()) {
            await verifyRegistration(emailOtp.trim(), pendingWithInvite, typedPassword);
            return;
          }
          setRegistration(pendingWithInvite);
          setPassword("");
          return;
        }

        const { data, error: signUpError } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: {
            emailRedirectTo: getAuthRedirectUrl(
              `/auth/callback?next=${encodeURIComponent(postSignupTarget)}`
            ),
            data: {
              ...(normalizedInviteCode
                ? { invite_code: normalizedInviteCode }
                : {}),
            },
          },
        });

        if (signUpError) {
          setError(
            getSafeAuthErrorMessage(
              signUpError,
              "注册服务暂时不可用，请稍后重试。"
            )
          );
          return;
        }

        if (data.session) {
          await supabase.auth.signOut({ scope: "local" });
          setError("注册服务尚未启用邮箱确认，请稍后重试。");
          return;
        }
        if (!data.user) {
          setError("无法开始邮箱验证，请稍后重试。");
          return;
        }
        if (Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          forgetPendingSignup();
          setInlinePendingSignup(null);
          setRegistration(null);
          setError("该邮箱已注册，请直接登录；如忘记密码请点击「忘记密码」重置。");
          return;
        }
        signUpBootstrapPasswordRef.current = {
          email: normalizedEmail,
          password,
        };
        const pending = {
          email: normalizedEmail,
          userId: data.user.id,
          invite: normalizedInviteCode,
        };
        try {
          window.sessionStorage.setItem(
            PENDING_SIGNUP_KEY,
            encodePendingSignup(pending)
          );
        } catch {
          /* No password/token persistence. */
        }
        setInlinePendingSignup(pending);
        setRegistration(pending);
        setPassword("");

        // 若用户已在表单中填入邮箱验证码，则直接校验完成注册
        if (emailOtp.trim()) {
          await verifyRegistration(emailOtp.trim(), pending);
          return;
        }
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
        void fetch("/api/auth/record-ip", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ eventType: "login" }),
          keepalive: true,
        }).catch(() => undefined);
      }

      triggerSuccessWithButtonRipple();
      const targetUrl = redirectTo || "/";
      router.replace(targetUrl);
      // 防止 Next.js 客户端导航偶发被阻塞，若 450ms 后仍滞留登录页则安全直跳真实目标页
      window.setTimeout(() => {
        if (window.location.pathname === "/login" || window.location.pathname === "/register") {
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
      {/* 优化后的高级暖色微光背景 */}
      <div className="pointer-events-none fixed -left-32 -top-32 h-[480px] w-[480px] rounded-full bg-gradient-to-br from-[#ffd9b3] via-[#ffc68a] to-[#ffb366] opacity-60 blur-3xl" />
      <div className="pointer-events-none fixed -right-24 top-1/4 h-[520px] w-[520px] rounded-full bg-gradient-to-tr from-[#ffe6cc] via-[#ffd2a8] to-[#ffb885] opacity-55 blur-3xl" />
      <div className="pointer-events-none fixed bottom-[-160px] left-1/3 h-[420px] w-[420px] rounded-full bg-gradient-to-t from-[#ffcf9e] to-[#ffe8d1] opacity-45 blur-3xl" />

      <div className="relative mx-auto flex min-h-screen w-full max-w-6xl flex-col px-5 py-6">
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-full bg-white/80 px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm ring-1 ring-orange-200/60 backdrop-blur transition-all hover:scale-[1.02] hover:bg-white hover:text-primary"
          >
            <ArrowLeft className="h-4 w-4" />
            返回首页
          </Link>
          <StorefrontLocaleToggle variant="auth" />
        </div>

        <div className="grid flex-1 items-center gap-8 py-8 lg:grid-cols-[minmax(0,1fr)_430px]">
          {/* 左侧卡通角色舞台卡片（全新升级：极光星云琉璃剧场 Aurora Spatial Glass Studio 风格背景） */}
          <section className="hidden lg:block">
            <div className="relative max-w-xl overflow-hidden rounded-[36px] border border-white/95 bg-[linear-gradient(145deg,#f8fafc_0%,#eef2ff_38%,#f5f3ff_72%,#fff7ed_100%)] p-8 shadow-[inset_0_2px_6px_rgba(255,255,255,0.98),0_28px_72px_-16px_rgba(79,70,229,0.14),0_12px_32px_-8px_rgba(234,88,12,0.08)] backdrop-blur-2xl ring-1 ring-indigo-100/80">
              {/* 建筑感空间微网格纹理 */}
              <div
                className="pointer-events-none absolute inset-0 opacity-[0.38]"
                style={{
                  backgroundImage:
                    "linear-gradient(to right, rgba(99, 102, 241, 0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(99, 102, 241, 0.08) 1px, transparent 1px)",
                  backgroundSize: "32px 32px",
                  maskImage:
                    "radial-gradient(ellipse 85% 75% at 50% 55%, #000 35%, transparent 100%)",
                  WebkitMaskImage:
                    "radial-gradient(ellipse 85% 75% at 50% 55%, #000 35%, transparent 100%)",
                }}
              />
              {/* 极光冷暖撞色弥散光球 */}
              <div className="pointer-events-none absolute -left-16 -top-16 h-72 w-72 rounded-full bg-gradient-to-br from-sky-300/35 via-indigo-300/25 to-transparent blur-3xl" />
              <div className="pointer-events-none absolute -right-16 top-12 h-80 w-80 rounded-full bg-gradient-to-bl from-violet-300/30 via-fuchsia-200/20 to-transparent blur-3xl" />
              <div className="pointer-events-none absolute -bottom-20 left-1/4 h-64 w-80 rounded-full bg-gradient-to-t from-amber-300/35 via-orange-200/25 to-transparent blur-3xl" />

              <div className="relative">
                {/* 极简品牌微排版与背书 */}
                <div className="relative z-10 mb-6 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <div className="inline-flex items-center gap-2 rounded-full border border-indigo-200/70 bg-white/90 px-3.5 py-1 text-xs font-bold text-slate-800 shadow-2xs backdrop-blur-md">
                      <span className="flex h-2 w-2 relative">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-indigo-500"></span>
                      </span>
                      <span>Jianlian Hub · 全球数字商品与网络服务</span>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <h1 className="text-3xl font-black tracking-tight text-slate-900 sm:text-4xl">
                      开启你的数字体验
                    </h1>
                    <p className="text-sm font-medium text-slate-600 leading-relaxed">
                      安全、极速、放心的全球海外原生账户与数字化服务方案
                    </p>
                  </div>
                </div>

                {/* 卡通角色核心组件 */}
                <div className="mt-4">
                  <AnimatedCharacters
                    email={email}
                    mode={currentMode}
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
              <div className="rounded-[26px] border border-orange-50 bg-white/90 p-6 sm:p-7">
                <div className="mb-6 flex items-center gap-3">
                  <img
                    src="/assets/jianlian-brand-logo-96-v2.webp"
                    alt="Jianlian"
                    width={44}
                    height={44}
                    className="h-11 w-11 rounded-2xl object-cover shadow-xs ring-1 ring-orange-200/50"
                  />
                  <div>
                    <div className="text-xl font-black leading-tight tracking-tight text-slate-900">
                      Jianlian
                    </div>
                    <div className="mt-0.5 text-xs font-medium text-muted-foreground">
                      数字商品服务
                    </div>
                  </div>
                </div>

                {/* 增加平滑弹簧滑块指示动画的登录/注册 Tab */}
                <div className="relative mb-6 flex rounded-2xl bg-slate-100/90 p-1">
                  <div
                    className={cn(
                      "absolute top-1 bottom-1 w-[calc(50%-4px)] rounded-xl bg-white shadow-sm transition-transform duration-300 ease-out",
                      isRegister
                        ? "translate-x-[calc(100%+8px)]"
                        : "translate-x-0"
                    )}
                  />
                  <button
                    type="button"
                    onClick={() => switchMode("login")}
                    className={cn(
                      "relative z-10 flex h-10 flex-1 items-center justify-center rounded-xl text-sm font-semibold transition-colors duration-200",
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
                      "relative z-10 flex h-10 flex-1 items-center justify-center rounded-xl text-sm font-semibold transition-colors duration-200",
                      isRegister
                        ? "text-primary"
                        : "text-slate-500 hover:text-slate-700"
                    )}
                  >
                    注册
                  </button>
                </div>

                <div className="mb-5 transition-all duration-200">
                  <h2 className="text-2xl font-black text-slate-900">
                    {isRegister ? "创建新账号" : "欢迎回来"}
                  </h2>
                </div>

                {registration ? (
                  <>
                    <EmailVerificationForm
                      email={registration.email}
                      busy={loading}
                      onVerify={verifyRegistration}
                      onResend={resendRegistrationCode}
                      onBack={() => {
                        forgetPendingSignup();
                        setRegistration(null);
                        setError("");
                        setMessage("");
                      }}
                    />
                    {error && (
                      <p
                        role="alert"
                        className="mt-3 text-sm text-red-600"
                      >
                        {error}
                      </p>
                    )}
                    {message && (
                      <p
                        role="status"
                        className="mt-3 text-sm text-emerald-700"
                      >
                        {message}
                      </p>
                    )}
                  </>
                ) : (
                  <>
                    <form
                      onSubmit={handleSubmit}
                      className="space-y-4 transition-opacity duration-200"
                    >
                      <div className="space-y-1.5">
                        <Label htmlFor="email">邮箱</Label>
                        <div className="group flex h-11 w-full items-center rounded-xl border border-slate-200/90 bg-white/95 px-3.5 shadow-xs transition-all focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/25">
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
                              setIsEmailFocused(true);
                              setIsTyping(true);
                            }}
                            onBlur={() => {
                              setIsEmailFocused(false);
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
                          "grid transition-all duration-350 ease-[cubic-bezier(0.22,1,0.36,1)]",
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
                                    turnstileVerified ? "text-emerald-600" : "text-amber-600"
                                  )}
                                >
                                  {turnstileVerified
                                    ? "安全验证已通过，可获取验证码"
                                    : turnstileVerifying
                                    ? "正在校验安全验证..."
                                    : "先完成下方安全验证后解锁"}
                                </span>
                              ) : null}
                            </div>
                            <div className="group flex h-11 w-full items-center rounded-xl border border-slate-200/90 bg-white/95 px-3.5 shadow-xs transition-all focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/25">
                              <KeyRound className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-focus-within:text-primary mr-3" />
                              <input
                                id="emailOtp"
                                type="text"
                                value={emailOtp}
                                onChange={(event) =>
                                  setEmailOtp(event.target.value.trim())
                                }
                                placeholder="请输入邮箱收到的验证码"
                                className="flex-1 min-w-0 bg-transparent font-mono text-base md:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none border-none p-0"
                                maxLength={8}
                                tabIndex={isRegister ? 0 : -1}
                              />
                              <button
                                type="button"
                                onClick={handleSendRegisterOtp}
                                disabled={
                                  otpSending ||
                                  otpCountdown > 0 ||
                                  !email.trim() ||
                                  (cfRequiredForRegister && !turnstileVerified)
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
                        <div className="group flex h-11 w-full items-center rounded-xl border border-slate-200/90 bg-white/95 px-3.5 shadow-xs transition-all focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/25">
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
                              setIsPasswordFocused(true);
                              setIsTyping(true);
                            }}
                            onBlur={() => {
                              setIsPasswordFocused(false);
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
                              "text-xs leading-relaxed",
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
                        {/* 忘记密码移至密码右下角：使用双向平滑 Grid 高度折叠，避免登录<->注册切换时高度瞬跳 */}
                        <div
                          className={cn(
                            "grid transition-all duration-350 ease-[cubic-bezier(0.22,1,0.36,1)]",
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
                      </div>

                      {/* 密码下方的注册附加项：邀请码与用户协议 */}
                      <div
                        className={cn(
                          "grid transition-all duration-350 ease-[cubic-bezier(0.22,1,0.36,1)]",
                          isRegister
                            ? "grid-rows-[1fr] opacity-100 translate-y-0"
                            : "grid-rows-[0fr] opacity-0 -translate-y-1 pointer-events-none !mt-0"
                        )}
                      >
                        <div className="min-h-0 overflow-hidden">
                          <div className="space-y-4 pt-1 pb-1 px-1 -mx-1">
                          {/* 共享槽位：注册时若开启 Cloudflare Turnstile，先借用邀请码区域完成人机验证；验证通过后无缝过渡覆盖为「邀请码（选填）」输入框，零高度跳动 */}
                          <div className="relative min-h-[68px]">
                            {cfRequiredForRegister ? (
                              <div
                                aria-hidden={showInviteSlot}
                                className={cn(
                                  "transition-all duration-350 ease-[cubic-bezier(0.22,1,0.36,1)]",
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
                                    onVerify={(token) => void handleTurnstileVerify(token)}
                                    onExpire={() => setTurnstileVerified(false)}
                                  />
                                </div>
                              </div>
                            ) : null}

                            <div
                              aria-hidden={!showInviteSlot}
                              className={cn(
                                "space-y-1.5 transition-all duration-350 ease-[cubic-bezier(0.22,1,0.36,1)]",
                                showInviteSlot
                                  ? "relative translate-y-0 scale-100 opacity-100"
                                  : "pointer-events-none absolute inset-0 translate-y-1.5 scale-[0.985] opacity-0 blur-[1px]"
                              )}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <Label htmlFor="inviteCode">邀请码（选填）</Label>
                                {cfRequiredForRegister && turnstileVerified ? (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                                    <span>✓ 安全验证已通过</span>
                                    <button
                                      type="button"
                                      onClick={resetRegisterTurnstile}
                                      className="ml-0.5 text-emerald-600 underline hover:text-emerald-800"
                                    >
                                      重验
                                    </button>
                                  </span>
                                ) : null}
                              </div>
                              <div className="group flex h-11 w-full items-center rounded-xl border border-slate-200/90 bg-white/95 px-3.5 shadow-xs transition-all focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/25">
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
                          <div className="flex items-start gap-3 rounded-xl border border-orange-100 bg-orange-50/60 px-3 py-2.5">
                            <Checkbox
                              id="acceptedTerms"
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

                      {error ? (
                        <div
                          role="alert"
                          aria-live="polite"
                          className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-600"
                        >
                          {error}
                        </div>
                      ) : null}

                      {message ? (
                        <div
                          role="status"
                          aria-live="polite"
                          className="rounded-xl border border-green-200 bg-green-50 px-3.5 py-2.5 text-xs text-green-700"
                        >
                          {message}
                        </div>
                      ) : null}

                      <Button
                        ref={submitBtnRef}
                        type="submit"
                        className="h-11 w-full rounded-xl text-sm font-semibold"
                        disabled={loading}
                      >
                        {loading
                          ? "处理中..."
                          : isRegister
                          ? "注册"
                          : "登录"}
                      </Button>
                    </form>

                    {/* 谷歌登录紧跟在登录主按钮正下方 */}
                    <div className="mt-3">
                      <AlternateLoginMethods
                        mode={currentMode}
                        redirectTo={
                          redirectTo === "/" ? "/account" : redirectTo
                        }
                        inviteCode={inviteCode}
                        acceptedTerms={acceptedTerms}
                      />
                    </div>
                  </>
                )}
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
