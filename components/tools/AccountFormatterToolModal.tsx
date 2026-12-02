"use client";

import { useMemo, useState } from "react";
import { Check, ClipboardPaste, Columns3, Copy, Download, Trash2 } from "lucide-react";
import { toast } from "sonner";

import ToolGlassModalShell, { copyToolText, downloadTextFile } from "./ToolGlassModalShell";
import { cn } from "@/lib/utils";

type InputDelimiterMode = "auto" | "----" | ":" | "|" | "," | "\t" | "space";
type OutputDelimiterMode = "----" | ":" | "|" | "," | "\t" | "space";

function detectDelimiter(lines: string[]): Exclude<InputDelimiterMode, "auto"> {
  const sample = lines.slice(0, 10);
  const candidates: Array<Exclude<InputDelimiterMode, "auto">> = ["----", "\t", "|", ":", ",", "space"];
  let best: Exclude<InputDelimiterMode, "auto"> = "----";
  let bestScore = 0;

  for (const delim of candidates) {
    let score = 0;
    for (const line of sample) {
      const parts = delim === "space" ? line.trim().split(/\s+/) : line.split(delim);
      if (parts.length > 1) score += parts.length;
    }
    if (score > bestScore) {
      bestScore = score;
      best = delim;
    }
  }
  return best;
}

function splitLine(line: string, delim: Exclude<InputDelimiterMode, "auto">): string[] {
  if (delim === "space") return line.trim().split(/\s+/);
  return line.split(delim);
}

function outputJoiner(mode: OutputDelimiterMode): string {
  return mode === "space" ? " " : mode;
}

const SAMPLE_LINES = [
  "alice01@outlook.com----Pass#8821----backup1@mail.com----JBSWY3DPEHPK3PXP",
  "bob02@outlook.com----Pass#9942----backup2@mail.com----KRSXG5CTMVRXEZLU",
  "alice01@outlook.com----Pass#8821----backup1@mail.com----JBSWY3DPEHPK3PXP",
].join("\n");

