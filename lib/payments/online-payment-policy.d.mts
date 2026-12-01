export const ONLINE_CNY_MINIMUM: 0.01;
export const ONLINE_CNY_MAXIMUM: 500;
export const ONLINE_CNY_SPLIT_HINT_THRESHOLD: 500;
export const ALIPAY_INVOICE_SITE_FEE_RATE: 0.05;
export const EXTERNAL_CASHIER_FEE_RATE: 0.03;
export const ONLINE_PAYMENT_LIMIT_MESSAGE: string;
export function isOnlineFiatChannel(channelOrMethod: unknown): boolean;
export function expectedSiteFeeRateForChannel(channelOrMethod: unknown): number;
export function calculateSiteFeeBreakdown(principal: unknown, siteFeeRate?: number): {
  principal: string;
  siteFee: string;
  apiPayable: string;
  principalCents: bigint;
  siteFeeCents: bigint;
  apiPayableCents: bigint;
} | null;
export function isOnlineCnyOverLimit(value: unknown): boolean;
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
} | null;
