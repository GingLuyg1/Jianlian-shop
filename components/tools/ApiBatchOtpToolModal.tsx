"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, ClipboardCopy, Download, Loader2, Play, RefreshCw, Square, Trash2, Zap } from "lucide-react";
import { toast } from "sonner";

import ToolGlassModalShell, { copyToolText, downloadTextFile } from "@/components/tools/ToolGlassModalShell";
import { Button } from "@/components/ui/button";
import {
  getOtpExpiredReasonMeta,
  normalizeOtpExpiredReason,
  type FivemailOtpExpiredReason,
} from "@/lib/providers/fivemail/otp-expiry-ui.mjs";
import { cn } from "@/lib/utils";

type BatchRowErrorKind = "format" | "network" | "api";

type BatchRow = {
  id: number;
  email: string;
  token: string;
  proxyUrl: string;
  status: "idle" | "waiting" | "done" | "expired" | "error";
  errorKind?: BatchRowErrorKind | null;
  networkFailures?: number;
  expiredReason?: FivemailOtpExpiredReason | null;
  code: string;
  subject?: string;
  confirmUrl?: string;
  message: string;
};

const MAX_NETWORK_FAILURES = 3;

function getBatchRowErrorMeta(kind?: BatchRowErrorKind | null): { badge: string; tone: "amber" | "rose" } {
  if (kind === "format") return { badge: "格式有误", tone: "amber" };
  if (kind === "network") return { badge: "网络异常", tone: "rose" };
  return { badge: "提取失败", tone: "rose" };
}

function parseProxyLines(raw: string): BatchRow[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const parsed: BatchRow[] = [];
  lines.forEach((line, idx) => {
    const emailMatch = line.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    const tokenMatch = line.match(/\/api\/otp\/([a-f0-9]{24,64})/i);
    if (!tokenMatch?.[1]) {
      parsed.push({
        id: idx,
        email: emailMatch?.[0] ?? line.slice(0, 36),
        token: "",
        proxyUrl: "",
        status: "error",
        errorKind: "format",
        networkFailures: 0,
        code: "",
        message: "未识别到有效的 /api/otp/<token> 链接，请检查该行格式",
      });
      return;
    }
    const token = tokenMatch[1];
    const email = emailMatch?.[0] ?? `邮箱 #${idx + 1}`;
    parsed.push({
      id: idx,
      email,
      token,
      proxyUrl: `/api/otp/${encodeURIComponent(token)}`,
      status: "idle",
      errorKind: null,
      networkFailures: 0,
      code: "",
      message: "等待开始",
    });
  });
  return parsed;
}

