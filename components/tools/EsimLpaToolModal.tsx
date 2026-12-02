"use client";

import { useMemo, useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { Check, ClipboardPaste, Copy, Download, QrCode, Smartphone, Trash2 } from "lucide-react";
import { toast } from "sonner";

import ToolGlassModalShell, { copyToolText } from "./ToolGlassModalShell";

type ParsedLpa = {
  valid: boolean;
  smdp: string;
  activationCode: string;
  oid: string;
  confirmationRequired: boolean;
  uri: string;
};

function parseLpaInput(raw: string): ParsedLpa {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, smdp: "", activationCode: "", oid: "", confirmationRequired: false, uri: "" };
  }
  const match = trimmed.match(/LPA:1\$([^\s$]+)\$([^\s$]*)(?:\$([^\s$]*))?(?:\$([^\s$]*))?/i);
  if (match) {
    const smdp = (match[1] ?? "").trim();
    const activationCode = (match[2] ?? "").trim();
    const oid = (match[3] ?? "").trim();
    const conf = (match[4] ?? "").trim();
    const parts = ["LPA:1", smdp, activationCode];
    if (oid || conf) parts.push(oid);
    if (conf) parts.push(conf);
    return {
      valid: Boolean(smdp && activationCode),
      smdp,
      activationCode,
      oid,
      confirmationRequired: conf === "1",
      uri: parts.join("$"),
    };
  }
  return { valid: false, smdp: "", activationCode: "", oid: "", confirmationRequired: false, uri: "" };
}

