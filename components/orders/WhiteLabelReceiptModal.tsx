"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, FileText, Printer, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button, type ButtonProps } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  buildWhiteLabelReceipt,
  formatWhiteLabelReceiptPlainText,
  isOrderEligibleForWhiteLabelReceipt,
  type WhiteLabelReceipt,
} from "@/lib/orders/white-label-receipt";
import { cn } from "@/lib/utils";

export type WhiteLabelReceiptOrderInput = Record<string, unknown>;

function statusStampClassName(code: WhiteLabelReceipt["paymentStatusCode"]) {
  if (code === "refunded") {
    return "border-rose-300 bg-rose-50 text-rose-800";
  }
  if (code === "partially_refunded") {
    return "border-amber-300 bg-amber-50 text-amber-800";
  }
  return "border-emerald-300 bg-emerald-50 text-emerald-800";
}

function ReceiptDocumentBody({ receipt }: { receipt: WhiteLabelReceipt }) {
  return (
    <div
      lang="en"
      data-testid="white-label-receipt-document"
      className="overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-xs"
    >
      {/* Top official header bar */}
      <div className="border-b border-slate-200 bg-slate-950 px-6 py-5 text-white">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 font-mono text-base font-black tracking-tight text-white shadow-sm">
              JL
            </div>
            <div>
              <div className="text-lg font-extrabold tracking-tight text-white">
                {receipt.merchant.name}
              </div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-300">
                Official Digital Receipt
              </div>
            </div>
          </div>
          <div className="text-right">
            <span
              className={cn(
                "inline-flex items-center rounded-md border px-2.5 py-1 text-xs font-extrabold uppercase tracking-wider",
                statusStampClassName(receipt.paymentStatusCode)
              )}
            >
              {receipt.paymentStatus}
            </span>
            <div className="mt-1.5 font-mono text-[11px] text-slate-300">
              Issued: {receipt.issuedAtUtc}
            </div>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/10 pt-3 text-xs text-slate-300">
          <span>Website: {receipt.merchant.website}</span>
          <span aria-hidden="true">·</span>
          <span>Support: {receipt.merchant.supportEmail}</span>
        </div>
      </div>

      <div className="space-y-5 p-6">
        {/* Transaction metadata grid */}
        <div className="grid gap-3 rounded-xl border border-slate-200/90 bg-slate-50/75 p-4 text-xs sm:grid-cols-2">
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
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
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
                    <div className="mt-1 font-mono text-[11px] text-slate-500">
                      Product Code: {item.productCode}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-center align-top font-mono font-semibold text-slate-800">
                    {item.quantity}
                  </td>
                  <td className="px-3 py-3 text-right align-top font-mono text-slate-700">
                    {item.unitPrice}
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
        <div className="flex justify-end">
          <div className="w-full max-w-xs space-y-1.5 rounded-xl border border-slate-200/90 bg-slate-50/70 p-4 text-xs">
            <div className="flex items-center justify-between text-slate-600">
              <span>Subtotal</span>
              <span className="font-mono font-semibold text-slate-900">
                {receipt.subtotal} {receipt.currency}
              </span>
            </div>
            {receipt.addonAmount ? (
              <div className="flex items-center justify-between text-slate-600">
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
            <div className="flex items-center justify-between border-t border-slate-200 pt-2 text-sm font-extrabold text-slate-950">
              <span>Total Paid</span>
              <span className="font-mono text-base text-slate-950">
                {receipt.totalPaid} {receipt.currency}
              </span>
            </div>
          </div>
        </div>

        {/* Delivery confirmation & security notice */}
        <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-4 text-xs leading-5 text-slate-700">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 font-bold text-emerald-900">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <span>Delivery Status: {receipt.deliveryStatus}</span>
            </div>
            {receipt.deliveredAtUtc ? (
              <Badge variant="outline" className="border-emerald-300 bg-white font-mono text-[11px] text-emerald-800">
                {receipt.deliveredAtUtc}
              </Badge>
            ) : null}
          </div>
          <p className="mt-2 text-slate-700">{receipt.deliveryNotice}</p>
        </div>

        {/* Footer statement */}
        <div className="border-t border-slate-200 pt-3.5 text-[11px] leading-5 text-slate-500">
          <p>
            This document is an official digital purchase receipt issued by{" "}
            <strong className="font-semibold text-slate-700">{receipt.merchant.name}</strong> (
            {receipt.merchant.website}). For order authenticity verification or billing inquiries,
            please contact{" "}
            <strong className="font-semibold text-slate-700">{receipt.merchant.supportEmail}</strong>{" "}
            and reference Order No{" "}
            <span className="font-mono font-semibold text-slate-700">{receipt.orderNo}</span>.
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
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  order: WhiteLabelReceiptOrderInput | null;
}) {
  const [copied, setCopied] = useState(false);
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const printCleanupTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof document !== "undefined") {
      setPortalTarget(document.body);
    }
  }, []);

  useEffect(() => {
    if (!open) {
      setCopied(false);
      if (printCleanupTimerRef.current !== null) {
        window.clearTimeout(printCleanupTimerRef.current);
        printCleanupTimerRef.current = null;
      }
      if (typeof document !== "undefined") {
        document.documentElement.removeAttribute("data-jianlian-receipt-printing");
      }
    }
  }, [open]);

  const receipt = useMemo(() => {
    if (!order || !isOrderEligibleForWhiteLabelReceipt(order)) return null;
    try {
      return buildWhiteLabelReceipt(order);
    } catch {
      return null;
    }
  }, [order]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const clearPrintFlag = () => {
      if (printCleanupTimerRef.current !== null) {
        window.clearTimeout(printCleanupTimerRef.current);
        printCleanupTimerRef.current = null;
      }
      document.documentElement.removeAttribute("data-jianlian-receipt-printing");
    };
    window.addEventListener("afterprint", clearPrintFlag);
    return () => {
      window.removeEventListener("afterprint", clearPrintFlag);
      clearPrintFlag();
    };
  }, []);

  if (!receipt) return null;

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
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          data-testid="white-label-receipt-modal"
          overlayClassName="z-[96]"
          className="z-[97] max-h-[90vh] max-w-2xl overflow-hidden border-slate-200 bg-slate-50/95 p-0 shadow-2xl"
        >
          <DialogHeader className="border-b border-slate-200 bg-white px-5 py-4 text-left">
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-slate-950">
              <FileText className="h-4 w-4 text-orange-600" />
              <span>Official Digital Receipt（白标英文电子收据）</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              适用于 Google Play / Apple / Steam 等官方风控申诉凭证；可直接打印另存为 PDF 或一键复制纯文本。
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[calc(90vh-142px)] overflow-y-auto px-4 py-4 sm:px-5">
            <ReceiptDocumentBody receipt={receipt} />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-5 py-3.5 print:hidden">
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
        </DialogContent>
      </Dialog>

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
}: {
  order: WhiteLabelReceiptOrderInput | null | undefined;
  label?: string;
  size?: ButtonProps["size"];
  variant?: ButtonProps["variant"];
  className?: string;
}) {
  const [open, setOpen] = useState(false);

  if (!order || !isOrderEligibleForWhiteLabelReceipt(order)) {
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
      <WhiteLabelReceiptModal open={open} onOpenChange={setOpen} order={order} />
    </>
  );
}
