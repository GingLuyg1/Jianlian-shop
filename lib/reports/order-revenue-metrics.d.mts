export declare const EFFECTIVE_PAID_PAYMENT_STATUSES: readonly ["paid", "partially_refunded"];
export type EffectivePaidPaymentStatus = (typeof EFFECTIVE_PAID_PAYMENT_STATUSES)[number];

export declare const CLOSED_ORDER_STATUSES: readonly ["cancelled", "expired", "failed", "refunded"];
export type ClosedOrderStatus = (typeof CLOSED_ORDER_STATUSES)[number];

export declare const PAID_ORDER_LIFECYCLE_STATUSES: readonly [
  "paid",
  "processing",
  "delivered",
  "completed",
];

export declare const POSTGREST_CLOSED_ORDER_STATUS_LIST: string;

export interface OrderRevenueLike {
  status?: string | null;
  payment_status?: string | null;
  total_amount?: number | string | null;
  refunded_amount?: number | string | null;
}

export declare function isClosedOrderStatus(status: string | null | undefined): boolean;

export declare function getEffectiveOrderRefundedAmount(
  order: OrderRevenueLike,
  approvedRefundAmount?: number | string | null
): number;

export declare function isEffectivePaidOrder(
  order: OrderRevenueLike,
  approvedRefundAmount?: number | string | null
): boolean;

export declare function getEffectiveOrderNetAmount(
  order: OrderRevenueLike,
  approvedRefundAmount?: number | string | null
): number;

export declare function summarizeSucceededRefundsByOrder(
  refunds: ReadonlyArray<{
    order_id?: string | null;
    status?: string | null;
    approved_amount?: number | string | null;
    requested_amount?: number | string | null;
  }>
): Map<string, number>;
