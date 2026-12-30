"use client";

import { useEffect, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AdminProduct, AdminProductSku } from "@/lib/supabase/admin-catalog";

type XingxuanSkuVariant = {
  id: number | string;
  title: string;
  price: string;
  originalPrice?: string | null;
  stockStatus?: string | null;
  stockQuantity?: number | null;
  isActive?: boolean;
};

type XingxuanProductItem = {
  id: number | string;
  title: string;
  price: string;
  currency?: string;
  stock: number;
  sales?: number;
  isAuto: boolean;
  variantsCount?: number;
  description?: string | null;
  skuVariants?: XingxuanSkuVariant[];
};

export default function XingxuanSkuBindingFields({
  product,
  sku,
  onSaved,
}: {
  product: AdminProduct;
  sku: AdminProductSku | null;
  onSaved: (saved: { product?: AdminProduct; sku?: AdminProductSku | null }) => void;
}) {
  const rawMeta = sku?.metadata ?? product.metadata;
  const meta =
    rawMeta && typeof rawMeta === "object" && !Array.isArray(rawMeta)
      ? (rawMeta as Record<string, unknown>)
      : {};
  const isCurrentXingxuan = meta.supplier === "xingxuan";
  const initialProductId =
    isCurrentXingxuan && meta.supplier_product_id != null
      ? String(meta.supplier_product_id)
      : "";
  const initialSkuId =
    isCurrentXingxuan && (meta.supplier_sku_id ?? meta.supplier_sku) != null
      ? String(meta.supplier_sku_id ?? meta.supplier_sku)
      : "";

  const [query, setQuery] = useState("");
  const [products, setProducts] = useState<XingxuanProductItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [detail, setDetail] = useState<XingxuanProductItem | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [supplierProductId, setSupplierProductId] = useState(initialProductId);
  const [supplierSkuId, setSupplierSkuId] = useState(initialSkuId);
  const [supplierCost, setSupplierCost] = useState(
    isCurrentXingxuan && meta.supplier_cost != null ? String(meta.supplier_cost) : ""
  );
  const [maxUnitCost, setMaxUnitCost] = useState(
    isCurrentXingxuan && meta.supplier_max_unit_cost != null
      ? String(meta.supplier_max_unit_cost)
      : ""
  );
  const [autoPurchaseEnabled, setAutoPurchaseEnabled] = useState(
    isCurrentXingxuan ? meta.supplier_auto_purchase_enabled !== false : true
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const salePrice = Number(sku?.price ?? product.price ?? 0);

  useEffect(() => {
    if (initialProductId) {
      void loadDetail(initialProductId, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function applySuggestedCost(rawPrice: string, preserveCap: boolean) {
    if (!rawPrice) return;
    setSupplierCost(rawPrice);
    if (preserveCap) return;
    const numericPrice = Number(rawPrice);
    if (Number.isFinite(numericPrice) && numericPrice > 0) {
      const targetCap =
        salePrice > 0.02
          ? Math.min(Number((numericPrice * 1.15).toFixed(4)), Number((salePrice - 0.01).toFixed(4)))
          : Number((numericPrice * 1.15).toFixed(4));
      setMaxUnitCost(String(Math.max(0.01, targetCap)));
    }
  }

  async function searchCatalog() {
    setSearching(true);
    setSearchError(null);
    try {
      const url =
        "/api/admin/suppliers/xingxuan?resource=products" +
        (query.trim() ? `&q=${encodeURIComponent(query.trim())}` : "");
      const res = await fetch(url, { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        products?: XingxuanProductItem[];
      };
      if (!res.ok) throw new Error(data.error || "星选 AI 商品目录读取失败");
      setProducts(Array.isArray(data.products) ? data.products : []);
    } catch (e) {
      setSearchError(e instanceof Error ? e.message : "星选 AI 商品目录读取失败");
    } finally {
      setSearching(false);
    }
  }

  async function loadDetail(itemId: string, preserve = false) {
    const trimmed = itemId.trim();
    if (!trimmed) return;
    setDetailLoading(true);
    setDetailError(null);
    try {
      const res = await fetch(
        `/api/admin/suppliers/xingxuan?resource=product&id=${encodeURIComponent(trimmed)}`,
        { cache: "no-store" }
      );
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        product?: XingxuanProductItem;
      };
      if (!res.ok) throw new Error(data.error || "星选 AI 商品详情读取失败");
      const prod = data.product;
      if (!prod) throw new Error("上游未返回商品详情");
      setDetail(prod);
      setSupplierProductId(String(prod.id));
      const variants = Array.isArray(prod.skuVariants) ? prod.skuVariants : [];
      if (!preserve) {
        if (variants.length === 1) {
          const onlySku = variants[0];
          setSupplierSkuId(String(onlySku.id));
          applySuggestedCost(onlySku.price || prod.price, false);
        } else {
          setSupplierSkuId("");
          applySuggestedCost(prod.price, false);
        }
      }
    } catch (e) {
      setDetailError(e instanceof Error ? e.message : "星选 AI 商品详情读取失败");
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleSave() {
    if (saving) return;
    setSaveError(null);
    const pid = supplierProductId.trim();
    const sid = supplierSkuId.trim();
    const maxCost = maxUnitCost.trim();
    const refCost = supplierCost.trim();

    if (!/^[1-9][0-9]{0,11}$/.test(pid)) {
      const msg = "请填写有效的正整数星选商品 ID。";
      setSaveError(msg);
      toast.error(msg);
      return;
    }
    if (sid && !/^[1-9][0-9]{0,11}$/.test(sid)) {
      const msg = "星选 SKU ID 必须为正整数（或留空）。";
      setSaveError(msg);
      toast.error(msg);
      return;
    }
    if (!maxCost || !Number.isFinite(Number(maxCost)) || Number(maxCost) <= 0) {
      const msg = "请填写大于 0 的最高成本熔断上限（CNY）。";
      setSaveError(msg);
      toast.error(msg);
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(
        `/api/admin/suppliers/xingxuan/bindings/${encodeURIComponent(product.id)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            website_sku_id: sku?.id ?? null,
            supplier_product_id: pid,
            supplier_sku_id: sid || null,
            supplier_cost: refCost || null,
            supplier_max_unit_cost: maxCost,
            supplier_auto_purchase_enabled: autoPurchaseEnabled,
          }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        product?: AdminProduct;
        sku?: AdminProductSku | null;
      };
      if (!res.ok) throw new Error(data.error || "保存星选 AI 绑定失败");
      toast.success("星选 AI 绑定已保存");
      onSaved({ product: data.product, sku: data.sku ?? null });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "保存星选 AI 绑定失败";
      setSaveError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  async function handleUnbind() {
    if (saving) return;
    if (typeof window !== "undefined" && !window.confirm("确定解除当前商品与星选 AI 的绑定吗？")) {
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const qs = sku?.id ? `?website_sku_id=${encodeURIComponent(sku.id)}` : "";
      const res = await fetch(
        `/api/admin/suppliers/xingxuan/bindings/${encodeURIComponent(product.id)}${qs}`,
        { method: "DELETE" }
      );
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        product?: AdminProduct;
        sku?: AdminProductSku | null;
      };
      if (!res.ok) throw new Error(data.error || "解除星选 AI 绑定失败");
      toast.success("已解除星选 AI 绑定");
      onSaved({ product: data.product, sku: data.sku ?? null });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "解除星选 AI 绑定失败";
      setSaveError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  const skuVariants = detail && Array.isArray(detail.skuVariants) ? detail.skuVariants : [];

  return (
    <section className="mt-5 space-y-4">
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
        <div className="text-xs font-semibold text-slate-900">1. 搜索或拉取星选 AI 商品目录</div>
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
            {searchError}（您也可以直接在下方手动填入星选商品 ID / SKU ID 保存绑定）
          </p>
        ) : null}

        {products.length > 0 ? (
          <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-white divide-y divide-slate-100 text-xs">
            {products.map((item) => (
              <button
                key={String(item.id)}
                type="button"
                onClick={() => void loadDetail(String(item.id), false)}
                className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-indigo-50/60"
              >
                <div className="min-w-0 pr-2">
                  <div className="font-medium text-slate-900 truncate">{item.title}</div>
                  <div className="font-mono text-[11px] text-slate-500">
                    #{item.id}
                    {item.variantsCount && item.variantsCount > 0 ? ` · ${item.variantsCount} 个规格` : ""}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="font-semibold text-emerald-700">{item.price ? `¥${item.price}` : "—"}</div>
                  <div className="text-[10px] text-slate-500">库存 {item.stock}</div>
                </div>
              </button>
            ))}
          </div>
        ) : null}

        {detailError ? (
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
            {detailError}
          </p>
        ) : null}

        {skuVariants.length > 0 ? (
          <div className="space-y-1.5 pt-1">
            <div className="text-[11px] font-medium text-slate-600">
              上游商品「{detail?.title}」规格列表（点击自动填入 SKU ID 与参考进价）：
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {skuVariants.map((variant) => {
                const isPicked = String(variant.id) === supplierSkuId.trim();
                return (
                  <button
                    key={String(variant.id)}
                    type="button"
                    onClick={() => {
                      setSupplierSkuId(String(variant.id));
                      applySuggestedCost(variant.price || detail?.price || "", false);
                    }}
                    className={
                      "flex items-center justify-between rounded-lg border px-2.5 py-2 text-left text-xs transition " +
                      (isPicked
                        ? "border-indigo-400 bg-indigo-50 text-indigo-900"
                        : "border-slate-200 bg-white text-slate-800 hover:bg-slate-50")
                    }
                  >
                    <div className="min-w-0 pr-2">
                      <div className="truncate font-medium">{variant.title}</div>
                      <div className="font-mono text-[10px] text-slate-500">SKU #{variant.id}</div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-semibold text-emerald-700">{variant.price ? `¥${variant.price}` : "—"}</div>
                      <div className="text-[10px] text-slate-500">
                        库存 {variant.stockStatus === "unlimited" ? "无限" : (variant.stockQuantity ?? "—")}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
        <div className="flex items-center justify-between">
          <div className="text-xs font-semibold text-slate-900">2. 核对星选 AI 绑定参数</div>
          {detailLoading ? <span className="text-xs text-slate-500">正在读取实时详情...</span> : null}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label className="text-xs">星选商品 ID (supplier_product_id) *</Label>
            <div className="mt-1 flex gap-1.5">
              <Input
                value={supplierProductId}
                onChange={(e) => setSupplierProductId(e.target.value)}
                placeholder="例如：3269"
                className="h-9 font-mono text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-9 shrink-0 text-xs"
                onClick={() => void loadDetail(supplierProductId, false)}
                disabled={detailLoading}
              >
                读详情
              </Button>
            </div>
          </div>

          <div>
            <Label className="text-xs">星选 SKU ID (supplier_sku_id)</Label>
            <Input
              value={supplierSkuId}
              onChange={(e) => setSupplierSkuId(e.target.value)}
              placeholder="例如：4904（多规格建议点选上方填入）"
              className="mt-1 h-9 font-mono text-xs"
            />
          </div>

          <div>
            <Label className="text-xs">参考进价 (CNY)</Label>
            <Input
              value={supplierCost}
              onChange={(e) => setSupplierCost(e.target.value)}
              placeholder="例如：8.00"
              className="mt-1 h-9 font-mono text-xs"
            />
          </div>

          <div>
            <Label className="text-xs">最高成本熔断上限 (CNY) *</Label>
            <Input
              value={maxUnitCost}
              onChange={(e) => setMaxUnitCost(e.target.value)}
              placeholder="例如：21.00"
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

        {saveError ? (
          <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {saveError}
          </p>
        ) : null}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
          {isCurrentXingxuan ? (
            <Button type="button" variant="destructive" size="sm" onClick={handleUnbind} disabled={saving}>
              解除绑定
            </Button>
          ) : null}
          <Button type="button" size="sm" onClick={handleSave} disabled={saving}>
            {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
            保存星选 AI 绑定
          </Button>
        </div>
      </div>
    </section>
  );
}
