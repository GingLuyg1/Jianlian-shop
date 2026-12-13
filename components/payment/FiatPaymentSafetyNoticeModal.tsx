"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Headphones, ShieldAlert } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { cn } from "@/lib/utils";

export interface FiatPaymentSafetyNoticeModalProps {
  open: boolean;
  onAcknowledge: () => void;
  /** 应付金额展示文本（例如 "¥20.50"），仅用于信息核对 */
  amountDisplay?: string | null;
  /** 订单号或充值单号，仅用于信息核对 */
  referenceNo?: string | null;
  /** 渠道展示名（例如 "微信支付" / "支付宝"） */
  channelLabel?: string | null;
  /** 强制阅读倒计时秒数，默认 3 秒 */
  countdownSeconds?: number;
}

/**
 * 站内法币支付页内嵌「付款前防投诉与售后保障提示」弹窗。
 * 仅做纯展示与客服引导，不触碰任何金额、渠道、签名或支付状态机逻辑。
 */
export function FiatPaymentSafetyNoticeModal({
  open,
  onAcknowledge,
  amountDisplay,
  referenceNo,
  channelLabel,
  countdownSeconds = 3,
}: FiatPaymentSafetyNoticeModalProps) {
  const [remaining, setRemaining] = useState(countdownSeconds);

  useEffect(() => {
    if (!open) return;
    setRemaining(countdownSeconds);
    if (countdownSeconds <= 0) return;

    const timer = window.setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [open, countdownSeconds]);

  const canConfirm = remaining <= 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && canConfirm) {
          onAcknowledge();
        }
      }}
    >
      <DialogContent
        data-testid="fiat-payment-safety-modal"
        overlayClassName="z-[96] bg-[#1A1410]/55 backdrop-blur-[4px]"
        onInteractOutside={(event) => {
          if (!canConfirm) event.preventDefault();
        }}
        onEscapeKeyDown={(event) => {
          if (!canConfirm) event.preventDefault();
        }}
        className={cn(
          "z-[97] max-h-[88dvh] w-[calc(100%-28px)] max-w-[490px] overflow-y-auto rounded-[26px] border border-[#E7DAC9] bg-[#FFFDF9] p-5 shadow-[0_32px_80px_-24px_rgba(36,27,21,0.45)] sm:rounded-[28px] sm:p-6",
          !canConfirm && "[&>button[aria-label='Close']]:hidden [&>button:last-child]:hidden"
        )}
      >
        <DialogHeader className="space-y-1.5 text-left">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100/90 text-[#B84C19]">
              <ShieldAlert className="h-5 w-5" />
            </span>
            <div>
              <DialogTitle className="text-base font-extrabold tracking-tight text-[#241B15] sm:text-lg">
                确认付款 · 温馨提示
              </DialogTitle>
              <DialogDescription className="text-xs text-[#78675A]">
                {channelLabel ? `${channelLabel}安全收银提示 · 请阅读后继续完成付款` : "请在付款前仔细阅读以下售后与防投诉指引"}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* 应付金额与单号核对卡片 */}
        {amountDisplay || referenceNo ? (
          <div className="rounded-2xl border border-[#EDE2D4] bg-[#FAF6EF]/85 px-4 py-3">
            {amountDisplay ? (
              <div className="text-center">
                <div className="text-[11px] font-medium text-[#7A6A5E]">应付金额</div>
                <div
                  data-no-currency-convert="true"
                  className="mt-0.5 text-2xl font-black tracking-tight tabular-nums text-[#1F1813]"
                >
                  {amountDisplay}
                </div>
              </div>
            ) : null}
            {referenceNo ? (
              <div className={cn("flex items-center justify-between gap-2 text-xs text-[#6E5C4E]", amountDisplay && "mt-2.5 border-t border-[#E6D9C9] pt-2.5")}>
                <span>业务单号</span>
                <span className="truncate font-mono font-semibold text-[#241B15]">{referenceNo}</span>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* 核心防投诉警示 */}
        <div className="space-y-3 rounded-2xl border border-rose-200/80 bg-white p-4 text-[13px] leading-6 text-[#3A2E25] shadow-2xs">
          <div className="flex items-start gap-2 rounded-xl border border-rose-200/90 bg-rose-50/85 px-3 py-2.5 font-bold text-rose-700">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <p className="text-[12.5px] leading-5">
              注意：有任何未发货或售后问题请直接联系本站在线客服处理！切勿在微信 / 支付宝账单中点击「对订单有疑问」投诉支付通道，通道投诉将触发风控拦截，我们与通道客服均无法即时为您介入处理！
            </p>
          </div>

          <ol className="space-y-2 text-[12.5px] leading-5 text-[#4A3C31]">
            <li className="flex gap-2">
              <span className="font-bold text-[#B84C19]">1.</span>
              <span>请确认为您本人下单购买并付款，若非本人下单请勿替他人代付。</span>
            </li>
            <li className="flex gap-2">
              <span className="font-bold text-[#B84C19]">2.</span>
              <span>
                付款后如数秒内未自动跳转发货，请先点击页面「刷新支付状态」；如仍未到账，直接点击下方
                <strong className="font-semibold text-[#B84C19]">「联系本站客服」</strong>
                处理，<strong className="font-semibold text-[#B84C19]">请勿点击账单“对订单有疑问”</strong>。
              </span>
            </li>
          </ol>

          <p className="rounded-xl bg-[#FAF6EF] px-3 py-2 text-[11.5px] leading-5 text-[#6B5A4D]">
            联系客服协助时请提供<strong className="font-semibold text-[#241B15]">订单号及付款账单截图</strong>，客服将第一时间为您优先核实补发或退款。
          </p>
        </div>

        {/* 底部双按钮：客服 + 倒计时确认 */}
        <div className="flex flex-col gap-2.5 pt-1">
          <Button
            type="button"
            variant="outline"
            onClick={() => openPublicSupport()}
            className="h-10 w-full rounded-xl border-[#241B15]/15 bg-white text-xs font-semibold text-[#241B15] hover:border-[#241B15]/35 hover:bg-[#FAF6EF]"
          >
            <Headphones className="mr-1.5 h-4 w-4 text-[#B84C19]" />
            联系本站在线客服
          </Button>
          <Button
            type="button"
            data-testid="fiat-payment-safety-confirm"
            disabled={!canConfirm}
            onClick={onAcknowledge}
            className={cn(
              "h-11 w-full rounded-xl text-sm font-semibold transition-all disabled:opacity-100",
              canConfirm
                ? "bg-gradient-to-r from-[#D96325] to-[#C24D18] text-white shadow-sm hover:brightness-105"
                : "cursor-not-allowed bg-[#9B8C7F] text-white/95"
            )}
          >
            {canConfirm ? (
              <>
                <CheckCircle2 className="mr-1.5 h-4 w-4" />
                我已阅读并知晓，继续付款
              </>
            ) : (
              `请阅读提示（剩余 ${remaining} 秒）`
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
