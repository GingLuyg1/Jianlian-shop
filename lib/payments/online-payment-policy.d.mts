export const ONLINE_CNY_MINIMUM: 0.01;
export const ONLINE_CNY_MAXIMUM: 1000;
export const ONLINE_CNY_ADMIN_OVERRIDE_MAXIMUM: 2000;
export const ONLINE_CNY_SPLIT_HINT_THRESHOLD: 1000;
export const ALIPAY_INVOICE_SITE_FEE_RATE: 0.05;
export const WECHAT_SITE_FEE_RATE: 0.015;
export const EXTERNAL_CASHIER_FEE_RATE: 0.03;
export const ONLINE_PAYMENT_LIMIT_MESSAGE: string;
export function formatOnlinePaymentLimitMessage(
  limitCny?: number,
  options?: { isNewAccountRestricted?: boolean; tierLabel?: string | null }
): string;
export function isOnlineFiatChannel(channelOrMethod: unknown): boolean;
export function expectedSiteFeeRateForChannel(channelOrMethod: unknown): number;
export function expectedExternalCashierFeeRateForChannel(channelOrMethod: unknown): number;
export function calculateEffectiveFeeRate(
  siteFeeRate?: number,
  externalFeeRate?: number
): {
  effectiveFeeRate: number;
  effectiveFeePercent: number;
  effectiveFeePercentLabel: string;
};
export function maxApiPayableForChannel(channelOrMethod: unknown, limitCny?: number): number;
export function calculateSiteFeeBreakdown(principal: unknown, siteFeeRate?: number): {
  principal: string;
  siteFee: string;
  apiPayable: string;
  principalCents: bigint;
  siteFeeCents: bigint;
  apiPayableCents: bigint;
} | null;
export function isOnlineCnyOverLimit(value: unknown, limitCny?: number): boolean;
export function isOnlineCnyGrossOverLimit(principal: unknown, siteFeeRate?: number, externalFeeRate?: number): boolean;
export function isStrictPositiveCny(value: unknown): boolean;
export function onlineOrderPrincipal(price: string | number, quantity: number): string | null;
export function estimateExternalBuyerFee(value: unknown, siteFeeRate?: number, externalFeeRate?: number): {
  principal: string;
  buyerFeeEstimate: string;
  totalFeeEstimate: string;
  cashierTotalEstimate: string;
  apiPayable: string;
  creditPrincipal: string;
  siteFee: string;
  effectiveFeeRate: number;
  effectiveFeePercentLabel: string;
} | null;