export default function AccountFormatterToolModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [rawInput, setRawInput] = useState("");
  const [inputDelim, setInputDelim] = useState<InputDelimiterMode>("auto");
  const [outputDelim, setOutputDelim] = useState<OutputDelimiterMode>("----");
  const [trimFields, setTrimFields] = useState(true);
  const [dedupeLines, setDedupeLines] = useState(true);
  const [skipEmpty, setSkipEmpty] = useState(true);
  const [selectedCols, setSelectedCols] = useState<number[]>([]);
  const [copied, setCopied] = useState(false);

  const parsed = useMemo(() => {
    const rawLines = rawInput.replace(/\r\n/g, "\n").split("\n");
    const nonEmptyLines = skipEmpty ? rawLines.filter((l) => l.trim() !== "") : rawLines;
    const effectiveDelim: Exclude<InputDelimiterMode, "auto"> =
      inputDelim === "auto" ? detectDelimiter(nonEmptyLines) : inputDelim;

    let maxCols = 0;
    const rows = nonEmptyLines.map((line) => {
      const cols = splitLine(line, effectiveDelim).map((c) => (trimFields ? c.trim() : c));
      if (cols.length > maxCols) maxCols = cols.length;
      return cols;
    });

    const activeCols =
      selectedCols.length > 0
        ? selectedCols.filter((idx) => idx >= 0 && idx < maxCols)
        : Array.from({ length: maxCols }, (_, i) => i);

    const joiner = outputJoiner(outputDelim);
    const formattedRaw = rows.map((cols) => activeCols.map((idx) => cols[idx] ?? "").join(joiner));

    let dedupedCount = 0;
    const finalLines: string[] = [];
    if (dedupeLines) {
      const seen = new Set<string>();
      for (const line of formattedRaw) {
        if (seen.has(line)) {
          dedupedCount += 1;
          continue;
        }
        seen.add(line);
        finalLines.push(line);
      }
    } else {
      finalLines.push(...formattedRaw);
    }

    return {
      inputCount: nonEmptyLines.length,
      outputCount: finalLines.length,
      dedupedCount,
      effectiveDelim,
      maxCols,
      activeCols,
      previewRows: rows.slice(0, 6),
      outputText: finalLines.join("\n"),
      csvText: rows
        .map((cols) =>
          activeCols
            .map((idx) => `"${String(cols[idx] ?? "").replace(/"/g, '""')}"`)
            .join(","),
        )
        .join("\n"),
    };
  }, [rawInput, inputDelim, outputDelim, trimFields, dedupeLines, skipEmpty, selectedCols]);

  const toggleColumn = (idx: number) => {
    const base =
      selectedCols.length > 0
        ? selectedCols
        : Array.from({ length: parsed.maxCols }, (_, i) => i);
    if (base.includes(idx)) {
      const next = base.filter((c) => c !== idx);
      setSelectedCols(next.length > 0 ? next : [idx]);
    } else {
      setSelectedCols([...base, idx]);
    }
  };

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setRawInput(text);
        setSelectedCols([]);
        toast.success("已粘贴内容");
      }
    } catch {
      toast.warning("请直接按 Ctrl+V 粘贴到输入框");
    }
  };

  const handleCopy = async () => {
    if (!parsed.outputText) return;
    const ok = await copyToolText(parsed.outputText);
    if (ok) {
      setCopied(true);
      toast.success(`已复制 ${parsed.outputCount} 行整理结果`);
      setTimeout(() => setCopied(false), 1400);
    }
  };

  const delimLabel = (d: Exclude<InputDelimiterMode, "auto">) =>
    d === "\t" ? "Tab" : d === "space" ? "空格" : d;

  return (
    <ToolGlassModalShell
      open={open}
      onClose={onClose}
      title="卡密 / 账号批量分列与格式清洗"
      subtitle="自动识别 ---- / : / | / Tab 等常见发货分隔符，支持按列提取、换分隔符、去重与 CSV 导出"
      icon={<Columns3 className="h-5 w-5" />}
      iconGradient="from-violet-500 to-indigo-600"
      maxWidthClass="max-w-[980px]"
      testId="tool-modal-account-formatter"
    >
      <div className="space-y-4">
        {/* 输入与参数 */}
        <div className="rounded-2xl border border-orange-100/90 bg-white/85 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-800">
              粘贴批量卡密 / 账号文本（每行一条）
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setRawInput(SAMPLE_LINES);
                  setSelectedCols([]);
                }}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:border-orange-300 hover:text-orange-700"
              >
                填入示例
              </button>
              <button
                type="button"
                onClick={handlePaste}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:border-orange-300 hover:text-orange-700"
              >
                <ClipboardPaste className="h-3 w-3" />
                粘贴
              </button>
              {rawInput ? (
                <button
                  type="button"
                  onClick={() => {
                    setRawInput("");
                    setSelectedCols([]);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-500 hover:border-rose-300 hover:text-rose-600"
                >
                  <Trash2 className="h-3 w-3" />
                  清空
                </button>
              ) : null}
            </div>
          </div>

          <textarea
            rows={5}
            value={rawInput}
            onChange={(e) => {
              setRawInput(e.target.value);
              setSelectedCols([]);
            }}
            placeholder="例如：账号----密码----辅助邮箱----2FA密钥"
            className="w-full rounded-xl border border-slate-200/90 bg-slate-50/80 px-3 py-2 font-mono text-xs text-slate-800 outline-none focus:border-orange-400 focus:bg-white"
          />

          <div className="flex flex-wrap items-center gap-3 border-t border-orange-100/80 pt-3 text-xs">
            <label className="flex items-center gap-1.5">
              <span className="text-slate-500">输入分隔符：</span>
              <select
                value={inputDelim}
                onChange={(e) => setInputDelim(e.target.value as InputDelimiterMode)}
                className="h-8 rounded-lg border border-slate-200 bg-white px-2 font-mono text-xs text-slate-800"
              >
                <option value="auto">自动识别（当前：{delimLabel(parsed.effectiveDelim)}）</option>
                <option value="----">----</option>
                <option value=":">:</option>
                <option value="|">|</option>
                <option value=",">,</option>
                <option value="&#9;">Tab</option>
                <option value="space">空格</option>
              </select>
            </label>

            <label className="flex items-center gap-1.5">
              <span className="text-slate-500">输出分隔符：</span>
              <select
                value={outputDelim}
                onChange={(e) => setOutputDelim(e.target.value as OutputDelimiterMode)}
                className="h-8 rounded-lg border border-slate-200 bg-white px-2 font-mono text-xs text-slate-800"
              >
                <option value="----">----</option>
                <option value=":">:</option>
                <option value="|">|</option>
                <option value=",">, (CSV)</option>
                <option value="&#9;">Tab</option>
                <option value="space">空格</option>
              </select>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
              <input type="checkbox" checked={dedupeLines} onChange={(e) => setDedupeLines(e.target.checked)} />
              去重
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
              <input type="checkbox" checked={trimFields} onChange={(e) => setTrimFields(e.target.checked)} />
              去首尾空格
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
              <input type="checkbox" checked={skipEmpty} onChange={(e) => setSkipEmpty(e.target.checked)} />
              跳过空行
            </label>
          </div>

          {parsed.maxCols > 1 ? (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-orange-100/80 pt-3">
              <span className="text-xs font-medium text-slate-500">选择要保留的列（按勾选顺序输出）：</span>
              {Array.from({ length: parsed.maxCols }, (_, idx) => {
                const active = parsed.activeCols.includes(idx);
                const sampleVal = parsed.previewRows[0]?.[idx] ?? "";
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => toggleColumn(idx)}
                    className={cn(
                      "rounded-lg border px-2.5 py-1 text-xs font-medium transition",
                      active
                        ? "border-orange-400 bg-orange-50 text-orange-800"
                        : "border-slate-200 bg-white text-slate-400 line-through hover:border-slate-300",
                    )}
                  >
                    第 {idx + 1} 列{sampleVal ? ` (${sampleVal.slice(0, 10)}${sampleVal.length > 10 ? "…" : ""})` : ""}
                  </button>
                );
              })}
              {selectedCols.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setSelectedCols([])}
                  className="text-xs font-medium text-orange-600 hover:underline"
                >
                  重置全部列
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* 输出结果 */}
        <div className="rounded-2xl border border-orange-100/90 bg-white/90 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-slate-600">
              输入 <span className="font-semibold text-slate-900">{parsed.inputCount}</span> 行 → 输出{" "}
              <span className="font-semibold text-emerald-700">{parsed.outputCount}</span> 行
              {parsed.dedupedCount > 0 ? (
                <span className="ml-1.5 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                  已去重 {parsed.dedupedCount} 条
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!parsed.outputText}
                onClick={() => downloadTextFile("formatted-accounts.txt", parsed.outputText)}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-orange-300 hover:text-orange-700 disabled:opacity-45"
              >
                <Download className="h-3.5 w-3.5" />
                导出 TXT
              </button>
              <button
                type="button"
                disabled={!parsed.csvText}
                onClick={() => downloadTextFile("formatted-accounts.csv", "\uFEFF" + parsed.csvText, "text/csv;charset=utf-8")}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-orange-300 hover:text-orange-700 disabled:opacity-45"
              >
                <Download className="h-3.5 w-3.5" />
                导出 CSV
              </button>
              <button
                type="button"
                disabled={!parsed.outputText}
                onClick={handleCopy}
                className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-[#df7334] to-[#ea580c] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-45"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                复制结果
              </button>
            </div>
          </div>

          <textarea
            readOnly
            rows={6}
            value={parsed.outputText}
            placeholder="整理后的结果将在此实时显示，账号密码全程仅在您的浏览器内存中处理..."
            className="w-full rounded-xl border border-slate-200/90 bg-slate-50/90 px-3 py-2 font-mono text-xs text-slate-900 outline-none"
          />
        </div>
      </div>
    </ToolGlassModalShell>
  );
}
