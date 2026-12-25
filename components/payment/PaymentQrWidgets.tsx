"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useLocalizedStorefrontHref } from "@/hooks/use-localized-href";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Headphones,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { PaymentRemainingText, useExpiryFlag } from "@/components/payment/PaymentCountdown";
import { FiatPaymentSafetyNoticeModal } from "@/components/payment/FiatPaymentSafetyNoticeModal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getOrderErrorMessage } from "@/lib/orders/order-queries";
import {
  calculateEffectiveFeeRate,
  estimateExternalBuyerFee,
  expectedExternalCashierFeeRateForChannel,
  expectedSiteFeeRateForChannel,
} from "@/lib/payments/online-payment-policy.mjs";
import { getQrPayloadOpenAction } from "@/lib/payments/payment-artifact-presentation.mjs";
import { submitPaymentForm } from "@/lib/payments/submit-payment-form.mjs";
import { isRechargePastDue } from "@/lib/payments/recharge-expiry.mjs";
import { rechargeStatusLabel, type RechargeRecord } from "@/lib/payments/recharge-utils";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { copyWithFeedback } from "@/lib/ui/copy-feedback";
import { fetchWithTimeout } from "@/lib/network/fetch-with-timeout";
import { cn } from "@/lib/utils";
import {
  formatDate,
  getStatusText,
  type PaymentSession,
  type PaymentStatus,
} from "@/components/payment/payment-helpers";

export function LocalAddressQr({ value, networkLabel = "USDT-BEP20" }: { value: string; networkLabel?: string }) {
  const safeValue = String(value ?? "").trim();
  if (!safeValue) return null;
  return (
    <div
      role="img"
      aria-label={`${networkLabel} 收款地址本地二维码`}
      className="mx-auto flex h-[180px] w-[180px] items-center justify-center rounded-lg bg-white p-2"
    >
      <QRCodeSVG value={safeValue} size={164} level="M" bgColor="#ffffff" fgColor="#111827" />
    </div>
  );
}

function getGatewayChannelVisual(channelCode: string | null | undefined, channelName?: string | null) {
  const siteFeeRate = expectedSiteFeeRateForChannel(channelCode);
  const externalFeeRate = expectedExternalCashierFeeRateForChannel(channelCode);
  const { effectiveFeeRate, effectiveFeePercentLabel } = calculateEffectiveFeeRate(siteFeeRate, externalFeeRate);
  if (channelCode === "alipay_invoice") {
    return {
      label: channelName || "支付宝开票",
      short: "票",
      feePct: `综合约 ${effectiveFeePercentLabel}`,
      feeBreakdown: `站内费 5% + 收银台费 3%，综合约 ${effectiveFeePercentLabel}`,
      totalRate: effectiveFeeRate,
      accentBorder: "border-blue-500/80",
      badgeClass: "border-blue-200/80 bg-blue-50/85 text-blue-700",
      mobileHeadBg: "from-blue-50/85 via-white/70 to-white/60",
      iconBg: "bg-blue-600",
    };
  }
  if (channelCode === "alipay") {
    return {
      label: channelName || "支付宝",
      short: "支",
      feePct: `约 ${effectiveFeePercentLabel}`,
      feeBreakdown: `收银台费 ${effectiveFeePercentLabel}`,
      totalRate: effectiveFeeRate,
      accentBorder: "border-[#1677ff]/80",
      badgeClass: "border-sky-200/80 bg-sky-50/85 text-[#1677ff]",
      mobileHeadBg: "from-sky-50/85 via-white/70 to-white/60",
      iconBg: "bg-[#1677ff]",
    };
  }
  return {
    label: channelName || "微信支付",
    short: "微",
    feePct: `综合约 ${effectiveFeePercentLabel}`,
    feeBreakdown: `站内费 1.5% + 收银台费 3%，综合约 ${effectiveFeePercentLabel}`,
    totalRate: effectiveFeeRate,
    accentBorder: "border-[#07c160]/80",
    badgeClass: "border-emerald-200/80 bg-emerald-50/85 text-[#06994b]",
    mobileHeadBg: "from-emerald-50/85 via-white/70 to-white/60",
    iconBg: "bg-[#07c160]",
  };
}

