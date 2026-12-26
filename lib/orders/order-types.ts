import type { OrderStatus, PaymentStatus } from "./order-status";
import type { OrderAddonRecord } from "@/lib/addons/value-added-service";
import type { WhiteLabelReceiptSplitFulfillment } from "@/lib/orders/white-label-receipt";

export type { OrderAddonRecord };

export type Bep20PaymentState =
  | "not_applicable"
  | "continue_active_payment"
  | "renew_payment_session"
  | "confirming"
  | "manual_review_pending"
  | "payment_failed"
  | "underpaid"
  | "view_status"
  | "rejected"
  | "paid"
  | "closed";

export type OrderItemRecord = {
  id: string;
  order_id: string;
  product_id: string | null;
  sku_id?: string | null;
  sku_code?: string | null;
  sku_title?: string | null;
  option_snapshot?: Array<Record<string, unknown>> | Record<string, unknown> | null;
  product_name: string;
  product_slug: string | null;
  product_image_url: string | null;
  category_name: string | null;
  unit_price: number;
  quantity: number;
  line_total: number;
  currency?: string | null;
  delivery_type: string | null;
  delivery_status?: string | null;
  delivered_quantity?: number | null;
  delivery_failure_reason?: string | null;
  delivery_started_at?: string | null;
  delivery_completed_at?: string | null;
  product_snapshot: Record<string, unknown> | null;
  created_at: string;
};

export type OrderLogRecord = {
  id: string;
  order_id: string;
  from_status: string | null;
  to_status: string;
  operator_id: string | null;
  operator_type: string | null;
  note: string | null;
  created_at: string;
};

export type OrderDeliveryRecord = {
  id: string;
  order_id: string;
  order_item_id: string | null;
  product_id?: string | null;
  sku_id?: string | null;
  inventory_id?: string | null;
  delivery_type: string | null;
  delivery_content: string | null;
  delivery_status: string;
  delivered_at: string | null;
  viewed_at?: string | null;
  failure_reason?: string | null;
  delivery_note?: string | null;
  created_at: string;
  updated_at: string;
};

export type Bep20UnderpaymentWalletCreditSummary = {
  disposition: "wallet_credit";
  received_usdt: string;
  expected_usdt: string;
  shortfall_usdt: string;
  exchange_rate: string;
  credited_cny: string;
  processed_at: string;
  transaction_no: string | null;
  tx_hash_summary: string | null;
};

export type OrderRecord = {
  id: string;
  order_no: string;
  user_id: string;
  status: OrderStatus;
  payment_status: PaymentStatus;
  payment_method: string | null;
  subtotal: number;
  addon_amount?: number;
  discount_amount: number;
  coupon_code?: string | null;
  original_total_amount?: number | null;
  total_amount: number;
  paid_amount?: number | null;
  refund_status?: string | null;
  refunded_amount?: number | null;
  currency: string;
  customer_email: string | null;
  contact_email?: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  shipping_address: Record<string, unknown> | null;
  customer_note: string | null;
  user_note?: string | null;
  admin_note: string | null;
  delivery_type: string | null;
  fulfillment_status?: string | null;
  paid_at: string | null;
  processed_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
  order_items?: OrderItemRecord[];
  order_addons?: OrderAddonRecord[];
  order_status_logs?: OrderLogRecord[];
  order_deliveries?: OrderDeliveryRecord[];
  receipt_split_fulfillment?: WhiteLabelReceiptSplitFulfillment | null;
  bep20_payment_state?: Bep20PaymentState;
  bep20_underpayment_wallet_credit?: Bep20UnderpaymentWalletCreditSummary | null;
};

export type OrderListResult = {
  orders: OrderRecord[];
  count: number;
  scopeCounts?: {
    mall: number;
    otp: number;
  };
};

