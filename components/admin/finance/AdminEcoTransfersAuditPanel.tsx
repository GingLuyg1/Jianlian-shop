"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Search, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

type EcoAuditRow = {
  id: string;
  transferId: string;
  userId: string;
  maskedEmail: string;
  targetSite: string;
  fundSource: string;
  amountCents: number;
  amountCny: number;
  status: string;
  hubSubmitted: boolean;
  hubSubmittedAt: string | null;
  hubSubmitAttempts: number;
  hubLastError: string | null;
  dstLedgerId: string | null;
  debitTransactionNo: string | null;
  refundTransactionNo: string | null;
  refundReason: string | null;
  createdAt: string | null;
  terminalAt: string | null;
};

type EcoAuditResponse = {
  ok?: boolean;
  schemaReady?: boolean;
  readOnly?: boolean;
  page?: number;
  pageSize?: number;
  total?: number;
  rows?: EcoAuditRow[];
  error?: string;
};

const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  pending_audit: {
    label: "人工审核中",
    className: "border-orange-200 bg-orange-50 text-orange-700",
  },
  completed: {
    label: "已完成入账",
    className: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  rejected_refunded: {
    label: "驳回已退回",
    className: "border-rose-200 bg-rose-50 text-rose-700",
  },
  expired_refunded: {
    label: "超时已退回",
    className: "border-amber-200 bg-amber-50 text-amber-800",
  },
};

function formatTargetSite(site: string): string {
  if (site === "weavetok") return "Weave Tok";
  if (site === "naifuair") return "奶芙云";
  return site || "—";
}

function formatFundSource(source: string): string {
  if (source === "paid_balance") return "实充可用余额";
  if (source === "matured_commission") return "满 72h 可转返佣";
  return source || "—";
}

