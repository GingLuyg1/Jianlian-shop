"use client";

import { useMemo, useState } from "react";
import { Check, Copy, Download, Mail, Sparkles } from "lucide-react";
import { toast } from "sonner";

import ToolGlassModalShell, { copyToolText, downloadTextFile } from "./ToolGlassModalShell";
import { cn } from "@/lib/utils";

function generateDotVariants(local: string, domain: string, limit: number): string[] {
  const clean = local.replace(/\./g, "").replace(/\+.*$/, "");
  if (clean.length < 2) return [`${clean}@${domain}`];

  const slots = clean.length - 1;
  const maxMasks = Math.min(1 << Math.min(slots, 16), 65536);
  const results: string[] = [];

  if (maxMasks <= limit * 2) {
    for (let mask = 1; mask < maxMasks && results.length < limit; mask += 1) {
      let out = clean[0];
      for (let i = 0; i < slots; i += 1) {
        if ((mask & (1 << i)) !== 0) out += ".";
        out += clean[i + 1];
      }
      results.push(`${out}@${domain}`);
    }
    return results;
  }

  // For long usernames, deterministically + evenly sample varied dot placements
  const seen = new Set<string>();
  let step = 1;
  while (results.length < limit && step < limit * 8) {
    let out = clean[0];
    let hasDot = false;
    for (let i = 0; i < slots; i += 1) {
      const bit = ((step * 2654435761) >>> (i % 24)) & 1;
      if (bit === 1 && (i % 2 === 0 || step % 3 === 0)) {
        out += ".";
        hasDot = true;
      }
      out += clean[i + 1];
    }
    if (hasDot && !seen.has(out)) {
      seen.add(out);
      results.push(`${out}@${domain}`);
    }
    step += 1;
  }
  return results;
}

