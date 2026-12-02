"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  ExternalLink,
  Link2,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import ToolGlassModalShell, { copyToolText } from "./ToolGlassModalShell";
import { cn } from "@/lib/utils";

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58_MAP = new Map<string, number>(
  Array.from(BASE58_ALPHABET).map((ch, idx) => [ch, idx])
);

function decodeBase58(input: string): Uint8Array | null {
  if (!input) return null;
  const bytes: number[] = [0];
  for (let i = 0; i < input.length; i++) {
    const val = BASE58_MAP.get(input[i]);
    if (val === undefined) return null;
    let carry = val;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  let leadingZeros = 0;
  while (leadingZeros < input.length && input[leadingZeros] === "1") {
    leadingZeros++;
  }
  const output = new Uint8Array(leadingZeros + bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    output[leadingZeros + bytes.length - 1 - i] = bytes[i];
  }
  return output;
}

async function verifyTronBase58Check(address: string): Promise<{ valid: boolean; reason: string }> {
  if (!address.startsWith("T") || address.length !== 34) {
    return { valid: false, reason: "TRON 地址必须以大写 T 开头且长度为 34 位" };
  }
  const decoded = decodeBase58(address);
  if (!decoded || decoded.length !== 25) {
    return { valid: false, reason: "包含非法 Base58 字符（如 0 / O / I / l）或解码长度异常" };
  }
  if (decoded[0] !== 0x41) {
    return { valid: false, reason: "地址版本前缀非 TRON 主网（应为 0x41）" };
  }
  if (typeof crypto === "undefined" || !crypto.subtle) {
    return { valid: true, reason: "格式与 Base58 长度匹配（当前环境未启用 Web Crypto 校验和）" };
  }
  const payload = decoded.slice(0, 21);
  const checksum = decoded.slice(21, 25);
  const hash1 = new Uint8Array(await crypto.subtle.digest("SHA-256", payload));
  const hash2 = new Uint8Array(await crypto.subtle.digest("SHA-256", hash1));
  const match =
    hash2[0] === checksum[0] &&
    hash2[1] === checksum[1] &&
    hash2[2] === checksum[2] &&
    hash2[3] === checksum[3];
  return match
    ? { valid: true, reason: "Base58Check 双重 SHA-256 校验和完全通过（有效 TRON TRC20 地址）" }
    : { valid: false, reason: "Base58Check 校验和失败！疑似抄错/漏字，切勿向此地址转账" };
}

type InspectionItem = {
  raw: string;
  kind: "bep20_address" | "trc20_address" | "bep20_tx" | "trc20_tx" | "invalid";
  chainLabel: string;
  valid: boolean;
  reason: string;
  explorerUrl: string | null;
  explorerLabel: string | null;
};

async function inspectLine(rawInput: string): Promise<InspectionItem> {
  const raw = rawInput.trim();
  // 1. BSC / EVM TxHash: 0x + 64 hex
  if (/^0x[0-9a-fA-F]{64}$/.test(raw)) {
    return {
      raw,
      kind: "bep20_tx",
      chainLabel: "BNB Smart Chain (BEP20) · 交易哈希",
      valid: true,
      reason: "标准 66 位 0x 交易哈希格式，可直达 BscScan 核对到账与确认数",
      explorerUrl: `https://bscscan.com/tx/${raw}`,
      explorerLabel: "在 BscScan 查看交易",
    };
  }
  // 2. TRON TxHash: 64 hex without 0x
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return {
      raw,
      kind: "trc20_tx",
      chainLabel: "TRON Network (TRC20) · 交易哈希",
      valid: true,
      reason: "标准 64 位无 0x 交易哈希格式，可直达 TronScan 核对到账与确认数",
      explorerUrl: `https://tronscan.org/#/transaction/${raw}`,
      explorerLabel: "在 TronScan 查看交易",
    };
  }
  // 3. BSC / EVM Address: 0x + 40 hex
  if (/^0x[0-9a-fA-F]{40}$/.test(raw)) {
    const isAllLowerOrUpper = raw === raw.toLowerCase() || raw.slice(2) === raw.slice(2).toUpperCase();
    return {
      raw,
      kind: "bep20_address",
      chainLabel: "BNB Smart Chain (BEP20 / EVM) · 收款地址",
      valid: true,
      reason: isAllLowerOrUpper
        ? "有效 42 位 0x 地址格式（全小写/全大写，兼容 BSC / ETH / Arbitrum，提币请务必选 BEP20 网络）"
        : "有效 42 位混合大小写 EVM 地址（请确认提币网络选择 BNB Smart Chain / BEP20）",
      explorerUrl: `https://bscscan.com/address/${raw}`,
      explorerLabel: "在 BscScan 查看地址",
    };
  }
  // 4. TRON Address candidate: starts with T and around 34 chars
  if (/^T[1-9A-HJ-NP-Za-km-z]{30,36}$/.test(raw) || (raw.startsWith("T") && raw.length === 34)) {
    const check = await verifyTronBase58Check(raw);
    return {
      raw,
      kind: check.valid ? "trc20_address" : "invalid",
      chainLabel: check.valid ? "TRON Network (TRC20) · 收款地址" : "TRON 地址校验失败",
      valid: check.valid,
      reason: check.reason,
      explorerUrl: check.valid ? `https://tronscan.org/#/address/${raw}` : null,
      explorerLabel: check.valid ? "在 TronScan 查看地址" : null,
    };
  }

  return {
    raw,
    kind: "invalid",
    chainLabel: "未识别格式",
    valid: false,
    reason:
      raw.startsWith("0x")
        ? `0x 开头长度应为 42 位（地址）或 66 位（TxHash），当前为 ${raw.length} 位`
        : `未匹配 BEP20 (0x...) 或 TRC20 (T... / 64位哈希)，当前长度 ${raw.length} 位`,
    explorerUrl: null,
    explorerLabel: null,
  };
}

