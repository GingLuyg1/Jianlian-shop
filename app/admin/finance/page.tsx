"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  ExternalLink,
  Landmark,
  Link2,
  Loader2,
  Lock,
  PencilLine,
  RefreshCcw,
  SlidersHorizontal,
} from "lucide-react";
import { toast } from "sonner";

import AdminEmptyState from "@/components/admin/AdminEmptyState";
import AdminErrorState from "@/components/admin/AdminErrorState";
import AdminPageShell from "@/components/admin/AdminPageShell";
import AdminEcoTransfersAuditPanel from "@/components/admin/finance/AdminEcoTransfersAuditPanel";
import AdminReportsWorkspace from "@/components/admin/reports/AdminReportsWorkspace";
import {
  AdminDateRangeFilter,
  getPresetDateRange,
  type DashboardDateFilterValue,
} from "@/components/admin/dashboard/AdminDateRangeFilter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { FinanceProductCostRow } from "@/lib/admin/finance-cost";
import type { RefundBreakdownSummary } from "@/lib/refunds/refund-breakdown";
import {
  FINANCE_CHANNEL_ORDER,
  type FinanceChannelCode,
  type FinanceChannelFeeConfig,
} from "@/lib/finance/channel-fee-config";
import { cn } from "@/lib/utils";

const BUSINESS_TIME_ZONE = "Asia/Shanghai";

