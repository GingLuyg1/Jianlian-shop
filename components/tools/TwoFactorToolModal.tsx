"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { QRCodeCanvas } from "qrcode.react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  KeyRound,
  Lock,
  Plus,
  QrCode,
  RefreshCw,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";

import {
  buildStandardOtpAuthUri,
  generateTwoFaCode,
  parseTwoFaInput,
  type GeneratedTwoFaCode,
  type ParsedTwoFaEntry,
  type TwoFaAlgorithm,
  type TwoFaMode,
  type TwoFaOverrideOptions,
} from "@/lib/tools/twofa-engine";
import { cn } from "@/lib/utils";
import styles from "@/components/checkout/LiquidGlassCheckoutModal.module.css";

async function copyTextSafe(value: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = value;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

const SAMPLE_DEMO_INPUT = [
  "otpauth://totp/Jianlian:demo@jianlian.shop?secret=JBSWY3DPEHPK3PXP&issuer=Jianlian&algorithm=SHA1&digits=6&period=30",
  "user@gmail.com----DemoPass123----aux@mail.com----MZXW6YTBOI4GC3TE",
].join("\n");

const SOURCE_KIND_LABELS: Record<ParsedTwoFaEntry["sourceKind"], string> = {
  otpauth: "otpauth:// 链接",
  "google-migration": "Google 导出迁移",
  base32: "Base32 密钥",
  extracted: "发货文本智能提取",
};

function CountdownRing({
  remainingSeconds,
  progress,
}: {
  remainingSeconds: number;
  progress: number;
}) {
  const radius = 17;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - Math.min(1, Math.max(0, progress)));
  const urgent = remainingSeconds <= 5;

  return (
    <div
      className="relative flex h-11 w-11 shrink-0 items-center justify-center"
      title={`当前验证码剩余 ${remainingSeconds} 秒`}
    >
      <svg className="h-11 w-11 -rotate-90" viewBox="0 0 42 42" aria-hidden="true">
        <circle
          cx="21"
          cy="21"
          r={radius}
          fill="none"
          stroke={urgent ? "rgba(239, 68, 68, 0.16)" : "rgba(234, 88, 12, 0.16)"}
          strokeWidth="3.5"
        />
        <circle
          cx="21"
          cy="21"
          r={radius}
          fill="none"
          stroke={urgent ? "#ef4444" : "#ea580c"}
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{ transition: "stroke-dashoffset 220ms linear, stroke 180ms ease" }}
        />
      </svg>
      <span
        className={cn(
          "absolute font-mono text-xs font-extrabold tabular-nums",
          urgent ? "text-red-600" : "text-primary"
        )}
      >
        {remainingSeconds}s
      </span>
    </div>
  );
}

export interface TwoFactorToolModalProps {
  open: boolean;
  onClose: () => void;
}

