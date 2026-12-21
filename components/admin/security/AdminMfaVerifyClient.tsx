"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, KeyRound, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getSafeInternalRedirect } from "@/lib/auth/redirect";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

type VerifyMode = "totp" | "recovery";

export default function AdminMfaVerifyClient() {
  const searchParams = useSearchParams();
  const nextPath = useMemo(() => {
    const candidate = getSafeInternalRedirect(searchParams?.get("next"), "/admin");
    return candidate === "/admin" || (candidate.startsWith("/admin/") && candidate !== "/admin/mfa-verify")
      ? candidate
      : "/admin";
  }, [searchParams]);

  const [mode, setMode] = useState<VerifyMode>("totp");
  const [initializing, setInitializing] = useState(true);
  const [factorId, setFactorId] = useState<string>("");
  const [totpCode, setTotpCode] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      try {
        const supabase = getSupabaseBrowserClient();
        const [{ data: aalData }, { data: factorsData }] = await Promise.all([
          supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
          supabase.auth.mfa.listFactors(),
        ]);

        if (!active) return;

        if (aalData?.currentLevel === "aal2") {
          window.location.replace(nextPath);
          return;
        }

        const verifiedTotp = (factorsData?.totp ?? []).find((f) => f.status === "verified");
        if (!verifiedTotp) {
          window.location.replace("/admin/security?setup=required");
          return;
        }

        setFactorId(verifiedTotp.id);
      } catch {
        if (active) setError("无法读取验证器信息，请刷新页面重试。");
      } finally {
        if (active) setInitializing(false);
      }
    }
    void bootstrap();
    return () => {
      active = false;
    };
  }, [nextPath]);

  const handleTotpSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!factorId || submitting) return;
    const cleanCode = totpCode.replace(/\s+/g, "");
    if (!/^\d{6}$/.test(cleanCode)) {
      setError("请输入验证器中的 6 位数字动态码。");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      const supabase = getSupabaseBrowserClient();
      const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
        factorId,
        code: cleanCode,
      });

      if (verifyError) {
        setError("动态码不正确或已过期，请重新输入。");
        setTotpCode("");
        return;
      }

      await supabase.auth.refreshSession().catch(() => undefined);
      toast.success("两步验证通过");
      window.location.replace(nextPath);
    } catch {
      setError("验证过程发生网络异常，请稍后重试。");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecoverySubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const trimmed = recoveryCode.trim();
    if (!trimmed) {
      setError("请输入一组 12 位一次性应急恢复码。");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      const res = await fetch("/api/admin/mfa/recovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recoveryCode: trimmed }),
      });

      const payload = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        nextUrl?: string;
      } | null;

      if (!res.ok || !payload?.ok) {
        setError(payload?.error || "恢复码校验失败，请检查输入或稍后重试。");
        return;
      }

      const supabase = getSupabaseBrowserClient();
      const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession();
      const target = payload.nextUrl || "/admin/security?setup=required";

      toast.success("原 TOTP 验证器已解绑，旧恢复码已全部作废，请立即重新绑定新验证器。");

      if (refreshError || !refreshed?.session) {
        // Supabase revokes active sessions when a verified MFA factor is deleted;
        // redirect through login directly back into mandatory TOTP re-enrollment.
        window.location.replace(`/login?redirect=${encodeURIComponent(target)}`);
        return;
      }

      window.location.replace(target);
    } catch {
      setError("提交恢复码时发生网络异常，请稍后重试。");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-white">
            {mode === "totp" ? <ShieldCheck className="h-5 w-5" /> : <KeyRound className="h-5 w-5" />}
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-950">
              {mode === "totp" ? "管理员两步验证（2FA）" : "应急恢复码解绑"}
            </h1>
            <p className="text-xs text-slate-500">Jianlian 独立管理后台安全门禁</p>
          </div>
        </div>

        {error ? (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs leading-5 text-red-700"
          >
            {error}
          </div>
        ) : null}

        {initializing ? (
          <div className="py-10 text-center text-sm text-slate-500">正在检查验证器状态...</div>
        ) : mode === "totp" ? (
          <form onSubmit={handleTotpSubmit} className="mt-5 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="admin-mfa-totp-input">6 位 TOTP 动态验证码</Label>
              <Input
                id="admin-mfa-totp-input"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                maxLength={8}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder="请输入 6 位数字验证码"
                className="font-mono text-lg tracking-[0.25em]"
                required
              />
            </div>

            <Button type="submit" className="w-full" disabled={submitting || !factorId}>
              {submitting ? "正在核验..." : "验证并进入管理后台"}
            </Button>

            <div className="border-t border-slate-100 pt-3 text-center">
              <button
                type="button"
                className="text-xs font-medium text-slate-600 underline underline-offset-4 hover:text-slate-950"
                onClick={() => {
                  setError("");
                  setMode("recovery");
                }}
              >
                验证器设备丢失？使用一次性应急恢复码解绑并重绑
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleRecoverySubmit} className="mt-5 space-y-4">
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                使用恢复码<strong>不会跳过 2FA</strong>：提交成功后会立即卸载当前丢失的 TOTP 验证器、作废其余所有旧恢复码、发送安全告警，并强制跳转重新绑定新验证器。
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="admin-mfa-recovery-input">一次性应急恢复码</Label>
              <Input
                id="admin-mfa-recovery-input"
                autoFocus
                value={recoveryCode}
                onChange={(e) => setRecoveryCode(e.target.value)}
                placeholder="例如：ABCD-EFGH-JKLM"
                className="font-mono text-sm uppercase tracking-wider"
                required
              />
            </div>

            <Button type="submit" variant="destructive" className="w-full" disabled={submitting}>
              {submitting ? "正在核验并解绑..." : "消耗恢复码并解绑旧验证器"}
            </Button>

            <div className="border-t border-slate-100 pt-3 text-center">
              <button
                type="button"
                className="text-xs font-medium text-slate-600 underline underline-offset-4 hover:text-slate-950"
                onClick={() => {
                  setError("");
                  setMode("totp");
                }}
              >
                返回使用 6 位 TOTP 动态码验证
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
