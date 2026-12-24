"use client";

import { useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  QrCode,
  ShieldCheck,
  Smartphone,
  Wifi,
} from "lucide-react";
import { toast } from "sonner";

import type { ParsedEsimDeliveryItem } from "@/lib/orders/esim-delivery";
import { cn } from "@/lib/utils";

export type EsimDeliverySummary = {
  orderNo: string;
  productName?: string | null;
};

async function copyTextSafe(value: string): Promise<boolean> {
  if (!value) return false;
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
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
}

function buildCopyableEsimBlock(item: ParsedEsimDeliveryItem): string {
  const lines = [
    item.lpa,
    `SM-DP+ 地址: ${item.smdpAddress}`,
    `激活码: ${item.activationCode}`,
  ];
  if (item.iccid) lines.push(`ICCID: ${item.iccid}`);
  if (item.expirationDate) lines.push(`有效期至: ${item.expirationDate}`);
  return lines.join("\n");
}

export function EsimDeliveryView({
  summary,
  items,
  compact = false,
  className,
}: {
  summary: EsimDeliverySummary;
  items: ParsedEsimDeliveryItem[];
  compact?: boolean;
  className?: string;
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(!compact);
  const qrWrapRef = useRef<HTMLDivElement | null>(null);

  if (!Array.isArray(items) || items.length === 0) return null;

  const safeIndex = activeIndex < items.length ? activeIndex : 0;
  const active = items[safeIndex];
  const displayTitle = active.productName || summary.productName || "国际旅行流量 eSIM";

  async function handleCopy(key: string, value: string, label: string) {
    const ok = await copyTextSafe(value);
    if (!ok) {
      toast.error("复制失败，请手动选中复制");
      return;
    }
    setCopiedKey(key);
    toast.success(`已复制${label}`);
    window.setTimeout(() => {
      setCopiedKey((curr) => (curr === key ? null : curr));
    }, 1600);
  }

  function handleDownloadPng() {
    const sourceCanvas = qrWrapRef.current?.querySelector("canvas");
    if (!sourceCanvas || !active?.lpa) {
      toast.error("二维码尚未就绪，请稍后重试");
      return;
    }
    const pad = 28;
    const out = document.createElement("canvas");
    out.width = sourceCanvas.width + pad * 2;
    out.height = sourceCanvas.height + pad * 2;
    const ctx = out.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(sourceCanvas, pad, pad);

    const safeOrder = summary.orderNo.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "order";
    const link = document.createElement("a");
    link.download = `esim-qr-${safeOrder}-${active.index}.png`;
    link.href = out.toDataURL("image/png");
    link.click();
    toast.success("已下载高清 eSIM 安装二维码 PNG");
  }

  function handleCopyAll() {
    const allText = items
      .map((item, idx) =>
        items.length > 1 ? `【eSIM #${idx + 1}】\n${buildCopyableEsimBlock(item)}` : buildCopyableEsimBlock(item)
      )
      .join("\n\n");
    void handleCopy("__all__", allText, items.length > 1 ? `全部 ${items.length} 张 eSIM 信息` : "完整 eSIM 信息");
  }

  return (
    <section
      data-testid="esim-delivery-view"
      className={cn(
        "rounded-2xl border border-sky-200/80 bg-gradient-to-b from-white via-[#FBFDFC] to-[#F4F9FD] p-4 text-sm shadow-sm sm:p-5",
        className
      )}
    >
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200/80 pb-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-slate-900 via-sky-800 to-sky-500 text-white shadow-sm">
            <QrCode className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate text-sm font-bold text-slate-900 sm:text-[15px]">
                {displayTitle}
              </h3>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {items.length > 1 ? `已自动签发 ${items.length} 张 eSIM` : "eSIM 已自动签发"}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500">
              GSMA 标准 LPA 激活码 · 本地浏览器离线生成二维码，凭证绝不发送至第三方服务
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleCopyAll}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-slate-900 px-3 text-xs font-semibold text-white transition hover:bg-slate-800"
        >
          {copiedKey === "__all__" ? (
            <Check className="h-3.5 w-3.5 text-emerald-400" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
          {copiedKey === "__all__" ? "已复制" : items.length > 1 ? "复制全部 eSIM" : "复制全部信息"}
        </button>
      </div>

      {/* Multi-eSIM Selector */}
      {items.length > 1 ? (
        <div
          data-testid="esim-card-tabs"
          className="mb-4 flex flex-wrap items-center gap-2"
        >
          {items.map((item, idx) => {
            const isSelected = idx === safeIndex;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveIndex(idx)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition",
                  isSelected
                    ? "border-sky-500 bg-sky-600 text-white shadow-sm"
                    : "border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:text-sky-700"
                )}
              >
                <Wifi className="h-3 w-3" />
                <span>eSIM #{idx + 1}</span>
                {item.iccid ? (
                  <span className={cn("font-mono text-[10px]", isSelected ? "text-sky-100" : "text-slate-400")}>
                    ···{item.iccid.slice(-4)}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Main Content: Left Local QR + Right Structured Copy Fields */}
      <div className={cn("grid grid-cols-1 gap-4", compact ? "md:grid-cols-12" : "lg:grid-cols-12")}>
        {/* Left: Local Offline QR Card */}
        <div
          className={cn(
            "flex flex-col items-center justify-between rounded-2xl border border-slate-200/80 bg-white p-4 text-center",
            compact ? "md:col-span-5" : "lg:col-span-5"
          )}
        >
          <div className="space-y-0.5">
            <div className="text-xs font-bold text-slate-900">
              {items.length > 1 ? `eSIM #${active.index} 安装二维码` : "eSIM 扫码安装二维码"}
            </div>
            <div className="text-[11px] text-slate-500">使用支持 eSIM 的手机直接扫描下方二维码</div>
          </div>

          <div
            ref={qrWrapRef}
            data-testid="esim-qr-canvas-wrap"
            className="my-4 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm"
          >
            <QRCodeCanvas
              value={active.lpa}
              size={compact ? 176 : 200}
              level="M"
              includeMargin={false}
            />
          </div>

          <div className="w-full space-y-2">
            <button
              type="button"
              onClick={handleDownloadPng}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-orange-600 to-orange-500 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-95"
            >
              <Download className="h-3.5 w-3.5" />
              下载高清二维码 PNG
            </button>
            <p className="text-[10.5px] leading-4 text-slate-400">
              可保存至相册发给另一台设备扫码，iOS 17.4+ 支持相册内长按二维码直接安装
            </p>
          </div>
        </div>

        {/* Right: Structured Copyable Fields */}
        <div className={cn("space-y-2.5", compact ? "md:col-span-7" : "lg:col-span-7")}>
          {/* Full LPA */}
          <EsimCopyFieldRow
            label="完整 LPA 激活串"
            value={active.lpa}
            fieldKey={`lpa-${active.id}`}
            copiedKey={copiedKey}
            onCopy={handleCopy}
            emphasize
          />

          {/* SM-DP+ */}
          <EsimCopyFieldRow
            label="SM-DP+ 服务器地址"
            value={active.smdpAddress}
            fieldKey={`smdp-${active.id}`}
            copiedKey={copiedKey}
            onCopy={handleCopy}
          />

          {/* Activation Code */}
          <EsimCopyFieldRow
            label="激活码 (Activation Code)"
            value={active.activationCode}
            fieldKey={`code-${active.id}`}
            copiedKey={copiedKey}
            onCopy={handleCopy}
          />

          {/* Optional ICCID & Expiration Date */}
          {active.iccid || active.expirationDate ? (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {active.iccid ? (
                <EsimCopyFieldRow
                  label="ICCID 序列号"
                  value={active.iccid}
                  fieldKey={`iccid-${active.id}`}
                  copiedKey={copiedKey}
                  onCopy={handleCopy}
                />
              ) : null}
              {active.expirationDate ? (
                <div className="rounded-xl border border-slate-200/80 bg-white px-3 py-2.5">
                  <div className="text-[11px] font-medium text-slate-500">最晚安装有效期</div>
                  <div className="mt-1 font-mono text-xs font-semibold text-slate-800">
                    {active.expirationDate}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {active.note ? (
            <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-xs leading-5 text-amber-900">
              <span className="font-semibold">交付备注：</span>
              {active.note}
            </div>
          ) : null}

          {/* Security Notice */}
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200/70 bg-emerald-50/60 px-3 py-2 text-[11.5px] leading-5 text-emerald-900">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
            <span>
              请妥善保管 eSIM 二维码与激活码，切勿分享给他人。eSIM 安装成功后请勿随意删除，删除后无法二次扫码恢复。
            </span>
          </div>
        </div>
      </div>

      {/* Collapsible iOS / Android Installation Guide */}
      <div className="mt-4 overflow-hidden rounded-xl border border-sky-200/70 bg-sky-50/50">
        <button
          type="button"
          onClick={() => setGuideOpen((prev) => !prev)}
          className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-bold text-sky-950 transition hover:bg-sky-100/50"
        >
          <span className="flex items-center gap-1.5">
            <Smartphone className="h-3.5 w-3.5 text-sky-600" />
            iOS 17.4+ / Android 扫码与手动安装步骤
          </span>
          {guideOpen ? (
            <ChevronUp className="h-4 w-4 text-sky-700" />
          ) : (
            <ChevronDown className="h-4 w-4 text-sky-700" />
          )}
        </button>

        {guideOpen ? (
          <div className="space-y-2 border-t border-sky-200/70 px-3.5 py-3 text-xs leading-5 text-sky-950">
            <div>
              <strong className="font-semibold text-slate-900">1. iPhone / iPad（推荐 iOS 17.4+）：</strong>
              在稳定 Wi-Fi 下，点击上方「下载高清二维码 PNG」保存至相册后长按二维码选择「添加 eSIM」；或进入「设置」→「蜂窝网络」→「添加 eSIM」→「使用二维码」扫描，也可点击下方「手动输入详细信息」分别粘贴 SM-DP+ 地址与激活码。
            </div>
            <div>
              <strong className="font-semibold text-slate-900">2. Android（Google Pixel / 三星等支持 eSIM 机型）：</strong>
              在 Wi-Fi 下进入「设置」→「网络和互联网 / 连接」→「SIM 卡管理器」→「添加 eSIM」→ 扫描上方二维码或选择手动输入完整 LPA 激活串。
            </div>
            <div className="text-[11.5px] text-sky-800">
              <strong>3. 落地联网提示：</strong>
              安装完成抵达目的地后，在蜂窝设置中将该 eSIM 设为数据线路并开启该线路的「数据漫游」，等待 1～2 分钟即可自动接入当地 4G/5G 网络。
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function EsimCopyFieldRow({
  label,
  value,
  fieldKey,
  copiedKey,
  onCopy,
  emphasize = false,
}: {
  label: string;
  value: string;
  fieldKey: string;
  copiedKey: string | null;
  onCopy: (key: string, value: string, label: string) => void;
  emphasize?: boolean;
}) {
  const isCopied = copiedKey === fieldKey;
  return (
    <div
      className={cn(
        "rounded-xl border px-3 py-2.5",
        emphasize ? "border-sky-200 bg-sky-50/40" : "border-slate-200/80 bg-white"
      )}
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-slate-500">{label}</span>
        <button
          type="button"
          onClick={() => onCopy(fieldKey, value, label)}
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-orange-600 transition hover:bg-orange-50 hover:text-orange-700"
        >
          {isCopied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
          {isCopied ? "已复制" : "一键复制"}
        </button>
      </div>
      <div className="select-all break-all font-mono text-xs font-semibold leading-5 text-slate-900">
        {value}
      </div>
    </div>
  );
}