export default function TwoFactorToolModal({ open, onClose }: TwoFactorToolModalProps) {
  const [mounted, setMounted] = useState(false);
  const [closing, setClosing] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [rawInput, setRawInput] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [modeOverride, setModeOverride] = useState<TwoFaMode | "auto">("auto");
  const [algorithmOverride, setAlgorithmOverride] = useState<TwoFaAlgorithm | "auto">("auto");
  const [digitsOverride, setDigitsOverride] = useState<number | "auto">("auto");
  const [periodOverride, setPeriodOverride] = useState<number | "auto">("auto");
  const [hotpCounters, setHotpCounters] = useState<Record<string, number>>({});
  const [codesById, setCodesById] = useState<Record<string, GeneratedTwoFaCode>>({});
  const [copiedId, setCopiedId] = useState<string>("");
  const [qrOpenId, setQrOpenId] = useState<string>("");
  const [tickNow, setTickNow] = useState<number>(() => Date.now());

  const closeTimerRef = useRef<number | null>(null);
  const shareTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setMounted(true);
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) {
      setClosing(false);
      setShareCopied(false);
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusTimer = window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 180);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  const requestClose = useCallback(() => {
    if (!open || closing) return;
    setClosing(true);
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setClosing(false);
      onClose();
    }, 155);
  }, [closing, onClose, open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        requestClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, requestClose]);

  const handleShareTool = useCallback(async () => {
    if (typeof window === "undefined") return;
    try {
      const url = new URL("/tools", window.location.origin);
      url.searchParams.set("tool", "2fa");
      const ok = await copyTextSafe(url.toString());
      if (ok) {
        setShareCopied(true);
        if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
        shareTimerRef.current = window.setTimeout(() => {
          shareTimerRef.current = null;
          setShareCopied(false);
        }, 2200);
        toast.success("已复制 2FA 工具分享链接，打开即可直达解码弹窗");
      } else {
        toast.error("复制失败，请手动复制浏览器地址栏链接");
      }
    } catch {
      toast.error("生成分享链接失败，请稍后重试");
    }
  }, []);

  const parsed = useMemo(() => parseTwoFaInput(rawInput), [rawInput]);

  const overrides = useMemo<TwoFaOverrideOptions>(
    () => ({
      mode: modeOverride,
      algorithm: algorithmOverride,
      digits: digitsOverride,
      period: periodOverride,
    }),
    [algorithmOverride, digitsOverride, modeOverride, periodOverride]
  );

  // Real-time ticker only while modal is open and has at least one parsed entry
  useEffect(() => {
    if (!open || parsed.entries.length === 0) return;
    setTickNow(Date.now());
    const timer = window.setInterval(() => {
      setTickNow(Date.now());
    }, 250);
    return () => window.clearInterval(timer);
  }, [open, parsed.entries.length]);

  // Compute codes locally using Web Crypto
  useEffect(() => {
    if (!open) return;
    if (parsed.entries.length === 0) {
      setCodesById({});
      return;
    }
    let cancelled = false;
    void Promise.all(
      parsed.entries.map(async (entry) => {
        const result = await generateTwoFaCode(entry, tickNow, overrides, hotpCounters[entry.id]);
        return [entry.id, result] as const;
      })
    )
      .then((pairs) => {
        if (cancelled) return;
        setCodesById(Object.fromEntries(pairs));
      })
      .catch(() => {
        // Ignore transient compute errors
      });
    return () => {
      cancelled = true;
    };
  }, [hotpCounters, open, overrides, parsed.entries, tickNow]);

  const handlePasteFromClipboard = async () => {
    try {
      if (!navigator.clipboard?.readText) {
        toast.error("当前浏览器不支持一键读取剪贴板，请直接按 Ctrl+V 粘贴");
        return;
      }
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        toast.info("剪贴板当前为空");
        return;
      }
      setRawInput(text);
      toast.success("已粘贴剪贴板内容并自动解码");
    } catch {
      toast.error("浏览器未授予剪贴板读取权限，请直接按 Ctrl+V 粘贴");
    }
  };

  const handleCopyCode = async (id: string, code: string, label: string) => {
    const ok = await copyTextSafe(code);
    if (!ok) {
      toast.error("复制失败，请手动选中验证码");
      return;
    }
    setCopiedId(id);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      copyTimerRef.current = null;
      setCopiedId("");
    }, 1800);
    toast.success(`已复制验证码 ${code}（${label}）`);
  };

  const resetOverrides = () => {
    setModeOverride("auto");
    setAlgorithmOverride("auto");
    setDigitsOverride("auto");
    setPeriodOverride("auto");
  };

  const hasActiveOverrides =
    modeOverride !== "auto" ||
    algorithmOverride !== "auto" ||
    digitsOverride !== "auto" ||
    periodOverride !== "auto";

  if (!mounted || !open) return null;

  return createPortal(
    <div
      data-testid="liquid-glass-2fa-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          requestClose();
        }
      }}
      className={cn(styles.backdrop, closing && styles.backdropClosing)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="2FA 验证码在线解码工具"
        data-testid="liquid-glass-2fa-modal-shell"
        className={cn(styles.shell, closing && styles.shellClosing)}
        style={{ width: "min(1260px, calc(100vw - 48px))", height: "min(88dvh, 820px)" }}
      >
        <div className={styles.dragHandle} aria-hidden="true" />

        {/* 顶栏：左侧工具标识 + 右上角严格「分享工具」与「X」两个按钮（复用商品详情液态玻璃按钮样式） */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-orange-200/55 bg-white/45 px-5 py-3.5 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#df7334] to-[#ea580c] text-white shadow-sm shadow-orange-600/20">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-base font-bold tracking-tight text-slate-950 sm:text-lg">
                  2FA 验证码在线解码
                </h2>
                <span className="hidden items-center gap-1 rounded-full border border-emerald-200/90 bg-emerald-50/90 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 sm:inline-flex">
                  <Lock className="h-3 w-3" />
                  纯浏览器本地计算 · 密钥绝不上传
                </span>
              </div>
              <p className="mt-0.5 truncate text-xs text-slate-500">
                支持 Base32 密钥、otpauth:// 链接、Google Authenticator 迁移码、Steam 5 位令牌及整行发货文本自动提取
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void handleShareTool()}
              aria-label="分享工具"
              data-testid="tool-2fa-share-btn"
              className={styles.shareActionBtn}
            >
              {shareCopied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  <span>已复制链接</span>
                </>
              ) : (
                <>
                  <Share2 className="h-3.5 w-3.5" />
                  <span>分享工具</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={requestClose}
              aria-label="关闭弹窗"
              data-testid="tool-2fa-close-btn"
              className={styles.closeCircle}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 主体内容区：左栏输入与参数配置 | 右栏 78% 液态玻璃实时解码面板 */}
        <div className={cn(styles.body, "grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]")}>
          {/* 左栏：2FA 密钥输入 + 智能识别说明 + 高级参数覆盖 */}
          <div className="flex min-h-0 flex-col gap-3.5 overflow-y-auto pr-0.5 sidebar-scroll">
            <div className="flex flex-1 flex-col rounded-2xl border border-white/85 bg-white/70 p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_12px_28px_-18px_rgba(15,23,42,0.14)]">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="twofa-secret-input"
                  className="flex items-center gap-1.5 text-sm font-bold text-slate-900"
                >
                  <KeyRound className="h-4 w-4 text-primary" />
                  粘贴 2FA 密钥或链接
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handlePasteFromClipboard()}
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-orange-200/80 bg-orange-50/80 px-2.5 text-xs font-semibold text-primary transition hover:bg-orange-100"
                  >
                    <ClipboardPaste className="h-3.5 w-3.5" />
                    一键粘贴
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRawInput(SAMPLE_DEMO_INPUT);
                      toast.info("已填入示例密钥，右侧已实时解码");
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 transition hover:border-orange-200 hover:text-primary"
                  >
                    <Sparkles className="h-3 w-3" />
                    示例
                  </button>
                  {rawInput ? (
                    <button
                      type="button"
                      onClick={() => {
                        setRawInput("");
                        setQrOpenId("");
                        setHotpCounters({});
                      }}
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-3 w-3" />
                      清空
                    </button>
                  ) : null}
                </div>
              </div>

              <textarea
                id="twofa-secret-input"
                ref={textareaRef}
                data-testid="tool-2fa-input"
                value={rawInput}
                onChange={(e) => setRawInput(e.target.value)}
                spellCheck={false}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                placeholder={
                  "直接粘贴任意 2FA 内容即可自动解码（支持多行批量）：\n• 纯密钥：JBSW Y3DP EHPK 3PXP\n• 标准链接：otpauth://totp/...\n• Google 导出迁移码：otpauth-migration://offline?data=...\n• 发货整行：email@gmail.com----pass----aux----JBSWY3DPEHPK3PXP"
                }
                className="min-h-[168px] flex-1 resize-none rounded-xl border border-orange-200/80 bg-white/90 px-3.5 py-3 font-mono text-[13px] leading-6 text-slate-800 placeholder:font-sans placeholder:text-xs placeholder:leading-6 placeholder:text-slate-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              />

              {/* 支持格式提示徽章 */}
              <div className="mt-3 flex flex-wrap gap-1.5">
                {[
                  "TOTP (RFC 6238)",
                  "HOTP (RFC 4226)",
                  "SHA-1 / 256 / 512",
                  "6 / 7 / 8 位",
                  "Google 迁移导出",
                  "Steam 5 位令牌",
                  "发货行自动提取",
                ].map((tag) => (
                  <span
                    key={tag}
                    className="rounded-md border border-orange-100/90 bg-orange-50/55 px-2 py-0.5 text-[11px] font-medium text-slate-600"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>

            {/* 可折叠高级参数覆盖区 */}
            <div className="rounded-2xl border border-white/85 bg-white/65 shadow-[inset_0_1px_0_rgba(255,255,255,0.92)]">
              <button
                type="button"
                onClick={() => setAdvancedOpen((prev) => !prev)}
                className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-xs font-semibold text-slate-700 transition hover:text-primary"
              >
                <span className="inline-flex items-center gap-1.5">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-primary" />
                  高级解码参数（默认自动识别，特殊平台可手动覆盖）
                  {hasActiveOverrides ? (
                    <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-primary">
                      已自定义
                    </span>
                  ) : null}
                </span>
                {advancedOpen ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
              </button>

              {advancedOpen ? (
                <div className="grid grid-cols-2 gap-3 border-t border-orange-100/80 px-4 py-3.5 sm:grid-cols-4">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-slate-500">协议模式</span>
                    <select
                      value={modeOverride}
                      onChange={(e) => setModeOverride(e.target.value as TwoFaMode | "auto")}
                      className="h-8 w-full rounded-lg border border-orange-200/80 bg-white px-2 text-xs font-medium text-slate-800 focus:border-primary focus:outline-none"
                    >
                      <option value="auto">自动识别</option>
                      <option value="totp">TOTP（时间）</option>
                      <option value="hotp">HOTP（计数）</option>
                      <option value="steam">Steam（5位）</option>
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-slate-500">哈希算法</span>
                    <select
                      value={algorithmOverride}
                      onChange={(e) => setAlgorithmOverride(e.target.value as TwoFaAlgorithm | "auto")}
                      className="h-8 w-full rounded-lg border border-orange-200/80 bg-white px-2 text-xs font-medium text-slate-800 focus:border-primary focus:outline-none"
                    >
                      <option value="auto">自动（SHA1）</option>
                      <option value="SHA1">SHA-1</option>
                      <option value="SHA256">SHA-256</option>
                      <option value="SHA512">SHA-512</option>
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-slate-500">验证码位数</span>
                    <select
                      value={String(digitsOverride)}
                      onChange={(e) =>
                        setDigitsOverride(e.target.value === "auto" ? "auto" : Number(e.target.value))
                      }
                      className="h-8 w-full rounded-lg border border-orange-200/80 bg-white px-2 text-xs font-medium text-slate-800 focus:border-primary focus:outline-none"
                    >
                      <option value="auto">自动（6位）</option>
                      <option value="6">6 位</option>
                      <option value="7">7 位</option>
                      <option value="8">8 位</option>
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-slate-500">刷新周期</span>
                    <select
                      value={String(periodOverride)}
                      onChange={(e) =>
                        setPeriodOverride(e.target.value === "auto" ? "auto" : Number(e.target.value))
                      }
                      className="h-8 w-full rounded-lg border border-orange-200/80 bg-white px-2 text-xs font-medium text-slate-800 focus:border-primary focus:outline-none"
                    >
                      <option value="auto">自动（30秒）</option>
                      <option value="15">15 秒</option>
                      <option value="30">30 秒</option>
                      <option value="60">60 秒</option>
                    </select>
                  </label>

                  {hasActiveOverrides ? (
                    <div className="col-span-2 flex justify-end sm:col-span-4">
                      <button
                        type="button"
                        onClick={resetOverrides}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                      >
                        <RefreshCw className="h-3 w-3" />
                        恢复全部自动识别
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            {/* 隐私与时钟提醒 */}
            <div className="rounded-2xl border border-orange-200/70 bg-gradient-to-r from-[#fff6eb]/90 via-[#fffaf3]/90 to-[#fff2e2]/90 px-4 py-3 text-xs leading-5 text-slate-600">
              <div className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <div>
                  <span className="font-semibold text-slate-800">零上传隐私保护：</span>
                  所有 2FA 密钥解码均使用浏览器内置 Web Crypto API 在本地内存完成，绝不发送至任何服务器，也不写入本地缓存，刷新页面即清空。若验证码偶尔报错，请确认您的设备系统时间已开启自动校准。
                </div>
              </div>
            </div>
          </div>

          {/* 右栏：78% 液态玻璃实时解码面板（与详情页右侧购买框同源玻璃质感） */}
          <div
            data-testid="checkout-purchase-panel"
            className="flex min-h-0 flex-col overflow-hidden rounded-[22px] border border-white/85 p-4 sm:p-5"
          >
            <div className="mb-3 flex shrink-0 items-center justify-between gap-2 border-b border-orange-100/80 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-950">实时解码结果</h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {parsed.entries.length > 0
                    ? `已成功识别 ${parsed.entries.length} 个 2FA 密钥，点击验证码即可一键复制`
                    : "在左侧粘贴任意 2FA 密钥后，此处实时生成动态验证码"}
                </p>
              </div>
              {parsed.entries.length > 0 ? (
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                  实时运行中
                </span>
              ) : null}
            </div>

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-0.5 sidebar-scroll">
              {parsed.warnings.length > 0 ? (
                <div className="rounded-xl border border-amber-200/90 bg-amber-50/85 px-3.5 py-2.5 text-xs leading-5 text-amber-800">
                  {parsed.warnings.map((warn, i) => (
                    <div key={i}>{warn}</div>
                  ))}
                </div>
              ) : null}

              {parsed.entries.length === 0 ? (
                <div className="flex h-full min-h-[280px] flex-col items-center justify-center rounded-2xl border border-dashed border-orange-200/90 bg-white/55 px-6 py-8 text-center">
                  <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-100 to-amber-50 text-primary shadow-inner ring-1 ring-orange-200/70">
                    <ShieldCheck className="h-7 w-7" />
                  </span>
                  <h4 className="mt-4 text-base font-bold text-slate-900">粘贴 2FA 即可秒出验证码</h4>
                  <p className="mt-1.5 max-w-sm text-xs leading-5 text-slate-500">
                    买完账号后直接把完整发货行粘贴到左侧，或粘贴 Base32 密钥 / Google 验证器迁移码，系统会自动识别并实时倒计时刷新。
                  </p>
                  <div className="mt-5 grid w-full max-w-md grid-cols-3 gap-2 text-left">
                    {[
                      { step: "01", title: "粘贴密钥", desc: "支持整行发货文本" },
                      { step: "02", title: "自动解码", desc: "全协议本地计算" },
                      { step: "03", title: "一键复制", desc: "预览下一周期码" },
                    ].map((s) => (
                      <div key={s.step} className="rounded-xl border border-orange-100 bg-white/85 p-2.5">
                        <span className="font-mono text-[11px] font-extrabold text-primary">{s.step}</span>
                        <div className="mt-0.5 text-xs font-bold text-slate-900">{s.title}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500">{s.desc}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                parsed.entries.map((entry) => {
                  const generated = codesById[entry.id];
                  const effectiveMode: TwoFaMode =
                    overrides.mode && overrides.mode !== "auto" ? overrides.mode : entry.mode;
                  const effectiveAlg: TwoFaAlgorithm =
                    overrides.algorithm && overrides.algorithm !== "auto" ? overrides.algorithm : entry.algorithm;
                  const effectiveDigits =
                    effectiveMode === "steam"
                      ? 5
                      : overrides.digits && overrides.digits !== "auto"
                        ? overrides.digits
                        : entry.digits;
                  const isCopied = copiedId === entry.id;
                  const isQrOpen = qrOpenId === entry.id;
                  const standardUri = isQrOpen ? buildStandardOtpAuthUri(entry, overrides) : "";

                  return (
                    <div
                      key={entry.id}
                      data-testid="tool-2fa-result-card"
                      className="rounded-2xl border border-orange-200/80 bg-white/92 p-4 shadow-[0_12px_28px_-20px_rgba(186,96,38,0.28)] transition hover:border-primary/45"
                    >
                      {/* 顶部标签行 */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {entry.issuer ? (
                              <span className="rounded-md bg-orange-100/85 px-2 py-0.5 text-[11px] font-bold text-primary">
                                {entry.issuer}
                              </span>
                            ) : null}
                            <span className="truncate text-sm font-bold text-slate-900">{entry.label}</span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                            <span>{SOURCE_KIND_LABELS[entry.sourceKind]}</span>
                            <span>·</span>
                            <span className="font-mono">
                              {effectiveMode.toUpperCase()} / {effectiveAlg} / {effectiveDigits}位
                            </span>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setQrOpenId((curr) => (curr === entry.id ? "" : entry.id))}
                            className={cn(
                              "inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-xs font-medium transition",
                              isQrOpen
                                ? "border-primary/40 bg-orange-50 text-primary"
                                : "border-slate-200 bg-white text-slate-600 hover:border-orange-200 hover:text-primary"
                            )}
                            title="生成二维码导入手机验证器"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                            <span>扫码导入</span>
                          </button>
                          <button
                            type="button"
                            disabled={!generated}
                            onClick={() =>
                              generated && void handleCopyCode(entry.id, generated.code, entry.label)
                            }
                            className="inline-flex h-7 items-center gap-1 rounded-lg bg-gradient-to-r from-[#df7334] to-[#ea580c] px-2.5 text-xs font-semibold text-white shadow-2xs transition hover:brightness-105 disabled:opacity-50"
                          >
                            {isCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                            <span>{isCopied ? "已复制" : "复制"}</span>
                          </button>
                        </div>
                      </div>

                      {/* 核心验证码 + 环形倒计时 */}
                      <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-orange-100/90 bg-gradient-to-r from-[#fffaf4] to-white px-4 py-3">
                        <button
                          type="button"
                          disabled={!generated}
                          onClick={() =>
                            generated && void handleCopyCode(entry.id, generated.code, entry.label)
                          }
                          data-testid="tool-2fa-code-value"
                          className="group min-w-0 flex-1 text-left focus:outline-none"
                          title="点击一键复制验证码"
                        >
                          <div className="font-mono text-3xl font-extrabold tracking-[0.14em] tabular-nums text-slate-950 transition-colors group-hover:text-primary sm:text-4xl">
                            {generated ? generated.formattedCode : "------"}
                          </div>
                          {generated?.formattedNextCode ? (
                            <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
                              <span>下一周期预览：</span>
                              <span className="font-mono font-semibold tracking-wider text-slate-700">
                                {generated.formattedNextCode}
                              </span>
                            </div>
                          ) : effectiveMode === "hotp" && generated ? (
                            <div className="mt-1 text-xs text-slate-500">
                              当前计数 Counter：<span className="font-mono font-semibold text-slate-800">{generated.counter}</span>
                            </div>
                          ) : null}
                        </button>

                        {effectiveMode === "hotp" ? (
                          <button
                            type="button"
                            onClick={() =>
                              setHotpCounters((prev) => ({
                                ...prev,
                                [entry.id]: (prev[entry.id] ?? entry.counter) + 1,
                              }))
                            }
                            className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border border-orange-200 bg-orange-50 px-3 text-xs font-semibold text-primary transition hover:bg-orange-100"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            下一个 (+1)
                          </button>
                        ) : generated?.remainingSeconds !== undefined ? (
                          <CountdownRing
                            remainingSeconds={generated.remainingSeconds}
                            progress={generated.progress ?? 1}
                          />
                        ) : null}
                      </div>

                      {/* 可展开：生成标准 otpauth:// 二维码供手机 Google Authenticator 扫码 */}
                      {isQrOpen && standardUri ? (
                        <div className="mt-3 flex flex-wrap items-center gap-4 rounded-xl border border-dashed border-orange-200 bg-[#fffaf4]/80 p-3.5">
                          <div className="rounded-xl bg-white p-2 shadow-2xs ring-1 ring-orange-100">
                            <QRCodeCanvas value={standardUri} size={116} level="M" includeMargin={false} />
                          </div>
                          <div className="min-w-0 flex-1 space-y-1.5 text-xs text-slate-600">
                            <div className="font-bold text-slate-900">手机验证器扫码备份</div>
                            <p className="leading-5">
                              使用 Google Authenticator、Microsoft Authenticator、2FAS 或 iOS 自带密码扫描此二维码，即可永久保存到手机离线使用。
                            </p>
                            <div className="truncate rounded-md bg-white/90 px-2 py-1 font-mono text-[11px] text-slate-500 ring-1 ring-orange-100">
                              密钥：{entry.secret}
                            </div>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
