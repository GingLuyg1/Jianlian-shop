export type CombinedOrderStatusTone = "neutral" | "info" | "success" | "warning" | "danger";

export type CombinedOrderStatusBadge = {
  label: string;
  tone: CombinedOrderStatusTone;
};

export function getCombinedOrderStatusBadge(
  orderStatusRaw: string | null | undefined,
  paymentStatusRaw: string | null | undefined,
  refundStatusRaw?: string | null | undefined,
  refundedAmountRaw?: number | string | null | undefined
): CombinedOrderStatusBadge;

export function mapCombinedStatusFilterToParams(combinedValue: string): {
  status: string;
  paymentStatus: string;
};

export function deriveCombinedStatusFilterValue(
  status: string | null | undefined,
  paymentStatus: string | null | undefined
): string;
