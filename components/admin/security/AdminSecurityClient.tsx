"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  ShieldAlert,
  Smartphone,
} from "lucide-react";

import AdminPageShell from "@/components/admin/AdminPageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

type MfaFactorSummary = {
  id: string;
  friendlyName: string;
  factorType: string;
  status: string;
  createdAt: string;
};

type MfaStatusPayload = {
  require2fa: boolean;
  currentLevel: "aal1" | "aal2" | null;
  nextLevel: "aal1" | "aal2" | null;
  hasVerifiedTotp: boolean;
  factors: MfaFactorSummary[];
  adminEmail: string | null;
  recoveryCodes: {
    tableReady: boolean;
    remaining: number;
    total: number;
    lastGeneratedAt: string | null;
  };
};

type PendingEnrollState = {
  factorId: string;
  uri: string;
  secret: string;
};

export default function AdminSecurityClient() {
  const searchParams = useSearchParams();
  const setupRequired = searchParams?.get("setup") === "required";

  const [status, setStatus] = useState<MfaStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [enrolling, setEnrolling] = useState(false);
  const [pendingEnroll, setPendingEnroll] = useState<PendingEnrollState | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [verifyingEnroll, setVerifyingEnroll] = useState(false);

  const [generatingCodes, setGeneratingCodes] = useState(false);
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [oneTimeCodes, setOneTimeCodes] = useState<string[] | null>(null);
  const [codesSavedAck, setCodesSavedAck] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/mfa/status", { cache: "no-store" });
      const payload = (await res.json().catch(() => null)) as
        | (MfaStatusPayload & { error?: string; code?: string })
        | null;
      if (!res.ok || !payload) {
        if (res.status === 403 && payload?.code === "MFA_REQUIRED") {
          window.location.replace("/admin/mfa-verify?next=%2Fadmin%2Fsecurity");
          return;
        }
        setError(payload?.error || "无法读取管理员 2FA 状态");
        return;
      }
      setStatus(payload);
    } catch {
      setError("网络异常，无法读取管理员 2FA 状态");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const generateRecoveryCodes = useCallback(async () => {
    setGeneratingCodes(true);
    setError("");
    try {
      const res = await fetch("/api/admin/mfa/recovery-codes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const payload = (await res.json().catch(() => null)) as {
        ok?: boolean;
        codes?: string[];
        error?: string;
        code?: string;
      } | null;

      if (!res.ok || !payload?.ok || !Array.isArray(payload.codes)) {
        setError(payload?.error || "生成恢复码失败，请确认已完成 AAL2 验证");
        return false;
      }

      setOneTimeCodes(payload.codes);
      setCodesSavedAck(false);
      setConfirmRegenerate(false);
      toast.success("已生成 8 组全新一次性恢复码，请立即离线保存");
      await loadStatus();
      return true;
    } catch {
      setError("生成恢复码时发生网络异常");
      return false;
    } finally {
      setGeneratingCodes(false);
    }
  }, [loadStatus]);

  const handleStartEnroll = async () => {
    setEnrolling(true);
    setError("");
    try {
      const supabase = getSupabaseBrowserClient();
      const { data: existingFactors } = await supabase.auth.mfa.listFactors();
      const unverifiedTotps = (existingFactors?.all ?? []).filter(
        (f) => f.factor_type === "totp" && f.status === "unverified"
      );
      for (const factor of unverifiedTotps) {
        await supabase.auth.mfa.unenroll({ factorId: factor.id }).catch(() => undefined);
      }

      const { data, error: enrollError } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "Jianlian Admin TOTP",
        issuer: "Jianlian Admin",
      });

      if (enrollError || !data?.id || !data.totp?.uri || !data.totp?.secret) {
        setError(enrollError?.message || "启动 TOTP 绑定失败，请稍后重试");
        return;
      }

      setPendingEnroll({
        factorId: data.id,
        uri: data.totp.uri,
        secret: data.totp.secret,
      });
      setTotpCode("");
    } catch {
      setError("启动 TOTP 绑定时发生异常");
    } finally {
      setEnrolling(false);
    }
  };

  const handleVerifyEnroll = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!pendingEnroll) return;
    const cleanCode = totpCode.replace(/\s+/g, "");
    if (!/^\d{6}$/.test(cleanCode)) {
      setError("请输入验证器 App 中显示的 6 位数字动态码");
      return;
    }

    setVerifyingEnroll(true);
    setError("");
    try {
      const supabase = getSupabaseBrowserClient();
      const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
        factorId: pendingEnroll.factorId,
        code: cleanCode,
      });

      if (verifyError) {
        setError("动态码校验失败，请确认设备时间同步后重新输入 6 位验证码");
        return;
      }

      await supabase.auth.refreshSession().catch(() => undefined);
      setPendingEnroll(null);
      setTotpCode("");
      toast.success("TOTP 两步验证绑定成功，正在签发 8 组一次性恢复码...");
      await generateRecoveryCodes();
    } catch {
      setError("验证动态码时发生网络异常");
    } finally {
      setVerifyingEnroll(false);
    }
  };

  const handleCopyText = async (text: string, successMsg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(successMsg);
    } catch {
      toast.error("复制失败，请手动选中复制");
    }
  };

  const handleDownloadRecoveryCodes = () => {
    if (!oneTimeCodes || oneTimeCodes.length === 0) return;
    const content = [
      "Jianlian Admin 一次性应急恢复码（请离线妥善保管，切勿上传网盘或聊天工具）",
      `管理员账号: ${status?.adminEmail || "admin"}`,
      `生成时间: ${new Date().toISOString()}`,
      "说明: 每组恢复码仅可使用一次，用于丢失验证器设备时解绑 TOTP 并强制重绑。",
      "",
      ...oneTimeCodes.map((code, idx) => `${idx + 1}. ${code}`),
      "",
    ].join("\n");
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `jianlian-admin-recovery-codes-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setCodesSavedAck(true);
    toast.success("恢复码文件已下载");
  };

  const isAal2 = status?.currentLevel === "aal2";
  const hasVerifiedTotp = Boolean(status?.hasVerifiedTotp);

  const innerContent = (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto pb-8">
      {setupRequired && !hasVerifiedTotp ? (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div className="text-sm leading-6">
            <div className="font-semibold">必须先完成管理员 TOTP 两步验证绑定</div>
            <p className="mt-1 text-amber-900">
              当前管理员账号尚未绑定验证器（或刚通过应急恢复码解绑）。请立即使用 Google Authenticator、1Password 或其他 TOTP
              验证器扫码绑定，并离线保存新签发的 8 组一次性恢复码后，方可进入其他后台页面。
            </p>
          </div>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </div>
      ) : null}

      {/* 状态总览卡片 */}
      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">TOTP 验证器状态</span>
            {hasVerifiedTotp ? (
              <ShieldCheck className="h-5 w-5 text-emerald-600" />
            ) : (
              <ShieldAlert className="h-5 w-5 text-amber-600" />
            )}
          </div>
          <div className="mt-2 text-lg font-semibold text-slate-900">
            {loading ? "读取中..." : hasVerifiedTotp ? "已绑定并启用" : "尚未绑定"}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            账号：{status?.adminEmail || "当前管理员"}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">当前会话认证级别</span>
            <Smartphone className="h-5 w-5 text-slate-500" />
          </div>
          <div className="mt-2 text-lg font-semibold text-slate-900">
            {loading
              ? "读取中..."
              : isAal2
                ? "AAL2（已通过两步验证）"
                : "AAL1（仅密码/基础会话）"}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            服务端强制策略：{status?.require2fa ? "已开启（ADMIN_REQUIRE_2FA=true）" : "过渡期未强制（ADMIN_REQUIRE_2FA=false）"}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">一次性应急恢复码</span>
            <KeyRound className="h-5 w-5 text-slate-500" />
          </div>
          <div className="mt-2 text-lg font-semibold text-slate-900">
            {loading
              ? "读取中..."
              : status?.recoveryCodes.tableReady
                ? `${status.recoveryCodes.remaining} / ${status.recoveryCodes.total} 组可用`
                : "待执行数据库迁移"}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            仅用于丢失设备时解绑旧验证器并强制重绑
          </p>
        </div>
      </div>

      {/* 一次性恢复码展示区（仅在刚生成时出现） */}
      {oneTimeCodes && oneTimeCodes.length > 0 ? (
        <div className="rounded-xl border-2 border-emerald-300 bg-emerald-50/70 p-6 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-base font-bold text-emerald-950">
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                请立即离线保存以下 8 组一次性应急恢复码
              </div>
              <p className="mt-1 text-xs leading-5 text-emerald-900">
                服务端仅保存 SHA-256 哈希，离开或刷新本页面后将<strong>永远无法再次查看明文</strong>。每组仅限单次使用，使用后其余旧码会同步作废。
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setCodesSavedAck(true);
                  void handleCopyText(oneTimeCodes.join("\n"), "已复制全部 8 组恢复码");
                }}
              >
                <Copy className="mr-1.5 h-3.5 w-3.5" />
                复制全部
              </Button>
              <Button type="button" size="sm" onClick={handleDownloadRecoveryCodes}>
                <Download className="mr-1.5 h-3.5 w-3.5" />
                下载 TXT
              </Button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {oneTimeCodes.map((code, idx) => (
              <div
                key={code}
                className="rounded-lg border border-emerald-200 bg-white px-3 py-2.5 text-center font-mono text-sm font-semibold tracking-wider text-slate-900"
              >
                <span className="mr-1.5 text-[11px] font-normal text-slate-400">{idx + 1}.</span>
                {code}
              </div>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-emerald-200 pt-4">
            <span className="text-xs text-emerald-900">
              {codesSavedAck ? "已确认保存，可安全返回后台继续工作。" : "请先点击「复制全部」或「下载 TXT」完成离线备份。"}
            </span>
            <Button
              type="button"
              onClick={() => {
                window.location.replace("/admin");
              }}
            >
              我已保存，进入管理后台
            </Button>
          </div>
        </div>
      ) : null}

      {/* TOTP 绑定区 */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">TOTP 动态口令验证器</h2>
            <p className="mt-1 text-xs text-slate-500">
              支持 Google Authenticator、Microsoft Authenticator、1Password、Bitwarden 等标准 TOTP 应用。
            </p>
          </div>
          {!hasVerifiedTotp && !pendingEnroll ? (
            <Button type="button" onClick={() => void handleStartEnroll()} disabled={enrolling || loading}>
              {enrolling ? "正在生成密钥..." : "开始绑定 TOTP 验证器"}
            </Button>
          ) : null}
        </div>

        {pendingEnroll ? (
          <div className="mt-5 grid gap-6 border-t border-slate-100 pt-5 md:grid-cols-[220px_minmax(0,1fr)]">
            <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="rounded-lg bg-white p-3 shadow-xs">
                <QRCodeSVG value={pendingEnroll.uri} size={168} level="M" />
              </div>
              <span className="mt-2 text-center text-xs text-slate-500">使用验证器 App 扫描二维码</span>
            </div>

            <div className="space-y-4">
              <div>
                <Label className="text-xs text-slate-500">若无法扫码，可手动输入 TOTP 密钥</Label>
                <div className="mt-1.5 flex items-center gap-2">
                  <code className="flex-1 break-all rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900">
                    {pendingEnroll.secret}
                  </code>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleCopyText(pendingEnroll.secret, "已复制手动密钥")}
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>

              <form onSubmit={handleVerifyEnroll} className="space-y-3">
                <div>
                  <Label htmlFor="totp-enroll-code">输入验证器生成的 6 位动态码以激活绑定</Label>
                  <Input
                    id="totp-enroll-code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={8}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    placeholder="例如：123456"
                    className="mt-1.5 max-w-xs font-mono text-base tracking-widest"
                    required
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={verifyingEnroll}>
                    {verifyingEnroll ? "正在核验并签发恢复码..." : "验证并完成绑定"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={verifyingEnroll}
                    onClick={() => {
                      setPendingEnroll(null);
                      setTotpCode("");
                    }}
                  >
                    取消
                  </Button>
                </div>
              </form>
            </div>
          </div>
        ) : hasVerifiedTotp ? (
          <div className="mt-4 space-y-2 border-t border-slate-100 pt-4">
            {status?.factors
              .filter((f) => f.status === "verified")
              .map((factor) => (
                <div
                  key={factor.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/40 px-4 py-3 text-sm"
                >
                  <div className="flex items-center gap-2.5">
                    <ShieldCheck className="h-4 w-4 text-emerald-600" />
                    <span className="font-medium text-slate-900">{factor.friendlyName}</span>
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">
                      已验证
                    </span>
                  </div>
                  <span className="text-xs text-slate-500">
                    绑定时间：{new Date(factor.createdAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}
                  </span>
                </div>
              ))}
          </div>
        ) : null}
      </div>

      {/* 恢复码管理区 */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">管理一次性应急恢复码</h2>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              恢复码仅用于在验证器设备遗失时解绑原 TOTP 并强制重新绑定，严禁用于绕过日常二次验证。重生成恢复码需要当前会话达到
              <code className="mx-1 rounded bg-slate-100 px-1 py-0.5 text-slate-700">aal2</code>
              级别。
            </p>
          </div>

          {hasVerifiedTotp ? (
            isAal2 ? (
              !confirmRegenerate ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setConfirmRegenerate(true)}
                  disabled={generatingCodes}
                >
                  <RefreshCw className="mr-1.5 h-4 w-4" />
                  重新生成 8 组恢复码
                </Button>
              ) : (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={() => void generateRecoveryCodes()}
                    disabled={generatingCodes}
                  >
                    {generatingCodes ? "生成中..." : "确认作废旧码并重生成"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setConfirmRegenerate(false)}
                    disabled={generatingCodes}
                  >
                    取消
                  </Button>
                </div>
              )
            ) : (
              <Button asChild variant="outline">
                <Link href="/admin/mfa-verify?next=%2Fadmin%2Fsecurity">
                  先完成 2FA 验证（升级至 AAL2）
                </Link>
              </Button>
            )
          ) : null}
        </div>
      </div>
    </div>
  );

  if (setupRequired && !hasVerifiedTotp) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-8">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-slate-950">管理员两步验证（2FA）初始化</h1>
          <p className="mt-1 text-sm text-slate-600">
            绑定 TOTP 验证器并保存 8 组一次性应急恢复码后，即可进入管理后台。
          </p>
        </div>
        {innerContent}
      </div>
    );
  }

  return (
    <AdminPageShell
      title="管理员安全与 2FA"
      description="配置管理员 TOTP 两步验证与一次性应急恢复码（严格基于 Supabase MFA AAL2）"
      actions={
        <Button type="button" variant="outline" size="sm" onClick={() => void loadStatus()} disabled={loading}>
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
          刷新状态
        </Button>
      }
    >
      {innerContent}
    </AdminPageShell>
  );
}