export default function GmailAliasToolModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [emailInput, setEmailInput] = useState("");
  const [mode, setMode] = useState<"dot" | "plus">("dot");
  const [domain, setDomain] = useState<"gmail.com" | "googlemail.com">("gmail.com");
  const [count, setCount] = useState<number>(30);
  const [plusPrefix, setPlusPrefix] = useState("shop");
  const [customTags, setCustomTags] = useState("ai,apple,claude,steam,tiktok,shop");
  const [plusSubMode, setPlusSubMode] = useState<"numbered" | "tags">("numbered");
  const [copiedIdx, setCopiedIdx] = useState<string | null>(null);

  const parsedLocal = useMemo(() => {
    const trimmed = emailInput.trim().toLowerCase();
    if (!trimmed) return "";
    const localPart = trimmed.includes("@") ? trimmed.split("@")[0] : trimmed;
    return localPart.replace(/[^a-z0-9.+_-]/g, "").replace(/\+.*$/, "");
  }, [emailInput]);

  const aliases = useMemo(() => {
    if (!parsedLocal) return [];
    const baseClean = parsedLocal.replace(/\./g, "");
    if (!baseClean) return [];

    if (mode === "dot") {
      return generateDotVariants(baseClean, domain, count);
    }

    if (plusSubMode === "tags") {
      const tags = customTags
        .split(/[,，\n\s]+/)
        .map((t) => t.trim().replace(/[^a-zA-Z0-9._-]/g, ""))
        .filter(Boolean);
      return Array.from(new Set(tags)).map((tag) => `${parsedLocal}+${tag}@${domain}`);
    }

    const prefix = plusPrefix.trim().replace(/[^a-zA-Z0-9._-]/g, "") || "alias";
    return Array.from({ length: count }, (_, i) => {
      const num = String(i + 1).padStart(2, "0");
      return `${parsedLocal}+${prefix}${num}@${domain}`;
    });
  }, [parsedLocal, mode, domain, count, plusPrefix, customTags, plusSubMode]);

  const handleCopy = async (key: string, value: string, label: string) => {
    const ok = await copyToolText(value);
    if (ok) {
      setCopiedIdx(key);
      toast.success(`已复制${label}`);
      setTimeout(() => setCopiedIdx((prev) => (prev === key ? null : prev)), 1300);
    }
  };

  return (
    <ToolGlassModalShell
      open={open}
      onClose={onClose}
      title="Gmail 无限别名（点号 / 加号）生成器"
      subtitle="1 个主力 Gmail 派生海量收信分身邮箱，所有邮件自动直达原收件箱"
      icon={<Mail className="h-5 w-5" />}
      iconGradient="from-rose-500 to-orange-500"
      testId="tool-modal-gmail-alias"
    >
      <div className="space-y-4">
        <div className="rounded-2xl border border-orange-100/90 bg-white/85 p-4 space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="sm:col-span-7">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                输入您的主力 Gmail 邮箱（或仅输入前缀）
              </label>
              <input
                type="text"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="例如：jianlian2026@gmail.com"
                className="h-10 w-full rounded-xl border border-slate-200/90 bg-slate-50/80 px-3 font-mono text-sm text-slate-900 outline-none focus:border-orange-400 focus:bg-white"
              />
            </div>

            <div className="sm:col-span-5">
              <label className="mb-1 block text-xs font-semibold text-slate-700">输出域名</label>
              <div className="grid grid-cols-2 gap-1.5">
                {(["gmail.com", "googlemail.com"] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDomain(d)}
                    className={cn(
                      "h-10 rounded-xl border font-mono text-xs font-semibold transition",
                      domain === d
                        ? "border-orange-400 bg-orange-50 text-orange-700"
                        : "border-slate-200 bg-white text-slate-600 hover:border-orange-200",
                    )}
                  >
                    @{d}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 模式切换 */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-orange-100/80 pt-3">
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
              <button
                type="button"
                onClick={() => setMode("dot")}
                className={cn(
                  "rounded-lg px-3 py-1 text-xs font-semibold transition",
                  mode === "dot" ? "bg-white text-orange-700 shadow-sm" : "text-slate-600 hover:text-slate-900",
                )}
              >
                点号变体（a.b.c@）
              </button>
              <button
                type="button"
                onClick={() => setMode("plus")}
                className={cn(
                  "rounded-lg px-3 py-1 text-xs font-semibold transition",
                  mode === "plus" ? "bg-white text-orange-700 shadow-sm" : "text-slate-600 hover:text-slate-900",
                )}
              >
                加号标签（name+tag@）
              </button>
            </div>

            {mode === "dot" || plusSubMode === "numbered" ? (
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-slate-500">生成数量：</span>
                {[10, 30, 50, 100].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setCount(n)}
                    className={cn(
                      "rounded-lg border px-2.5 py-1 text-xs font-semibold transition",
                      count === n
                        ? "border-orange-400 bg-orange-50 text-orange-700"
                        : "border-slate-200 bg-white text-slate-600 hover:border-orange-200",
                    )}
                  >
                    {n}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {mode === "plus" ? (
            <div className="grid grid-cols-1 gap-2.5 rounded-xl bg-slate-50/90 p-3 sm:grid-cols-12">
              <div className="flex items-center gap-2 sm:col-span-4">
                <button
                  type="button"
                  onClick={() => setPlusSubMode("numbered")}
                  className={cn(
                    "flex-1 rounded-lg border py-1.5 text-xs font-semibold",
                    plusSubMode === "numbered"
                      ? "border-orange-400 bg-white text-orange-700"
                      : "border-slate-200 text-slate-600",
                  )}
                >
                  序号批量
                </button>
                <button
                  type="button"
                  onClick={() => setPlusSubMode("tags")}
                  className={cn(
                    "flex-1 rounded-lg border py-1.5 text-xs font-semibold",
                    plusSubMode === "tags"
                      ? "border-orange-400 bg-white text-orange-700"
                      : "border-slate-200 text-slate-600",
                  )}
                >
                  业务标签
                </button>
              </div>
              <div className="sm:col-span-8">
                {plusSubMode === "numbered" ? (
                  <input
                    type="text"
                    value={plusPrefix}
                    onChange={(e) => setPlusPrefix(e.target.value)}
                    placeholder="标签前缀，如 shop / ai / dev"
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-800 outline-none focus:border-orange-400"
                  />
                ) : (
                  <input
                    type="text"
                    value={customTags}
                    onChange={(e) => setCustomTags(e.target.value)}
                    placeholder="用逗号分隔多个标签，如 ai,apple,claude,steam"
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-800 outline-none focus:border-orange-400"
                  />
                )}
              </div>
            </div>
          ) : null}
        </div>

        {/* 结果栏 */}
        <div className="rounded-2xl border border-orange-100/90 bg-white/90 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <Sparkles className="h-3.5 w-3.5 text-orange-500" />
              <span>已生成 {aliases.length} 个可用别名</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={aliases.length === 0}
                onClick={() => downloadTextFile(`gmail-aliases-${aliases.length}.txt`, aliases.join("\n"))}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-orange-300 hover:text-orange-700 disabled:opacity-45"
              >
                <Download className="h-3.5 w-3.5" />
                导出 TXT
              </button>
              <button
                type="button"
                disabled={aliases.length === 0}
                onClick={() => handleCopy("all", aliases.join("\n"), `全部 ${aliases.length} 个别名`)}
                className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-[#df7334] to-[#ea580c] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:opacity-95 disabled:opacity-45"
              >
                {copiedIdx === "all" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                复制全部
              </button>
            </div>
          </div>

          {aliases.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 py-10 text-center text-xs text-slate-400">
              在上方输入您的 Gmail 邮箱（例如 <span className="font-mono">jianlian2026@gmail.com</span>）即可实时生成
            </div>
          ) : (
            <div className="grid max-h-[300px] grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2 sidebar-scroll">
              {aliases.map((addr) => (
                <button
                  key={addr}
                  type="button"
                  onClick={() => handleCopy(addr, addr, "别名")}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-left font-mono text-xs text-slate-800 transition hover:border-orange-300 hover:bg-orange-50/50"
                >
                  <span className="truncate">{addr}</span>
                  {copiedIdx === addr ? (
                    <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </ToolGlassModalShell>
  );
}
