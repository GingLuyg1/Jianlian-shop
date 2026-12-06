import {
  calculateSiteFeeBreakdown,
  estimateExternalBuyerFee,
  expectedExternalCashierFeeRateForChannel,
  EXTERNAL_CASHIER_FEE_RATE,
} from "@/lib/payments/online-payment-policy.mjs";

// Informational only: this never supplies amounts to a create request or RPC.
export default function ExternalCashierFeeSummary({
  principal,
  provider,
  currency,
  siteFeeRate = 0,
  channelCode,
}: {
  principal: number | string;
  provider?: string;
  currency?: string;
  siteFeeRate?: number;
  channelCode?: string;
}) {
  if (currency !== "CNY" || !["snpay", "liuhaoyi"].includes(provider ?? "")) return null;
  const externalFeeRate = channelCode
    ? expectedExternalCashierFeeRateForChannel(channelCode)
    : EXTERNAL_CASHIER_FEE_RATE;
  const externalFeePercent = Number((externalFeeRate * 100).toFixed(2));
  const estimate = estimateExternalBuyerFee(principal, siteFeeRate, externalFeeRate);
  if (!estimate) return null;
  const siteBreakdown = siteFeeRate > 0 ? calculateSiteFeeBreakdown(principal, siteFeeRate) : null;
  const siteFeeText = siteBreakdown ? `¥${siteBreakdown.siteFee}` : "¥0.00";
  return <div className="mt-2 text-xs leading-5 text-amber-800" data-external-cashier-fee>
    <div>本站本金/商品金额：¥{estimate.principal}；本站手续费：{siteFeeText}</div>
    <div>支付平台买家手续费约 {externalFeePercent}%：约 ¥{estimate.buyerFeeEstimate}；收银台付款总额约 ¥{estimate.cashierTotalEstimate}</div>
    <div>实际付款金额以支付页面为准。额外费用不增加充值本金、到账金额或商品金额；上游结算成本不是本站手续费。</div>
  </div>;
}