export default function EsimLpaToolModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [rawInput, setRawInput] = useState("");
  const [smdp, setSmdp] = useState("");
  const [activationCode, setActivationCode] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const qrWrapRef = useRef<HTMLDivElement | null>(null);

  const parsedFromRaw = useMemo(() => parseLpaInput(rawInput), [rawInput]);

  const effectiveSmdp = parsedFromRaw.valid ? parsedFromRaw.smdp : smdp.trim();
  const effectiveCode = parsedFromRaw.valid ? parsedFromRaw.activationCode : activationCode.trim();
  const effectiveUri = useMemo(() => {
    if (parsedFromRaw.valid) return parsedFromRaw.uri;
    if (effectiveSmdp && effectiveCode) {
      return `LPA:1$${effectiveSmdp}$${effectiveCode}`;
    }
    return "";
  }, [parsedFromRaw, effectiveSmdp, effectiveCode]);

  const handleRawChange = (value: string) => {
    setRawInput(value);
    const parsed = parseLpaInput(value);
    if (parsed.smdp || parsed.activationCode) {
      setSmdp(parsed.smdp);
      setActivationCode(parsed.activationCode);
    }
  };

  const handleFieldChange = (nextSmdp: string, nextCode: string) => {
    setSmdp(nextSmdp);
    setActivationCode(nextCode);
    const s = nextSmdp.trim();
    const c = nextCode.trim();
    setRawInput(s || c ? `LPA:1$${s}$${c}` : "");
  };

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        handleRawChange(text);
        toast.success("已粘贴并尝试解析 LPA 激活串");
      }
    } catch {
      toast.warning("请直接按 Ctrl+V 粘贴到输入框");
    }
  };

  const handleCopy = async (key: string, value: string, label: string) => {
    if (!value) return;
    const ok = await copyToolText(value);
    if (ok) {
      setCopiedKey(key);
      toast.success(`已复制${label}`);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1400);
    }
  };

  const handleDownloadPng = () => {
    const sourceCanvas = qrWrapRef.current?.querySelector("canvas");
    if (!sourceCanvas || !effectiveUri) return;
    const pad = 28;
    const out = document.createElement("canvas");
    out.width = sourceCanvas.width + pad * 2;
    out.height = sourceCanvas.height + pad * 2;
    const ctx = out.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(sourceCanvas, pad, pad);
    const link = document.createElement("a");
    link.download = `esim-qr-${effectiveCode.slice(0, 12) || "code"}.png`;
    link.href = out.toDataURL("image/png");
    link.click();
    toast.success("已下载高清 eSIM 安装二维码");
  };

  return (
    <ToolGlassModalShell
      open={open}
      onClose={onClose}
      title="eSIM / LPA 二维码生成与解析器"
      subtitle="粘贴 LPA:1$... 激活串或手动填写 SM-DP+ 与激活码，秒生 iOS / Android 扫码安装二维码"
      icon={<QrCode className="h-5 w-5" />}
      iconGradient="from-sky-500 to-blue-600"
      testId="tool-modal-esim-lpa"
    >
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* 左侧输入解析 */}
        <div className="space-y-3.5 lg:col-span-7">
          <div className="rounded-2xl border border-orange-100/90 bg-white/85 p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-800">
                方式一：粘贴完整 LPA 字符串或发货文本
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handlePaste}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:border-orange-300 hover:text-orange-700"
                >
                  <ClipboardPaste className="h-3 w-3" />
                  粘贴
                </button>
                {rawInput ? (
                  <button
                    type="button"
                    onClick={() => {
                      setRawInput("");
                      setSmdp("");
                      setActivationCode("");
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-500 hover:border-rose-300 hover:text-rose-600"
                  >
                    <Trash2 className="h-3 w-3" />
                    清空
                  </button>
                ) : null}
              </div>
            </div>
            <textarea
              rows={3}
              value={rawInput}
              onChange={(e) => handleRawChange(e.target.value)}
              placeholder="例如：LPA:1$rsp.truphone.com$QRF-SPEEDTEST-123456（支持整段发货文字，自动提取 LPA）"
              className="w-full rounded-xl border border-slate-200/90 bg-slate-50/80 px-3 py-2 font-mono text-xs text-slate-800 outline-none transition focus:border-orange-400 focus:bg-white"
            />
          </div>

          <div className="rounded-2xl border border-orange-100/90 bg-white/85 p-4 space-y-3">
            <div className="text-xs font-semibold text-slate-800">方式二：分栏查看 / 手动合成</div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-[11px] font-medium text-slate-500">SM-DP+ 服务器地址</label>
                {effectiveSmdp ? (
                  <button
                    type="button"
                    onClick={() => handleCopy("smdp", effectiveSmdp, "SM-DP+ 地址")}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-orange-600 hover:underline"
                  >
                    {copiedKey === "smdp" ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    复制
                  </button>
                ) : null}
              </div>
              <input
                type="text"
                value={smdp}
                onChange={(e) => handleFieldChange(e.target.value, activationCode)}
                placeholder="例如：rsp.truphone.com"
                className="h-9 w-full rounded-xl border border-slate-200/90 bg-slate-50/80 px-3 font-mono text-xs text-slate-800 outline-none focus:border-orange-400 focus:bg-white"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-[11px] font-medium text-slate-500">激活码 (Activation Code / Matching ID)</label>
                {effectiveCode ? (
                  <button
                    type="button"
                    onClick={() => handleCopy("code", effectiveCode, "激活码")}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-orange-600 hover:underline"
                  >
                    {copiedKey === "code" ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    复制
                  </button>
                ) : null}
              </div>
              <input
                type="text"
                value={activationCode}
                onChange={(e) => handleFieldChange(smdp, e.target.value)}
                placeholder="例如：QRF-SPEEDTEST-123456"
                className="h-9 w-full rounded-xl border border-slate-200/90 bg-slate-50/80 px-3 font-mono text-xs text-slate-800 outline-none focus:border-orange-400 focus:bg-white"
              />
            </div>
          </div>

          <div className="rounded-xl border border-sky-200/80 bg-sky-50/70 px-3.5 py-2.5 text-xs leading-5 text-sky-900">
            <div className="flex items-center gap-1.5 font-semibold">
              <Smartphone className="h-3.5 w-3.5" />
              iPhone / Android 扫码安装指引
            </div>
            <p className="mt-1 text-[11px] text-sky-800/90">
              iPhone：设置 → 蜂窝网络 → 添加 eSIM → 使用二维码（支持 iOS 17+ 长按下载的二维码图片直接识别）；若手动输入，直接分别复制上方「SM-DP+ 地址」与「激活码」。
            </p>
          </div>
        </div>

        {/* 右侧二维码展示 */}
        <div className="flex flex-col items-center justify-between rounded-2xl border border-orange-100/90 bg-white/90 p-5 lg:col-span-5">
          <div className="text-center">
            <div className="text-sm font-bold text-slate-900">GSMA 标准 eSIM 二维码</div>
            <p className="mt-0.5 text-[11px] text-slate-500">本地实时渲染，激活码绝不经过任何服务器</p>
          </div>

          <div className="my-5 flex flex-col items-center">
            {effectiveUri ? (
              <div
                ref={qrWrapRef}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <QRCodeCanvas value={effectiveUri} size={208} level="M" includeMargin={false} />
              </div>
            ) : (
              <div className="flex h-[240px] w-[240px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50/80 px-6 text-center text-xs text-slate-400">
                <QrCode className="mb-2 h-9 w-9 text-slate-300" />
                在左侧粘贴 LPA 激活串或填写 SM-DP+ 与激活码后，此处自动生成可扫二维码
              </div>
            )}
          </div>

          <div className="w-full space-y-2">
            <button
              type="button"
              disabled={!effectiveUri}
              onClick={handleDownloadPng}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#df7334] to-[#ea580c] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Download className="h-3.5 w-3.5" />
              下载高清二维码 PNG
            </button>
            <button
              type="button"
              disabled={!effectiveUri}
              onClick={() => handleCopy("uri", effectiveUri, "完整 LPA 字符串")}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:border-orange-300 hover:text-orange-700 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {copiedKey === "uri" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              复制完整 LPA 字符串
            </button>
          </div>
        </div>
      </div>
    </ToolGlassModalShell>
  );
}
