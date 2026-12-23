"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Eye, EyeOff, KeyRound, Loader2, LockKeyhole, Mail } from "lucide-react";
import { toast } from "sonner";

import TurnstileWidget from "@/components/security/TurnstileWidget";
import StorefrontLocaleToggle from "@/components/i18n/StorefrontLocaleToggle";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  PASSWORD_POLICY_DESCRIPTION,
  isEmailFormatValid,
  validateAuthPassword,
} from "@/lib/auth/password-policy";
import { cn } from "@/lib/utils";

const GENERIC_SENT_MESSAGE = "如果该邮箱已注册，6 位重置验证码已发送至您的邮箱，请注意查收。";

export default function ForgotPasswordPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [step, setStep] = useState<"request" | "reset">("request");
  const [sendingCode, setSendingCode] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [cooldown, setCooldown] = useState(0);

  const [turnstileSiteKey, setTurnstileSiteKey] = useState("");
  const [turnstileEnabled, setTurnstileEnabled] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);

  const sendLockRef = useRef(false);
  const resetLockRef = useRef(false);

  const cfRequired = turnstileEnabled && Boolean(turnstileSiteKey);
  const turnstileReady = !cfRequired || Boolean(turnstileToken);
  const livePasswordError = newPassword.length > 0 ? validateAuthPassword(newPassword) : "";

  const setError = (message: string) => {
    setErrorMessage(message);
    if (message.trim()) {
      toast.error(message);
    }
  };

  useEffect(() => {
    let active = true;
    fetch("/api/auth/turnstile", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: { turnstileEnabled?: boolean; turnstileSiteKey?: string } | null) => {
        if (!active) return;
        if (payload?.turnstileEnabled && payload.turnstileSiteKey) {
          setTurnstileEnabled(true);
          setTurnstileSiteKey(String(payload.turnstileSiteKey));
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  function resetTurnstile() {
    setTurnstileToken("");
    setTurnstileResetSignal((value) => value + 1);
  }

  async function handleSendCode(event?: FormEvent<HTMLFormElement>) {
    if (event) event.preventDefault();
    if (sendingCode || sendLockRef.current || cooldown > 0) return;

    setErrorMessage("");
    setStatusMessage("");

    const normalizedEmail = email.trim().toLowerCase();
    if (!isEmailFormatValid(normalizedEmail)) {
      setError("请输入正确的邮箱地址。");
      return;
    }

    if (cfRequired && !turnstileToken) {
      setError("请先完成下方安全验证后再获取验证码。");
      return;
    }

    sendLockRef.current = true;
    setSendingCode(true);
    try {
      const response = await fetch("/api/auth/forgot-password/send-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: normalizedEmail,
          turnstileToken: cfRequired ? turnstileToken : undefined,
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        message?: string;
        cooldownSeconds?: number;
        waitSeconds?: number;
      } | null;

      // Turnstile token is single-use; clear and refresh widget after every send attempt.
      if (cfRequired) {
        resetTurnstile();
      }

      if (!response.ok || !payload?.ok) {
        if (typeof payload?.waitSeconds === "number" && payload.waitSeconds > 0) {
          setCooldown(payload.waitSeconds);
        }
        setError(payload?.error || "发送验证码失败，请稍后重试。");
        return;
      }

      setEmail(normalizedEmail);
      setStep("reset");
      setCooldown(typeof payload.cooldownSeconds === "number" ? payload.cooldownSeconds : 60);
      setStatusMessage(payload.message || GENERIC_SENT_MESSAGE);
      toast.success("如果该邮箱已注册，验证码已发送至邮箱，请查收。");
    } catch {
      if (cfRequired) {
        resetTurnstile();
      }
      setError("网络异常，验证码发送失败，请稍后重试。");
    } finally {
      sendLockRef.current = false;
      setSendingCode(false);
    }
  }

  async function handleResetSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (resetting || resetLockRef.current) return;

    setErrorMessage("");
    const normalizedEmail = email.trim().toLowerCase();
    if (!isEmailFormatValid(normalizedEmail)) {
      setError("邮箱格式无效，请返回重新输入。");
      return;
    }

    const normalizedCode = code.trim();
    if (!/^\d{6}$/.test(normalizedCode)) {
      setError("请输入邮箱收到的 6 位数字验证码。");
      return;
    }

    const passwordError = validateAuthPassword(newPassword);
    if (passwordError) {
      setError(passwordError);
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("两次输入的新密码必须一致。");
      return;
    }

    resetLockRef.current = true;
    setResetting(true);
    try {
      const response = await fetch("/api/auth/forgot-password/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: normalizedEmail,
          code: normalizedCode,
          newPassword,
          confirmPassword,
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        message?: string;
      } | null;

      if (!response.ok || !payload?.ok) {
        setError(payload?.error || "重置密码失败，请核对验证码后重试。");
        return;
      }

      setNewPassword("");
      setConfirmPassword("");
      setCode("");
      toast.success(payload.message || "密码已重置，请使用新密码登录。");
      router.replace("/login");
    } catch {
      setError("网络异常，重置密码失败，请稍后重试。");
    } finally {
      resetLockRef.current = false;
      setResetting(false);
    }
  }

  return (
    <main
      data-storefront-ui="true"
      className="relative flex min-h-screen items-center justify-center overflow-hidden bg-gradient-to-br from-[#FBF6EF] via-[#F7EFE4] to-[#F3E6D6] px-4 py-10"
    >
      <div className="pointer-events-none absolute -top-28 right-10 h-80 w-80 rounded-full bg-[#F2914B]/18 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 left-8 h-72 w-72 rounded-full bg-amber-300/15 blur-3xl" />
      <div className="relative z-10 w-full max-w-md">
        <div className="mb-4 flex items-center justify-between gap-2">
          <Button variant="ghost" className="rounded-full text-[#5A4638] hover:bg-white/70 hover:text-[#1F1711]" asChild>
            <Link href="/login">
              <ArrowLeft className="mr-2 h-4 w-4" />
              返回登录
            </Link>
          </Button>
          <StorefrontLocaleToggle variant="auth" />
        </div>
        <Card className="rounded-[28px] border border-white/85 bg-[#FDFBF7]/90 shadow-[0_28px_72px_-24px_rgba(36,24,14,0.22),inset_0_1px_0_rgba(255,255,255,0.96)] backdrop-blur-2xl">
          <CardHeader>
            <h1 className="text-2xl font-semibold leading-none tracking-tight">找回密码</h1>
            <p className="text-sm text-muted-foreground">
              {step === "request"
                ? "输入注册邮箱并获取 6 位验证码，支持跨设备直接重置登录密码。为保护账号安全，页面不会透露邮箱是否存在。"
                : "请输入邮箱收到的 6 位数字验证码并设置新密码，重置后旧登录会话将自动失效。"}
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            {step === "request" ? (
              <form onSubmit={handleSendCode} className="space-y-4">
                <div>
                  <Label htmlFor="email">注册邮箱</Label>
                  <div className="relative mt-2">
                    <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="email"
                      type="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder="请输入注册邮箱"
                      className="pl-9"
                      autoComplete="email"
                      required
                    />
                  </div>
                </div>

                {cfRequired ? (
                  <div className="rounded-xl border border-orange-200/80 bg-orange-50/40 px-3 py-2">
                    <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-slate-600">
                      <span>安全验证</span>
                      <span className={turnstileToken ? "text-emerald-600" : "text-slate-400"}>
                        {turnstileToken ? "✓ 已通过，可发送验证码" : "每次发送前需完成验证"}
                      </span>
                    </div>
                    <TurnstileWidget
                      siteKey={turnstileSiteKey}
                      resetSignal={turnstileResetSignal}
                      onVerify={(token) => {
                        setTurnstileToken(token);
                        setErrorMessage("");
                      }}
                      onExpire={() => setTurnstileToken("")}
                    />
                  </div>
                ) : null}

                {errorMessage ? (
                  <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-600">
                    {errorMessage}
                  </div>
                ) : null}

                <Button
                  type="submit"
                  className="w-full"
                  disabled={sendingCode || cooldown > 0 || !turnstileReady}
                >
                  {sendingCode ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  {sendingCode
                    ? "发送中..."
                    : cooldown > 0
                      ? `${cooldown}s 后可重新发送`
                      : "发送 6 位重置验证码"}
                </Button>
              </form>
            ) : (
              <form onSubmit={handleResetSubmit} className="space-y-4">
                {statusMessage ? (
                  <div
                    role="status"
                    aria-live="polite"
                    className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs leading-5 text-emerald-800"
                  >
                    <p>{statusMessage}</p>
                    <p className="mt-1 font-medium text-emerald-700">当前邮箱：{email}</p>
                  </div>
                ) : null}

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="reset-code">6 位邮箱验证码</Label>
                    <button
                      type="button"
                      onClick={() => {
                        setStep("request");
                        setCode("");
                        setErrorMessage("");
                        if (cfRequired) resetTurnstile();
                      }}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      更换邮箱 / 重新获取
                    </button>
                  </div>
                  <div className="relative mt-2">
                    <KeyRound className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="reset-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      value={code}
                      onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="请输入 6 位数字验证码"
                      className="pl-9 font-mono tracking-widest"
                      required
                    />
                  </div>
                </div>

                <div>
                  <Label htmlFor="new-password">新密码</Label>
                  <div className="relative mt-2">
                    <LockKeyhole className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="new-password"
                      type={showPassword ? "text" : "password"}
                      value={newPassword}
                      onChange={(event) => setNewPassword(event.target.value)}
                      placeholder="请设置 8–72 位新密码"
                      className="pl-9 pr-11"
                      autoComplete="new-password"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((value) => !value)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                      aria-label={showPassword ? "隐藏密码" : "显示密码"}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <p
                    className={cn(
                      "mt-1.5 text-xs leading-relaxed",
                      livePasswordError ? "font-medium text-red-600" : "text-slate-500"
                    )}
                  >
                    {livePasswordError || PASSWORD_POLICY_DESCRIPTION}
                  </p>
                </div>

                <div>
                  <Label htmlFor="confirm-password">确认新密码</Label>
                  <div className="relative mt-2">
                    <LockKeyhole className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="confirm-password"
                      type={showPassword ? "text" : "password"}
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      placeholder="请再次输入新密码"
                      className="pl-9 pr-11"
                      autoComplete="new-password"
                      required
                    />
                  </div>
                </div>

                {errorMessage ? (
                  <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-600">
                    {errorMessage}
                  </div>
                ) : null}

                <Button type="submit" className="w-full" disabled={resetting}>
                  {resetting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  {resetting ? "正在重置密码..." : "确认重置密码"}
                </Button>

                <div className="text-center text-xs text-slate-500">
                  {cooldown > 0 ? (
                    <span>{cooldown} 秒后可返回重新获取验证码</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setStep("request");
                        setErrorMessage("");
                        if (cfRequired) resetTurnstile();
                      }}
                      className="font-medium text-primary hover:underline"
                    >
                      没收到验证码？重新发送
                    </button>
                  )}
                </div>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