export function LiuhaoyiRechargePaymentPanel({
  recharge,
  onRechargeChanged,
  returnTo,
  onReturnToOrder,
  onCopyRechargeNo,
  externalSucceeded,
  externalExpired,
}: {
  recharge: RechargeRecord;
  onRechargeChanged: () => Promise<RechargeRecord | null>;
  returnTo?: string;
  onReturnToOrder?: () => void;
  onCopyRechargeNo?: () => void;
  externalSucceeded?: boolean;
  externalExpired?: boolean;
}) {
  const lh = useLocalizedStorefrontHref();
  const [session, setSession] = useState<PaymentSession | null>(null);
  const [sessionStatus, setSessionStatus] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshingStatus, setRefreshingStatus] = useState(false);
  const [safetyNoticeOpen, setSafetyNoticeOpen] = useState(false);
  const [safetyNoticeAckNo, setSafetyNoticeAckNo] = useState("");
  const createStarted = useRef(false);
  const channel = recharge.channelCode === "wechat_pay" ? "wechat" : recharge.channelCode;
  const completed = Boolean(externalSucceeded) || String(recharge.status) === "succeeded";
  const providerPaid = sessionStatus === "paid";
  const effectiveExpiresAt = session?.expiresAt ?? recharge.expiresAt;
  const expiredByClock = useExpiryFlag(effectiveExpiresAt);
  const expired = Boolean(externalExpired) || sessionStatus === "expired" || expiredByClock || isRechargePastDue(effectiveExpiresAt);
  const visual = getGatewayChannelVisual(channel, recharge.channelName);
  const principalNum = Number(recharge.requestedCnyAmount ?? recharge.requestedAmount ?? 0);
  const principalText = Number.isFinite(principalNum) ? principalNum.toFixed(2) : String(recharge.requestedAmount ?? "0.00");
  const buyerFeeEstimate =
    Number.isFinite(principalNum) && principalNum > 0
      ? estimateExternalBuyerFee(
          principalText,
          expectedSiteFeeRateForChannel(channel),
          expectedExternalCashierFeeRateForChannel(channel)
        )
      : null;
  const estimatedCustomerTotal = buyerFeeEstimate
    ? buyerFeeEstimate.cashierTotalEstimate
    : session
      ? session.payableAmount.toFixed(2)
      : principalText;

  const shouldShowSafetyNotice = Boolean(!completed && !expired && !providerPaid && !error);
  useEffect(() => {
    if (!shouldShowSafetyNotice || !recharge.rechargeNo) return;
    if (safetyNoticeAckNo === recharge.rechargeNo) return;
    setSafetyNoticeOpen(true);
  }, [shouldShowSafetyNotice, recharge.rechargeNo, safetyNoticeAckNo]);

  useEffect(() => {
    if (completed || expired) {
      setLoading(false);
      return;
    }
    if (createStarted.current && session) {
      setLoading(false);
      return;
    }
    createStarted.current = true;
    let active = true;
    void (async () => {
      try {
        const response = await fetchWithTimeout("/api/payments/create", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ businessType: "recharge", businessNo: recharge.rechargeNo, channel }),
        });
        const payload = await response.json().catch(() => null) as (PaymentSession & { error?: string; code?: string }) | null;
        if (payload?.code === "SESSION_FAILED_REQUIRES_REVIEW") {
          if (active) setError("此前支付会话创建结果未确认，请勿重复创建或付款，请刷新充值记录或联系客服。");
          return; // No retry: createStarted is UX only; the RPC is the safety boundary.
        }
        if (!response.ok || !payload?.sessionNo) throw new Error(payload?.error ?? "付款会话创建失败");
        if (active) {
          setSession(payload);
          setSessionStatus(payload.status);
        }
      } catch (sessionError) {
        if (active) setError(getOrderErrorMessage(sessionError, "付款会话创建失败"));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
      if (!session) createStarted.current = false;
    };
  }, [channel, completed, expired, recharge.rechargeNo, session]);

  useEffect(() => {
    if (!session?.sessionNo || completed || expired) return;
    let stopped = false;
    let inFlight = false;
    let timer: number | null = null;
    const schedule = () => {
      if (stopped) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => void poll(), document.hidden ? 15000 : 4000);
    };
    const poll = async () => {
      if (stopped || inFlight) return;
      inFlight = true;
      try {
        const response = await fetchWithTimeout(`/api/payments/status/${encodeURIComponent(session.sessionNo)}`, { cache: "no-store" });
        const payload = await response.json().catch(() => null) as PaymentStatus | null;
        if (stopped || !response.ok || !payload) return;
        setSessionStatus(payload.status);
        if (payload.status === "paid") {
          await onRechargeChanged();
          return;
        }
      } catch {
        // Network error on a single poll must not throw unhandled rejection.
      } finally {
        inFlight = false;
      }
      schedule();
    };
    schedule();
    return () => {
      stopped = true;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [completed, expired, onRechargeChanged, session?.sessionNo]);

  async function handleManualRefresh() {
    setRefreshingStatus(true);
    try {
      if (session?.sessionNo) {
        const response = await fetchWithTimeout(`/api/payments/status/${encodeURIComponent(session.sessionNo)}`, { cache: "no-store" });
        const payload = await response.json().catch(() => null) as PaymentStatus | null;
        if (response.ok && payload?.status) {
          setSessionStatus(payload.status);
        }
      }
      await onRechargeChanged();
    } catch {
      // Ignore transient poll errors; background timer continues.
    } finally {
      setRefreshingStatus(false);
    }
  }

  function handleCopyNo() {
    if (onCopyRechargeNo) {
      onCopyRechargeNo();
    } else {
      void copyWithFeedback(recharge.rechargeNo, "已复制充值单号");
    }
  }

  const qrAndActionsBlock = completed ? (
    <div className="w-full rounded-2xl border border-emerald-200/90 bg-emerald-50/75 p-5 text-left text-sm text-emerald-900 backdrop-blur-md">
      <div className="flex items-center gap-2 text-base font-bold text-emerald-800">
        <CheckCircle2 className="h-5 w-5 text-emerald-600" />
        充值成功，余额已自动到账
      </div>
      <div className="mt-1.5 text-xs leading-6 text-emerald-800/90">
        人民币余额入账由统一支付完成流程处理，您现在可以返回商城下单或继续支付原订单。
      </div>
      {returnTo && onReturnToOrder ? (
        <div className="mt-4">
          <Button
            type="button"
            data-testid="recharge-success-return-order"
            onClick={onReturnToOrder}
            className="w-full rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-sm hover:from-orange-600 hover:to-orange-700 sm:w-auto"
          >
            返回继续支付原订单
          </Button>
        </div>
      ) : null}
    </div>
  ) : expired ? (
    <div className="w-full text-left">
      <ExpiredRechargeNotice rechargeNo={recharge.rechargeNo} />
    </div>
  ) : loading ? (
    <div className="flex min-h-[240px] flex-col items-center justify-center gap-3 text-sm text-slate-500">
      <Loader2 className="h-6 w-6 animate-spin text-orange-500" />
      <span>正在拉起安全收银通道，请稍候...</span>
    </div>
  ) : error ? (
    <div className="w-full rounded-2xl border border-red-200/90 bg-red-50/80 p-4 text-left text-sm leading-6 text-red-700 backdrop-blur-md">
      {error}。请返回充值记录确认状态后再重试，勿重复创建或付款。
    </div>
  ) : session ? (
    <div className="flex w-full flex-col items-center gap-4">
      {providerPaid ? (
        <div className="w-full rounded-2xl border border-amber-200/90 bg-amber-50/85 px-4 py-3 text-left text-xs leading-5 text-amber-900">
          支付渠道已确认付款，正在完成余额入账，请勿重复付款。
        </div>
      ) : null}
      {session.qrCodeValue ? (
        <LocalPaymentQr
          value={session.qrCodeValue}
          channelCode={recharge.channelCode}
          clientDevice={session.clientDevice}
        />
      ) : null}
      {session.paymentUrl ? (
        <Button asChild className="w-full max-w-[320px] rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-sm hover:from-orange-600 hover:to-orange-700">
          <a href={session.paymentUrl} target="_blank" rel="noreferrer">
            打开付款页面
            <ExternalLink className="ml-2 h-4 w-4" />
          </a>
        </Button>
      ) : null}
      {!providerPaid && session.submitForm ? (
        <Button
          type="button"
          className="w-full max-w-[320px] rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-sm hover:from-orange-600 hover:to-orange-700"
          onClick={() => submitPaymentForm(session.submitForm)}
        >
          打开付款页面
          <ExternalLink className="ml-2 h-4 w-4" />
        </Button>
      ) : null}
      {session.deepLinkUrl ? (
        <Button asChild className="w-full max-w-[320px] rounded-xl bg-white/80 backdrop-blur-sm" variant="outline">
          <a href={session.deepLinkUrl}>
            {recharge.channelCode === "wechat"
              ? "打开微信支付"
              : recharge.channelCode === "alipay" || recharge.channelCode === "alipay_invoice"
                ? "打开支付宝支付"
                : "在支付客户端中打开"}
            <ExternalLink className="ml-2 h-4 w-4" />
          </a>
        </Button>
      ) : null}
      {!session.qrCodeValue && !session.paymentUrl && !session.deepLinkUrl && !session.submitForm ? (
        <div className="w-full rounded-2xl border border-amber-200/90 bg-amber-50/85 p-3.5 text-left text-sm text-amber-800">
          渠道未返回可展示的付款入口，请勿付款并联系客服。
        </div>
      ) : null}
    </div>
  ) : null;

  const statusText = completed ? "充值成功" : expired ? "已过期" : getStatusText(sessionStatus || session?.status || recharge.status);

  return (
    <div className="mx-auto w-full max-w-[1040px]">
      {/* 统一液态玻璃外壳：桌面端 lg+ 为方案 C（左右融合双拼步进工作台），移动端 <lg 为方案 B（居中电子票据） */}
      <div className="overflow-hidden rounded-[28px] border border-white/80 bg-white/60 shadow-[0_24px_60px_-24px_rgba(133,82,43,0.24)] ring-1 ring-inset ring-white/75 backdrop-blur-2xl lg:grid lg:min-h-[calc(100dvh-118px)] lg:grid-cols-[minmax(0,1.32fr)_minmax(310px,0.92fr)]">
        {/* 移动端方案 B 顶部渠道渐变微光头带 */}
        <div className={cn("flex items-center justify-between gap-3 border-b border-orange-100/70 bg-gradient-to-r px-5 py-4 lg:hidden", visual.mobileHeadBg)}>
          <div className="flex items-center gap-2.5">
            <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold text-white shadow-xs", visual.iconBg)}>
              {visual.short}
            </div>
            <div>
              <div className="text-[15px] font-bold text-slate-900">{visual.label}</div>
              <div className="text-[11px] text-slate-500">账户余额充值 · 自动回调入账</div>
            </div>
          </div>
          {!completed && !expired ? (
            <div className="inline-flex items-center gap-1.5 rounded-full border border-orange-200/80 bg-white/80 px-2.5 py-1 text-xs font-bold tabular-nums text-[#c2410c] shadow-xs backdrop-blur-md">
              <span className="h-2 w-2 animate-pulse rounded-full bg-orange-500" />
              <PaymentRemainingText expiresAt={effectiveExpiresAt} />
            </div>
          ) : (
            <Badge variant="outline" className="bg-white/80 text-xs">{statusText}</Badge>
          )}
        </div>

        {/* 左栏（桌面端方案 C 主扫码工作台 / 移动端方案 B 金额与二维码主体） */}
        <div className="flex flex-col justify-between gap-5 bg-white/55 px-5 py-6 backdrop-blur-xl sm:px-7 lg:bg-white/65 lg:px-8 lg:py-7">
          {/* 桌面端方案 C 顶部三步进度条 + 返回按钮 */}
          <div className="hidden items-center justify-between gap-3 lg:flex">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-400">
              <span className="inline-flex items-center gap-1.5 text-slate-600">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100 text-[11px] font-bold text-emerald-700">
                  <Check className="h-3 w-3" />
                </span>
                创建充值
              </span>
              <span className="h-px w-6 bg-orange-200/80" />
              <span className={cn("inline-flex items-center gap-1.5", completed ? "text-slate-600" : "text-slate-900")}>
                <span className={cn("flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold", completed ? "bg-emerald-100 text-emerald-700" : "bg-orange-500 text-white shadow-xs")}>
                  {completed ? <Check className="h-3 w-3" /> : "2"}
                </span>
                扫码付款
              </span>
              <span className="h-px w-6 bg-orange-200/80" />
              <span className={cn("inline-flex items-center gap-1.5", completed ? "text-emerald-700" : "text-slate-400")}>
                <span className={cn("flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold", completed ? "bg-emerald-500 text-white" : "bg-slate-200/80 text-slate-500")}>
                  3
                </span>
                自动到账
              </span>
            </div>
            <div className="flex items-center gap-2">
              {returnTo && onReturnToOrder ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={onReturnToOrder}
                  className="h-8 rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 px-3 text-xs text-white shadow-xs"
                >
                  返回原订单
                </Button>
              ) : null}
              <Button variant="outline" size="sm" className="h-8 rounded-xl border-white/80 bg-white/75 px-3 text-xs backdrop-blur-sm hover:bg-white" asChild>
                <Link href={lh("/products/account-recharge")}>
                  <ArrowLeft className="mr-1 h-3.5 w-3.5" />
                  返回
                </Link>
              </Button>
            </div>
          </div>

          {/* 移动端方案 B 居中金额焦点头 */}
          <div data-no-currency-convert="true" className="flex flex-col items-center text-center lg:hidden">
            <span className="text-xs text-slate-500">{`预计扫码实付（充值入账 ¥${principalText}）`}</span>
            <div className="mt-1 text-3xl font-black tracking-tight tabular-nums text-slate-900">
              {`¥${estimatedCustomerTotal}`}
            </div>
            <div className="mt-1.5 rounded-full border border-orange-100/90 bg-white/75 px-3 py-0.5 text-[11px] text-slate-500">
              {`含渠道手续费 ${visual.feePct} · 实际以扫码页为准`}
            </div>
          </div>

          {/* 居中扫码核心舞台 */}
          <div className="flex flex-col items-center text-center">
            <div className={cn("mb-4 hidden items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-bold shadow-xs lg:inline-flex", visual.badgeClass)}>
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{visual.label} · 请扫码完成付款</span>
            </div>

            {qrAndActionsBlock}

            {!completed && !expired && session ? (
              <p className="mt-3 max-w-sm text-xs leading-5 text-slate-500">
                支付结果以服务端实时回调为准；扫码完成后静候数秒即可自动入账，切勿重复付款。
              </p>
            ) : null}
          </div>

          {/* 桌面端方案 C 底部快捷按钮 */}
          {!completed && !expired ? (
            <div className="hidden items-center justify-center gap-2.5 pt-1 lg:flex">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={refreshingStatus}
                onClick={() => void handleManualRefresh()}
                className="rounded-xl border-orange-200/80 bg-orange-50/75 text-xs font-semibold text-[#c2410c] hover:bg-orange-100/80"
              >
                {refreshingStatus ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1.5 h-3.5 w-3.5" />}
                刷新到账状态
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={openPublicSupport}
                className="rounded-xl border-white/80 bg-white/75 text-xs text-slate-600 hover:bg-white"
              >
                <Headphones className="mr-1.5 h-3.5 w-3.5" />
                支付遇到问题？
              </Button>
            </div>
          ) : null}
        </div>

        {/* 移动端方案 B 电子票据虚线裁切线与左右半圆凹口 */}
        <div className="relative flex h-6 items-center bg-white/55 lg:hidden">
          <span className="h-px w-full border-t border-dashed border-orange-200/90" />
          <span className="absolute -left-3 h-6 w-6 rounded-full border border-white/80 bg-[#f6f1ea]" />
          <span className="absolute -right-3 h-6 w-6 rounded-full border border-white/80 bg-[#f6f1ea]" />
        </div>

        {/* 右栏（桌面端方案 C 暖米金液态玻璃凭证侧栏 / 移动端方案 B 票据底部明细） */}
        <div className="flex flex-col justify-between gap-5 bg-gradient-to-br from-[#fff9f2]/82 via-[#fceddc]/72 to-[#f6e3cc]/68 px-5 pb-6 pt-3 backdrop-blur-2xl sm:px-7 lg:border-l lg:border-white/75 lg:px-6 lg:py-7">
          <div className="space-y-4">
            {/* 桌面端方案 C 突出本金与预计实付 */}
            <div data-no-currency-convert="true" className="hidden lg:block">
              <div className="text-[11px] font-bold tracking-wider text-[#9a3412]">充值凭证摘要</div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-3xl font-black tracking-tight tabular-nums text-slate-900">
                  {`¥${principalText}`}
                </span>
                <span className="text-xs font-semibold text-slate-500">预计到账本金</span>
              </div>
              <div className="mt-1.5 text-xs text-[#9a3412]/90">
                预计扫码实付 <strong className="font-bold tabular-nums">{`¥${estimatedCustomerTotal}`}</strong>
                {`（含渠道费率 ${visual.feePct}）`}
              </div>
            </div>

            {/* 桌面端方案 C 独立磨砂倒计时卡 */}
            {!completed && !expired ? (
              <div className="hidden items-center justify-between rounded-2xl border border-white/90 bg-white/70 px-4 py-3 shadow-xs backdrop-blur-md lg:flex">
                <div>
                  <div className="text-xs font-medium text-slate-500">支付剩余时间</div>
                  <div className="mt-0.5 text-[11px] text-slate-400">超时将自动关闭</div>
                </div>
                <div className="text-xl font-black tabular-nums tracking-tight text-[#c2410c]">
                  <PaymentRemainingText expiresAt={effectiveExpiresAt} />
                </div>
              </div>
            ) : null}

            {/* 统一单号与状态明细磨砂卡片 */}
            <div data-no-currency-convert="true" className="space-y-3 rounded-2xl border border-white/85 bg-white/65 p-4 text-xs shadow-xs backdrop-blur-md sm:text-sm">
              <Info label="充值单号" value={recharge.rechargeNo} copyable onCopy={handleCopyNo} />
              <Info label="支付渠道" value={visual.label} />
              <Info label="申请入账" value={`¥${principalText} CNY`} />
              <Info label="最终入账" value={recharge.creditedCnyAmount ? `¥${Number(recharge.creditedCnyAmount).toFixed(2)} CNY` : "—"} />
              <Info label="支付截止" value={formatDate(effectiveExpiresAt)} />
              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="shrink-0 text-muted-foreground">订单状态</span>
                <Badge
                  variant="outline"
                  className={cn(
                    "border text-xs font-semibold",
                    completed
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : expired
                        ? "border-slate-200 bg-slate-100 text-slate-600"
                        : "border-amber-200 bg-amber-50 text-amber-800"
                  )}
                >
                  {completed ? "充值成功" : expired ? "已过期" : rechargeStatusLabel(recharge.status)}
                </Badge>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <div className="rounded-xl border border-rose-200/80 bg-rose-50/75 px-3 py-2 text-[11.5px] leading-5 text-rose-800">
              <div className="flex items-start justify-between gap-2">
                <span className="font-semibold">
                  如有未到账或售后问题请直接联系本站客服，切勿点击账单「对订单有疑问」发起通道投诉。
                </span>
                <button
                  type="button"
                  onClick={() => setSafetyNoticeOpen(true)}
                  className="shrink-0 font-bold text-rose-700 underline underline-offset-2 hover:text-rose-900"
                >
                  查看提示
                </button>
              </div>
            </div>
            <div className="space-y-1 text-[11.5px] leading-5 text-slate-600">
              <div>• 渠道手续费不计入余额本金，实际付款金额以扫码页显示为准。</div>
              <div>• 如已扣款超过 1 分钟未到账，请凭充值单号联系在线客服。</div>
            </div>

            {/* 移动端方案 B 底部双操作按钮 */}
            <div className="flex flex-wrap items-center gap-2 pt-1 lg:hidden">
              <Button variant="outline" size="sm" className="flex-1 rounded-xl border-white/85 bg-white/80 text-xs" asChild>
                <Link href={lh("/products/account-recharge")}>返回账户充值</Link>
              </Button>
              {!completed && !expired ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={refreshingStatus}
                  onClick={() => void handleManualRefresh()}
                  className="flex-1 rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-xs text-white shadow-xs"
                >
                  {refreshingStatus ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                  我已支付，刷新状态
                </Button>
              ) : null}
              {returnTo && onReturnToOrder ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={onReturnToOrder}
                  className="w-full rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-xs text-white"
                >
                  返回继续支付原订单
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      </div>
      <FiatPaymentSafetyNoticeModal
        open={safetyNoticeOpen && shouldShowSafetyNotice}
        onAcknowledge={() => {
          setSafetyNoticeAckNo(recharge.rechargeNo);
          setSafetyNoticeOpen(false);
        }}
        amountDisplay={`¥${estimatedCustomerTotal}`}
        referenceNo={recharge.rechargeNo}
        channelLabel={visual.label}
      />
    </div>
  );
}

export function LocalPaymentQr({
  value,
  channelCode,
  clientDevice,
}: {
  value: string;
  channelCode?: string | null;
  clientDevice?: "pc" | "mobile" | "wechat" | "alipay";
}) {
  const mobileContext = clientDevice !== undefined && clientDevice !== "pc";
  const openAction = getQrPayloadOpenAction({ value, channelCode, clientDevice });
  const visual = getGatewayChannelVisual(channelCode);
  const isExternalMobileWechatQr =
    (channelCode === "wechat" || channelCode === "wechat_pay") &&
    mobileContext &&
    clientDevice !== "wechat" &&
    !openAction;
  const instruction = channelCode === "wechat" || channelCode === "wechat_pay"
    ? isExternalMobileWechatQr
      ? "请截图保存二维码，打开微信「扫一扫」从相册识别完成支付"
      : mobileContext
        ? "请使用微信打开支付"
        : "请使用微信「扫一扫」完成支付"
    : channelCode === "alipay" || channelCode === "alipay_invoice"
      ? mobileContext
        ? "请使用支付宝打开支付"
        : "请使用支付宝「扫一扫」完成支付"
      : "请使用对应的支付应用扫码";

  return (
    <div className="w-full min-w-0 text-center">
      {openAction ? (
        <Button asChild className="mb-4 min-h-11 w-full max-w-[300px] rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-sm hover:from-orange-600 hover:to-orange-700">
          <a href={openAction.href}>{openAction.label}<ExternalLink className="ml-2 h-4 w-4" /></a>
        </Button>
      ) : null}
      <div
        className="relative mx-auto inline-flex max-w-full rounded-[22px] border border-white/90 bg-white/95 p-3.5 shadow-[0_14px_34px_-16px_rgba(28,25,23,0.18)] ring-1 ring-orange-100/80"
        data-local-payment-qr="true"
      >
        <span className={cn("pointer-events-none absolute -left-0.5 -top-0.5 h-4 w-4 rounded-tl-[10px] border-l-[3px] border-t-[3px]", visual.accentBorder)} />
        <span className={cn("pointer-events-none absolute -right-0.5 -top-0.5 h-4 w-4 rounded-tr-[10px] border-r-[3px] border-t-[3px]", visual.accentBorder)} />
        <span className={cn("pointer-events-none absolute -bottom-0.5 -left-0.5 h-4 w-4 rounded-bl-[10px] border-b-[3px] border-l-[3px]", visual.accentBorder)} />
        <span className={cn("pointer-events-none absolute -bottom-0.5 -right-0.5 h-4 w-4 rounded-br-[10px] border-b-[3px] border-r-[3px]", visual.accentBorder)} />
        <QRCodeSVG
          value={value}
          size={212}
          level="L"
          marginSize={2}
          title="支付二维码"
          className="h-auto max-w-full rounded-lg"
        />
      </div>
      <p className="mt-3 text-xs font-semibold text-slate-700">{instruction}</p>
      {isExternalMobileWechatQr && /^https:\/\//i.test(value) ? (
        <div className="mx-auto mt-3 max-w-[320px] space-y-1.5">
          <Button
            type="button"
            variant="outline"
            className="min-h-10 w-full rounded-xl bg-white/85"
            onClick={() =>
              void copyWithFeedback(
                value,
                "已复制支付链接，请粘贴到微信聊天中点击打开完成支付"
              )
            }
          >
            <Copy className="mr-2 h-4 w-4" />
            复制支付链接（粘贴到微信打开）
          </Button>
          <p className="text-[11px] text-muted-foreground">
            微信支付链接需在微信客户端内打开，复制后发到「文件传输助手」点击即可直接拉起支付。
          </p>
        </div>
      ) : null}
      {openAction ? <p className="mt-1.5 text-xs text-muted-foreground">{openAction.fallbackText}</p> : null}
    </div>
  );
}

