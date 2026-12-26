"use client";

import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { Product } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { SkuOption } from "@/components/checkout/checkout-helpers";

export function CheckoutMobileDrawer({
  isMobile,
  previewWidth,
  mobileOrderDrawerOpen,
  setMobileOrderDrawerOpen,
  submitLoading,
  productLoading,
  displayProduct,
  amountLabel,
  quantity,
  hasSku,
  selectedSku,
  skuOptions,
  purchaseCardNode,
}: {
  isMobile: boolean;
  previewWidth: number | null;
  mobileOrderDrawerOpen: boolean;
  setMobileOrderDrawerOpen: (open: boolean) => void;
  submitLoading: boolean;
  productLoading: boolean;
  displayProduct: Product;
  amountLabel: string;
  quantity: number;
  hasSku: boolean;
  selectedSku?: SkuOption;
  skuOptions: SkuOption[];
  purchaseCardNode: ReactNode;
}) {
  if (!isMobile || typeof document === "undefined") {
    return null;
  }

  const maxWidthStyle = previewWidth
    ? `${previewWidth >= 412 && previewWidth < 1024 ? Math.round(previewWidth / 1.2) : previewWidth}px`
    : undefined;

  const hasAnyAvailableSku =
    hasSku &&
    skuOptions.some(
      (sku) =>
        sku.status !== "sold_out" &&
        sku.status !== "inactive" &&
        (typeof sku.stock !== "number" || sku.stock > 0)
    );
  const isAllOutOfStock = displayProduct.stockStatus === "out-of-stock" && !hasAnyAvailableSku;
  const isSelectedSkuOutOfStockOnly = displayProduct.stockStatus === "out-of-stock" && hasAnyAvailableSku;

  return createPortal(
    <>
      <div
        data-testid="mobile-checkout-sticky-bar"
        style={{ maxWidth: maxWidthStyle }}
        className="fixed bottom-0 left-0 right-0 z-[84] mx-auto border-t border-orange-200/85 bg-white/95 px-3.5 py-2.5 pb-[max(10px,env(safe-area-inset-bottom))] shadow-[0_-10px_28px_rgba(92,50,18,0.12)] backdrop-blur-md"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[19px] font-extrabold leading-none tabular-nums text-primary">
                {amountLabel}
              </span>
              {quantity > 1 ? (
                <span className="text-[11px] font-semibold text-muted-foreground">
                  ×{quantity}
                </span>
              ) : null}
            </div>
            <div className="mt-1 truncate text-[11px] font-medium text-slate-500">
              {hasSku && selectedSku
                ? `已选：${selectedSku.label}`
                : displayProduct.deliveryLabel}
            </div>
          </div>
          <button
            type="button"
            data-testid="mobile-checkout-open-drawer-btn"
            onClick={() => setMobileOrderDrawerOpen(true)}
            disabled={productLoading || isAllOutOfStock}
            className={cn(
              "inline-flex h-10 shrink-0 whitespace-nowrap items-center justify-center rounded-full px-4 sm:px-5 text-sm font-bold text-white shadow-[0_6px_16px_rgba(216,88,20,0.28)] transition-all active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-55",
              isAllOutOfStock
                ? "bg-slate-400 shadow-none"
                : "bg-gradient-to-r from-[#eb6f24] to-[#d85814]"
            )}
          >
            {isAllOutOfStock
              ? "暂无库存"
              : isSelectedSkuOutOfStockOnly
                ? "切换规格 / 下单"
                : hasSku && skuOptions.length > 1
                  ? "选规格 / 下单"
                  : "立即下单"}
          </button>
        </div>
      </div>

      <div
        aria-hidden={!mobileOrderDrawerOpen}
        onClick={() => {
          if (!submitLoading) setMobileOrderDrawerOpen(false);
        }}
        className={cn(
          "fixed inset-0 z-[86] bg-slate-950/45 backdrop-blur-[3px] transition-opacity duration-200",
          mobileOrderDrawerOpen ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
        )}
      />

      <div
        data-testid="mobile-checkout-drawer"
        role="dialog"
        aria-modal={mobileOrderDrawerOpen}
        aria-label="选择规格与下单"
        style={{ maxWidth: maxWidthStyle }}
        className={cn(
          "fixed bottom-0 left-0 right-0 z-[87] mx-auto flex max-h-[84dvh] flex-col overflow-hidden rounded-t-[24px] border-t border-orange-200/80 bg-[#fffdfa] shadow-[0_-18px_48px_rgba(15,23,42,0.24)] transition-transform duration-240 ease-out",
          mobileOrderDrawerOpen ? "pointer-events-auto translate-y-0" : "pointer-events-none translate-y-full"
        )}
      >
        <div className="flex shrink-0 flex-col border-b border-orange-100/90 bg-gradient-to-r from-[#fff8ef] via-white to-[#fffaf4] px-4 pb-2.5 pt-2">
          <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-orange-200/90" aria-hidden="true" />
          <div className="flex items-start justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-bold text-slate-900">
                {displayProduct.name}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2">
                <span className="text-base font-extrabold tabular-nums text-primary">
                  {amountLabel}
                </span>
                {hasSku && selectedSku ? (
                  <span className="max-w-[200px] truncate rounded-full border border-orange-200/80 bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-orange-800">
                    {selectedSku.label}
                  </span>
                ) : null}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileOrderDrawerOpen(false)}
              aria-label="收起下单抽屉"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-orange-200/75 bg-white text-slate-600 shadow-xs transition-colors active:scale-95"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain touch-pan-y px-3 pb-[max(20px,env(safe-area-inset-bottom))] pt-2.5 [-webkit-overflow-scrolling:touch]">
          {purchaseCardNode}
        </div>
      </div>
    </>,
    document.body
  );
}
