"use client";

import { useEffect, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AdminProduct, AdminProductSku } from "@/lib/supabase/admin-catalog";

type DidiProductItem = {
  id: number | string;
  title: string;
  price: string;
  currency?: string;
  stock: number;
  sales?: number;
  isAuto: boolean;
  description?: string | null;
};

export default function DidipifaSkuBindingFields({
  product,
  sku,
  onSaved,
}: {
  product: AdminProduct;
  sku: AdminProductSku | null;
  onSaved: (saved: { product?: AdminProduct; sku?: AdminProductSku | null }) => void;
}) {
  const rawMeta = sku?.metadata ?? product.metadata;
  const meta = rawMeta && typeof rawMeta === "object" && !Array.isArray(rawMeta) ? (rawMeta as Record<string, unknown>) : {};
  const isCurrentDidi = meta.supplier === "didipifa" || meta.primary_supplier === "didipifa";
  const initialProductId =
    meta.supplier === "didipifa" && meta.supplier_product_id
      ? String(meta.supplier_product_id)
      : meta.primary_supplier === "didipifa" && meta.primary_supplier_product_id
        ? String(meta.primary_supplier_product_id)
        : "";

  const [query, setQuery] = useState("");
  const [products, setProducts] = useState<DidiProductItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [detail, setDetail] = useState<DidiProductItem | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [supplierProductId, setSupplierProductId] = useState(initialProductId);
  const [supplierCost, setSupplierCost] = useState(
    isCurrentDidi && (meta.primary_supplier_cost ?? meta.supplier_cost)
      ? String(meta.primary_supplier_cost ?? meta.supplier_cost)
      : ""
  );
  const [maxUnitCost, setMaxUnitCost] = useState(
    isCurrentDidi && (meta.primary_supplier_max_unit_cost ?? meta.supplier_max_unit_cost)
      ? String(meta.primary_supplier_max_unit_cost ?? meta.supplier_max_unit_cost)
      : ""
  );
  const [autoPurchaseEnabled, setAutoPurchaseEnabled] = useState(
    isCurrentDidi ? meta.supplier_auto_purchase_enabled !== false : true
  );
  const [saving, setSaving] = useState(false);

  const backupSupplier = typeof meta.backup_supplier === "string" && meta.backup_supplier ? meta.backup_supplier : null;
  const backupProductId = typeof meta.backup_supplier_product_id === "string" ? meta.backup_supplier_product_id : null;
  const backupCost = meta.backup_supplier_cost != null ? Number(meta.backup_supplier_cost) : null;
  const salePrice = Number(sku?.price ?? product.price ?? 0);
  const circuitBreakerTripped = Boolean(backupSupplier && backupCost !== null && Number.isFinite(backupCost) && backupCost >= salePrice);

  useEffect(() => {
    if (initialProductId) {
      void loadDetail(initialProductId, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function searchCatalog() {
    setSearching(true);
    setSearchError(null);
    try {
      const url = "/api/admin/suppliers/didipifa?resource=products" + (query.trim() ? `&q=${encodeURIComponent(query.trim())}` : "");
      const res = await fetch(url, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "滴滴批发网商品目录读取失败");
      setProducts(Array.isArray(data.products) ? data.products : []);
    } catch (e) {
      setSearchError(e instanceof Error ? e.message : "读取失败");
    } finally {
      setSearching(false);
    }
  }

  async function loadDetail(itemId: string, preserve = false) {
    if (!itemId.trim()) return;
    setDetailLoading(true);
    try {
      const res = await fetch(`/api/admin/suppliers/didipifa?resource=product&id=${encodeURIComponent(itemId.trim())}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "商品详情读取失败");
      const prod = data.product as DidiProductItem;
      setDetail(prod);
      setSupplierProductId(String(prod.id));
      if (!preserve) {
        setSupplierCost(prod.price);
        const numericPrice = Number(prod.price);
        if (Number.isFinite(numericPrice) && numericPrice > 0) {
          const suggestedCap = Math.min(Number((numericPrice * 1.15).toFixed(4)), Math.max(0.01, Number((salePrice - 0.01).toFixed(4))));
          setMaxUnitCost(String(suggestedCap));
        }
      }
    } catch {
      // Allow manual ID editing even if upstream detail temporarily unavailable
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleSave() {
    if (!supplierProductId.trim()) {
      toast.error("请填写或选择滴滴批发网商品 ID");
      return;
    }
    if (!maxUnitCost.trim() || !Number.isFinite(Number(maxUnitCost)) || Number(maxUnitCost) <= 0) {
      toast.error("请填写有效的正数最高成本上限（CNY）");
      return;
    }
    if (autoPurchaseEnabled) {
      const confirmed = window.confirm(
        `确认将「${product.name}」绑定至滴滴批发网商品 #${supplierProductId.trim()}？\n最高成本上限：¥${maxUnitCost.trim()} CNY\n保存后将自动发货，订单付款后直接向滴滴批发网采购。`
      );
      if (!confirmed) return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/suppliers/didipifa/bindings/${product.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          website_sku_id: sku?.id ?? null,
          supplier_product_id: supplierProductId.trim(),
          supplier_cost: supplierCost.trim() || null,
          supplier_max_unit_cost: maxUnitCost.trim(),
          supplier_auto_purchase_enabled: autoPurchaseEnabled,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "保存滴滴批发网绑定失败");
      toast.success("滴滴批发网（Didipifa）绑定已保存");
      onSaved({ product: data.product, sku: data.sku ?? null });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  async function handleUnbind() {
    if (!window.confirm("确认解除当前滴滴批发网供应商绑定？解绑后将恢复为人工处理。")) return;
    setSaving(true);
    try {
      const url = `/api/admin/suppliers/didipifa/bindings/${product.id}${sku ? `?website_sku_id=${sku.id}` : ""}`;
      const res = await fetch(url, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "解除绑定失败");
      toast.success("已解除滴滴批发网绑定");
      onSaved({ product: data.product, sku: data.sku ?? null });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "解除失败");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mt-5 space-y-4" aria-label="滴滴批发网供应商绑定">
      {detail ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-emerald-950">
              当前对接滴滴商品：{detail.title}
            </div>
            <Badge variant="outline" className="border-emerald-300 bg-white text-emerald-700">
              ID #{detail.id} · 实时有货 {detail.stock} 件
            </Badge>
          </div>
          <div className="mt-2 flex flex-wrap gap-4 text-emerald-900">
            <span>实时进价：<strong>¥{detail.price}</strong></span>
            <span>成本熔断上限：<strong>¥{maxUnitCost || "—"}</strong></span>
            <span>
              方案 C 备源策略：
              <strong>
                {!backupSupplier
                  ? "仅滴滴单源"
                  : circuitBreakerTripped
                    ? `🛑 备源熔断（备源 ¥${backupCost?.toFixed(2)} ≥ 售价 ¥${salePrice.toFixed(2)}）`
                    : `✅ 可切备源（${backupSupplier} #${backupProductId?.slice(0, 12)} · 成本 ¥${backupCost?.toFixed(2)}）`}
              </strong>
            </span>
          </div>
        </div>
      ) : null}

      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
        <div className="text-xs font-semibold text-slate-900">1. 搜索或拉取滴滴批发网商品目录</div>
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void searchCatalog();
              }}
              placeholder="输入关键词或商品 ID 搜索，或直接点右侧抓取目录"
              className="h-9 pl-8 text-xs bg-white"
            />
          </div>
          <Button type="button" size="sm" variant="outline" onClick={searchCatalog} disabled={searching}>
            {searching ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
            抓取 / 搜索商品
          </Button>
        </div>

        {searchError ? (
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
            {searchError}（您也可以直接在下方手动填入已知的滴滴商品 ID 保存绑定）
          </p>
        ) : null}

        {products.length > 0 ? (
          <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-white divide-y divide-slate-100 text-xs">
            {products.map((item) => (
              <button
                key={String(item.id)}
                type="button"
                onClick={() => void loadDetail(String(item.id), false)}
                className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-orange-50/60"
              >
                <div className="min-w-0 pr-2">
                  <div className="font-medium text-slate-900 truncate">{item.title}</div>
                  <div className="font-mono text-[11px] text-slate-500">#{item.id}</div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="font-semibold text-emerald-700">¥{item.price}</div>
                  <div className="text-[10px] text-slate-500">库存 {item.stock}</div>
                </div>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
        <div className="flex items-center justify-between">
          <div className="text-xs font-semibold text-slate-900">2. 核对滴滴批发网绑定参数</div>
          {detailLoading ? <span className="text-xs text-slate-500">正在读取实时详情...</span> : null}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <Label className="text-xs">滴滴商品 ID (goods_id) *</Label>
            <div className="mt-1 flex gap-1.5">
              <Input
                value={supplierProductId}
                onChange={(e) => setSupplierProductId(e.target.value)}
                placeholder="例如：554"
                className="h-9 font-mono text-xs"
              />
              <Button type="button" size="sm" variant="outline" className="h-9 shrink-0 text-xs" onClick={() => void loadDetail(supplierProductId, false)}>
                读详情
              </Button>
            </div>
          </div>

          <div>
            <Label className="text-xs">参考进价 (CNY)</Label>
            <Input
              value={supplierCost}
              onChange={(e) => setSupplierCost(e.target.value)}
              placeholder="例如：3.90"
              className="mt-1 h-9 font-mono text-xs"
            />
          </div>

          <div>
            <Label className="text-xs">最高成本熔断上限 (CNY) *</Label>
            <Input
              value={maxUnitCost}
              onChange={(e) => setMaxUnitCost(e.target.value)}
              placeholder="例如：4.485"
              className="mt-1 h-9 font-mono text-xs"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none pt-1">
          <input
            type="checkbox"
            checked={autoPurchaseEnabled}
            onChange={(e) => setAutoPurchaseEnabled(e.target.checked)}
            className="rounded border-slate-300"
          />
          <span>开启自动采购发货（supplier_auto_purchase_enabled）</span>
        </label>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
          {isCurrentDidi ? (
            <Button type="button" variant="destructive" size="sm" onClick={handleUnbind} disabled={saving}>
              解除绑定
            </Button>
          ) : null}
          <Button type="button" size="sm" onClick={handleSave} disabled={saving}>
            {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
            保存滴滴批发网绑定
          </Button>
        </div>
      </div>
    </section>
  );
}
