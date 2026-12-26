"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import StorefrontLocaleToggle from "@/components/i18n/StorefrontLocaleToggle";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import {
  PASSWORD_POLICY_DESCRIPTION,
  getSafeAuthErrorMessage,
  validateAuthPassword,
} from "@/lib/auth/password-policy";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [invalidReason, setInvalidReason] = useState("重置链接已失效或已过期，请使用邮箱 6 位验证码重新重置密码。");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [, setErrorState] = useState("");
  const setError = (message: string) => {
    setErrorState(message);
    if (message.trim()) {
      toast.error(message);
    }
  };
  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  const livePasswordError = password.length > 0 ? validateAuthPassword(password) : "";

  useEffect(() => {
    let active = true;
    const supabase = getSupabaseBrowserClient();

    const applyRecoverySession = (session: { user?: Parameters<typeof isGuestAuthUser>[0] } | null) => {
      if (!active) return;
      if (!session?.user) {
        setReady(false);
        setInvalid(true);
        setInvalidReason("重置链接已失效或已过期，请使用邮箱 6 位验证码重新重置密码。");
        return;
      }
      if (isGuestAuthUser(session.user)) {
        setReady(false);
        setInvalid(true);
        setInvalidReason("游客临时账号不支持重置密码，请先注册正式账号。");
        return;
      }
      setReady(true);
      setInvalid(false);
    };

    const hasRecoveryCallbackProof = (() => {
      if (typeof window === "undefined") return false;
      const hash = window.location.hash || "";
      const search = window.location.search || "";
      const hasTypeRecovery =
        /(?:^|[#?&])type=recovery(?:&|$)/i.test(hash) || /(?:^|[?&])type=recovery(?:&|$)/i.test(search);
      const hasTokenProof =
        /(?:^|[#?&])access_token=[^&]+/i.test(hash) ||
        /(?:^|[?&])(?:code|token_hash)=[^&]+/i.test(search);
      return hasTypeRecovery && hasTokenProof;
    })();

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === "PASSWORD_RECOVERY") {
        applyRecoverySession(session);
      } else if (event === "SIGNED_OUT") {
        setReady(false);
        setInvalid(true);
      }
    });

    if (hasRecoveryCallbackProof) {
      supabase.auth
        .getSession()
        .then(({ data }) => {
          if (!active) return;
          applyRecoverySession(data.session);
        })
        .catch(() => {
          if (!active) return;
          setReady(false);
          setInvalid(true);
        });
    } else {
      setReady(false);
      setInvalid(true);
      setInvalidReason("为保障账号安全，已登录用户请前往「安全中心」验证原密码修改密码，或前往「忘记密码」通过邮箱 6 位验证码重置。");
    }

    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || submitLockRef.current) return;

    setError("");
    const passwordError = validateAuthPassword(password);
    if (passwordError) {
      setError(passwordError);
      return;
    }
    if (password !== confirmPassword) {
      setError("两次新密码必须一致。");
      return;
    }

    submitLockRef.current = true;
    setSubmitting(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const { data: currentUserData } = await supabase.auth.getUser();
      if (!currentUserData.user || isGuestAuthUser(currentUserData.user)) {
        setReady(false);
        setInvalid(true);
        setError("当前会话不支持重置密码，请前往忘记密码页面通过邮箱验证码重置。");
        return;
      }

      const { error: updateError } = await supabase.auth.updateUser({
        password,
      });
      if (updateError) {
        setPassword("");
        setConfirmPassword("");
        setError(getSafeAuthErrorMessage(updateError, "重置链接已失效或密码更新失败，请使用邮箱验证码重新重置。"));
        return;
      }

      toast.success("密码已重置，请重新登录。");
      setPassword("");
      setConfirmPassword("");
      await supabase.auth.signOut({ scope: "global" }).catch(() => undefined);
      router.replace("/login");
    } catch {
      setError("网络异常，密码重置失败，请稍后重试。");
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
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
        <div className="mb-4 flex items-center justify-end">
          <StorefrontLocaleToggle variant="auth" />
        </div>
        <Card className="rounded-[28px] border border-white/85 bg-[#FDFBF7]/90 shadow-[0_28px_72px_-24px_rgba(36,24,14,0.22),inset_0_1px_0_rgba(255,255,255,0.96)] backdrop-blur-2xl">
          <CardHeader>
            <CardTitle>重置密码</CardTitle>
            <p className="text-sm text-muted-foreground">设置新的登录密码后，请重新登录。</p>
          </CardHeader>
          <CardContent>
            {!ready && !invalid ? (
              <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
            ) : invalid ? (
              <div className="space-y-4">
                <div
                  role="alert"
                  aria-live="polite"
                  className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800"
                >
                  {invalidReason}
                </div>
                <Button asChild className="w-full">
                  <Link href="/forgot-password">前往邮箱验证码重置密码</Link>
                </Button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <PasswordInput
                  id="password"
                  label="新密码"
                  placeholder="请设置 8–72 字节密码"
                  value={password}
                  visible={showPassword}
                  onChange={setPassword}
                  onToggle={() => setShowPassword((value) => !value)}
                />
                <p
                  className={cn(
                    "text-xs leading-relaxed",
                    livePasswordError ? "font-medium text-red-600" : "text-slate-500"
                  )}
                >
                  {livePasswordError || PASSWORD_POLICY_DESCRIPTION}
                </p>
                <PasswordInput
                  id="confirmPassword"
                  label="确认新密码"
                  placeholder="请再次输入新密码"
                  value={confirmPassword}
                  visible={showPassword}
                  onChange={setConfirmPassword}
                  onToggle={() => setShowPassword((value) => !value)}
                />
                <Button type="submit" className="w-full" disabled={submitting}>
                  {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  {submitting ? "保存中..." : "设置新密码"}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}

function PasswordInput({
  id,
  label,
  placeholder,
  onChange,
  onToggle,
  value,
  visible,
}: {
  id: string;
  label: string;
  placeholder?: string;
  onChange: (value: string) => void;
  onToggle: () => void;
  value: string;
  visible: boolean;
}) {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <div className="relative mt-2">
        <Input
          id={id}
          type={visible ? "text" : "password"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          className="pr-11"
          autoComplete="new-password"
          required
        />
        <button
          type="button"
          onClick={onToggle}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
          aria-label={visible ? "隐藏密码" : "显示密码"}
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}