function formatBusinessDateKey(dateOrIso: Date | string) {
  const dt = typeof dateOrIso === "string" ? new Date(dateOrIso) : dateOrIso;
  if (Number.isNaN(dt.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: BUSINESS_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(dt);
  const year = parts.find((p) => p.type === "year")?.value ?? "";
  const month = parts.find((p) => p.type === "month")?.value ?? "";
  const day = parts.find((p) => p.type === "day")?.value ?? "";
  return year && month && day ? `${year}-${month}-${day}` : "";
}

type ChannelStatRow = {
  code: string;
  label: string;
  feeRate: number;
  weightedRate?: number;
  gatewayRate?: number;
  invoiceRate?: number;
  withdrawalRate?: number;
  buyerRate?: number;
  merchantSubsidyRate?: number;
  note?: string;
  count: number;
  lockedCount?: number;
  amount: number;
  fee: number;
  net: number;
};

type FeeDraftEntry = {
  code: FinanceChannelCode;
  label: string;
  gatewayPct: string;
  invoicePct: string;
  withdrawalPct: string;
  buyerPct: string;
  subsidyPct: string;
  effectiveLossPct: string;
};

type FinanceSummaryMetrics = {
  rangeGmv: number;
  rangeRechargeAmount: number;
  totalRevenue: number;
  balancePaidAmount: number;
  paidOrderCount: number;
  paidRechargeCount: number;
  totalCost: number;
  grossProfit: number;
  grossMargin: string;
  gatewayFee: number;
  netProfit: number;
  unconfiguredCostItemCount: number;
  productCostRows: FinanceProductCostRow[];
  channelStats: ChannelStatRow[];
  refundStats?: RefundBreakdownSummary;
};

const EMPTY_SUMMARY_METRICS: FinanceSummaryMetrics = {
  rangeGmv: 0,
  rangeRechargeAmount: 0,
  totalRevenue: 0,
  balancePaidAmount: 0,
  paidOrderCount: 0,
  paidRechargeCount: 0,
  totalCost: 0,
  grossProfit: 0,
  grossMargin: "0.0%",
  gatewayFee: 0,
  netProfit: 0,
  unconfiguredCostItemCount: 0,
  productCostRows: [],
  channelStats: [
    { code: "alipay", label: "支付宝", feeRate: 0.01, gatewayRate: 0.03, invoiceRate: 0, withdrawalRate: 0.01, buyerRate: 0.03, merchantSubsidyRate: 0, count: 0, lockedCount: 0, amount: 0, fee: 0, net: 0 },
    { code: "alipay_invoice", label: "支付宝开票", feeRate: 0.01, gatewayRate: 0.03, invoiceRate: 0.05, withdrawalRate: 0.01, buyerRate: 0.08, merchantSubsidyRate: 0, count: 0, lockedCount: 0, amount: 0, fee: 0, net: 0 },
    { code: "wechat", label: "微信支付", feeRate: 0.01, gatewayRate: 0.045, invoiceRate: 0, withdrawalRate: 0.01, buyerRate: 0.045, merchantSubsidyRate: 0, count: 0, lockedCount: 0, amount: 0, fee: 0, net: 0 },
    { code: "usdt_trc20", label: "USDT-TRC20", feeRate: 0, gatewayRate: 0, invoiceRate: 0, withdrawalRate: 0, buyerRate: 0, merchantSubsidyRate: 0, count: 0, lockedCount: 0, amount: 0, fee: 0, net: 0 },
    { code: "usdt_bep20", label: "USDT-BEP20", feeRate: 0, gatewayRate: 0, invoiceRate: 0, withdrawalRate: 0, buyerRate: 0, merchantSubsidyRate: 0, count: 0, lockedCount: 0, amount: 0, fee: 0, net: 0 },
  ],
};

function formatPct(rate: number | undefined): string {
  const n = Number(rate ?? 0) * 100;
  return `${Number.isFinite(n) ? Number(n.toFixed(2)) : 0}%`;
}

function formatMoney(amount: number) {
  return `¥${amount.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function AdminFinancePage() {
  const searchParams = useSearchParams();
  const [workspaceTab, setWorkspaceTab] = useState<"finance" | "reports">(() =>
    searchParams.get("tab") === "reports" ? "reports" : "finance"
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [summaryWarnings, setSummaryWarnings] = useState<string[]>([]);
  const [summaryTruncated, setSummaryTruncated] = useState(false);
  const [dateFilter, setDateFilter] = useState<DashboardDateFilterValue>(() => getPresetDateRange("today"));
  const [summaryData, setSummaryData] = useState<FinanceSummaryMetrics>(EMPTY_SUMMARY_METRICS);
  const [feeConfig, setFeeConfig] = useState<FinanceChannelFeeConfig | null>(null);
  const [feeDialogOpen, setFeeDialogOpen] = useState(false);
  const [feeDialogSaving, setFeeDialogSaving] = useState(false);
  const [feeDialogError, setFeeDialogError] = useState("");
  const [feeDrafts, setFeeDrafts] = useState<FeeDraftEntry[]>([]);
  const [feeNoteDraft, setFeeNoteDraft] = useState("");
  const [productSortBy, setProductSortBy] = useState<"sales" | "profit" | "margin" | "cost">("sales");
  const summaryAbortRef = useRef<AbortController | null>(null);

  const [editingCostRow, setEditingCostRow] = useState<FinanceProductCostRow | null>(null);
  const [costDialogLoading, setCostDialogLoading] = useState(false);
  const [costDialogSaving, setCostDialogSaving] = useState(false);
  const [costDialogError, setCostDialogError] = useState("");
  const [unifiedCostInput, setUnifiedCostInput] = useState("");
  const [skuCostDrafts, setSkuCostDrafts] = useState<
    Array<{
      id: string;
      title: string;
      price: number;
      status: string;
      costInput: string;
      isSoldInPeriod: boolean;
    }>
  >([]);

  useEffect(() => {
    const tabParam = searchParams.get("tab");
    if (tabParam === "reports") setWorkspaceTab("reports");
    else if (tabParam === "finance") setWorkspaceTab("finance");
  }, [searchParams]);

  const fromDateStr = formatBusinessDateKey(dateFilter.from);
  const toDateStr = formatBusinessDateKey(dateFilter.to);

  const loadFinanceData = useCallback(async (fromKey?: string, toKey?: string) => {
    const targetFrom = fromKey || fromDateStr;
    const targetTo = toKey || toDateStr;
    if (!targetFrom || !targetTo) return;

    summaryAbortRef.current?.abort();
    const controller = new AbortController();
    summaryAbortRef.current = controller;

    setLoading(true);
    setError("");

    try {
      const res = await fetch(
        `/api/admin/finance/summary?from=${encodeURIComponent(targetFrom)}&to=${encodeURIComponent(targetTo)}`,
        { cache: "no-store", signal: controller.signal }
      );
      const payload = (await res.json().catch(() => null)) as
        | {
            metrics?: FinanceSummaryMetrics;
            feeConfig?: FinanceChannelFeeConfig;
            truncated?: boolean;
            warnings?: string[];
            error?: string;
          }
        | null;

      if (!res.ok || !payload?.metrics) {
        throw new Error(payload?.error || "财务数据读取失败，请检查权限或网络后重试。");
      }

      if (controller.signal.aborted) return;
      setSummaryData(payload.metrics);
      if (payload.feeConfig) setFeeConfig(payload.feeConfig);
      setSummaryTruncated(Boolean(payload.truncated));
      setSummaryWarnings(Array.isArray(payload.warnings) ? payload.warnings : []);
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") return;
      console.error("[AdminFinance] load error", err);
      setError(err instanceof Error ? err.message : "财务数据读取失败，请检查网络后重试。");
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [fromDateStr, toDateStr]);

  useEffect(() => {
    void loadFinanceData(fromDateStr, toDateStr);
    return () => {
      summaryAbortRef.current?.abort();
    };
  }, [fromDateStr, loadFinanceData, toDateStr]);

  const openCostEditor = useCallback(async (row: FinanceProductCostRow) => {
    if (!row.productId) {
      toast.error("该历史订单未关联商品 ID，无法自动同步到商品管理");
      return;
    }
    setEditingCostRow(row);
    setCostDialogError("");
    setCostDialogLoading(true);
    setUnifiedCostInput(row.cost !== null ? String(Number(row.cost.toFixed(4))) : "");
    setSkuCostDrafts([]);

    try {
      const res = await fetch(
        `/api/admin/finance/product-cost?productId=${encodeURIComponent(row.productId)}`,
        { cache: "no-store" }
      );
      const payload = (await res.json().catch(() => null)) as {
        error?: string;
        product?: { costPriceCny: number | null };
        skus?: Array<{ id: string; title: string; price: number; status: string; costPriceCny: number | null }>;
      } | null;

      if (!res.ok || !payload) {
        throw new Error(payload?.error || "读取商品成本信息失败");
      }

      const soldSkuSet = new Set(row.skuIds);
      const skus = Array.isArray(payload.skus) ? payload.skus : [];
      const fallbackProdCost = payload.product?.costPriceCny ?? null;

      if (skus.length === 1) {
        const current = skus[0].costPriceCny ?? fallbackProdCost;
        setUnifiedCostInput(current !== null ? String(current) : "");
      } else if (fallbackProdCost !== null) {
        setUnifiedCostInput(String(fallbackProdCost));
      } else if (skus.length > 1) {
        const firstSoldCost = skus.find((s) => soldSkuSet.has(s.id) && s.costPriceCny !== null)?.costPriceCny;
        if (firstSoldCost !== undefined && firstSoldCost !== null) {
          setUnifiedCostInput(String(firstSoldCost));
        }
      }

      setSkuCostDrafts(
        skus.map((sku) => ({
          id: sku.id,
          title: sku.title,
          price: sku.price,
          status: sku.status,
          costInput: sku.costPriceCny !== null ? String(sku.costPriceCny) : "",
          isSoldInPeriod: soldSkuSet.has(sku.id),
        }))
      );
    } catch (err) {
      setCostDialogError(err instanceof Error ? err.message : "读取商品成本失败");
    } finally {
      setCostDialogLoading(false);
    }
  }, []);

  const handleApplyUnifiedCostToAllSkus = useCallback(() => {
    const trimmed = unifiedCostInput.trim();
    if (trimmed !== "") {
      const n = Number(trimmed);
      if (!Number.isFinite(n) || n < 0) {
        setCostDialogError("请输入大于等于 0 的有效成本金额");
        return;
      }
    }
    setCostDialogError("");
    setSkuCostDrafts((prev) => prev.map((sku) => ({ ...sku, costInput: trimmed })));
  }, [unifiedCostInput]);

  const handleSaveProductCost = useCallback(async () => {
    if (!editingCostRow?.productId) return;
    setCostDialogError("");

    const isMultiSku = skuCostDrafts.length > 1;
    let payloadBody: Record<string, unknown>;

    if (isMultiSku) {
      const skuUpdates: Array<{ skuId: string; costPriceCny: number | null }> = [];
      for (const sku of skuCostDrafts) {
        const trimmed = sku.costInput.trim();
        if (trimmed === "") {
          skuUpdates.push({ skuId: sku.id, costPriceCny: null });
        } else {
          const parsed = Number(trimmed);
          if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1_000_000) {
            setCostDialogError(`规格「${sku.title}」的成本必须是 0 到 1,000,000 之间的有效数字`);
            return;
          }
          skuUpdates.push({ skuId: sku.id, costPriceCny: Number(parsed.toFixed(4)) });
        }
      }

      const trimmedUnified = unifiedCostInput.trim();
      let productCost: number | null | undefined = undefined;
      if (trimmedUnified !== "") {
        const parsed = Number(trimmedUnified);
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1_000_000) {
          setCostDialogError("商品默认成本必须是 0 到 1,000,000 之间的有效数字");
          return;
        }
        productCost = Number(parsed.toFixed(4));
      }

      payloadBody = {
        productId: editingCostRow.productId,
        ...(productCost !== undefined ? { costPriceCny: productCost } : {}),
        skuUpdates,
      };
    } else {
      const trimmed = unifiedCostInput.trim();
      let costValue: number | null = null;
      if (trimmed !== "") {
        const parsed = Number(trimmed);
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1_000_000) {
          setCostDialogError("单位成本必须是 0 到 1,000,000 之间的有效数字");
          return;
        }
        costValue = Number(parsed.toFixed(4));
      }
      payloadBody = {
        productId: editingCostRow.productId,
        costPriceCny: costValue,
        applyToAllSkus: true,
      };
    }

    setCostDialogSaving(true);
    try {
      const res = await fetch("/api/admin/finance/product-cost", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payloadBody),
      });
      const result = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        updatedSkuCount?: number;
      } | null;

      if (!res.ok || !result?.ok) {
        throw new Error(result?.error || "成本保存失败，请重试");
      }

      await loadFinanceData(fromDateStr, toDateStr);

      const skuSuffix = result.updatedSkuCount && result.updatedSkuCount > 0
        ? `（已同步更新 ${result.updatedSkuCount} 个商品规格）`
        : "";
      toast.success(`「${editingCostRow.name}」成本已写入并关联商品管理${skuSuffix}`);
      setEditingCostRow(null);
    } catch (err) {
      setCostDialogError(err instanceof Error ? err.message : "保存失败，请重试");
    } finally {
      setCostDialogSaving(false);
    }
  }, [editingCostRow, fromDateStr, loadFinanceData, skuCostDrafts, toDateStr, unifiedCostInput]);

  const openFeeConfigEditor = useCallback(() => {
    const drafts: FeeDraftEntry[] = FINANCE_CHANNEL_ORDER.map((code) => {
      const cfg = feeConfig?.channels?.[code];
      const stat = summaryData.channelStats.find((s) => s.code === code);
      const toPct = (v: number | undefined) => String(Number(((v ?? 0) * 100).toFixed(2)));
      return {
        code,
        label: cfg?.label ?? stat?.label ?? code,
        gatewayPct: toPct(cfg?.gatewayRate ?? stat?.gatewayRate ?? 0),
        invoicePct: toPct(cfg?.invoiceRate ?? stat?.invoiceRate ?? 0),
        withdrawalPct: toPct(cfg?.withdrawalRate ?? stat?.withdrawalRate ?? 0),
        buyerPct: toPct(cfg?.buyerRate ?? stat?.buyerRate ?? 0),
        subsidyPct: toPct(cfg?.merchantSubsidyRate ?? stat?.merchantSubsidyRate ?? 0),
        effectiveLossPct: toPct(cfg?.effectiveLossRate ?? stat?.feeRate ?? 0),
      };
    });
    setFeeDrafts(drafts);
    setFeeNoteDraft("");
    setFeeDialogError("");
    setFeeDialogOpen(true);
  }, [feeConfig, summaryData.channelStats]);

  const handleSaveFeeConfig = useCallback(async () => {
    if (feeDialogSaving) return;
    const channelsPayload: Record<string, Record<string, number>> = {};
    for (const row of feeDrafts) {
      const parsePct = (raw: string, fieldName: string, allowNegative = false) => {
        const n = Number(raw);
        const minPct = allowNegative ? -50 : 0;
        if (!Number.isFinite(n) || n < minPct || n > 50) {
          throw new Error(`${row.label} 的「${fieldName}」必须在 ${minPct} ~ 50 之间`);
        }
        return Number((n / 100).toFixed(6));
      };
      try {
        channelsPayload[row.code] = {
          gatewayRate: parsePct(row.gatewayPct, "通道费率"),
          invoiceRate: parsePct(row.invoicePct, "发票税费"),
          withdrawalRate: parsePct(row.withdrawalPct, "提现费率"),
          buyerRate: parsePct(row.buyerPct, "客户承担"),
          merchantSubsidyRate: parsePct(row.subsidyPct, "商户补贴"),
          effectiveLossRate: parsePct(row.effectiveLossPct, "核算损耗率", true),
        };
      } catch (err) {
        setFeeDialogError(err instanceof Error ? err.message : "费率格式无效");
        return;
      }
    }

    setFeeDialogSaving(true);
    setFeeDialogError("");
    try {
      const res = await fetch("/api/admin/finance/fee-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channels: channelsPayload,
          note: feeNoteDraft.trim() || undefined,
        }),
      });
      const payload = (await res.json().catch(() => null)) as {
        ok?: boolean;
        config?: FinanceChannelFeeConfig;
        message?: string;
        error?: string;
      } | null;
      if (!res.ok || !payload?.ok) {
        throw new Error(payload?.error || "保存费率配置失败，请确认具备超级管理员权限");
      }
      if (payload.config) setFeeConfig(payload.config);
      toast.success(payload.message || "费率配置已保存，仅对后续新单生效");
      setFeeDialogOpen(false);
      await loadFinanceData(fromDateStr, toDateStr);
    } catch (err) {
      setFeeDialogError(err instanceof Error ? err.message : "保存失败，请稍后重试");
    } finally {
      setFeeDialogSaving(false);
    }
  }, [feeDialogSaving, feeDrafts, feeNoteDraft, fromDateStr, loadFinanceData, toDateStr]);

  const periodLabel =
    dateFilter.preset === "today"
      ? "今日"
      : dateFilter.preset === "yesterday"
        ? "昨日"
        : dateFilter.preset === "7d"
          ? "近 7 天"
          : dateFilter.preset === "30d"
            ? "近 30 天"
            : "所选时段";

  const metrics = useMemo(() => {
    const productList = [...summaryData.productCostRows].sort((a, b) => {
      if (productSortBy === "profit") return b.profit - a.profit;
      if (productSortBy === "margin") return b.marginNumber - a.marginNumber;
      if (productSortBy === "cost") return b.totalCost - a.totalCost;
      return b.salesAmount - a.salesAmount;
    });

    return {
      ...summaryData,
      productList,
    };
  }, [productSortBy, summaryData]);

  return (
    <AdminPageShell
      variant="v2"
      title="财务与报表"
      description="统一查看去重现金流入、已售商品成本毛利、渠道通道费（USDT 0% 费率），以及经营报表与 10 类 CSV 导出。"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setWorkspaceTab("finance")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium transition-colors",
                workspaceTab === "finance" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
              )}
            >
              <Landmark className="h-3.5 w-3.5" />
              财务成本与对账
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceTab("reports")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium transition-colors",
                workspaceTab === "reports" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
              )}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              经营报表与导出
            </button>
          </div>
          {workspaceTab === "finance" ? (
            <Button variant="outline" size="sm" onClick={() => void loadFinanceData(fromDateStr, toDateStr)} disabled={loading}>
              {loading ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RefreshCcw className="mr-1.5 h-3.5 w-3.5" />}
              刷新
            </Button>
          ) : null}
        </div>
      }
    >
      {workspaceTab === "reports" ? (
        <AdminReportsWorkspace embedded />
      ) : error ? (
        <AdminErrorState description={error} onRetry={() => void loadFinanceData(fromDateStr, toDateStr)} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden pb-1 h-[calc(100vh-var(--admin-header-height)-36px)]">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/95 p-3 shadow-sm">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-orange-50 text-orange-600">
                <Landmark className="h-4 w-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-slate-900">财务经营总览</h2>
                  <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
                    {periodLabel}
                  </span>
                  {summaryTruncated ? (
                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">
                      数据量超限，建议缩短日期范围
                    </span>
                  ) : null}
                </div>
                <div className="text-xs text-slate-500">
                  {fromDateStr} ~ {toDateStr} · 服务端全量聚合对账
                  {summaryWarnings.length > 0 ? ` · 提示：${summaryWarnings.join("；")}` : ""}
                </div>
              </div>
            </div>
            <AdminDateRangeFilter value={dateFilter} onChange={setDateFilter} />
          </div>

          <div className="grid shrink-0 grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-6">
            <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
              <div className="text-xs text-slate-500">去重实收现金流入</div>
              <div className="mt-1 text-lg font-bold tabular-nums text-slate-900">
                {loading ? "…" : formatMoney(metrics.totalRevenue)}
              </div>
              <div className="mt-0.5 text-[10px] text-slate-400">
                GMV {formatMoney(metrics.rangeGmv)} − 余额支付 {formatMoney(metrics.balancePaidAmount)} + 成功充值 {formatMoney(metrics.rangeRechargeAmount)}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
              <div className="text-xs text-slate-500">已售商品采购成本</div>
              <div className="mt-1 text-lg font-bold tabular-nums text-slate-900">
                {loading ? "…" : formatMoney(metrics.totalCost)}
              </div>
              <div className="mt-0.5 text-[10px] text-slate-400">
                {metrics.unconfiguredCostItemCount > 0
                  ? `含 ${metrics.unconfiguredCostItemCount} 款未填成本商品`
                  : "按上游实际采购价 / SKU 底价核算"}
              </div>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 shadow-sm">
              <div className="text-xs font-medium text-emerald-800">预估商品毛利</div>
              <div className={cn("mt-1 text-lg font-bold tabular-nums", metrics.grossProfit < 0 ? "text-rose-600" : "text-emerald-700")}>
                {loading ? "…" : formatMoney(metrics.grossProfit)}
              </div>
              <div className="mt-0.5 text-[10px] text-emerald-600/80">
                订单 GMV - 商品采购成本
              </div>
            </div>

            <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3 shadow-sm">
              <div className="text-xs font-medium text-blue-800">综合毛利率</div>
              <div className={cn("mt-1 text-lg font-bold tabular-nums", metrics.grossProfit < 0 ? "text-rose-600" : "text-blue-700")}>
                {loading ? "…" : metrics.grossMargin}
              </div>
              <div className="mt-0.5 text-[10px] text-blue-600/80">
                商品毛利 / 订单 GMV
              </div>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3 shadow-sm">
              <div className="flex items-center justify-between gap-1 text-xs font-medium text-amber-800">
                <span>通道与提现损耗</span>
                <span className="inline-flex items-center gap-0.5 rounded bg-amber-100/80 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                  <Lock className="h-2.5 w-2.5" />
                  按单锁价
                </span>
              </div>
              <div className={cn("mt-1 text-lg font-bold tabular-nums", metrics.gatewayFee < 0 ? "text-emerald-700" : "text-amber-700")}>
                {loading ? "…" : metrics.gatewayFee < 0 ? `盈余 +${formatMoney(Math.abs(metrics.gatewayFee))}` : formatMoney(metrics.gatewayFee)}
              </div>
              <div className="mt-0.5 text-[10px] text-amber-600/80">
                {(() => {
                  const aliEff = feeConfig?.channels?.alipay?.effectiveLossRate ?? 0.01;
                  const wxEff = feeConfig?.channels?.wechat?.effectiveLossRate ?? 0.01;
                  const aliLabel = aliEff < 0 ? `我吃${formatPct(Math.abs(aliEff))}` : `我出${formatPct(aliEff)}`;
                  const wxLabel = wxEff < 0 ? `我吃${formatPct(Math.abs(wxEff))}` : `我出${formatPct(wxEff)}`;
                  return `支付宝${formatPct(feeConfig?.channels?.alipay?.buyerRate ?? 0.03)}/开票${formatPct(feeConfig?.channels?.alipay_invoice?.buyerRate ?? 0.08)}(${aliLabel}) · 微信${formatPct(feeConfig?.channels?.wechat?.buyerRate ?? 0.045)}(${wxLabel})，余额/USDT ¥0`;
                })()}
              </div>
            </div>

            <div className="rounded-xl border border-emerald-300 bg-gradient-to-br from-emerald-100/60 to-white p-3 shadow-sm">
              <div className="text-xs font-semibold text-emerald-900">预估净利润</div>
              <div className={cn("mt-1 text-lg font-bold tabular-nums", metrics.netProfit < 0 ? "text-rose-600" : "text-emerald-800")}>
                {loading ? "…" : formatMoney(metrics.netProfit)}
              </div>
              <div className="mt-0.5 text-[10px] text-emerald-700/80">
                扣除采购成本与通道手续费
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200/70 bg-rose-50/40 px-3.5 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-700">
              <span className="font-semibold text-rose-800">
                {periodLabel}退款统计：{loading ? "…" : formatMoney(metrics.refundStats?.totalAmount ?? 0)}
                <span className="ml-1 font-normal text-rose-600">({metrics.refundStats?.totalCount ?? 0} 笔)</span>
              </span>
              <span>
                退回平台余额：<strong className="tabular-nums text-orange-700">{formatMoney(metrics.refundStats?.balanceAmount ?? 0)}</strong>
                <span className="ml-0.5 text-slate-400">({metrics.refundStats?.balanceCount ?? 0} 笔)</span>
              </span>
              <span>
                支付宝原路退回：<strong className="tabular-nums text-sky-700">{formatMoney(metrics.refundStats?.alipayAmount ?? 0)}</strong>
                <span className="ml-0.5 text-slate-400">({metrics.refundStats?.alipayCount ?? 0} 笔)</span>
              </span>
              <span>
                微信原路退回：<strong className="tabular-nums text-emerald-700">{formatMoney(metrics.refundStats?.wechatAmount ?? 0)}</strong>
                <span className="ml-0.5 text-slate-400">({metrics.refundStats?.wechatCount ?? 0} 笔)</span>
              </span>
              {(metrics.refundStats?.otherCount ?? 0) > 0 ? (
                <span>
                  其他外部退回：<strong className="tabular-nums text-slate-800">{formatMoney(metrics.refundStats?.otherAmount ?? 0)}</strong>
                  <span className="ml-0.5 text-slate-400">({metrics.refundStats?.otherCount ?? 0} 笔)</span>
                </span>
              ) : null}
            </div>
            <Link href="/admin/refunds" className="inline-flex items-center gap-1 font-medium text-rose-700 hover:underline">
              查看退款明细
              <ExternalLink className="h-3 w-3" />
            </Link>
          </div>

          <Tabs defaultValue="products" className="flex min-h-0 flex-1 flex-col space-y-2">
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
              <TabsList className="bg-slate-100 p-1">
                <TabsTrigger value="products">已售商品成本与毛利明细</TabsTrigger>
                <TabsTrigger value="channels">支付渠道交易与通道费</TabsTrigger>
                <TabsTrigger value="recharge">充值流水与资金沉淀</TabsTrigger>
                <TabsTrigger value="eco-transfers">跨站划转只读审计</TabsTrigger>
              </TabsList>
              <div className="text-xs text-slate-400">
                🔒 安全提示：产品成本与原价数据仅在管理员后台财务与商品编辑页呈现，前台买家端不可见。
              </div>
            </div>

            <TabsContent value="products" className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden mt-0">
              <Card className="flex min-h-0 flex-1 flex-col overflow-hidden border border-slate-200 shadow-none">
                <CardHeader className="flex shrink-0 flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle className="text-base">已售商品成本与利润测算表</CardTitle>
                    <p className="text-xs text-slate-500">
                      {periodLabel}共有 {metrics.productList.length} 款商品产生成交，成本基于 SKU 原价/供货底价核算
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-500">排序：</span>
                    <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                      {(
                        [
                          { key: "sales", label: "销售额" },
                          { key: "profit", label: "毛利额" },
                          { key: "margin", label: "毛利率" },
                          { key: "cost", label: "总成本" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => setProductSortBy(opt.key)}
                          className={cn(
                            "rounded px-2 py-0.5 text-xs font-medium transition-colors",
                            productSortBy === opt.key ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="min-h-0 flex-1 overflow-y-auto px-4 pb-3 pt-0">
                  {loading ? (
                    <div className="space-y-2 py-4">
                      {Array.from({ length: 6 }).map((_, i) => (
                        <div key={i} className="h-10 animate-pulse rounded bg-slate-100" />
                      ))}
                    </div>
                  ) : metrics.productList.length === 0 ? (
                    <AdminEmptyState title="当前时段暂无已售商品数据" description="所选日期范围内暂无付款成功的商品订单记录。" />
                  ) : (
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow className="text-xs">
                            <TableHead className="min-w-[180px]">商品名称</TableHead>
                            <TableHead className="text-right whitespace-nowrap">成交均价</TableHead>
                            <TableHead className="text-right whitespace-nowrap">单位成本</TableHead>
                            <TableHead className="text-right whitespace-nowrap">销量</TableHead>
                            <TableHead className="text-right whitespace-nowrap">销售额</TableHead>
                            <TableHead className="text-right whitespace-nowrap">总成本</TableHead>
                            <TableHead className="text-right whitespace-nowrap">预估毛利</TableHead>
                            <TableHead className="text-right whitespace-nowrap">毛利率</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {metrics.productList.map((item) => (
                            <TableRow key={item.id} className="text-xs">
                              <TableCell className="max-w-[240px] font-medium text-slate-900" title={item.name}>
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="truncate">{item.name}</span>
                                  {item.productId ? (
                                    <Link
                                      href={`/admin/products?search=${encodeURIComponent(item.name)}`}
                                      title="在商品管理中查看该商品"
                                      className="shrink-0 text-slate-400 transition-colors hover:text-orange-600"
                                    >
                                      <ExternalLink className="h-3 w-3" />
                                    </Link>
                                  ) : null}
                                </div>
                              </TableCell>
                              <TableCell className="text-right tabular-nums text-slate-700">{formatMoney(item.price)}</TableCell>
                              <TableCell className="text-right tabular-nums text-slate-600">
                                {item.cost !== null ? (
                                  <div className="inline-flex items-center justify-end gap-1.5">
                                    <span>
                                      {formatMoney(item.cost)}
                                      {item.costSource === "supplier_actual" ? (
                                        <span className="ml-1 rounded bg-emerald-50 px-1 py-0.5 text-[10px] text-emerald-700">实采</span>
                                      ) : null}
                                    </span>
                                    {item.productId ? (
                                      <button
                                        type="button"
                                        onClick={() => void openCostEditor(item)}
                                        title="修改成本（同步至商品管理）"
                                        className="inline-flex items-center gap-0.5 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-600 transition-colors hover:border-orange-300 hover:bg-orange-50 hover:text-orange-700"
                                      >
                                        <PencilLine className="h-2.5 w-2.5" />
                                        修改
                                      </button>
                                    ) : null}
                                  </div>
                                ) : item.productId ? (
                                  <button
                                    type="button"
                                    onClick={() => void openCostEditor(item)}
                                    className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 transition-colors hover:border-orange-400 hover:bg-orange-100 hover:text-orange-900"
                                  >
                                    <PencilLine className="h-3 w-3" />
                                    写入成本
                                  </button>
                                ) : (
                                  <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-700">未填成本</span>
                                )}
                              </TableCell>
                              <TableCell className="text-right tabular-nums font-medium text-slate-900">{item.quantity}</TableCell>
                              <TableCell className="text-right tabular-nums text-blue-700 font-medium">{formatMoney(item.salesAmount)}</TableCell>
                              <TableCell className="text-right tabular-nums text-slate-700">{formatMoney(item.totalCost)}</TableCell>
                              <TableCell className={cn("text-right tabular-nums font-semibold", item.profit < 0 ? "text-rose-600" : "text-emerald-700")}>
                                {formatMoney(item.profit)}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                <span className={item.marginNumber < 0 ? "font-semibold text-rose-600" : item.marginNumber >= 30 ? "font-semibold text-emerald-700" : "text-slate-700"}>
                                  {item.margin}
                                </span>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="channels" className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden mt-0">
              <Card className="flex min-h-0 flex-1 flex-col overflow-hidden border border-slate-200 shadow-none">
                <CardHeader className="flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="text-base">支付渠道交易与通道损耗</CardTitle>
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                        <Lock className="h-3 w-3" />
                        费率 v{feeConfig?.version ?? 1} · 历史单已锁定
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {periodLabel}各渠道真实成交与按单锁定损耗测算；调整费率仅作用于后续新单，绝不回溯影响历史对账
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={openFeeConfigEditor}
                    className="h-8 gap-1.5 border-orange-200 bg-orange-50/60 text-xs font-semibold text-orange-800 hover:bg-orange-100/70"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    配置当前费率（仅对新单生效）
                  </Button>
                </CardHeader>
                <CardContent className="min-h-0 flex-1 overflow-y-auto px-4 pb-3 pt-0">
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow className="text-xs">
                          <TableHead className="min-w-[200px]">支付渠道与当前费率构成</TableHead>
                          <TableHead className="text-center whitespace-nowrap">新单我方实出</TableHead>
                          <TableHead className="text-center whitespace-nowrap">成交笔数</TableHead>
                          <TableHead className="text-right whitespace-nowrap">交易本金总额</TableHead>
                          <TableHead className="text-right whitespace-nowrap">按单锁定我方损耗</TableHead>
                          <TableHead className="text-right whitespace-nowrap">扣除损耗后净额</TableHead>
                          <TableHead className="text-center whitespace-nowrap">操作</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {metrics.channelStats.map((ch) => {
                          const hasFiatBreakdown = (ch.gatewayRate ?? 0) > 0 || (ch.withdrawalRate ?? 0) > 0;
                          const totalLossRate = (ch.gatewayRate ?? 0) + (ch.invoiceRate ?? 0) + (ch.withdrawalRate ?? 0);
                          return (
                            <TableRow key={ch.code} className="text-xs">
                              <TableCell>
                                <div className="font-medium text-slate-900">{ch.label}</div>
                                <div className="mt-0.5 text-[11px] text-slate-500">
                                  {hasFiatBreakdown
                                    ? `总损耗 ${formatPct(totalLossRate)}（通道 ${formatPct(ch.gatewayRate)}${(ch.invoiceRate ?? 0) > 0 ? ` + 发票 ${formatPct(ch.invoiceRate)}` : ""} + 提现 ${formatPct(ch.withdrawalRate)}）· 客出 ${formatPct(ch.buyerRate)} · ${ch.feeRate < 0 ? `我吃 ${formatPct(Math.abs(ch.feeRate))}` : `我出 ${formatPct(ch.feeRate)}`}`
                                    : "链上直收 · 0% 损耗"}
                                </div>
                              </TableCell>
                              <TableCell className="text-center tabular-nums">
                                <span
                                  className={cn(
                                    "inline-flex rounded-md px-2 py-0.5 font-semibold",
                                    ch.feeRate < 0 ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"
                                  )}
                                >
                                  {ch.feeRate < 0 ? `净赚 +${formatPct(Math.abs(ch.feeRate))}` : formatPct(ch.feeRate)}
                                </span>
                                {ch.count > 0 && ch.weightedRate !== undefined && Math.abs(ch.weightedRate - ch.feeRate) > 0.0005 ? (
                                  <div className="mt-0.5 text-[10px] text-slate-400">
                                    本期均率 {ch.weightedRate < 0 ? `净赚 +${formatPct(Math.abs(ch.weightedRate))}` : formatPct(ch.weightedRate)}
                                  </div>
                                ) : null}
                              </TableCell>
                              <TableCell className="text-center tabular-nums text-slate-700">
                                <div>{ch.count} 笔</div>
                                {ch.count > 0 && (ch.lockedCount ?? 0) > 0 ? (
                                  <div className="text-[10px] text-emerald-600">已锁 {ch.lockedCount} 笔</div>
                                ) : null}
                              </TableCell>
                              <TableCell className="text-right tabular-nums font-semibold text-slate-900">{formatMoney(ch.amount)}</TableCell>
                              <TableCell className={cn("text-right tabular-nums", ch.fee < 0 ? "font-medium text-emerald-700" : "text-amber-700")}>
                                {ch.fee < 0 ? `+${formatMoney(Math.abs(ch.fee))}` : formatMoney(ch.fee)}
                              </TableCell>
                              <TableCell className="text-right tabular-nums font-semibold text-emerald-700">{formatMoney(ch.net)}</TableCell>
                              <TableCell className="text-center">
                                <Button asChild variant="outline" size="sm" className="h-7 text-xs">
                                  <Link href="/admin/payments">对账明细</Link>
                                </Button>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="recharge" className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden mt-0">
              <Card className="flex min-h-0 flex-1 flex-col overflow-hidden border border-slate-200 shadow-none">
                <CardHeader className="px-4 py-2.5">
                  <CardTitle className="text-base">用户充值与资金沉淀</CardTitle>
                  <p className="text-xs text-slate-500">{periodLabel}用户余额账户充值与资金变动流向</p>
                </CardHeader>
                <CardContent className="px-4 pb-4 pt-0">
                  <div className="grid gap-4 md:grid-cols-3">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                      <div className="text-xs text-slate-500">充值到账金额</div>
                      <div className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
                        {formatMoney(metrics.rangeRechargeAmount)}
                      </div>
                      <div className="mt-2 text-xs text-slate-500">成功充值笔数：{metrics.paidRechargeCount} 笔</div>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                      <div className="text-xs text-slate-500">资金对账服务</div>
                      <p className="mt-2 text-xs text-slate-600">系统自动比对回调日志与充值单据入账情况。</p>
                      <div className="mt-3">
                        <Button asChild variant="outline" size="sm" className="h-7 text-xs">
                          <Link href="/admin/recharges">充值订单管理</Link>
                        </Button>
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                      <div className="text-xs text-slate-500">余额流水账本</div>
                      <p className="mt-2 text-xs text-slate-600">查询用户余额变动流水记录，核对账户扣减与增加。</p>
                      <div className="mt-3">
                        <Button asChild variant="outline" size="sm" className="h-7 text-xs">
                          <Link href="/admin/balance-ledger">查看余额流水</Link>
                        </Button>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="eco-transfers" className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden mt-0">
              <AdminEcoTransfersAuditPanel />
            </TabsContent>
          </Tabs>
        </div>
      )}

      <Dialog
        open={feeDialogOpen}
        onOpenChange={(open) => {
          if (!open && !feeDialogSaving) {
            setFeeDialogOpen(false);
            setFeeDialogError("");
          }
        }}
      >
        <DialogContent className="sm:max-w-[740px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <SlidersHorizontal className="h-4 w-4 text-orange-600" />
              支付渠道费率配置（版本 v{feeConfig?.version ?? 1}）
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              所有数值按百分比填写（例如 5 表示 5%）。保存后自动生成新版本费率，并记录管理员审计日志。
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-1">
            <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <div className="leading-relaxed">
                <strong>历史订单锁价保护已开启：</strong>每笔订单/充值支付成功时都会将当时生效的费率永久锁入交易快照。修改此处费率<strong>仅影响保存之后的新单</strong>，不会回溯变动历史利润与已出账单。
                <div className="mt-1 text-[11px] text-emerald-800/90">
                  自动测算公式：<code>我方实出(扣利润) = 通道费 + 发票税 + 提现费 - 客承担</code>（正数为损耗，负数为我方净吃盈余，如 3%通道 + 1%提现 - 4.5%客出 = -0.5%）。
                </div>
              </div>
            </div>

            <div className="max-h-[340px] overflow-x-auto overflow-y-auto rounded-xl border border-slate-200">
              <Table>
                <TableHeader>
                  <TableRow className="bg-slate-50 text-[11px]">
                    <TableHead className="min-w-[96px]">渠道</TableHead>
                    <TableHead className="text-center">通道费(%)</TableHead>
                    <TableHead className="text-center">发票税(%)</TableHead>
                    <TableHead className="text-center">提现费(%)</TableHead>
                    <TableHead className="text-center">客承担(%)</TableHead>
                    <TableHead className="text-center">商补贴(%)</TableHead>
                    <TableHead className="text-center font-semibold text-amber-800">我方实出(%)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {feeDrafts.map((row) => {
                    const updateField = (field: keyof FeeDraftEntry, val: string) => {
                      setFeeDrafts((prev) =>
                        prev.map((item) => {
                          if (item.code !== row.code) return item;
                          const next = { ...item, [field]: val };
                          if (
                            field === "gatewayPct" ||
                            field === "invoicePct" ||
                            field === "withdrawalPct" ||
                            field === "buyerPct"
                          ) {
                            const g = Number(next.gatewayPct);
                            const inv = Number(next.invoicePct);
                            const w = Number(next.withdrawalPct);
                            const b = Number(next.buyerPct);
                            if ([g, inv, w, b].every((n) => Number.isFinite(n))) {
                              const subsidy = Math.max(0, Number((g + inv - b).toFixed(2)));
                              const effective = Number((g + inv + w - b).toFixed(2));
                              next.subsidyPct = String(subsidy);
                              next.effectiveLossPct = String(effective);
                            }
                          }
                          return next;
                        })
                      );
                    };
                    return (
                      <TableRow key={row.code} className="text-xs">
                        <TableCell className="font-semibold text-slate-900 whitespace-nowrap">{row.label}</TableCell>
                        <TableCell className="p-1.5">
                          <Input
                            type="number"
                            step="0.1"
                            min="0"
                            max="50"
                            value={row.gatewayPct}
                            onChange={(e) => updateField("gatewayPct", e.target.value)}
                            className="h-8 w-16 text-right text-xs tabular-nums"
                          />
                        </TableCell>
                        <TableCell className="p-1.5">
                          <Input
                            type="number"
                            step="0.1"
                            min="0"
                            max="50"
                            value={row.invoicePct}
                            onChange={(e) => updateField("invoicePct", e.target.value)}
                            className="h-8 w-16 text-right text-xs tabular-nums"
                          />
                        </TableCell>
                        <TableCell className="p-1.5">
                          <Input
                            type="number"
                            step="0.1"
                            min="0"
                            max="50"
                            value={row.withdrawalPct}
                            onChange={(e) => updateField("withdrawalPct", e.target.value)}
                            className="h-8 w-16 text-right text-xs tabular-nums"
                          />
                        </TableCell>
                        <TableCell className="p-1.5">
                          <Input
                            type="number"
                            step="0.1"
                            min="0"
                            max="50"
                            value={row.buyerPct}
                            onChange={(e) => updateField("buyerPct", e.target.value)}
                            className="h-8 w-16 text-right text-xs tabular-nums"
                          />
                        </TableCell>
                        <TableCell className="p-1.5">
                          <Input
                            type="number"
                            step="0.1"
                            min="0"
                            max="50"
                            value={row.subsidyPct}
                            onChange={(e) => updateField("subsidyPct", e.target.value)}
                            className="h-8 w-16 text-right text-xs tabular-nums"
                          />
                        </TableCell>
                        <TableCell className="p-1.5">
                          <Input
                            type="number"
                            step="0.1"
                            min="-50"
                            max="50"
                            value={row.effectiveLossPct}
                            onChange={(e) => updateField("effectiveLossPct", e.target.value)}
                            className="h-8 w-20 border-amber-300 bg-amber-50/50 text-right text-xs font-semibold text-amber-900 tabular-nums"
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            <div className="space-y-1">
              <Label htmlFor="fee-config-note" className="text-xs font-medium text-slate-700">
                本次费率调整备注（选填，留档备查）
              </Label>
              <Input
                id="fee-config-note"
                placeholder="例如：12月通道费确认调整为 3%（客户承担），提现维持 1%，商户实出 1%"
                value={feeNoteDraft}
                onChange={(e) => setFeeNoteDraft(e.target.value)}
                className="h-8 text-xs"
              />
            </div>

            {feeDialogError ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {feeDialogError}
              </div>
            ) : null}
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={feeDialogSaving}
              onClick={() => {
                setFeeDialogOpen(false);
                setFeeDialogError("");
              }}
            >
              取消
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={feeDialogSaving}
              onClick={() => void handleSaveFeeConfig()}
              className="bg-orange-600 text-white hover:bg-orange-700"
            >
              {feeDialogSaving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
              保存新单生效费率
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(editingCostRow)}
        onOpenChange={(open) => {
          if (!open && !costDialogSaving) {
            setEditingCostRow(null);
            setCostDialogError("");
          }
        }}
      >
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <PencilLine className="h-4 w-4 text-orange-600" />
              写入商品采购成本
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              保存后会同步写入商品管理（商品与规格成本价），并立即重算本页毛利与净利润。
            </DialogDescription>
          </DialogHeader>

          {editingCostRow ? (
            <div className="space-y-4 py-1">
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-slate-900" title={editingCostRow.name}>
                      {editingCostRow.name}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                      <span>成交均价：{formatMoney(editingCostRow.price)}</span>
                      <span>本期销量：{editingCostRow.quantity}</span>
                      <span>
                        当前成本：
                        {editingCostRow.cost !== null ? formatMoney(editingCostRow.cost) : "未填成本"}
                      </span>
                    </div>
                  </div>
                  <Link
                    href={`/admin/products?search=${encodeURIComponent(editingCostRow.name)}`}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-orange-300 hover:text-orange-700"
                  >
                    <Link2 className="h-3 w-3" />
                    商品管理
                  </Link>
                </div>
                {editingCostRow.costSource === "supplier_actual" ? (
                  <p className="mt-2 rounded-md bg-emerald-50 px-2 py-1 text-[11px] text-emerald-700">
                    提示：该商品当前已有上游实采成本，优先以实采价核算；此处写入的成本将同步保存至商品管理，并用于非实采订单兜底核算。
                  </p>
                ) : null}
              </div>

              {costDialogLoading ? (
                <div className="flex items-center justify-center gap-2 py-6 text-xs text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin text-orange-600" />
                  正在读取商品管理最新规格与成本…
                </div>
              ) : skuCostDrafts.length > 1 ? (
                <div className="space-y-3">
                  <div className="flex items-end gap-2">
                    <div className="flex-1 space-y-1.5">
                      <Label htmlFor="finance-unified-cost" className="text-xs font-medium text-slate-700">
                        统一成本价（¥ / 人民币，可一键应用到全部规格）
                      </Label>
                      <Input
                        id="finance-unified-cost"
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        min="0"
                        placeholder="例如：26.00"
                        value={unifiedCostInput}
                        onChange={(e) => setUnifiedCostInput(e.target.value)}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-9 shrink-0 text-xs"
                      onClick={handleApplyUnifiedCostToAllSkus}
                    >
                      批量填入下方规格
                    </Button>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>按规格明细设置成本（与商品管理 SKU 成本双向同步）</span>
                      <span>共 {skuCostDrafts.length} 个规格</span>
                    </div>
                    <div className="max-h-56 space-y-2 overflow-y-auto rounded-lg border border-slate-200 p-2">
                      {skuCostDrafts.map((sku) => {
                        const parsedCost = sku.costInput.trim() === "" ? null : Number(sku.costInput);
                        const previewProfit =
                          parsedCost !== null && Number.isFinite(parsedCost) ? sku.price - parsedCost : null;
                        return (
                          <div
                            key={sku.id}
                            className="flex items-center justify-between gap-3 rounded-md border border-slate-100 bg-slate-50/60 px-2.5 py-2"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-xs font-medium text-slate-900" title={sku.title}>
                                  {sku.title}
                                </span>
                                {sku.isSoldInPeriod ? (
                                  <span className="shrink-0 rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-medium text-orange-700">
                                    本期成交
                                  </span>
                                ) : null}
                              </div>
                              <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-500">
                                <span>售价 {formatMoney(sku.price)}</span>
                                {previewProfit !== null ? (
                                  <span className={previewProfit < 0 ? "text-rose-600" : "text-emerald-700"}>
                                    单件毛利 {formatMoney(previewProfit)}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                            <div className="w-28 shrink-0">
                              <Input
                                type="number"
                                inputMode="decimal"
                                step="0.01"
                                min="0"
                                placeholder="留空清除"
                                value={sku.costInput}
                                onChange={(e) => {
                                  const nextVal = e.target.value;
                                  setSkuCostDrafts((prev) =>
                                    prev.map((item) =>
                                      item.id === sku.id ? { ...item, costInput: nextVal } : item
                                    )
                                  );
                                }}
                                className="h-8 text-right text-xs tabular-nums"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="finance-single-cost" className="text-xs font-medium text-slate-700">
                      单位采购成本（¥ / 人民币，留空并保存可清除）
                    </Label>
                    <Input
                      id="finance-single-cost"
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0"
                      autoFocus
                      placeholder="例如：26.00"
                      value={unifiedCostInput}
                      onChange={(e) => setUnifiedCostInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !costDialogSaving) {
                          e.preventDefault();
                          void handleSaveProductCost();
                        }
                      }}
                    />
                  </div>
                  {unifiedCostInput.trim() !== "" && Number.isFinite(Number(unifiedCostInput)) ? (
                    (() => {
                      const c = Number(unifiedCostInput);
                      const unitProfit = editingCostRow.price - c;
                      const marginPct = editingCostRow.price > 0 ? (unitProfit / editingCostRow.price) * 100 : 0;
                      return (
                        <div className="flex items-center justify-between rounded-lg border border-emerald-200/80 bg-emerald-50/50 px-3 py-2 text-xs">
                          <span className="text-slate-600">按成交均价实时测算</span>
                          <span className={cn("font-semibold tabular-nums", unitProfit < 0 ? "text-rose-600" : "text-emerald-700")}>
                            单件毛利 {formatMoney(unitProfit)}（毛利率 {marginPct.toFixed(1)}%）
                          </span>
                        </div>
                      );
                    })()
                  ) : null}
                </div>
              )}

              {costDialogError ? (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {costDialogError}
                </div>
              ) : null}
            </div>
          ) : null}

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={costDialogSaving}
              onClick={() => {
                setEditingCostRow(null);
                setCostDialogError("");
              }}
            >
              取消
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={costDialogLoading || costDialogSaving}
              onClick={() => void handleSaveProductCost()}
              className="bg-orange-600 text-white hover:bg-orange-700"
            >
              {costDialogSaving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
              保存并同步商品管理
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminPageShell>
  );
}
