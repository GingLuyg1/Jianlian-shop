"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Code2,
  Copy,
  KeyRound,
  Lock,
  MessageSquareText,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from "lucide-react";

type TgCodeStatus = "loading" | "ready" | "waiting" | "error" | "revoked" | "rate_limited";

type TgCodeResponse = {
  ok?: boolean;
  status?: string;
  phone?: string | null;
  code?: string | null;
  two_fa?: string | null;
  message?: string | null;
  checked_at?: string | null;
  cached?: boolean;
  cooldown_remaining_ms?: number;
};

function CopyButton({
  value,
  label = "复制",
  copiedLabel = "已复制",
  className = "",
}: {
  value: string;
  label?: string;
  copiedLabel?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = value;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all active:scale-[0.98] ${
        copied
          ? "border-emerald-300 bg-emerald-50 text-emerald-700"
          : "border-amber-200/80 bg-white/90 text-amber-800 hover:bg-amber-50 hover:border-amber-300"
      } ${className}`}
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? copiedLabel : label}
    </button>
  );
}

export function TgCodeClient({ token }: { token: string }) {
  const [status, setStatus] = useState<TgCodeStatus>("loading");
  const [phone, setPhone] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [twoFa, setTwoFa] = useState<string | null>(null);
  const [message, setMessage] = useState<string>("正在安全连接接码通道...");
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [cached, setCached] = useState(false);
  const [loading, setLoading] = useState(false);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [autoPoll, setAutoPoll] = useState(true);
  const [showApiPanel, setShowApiPanel] = useState(false);
  const [showGuide, setShowGuide] = useState(true);

  const inFlightRef = useRef(false);
  const cooldownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const publicBaseUrl = useMemo(() => {
    if (typeof window !== "undefined") {
      return `${window.location.origin}/tg-code/${token}`;
    }
    return `https://www.jianlian.shop/tg-code/${token}`;
  }, [token]);

  const startCooldown = useCallback((ms: number) => {
    const secs = Math.max(0, Math.ceil(ms / 1000));
    if (cooldownTimerRef.current) {
      clearInterval(cooldownTimerRef.current);
      cooldownTimerRef.current = null;
    }
    if (secs <= 0) {
      setCooldownSec(0);
      return;
    }
    setCooldownSec(secs);
    const deadline = Date.now() + ms;
    cooldownTimerRef.current = setInterval(() => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setCooldownSec(left);
      if (left <= 0 && cooldownTimerRef.current) {
        clearInterval(cooldownTimerRef.current);
        cooldownTimerRef.current = null;
      }
    }, 250);
  }, []);

  const fetchCode = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setLoading(true);
    try {
      const res = await fetch(`/tg-code/${encodeURIComponent(token)}?format=json`, {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => null)) as TgCodeResponse | null;

      if (!data) {
        setStatus("error");
        setMessage("接码服务返回了无法识别的响应，请稍后重试。");
        return;
      }

      if (data.phone) setPhone(data.phone);
      if (data.two_fa) setTwoFa(data.two_fa);
      if (data.checked_at) setCheckedAt(data.checked_at);
      setCached(Boolean(data.cached));

      if (typeof data.cooldown_remaining_ms === "number" && data.cooldown_remaining_ms > 0) {
        startCooldown(data.cooldown_remaining_ms);
      }

      if (res.status === 410 || data.status === "revoked") {
        setStatus("revoked");
        setCode(null);
        setAutoPoll(false);
        setMessage(data.message || "该订单已退款或取消，此接码链接已作废。");
        return;
      }

      if (res.status === 429 || data.status === "rate_limited") {
        setStatus("rate_limited");
        setMessage(data.message || "刷新过于频繁，请稍候片刻再试。");
        startCooldown(3000);
        return;
      }

      if (data.status === "ready" && data.code) {
        setStatus("ready");
        setCode(data.code);
        setAutoPoll(false); // Stop auto-poll once code arrives
        setMessage(data.message || "已成功获取最新登录验证码");
        return;
      }

      if (data.status === "waiting") {
        setStatus("waiting");
        setCode(null);
        setMessage(data.message || "暂未收到新验证码，请先在 Telegram 发起登录后等待自动刷新。");
        return;
      }

      setStatus("error");
      setCode(null);
      setMessage(data.message || "暂未获取到验证码，请稍后重试或联系在线客服。");
    } catch {
      setStatus("error");
      setMessage("网络请求失败，请检查网络连接后点击重试。");
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }, [token, startCooldown]);

  useEffect(() => {
    void fetchCode();
    return () => {
      if (cooldownTimerRef.current) clearInterval(cooldownTimerRef.current);
    };
  }, [fetchCode]);

  useEffect(() => {
    if (!autoPoll || status === "ready" || status === "revoked" || status === "error") {
      return;
    }
    const id = setInterval(() => {
      if (cooldownSec <= 0 && !inFlightRef.current) {
        void fetchCode();
      }
    }, 5000);
    return () => clearInterval(id);
  }, [autoPoll, status, cooldownSec, fetchCode]);

  const statusConfig = useMemo(() => {
    switch (status) {
      case "ready":
        return {
          wrap: "border-emerald-200/90 bg-emerald-50/90 text-emerald-800",
          dot: "bg-emerald-500",
          label: "已获取验证码",
          pulse: false,
        };
      case "waiting":
        return {
          wrap: "border-amber-200/90 bg-amber-50/90 text-amber-800",
          dot: "bg-amber-500",
          label: "等待验证码到达",
          pulse: true,
        };
      case "revoked":
        return {
          wrap: "border-rose-200/90 bg-rose-50/90 text-rose-700",
          dot: "bg-rose-500",
          label: "链接已作废",
          pulse: false,
        };
      case "rate_limited":
        return {
          wrap: "border-sky-200/90 bg-sky-50/90 text-sky-800",
          dot: "bg-sky-500",
          label: "冷却保护中",
          pulse: false,
        };
      case "error":
        return {
          wrap: "border-rose-200/80 bg-rose-50/80 text-rose-700",
          dot: "bg-rose-500",
          label: "暂未就绪",
          pulse: false,
        };
      default:
        return {
          wrap: "border-stone-200/90 bg-white/80 text-stone-700",
          dot: "bg-amber-500",
          label: "正在连接通道",
          pulse: true,
        };
    }
  }, [status]);

  const checkedAtText = useMemo(() => {
    if (!checkedAt) return "尚未查询";
    const d = new Date(checkedAt);
    if (Number.isNaN(d.getTime())) return "刚刚";
    return d.toLocaleTimeString("zh-CN", { hour12: false });
  }, [checkedAt]);

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#FBF7F2] text-slate-900">
      {/* Warm ambient backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            "radial-gradient(circle at 12% 8%, rgba(245, 198, 138, 0.34), transparent 42%), radial-gradient(circle at 88% 12%, rgba(251, 219, 178, 0.28), transparent 38%), radial-gradient(circle at 50% 95%, rgba(236, 206, 170, 0.25), transparent 45%)",
        }}
      />

      <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 py-8 sm:px-6 sm:py-12">
        {/* Top brand bar */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2.5 group">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-md shadow-amber-500/20">
              <MessageSquareText className="h-5 w-5" />
            </div>
            <div>
              <div className="text-base font-bold tracking-tight text-slate-900 group-hover:text-amber-700 transition-colors">
                Jianlian · Telegram 安全接码工作台
              </div>
              <div className="text-[11px] font-medium text-stone-500">
                官方白标加密中转 · 无广告纯净取码
              </div>
            </div>
          </Link>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/80 bg-white/85 px-3 py-1 text-[11px] font-semibold text-emerald-700 shadow-sm backdrop-blur">
            <ShieldCheck className="h-3.5 w-3.5" />
            加密中转 · 仅限当前订单
          </span>
        </header>

        {/* Main glass workbench card */}
        <section className="rounded-3xl border border-amber-200/60 bg-[#FFFDF9]/92 p-5 sm:p-7 shadow-[0_24px_60px_-24px_rgba(120,76,28,0.2)] backdrop-blur-xl space-y-5">
          {/* Status banner */}
          <div
            className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-2xl border px-4 py-3 ${statusConfig.wrap}`}
          >
            <div className="flex items-center gap-2.5">
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                {statusConfig.pulse && (
                  <span
                    className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${statusConfig.dot}`}
                  />
                )}
                <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${statusConfig.dot}`} />
              </span>
              <span className="text-xs font-bold">{statusConfig.label}</span>
              {cached && (
                <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-medium text-stone-600 border border-stone-200/70">
                  2.5s 冷却缓存
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] opacity-80">
              <Clock className="h-3.5 w-3.5" />
              最后检测：{checkedAtText}
            </div>
          </div>

          {/* Friendly message */}
          <p className="text-sm text-stone-600 leading-relaxed px-1">{message}</p>

          {/* Code Hero Highlight */}
          <div
            className={`relative overflow-hidden rounded-2xl border p-5 sm:p-6 transition-all ${
              status === "ready" && code
                ? "border-emerald-200 bg-gradient-to-br from-emerald-50/80 via-white to-amber-50/50 shadow-inner"
                : status === "revoked"
                  ? "border-rose-200/70 bg-rose-50/40"
                  : "border-amber-200/70 bg-gradient-to-br from-[#FFF9F1] to-white"
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500">
                <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                Telegram 登录验证码
              </span>
              {code && <CopyButton value={code} label="复制验证码" />}
            </div>

            {status === "ready" && code ? (
              <div className="flex items-center justify-center py-2">
                <div className="font-mono text-4xl sm:text-5xl font-extrabold tracking-[0.28em] text-slate-900 select-all pl-[0.28em]">
                  {code}
                </div>
              </div>
            ) : status === "revoked" ? (
              <div className="flex flex-col items-center justify-center gap-2 py-4 text-rose-600">
                <ShieldAlert className="h-8 w-8 opacity-80" />
                <div className="text-sm font-semibold">订单已退款或取消，此凭证已永久失效</div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center gap-2 py-4 text-stone-400">
                <div className="font-mono text-3xl sm:text-4xl font-bold tracking-[0.3em] pl-[0.3em]">
                  •••••
                </div>
                <div className="text-xs text-stone-500">
                  {status === "waiting"
                    ? "收到新短信验证码后将在此处超大号高亮显示"
                    : "点击下方「立即刷新取码」重新检测"}
                </div>
              </div>
            )}
          </div>

          {/* Phone & 2FA Cards */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-stone-200/80 bg-white/90 p-4 shadow-sm space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500">
                  <Smartphone className="h-3.5 w-3.5 text-amber-600" />
                  登录手机号
                </span>
                {phone && <CopyButton value={phone} />}
              </div>
              <div className="font-mono text-base font-bold text-slate-900 break-all">
                {phone || "待获取"}
              </div>
            </div>

            <div className="rounded-2xl border border-stone-200/80 bg-white/90 p-4 shadow-sm space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500">
                  <KeyRound className="h-3.5 w-3.5 text-amber-600" />
                  两步验证密码（2FA）
                </span>
                {twoFa && <CopyButton value={twoFa} />}
              </div>
              <div className="font-mono text-base font-bold text-slate-900 break-all">
                {twoFa || (
                  <span className="font-sans text-xs font-medium text-stone-400">
                    暂未返回（若账号未设 2FA 可留空）
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Controls */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => void fetchCode()}
              disabled={loading || cooldownSec > 0 || status === "revoked"}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 px-5 py-3 text-sm font-bold text-white shadow-md shadow-amber-500/25 transition-all hover:from-amber-600 hover:to-orange-600 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              {loading
                ? "正在查询最新验证码..."
                : cooldownSec > 0
                  ? `冷却中 (${cooldownSec}s)`
                  : "立即刷新取码"}
            </button>

            <button
              type="button"
              onClick={() => setAutoPoll((v) => !v)}
              disabled={status === "revoked"}
              className={`inline-flex items-center justify-center gap-2 rounded-2xl border px-4 py-3 text-xs font-semibold transition-all disabled:opacity-50 ${
                autoPoll && status !== "revoked" && status !== "ready"
                  ? "border-amber-300 bg-amber-50 text-amber-800"
                  : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  autoPoll && status !== "revoked" && status !== "ready"
                    ? "bg-amber-500 animate-pulse"
                    : "bg-stone-300"
                }`}
              />
              {autoPoll ? "自动每 5 秒轮询：开启" : "自动轮询：已暂停"}
            </button>
          </div>
        </section>

        {/* Collapsible 3-step login guide */}
        <section className="rounded-2xl border border-amber-200/50 bg-[#FFFDF9]/88 shadow-sm overflow-hidden">
          <button
            type="button"
            onClick={() => setShowGuide((v) => !v)}
            className="flex w-full items-center justify-between px-5 py-3.5 text-left text-sm font-bold text-slate-800 hover:bg-amber-50/40 transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <Lock className="h-4 w-4 text-amber-600" />
              3 步快速登录指引
            </span>
            {showGuide ? (
              <ChevronUp className="h-4 w-4 text-stone-400" />
            ) : (
              <ChevronDown className="h-4 w-4 text-stone-400" />
            )}
          </button>
          {showGuide && (
            <div className="border-t border-amber-100/80 px-5 py-4 grid gap-3 sm:grid-cols-3 text-xs text-stone-600">
              <div className="rounded-xl bg-amber-50/50 p-3 border border-amber-100">
                <div className="font-bold text-amber-800 mb-1">第 1 步 · 输入手机号</div>
                复制上方「登录手机号」，填入 Telegram 客户端发起登录请求。
              </div>
              <div className="rounded-xl bg-amber-50/50 p-3 border border-amber-100">
                <div className="font-bold text-amber-800 mb-1">第 2 步 · 获取验证码</div>
                保持本页开启（默认每 5 秒自动刷新），或点击「立即刷新取码」复制验证码。
              </div>
              <div className="rounded-xl bg-amber-50/50 p-3 border border-amber-100">
                <div className="font-bold text-amber-800 mb-1">第 3 步 · 输入 2FA 密码</div>
                如页面显示「两步验证密码」，在 Telegram 提示时粘贴即可完成登录。
              </div>
            </div>
          )}
        </section>

        {/* Collapsible Script / API panel */}
        <section className="rounded-2xl border border-stone-200/70 bg-[#FFFDF9]/85 shadow-sm overflow-hidden">
          <button
            type="button"
            onClick={() => setShowApiPanel((v) => !v)}
            className="flex w-full items-center justify-between px-5 py-3.5 text-left text-sm font-bold text-slate-800 hover:bg-stone-50/60 transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <Code2 className="h-4 w-4 text-slate-600" />
              脚本 / API 调用示例（免鉴权）
            </span>
            {showApiPanel ? (
              <ChevronUp className="h-4 w-4 text-stone-400" />
            ) : (
              <ChevronDown className="h-4 w-4 text-stone-400" />
            )}
          </button>
          {showApiPanel && (
            <div className="border-t border-stone-100 px-5 py-4 space-y-3 text-xs">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-stone-500">
                  <span>纯文本直取验证码（适合批量脚本：已出码返回数字，等待返回 WAITING）</span>
                  <CopyButton value={`curl -s "${publicBaseUrl}?format=text"`} label="复制命令" />
                </div>
                <pre className="overflow-x-auto rounded-xl bg-slate-900 px-3.5 py-2.5 font-mono text-[11px] text-amber-200">
                  {`curl -s "${publicBaseUrl}?format=text"`}
                </pre>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-stone-500">
                  <span>标准 JSON 模式（含手机号、验证码、2FA 与状态）</span>
                  <CopyButton value={`curl -s "${publicBaseUrl}?format=json"`} label="复制命令" />
                </div>
                <pre className="overflow-x-auto rounded-xl bg-slate-900 px-3.5 py-2.5 font-mono text-[11px] text-emerald-200">
                  {`curl -s "${publicBaseUrl}?format=json"`}
                </pre>
              </div>
            </div>
          )}
        </section>

        {/* Footer */}
        <footer className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-stone-400">
          <span>© 2026 Jianlian Shop · 白标安全接码网关</span>
          <div className="flex items-center gap-3">
            <Link href="/orders" className="hover:text-amber-700 transition-colors">
              订单查询
            </Link>
            <Link href="/support" className="hover:text-amber-700 transition-colors">
              联系客服
            </Link>
          </div>
        </footer>
      </div>
    </main>
  );
}
