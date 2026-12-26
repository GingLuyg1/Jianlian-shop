"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Check, Copy, FileText, Printer, RotateCcw, ShieldCheck, SlidersHorizontal, X } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button, type ButtonProps } from "@/components/ui/button";
import {
  buildWhiteLabelReceipt,
  formatWhiteLabelReceiptPlainText,
  isOrderEligibleForWhiteLabelReceipt,
  type WhiteLabelReceipt,
  type WhiteLabelReceiptSplitOverride,
} from "@/lib/orders/white-label-receipt";
import { cn } from "@/lib/utils";

export type WhiteLabelReceiptOrderInput = Record<string, unknown>;

function statusStampClassName(code: WhiteLabelReceipt["paymentStatusCode"]) {
  if (code === "refunded") {
    return "border-rose-400 bg-rose-50 text-rose-800 print:border-rose-700 print:bg-white print:text-rose-800";
  }
  if (code === "partially_refunded") {
    return "border-amber-400 bg-amber-50 text-amber-800 print:border-amber-700 print:bg-white print:text-amber-800";
  }
  return "border-emerald-400 bg-emerald-50 text-emerald-800 print:border-emerald-700 print:bg-white print:text-emerald-800";
}

function ReceiptBrandLogoSvg() {
  return (
    <svg
      viewBox="0 0 100 100"
      width={34}
      height={34}
      className="shrink-0"
      aria-hidden="true"
      data-testid="white-label-receipt-brand-svg"
    >
      <path
        className="receipt-logo-primary"
        d="M 58 16 H 34 A 18 18 0 0 0 16 34 V 66 A 18 18 0 0 0 34 84 H 66 A 18 18 0 0 0 84 66 V 42"
        fill="none"
        stroke="#F8FAFC"
        strokeWidth={7}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        className="receipt-logo-primary"
        d="M 32 33 H 44 V 58 A 7.5 7.5 0 0 1 29 58 V 54"
        fill="none"
        stroke="#F8FAFC"
        strokeWidth={7}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        className="receipt-logo-accent-stroke"
        d="M 57 33 V 65.5 H 69"
        fill="none"
        stroke="#60A5FA"
        strokeWidth={7}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect
        className="receipt-logo-accent-fill"
        x={71}
        y={15}
        width={13}
        height={13}
        rx={3.5}
        fill="#60A5FA"
      />
    </svg>
  );
}