export default function UsdtChainCheckToolModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [input, setInput] = useState("");
  const [items, setItems] = useState<InspectionItem[]>([]);

  const lines = useMemo(
    () =>
      input
        .split(/[\r\n]+/)
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, 20),
    [input]
  );

  useEffect(() => {
    let cancelled = false;
    if (lines.length === 0) {
      setItems([]);
      return;
    }
    void Promise.all(lines.map((line) => inspectLine(line))).then((res) => {
      if (!cancelled) setItems(res);
    });
    return () => {
      cancelled = true;
    };
  }, [lines]);

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text?.trim()) {
        setInput(text.trim());
        toast.success("已粘贴并自动识别链类型");
      }
    } catch {
      toast.warning("请直接按 Ctrl+V 粘贴地址或 TxHash");
    }
  };

  return (
    <ToolGlassModalShell
      open={open}
      onClose={onClose}
      title="USDT 链上地址校验 & TxHash 查账直达"
      subtitle="真 Base58Check 校验防转错币 · 自动区分 BEP20 / TRC20 地址与交易哈希 · 一键跳转 BscScan / TronScan"
      badge="纯本地真校验和 · 零上传"
      icon={<Link2 className="h-5 w-5" />}
      iconGradient="from-amber-500 to-orange-600"
      shareToolId="usdt-check"
      testId="tool-modal-usdt-check"
    >
      <div className="space-y-4">
        <div className="rounded-2xl border border-orange-100/90 bg-white/85 p-4 shadow-sm">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-700">
              粘贴 USDT 收款地址或交易哈希（支持多行同时核验）
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handlePaste()}
                className="inline-flex items-center gap-1 rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1 text-xs font-semibold text-[#c85e22] hover:bg-orange-100"
              >
                <ClipboardPaste className="h-3.5 w-3.5" />
                一键粘贴
              </button>
              {input ? (
                <button
                  type="button"
                  onClick={() => setInput("")}
                  className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  清空
                </button>
              ) : null}
            </div>
          </div>

          <textarea
            rows={4}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`粘贴任意地址或 TxHash，例如：\n• BEP20 地址（0x 开头，42 位）\n• TRC20 地址（T 开头，34 位，自动做双 SHA-256 校验和）\n• BEP20 哈希（0x + 64 位）或 TRC20 哈希（64 位无 0x）`}
            className="w-full rounded-xl border border-slate-200 bg-slate-50/70 p-3 font-mono text-xs text-slate-900 outline-none focus:border-[#df7334] focus:bg-white"
          />
        </div>

        {/* 识别结果 */}
        {items.length > 0 ? (
          <div className="space-y-2.5">
            {items.map((item, idx) => (
              <div
                key={`${item.raw}-${idx}`}
                className={cn(
                  "rounded-2xl border p-4 shadow-sm",
                  item.valid
                    ? item.kind.startsWith("trc20")
                      ? "border-rose-200/80 bg-white/95"
                      : "border-amber-200/90 bg-white/95"
                    : "border-rose-300 bg-rose-50/70"
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {item.valid ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                      ) : (
                        <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
                      )}
                      <span
                        className={cn(
                          "rounded-full px-2.5 py-0.5 text-[11px] font-bold",
                          !item.valid
                            ? "bg-rose-100 text-rose-700"
                            : item.kind.startsWith("trc20")
                              ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                              : "bg-amber-50 text-amber-800 ring-1 ring-amber-200"
                        )}
                      >
                        {item.chainLabel}
                      </span>
                    </div>
                    <code className="mt-2 block break-all rounded-lg bg-slate-50 px-2.5 py-1.5 font-mono text-xs font-semibold text-slate-900">
                      {item.raw}
                    </code>
                    <p className={cn("mt-1.5 text-xs", item.valid ? "text-slate-600" : "font-semibold text-rose-700")}>
                      {item.reason}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void copyToolText(item.raw).then((ok) => ok && toast.success("已复制"))}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:border-orange-300"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      复制
                    </button>
                    {item.explorerUrl ? (
                      <a
                        href={item.explorerUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white transition hover:bg-slate-800"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        {item.explorerLabel}
                      </a>
                    ) : null}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : null}

        {/* 防丢币速查对照卡 */}
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-2xl border border-amber-200/80 bg-amber-50/50 p-3.5 text-xs leading-5 text-amber-950">
            <div className="flex items-center gap-1.5 font-bold">
              <ShieldCheck className="h-4 w-4 text-amber-600" />
              BNB Smart Chain (BEP20) 特征
            </div>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-amber-900/90">
              <li>地址固定以 <code className="font-mono font-bold">0x</code> 开头，共 42 位</li>
              <li>交易哈希固定以 <code className="font-mono font-bold">0x</code> 开头，共 66 位</li>
              <li>链上手续费极低，通常约 10 秒确认到账</li>
            </ul>
          </div>
          <div className="rounded-2xl border border-rose-200/80 bg-rose-50/50 p-3.5 text-xs leading-5 text-rose-950">
            <div className="flex items-center gap-1.5 font-bold">
              <AlertTriangle className="h-4 w-4 text-rose-600" />
              TRON Network (TRC20) 特征
            </div>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-rose-900/90">
              <li>地址固定以大写 <code className="font-mono font-bold">T</code> 开头，共 34 位（区分大小写）</li>
              <li>交易哈希为纯 64 位十六进制（<strong>无 0x 前缀</strong>）</li>
              <li>切勿把 TRC20 转入 0x 地址或把 BEP20 转入 T 地址</li>
            </ul>
          </div>
        </div>
      </div>
    </ToolGlassModalShell>
  );
}
