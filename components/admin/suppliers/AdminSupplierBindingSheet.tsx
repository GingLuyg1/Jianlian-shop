"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Check, ExternalLink } from "lucide-react";
import { toast } from "sonner";

import glass from "@/components/admin/v2/AdminPremiumGlass.module.css";
import AdminErrorState from "@/components/admin/AdminErrorState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { AdminProduct, AdminProductSku } from "@/lib/supabase/admin-catalog";
import BitrefillSkuBindingFields from "./BitrefillSkuBindingFields";
import DidipifaSkuBindingFields from "./DidipifaSkuBindingFields";
import XingxuanSkuBindingFields from "./XingxuanSkuBindingFields";
import XiamuidSkuBindingFields from "./XiamuidSkuBindingFields";
import TigeraccSkuBindingFields from "./TigeraccSkuBindingFields";

function formatSupplierDisplayName(code: string) {
  if (code === "daju") return "大橘（已停用）";
  if (code === "didipifa") return "滴滴批发网";
  if (code === "kuajingzy") return "跨境资源网（已下线）";
  if (code === "xingxuan") return "星选 AI";
  if (code === "xiamuid") return "下木供应链";
  if (code === "tigeracc") return "老虎网";
  if (code === "bitrefill") return "Bitrefill";
  return code;
}

type BindingSavedProduct = {
  metadata?: Record<string, unknown> | null;
  delivery_type?: AdminProduct["delivery_type"];
  stock?: number;
  sku?: AdminProductSku | null;
};

type Props = {
  open: boolean;
  product: AdminProduct | null;
  sku?: AdminProductSku | null;
  onOpenChange: (open: boolean) => void;
  onSaved: (saved: BindingSavedProduct) => void;
};