function ReceiptDocumentBody({ receipt }: { receipt: WhiteLabelReceipt }) {
  return (
    <div
      lang="en"
      data-testid="white-label-receipt-document"
      className="receipt-document-sheet overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-xs"
    >
      {/* Top official header bar (screen: executive dark slate; print: high-contrast formal invoice) */}
      <div
        data-receipt-header="true"
        className="receipt-header-banner border-b border-slate-200 bg-slate-950 px-6 py-5 text-white"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="receipt-logo-badge flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/10 p-1.5 shadow-sm">
              <ReceiptBrandLogoSvg />
            </div>
            <div>
              <div className="receipt-header-title text-lg font-extrabold tracking-tight text-white">
                {receipt.merchant.name}
              </div>
              <div className="receipt-header-subtitle text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-300">
                Official Digital Receipt
              </div>
            </div>
          </div>
          <div className="text-right">
            <span
              className={cn(
                "receipt-status-stamp inline-flex items-center rounded-md border px-2.5 py-1 text-xs font-extrabold uppercase tracking-wider",
                statusStampClassName(receipt.paymentStatusCode)
              )}
            >
              {receipt.paymentStatus}
            </span>
            <div className="receipt-header-meta mt-1.5 font-mono text-[11px] text-slate-300">
              Issued: {receipt.issuedAtUtc}
            </div>
          </div>
        </div>
        <div className="receipt-header-contact mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/15 pt-3 text-xs text-slate-200">
          <span>Website: {receipt.merchant.website}</span>
          <span aria-hidden="true">·</span>
          <span>Support: {receipt.merchant.supportEmail}</span>
        </div>
      </div>

      <div className="space-y-5 p-6">
        {/* Transaction metadata grid */}
        <div className="receipt-block grid gap-3 rounded-xl border border-slate-200/90 bg-slate-50/75 p-4 text-xs sm:grid-cols-2">
          <div>
            <div className="font-medium uppercase tracking-wider text-slate-500">
              Receipt / Order No
            </div>
            <div className="mt-1 break-all font-mono text-sm font-bold text-slate-950">
              {receipt.orderNo}
            </div>
          </div>
          <div>
            <div className="font-medium uppercase tracking-wider text-slate-500">
              Payment Method
            </div>
            <div className="mt-1 text-sm font-semibold text-slate-900">
              {receipt.paymentMethod}
            </div>
          </div>
          <div>
            <div className="font-medium uppercase tracking-wider text-slate-500">
              Order Date (UTC)
            </div>
            <div className="mt-1 font-mono text-xs font-semibold text-slate-800">
              {receipt.orderDateUtc}
            </div>
          </div>
          <div>
            <div className="font-medium uppercase tracking-wider text-slate-500">
              Payment Date (UTC)
            </div>
            <div className="mt-1 font-mono text-xs font-semibold text-slate-800">
              {receipt.paymentDateUtc}
            </div>
          </div>
          <div>
            <div className="font-medium uppercase tracking-wider text-slate-500">
              Customer Email
            </div>
            <div className="mt-1 break-all text-xs font-semibold text-slate-800">
              {receipt.customerEmail}
            </div>
          </div>
          <div>
            <div className="font-medium uppercase tracking-wider text-slate-500">
              Payment Status
            </div>
            <div className="mt-1 text-xs font-semibold text-slate-800">
              {receipt.paymentStatus}
            </div>
          </div>
        </div>

        {/* Line items table */}
        <div className="receipt-block overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-700">
                <th className="px-4 py-2.5">Item Description</th>
                <th className="px-3 py-2.5 text-center">Qty</th>
                <th className="px-3 py-2.5 text-right">Unit Price ({receipt.currency})</th>
                <th className="px-4 py-2.5 text-right">Line Total ({receipt.currency})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {receipt.lineItems.map((item, idx) => (
                <tr key={`${item.productCode}-${idx}`} className="bg-white">
                  <td className="px-4 py-3 align-top">
                    <div className="font-semibold leading-5 text-slate-950">{item.itemName}</div>
                    <div className="mt-1 font-mono text-[11px] text-slate-600">
                      Product Code: {item.productCode}
                    </div>
                    {item.unitPriceAllocated ? (
                      <div className="mt-1 text-[11px] text-slate-600">
                        * Allocated avg. unit price; exact billed line total: {item.lineTotal} {receipt.currency}
                      </div>
                    ) : null}
                  </td>
                  <td className="px-3 py-3 text-center align-top font-mono font-semibold text-slate-900">
                    {item.quantity}
                  </td>
                  <td className="px-3 py-3 text-right align-top font-mono text-slate-800">
                    {item.unitPriceAllocated ? `~${item.unitPrice}*` : item.unitPrice}
                  </td>
                  <td className="px-4 py-3 text-right align-top font-mono font-bold text-slate-950">
                    {item.lineTotal}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Totals summary */}
        <div className="receipt-block flex justify-end">
          <div className="w-full max-w-xs space-y-1.5 rounded-xl border border-slate-200/90 bg-slate-50/70 p-4 text-xs">
            <div className="flex items-center justify-between text-slate-700">
              <span>Subtotal</span>
              <span className="font-mono font-semibold text-slate-900">
                {receipt.subtotal} {receipt.currency}
              </span>
            </div>
            {receipt.addonAmount ? (
              <div className="flex items-center justify-between text-slate-700">
                <span>Protection Add-on</span>
                <span className="font-mono font-semibold text-slate-900">
                  {receipt.addonAmount} {receipt.currency}
                </span>
              </div>
            ) : null}
            {receipt.discount ? (
              <div className="flex items-center justify-between text-emerald-700">
                <span>Discount</span>
                <span className="font-mono font-semibold">
                  -{receipt.discount} {receipt.currency}
                </span>
              </div>
            ) : null}
            {receipt.refunded ? (
              <div className="flex items-center justify-between text-rose-700">
                <span>Refunded</span>
                <span className="font-mono font-semibold">
                  {receipt.refunded} {receipt.currency}
                </span>
              </div>
            ) : null}
            <div className="flex items-center justify-between border-t border-slate-300 pt-2 text-sm font-extrabold text-slate-950">
              <span>Total Paid</span>
              <span className="font-mono text-base text-slate-950">
                {receipt.totalPaid} {receipt.currency}
              </span>
            </div>
            {receipt.netPaid ? (
              <div className="flex items-center justify-between pt-1 text-xs font-bold text-slate-800">
                <span>Net Paid (After Refund)</span>
                <span className="font-mono text-slate-900">
                  {receipt.netPaid} {receipt.currency}
                </span>
              </div>
            ) : null}
          </div>
        </div>

        {/* Delivery confirmation & security notice */}
        <div className="receipt-block rounded-xl border border-emerald-200/90 bg-emerald-50/50 p-4 text-xs leading-5 text-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 font-bold text-emerald-900">
              <ShieldCheck className="h-4 w-4 text-emerald-700" />
              <span>Delivery Status: {receipt.deliveryStatus}</span>
            </div>
            {receipt.deliveredAtUtc ? (
              <Badge
                variant="outline"
                className="border-emerald-300 bg-white font-mono text-[11px] font-semibold text-emerald-900"
              >
                {receipt.deliveredAtUtc}
              </Badge>
            ) : null}
          </div>
          {receipt.fulfillmentDetail ? (
            <p
              data-testid="white-label-receipt-fulfillment-detail"
              className="mt-2 font-medium leading-5 text-slate-900"
            >
              <span className="font-bold text-emerald-900">Fulfillment Detail:</span>{" "}
              {receipt.fulfillmentDetail}
            </p>
          ) : null}
          <p className="mt-2 text-slate-700">{receipt.deliveryNotice}</p>
        </div>

        {/* Footer verification statement — enlarged & high contrast for crisp PDF readability */}
        <div className="receipt-footer-statement border-t border-slate-300 pt-4 text-xs leading-6 text-slate-700">
          <p>
            This document is an official digital purchase receipt issued by{" "}
            <strong className="font-bold text-slate-950">{receipt.merchant.name}</strong> (
            <span className="font-medium text-slate-900">{receipt.merchant.website}</span>). For
            order authenticity verification or billing inquiries, please contact{" "}
            <strong className="font-bold text-slate-950">{receipt.merchant.supportEmail}</strong>{" "}
            and reference Order No{" "}
            <span className="inline-block font-mono text-[13px] font-bold tracking-wide text-slate-950">
              {receipt.orderNo}
            </span>
            .
          </p>
        </div>
      </div>
    </div>
  );
}

export function WhiteLabelReceiptModal({
  open,
  onOpenChange,
  order,
  allowAdminSplitOverride = false,
  allowRefunded = true,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  order: WhiteLabelReceiptOrderInput | null;
  allowAdminSplitOverride?: boolean;
  allowRefunded?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const [manualSplitQty, setManualSplitQty] = useState("");
  const [manualSplitDenom, setManualSplitDenom] = useState("");
  const printCleanupTimerRef = useRef<number | null>(null);

  const orderIdentityKey = String(order?.order_no ?? order?.orderNo ?? order?.id ?? "");

  useEffect(() => {
    if (typeof document !== "undefined") {
      setPortalTarget(document.body);
    }
  }, []);

  useEffect(() => {
    setManualSplitQty("");
    setManualSplitDenom("");
  }, [orderIdentityKey]);

  useEffect(() => {
    if (!open) {
      setCopied(false);
      setManualSplitQty("");
      setManualSplitDenom("");
      if (printCleanupTimerRef.current !== null) {
        window.clearTimeout(printCleanupTimerRef.current);
        printCleanupTimerRef.current = null;
      }
      if (typeof document !== "undefined") {
        document.documentElement.removeAttribute("data-jianlian-receipt-printing");
      }
    }
  }, [open]);

  const rawItemsCount = useMemo(() => {
    if (!order) return 0;
    if (Array.isArray(order.order_items)) return order.order_items.length;
    if (Array.isArray(order.items)) return order.items.length;
    return 0;
  }, [order]);

  const splitOverride = useMemo<WhiteLabelReceiptSplitOverride | null>(() => {
    if (!allowAdminSplitOverride) return null;
    const qtyNum = Math.trunc(Number(manualSplitQty));
    const denom = manualSplitDenom.trim();
    if (!Number.isInteger(qtyNum) || qtyNum <= 1 || qtyNum > 100 || !denom) return null;
    return {
      quantity: qtyNum,
      unitDenomination: denom,
    };
  }, [allowAdminSplitOverride, manualSplitDenom, manualSplitQty]);

  const receipt = useMemo(() => {
    if (!order || !isOrderEligibleForWhiteLabelReceipt(order, { allowRefunded })) return null;
    try {
      return buildWhiteLabelReceipt(order, {
        splitOverride,
        allowRefunded,
      });
    } catch {
      return null;
    }
  }, [allowRefunded, order, splitOverride]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const setPrintFlag = () => {
      if (open) {
        document.documentElement.setAttribute("data-jianlian-receipt-printing", "true");
      }
    };
    const clearPrintFlag = () => {
      if (printCleanupTimerRef.current !== null) {
        window.clearTimeout(printCleanupTimerRef.current);
        printCleanupTimerRef.current = null;
      }
      document.documentElement.removeAttribute("data-jianlian-receipt-printing");
    };
    if (open) {
      window.addEventListener("beforeprint", setPrintFlag);
    }
    window.addEventListener("afterprint", clearPrintFlag);
    return () => {
      window.removeEventListener("beforeprint", setPrintFlag);
      window.removeEventListener("afterprint", clearPrintFlag);
      clearPrintFlag();
    };
  }, [open]);

  if (!receipt) return null;

  const hasManualInputs = Boolean(manualSplitQty.trim() || manualSplitDenom.trim());

  async function handleCopyPlainText() {
    if (!receipt) return;
    const plainText = formatWhiteLabelReceiptPlainText(receipt);
    try {
      await navigator.clipboard.writeText(plainText);
      setCopied(true);
      toast.success("英文电子收据凭证文本已复制");
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      toast.error("复制失败，请手动选中复制");
    }
  }

  function handlePrintReceipt() {
    if (typeof window === "undefined") return;
    if (printCleanupTimerRef.current !== null) {
      window.clearTimeout(printCleanupTimerRef.current);
      printCleanupTimerRef.current = null;
    }
    document.documentElement.setAttribute("data-jianlian-receipt-printing", "true");
    window.requestAnimationFrame(() => {
      try {
        window.print();
      } finally {
        // Prefer `afterprint` + modal close/unmount for cleanup; keep a generous 10s fallback
        // so asynchronous print preview sheets (e.g. iOS Safari) never lose print styles early.
        printCleanupTimerRef.current = window.setTimeout(() => {
          printCleanupTimerRef.current = null;
          document.documentElement.removeAttribute("data-jianlian-receipt-printing");
        }, 10000);
      }
    });
  }

  return (
    <>
      <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay
            data-testid="white-label-receipt-overlay"
            className="fixed inset-0 z-[96] flex items-center justify-center overflow-hidden bg-black/80 p-3 sm:p-5 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0"
          >
            <DialogPrimitive.Content
              data-testid="white-label-receipt-modal"
              className="relative z-[97] flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-50/95 shadow-2xl duration-200 focus:outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95"
            >
              {/* Top title bar */}
              <div className="shrink-0 border-b border-slate-200 bg-white px-5 py-3.5 pr-11 text-left">
                <DialogPrimitive.Title className="flex items-center gap-2 text-base font-bold leading-snug text-slate-950">
                  <FileText className="h-4 w-4 shrink-0 text-orange-600" />
                  <span>Official Digital Receipt（白标英文电子收据）</span>
                </DialogPrimitive.Title>
                <DialogPrimitive.Description className="mt-1 text-xs leading-5 text-slate-500">
                  适用于 Google Play / Apple / Steam 等官方风控申诉凭证；可直接打印另存为 PDF 或一键复制纯文本。
                </DialogPrimitive.Description>
                <DialogPrimitive.Close
                  className="absolute right-4 top-3.5 rounded-md p-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
                  aria-label="关闭"
                >
                  <X className="h-4 w-4" />
                  <span className="sr-only">Close</span>
                </DialogPrimitive.Close>
              </div>

              {/* Admin-only compact split display override toolbar (never printed, never mounted on storefront) */}
              {allowAdminSplitOverride && rawItemsCount === 1 ? (
                <div
                  data-testid="admin-receipt-split-toolbar"
                  className="shrink-0 border-b border-orange-200/80 bg-orange-50/80 px-4 py-2.5 text-xs sm:px-5 print:hidden"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-orange-950">
                      <SlidersHorizontal className="h-3.5 w-3.5 text-orange-600" />
                      拆单展示微调
                    </span>
                    <label className="inline-flex items-center gap-1 text-slate-700">
                      <span>实发张数</span>
                      <input
                        type="number"
                        min={2}
                        max={100}
                        step={1}
                        inputMode="numeric"
                        data-testid="admin-receipt-split-qty"
                        value={manualSplitQty}
                        onChange={(e) => setManualSplitQty(e.target.value)}
                        placeholder={receipt.splitFulfillment ? String(receipt.splitFulfillment.quantity) : "如 2"}
                        className="h-7 w-16 rounded-lg border border-orange-200 bg-white px-2 font-mono text-xs text-slate-900 focus:border-orange-400 focus:outline-none"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1 text-slate-700">
                      <span>单张面额</span>
                      <input
                        type="text"
                        maxLength={40}
                        data-testid="admin-receipt-split-denom"
                        value={manualSplitDenom}
                        onChange={(e) => setManualSplitDenom(e.target.value)}
                        placeholder={receipt.splitFulfillment?.unitDenomination || "如 500 JPY"}
                        className="h-7 w-28 rounded-lg border border-orange-200 bg-white px-2 font-mono text-xs text-slate-900 focus:border-orange-400 focus:outline-none"
                      />
                    </label>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid="admin-receipt-split-reset"
                      disabled={!hasManualInputs}
                      onClick={() => {
                        setManualSplitQty("");
                        setManualSplitDenom("");
                      }}
                      className="h-7 rounded-lg border-orange-200 bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:bg-orange-100/70"
                    >
                      <RotateCcw className="mr-1 h-3 w-3" />
                      重置默认
                    </Button>
                    <span className="ml-auto text-[11px] text-orange-900/80">
                      {receipt.splitFulfillment?.source === "manual"
                        ? `已应用微调 · 总价锁定 ${receipt.totalPaid} ${receipt.currency}`
                        : receipt.splitFulfillment?.source === "auto"
                          ? `已自动识别拆单 ${receipt.splitFulfillment.quantity} × ${receipt.splitFulfillment.unitDenomination}`
                          : `仅改展示不改账本 · 锁定 ${receipt.totalPaid} ${receipt.currency}`}
                    </span>
                  </div>
                </div>
              ) : null}

              {/* Scrollable receipt document preview */}
              <div
                data-testid="white-label-receipt-scroll-body"
                className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5"
              >
                <ReceiptDocumentBody receipt={receipt} />
              </div>

              {/* Sticky bottom action bar */}
              <div
                data-testid="white-label-receipt-footer"
                className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-5 py-3 print:hidden"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    data-testid="white-label-receipt-print-btn"
                    onClick={handlePrintReceipt}
                    className="rounded-xl bg-slate-900 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <Printer className="mr-1.5 h-3.5 w-3.5" />
                    打印 / 另存为 PDF
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid="white-label-receipt-copy-btn"
                    onClick={() => void handleCopyPlainText()}
                    className="rounded-xl border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    {copied ? (
                      <Check className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="mr-1.5 h-3.5 w-3.5" />
                    )}
                    {copied ? "已复制英文凭证" : "复制英文凭证文本"}
                  </Button>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => onOpenChange(false)}
                  className="rounded-xl text-xs text-slate-600 hover:bg-slate-100"
                >
                  关闭
                </Button>
              </div>
            </DialogPrimitive.Content>
          </DialogPrimitive.Overlay>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      {open && portalTarget
        ? createPortal(
            <div
              data-jianlian-receipt-print-root="true"
              aria-hidden="true"
              className="p-6"
            >
              <ReceiptDocumentBody receipt={receipt} />
            </div>,
            portalTarget
          )
        : null}
    </>
  );
}

export function WhiteLabelReceiptButton({
  order,
  label = "英文电子收据",
  size = "sm",
  variant = "outline",
  className,
  allowAdminSplitOverride = false,
  allowRefunded = true,
}: {
  order: WhiteLabelReceiptOrderInput | null | undefined;
  label?: string;
  size?: ButtonProps["size"];
  variant?: ButtonProps["variant"];
  className?: string;
  allowAdminSplitOverride?: boolean;
  allowRefunded?: boolean;
}) {
  const [open, setOpen] = useState(false);

  if (!order || !isOrderEligibleForWhiteLabelReceipt(order, { allowRefunded })) {
    return null;
  }

  return (
    <>
      <Button
        type="button"
        size={size}
        variant={variant}
        data-testid="open-white-label-receipt-btn"
        onClick={() => setOpen(true)}
        className={className}
      >
        <FileText className="mr-1.5 h-3.5 w-3.5" />
        {label}
      </Button>
      <WhiteLabelReceiptModal
        open={open}
        onOpenChange={setOpen}
        order={order}
        allowAdminSplitOverride={allowAdminSplitOverride}
        allowRefunded={allowRefunded}
      />
    </>
  );
}
