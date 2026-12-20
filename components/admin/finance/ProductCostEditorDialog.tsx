"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Clock, History, Link2, Loader2, PencilLine } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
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
import type { FinanceProductCostRow } from "@/lib/admin/finance-cost";
import { COST_HISTORY_EPOCH_ISO, type MetadataCostHistoryEntry } from "@/lib/admin/metadata-cost.mjs";

function formatMoney(amount: number) {
  return `¥${amount.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatHistoryTime(iso: string) {
  if (!iso || iso === COST_HISTORY_EPOCH_ISO || iso.startsWith("1970-01-01")) {
    return "历史基线（修改前全部订单）";
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })} 起`;
}

type SkuCostDraft = {
  id: string;
  title: string;
  price: number;
  status: string;
  costInput: string;
  isSoldInPeriod: boolean;
};

export function ProductCostEditorDialog({
  row,
  onClose,
  onSaved,
}: {
  row: FinanceProductCostRow | null;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [unifiedCostInput, setUnifiedCostInput] = useState("");
  const [skuCostDrafts, setSkuCostDrafts] = useState<SkuCostDraft[]>([]);
  const [effectiveMode, setEffectiveMode] = useState<"future_only" | "retroactive">("future_only");
  const [hadExistingCost, setHadExistingCost] = useState(false);
  const [costHistory, setCostHistory] = useState<MetadataCostHistoryEntry[]>([]);

  useEffect(() => {
    if (!row?.productId) {
      setSkuCostDrafts([]);
      setUnifiedCostInput("");
      setCostHistory([]);
      setHadExistingCost(false);
      setEffectiveMode("future_only");
      setError("");
      setLoading(false);
      return;
    }

    let cancelled = false;
    setError("");
    setLoading(true);
    setUnifiedCostInput(row.cost !== null ? String(Number(row.cost.toFixed(4))) : "");
    setSkuCostDrafts([]);
    setCostHistory([]);
    const initialHasCost = row.cost !== null && row.costSource !== "unconfigured";
    setHadExistingCost(initialHasCost);
    setEffectiveMode(initialHasCost ? "future_only" : "retroactive");

    fetch(`/api/admin/finance/product-cost?productId=${encodeURIComponent(row.productId)}`, {
      cache: "no-store",
    })
      .then(async (res) => {
        const payload = (await res.json().catch(() => null)) as {
          error?: string;
          product?: {
            costPriceCny: number | null;
            costHistory?: MetadataCostHistoryEntry[];
          };
          skus?: Array<{
            id: string;
            title: string;
            price: number;
            status: string;
            costPriceCny: number | null;
            costHistory?: MetadataCostHistoryEntry[];
          }>;
        } | null;
        if (!res.ok || !payload) {
          throw new Error(payload?.error || "读取商品成本信息失败");
        }
        return payload;
      })
      .then((payload) => {
        if (cancelled) return;
        const soldSkuSet = new Set(row.skuIds);
        const skus = Array.isArray(payload.skus) ? payload.skus : [];
        const fallbackProdCost = payload.product?.costPriceCny ?? null;

        const hasConfiguredSkuCost = skus.some((s) => s.costPriceCny !== null);
        const hasAnyExistingCost = fallbackProdCost !== null || hasConfiguredSkuCost;
        setHadExistingCost(hasAnyExistingCost);
        setEffectiveMode(hasAnyExistingCost ? "future_only" : "retroactive");

        const productHistory = Array.isArray(payload.product?.costHistory)
          ? payload.product?.costHistory ?? []
          : [];
        const primaryHistory =
          skus.length === 1 && Array.isArray(skus[0].costHistory) && skus[0].costHistory.length > 0
            ? skus[0].costHistory
            : productHistory;
        setCostHistory(primaryHistory);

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
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "读取商品成本失败");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [row]);

  const handleApplyUnifiedToAll = useCallback(() => {
    const trimmed = unifiedCostInput.trim();
    if (trimmed !== "") {
      const n = Number(trimmed);
      if (!Number.isFinite(n) || n < 0) {
        setError("请输入大于等于 0 的有效成本金额");
        return;
      }
    }
    setError("");
    setSkuCostDrafts((prev) => prev.map((sku) => ({ ...sku, costInput: trimmed })));
  }, [unifiedCostInput]);

  const handleSave = useCallback(async () => {
    if (!row?.productId || saving) return;
    setError("");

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
            setError(`规格「${sku.title}」的成本必须是 0 到 1,000,000 之间的有效数字`);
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
          setError("商品默认成本必须是 0 到 1,000,000 之间的有效数字");
          return;
        }
        productCost = Number(parsed.toFixed(4));
      }

      payloadBody = {
        productId: row.productId,
        ...(productCost !== undefined ? { costPriceCny: productCost } : {}),
        skuUpdates,
        effectiveMode,
      };
    } else {
      const trimmed = unifiedCostInput.trim();
      let costValue: number | null = null;
      if (trimmed !== "") {
        const parsed = Number(trimmed);
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1_000_000) {
          setError("单位成本必须是 0 到 1,000,000 之间的有效数字");
          return;
        }
        costValue = Number(parsed.toFixed(4));
      }
      payloadBody = {
        productId: row.productId,
        costPriceCny: costValue,
        applyToAllSkus: true,
        effectiveMode,
      };
    }

    setSaving(true);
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

      const skuSuffix =
        result.updatedSkuCount && result.updatedSkuCount > 0
          ? `（已同步更新 ${result.updatedSkuCount} 个商品规格）`
          : "";
      const modeTip =
        effectiveMode === "future_only"
          ? "· 仅对后续新订单生效，历史订单保留原成本"
          : "· 已同步回溯重算历史订单毛利";
      toast.success(`「${row.name}」成本已保存${skuSuffix} ${modeTip}`);
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败，请重试");
    } finally {
      setSaving(false);
    }
  }, [effectiveMode, onClose, onSaved, row, saving, skuCostDrafts, unifiedCostInput]);

  return (
    <Dialog
      open={Boolean(row)}
      onOpenChange={(open) => {
        if (!open && !saving) {
          setError("");
          onClose();
        }
      }}
    >
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <PencilLine className="h-4 w-4 text-orange-600" />
            编辑商品采购成本
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            保存后会同步写入商品管理（商品与 SKU 成本价），并立即重算毛利与净利润。
          </DialogDescription>
        </DialogHeader>

        {row ? (
          <div className="space-y-4 py-1">
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-slate-900" title={row.name}>
                    {row.name}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    <span>成交均价：{formatMoney(row.price)}</span>
                    <span>本期销量：{row.quantity}</span>
                    <span>当前成本：{row.cost !== null ? formatMoney(row.cost) : "未填成本"}</span>
                  </div>
                </div>
                <Link
                  href={`/admin/products?search=${encodeURIComponent(row.name)}`}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-orange-300 hover:text-orange-700"
                >
                  <Link2 className="h-3 w-3" />
                  商品管理
                </Link>
              </div>
              {row.costSource === "supplier_actual" ? (
                <p className="mt-2 rounded-md bg-emerald-50 px-2 py-1 text-[11px] text-emerald-700">
                  提示：该商品当前已有上游实采成本，优先以实采价核算；此处写入的成本将同步保存至商品管理，并用于非实采订单兜底核算。
                </p>
              ) : null}
            </div>

            {loading ? (
              <div className="flex items-center justify-center gap-2 py-6 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-orange-600" />
                正在读取商品管理最新规格与成本…
              </div>
            ) : skuCostDrafts.length > 1 ? (
              <div className="space-y-3">
                <div className="flex items-end gap-2">
                  <div className="flex-1 space-y-1.5">
                    <Label htmlFor="dashboard-unified-cost" className="text-xs font-medium text-slate-700">
                      统一成本价（¥ / 人民币，可一键应用到全部规格）
                    </Label>
                    <Input
                      id="dashboard-unified-cost"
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
                    onClick={handleApplyUnifiedToAll}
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
              <div className="space-y-1.5">
                <Label htmlFor="dashboard-single-cost" className="text-xs font-medium text-slate-700">
                  单位采购成本（¥ / 人民币，留空则清除成本配置）
                </Label>
                <Input
                  id="dashboard-single-cost"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  placeholder="例如：26.00"
                  value={unifiedCostInput}
                  onChange={(e) => setUnifiedCostInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleSave();
                    }
                  }}
                />
                {unifiedCostInput.trim() !== "" && Number.isFinite(Number(unifiedCostInput)) ? (
                  <p className="text-[11px] text-slate-500">
                    预计单件毛利：
                    <span
                      className={
                        row.price - Number(unifiedCostInput) < 0
                          ? "font-semibold text-rose-600"
                          : "font-semibold text-emerald-700"
                      }
                    >
                      {formatMoney(row.price - Number(unifiedCostInput))}
                    </span>
                  </p>
                ) : null}
              </div>
            )}

            {!loading ? (
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <Clock className="h-3.5 w-3.5 text-orange-600" />
                  <span>成本生效范围</span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setEffectiveMode("future_only")}
                    className={`rounded-lg border px-3 py-2 text-left transition ${
                      effectiveMode === "future_only"
                        ? "border-orange-500 bg-orange-50/90 ring-1 ring-orange-200"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-xs font-semibold text-slate-900">
                      <span>仅对后续新订单生效</span>
                      {hadExistingCost ? (
                        <span className="rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-medium text-orange-700">
                          推荐
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                      之前已产生的订单继续按老成本核算，修改后新下的订单按新成本算。
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEffectiveMode("retroactive")}
                    className={`rounded-lg border px-3 py-2 text-left transition ${
                      effectiveMode === "retroactive"
                        ? "border-orange-500 bg-orange-50/90 ring-1 ring-orange-200"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-xs font-semibold text-slate-900">
                      <span>同步应用到历史订单</span>
                      {!hadExistingCost ? (
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                          首次补录推荐
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                      适用于首次补填「未填成本」或填错纠错，立即重算历史及今后毛利。
                    </p>
                  </button>
                </div>

                {costHistory.length > 0 ? (
                  <div className="mt-2 border-t border-slate-200/80 pt-2">
                    <div className="mb-1 flex items-center gap-1 text-[11px] font-medium text-slate-500">
                      <History className="h-3 w-3" />
                      <span>已记录成本时间轴（共 {costHistory.length} 段）</span>
                    </div>
                    <div className="max-h-24 space-y-1 overflow-y-auto text-[11px] text-slate-600">
                      {[...costHistory]
                        .reverse()
                        .slice(0, 4)
                        .map((entry) => (
                          <div
                            key={`${entry.effective_from}-${entry.cost_cny}`}
                            className="flex items-center justify-between rounded bg-white/80 px-2 py-1"
                          >
                            <span className="truncate">{formatHistoryTime(entry.effective_from)}</span>
                            <span className="shrink-0 font-mono font-semibold text-slate-900">
                              {entry.cost_cny !== null ? formatMoney(entry.cost_cny) : "未设成本"}
                            </span>
                          </div>
                        ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {error ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </div>
            ) : null}
          </div>
        ) : null}

        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={saving}
            onClick={() => {
              setError("");
              onClose();
            }}
          >
            取消
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={loading || saving || !row?.productId}
            onClick={() => void handleSave()}
            className="bg-orange-600 text-white hover:bg-orange-700"
          >
            {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
            保存并重算毛利
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
