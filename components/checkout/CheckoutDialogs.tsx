"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { PaymentMethodCode } from "@/lib/payments/payment-methods";
import { openPublicSupport } from "@/lib/support/open-public-support";
import {
  formatCnyFromCents,
  type CheckoutBalanceSummary,
} from "@/lib/checkout/balance-flow.mjs";
import {
  AGREEMENT_LABELS,
  type LegalDocument,
  type PendingBalanceOrder,
} from "@/components/checkout/checkout-helpers";

export function TermsDialog({
  open,
  onOpenChange,
  documents,
  loading,
  error,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  documents: LegalDocument[];
  loading: boolean;
  error: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent overlayClassName="z-[94]" className="z-[95] max-h-[86vh] max-w-3xl overflow-hidden p-0">
        <DialogHeader className="border-b border-border bg-slate-50 px-6 py-5 text-left">
          <DialogTitle className="flex items-center gap-2 text-xl font-bold">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-base">⚠️</span>
            当前下单协议版本
          </DialogTitle>
          <div className="mt-2 space-y-0.5 text-sm leading-6 text-muted-foreground">
            <p>请在下单前阅读当前生效的协议版本</p>
            <p>订单创建后会保存本次确认的协议版本和内容摘要</p>
          </div>
        </DialogHeader>

        <div className="max-h-[calc(86vh-120px)] space-y-5 overflow-y-auto px-6 py-5 text-sm leading-7">
          {loading ? <div className="rounded-xl border bg-slate-50 p-4 text-muted-foreground">正在读取当前协议版本...</div> : null}
          {error ? <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">{error}</div> : null}
          {!loading && !error && documents.length ? documents.map((doc) => (
            <section key={doc.id} className="rounded-xl border border-border bg-white p-4">
              <h3 className="mb-1 font-semibold text-foreground">{AGREEMENT_LABELS[doc.document_type] ?? doc.title} v{doc.version}</h3>
              <div className="mb-2 font-mono text-xs text-muted-foreground">Hash: {doc.content_hash.slice(0, 16)}...</div>
              <p className="whitespace-pre-wrap text-muted-foreground">{doc.content}</p>
            </section>
          )) : null}
          {!loading && !error && !documents.length ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-800">当前没有可用协议版本，请联系管理员。</div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function CheckoutDialogs({
  termsOpen,
  setTermsOpen,
  legalDocuments,
  legalError,
  legalLoading,
  balanceDialogOpen,
  setBalanceDialogOpen,
  balanceSummary,
  effectiveOrderAmount,
  pendingBalanceOrder,
  rechargeReturnTo,
  amountLimitDialogOpen,
  setAmountLimitDialogOpen,
  setPaymentMethod,
}: {
  termsOpen: boolean;
  setTermsOpen: (open: boolean) => void;
  legalDocuments: LegalDocument[];
  legalError: string;
  legalLoading: boolean;
  balanceDialogOpen: boolean;
  setBalanceDialogOpen: (open: boolean) => void;
  balanceSummary: CheckoutBalanceSummary;
  effectiveOrderAmount: number;
  pendingBalanceOrder: PendingBalanceOrder | null;
  rechargeReturnTo: string;
  amountLimitDialogOpen: boolean;
  setAmountLimitDialogOpen: (open: boolean) => void;
  setPaymentMethod: (method: PaymentMethodCode) => void;
}) {
  const router = useRouter();

  return (
    <>
      <TermsDialog
        open={termsOpen}
        onOpenChange={setTermsOpen}
        documents={legalDocuments}
        error={legalError}
        loading={legalLoading}
      />
      <Dialog open={balanceDialogOpen} onOpenChange={setBalanceDialogOpen}>
        <DialogContent overlayClassName="z-[94]" className="z-[95] max-w-sm">
          <DialogHeader>
            <DialogTitle>账户余额不足</DialogTitle>
          </DialogHeader>
          {balanceSummary.kind === "ready" ? (
            <div className="space-y-2 rounded-xl border border-orange-100 bg-orange-50/60 p-4 text-sm">
              <div className="flex justify-between gap-4"><span className="text-muted-foreground">当前余额</span><strong>¥{formatCnyFromCents(balanceSummary.balanceCents)}</strong></div>
              <div className="flex justify-between gap-4"><span className="text-muted-foreground">本次支付</span><strong>¥{effectiveOrderAmount.toFixed(2)}</strong></div>
              <div className="flex justify-between gap-4 border-t border-orange-100 pt-2 text-orange-700"><span>还需充值</span><strong>¥{formatCnyFromCents(balanceSummary.shortfallCents)}</strong></div>
            </div>
          ) : null}
          {pendingBalanceOrder ? (
            <div className="space-y-0.5 text-xs leading-5 text-amber-800">
              <p>订单 {pendingBalanceOrder.orderNo} 已保留</p>
              <p>充值返回后将继续使用原订单</p>
            </div>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setBalanceDialogOpen(false)}>取消</Button>
            <Button type="button" onClick={() => router.push(rechargeReturnTo)}>去充值</Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={amountLimitDialogOpen} onOpenChange={setAmountLimitDialogOpen}>
        <DialogContent overlayClassName="z-[94]" className="z-[95] max-w-md">
          <DialogHeader>
            <DialogTitle>单笔支付金额超过 ¥1000</DialogTitle>
          </DialogHeader>
          <div className="space-y-1 text-sm leading-6 text-muted-foreground">
            <p>单笔支付金额上限为 ¥1000（不含手续费）</p>
            <p>请拆单支付，或切换为余额 / USDT 支付</p>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setAmountLimitDialogOpen(false)}>取消</Button>
            <Button type="button" variant="outline" onClick={() => { setAmountLimitDialogOpen(false); openPublicSupport(); }}>联系客服</Button>
            <Button type="button" variant="outline" onClick={() => { setPaymentMethod("balance"); setAmountLimitDialogOpen(false); }}>使用余额支付</Button>
            <Button type="button" onClick={() => router.push("/products/account-recharge")}>去充值</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
