"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ClipboardPaste,
  Clock3,
  Copy,
  ExternalLink,
  Headphones,
  Loader2,
  RefreshCw,
} from "lucide-react";
import {
  PaymentRemainingText,
  UsdtCountdownProgressBar,
  useExpiryFlag,
} from "@/components/payment/PaymentCountdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  normalizeOrderStatus,
  normalizePaymentStatus,
} from "@/lib/orders/order-status";
import { getBep20TimingVisibility } from "@/lib/payments/bep20-presentation.mjs";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { cn } from "@/lib/utils";
import {
  formatDate,
  formatMoney,
  getBep20SessionStatusText,
  secondsLeft,
  type Bep20ChainSession,
} from "@/components/payment/payment-helpers";
import {
  Bep20PaymentNoticeCard,
  LocalAddressQr,
} from "@/components/payment/PaymentQrWidgets";

export function Bep20PaymentPanel({
  session,
  isTrc20 = false,
  orderStatus,
  paymentStatus,
  loading,
  txHash,
  verifying,
  switchingChain = false,
  expiredByClock = false,
  onCreate,
  onSwitchChain,
  onTxHashChange,
  onVerify,
  onCopy,
}: {
  session: Bep20ChainSession | null;
  isTrc20?: boolean;
  orderStatus: string | null | undefined;
  paymentStatus: string | null | undefined;
  loading: boolean;
  txHash: string;
  verifying: boolean;
  switchingChain?: boolean;
  expiredByClock?: boolean;
  onCreate: () => void;
  onSwitchChain?: (chain: "usdt_bep20" | "usdt_trc20") => void;
  onTxHashChange: (value: string) => void;
  onVerify: () => void;
  onCopy: (value: string) => void;
}) {
  const txHashValid = isTrc20
    ? /^[0-9a-fA-F]{64}$/.test(txHash.trim())
    : /^0x[0-9a-fA-F]{64}$/.test(txHash.trim());
  const normalizedOrderStatus = normalizeOrderStatus(orderStatus);

  if (!session) {
    if (["expired", "failed", "cancelled"].includes(normalizedOrderStatus)) {
      return (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm leading-6 text-slate-700">
          <div className="font-semibold">{normalizedOrderStatus === "expired" ? "已过期" : "支付已结束"}</div>
          <div>
            {normalizedOrderStatus === "expired"
              ? "本订单的链上支付会话已过期，请勿继续转账。如您已完成转账，请联系在线客服并提供订单号和 TxHash，由客服人工核验。"
              : "当前订单不能继续付款，如有疑问请联系在线客服。"}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={openPublicSupport}
            >
              <Headphones className="mr-2 h-4 w-4" />
              联系在线客服
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href="/tickets">提交工单</Link>
            </Button>
          </div>
        </div>
      );
    }
    return (
      <div className="space-y-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
        <div className="font-semibold">{isTrc20 ? "USDT-TRC20 支付暂未准备好" : "USDT-BEP20 支付暂未准备好"}</div>
        <p>{isTrc20 ? "请先创建 TRON 链上支付单。未配置 TRON 节点或收款地址时不会生成假地址。" : "请先创建链上支付单。未配置 BSC RPC 或收款地址时不会生成假地址。"}</p>
        <Button type="button" onClick={onCreate} disabled={loading}>
          {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          {isTrc20 ? "创建 USDT-TRC20 支付单" : "创建 USDT-BEP20 支付单"}
        </Button>
      </div>
    );
  }

  const isReviewPending = session.status === "manual_review";
  const isRejected = session.paymentAction === "rejected";
  const isRenewable = session.paymentAction === "renew_payment_session";
  const normalizedPaymentStatus = normalizePaymentStatus(paymentStatus);
  const timingVisibility = getBep20TimingVisibility({
    chainStatus: session.status,
    paymentAction: session.paymentAction,
    submittedTxHash: session.submittedTxHash,
    orderStatus,
    paymentStatus,
  });
  const countdownExpired = Boolean(timingVisibility.showCountdown && (expiredByClock || secondsLeft(session.expiresAt) <= 0));
  const canSubmitTxHash = session.paymentAction === "continue_active_payment" && !countdownExpired;
  const isNonPayableChainStatus = ["underpaid", "overpaid", "late_payment", "view_status"].includes(
    String(session.status ?? "").toLowerCase()
  ) || session.paymentAction === "view_status";
  const showTransferInstructions = !timingVisibility.terminal
    && !timingVisibility.manualReview
    && !isRejected
    && !isRenewable
    && !countdownExpired
    && !isNonPayableChainStatus;
  const terminalNotice = normalizedOrderStatus === "refunded" || normalizedPaymentStatus === "refunded"
    ? "该订单已全额退款至站内余额，请勿继续转账。如已转账请联系在线客服提供订单号和 TxHash 核验。"
    : normalizedOrderStatus === "cancelled"
    ? "订单已取消，不能继续付款。"
    : normalizedOrderStatus === "expired" || session.status === "expired" || session.paymentAction === "closed" || countdownExpired
      ? "本订单的链上支付会话已过期，请勿继续转账。如您已完成转账，请联系在线客服并提供订单号和 TxHash，由客服人工核验。"
      : normalizedOrderStatus === "failed" || session.status === "payment_failed"
        ? "支付处理失败，请联系客服核查。"
        : normalizedPaymentStatus === "paid" ? null : null;

  const canSwitchChain =
    Boolean(onSwitchChain) &&
    showTransferInstructions &&
    !session.submittedTxHash &&
    !loading &&
    !verifying &&
    !switchingChain;

  return (
    <div className="space-y-4">
      {/* 1. 转账网络确认区（支持实时切换 BEP20 / TRC20） */}
      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold tracking-wider text-slate-500">
            1. 选择 / 核对转账网络（支持切换 BEP20 / TRC20，务必与提币网络一致）
          </span>
          <span className="shrink-0 text-xs text-slate-400">币种：{session.asset || "USDT"}</span>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            data-testid="order-chain-bep20"
            disabled={!isTrc20 || !canSwitchChain}
            onClick={() => onSwitchChain?.("usdt_bep20")}
            className={cn(
              "flex flex-col rounded-2xl border-2 p-3.5 text-left transition",
              !isTrc20
                ? "border-[#df7334] bg-orange-50/60"
                : canSwitchChain
                  ? "cursor-pointer border-slate-200 bg-white hover:border-[#df7334]/70 hover:bg-orange-50/30"
                  : "cursor-not-allowed border-slate-200/80 bg-slate-50/60 opacity-55"
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5 text-sm font-bold text-slate-900">
                <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-amber-500" />
                <span className="truncate">BNB Smart Chain</span>
              </div>
              <span
                className={cn(
                  "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold",
                  !isTrc20
                    ? "bg-[#df7334] text-white"
                    : canSwitchChain
                      ? "bg-orange-100 text-[#c85e22]"
                      : "bg-slate-200 text-slate-500"
                )}
              >
                {!isTrc20 ? (
                  "当前网络"
                ) : switchingChain ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" />
                    切换中
                  </>
                ) : canSwitchChain ? (
                  "点击切换"
                ) : (
                  "非本单网络"
                )}
              </span>
            </div>
            <div className="mt-1 text-xs text-slate-500">BEP20 · 手续费低 · 约 10 秒到账</div>
          </button>
          <button
            type="button"
            data-testid="order-chain-trc20"
            disabled={isTrc20 || !canSwitchChain}
            onClick={() => onSwitchChain?.("usdt_trc20")}
            className={cn(
              "flex flex-col rounded-2xl border-2 p-3.5 text-left transition",
              isTrc20
                ? "border-[#df7334] bg-orange-50/60"
                : canSwitchChain
                  ? "cursor-pointer border-slate-200 bg-white hover:border-[#df7334]/70 hover:bg-orange-50/30"
                  : "cursor-not-allowed border-slate-200/80 bg-slate-50/60 opacity-55"
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5 text-sm font-bold text-slate-900">
                <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-red-500" />
                <span className="truncate">TRON Network</span>
              </div>
              <span
                className={cn(
                  "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold",
                  isTrc20
                    ? "bg-[#df7334] text-white"
                    : canSwitchChain
                      ? "bg-orange-100 text-[#c85e22]"
                      : "bg-slate-200 text-slate-500"
                )}
              >
                {isTrc20 ? (
                  "当前网络"
                ) : switchingChain ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" />
                    切换中
                  </>
                ) : canSwitchChain ? (
                  "点击切换"
                ) : (
                  "非本单网络"
                )}
              </span>
            </div>
            <div className="mt-1 text-xs text-slate-500">TRC20 · 交易所通用 · 约 30 秒到账</div>
          </button>
        </div>
      </div>

      {!switchingChain && isRenewable ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-sm leading-6 text-amber-900">
          当前没有有效的支付会话。你可以重新生成支付单；如果已按旧支付单完成转账，请勿重复付款，并联系在线客服人工核验。
        </div>
      ) : !switchingChain && isReviewPending ? (
        <div className="rounded-2xl border border-blue-200 bg-blue-50 p-3.5 text-sm leading-6 text-blue-900">
          交易已收到，正在人工核验，请勿重复付款。
        </div>
      ) : !switchingChain && isRejected ? (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-sm leading-6 text-slate-700">
          该支付审核已结束，如有疑问请联系客服。
        </div>
      ) : !switchingChain && terminalNotice ? (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-sm leading-6 text-slate-700">
          <div>{terminalNotice}</div>
          {normalizedOrderStatus === "expired" || session.status === "expired" || session.paymentAction === "closed" || countdownExpired ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={openPublicSupport}>
                <Headphones className="mr-2 h-4 w-4" />
                联系在线客服
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/tickets">提交工单</Link>
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {session.overpaymentCredit ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm leading-6 text-emerald-900">
          <div className="font-semibold">支付已完成</div>
          <div>
            超额到账 {session.overpaymentCredit.overpaidUsdt} USDT，已折算为
            ¥{session.overpaymentCredit.creditedCny} 站内余额。
          </div>
          <div className="mt-1 text-xs text-emerald-700">
            入账时间：{formatDate(session.overpaymentCredit.processedAt)}
          </div>
        </div>
      ) : null}

      {showTransferInstructions ? (
        <div className="relative">
          {switchingChain ? (
            <div
              role="status"
              aria-live="polite"
              className="absolute inset-0 z-10 flex items-center justify-center rounded-2xl bg-white/75 p-4 backdrop-blur-[2px]"
            >
              <div className="flex max-w-md items-center gap-3 rounded-2xl border border-orange-200 bg-orange-50/95 px-4 py-3.5 text-sm text-[#9a4618] shadow-lg shadow-orange-900/10">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#df7334]" />
                <div>
                  <div className="font-semibold">正在切换转账网络并生成新的收款地址与金额…</div>
                  <div className="mt-0.5 text-xs text-[#9a4618]/80">加载完成后会自动刷新收银台，请稍候。</div>
                </div>
              </div>
            </div>
          ) : null}
        <div className={cn("space-y-3 transition-opacity duration-200", switchingChain && "pointer-events-none opacity-45")}>
          {/* 2. 倒计时进度条（独立下沉组件，避免每秒重渲染父级页面与二维码） */}
          {timingVisibility.showCountdown ? (
            <UsdtCountdownProgressBar expiresAt={session.expiresAt} totalSeconds={15 * 60} />
          ) : null}

          {/* 3. 二维码 + 精确金额与地址区 */}
          <div className="grid items-center gap-5 sm:grid-cols-[200px_1fr]">
            <div className="flex flex-col items-center rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs">
              <LocalAddressQr value={session.receiveAddress} networkLabel={isTrc20 ? "USDT-TRC20" : "USDT-BEP20"} />
              <span className="mt-2.5 text-center text-[11px] font-medium leading-4 text-slate-500">
                纯 {isTrc20 ? "TRC20" : "BEP20"} 收款地址二维码
                <br />
                币安 / OKX / 钱包直接扫
              </span>
            </div>

            <div className="space-y-3.5">
              {/* 精确金额 */}
              <div className="rounded-2xl border border-amber-200/90 bg-amber-50/50 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-amber-900">精确应付金额（请勿四舍五入）</span>
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                    唯一识别尾数
                  </span>
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <div className="flex items-baseline gap-1.5">
                    <span className="font-mono text-2xl font-black tracking-tight text-slate-950">
                      {session.expectedAmount}
                    </span>
                    <span className="text-sm font-bold text-slate-600">{session.asset || "USDT"}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onCopy(session.expectedAmount)}
                    className="rounded-xl bg-[#df7334] px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#c85e22] active:scale-95"
                  >
                    复制金额
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] text-amber-800/90">
                  ⚠️ 交易所提币会额外扣除网络手续费，请确保<strong>实际到账金额</strong>等于上方数字。
                </p>
              </div>

              {/* 收款地址 */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600">
                    收款地址 (<span className="text-[#c85e22]">{isTrc20 ? "TRC20" : "BEP20"}</span>)
                  </span>
                  <button
                    type="button"
                    onClick={() => onCopy(session.receiveAddress)}
                    className="rounded-lg border border-orange-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#c85e22] transition hover:bg-orange-50 active:scale-95"
                  >
                    复制地址
                  </button>
                </div>
                <div className="mt-1.5 break-all font-mono text-xs font-semibold leading-5 text-slate-900 select-all">
                  {session.receiveAddress}
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-2 text-[11px] text-slate-500">
                  <span>{session.network} (Chain ID {session.chainId})</span>
                  {timingVisibility.showConfirmationProgress ? (
                    <span className="font-semibold text-emerald-700">
                      确认进度 {session.confirmationCount ?? 0}/{session.requiredConfirmations}
                    </span>
                  ) : (
                    <span>截止 {formatDate(session.expiresAt)}</span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* 4. 三步极简指引 */}
          <div className="grid grid-cols-3 gap-2 rounded-2xl bg-slate-50 p-2 text-center text-xs">
            <div className="rounded-xl bg-white p-2 shadow-2xs">
              <div className="mx-auto mb-1 flex h-5 w-5 items-center justify-center rounded-full bg-orange-100 text-[11px] font-bold text-[#c85e22]">
                1
              </div>
              <div className="font-semibold text-slate-800">扫码 / 复制地址</div>
              <div className="mt-0.5 text-[11px] text-slate-500">打开币安 / 欧易 / 钱包</div>
            </div>
            <div className="rounded-xl bg-white p-2 shadow-2xs">
              <div className="mx-auto mb-1 flex h-5 w-5 items-center justify-center rounded-full bg-orange-100 text-[11px] font-bold text-[#c85e22]">
                2
              </div>
              <div className="font-semibold text-slate-800">选对网络与金额</div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                网络选 {isTrc20 ? "TRC20" : "BEP20"}，填精确金额
              </div>
            </div>
            <div className="rounded-xl bg-white p-2 shadow-2xs">
              <div className="mx-auto mb-1 flex h-5 w-5 items-center justify-center rounded-full bg-orange-100 text-[11px] font-bold text-[#c85e22]">
                3
              </div>
              <div className="font-semibold text-slate-800">{isTrc20 ? "等待自动入账" : "提交哈希核验"}</div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {isTrc20 ? "链上确认后自动发卡" : "确认后秒级自动发卡"}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/70 bg-amber-50/50 px-3.5 py-1.5 text-[11px] text-amber-900">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
              首次使用 USDT 付款？
            </span>
            <Link href="/tutorials?topic=binance" className="inline-flex items-center gap-1 font-bold text-[#c85e22] hover:underline">
              <BookOpen className="h-3.5 w-3.5" />
              查看币安买币与提现教程 →
            </Link>
          </div>

          {/* 5. 高级补单 / TxHash 核验区（紧凑单行，展开仍保持一页屏） */}
          {canSubmitTxHash ? (
            <details open={!isTrc20} className="rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 text-xs">
              <summary className="cursor-pointer select-none font-semibold text-slate-600">
                {isTrc20
                  ? "已转账超过 3 分钟未自动识别？点击展开手动提交 TxHash 加速核验"
                  : "转账完成后请粘贴交易哈希（TxHash）提交链上核验"}
              </summary>
              <div className="mt-2 space-y-1.5">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    value={txHash}
                    onChange={(event) => onTxHashChange(event.target.value)}
                    placeholder={isTrc20 ? "粘贴 64 位 TRON 交易哈希（不含 0x）" : "粘贴 0x 开头的 66 位 BSC 交易哈希"}
                    className="h-8 min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs outline-none focus:border-[#df7334]"
                  />
                  <div className="flex gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      className="h-8 shrink-0 rounded-xl px-2.5 text-xs"
                      onClick={async () => {
                        try {
                          const text = (await navigator.clipboard.readText()).trim();
                          if (text) { onTxHashChange(text); toast.success("已粘贴交易哈希"); }
                        } catch {
                          toast.error("无法读取剪贴板，请手动粘贴");
                        }
                      }}
                    >
                      <ClipboardPaste className="mr-1 h-3.5 w-3.5" />
                      粘贴
                    </Button>
                    <Button
                      type="button"
                      onClick={onVerify}
                      disabled={!txHashValid || verifying}
                      className="h-9 shrink-0 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      {verifying ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                      提交链上校验
                    </Button>
                  </div>
                </div>
                {txHash && !txHashValid ? (
                  <div className="text-xs text-red-600">
                    {isTrc20
                      ? "请输入合法的 64 位十六进制 TRON TxHash（不含 0x 前缀）。"
                      : "请输入合法的 0x 开头 64 位十六进制 TxHash。"}
                  </div>
                ) : null}
              </div>
            </details>
          ) : null}
        </div>
        </div>
      ) : null}

      {session.message && !isReviewPending && normalizedPaymentStatus !== "paid" ? (
        <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">{session.message}</div>
      ) : null}

      {session.canRenewPaymentSession || timingVisibility.hasSubmittedTxHash || session.status !== "waiting_payment" ? (
        <div className="flex flex-wrap items-center gap-2">
          {session.canRenewPaymentSession ? (
            <Button type="button" size="sm" variant="outline" className="rounded-xl text-xs" onClick={onCreate} disabled={loading}>
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
              重新生成支付单
            </Button>
          ) : null}
          {timingVisibility.hasSubmittedTxHash ? (
            <Button asChild type="button" size="sm" variant="outline" className="rounded-xl text-xs">
              <a
                href={
                  isTrc20
                    ? `https://tronscan.org/#/transaction/${session.submittedTxHash}`
                    : `https://bscscan.com/tx/${session.submittedTxHash}`
                }
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                查看链上交易
              </a>
            </Button>
          ) : null}
          {session.status !== "waiting_payment" ? (
            <Badge variant="outline" className="rounded-full text-[11px]">{getBep20SessionStatusText(session)}</Badge>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