function formatTime(iso: string | null): string {
  if (!iso) return "—";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function AdminEcoTransfersAuditPanel() {
  const [rows, setRows] = useState<EcoAuditRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [statusFilter, setStatusFilter] = useState("all");
  const [targetSiteFilter, setTargetSiteFilter] = useState("all");
  const [fundSourceFilter, setFundSourceFilter] = useState("all");
  const [keywordInput, setKeywordInput] = useState("");
  const [appliedKeyword, setAppliedKeyword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [schemaReady, setSchemaReady] = useState(true);

  const loadRows = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (targetSiteFilter !== "all") params.set("targetSite", targetSiteFilter);
      if (fundSourceFilter !== "all") params.set("fundSource", fundSourceFilter);
      if (appliedKeyword) params.set("q", appliedKeyword);

      const res = await fetch(`/api/admin/eco-transfers?${params.toString()}`, {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => null)) as EcoAuditResponse | null;
      if (!res.ok || !data) {
        throw new Error(data?.error || "读取跨站划转只读审计流水失败");
      }
      setSchemaReady(data.schemaReady !== false);
      setRows(Array.isArray(data.rows) ? data.rows : []);
      setTotal(typeof data.total === "number" ? data.total : 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : "读取跨站划转只读审计流水失败");
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, targetSiteFilter, fundSourceFilter, appliedKeyword]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <Card className="flex min-h-0 flex-1 flex-col overflow-hidden border border-slate-200 shadow-none">
      <CardHeader className="flex shrink-0 flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-4 w-4 text-primary" />
            <span>跨站余额划转只读审计</span>
            <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600">
              纯只读 · 无资金操作入口
            </span>
          </CardTitle>
          <p className="mt-0.5 text-xs text-slate-500">
            实时审计建联站单向转出至 Weave Tok / 奶芙云的冻结、入账与退回流水（邮箱已强制脱敏，共 {total} 笔）
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void loadRows()}
          disabled={loading}
          className="h-8 gap-1.5 text-xs"
        >
          <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
          刷新审计流水
        </Button>
      </CardHeader>

      <CardContent className="flex min-h-0 flex-1 flex-col gap-3 px-4 pb-4 pt-0">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="审核状态筛选"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          >
            <option value="all">全部审核状态</option>
            <option value="pending_audit">人工审核中</option>
            <option value="completed">已完成入账</option>
            <option value="rejected_refunded">驳回已退回</option>
            <option value="expired_refunded">超时已退回</option>
          </select>

          <select
            aria-label="目标站点筛选"
            value={targetSiteFilter}
            onChange={(e) => {
              setTargetSiteFilter(e.target.value);
              setPage(1);
            }}
            className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          >
            <option value="all">全部目标站点</option>
            <option value="weavetok">Weave Tok</option>
            <option value="naifuair">奶芙云</option>
          </select>

          <select
            aria-label="资金来源筛选"
            value={fundSourceFilter}
            onChange={(e) => {
              setFundSourceFilter(e.target.value);
              setPage(1);
            }}
            className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          >
            <option value="all">全部资金来源</option>
            <option value="paid_balance">实充可用余额</option>
            <option value="matured_commission">满 72h 可转返佣</option>
          </select>

          <form
            className="flex flex-1 items-center gap-1.5 sm:max-w-xs"
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedKeyword(keywordInput.trim());
              setPage(1);
            }}
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <Input
                value={keywordInput}
                onChange={(e) => setKeywordInput(e.target.value)}
                placeholder="搜单号 / 邮箱 / 流水号"
                className="h-8 pl-8 text-xs"
              />
            </div>
            <Button type="submit" variant="secondary" size="sm" className="h-8 text-xs">
              查询
            </Button>
          </form>
        </div>

        {!schemaReady ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            数据库尚未初始化跨站划转表（eco_transfer_out），当前展示为空。
          </div>
        ) : null}

        {error ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        ) : null}

        <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-slate-200">
          <Table>
            <TableHeader>
              <TableRow className="bg-slate-50/80 text-xs">
                <TableHead className="whitespace-nowrap">划转单号</TableHead>
                <TableHead className="whitespace-nowrap">目标站</TableHead>
                <TableHead className="whitespace-nowrap">脱敏邮箱</TableHead>
                <TableHead className="whitespace-nowrap">资金来源</TableHead>
                <TableHead className="whitespace-nowrap text-right">金额 (CNY)</TableHead>
                <TableHead className="whitespace-nowrap">审核状态</TableHead>
                <TableHead className="whitespace-nowrap">提交 / 终态时间</TableHead>
                <TableHead className="whitespace-nowrap">退回原因 / 备注</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-10 text-center text-xs text-slate-500">
                    正在加载跨站划转只读审计流水...
                  </TableCell>
                </TableRow>
              ) : rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-10 text-center text-xs text-slate-500">
                    暂无符合条件的跨站划转记录
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => {
                  const badge = STATUS_BADGE[row.status] ?? {
                    label: row.status || "未知",
                    className: "border-slate-200 bg-slate-50 text-slate-700",
                  };
                  return (
                    <TableRow key={row.id || row.transferId} className="text-xs">
                      <TableCell className="font-mono text-[11px] text-slate-800">
                        <div>{row.transferId}</div>
                        {row.debitTransactionNo ? (
                          <div className="text-[10px] text-slate-400">扣款：{row.debitTransactionNo}</div>
                        ) : null}
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-medium text-slate-800">
                        {formatTargetSite(row.targetSite)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-[11px] text-slate-700">
                        {row.maskedEmail}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-slate-600">
                        {formatFundSource(row.fundSource)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right font-mono font-semibold tabular-nums text-slate-900">
                        ¥{Number(row.amountCny || row.amountCents / 100).toFixed(2)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <span
                          className={cn(
                            "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium",
                            badge.className,
                          )}
                        >
                          {badge.label}
                        </span>
                        {row.status === "pending_audit" && !row.hubSubmitted ? (
                          <div className="mt-0.5 text-[10px] text-amber-700">待重试同步枢纽</div>
                        ) : null}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-[11px] text-slate-600">
                        <div>提交：{formatTime(row.createdAt)}</div>
                        <div className="text-slate-400">终态：{formatTime(row.terminalAt)}</div>
                      </TableCell>
                      <TableCell className="max-w-[220px] truncate text-[11px] text-slate-600" title={row.refundReason || row.hubLastError || row.dstLedgerId || ""}>
                        {row.refundReason
                          ? row.refundReason
                          : row.dstLedgerId
                            ? `目标入账单：${row.dstLedgerId}`
                            : row.hubLastError
                              ? `同步告警：${row.hubLastError}`
                              : "—"}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        <div className="flex shrink-0 items-center justify-between text-xs text-slate-500">
          <span>
            第 {page} / {totalPages} 页（共 {total} 条）
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-xs"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              上一页
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-xs"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              下一页
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