export function ExpiredRechargeNotice({ rechargeNo }: { rechargeNo: string }) {
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
      <div className="font-semibold">已过期 · 订单已自动关闭</div>
      <p className="mt-1">充值订单已超时关闭，请勿继续转账。如您已完成付款但会话已过期，请携带充值单号联系在线客服或提交工单处理。</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <code className="rounded bg-white px-2 py-1 text-xs">{rechargeNo}</code>
        <Button type="button" size="sm" variant="outline" onClick={() => void copyWithFeedback(rechargeNo)}>复制单号</Button>
        <Button type="button" size="sm" onClick={openPublicSupport}>联系在线客服</Button>
        <Button asChild size="sm" variant="outline">
          <Link href="/tickets">提交工单</Link>
        </Button>
      </div>
    </div>
  );
}


export function Bep20PaymentNoticeCard({ isTrc20 = false }: { isTrc20?: boolean }) {
  return (
    <Card className="lg:col-span-2">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">链上支付须知</CardTitle>
      </CardHeader>
      <CardContent>
        <ol className="list-decimal space-y-2 pl-5 text-sm leading-6 text-muted-foreground">
          <li>
            {isTrc20
              ? "仅支持 USDT 通过 TRON Network（TRC20）转账。"
              : "仅支持 USDT 通过 BNB Smart Chain（BEP20）转账。"}
          </li>
          <li>请保证收款地址实际到账金额与页面应付金额完全一致。</li>
          <li>交易所或钱包可能收取提现费、网络费，相关手续费需由付款方另行承担，不能从应付金额中扣除。</li>
          <li>订单创建时会锁定本单应付 USDT 和付款期限，请在有效期内完成转账。</li>
          <li>
            {isTrc20
              ? "TRC20 转账上链确认后系统将自动识别并秒级发卡，无需手动填写 TxHash。"
              : "超额到账部分将在核验后按订单规则转换为站内余额。"}
          </li>
          <li>订单过期后请勿继续转账；如已转账或遇到异常，请联系在线客服并提供订单号和 TxHash。</li>
          <li>
            {isTrc20
              ? "请勿通过 BEP20、ERC20、opBNB 或其他网络付款。"
              : "请勿通过 ERC20、TRC20、opBNB 或其他网络付款。"}
          </li>
        </ol>
      </CardContent>
    </Card>
  );
}

export function Info({
  label,
  value,
  strong,
  copyable,
  onCopy,
}: {
  label: string;
  value: ReactNode;
  strong?: boolean;
  copyable?: boolean;
  onCopy?: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      {copyable ? (
        <button type="button" onClick={onCopy} className="inline-flex min-w-0 items-center gap-1 truncate font-mono font-medium text-foreground">
          <span className="truncate">{value}</span>
          <Copy className="h-3.5 w-3.5 shrink-0" />
        </button>
      ) : (
        <span className={cn("min-w-0 truncate text-right", strong && "font-semibold text-primary")}>{value}</span>
      )}
    </div>
  );
}
