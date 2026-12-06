import {
  estimateExternalBuyerFee,
  expectedExternalCashierFeeRateForChannel,
  expectedSiteFeeRateForChannel,
  EXTERNAL_CASHIER_FEE_RATE,
} from "@/lib/payments/online-payment-policy.mjs";

// Informational only: this never supplies amounts to a create request or RPC.
// Only surfaces the combined customer-facing fee rate/estimate without disclosing internal split.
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
  const totalFeePercent = Number(((resolvedSiteFeeRate + externalFeeRate) * 100).toFixed(2));
  const estimate = estimateExternalBuyerFee(principal, resolvedSiteFeeRate, externalFeeRate);
  if (!estimate) return null;
  return <div className="mt-2 text-xs leading-5 text-amber-800" data-external-cashier-fee>
    <div>商品/充值本金：¥{estimate.principal}；预计手续费（约 {totalFeePercent}%）：约 ¥{estimate.totalFeeEstimate}</div>
    <div>收银台预计付款总额约 ¥{estimate.cashierTotalEstimate}；实际付款金额以支付页面为准。</div>
    <div>手续费不增加充值本金、到账金额或商品金额。</div>
  </div>;
}
