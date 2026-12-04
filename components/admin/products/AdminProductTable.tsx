"use client";

import { useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { Portal as HoverCardPortal } from "@radix-ui/react-hover-card";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import AdminEmptyState from "@/components/admin/AdminEmptyState";
import AdminSyncedHorizontalScroller from "@/components/admin/AdminSyncedHorizontalScroller";
import glass from "@/components/admin/v2/AdminPremiumGlass.module.css";
import { getSupplierUiDefinition } from "@/components/admin/suppliers/supplier-ui-registry";
import type { AdminCategory, AdminProduct, ProductStatus } from "@/lib/supabase/admin-catalog";
import { getSupplierStockEvidence } from "@/lib/products/sku-activation-readiness.mjs";
import { cn } from "@/lib/utils";
import {
  deliveryLabel,
  formatAdminDate,
  getCategoryPath,
  getExtendedDeliveryLabel,
  hasChildren,
  HORIZONTAL_TEXT_CLASS,
  PRODUCT_FALLBACK_IMAGE,
  productStatusClass,
  productStatusLabel,
  resolveExtendedDeliveryMode,
} from "@/components/admin/products/admin-products-helpers";

export function ProductTableSkeleton() {
  return (
    <div className="min-h-[240px] flex-1 space-y-2 overflow-hidden md:min-h-0" role="status" aria-label="正在读取商品列表">
      {Array.from({ length: 8 }).map((_, index) => (
        <div key={index} aria-hidden="true" className={cn(glass.loading, "h-14 rounded-xl motion-safe:animate-pulse")} />
      ))}
    </div>
  );
}

export function CategoryTreeSkeleton() {
  return (
    <div className="space-y-3">
      {Array.from({ length: 5 }).map((_, index) => (
        <div key={index} className="h-16 animate-pulse rounded-xl bg-slate-100" />
      ))}
    </div>
  );
}


export function SupplierBindingBadge({ product }: { product: AdminProduct }) {
  const summary = product.operational_summary;
  const effectiveMode = resolveExtendedDeliveryMode(
    product.effective_delivery_mode ?? product.delivery_type,
    product.metadata
  );
  if (product.has_skus && summary) {
    if (summary.supplier_unbound === 0 && !summary.supplier_bound) {
      if (effectiveMode === "automatic_digital_inventory") {
        return (
          <Badge
            variant="outline"
            className={cn(
              "whitespace-nowrap px-1.5 text-[10px]",
              summary.local_inventory_available > 0
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-amber-200 bg-amber-50 text-amber-700"
            )}
            title="当前为自动发货-数字库存模式，直接由后台数字库存发货"
          >
            {summary.local_inventory_available > 0 ? "数字库存 · 已绑" : "数字库存 · 待绑"}
          </Badge>
        );
      }
      return (
        <Badge variant="outline" className="whitespace-nowrap border-slate-200 bg-slate-50 px-1.5 text-[10px] text-slate-400">
          无需绑定
        </Badge>
      );
    }
    const stockIssue = summary.supplier_stock_error > 0
      ? `${summary.supplier_stock_error} 同步错误`
      : summary.supplier_stock_stale > 0
        ? `${summary.supplier_stock_stale} 库存陈旧`
        : summary.supplier_stock_unknown > 0
          ? `${summary.supplier_stock_unknown} 未同步`
          : "";
    return (
      <div className="flex flex-col items-center gap-0.5">
        <Badge
          variant="outline"
          className={cn("whitespace-nowrap px-1.5 text-[10px]", summary.supplier_unbound > 0 ? "border-amber-200 bg-amber-50 text-amber-700" : "border-blue-200 bg-blue-50 text-blue-700")}
          title={summary.supplier_unbound > 0 ? "存在尚未绑定供应商的「自动发货-供应商」规格。" : "所有供应商规格均具备完整绑定"}
        >
          {summary.supplier_unbound > 0 ? `${summary.supplier_unbound} 规格未绑定` : "规格全部已绑定"}
        </Badge>
        {stockIssue ? <span className="text-[10px] font-medium text-amber-700">{stockIssue}</span> : null}
      </div>
    );
  }
  const metadata = product.metadata && typeof product.metadata === "object" && !Array.isArray(product.metadata)
    ? product.metadata
    : {};
  const isSupplierFulfillment = metadata.fulfillment_source === "supplier";
  const supplier = isSupplierFulfillment && typeof metadata.supplier === "string" ? metadata.supplier : "";
  const supplierProductId = typeof metadata.supplier_product_id === "string" || typeof metadata.supplier_product_id === "number"
    ? String(metadata.supplier_product_id)
    : "";
  if (!supplier) {
    if (effectiveMode === "automatic_digital_inventory") {
      return <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700">数字库存</Badge>;
    }
    if (effectiveMode !== "automatic") {
      return <Badge variant="outline" className="border-slate-200 bg-slate-50 text-slate-400">无需绑定</Badge>;
    }
    return <Badge variant="outline" className="border-slate-200 bg-slate-50 text-slate-500">未绑定</Badge>;
  }
  const definition = getSupplierUiDefinition(supplier);
  const evidence = getSupplierStockEvidence(metadata);
  const stockLabel = evidence.ready
    ? null
    : evidence.sync_status && evidence.sync_status !== "synced"
      ? "供应商库存：需复核"
      : "供应商库存：未同步";
  return <div className="flex max-w-full flex-col items-center gap-0.5 overflow-hidden"><Badge variant="outline" className={cn("max-w-full truncate whitespace-nowrap", definition ? "border-blue-200 bg-blue-50 text-blue-700" : "border-amber-200 bg-amber-50 text-amber-700")}>{definition?.name ?? supplier}</Badge>{supplierProductId ? <span className="max-w-full truncate font-mono text-[10px] text-slate-500" title={`#${supplierProductId}`}>#{supplierProductId}</span> : null}{stockLabel ? <span className="max-w-full truncate text-[10px] font-medium text-amber-700">{stockLabel}</span> : null}</div>;
}

type OperationTag = { text: string; tone: "info" | "success" | "warning" | "orange" };

function OperationTag({ tag }: { tag: OperationTag }) {
  return <span className={glass.tag} data-tone={tag.tone} title={tag.text}>{tag.text}</span>;
}

export function ProductOperationsSummary({ product }: { product: AdminProduct }) {
  const [overflowOpen, setOverflowOpen] = useState(false);
  const summary = product.operational_summary;
  if (!product.has_skus || !summary) return null;

  const tags: OperationTag[] = [];
  if (summary.sku_total >= 2) tags.push({ text: "多商品规格", tone: "info" });
  if (summary.fulfillment_ready > 0) tags.push({ text: `${summary.fulfillment_ready} 可以销售`, tone: "success" });
  if (summary.fulfillment_attention > 0) tags.push({ text: `${summary.fulfillment_attention} 需要注意`, tone: "warning" });
  if (summary.requires_verification > 0) tags.push({ text: `${summary.requires_verification} 待验证`, tone: "orange" });
  if (summary.supplier_unbound > 0) tags.push({ text: `${summary.supplier_unbound} 未绑定`, tone: "warning" });
  if (tags.length === 0) return null;

  return (
    <div className={glass.tagLine}>
      {tags.slice(0, 3).map(tag => <OperationTag key={tag.text} tag={tag} />)}
      {tags.length > 3 ? (
        <HoverCard open={overflowOpen} onOpenChange={setOverflowOpen} openDelay={120} closeDelay={150}>
          <HoverCardTrigger asChild>
            <button
              type="button"
              className={glass.moreTags}
              aria-label={`查看另外 ${tags.length - 3} 个商品标签`}
              aria-expanded={overflowOpen}
              onClick={() => setOverflowOpen(true)}
              onFocus={() => setOverflowOpen(true)}
            >
              …
            </button>
          </HoverCardTrigger>
          <HoverCardPortal>
            <HoverCardContent align="start" sideOffset={6} className={glass.tagPopup}>
              {tags.map(tag => <OperationTag key={tag.text} tag={tag} />)}
            </HoverCardContent>
          </HoverCardPortal>
        </HoverCard>
      ) : null}
    </div>
  );
}

function ProductThumbPreview({ src }: { src: string }) {
  const [hovered, setHovered] = useState(false);
  const safeSrc = src || PRODUCT_FALLBACK_IMAGE;
  return (
    <div
      className="relative h-10 w-10 shrink-0 overflow-visible"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="h-10 w-10 overflow-hidden rounded-lg border border-[#dce3ee] bg-white">
        <img
          src={safeSrc}
          alt=""
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
          onError={(event) => {
            event.currentTarget.src = PRODUCT_FALLBACK_IMAGE;
          }}
        />
      </div>
      {hovered ? (
        <div className="pointer-events-none absolute left-12 top-0 z-30 h-40 w-40 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
          <img
            src={safeSrc}
            alt=""
            decoding="async"
            className="h-full w-full rounded-lg object-cover"
            onError={(event) => {
              event.currentTarget.src = PRODUCT_FALLBACK_IMAGE;
            }}
          />
        </div>
      ) : null}
    </div>
  );
}

export function ProductTable({
  categoryMap,
  categories,
  products,
  onCopy,
  onDelete,
  onEdit,
  onCopyText,
  onStatusChange,
  onSupplierBinding,
  onSupplierStockSync,
  hasFilters,
}: {
  categoryMap: Map<string, AdminCategory>;
  categories: AdminCategory[];
  products: AdminProduct[];
  onCopy: (product: AdminProduct) => void;
  onDelete: (id: string) => void;
  onEdit: (product: AdminProduct) => void;
  onCopyText: (value: string, successText: string) => void | Promise<void>;
  onStatusChange: (id: string, status: ProductStatus) => void;
  onSupplierBinding: (product: AdminProduct) => void;
  onSupplierStockSync: (product: AdminProduct) => void;
  hasFilters: boolean;
}) {
  return (
    <div className="flex min-h-[240px] min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-[#dce3ee] md:min-h-0">
    <AdminSyncedHorizontalScroller>
      <table className={cn(glass.table, "w-full min-w-[1240px] table-fixed caption-bottom text-sm")}>
        <colgroup>
          <col className="w-[248px]" />
          <col className="w-[104px]" />
          <col className="w-[104px]" />
          <col className="w-[74px]" />
          <col className="w-[84px]" />
          <col className="w-[118px]" />
          <col className="w-[132px]" />
          <col className="w-[82px]" />
          <col className="w-[132px]" />
          <col className="w-[162px]" />
        </colgroup>
        <TableHeader className="sticky top-0 z-20">
          <TableRow>
            <TableHead className={cn("h-10 px-3 text-center text-xs whitespace-nowrap", HORIZONTAL_TEXT_CLASS)}>商品</TableHead>
            <TableHead className={cn("h-10 px-3 text-center text-xs whitespace-nowrap", HORIZONTAL_TEXT_CLASS)}>网址标识 (Slug)</TableHead>
            <TableHead className={cn("h-10 px-3 text-center text-xs whitespace-nowrap", HORIZONTAL_TEXT_CLASS)}>分类路径</TableHead>
            <TableHead className={cn("h-10 px-3 text-center text-xs whitespace-nowrap", HORIZONTAL_TEXT_CLASS)}>售价</TableHead>
            <TableHead className={cn("h-10 px-3 text-center text-xs whitespace-nowrap", HORIZONTAL_TEXT_CLASS)}>库存</TableHead>
            <TableHead className={cn("h-10 px-3 text-center text-xs whitespace-nowrap", HORIZONTAL_TEXT_CLASS)}>交付方式</TableHead>
            <TableHead className={cn("h-10 px-3 text-center text-xs whitespace-nowrap", HORIZONTAL_TEXT_CLASS)}>供应商</TableHead>
            <TableHead className={cn("h-10 px-3 text-center text-xs whitespace-nowrap", HORIZONTAL_TEXT_CLASS)}>状态</TableHead>
            <TableHead className={cn("h-10 px-3 text-center text-xs whitespace-nowrap", HORIZONTAL_TEXT_CLASS)}>更新时间</TableHead>
            <TableHead className={cn("sticky right-0 z-30 h-10 border-l border-slate-200/80 bg-[#f3f6fc] px-3 text-center text-xs whitespace-nowrap shadow-[-8px_0_12px_-10px_rgba(15,23,42,0.22)]", HORIZONTAL_TEXT_CLASS)}>操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {products.length === 0 ? (
            <TableRow>
              <TableCell colSpan={10} className="h-48">
                <AdminEmptyState
                  className="min-h-[180px]"
                  title={hasFilters ? "没有符合条件的商品" : "暂无商品数据"}
                  description={hasFilters ? "请调整筛选条件后再试。" : "新增商品后会显示在这里。"}
                />
              </TableCell>
            </TableRow>
          ) : (
            products.map((product) => {
              const categoryPath = getCategoryPath(product.category_id, categoryMap);
              const category = product.category_id ? categoryMap.get(product.category_id) : null;
              const hasCategoryIssue = Boolean(!category || hasChildren(categories, product.category_id ?? ""));
              const effectiveStock = product.has_skus
                ? product.operational_summary?.effective_stock ?? product.stock
                : product.stock;

              return (
              <TableRow key={product.id} data-attention={hasCategoryIssue || undefined}>
                <TableCell className="min-w-0 px-3 py-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <ProductThumbPreview src={product.image_url || PRODUCT_FALLBACK_IMAGE} />
                    <div className="min-w-0 leading-tight">
                      <div
                        className="truncate text-sm font-semibold text-slate-900"
                        title={product.name}
                        onDoubleClick={() => onCopyText(product.name, "商品名称已复制")}
                      >
                        {product.name}
                      </div>
                      {(product.operational_summary?.sku_total ?? 0) >= 2 ? <Badge variant="outline" className="mt-1 h-5 border-blue-200 bg-blue-50 px-1.5 text-[10px] text-blue-700">多商品规格</Badge> : null}
                      <ProductOperationsSummary product={product} />
                    </div>
                  </div>
                </TableCell>
                <TableCell
                  className={cn("cursor-copy truncate px-3 py-2 text-slate-500", HORIZONTAL_TEXT_CLASS)}
                  title={product.slug}
                  onDoubleClick={() => onCopyText(product.slug, "Slug 已复制")}
                >
                  {product.slug}
                </TableCell>
                <TableCell
                  className={cn("px-2 py-2 text-xs", hasCategoryIssue ? "text-orange-700" : "text-slate-600")}
                  title={hasCategoryIssue ? "分类层级异常" : categoryPath}
                >
                  <span className="line-clamp-2 break-words">{hasCategoryIssue ? "分类层级异常" : categoryPath}</span>
                </TableCell>
                <TableCell className={cn("px-3 py-2 text-center tabular-nums", HORIZONTAL_TEXT_CLASS)}>
                  ¥{product.price.toFixed(2)}
                </TableCell>
                <TableCell className={cn("px-2 py-2 text-center tabular-nums", effectiveStock === 0 ? "text-red-600" : effectiveStock <= 5 ? "text-orange-600" : "text-green-600")}>
                  <div className="font-semibold">{effectiveStock}</div>
                  <div className="mt-0.5 text-[10px] text-slate-500" title={product.has_skus ? "仅汇总在售商品规格库存" : undefined}>{product.has_skus ? "规格库存" : "商品库存"}</div>
                  {product.metadata?.supplier_stock_sync_status === "synced" ? <div className="mt-0.5 text-[10px] font-normal text-blue-600" title={typeof product.metadata.supplier_stock_synced_at === "string" ? `最后同步：${formatAdminDate(product.metadata.supplier_stock_synced_at)}` : "供应商同步"}>供应商同步</div> : null}
                </TableCell>
                <TableCell className={cn("overflow-hidden truncate px-2.5 py-2 text-center text-xs text-slate-600", HORIZONTAL_TEXT_CLASS)} title={getExtendedDeliveryLabel(product.effective_delivery_mode ?? product.delivery_type, product.metadata)}>
                  {getExtendedDeliveryLabel(product.effective_delivery_mode ?? product.delivery_type, product.metadata)}
                </TableCell>
                <TableCell className="overflow-hidden px-2.5 py-2 text-center">
                  <SupplierBindingBadge product={product} />
                </TableCell>
                <TableCell className="px-2 py-2 text-center">
                  <div className="flex w-full justify-center">
                    <Badge
                      variant="outline"
                      className={cn(
                        "inline-flex h-6 min-w-[64px] justify-center rounded-full px-2 text-xs font-medium",
                        HORIZONTAL_TEXT_CLASS,
                        productStatusClass[product.status]
                      )}
                    >
                      {productStatusLabel[product.status]}
                    </Badge>
                  </div>
                </TableCell>
                <TableCell className="px-2 py-2 text-center">
                  <time className="block whitespace-nowrap text-xs tabular-nums text-slate-500">
                    {formatAdminDate(product.updated_at)}
                  </time>
                </TableCell>
                <TableCell className="sticky right-0 z-10 border-l border-slate-200/80 bg-white px-2 py-2 shadow-[-8px_0_12px_-10px_rgba(15,23,42,0.18)]">
                  <div className="flex items-center justify-center gap-1.5 whitespace-nowrap">
                    <Button variant="ghost" size="sm" className="h-8 px-2" onClick={() => onEdit(product)}>
                      编辑
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className={cn("h-8 px-2", product.status === "active" ? "text-orange-600" : "text-green-700")}
                      onClick={() =>
                        onStatusChange(product.id, product.status === "active" ? "inactive" : "active")
                      }
                    >
                      {product.status === "active" ? "下架" : "上架"}
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="sm" className="h-8 px-2">
                          更多
                          <MoreHorizontal className="ml-1 h-3.5 w-3.5" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-32">
                        <DropdownMenuItem onClick={() => onSupplierBinding(product)}>
                          供应商绑定
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => onSupplierStockSync(product)} disabled={product.metadata?.supplier !== "daju"}>
                          同步库存
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="text-orange-600"
                          onClick={() => onStatusChange(product.id, "sold_out")}
                        >
                          标记售罄
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => onCopy(product)}>
                          复制商品
                        </DropdownMenuItem>
                        <DropdownMenuItem className="text-red-600" onClick={() => onDelete(product.id)}>
                          删除商品
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </TableCell>
              </TableRow>
              );
            })
          )}
        </TableBody>
      </table>
    </AdminSyncedHorizontalScroller>
    </div>
  );
}