export default function ApiBatchOtpToolModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [rawInput, setRawInput] = useState("");
  const [rows, setRows] = useState<BatchRow[]>([]);
  const [polling, setPolling] = useState(false);
  const timerRef = useRef<number | null>(null);
  const pollingActiveRef = useRef(false);
  const runIdRef = useRef(0);
  const rowsRef = useRef<BatchRow[]>([]);
  rowsRef.current = rows;

  useEffect(() => {
    if (!open) return;
    try {
      const imported = window.sessionStorage.getItem("jianlian_api_otp_tool_import");
      if (imported) {
        setRawInput(imported);
        setRows(parseProxyLines(imported));
        window.sessionStorage.removeItem("jianlian_api_otp_tool_import");
      }
    } catch {
      // Ignore storage error
    }
  }, [open]);

  useEffect(() => {
    return () => {
      pollingActiveRef.current = false;
      runIdRef.current += 1;
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  async function fetchOneRow(row: BatchRow): Promise<{ row: BatchRow; rateLimited?: boolean; retryAfterMs?: number }> {
    if (!row.proxyUrl) {
      return {
        row: {
          ...row,
          status: "error",
          errorKind: "format",
          message: "未识别到有效的 /api/otp/<token> 链接，请检查该行格式",
        },
      };
    }
    try {
      const res = await fetch(row.proxyUrl, { cache: "no-store" });
      if (res.status === 429) {
        const retryHeader = Number(res.headers.get("retry-after") ?? "");
        const retryAfterMs = Number.isFinite(retryHeader) && retryHeader > 0 ? Math.min(retryHeader * 1000, 30_000) : 8000;
        return {
          row: {
            ...row,
            status: "waiting",
            errorKind: null,
            networkFailures: 0,
            expiredReason: null,
            message: "请求较频繁，已自动放慢轮询速度...",
          },
          rateLimited: true,
          retryAfterMs,
        };
      }
      const data = (await res.json().catch(() => null)) as {
        status?: string;
        reason?: string;
        code?: string;
        message?: string;
        error?: string;
        latestMail?: { subject?: string; confirmUrl?: string; url?: string; verifyUrl?: string } | null;
      } | null;
      const subject = typeof data?.latestMail?.subject === "string" ? data.latestMail.subject.trim() : undefined;
      const rawUrl = String(data?.latestMail?.confirmUrl ?? data?.latestMail?.verifyUrl ?? data?.latestMail?.url ?? "").trim();
      const confirmUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : undefined;
      if (data?.status === "done" && data.code) {
        return {
          row: {
            ...row,
            status: "done",
            errorKind: null,
            networkFailures: 0,
            expiredReason: null,
            code: String(data.code),
            subject,
            confirmUrl,
            message: "已出码",
          },
        };
      }
      if (data?.status === "waiting") {
        return {
          row: {
            ...row,
            status: "waiting",
            errorKind: null,
            networkFailures: 0,
            expiredReason: null,
            subject,
            confirmUrl,
            message: data.message || "等待邮件到达...",
          },
        };
      }
      if (data?.status === "expired" || res.status === 410) {
        const expiredReason = normalizeOtpExpiredReason(data?.reason);
        const meta = getOtpExpiredReasonMeta(expiredReason);
        return {
          row: {
            ...row,
            status: "expired",
            errorKind: null,
            networkFailures: 0,
            expiredReason,
            code: "",
            message: meta.message,
          },
        };
      }
      return {
        row: {
          ...row,
          status: "error",
          errorKind: "api",
          networkFailures: 0,
          expiredReason: null,
          message: data?.message || data?.error || `获取失败（HTTP ${res.status}）`,
        },
      };
    } catch {
      const nextFailures = (row.networkFailures ?? 0) + 1;
      if (nextFailures >= MAX_NETWORK_FAILURES) {
        return {
          row: {
            ...row,
            status: "error",
            errorKind: "network",
            networkFailures: nextFailures,
            expiredReason: null,
            message: `连续 ${MAX_NETWORK_FAILURES} 次网络请求失败，已停止自动轮询，可点击「单刷」手动重试`,
          },
        };
      }
      return {
        row: {
          ...row,
          status: "waiting",
          errorKind: null,
          networkFailures: nextFailures,
          message: `网络波动，正在自动重试 (${nextFailures}/${MAX_NETWORK_FAILURES})...`,
        },
      };
    }
  }

  function stopPolling() {
    pollingActiveRef.current = false;
    runIdRef.current += 1;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setPolling(false);
  }

  async function runBatchRound(currentRows: BatchRow[], autoContinue: boolean, myRunId = runIdRef.current) {
    if (!pollingActiveRef.current && autoContinue) return;
    if (autoContinue && myRunId !== runIdRef.current) return;

    const pending = currentRows.filter((r) => r.status !== "done" && r.status !== "expired" && r.status !== "error");
    if (pending.length === 0) {
      stopPolling();
      const doneCount = currentRows.filter((r) => r.status === "done").length;
      const issueCount = currentRows.filter((r) => r.status === "error" || r.status === "expired").length;
      if (doneCount > 0 && issueCount > 0) {
        toast.warning(`已完成：成功 ${doneCount} 条，异常/过期 ${issueCount} 条`);
      } else if (doneCount > 0) {
        toast.success("全部可用验证码已提取完成！");
      } else if (issueCount > 0) {
        toast.error(`轮询结束：${issueCount} 条记录异常或已过期，请查看下方表格标注`);
      }
      return;
    }

    const updatedMap = new Map<number, BatchRow>();
    let nextDelayMs = 3000;
    let sawRateLimit = false;
    for (let i = 0; i < pending.length; i += 3) {
      if (autoContinue && (!pollingActiveRef.current || myRunId !== runIdRef.current)) return;
      const slice = pending.slice(i, i + 3);
      const resList = await Promise.all(slice.map(fetchOneRow));
      if (autoContinue && (!pollingActiveRef.current || myRunId !== runIdRef.current)) return;
      for (const item of resList) {
        updatedMap.set(item.row.id, item.row);
        if (item.rateLimited) {
          sawRateLimit = true;
          nextDelayMs = Math.max(nextDelayMs, item.retryAfterMs ?? 8000);
        }
      }
    }

    if (autoContinue && (!pollingActiveRef.current || myRunId !== runIdRef.current)) return;
    if (sawRateLimit) {
      toast.warning("请求较频繁，已自动放慢轮询速度");
    }

    const nextRows = currentRows.map((r) => updatedMap.get(r.id) ?? r);
    setRows(nextRows);

    const stillPending = nextRows.some(
      (r) => r.status !== "done" && r.status !== "expired" && r.status !== "error"
    );
    if (autoContinue && pollingActiveRef.current && myRunId === runIdRef.current && stillPending) {
      timerRef.current = window.setTimeout(() => {
        if (!pollingActiveRef.current || myRunId !== runIdRef.current) return;
        void runBatchRound(rowsRef.current, true, myRunId);
      }, nextDelayMs);
    } else if (!stillPending) {
      stopPolling();
      const doneCount = nextRows.filter((r) => r.status === "done").length;
      const issueCount = nextRows.filter((r) => r.status === "error" || r.status === "expired").length;
      if (doneCount > 0 && issueCount > 0) {
        toast.warning(`已完成：成功 ${doneCount} 条，异常/过期 ${issueCount} 条`);
      } else if (doneCount > 0) {
        toast.success("全部可用验证码已提取完成！");
      } else if (issueCount > 0) {
        toast.error(`轮询结束：${issueCount} 条记录异常或已过期，请查看下方表格标注`);
      }
    }
  }

  function handleStart() {
    const parsed = parseProxyLines(rawInput);
    if (parsed.length === 0) {
      toast.error("请粘贴至少 1 行包含 /api/otp/<token> 的 邮箱----API 文本");
      return;
    }
    stopPolling();
    const validCount = parsed.filter((r) => r.status !== "error").length;
    const formatErrorCount = parsed.length - validCount;
    setRows(parsed);
    if (validCount === 0) {
      toast.error("所有粘贴行均未包含有效的 /api/otp/<token> 链接，请按表格提示修正");
      return;
    }
    if (formatErrorCount > 0) {
      toast.warning(`已跳过 ${formatErrorCount} 行格式有误的记录，详见下方表格标注`);
    }
    const myRunId = runIdRef.current + 1;
    runIdRef.current = myRunId;
    pollingActiveRef.current = true;
    setPolling(true);
    void runBatchRound(parsed, true, myRunId);
  }

  async function handleRefreshSingle(target: BatchRow) {
    if (!target.proxyUrl) {
      toast.error("该行格式有误，请修正后再重试");
      return;
    }
    const res = await fetchOneRow({ ...target, networkFailures: 0 });
    const updated = res.row;
    setRows((prev) => prev.map((r) => (r.id === target.id ? updated : r)));
    if (updated.status === "done") {
      toast.success(`已提取 ${updated.email}：${updated.code}`);
    } else if (updated.status === "error") {
      toast.error(`${updated.email}：${updated.message}`);
    }
  }

  const doneRows = rows.filter((r) => r.status === "done" && r.code);

  return (
    <ToolGlassModalShell
      open={open}
      onClose={() => {
        stopPolling();
        onClose();
      }}
      title="API 批量接码工作台"
      subtitle="粘贴多行 邮箱----API 链接，并发轮询 Jianlian 安全中转网关提取验证码"
      badge="支持并发轮询 · 安全脱敏"
      icon={<Zap className="h-5 w-5" />}
      iconGradient="from-[#df7334] to-[#ea580c]"
      shareToolId="api-otp"
      testId="tool-api-otp-modal"
    >
      <div className="space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-bold text-slate-700">
            粘贴发货文本（每行 1 条，支持 <code>邮箱----https://www.jianlian.shop/api/otp/...</code>）
          </label>
          <textarea
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            rows={4}
            placeholder={"alex.chen@gmail.com----https://www.jianlian.shop/api/otp/xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\nmira.lin@gmail.com----https://www.jianlian.shop/api/otp/yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy"}
            className="w-full rounded-2xl border border-orange-200/80 bg-white/90 p-3 font-mono text-xs leading-6 text-slate-800 outline-none focus:border-primary"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!polling ? (
            <Button
              type="button"
              size="sm"
              onClick={handleStart}
              className="rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 text-xs font-bold text-white shadow-xs"
            >
              <Play className="mr-1.5 h-3.5 w-3.5" />
              开始并发轮询取码
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={stopPolling}
              className="rounded-xl border-amber-300 bg-amber-50 text-xs font-bold text-amber-800"
            >
              <Square className="mr-1.5 h-3.5 w-3.5" />
              暂停轮询
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={doneRows.length === 0}
            onClick={async () => {
              const text = doneRows.map((r) => `${r.email}----${r.code}`).join("\n");
              if (await copyToolText(text)) toast.success(`已复制 ${doneRows.length} 条 邮箱----验证码`);
            }}
            className="rounded-xl text-xs"
          >
            <ClipboardCopy className="mr-1.5 h-3.5 w-3.5" />
            复制已出码 ({doneRows.length})
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={doneRows.length === 0}
            onClick={() => {
              const text = doneRows.map((r) => `${r.email}----${r.code}`).join("\n");
              downloadTextFile("jianlian-batch-otp.txt", text);
            }}
            className="rounded-xl text-xs"
          >
            <Download className="mr-1.5 h-3.5 w-3.5" />
            导出 TXT
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              stopPolling();
              setRawInput("");
              setRows([]);
            }}
            className="rounded-xl text-xs text-slate-500"
          >
            <Trash2 className="mr-1 h-3.5 w-3.5" />
            清空
          </Button>
        </div>

        {rows.length > 0 ? (
          <div className="max-h-[340px] overflow-x-auto overflow-y-auto rounded-2xl border border-orange-100/90 bg-white/85">
            <table className="min-w-[460px] w-full table-fixed text-left text-xs">
              <thead className="sticky top-0 border-b border-orange-100 bg-[#fff9f2] text-[11px] font-bold text-slate-600">
                <tr>
                  <th className="w-10 px-2.5 py-2 text-center">#</th>
                  <th className="w-[38%] px-2.5 py-2">邮箱</th>
                  <th className="w-[24%] px-2.5 py-2">状态</th>
                  <th className="w-[28%] px-2.5 py-2 text-right">验证码</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-orange-100/60">
                {rows.map((r, i) => {
                  const expiredMeta = r.status === "expired" ? getOtpExpiredReasonMeta(r.expiredReason) : null;
                  const errorMeta = r.status === "error" ? getBatchRowErrorMeta(r.errorKind) : null;
                  return (
                    <tr key={r.id} className="hover:bg-orange-50/35">
                      <td className="px-2.5 py-2 text-center font-mono text-slate-400">{i + 1}</td>
                      <td className="px-2.5 py-2 font-mono font-semibold text-slate-800">
                        <div className="truncate">{r.email}</div>
                        {r.subject ? (
                          <div className="mt-0.5 truncate font-sans text-[10.5px] font-normal text-slate-500" title={r.subject}>
                            主题：{r.subject}
                          </div>
                        ) : null}
                        {r.confirmUrl ? (
                          <a
                            href={r.confirmUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-0.5 inline-block truncate font-sans text-[10.5px] font-semibold text-[#c2410c] underline underline-offset-2"
                          >
                            打开验证链接
                          </a>
                        ) : null}
                      </td>
                      <td className="px-2.5 py-2 text-[11px] text-slate-500">
                        {r.status === "done" ? (
                          <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            已出码
                          </span>
                        ) : r.status === "waiting" ? (
                          <span className="inline-flex items-center gap-1 text-amber-700">
                            {polling ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                            {r.message}
                          </span>
                        ) : expiredMeta ? (
                          <div
                            data-testid="batch-otp-expired-reason"
                            data-expired-reason={r.expiredReason ?? "expired"}
                            className="space-y-0.5"
                          >
                            <span
                              className={cn(
                                "inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold",
                                expiredMeta.tone === "rose"
                                  ? "bg-rose-50 text-rose-700"
                                  : expiredMeta.tone === "amber"
                                    ? "bg-amber-50 text-amber-800"
                                    : "bg-slate-100 text-slate-600"
                              )}
                            >
                              {expiredMeta.badge}
                            </span>
                            <p className="text-[10.5px] leading-4 text-slate-500">{expiredMeta.message}</p>
                          </div>
                        ) : errorMeta ? (
                          <div
                            data-testid="batch-otp-error-row"
                            data-error-kind={r.errorKind ?? "api"}
                            className="space-y-0.5"
                          >
                            <span
                              className={cn(
                                "inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold",
                                errorMeta.tone === "amber"
                                  ? "bg-amber-50 text-amber-800"
                                  : "bg-rose-50 text-rose-700"
                              )}
                            >
                              {errorMeta.badge}
                            </span>
                            <p className="text-[10.5px] leading-4 text-slate-600">{r.message}</p>
                          </div>
                        ) : (
                          <span>{r.message}</span>
                        )}
                      </td>
                      <td className="px-2.5 py-2 text-right">
                        {r.code ? (
                          <button
                            type="button"
                            onClick={async () => {
                              if (await copyToolText(r.code)) toast.success(`已复制验证码 ${r.code}`);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono font-black text-emerald-700"
                          >
                            {r.code}
                            <ClipboardCopy className="h-3 w-3" />
                          </button>
                        ) : expiredMeta ? (
                          <span className="inline-flex rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10.5px] font-medium text-slate-400">
                            已停用
                          </span>
                        ) : r.status === "error" && r.errorKind === "format" ? (
                          <span className="inline-flex rounded-lg border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10.5px] font-medium text-amber-700">
                            需修正
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleRefreshSingle(r)}
                            className="inline-flex items-center gap-1 rounded-lg border border-orange-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-[#c2410c] hover:bg-orange-50"
                          >
                            <RefreshCw className="h-3 w-3" />
                            单刷
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </ToolGlassModalShell>
  );
}
