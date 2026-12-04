"use client";

import Link from "next/link";
import { toast } from "sonner";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ClipboardPaste,
  Clock3,
  Copy,
  Headphones,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import PublicLayout from "@/components/layout/PublicLayout";
import {
  PaymentRemainingText,
  UsdtCountdownProgressBar,
} from "@/components/payment/PaymentCountdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { rechargeStatusLabel } from "@/lib/payments/recharge-utils";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { cn } from "@/lib/utils";
import { formatDate, formatMoney } from "@/components/payment/payment-helpers";
import {
  Bep20PaymentNoticeCard,
  ExpiredRechargeNotice,
  Info,
  LiuhaoyiRechargePaymentPanel,
  LocalAddressQr,
} from "@/components/payment/PaymentQrWidgets";
import { useRechargePayment } from "@/hooks/payment/useRechargePayment";

export function RechargePaymentPage({
  rechargeNo,
  returnToParam = "",
}: {
  rechargeNo: string;
  returnToParam?: string;
}) {
  const {
    returnTo,
    recharge,
    loading,
    error,
    txHash,
    setTxHash,
    verifying,
    switchingChain,
    switchingTargetChain,
    verifyMessage,
    loadRecharge,
    rechargeStatus,
    terminal,
    succeeded,
    isCnyGatewayRecharge,
    expiredByTime,
    canTransfer,
    isTrc20Recharge,
    isUsdtChainRecharge,
    canSubmitRechargeTxHash,
    txHashValid,
    handleReturnToOrder,
    copyRechargeText,
    handleSwitchRechargeChain,
    verifyRechargeTxHash,
    rechargeCountdownTotal,
    isUsdtRechargeStage,
  } = useRechargePayment({ rechargeNo, returnToParam });

  return (
    <PublicLayout mobileNavigationUntilLg>
      <div
        className={cn(
          "mx-auto w-full",
          isUsdtRechargeStage
            ? "flex min-h-[calc(100dvh-108px)] max-w-[1100px] flex-col justify-center space-y-3"
            : "max-w-5xl space-y-5"
        )}
      >
        {isUsdtRechargeStage ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#e67b39] to-[#c85e22] text-sm font-black text-white shadow-sm">
                JL
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-lg font-bold text-slate-900">Jianlian 收银台</h1>
                  <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-[11px] font-semibold text-[#c85e22]">
                    账户充值 · USDT
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  支持链上自动扫描入账 · 无需手动填写 TxHash
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canTransfer ? (
                <div className="flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-semibold text-emerald-700">
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                  </span>
                  <span>实时监听链上转账中</span>
                </div>
              ) : null}
              {returnTo ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={handleReturnToOrder}
                  className="rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-xs text-white shadow-sm hover:from-orange-600 hover:to-orange-700"
                >
                  返回继续支付原订单
                </Button>
              ) : null}
              <Button variant="outline" size="sm" className="rounded-xl text-xs" asChild>
                <Link href="/products/account-recharge">返回账户充值</Link>
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-foreground">账户充值付款</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                请使用支付渠道提供的付款入口完成支付。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {returnTo ? (
                <Button
                  type="button"
                  onClick={handleReturnToOrder}
                  className="bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-sm hover:from-orange-600 hover:to-orange-700"
                >
                  返回继续支付原订单
                </Button>
              ) : null}
              <Button variant="outline" asChild>
                <Link href="/products/account-recharge">返回账户充值</Link>
              </Button>
            </div>
          </div>
        )}

        {error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
        ) : null}

        {loading ? (
          <Card><CardContent className="p-6 text-sm text-muted-foreground">正在读取充值单...</CardContent></Card>
        ) : !recharge ? (
          <Card>
            <CardContent className="space-y-4 p-6 text-center">
              <div className="text-sm text-muted-foreground">充值单不存在或无权访问。</div>
              <Button variant="outline" onClick={() => void loadRecharge()}>
                <RefreshCw className="mr-2 h-4 w-4" />重新加载
              </Button>
            </CardContent>
          </Card>
        ) : isCnyGatewayRecharge ? (
          <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <ShieldCheck className="h-5 w-5 text-primary" />
                  {`${recharge.channelName || (recharge.channelCode === "alipay_invoice" ? "支付宝开票" : recharge.channelCode === "alipay" ? "支付宝" : "微信支付")}付款信息`}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                {succeeded ? (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
                    <div className="font-semibold">充值成功</div>
                    <div className="mt-1">人民币余额入账由统一支付完成流程处理。</div>
                    {returnTo ? (
                      <div className="mt-3">
                        <Button
                          type="button"
                          data-testid="recharge-success-return-order"
                          onClick={handleReturnToOrder}
                          className="bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-sm hover:from-orange-600 hover:to-orange-700"
                        >
                          返回继续支付原订单
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : terminal || expiredByTime ? (
                  <ExpiredRechargeNotice rechargeNo={recharge.rechargeNo} />
                ) : (
                  <LiuhaoyiRechargePaymentPanel recharge={recharge} onRechargeChanged={loadRecharge} />
                )}
              </CardContent>
            </Card>

            <Card className="h-fit">
              <CardHeader><CardTitle className="text-base">充值单摘要</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm">
                <Info label="充值单号" value={recharge.rechargeNo} copyable onCopy={() => void copyRechargeText(recharge.rechargeNo)} />
                <Info label="申请充值" value={`${recharge.requestedCnyAmount ?? recharge.requestedAmount} CNY`} />
                {recharge.feeAmount > 0 ? <Info label="本站服务费" value={`${recharge.feeAmount} CNY`} /> : null}
                <Info label="精确应付" value={`${recharge.payableAmount} CNY`} strong />
                <Info label="最终入账" value={recharge.creditedCnyAmount ? `${recharge.creditedCnyAmount} CNY` : "—"} />
                <Info label="创建时间" value={formatDate(recharge.createdAt)} />
                <div className="flex items-center justify-between gap-3 pt-2">
                  <span className="text-muted-foreground">充值状态</span>
                  <Badge variant="outline">{rechargeStatusLabel(recharge.status)}</Badge>
                </div>
              </CardContent>
            </Card>
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
            {/* 左侧核心支付玻璃卡片（对齐优化版 USDT 收银台） */}
            <div className="rounded-3xl border border-[#f0e4d8] bg-white/95 p-4 shadow-[0_20px_50px_-24px_rgba(133,82,43,0.18)] sm:p-5">
              {/* 1. 转账网络确认区（支持实时切换 BEP20 / TRC20） */}
              <div className="mb-3.5">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold tracking-wider text-slate-500">
                    1. 选择 / 核对转账网络（支持切换 BEP20 / TRC20，务必与提币网络一致）
                  </span>
                  <span className="shrink-0 text-xs text-slate-400">币种：USDT</span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    data-testid="recharge-chain-bep20"
                    disabled={!isTrc20Recharge || !canTransfer || verifying || switchingChain}
                    onClick={() => void handleSwitchRechargeChain("usdt_bep20")}
                    className={cn(
                      "flex flex-col rounded-2xl border-2 p-3.5 text-left transition",
                      !isTrc20Recharge
                        ? "border-[#df7334] bg-orange-50/60"
                        : canTransfer && !verifying && !switchingChain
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
                          !isTrc20Recharge
                            ? "bg-[#df7334] text-white"
                            : canTransfer && !verifying
                              ? "bg-orange-100 text-[#c85e22]"
                              : "bg-slate-200 text-slate-500"
                        )}
                      >
                        {!isTrc20Recharge ? (
                          "当前网络"
                        ) : switchingChain ? (
                          <>
                            <Loader2 className="h-3 w-3 animate-spin" />
                            切换中
                          </>
                        ) : canTransfer ? (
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
                    data-testid="recharge-chain-trc20"
                    disabled={isTrc20Recharge || !canTransfer || verifying || switchingChain}
                    onClick={() => void handleSwitchRechargeChain("usdt_trc20")}
                    className={cn(
                      "flex flex-col rounded-2xl border-2 p-3.5 text-left transition",
                      isTrc20Recharge
                        ? "border-[#df7334] bg-orange-50/60"
                        : canTransfer && !verifying && !switchingChain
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
                          isTrc20Recharge
                            ? "bg-[#df7334] text-white"
                            : canTransfer && !verifying
                              ? "bg-orange-100 text-[#c85e22]"
                              : "bg-slate-200 text-slate-500"
                        )}
                      >
                        {isTrc20Recharge ? (
                          "当前网络"
                        ) : switchingChain ? (
                          <>
                            <Loader2 className="h-3 w-3 animate-spin" />
                            切换中
                          </>
                        ) : canTransfer ? (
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

              {!switchingChain && succeeded ? (
                <div className="mb-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
                  <div className="font-semibold">充值成功</div>
                  <div className="mt-1">已入账 {recharge.creditedCnyAmount ?? recharge.requestedCnyAmount ?? "—"} CNY。</div>
                  {returnTo ? (
                    <div className="mt-3">
                      <Button
                        type="button"
                        data-testid="recharge-success-return-order"
                        onClick={handleReturnToOrder}
                        className="bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-sm hover:from-orange-600 hover:to-orange-700"
                      >
                        返回继续支付原订单
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : !switchingChain && terminal ? (
                <div className="mb-5 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
                  当前充值单已结束：{rechargeStatusLabel(recharge.status)}。请勿继续转账，如已付款请联系客服。
                </div>
              ) : !switchingChain && !canTransfer ? (
                <div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                  当前充值正在处理或等待人工复核，请勿重复付款。页面会继续自动刷新状态。
                </div>
              ) : null}

              {canTransfer && recharge.paymentAddress ? (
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
                          <div className="font-semibold">
                            正在切换至 {switchingTargetChain === "usdt_trc20" ? "TRON Network (TRC20)" : "BNB Smart Chain (BEP20)"}…
                          </div>
                          <div className="mt-0.5 text-xs text-[#9a4618]/80">
                            正在生成新网络收款地址与精确金额，加载完成后将自动刷新，请勿关闭页面。
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : null}
                <div className={cn("transition-opacity duration-200", switchingChain && "pointer-events-none opacity-45")}>
                  {/* 2. 倒计时进度条（独立下沉组件，避免每秒重渲染整页与二维码） */}
                  <UsdtCountdownProgressBar
                    expiresAt={recharge.expiresAt}
                    totalSeconds={rechargeCountdownTotal}
                    className="mb-3.5"
                  />

                  {/* 3. 二维码 + 精确金额与地址区 */}
                  <div className="grid items-center gap-5 sm:grid-cols-[200px_1fr]">
                    <div className="flex flex-col items-center rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs">
                      <LocalAddressQr value={recharge.paymentAddress} networkLabel={isTrc20Recharge ? "USDT-TRC20" : "USDT-BEP20"} />
                      <span className="mt-2.5 text-center text-[11px] font-medium leading-4 text-slate-500">
                        纯 {isTrc20Recharge ? "TRC20" : "BEP20"} 收款地址二维码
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
                              {recharge.expectedUsdtAmount ?? "—"}
                            </span>
                            <span className="text-sm font-bold text-slate-600">USDT</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => void copyRechargeText(recharge.expectedUsdtAmount ?? "")}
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
                            收款地址 (<span className="text-[#c85e22]">{isTrc20Recharge ? "TRC20" : "BEP20"}</span>)
                          </span>
                          <button
                            type="button"
                            onClick={() => void copyRechargeText(recharge.paymentAddress ?? "")}
                            className="rounded-lg border border-orange-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#c85e22] transition hover:bg-orange-50 active:scale-95"
                          >
                            复制地址
                          </button>
                        </div>
                        <div className="mt-1.5 break-all font-mono text-xs font-semibold leading-5 text-slate-900 select-all">
                          {recharge.paymentAddress}
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-200/70 pt-2 text-[11px] text-slate-500">
                          <span>USDT 合约核对：</span>
                          <button
                            type="button"
                            onClick={() => recharge.paymentTokenContract && void copyRechargeText(recharge.paymentTokenContract)}
                            className="truncate font-mono text-slate-600 hover:text-[#c85e22]"
                          >
                            {recharge.paymentTokenContract
                              ? `${recharge.paymentTokenContract.slice(0, 8)}...${recharge.paymentTokenContract.slice(-6)}`
                              : "—"}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 4. 三步极简指引 */}
                  <div className="mt-3.5 grid grid-cols-3 gap-2 rounded-2xl bg-slate-50 p-2 text-center text-xs">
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
                        网络选 {isTrc20Recharge ? "TRC20" : "BEP20"}，填精确金额
                      </div>
                    </div>
                    <div className="rounded-xl bg-white p-2 shadow-2xs">
                      <div className="mx-auto mb-1 flex h-5 w-5 items-center justify-center rounded-full bg-orange-100 text-[11px] font-bold text-[#c85e22]">
                        3
                      </div>
                      <div className="font-semibold text-slate-800">等待自动入账</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">链上确认后自动充值</div>
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/70 bg-amber-50/50 px-3.5 py-1.5 text-[11px] text-amber-900">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                      首次使用 USDT 转账？
                    </span>
                    <Link href="/tutorials?topic=binance" className="inline-flex items-center gap-1 font-bold text-[#c85e22] hover:underline">
                      <BookOpen className="h-3.5 w-3.5" />
                      查看币安买币与提现教程 →
                    </Link>
                  </div>
                </div>
                </div>
              ) : null}

              {/* 5. 折叠的高级补单入口（紧凑单行，展开仍保持一页屏） */}
              {canSubmitRechargeTxHash ? (
                <details className="mt-2.5 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 text-xs">
                  <summary className="cursor-pointer select-none font-semibold text-slate-600">
                    已转账超过 3 分钟未自动识别？点击展开 TxHash fallback（可选）加速核验
                  </summary>
                  <div className="mt-2 space-y-1.5">
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        value={txHash}
                        onChange={(event) => setTxHash(event.target.value)}
                        placeholder={isTrc20Recharge ? "粘贴 64 位 TRON 交易哈希（不含 0x，正常转账无需填写）" : "粘贴 0x 开头的 66 位 BSC 交易哈希（正常充值无需填写）"}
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
                              if (text) { setTxHash(text); toast.success("已粘贴交易哈希"); }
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
                          onClick={() => void verifyRechargeTxHash()}
                          disabled={!txHashValid || verifying}
                          className="h-8 shrink-0 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800"
                        >
                          {verifying ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                          提交核验
                        </Button>
                      </div>
                    </div>
                    {txHash && !txHashValid ? (
                      <div className="text-xs text-red-600">
                        {isTrc20Recharge
                          ? "请输入合法的 64 位十六进制 TRON TxHash（不含 0x 前缀）。"
                          : "请输入合法的 0x 开头 64 位十六进制 TxHash。"}
                      </div>
                    ) : null}
                    {verifyMessage ? <div className="text-xs font-medium text-emerald-700">{verifyMessage}</div> : null}
                  </div>
                </details>
              ) : null}
            </div>

            {/* 右侧付款摘要玻璃卡 */}
            <div className="flex h-fit flex-col justify-between rounded-3xl border border-[#f0e4d8] bg-white/95 p-5 shadow-[0_20px_50px_-24px_rgba(133,82,43,0.18)] sm:p-6">
              <div>
                <h2 className="text-base font-bold text-slate-900">付款摘要</h2>
                <div className="mt-4 space-y-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="shrink-0 text-slate-500">业务单号</span>
                    <button
                      type="button"
                      onClick={() => void copyRechargeText(recharge.rechargeNo)}
                      className="inline-flex min-w-0 items-center gap-1 truncate font-mono font-semibold text-slate-800 hover:text-[#c85e22]"
                    >
                      <span className="truncate">{recharge.rechargeNo}</span>
                      <Copy className="h-3 w-3 shrink-0" />
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">充值金额</span>
                    <span className="font-semibold text-slate-900">
                      ¥{recharge.requestedCnyAmount ?? recharge.requestedAmount} CNY
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">锁定汇率</span>
                    <span className="font-semibold text-slate-700">
                      {recharge.lockedSettlementRate ? `1 USDT = ${recharge.lockedSettlementRate} CNY` : "—"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    <span className="text-slate-500">当前网络</span>
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-0.5 font-semibold",
                        isTrc20Recharge ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700"
                      )}
                    >
                      {isTrc20Recharge ? "TRON Network (TRC20)" : "BNB Smart Chain (BEP20)"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">应付 USDT</span>
                    <span className="font-mono text-base font-black text-[#c85e22]">
                      {recharge.expectedUsdtAmount ?? "—"} USDT
                    </span>
                  </div>
                  {recharge.actualReceivedUsdt ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">实际到账</span>
                      <span className="font-mono font-semibold text-emerald-700">{recharge.actualReceivedUsdt} USDT</span>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">当前状态</span>
                    <span className="rounded-full bg-orange-50 px-2.5 py-0.5 font-semibold text-[#c85e22]">
                      {switchingChain ? "切换网络中…" : rechargeStatusLabel(recharge.status)}
                    </span>
                  </div>
                </div>

                <div className="mt-5 rounded-2xl border border-red-100 bg-red-50/60 p-3.5 text-[11px] leading-5 text-red-800">
                  <div className="font-bold">防丢币提醒</div>
                  <ul className="mt-1 list-disc space-y-1 pl-4">
                    <li>切勿跨链转账（如把 TRC20 转到 BEP20 地址），资产将无法找回。</li>
                    <li>超时后请勿向旧金额/旧地址转账，请重新发起充值单。</li>
                  </ul>
                </div>
              </div>

              <div className="mt-6 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void loadRecharge({ silent: true });
                    toast.success("已触发链上入账状态刷新");
                  }}
                  className="h-10 w-full rounded-xl bg-slate-900 text-xs font-semibold text-white transition hover:bg-slate-800"
                >
                  我已完成转账，立即查账
                </button>
                <button
                  type="button"
                  onClick={openPublicSupport}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  遇到问题？联系在线客服
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </PublicLayout>
  );
}


