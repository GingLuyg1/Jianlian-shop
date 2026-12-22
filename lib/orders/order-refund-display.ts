import { computeOrderRefundSummary as computeOrderRefundSummaryCore } from "./order-refund-display.mjs";

export type OrderRefundState = "none" | "partial" | "full";

export type OrderRefundSummary = {
  totalAmount: number;
  addonAmount: number;
  productCap: number;
  refundedAmount: number;
  netAmount: number;
  remainingRefundable: number;
  processingAmount: number;
  processingCount: number;
  currency: string;
  refundState: OrderRefundState;
  hasRefund: boolean;
  listRefundTag: string | null;
};

export function computeOrderRefundSummary(
  order: {
    total_amount?: number | string | null;
    addon_amount?: number | string | null;
    refunded_amount?: number | string | null;
    refund_status?: string | null;
    payment_status?: string | null;
    status?: string | null;
    currency?: string | null;
  } | null | undefined,
  refundRecords?: Array<Record<string, unknown>> | null
): OrderRefundSummary {
  return computeOrderRefundSummaryCore(order, refundRecords) as OrderRefundSummary;
}