function readString(metadata: Record<string, unknown>, key: string) {
  const value = metadata[key];
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

export default function AdminSupplierBindingSheet({ open, product, sku = null, onOpenChange, onSaved }: Props) {
  const [provider, setProvider] = useState("didipifa");

  useEffect(() => {
    if (!open || !product) return;
    const sourceMetadata = sku?.metadata ?? product.metadata;
    const metadata = sourceMetadata && typeof sourceMetadata === "object" && !Array.isArray(sourceMetadata) ? sourceMetadata : {};
    setProvider(
      metadata.supplier === "tigeracc"
        ? "tigeracc"
        : metadata.supplier === "xiamuid"
          ? "xiamuid"
          : metadata.supplier === "xingxuan"
            ? "xingxuan"
            : metadata.supplier === "bitrefill" || metadata.supplier_binding_candidate
              ? "bitrefill"
              : "didipifa"
    );
  }, [open, product, sku]);

  const sourceMetadata = sku?.metadata ?? product?.metadata;
  const metadata = sourceMetadata && typeof sourceMetadata === "object" && !Array.isArray(sourceMetadata) ? sourceMetadata : {};
  const currentSupplier = metadata.fulfillment_source === "supplier" ? readString(metadata, "supplier") : "";
  const currentSupplierProductId = readString(metadata, "supplier_product_id");

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className={glass.supplierSheet}>
        <SheetHeader className={glass.supplierHeader}>
          <SheetTitle className="text-xl text-slate-900">供应商绑定</SheetTitle>
          <SheetDescription>选择供货来源，核对商品、规格和成本后保存。</SheetDescription>
        </SheetHeader>
        <div className={glass.supplierBody}>
          {product ? (
            <>
              <section className={glass.supplierSummary}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="break-words font-semibold text-slate-900">{product.name}</h2>
                    <p className="mt-1 break-all font-mono text-xs text-slate-500">
                      {sku ? `${sku.sku_title ?? sku.sku_code} · ${sku.id}` : product.id}
                    </p>
                  </div>
                  <Badge variant="outline">{currentSupplier ? `已绑定：${formatSupplierDisplayName(currentSupplier)}` : "未绑定"}</Badge>
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                  <div><dt className="text-slate-500">当前售价</dt><dd className="mt-1 font-semibold text-slate-900">¥{(sku?.price ?? product.price).toFixed(2)}</dd></div>
                  <div><dt className="text-slate-500">绑定层级</dt><dd className="mt-1">{sku ? "网站商品规格" : "商品"}</dd></div>
                  <div><dt className="text-slate-500">当前供应商</dt><dd className="mt-1">{currentSupplier ? formatSupplierDisplayName(currentSupplier) : "尚未绑定"}</dd></div>
                  <div><dt className="text-slate-500">当前供应商商品 ID</dt><dd className="mt-1 break-all">{currentSupplierProductId || "—"}</dd></div>
                </dl>
              </section>

              <div className={glass.providerTabs} role="group" aria-label="选择供应商">
                {[
                  { value: "didipifa", name: "滴滴批发网", note: "Didipifa · 自动发货与方案C熔断" },
                  { value: "tigeracc", name: "老虎网", note: "TigerAcc · 全站主力货盘与 ¥500 熔断" },
                  { value: "xiamuid", name: "下木供应链", note: "Apple ID 补充 · 默认关闭门禁" },
                  { value: "xingxuan", name: "星选 AI", note: "Xingxuan · AI 账号/助力自动采购" },
                  { value: "bitrefill", name: "Bitrefill", note: "礼品卡与话费卡规格绑定" },
                ].map(option => (
                  <button key={option.value} type="button" aria-pressed={provider === option.value} onClick={() => setProvider(option.value)}>
                    <span><span className="block text-sm font-semibold">{option.name}</span><span className="mt-1 block text-xs">{option.note}</span></span>
                    {provider === option.value ? <Check className="h-4 w-4 shrink-0" aria-hidden="true" /> : null}
                  </button>
                ))}
              </div>

              {provider === "didipifa" ? (
                <DidipifaSkuBindingFields
                  key={`didi:${product.id}:${sku?.id ?? "root"}`}
                  product={product}
                  sku={sku}
                  onSaved={saved => {
                    onSaved({
                      ...(saved.product && typeof saved.product === "object" ? saved.product : {}),
                      sku: saved.sku ?? null,
                    });
                    onOpenChange(false);
                  }}
                />
              ) : provider === "tigeracc" ? (
                <TigeraccSkuBindingFields
                  key={`tigeracc:${product.id}:${sku?.id ?? "root"}`}
                  product={product}
                  sku={sku}
                  onSaved={saved => {
                    onSaved({
                      ...(saved.product && typeof saved.product === "object" ? saved.product : {}),
                      sku: saved.sku ?? null,
                    });
                    onOpenChange(false);
                  }}
                />
              ) : provider === "xiamuid" ? (
                <XiamuidSkuBindingFields
                  key={`xiamuid:${product.id}:${sku?.id ?? "root"}`}
                  product={product}
                  sku={sku}
                  onSaved={saved => {
                    onSaved({
                      ...(saved.product && typeof saved.product === "object" ? saved.product : {}),
                      sku: saved.sku ?? null,
                    });
                    onOpenChange(false);
                  }}
                />
              ) : provider === "xingxuan" ? (
                <XingxuanSkuBindingFields
                  key={`xingxuan:${product.id}:${sku?.id ?? "root"}`}
                  product={product}
                  sku={sku}
                  onSaved={saved => {
                    onSaved({
                      ...(saved.product && typeof saved.product === "object" ? saved.product : {}),
                      sku: saved.sku ?? null,
                    });
                    onOpenChange(false);
                  }}
                />
              ) : sku ? (
                <div className="mt-5">
                  <BitrefillSkuBindingFields
                    key={`${product.id}:${sku.id}`}
                    product={product}
                    sku={sku}
                    onSaved={saved => {
                      onSaved({ sku: saved.sku });
                      toast.success("Bitrefill 候选已保存，原采购来源未改变");
                      onOpenChange(false);
                    }}
                  />
                </div>
              ) : (
                <p role="alert" className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                  Bitrefill 仅允许逐个商品规格绑定，请从商品规格行打开。
                </p>
              )}
            </>
          ) : <AdminErrorState title="未选择网站商品" description="请关闭后从商品列表重新打开。" />}
        </div>
        <SheetFooter className={glass.supplierFooter}>
          <div className="flex w-full items-center justify-end gap-2">
            <Button asChild variant="outline" className={glass.secondary}><Link href="/admin/suppliers">供应商中心<ExternalLink className="ml-2 h-4 w-4" /></Link></Button>
            <Button variant="outline" className={glass.secondary} onClick={() => onOpenChange(false)}>取消</Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
