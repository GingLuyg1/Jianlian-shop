"use client";

import { useRouter } from "next/navigation";
import { Headphones, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { PaymentChannel } from "@/lib/payments/channel-types";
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

export type ClientPaymentLimitProfile = {
  tierCode: string;
  tierLabel: string;
  singleLimitCny: number;
  isGuest: boolean;
  isNewAccount: boolean;
  newAccountRestricted: boolean;
  bypassNewAccountRisk: boolean;
  blockFiatRecharge: boolean;
  blockFiatOrder: boolean;
  qualifyingOrderCount: number;
  cumulativePaidCny: number;
  nextTierHint: string;
};

export type CheckoutRiskDialogState = {
  kind: "limit_exceeded" | "new_account_risk" | "fiat_blocked" | "risk_blocked";
  title: string;
  message: string;
  code?: string | null;
  limitCny?: number | null;
  tierLabel?: string | null;
  nextTierHint?: string | null;
  isNewAccountRisk?: boolean;
};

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
      <DialogContent
        overlayClassName="z-[94]"
        className="z-[95] max-h-[86vh] max-w-3xl overflow-hidden p-0"
        onEscapeKeyDown={(event) => {
          event.stopPropagation();
        }}
      >
        <DialogHeader className="border-b border-border bg-slate-50 px-4 py-4 text-left sm:px-6 sm:py-5">
          <DialogTitle className="flex items-center gap-2 text-xl font-bold">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-base">⚠️</span>
            当前下单协议版本
          </DialogTitle>
          <div className="mt-2 space-y-0.5 text-sm leading-6 text-muted-foreground">
            <p>请在下单前阅读当前生效的协议版本</p>
            <p>订单创建后会保存本次确认的协议版本和内容摘要</p>
          </div>
        </DialogHeader>

        <div className="max-h-[calc(86vh-120px)] space-y-5 overflow-y-auto px-4 py-4 text-sm leading-7 sm:px-6 sm:py-5">
          {loading ? <div className="rounded-xl border bg-slate-50 p-4 text-muted-foreground">正在读取当前协议版本...</div> : null}
          {error ? <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">{error}</div> : null}
          {!loading && !error && documents.length ? documents.map((doc) => (
            <section key={doc.id} className="rounded-xl border border-border bg-white p-4">
              <h3 className="mb-1.5 font-semibold text-foreground">{AGREEMENT_LABELS[doc.document_type] ?? doc.title} v{doc.version}</h3>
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
  riskDialogState,
  paymentLimitProfile,
  paymentChannels,
  isGuestUser,
  bitrefillBulkDialogOpen = false,
  setBitrefillBulkDialogOpen,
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
  riskDialogState?: CheckoutRiskDialogState | null;
  paymentLimitProfile?: ClientPaymentLimitProfile | null;
  paymentChannels?: PaymentChannel[];
  isGuestUser?: boolean;
  bitrefillBulkDialogOpen?: boolean;
  setBitrefillBulkDialogOpen?: (open: boolean) => void;
}) {
  const router = useRouter();
  const effectiveLimit = riskDialogState?.limitCny ?? paymentLimitProfile?.singleLimitCny ?? 1000;
  const effectiveTierLabel = riskDialogState?.tierLabel ?? paymentLimitProfile?.tierLabel ?? null;
  const effectiveNextHint = riskDialogState?.nextTierHint ?? paymentLimitProfile?.nextTierHint ?? null;
  const isNewAccountRisk = Boolean(riskDialogState?.isNewAccountRisk ?? paymentLimitProfile?.newAccountRestricted);
  const dialogTitle = riskDialogState?.title ?? "单笔支付金额超过 ¥1000";
  const dialogLines = (
    riskDialogState?.message ??
    `单笔支付金额上限为 ¥${effectiveLimit}（不含手续费）\n请拆单支付，或切换为余额 / USDT 支付`
  )
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const availableUsdtMethod: PaymentMethodCode | null = paymentChannels?.some(
    (ch) => ch.code === "usdt_bep20" && ch.enabled
  )
    ? "usdt_bep20"
    : paymentChannels?.some((ch) => ch.code === "usdt_trc20" && ch.enabled)
      ? "usdt_trc20"
      : null;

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
        <DialogContent
          overlayClassName="z-[94]"
          className="z-[95] max-w-sm"
          onEscapeKeyDown={(event) => {
            event.stopPropagation();
          }}
        >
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
        <DialogContent
          overlayClassName="z-[94]"
          className="z-[95] max-w-[440px] gap-4 rounded-2xl p-4 sm:p-6"
          onEscapeKeyDown={(event) => {
            event.stopPropagation();
          }}
        >
          <DialogHeader className="space-y-0">
            <DialogTitle data-no-currency-convert="true" className="flex items-center gap-2.5 pr-6 text-base font-bold text-slate-900">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                <ShieldAlert className="h-4 w-4" />
              </span>
              <span>{dialogTitle}</span>
            </DialogTitle>
          </DialogHeader>

          {effectiveTierLabel ? (
            <div
              data-no-currency-convert="true"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/75 px-3.5 py-2.5 text-xs"
            >
              <span className="font-medium text-amber-900">当前账户风控等级：{effectiveTierLabel}</span>
              <span className="rounded-full bg-white px-2.5 py-0.5 font-semibold text-amber-800 ring-1 ring-amber-200/80">
                {`单笔法币上限 ¥${effectiveLimit}`}
              </span>
            </div>
          ) : null}

          <div data-no-currency-convert="true" className="space-y-1.5 text-sm leading-6 text-slate-600">
            {dialogLines.map((line, index) => (
              <p key={index}>{line}</p>
            ))}
          </div>

          {effectiveNextHint ? (
            <div data-no-currency-convert="true" className="rounded-xl border border-slate-200/80 bg-slate-50/90 px-3.5 py-2.5 text-xs leading-5 text-slate-600">
              <span className="font-semibold text-slate-800">提额与解除说明：</span>
              {effectiveNextHint}
            </div>
          ) : null}

          <div className="flex flex-col gap-2.5 pt-1">
            <Button
              type="button"
              className="h-11 w-full rounded-xl text-sm font-semibold"
              onClick={() => {
                setAmountLimitDialogOpen(false);
                openPublicSupport();
              }}
            >
              <Headphones className="mr-1.5 h-4 w-4" />
              {isNewAccountRisk ? "联系客服解除新账号风控" : "联系客服解除风控 / 申请提额"}
            </Button>
            {(availableUsdtMethod || !isGuestUser) ? (
              <div
                className={
                  availableUsdtMethod && !isGuestUser
                    ? "grid grid-cols-1 gap-2 sm:grid-cols-2"
                    : "grid grid-cols-1"
                }
              >
                {availableUsdtMethod ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10 w-full rounded-xl border-slate-200 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50"
                    onClick={() => {
                      setPaymentMethod(availableUsdtMethod);
                      setAmountLimitDialogOpen(false);
                    }}
                  >
                    切换 USDT 支付（无上限）
                  </Button>
                ) : null}
                {!isGuestUser ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10 w-full rounded-xl border-slate-200 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50"
                    onClick={() => {
                      setPaymentMethod("balance");
                      setAmountLimitDialogOpen(false);
                    }}
                  >
                    使用余额支付
                  </Button>
                ) : null}
              </div>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              className="h-9 w-full rounded-xl text-xs font-medium text-slate-500 hover:bg-slate-100/80 hover:text-slate-800"
              onClick={() => setAmountLimitDialogOpen(false)}
            >
              返回商品页
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={bitrefillBulkDialogOpen}
        onOpenChange={(open) => setBitrefillBulkDialogOpen?.(open)}
      >
        <DialogContent
          data-testid="giftcard-bulk-order-dialog"
          overlayClassName="z-[94]"
          className="z-[95] max-w-[420px] rounded-2xl border border-amber-200/80 bg-[#fffdf9] p-4 shadow-xl sm:p-6"
          onEscapeKeyDown={(event) => {
            event.stopPropagation();
          }}
        >
          <DialogHeader className="text-left">
            <DialogTitle className="flex items-center gap-2.5 text-lg font-bold text-slate-900">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                <Headphones className="h-4 w-4" />
              </span>
              <span>单笔超过 10 张需人工处理</span>
            </DialogTitle>
          </DialogHeader>
          <div className="mt-2 space-y-2 text-sm leading-6 text-slate-600">
            <p>
              该礼品卡单笔自助下单最多支持 <strong className="font-semibold text-slate-900">10 张</strong>（含 10 张自动秒发），已自动为您调整为 10 张。
            </p>
            <p>
              如需批量采购 <strong className="font-semibold text-slate-900">10 张以上</strong>，请联系在线客服由人工专员为您分批安排出货。
            </p>
          </div>
          <div className="mt-5 flex flex-col gap-2">
            <Button
              type="button"
              className="h-10 w-full rounded-xl text-sm font-semibold"
              onClick={() => {
                setBitrefillBulkDialogOpen?.(false);
                openPublicSupport();
              }}
            >
              <Headphones className="mr-1.5 h-4 w-4" />
              联系在线客服人工处理
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-10 w-full rounded-xl border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
              onClick={() => setBitrefillBulkDialogOpen?.(false)}
            >
              按 10 张继续下单
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
