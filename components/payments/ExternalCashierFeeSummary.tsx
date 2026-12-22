import {
  estimateExternalBuyerFee,
  expectedExternalCashierFeeRateForChannel,
  expectedSiteFeeRateForChannel,
  EXTERNAL_CASHIER_FEE_RATE,
} from "@/lib/payments/online-payment-policy.mjs";

// Informational only: this never supplies amounts to a create request or RPC.
// Surfaces the exact compound customer-facing fee rate (and transparent split when both site & external fees apply).
export default function ExternalCashierFeeSummary({
  principal,
  provider,
  currency,
  siteFeeRate,
  channelCode,
}: {
  principal: number | string;
  provider?: string;
  currency?: string;
  siteFeeRate?: number;
  channelCode?: string;
}) {
  if (currency !== "CNY" || !["snpay", "liuhaoyi"].includes(provider ?? "")) return null;
  const resolvedSiteFeeRate =
    typeof siteFeeRate === "number" && Number.isFinite(siteFeeRate)
      ? siteFeeRate
      : channelCode
        ? expectedSiteFeeRateForChannel(channelCode)
        : 0;
  const externalFeeRate = channelCode
    ? expectedExternalCashierFeeRateForChannel(channelCode)
    : EXTERNAL_CASHIER_FEE_RATE;
  const estimate = estimateExternalBuyerFee(principal, resolvedSiteFeeRate, externalFeeRate);
  if (!estimate) return null;
  const siteFeePercentLabel = `${Number((resolvedSiteFeeRate * 100).toFixed(2))}%`;
  const externalFeePercentLabel = `${Number((externalFeeRate * 100).toFixed(2))}%`;
  const feeRateCopy =
    resolvedSiteFeeRate > 0 && externalFeeRate > 0
      ? `站内费 ${siteFeePercentLabel} + 收银台费 ${externalFeePercentLabel}，综合约 ${estimate.effectiveFeePercentLabel}`
      : `约 ${estimate.effectiveFeePercentLabel}`;
  return <div className="mt-2 text-xs leading-5 text-amber-800" data-external-cashier-fee>
    <div>商品/充值本金：¥{estimate.principal}；预计手续费（{feeRateCopy}）：约 ¥{estimate.totalFeeEstimate}</div>
    <div>收银台预计付款总额约 ¥{estimate.cashierTotalEstimate}；实际付款金额以支付页面为准。</div>
    <div>手续费不增加充值本金、到账金额或商品金额。</div>
  </div>;
}
