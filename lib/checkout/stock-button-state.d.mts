export type CheckoutPurchaseAvailabilityState =
  | "loading"
  | "unavailable"
  | "inactive"
  | "sku_unavailable"
  | "out_of_stock"
  | "purchasable";

export type CheckoutPurchaseAvailability = {
  state: CheckoutPurchaseAvailabilityState;
  isPurchasable: boolean;
  buttonLabel: string;
  buttonDisabled: boolean;
};

export function resolveCheckoutPurchaseAvailability(input?: {
  productLoading?: boolean;
  product?: unknown;
  productRow?: { status?: string | null; has_skus?: boolean | null } | null;
  hasSku?: boolean;
  skuCount?: number;
  selectedSku?: { status?: string | null; stock?: number | null } | null;
  isPreorderItem?: boolean;
  effectiveStock?: number;
  skuError?: string | null;
}): CheckoutPurchaseAvailability;

export type CheckoutFeeSummary = {
  principal: string;
  siteFeeRate: number;
  externalFeeRate: number;
  effectiveFeeRate: number;
  effectiveFeePercentLabel: string;
  breakdownLabel: string;
  totalFeePercent: number;
  totalFeeEstimate: string;
  cashierTotalEstimate: string;
};

export function resolveCheckoutFeeSummary(input?: {
  paymentMethod?: string | null;
  principal?: number | string | null;
}): CheckoutFeeSummary | null;
