import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { businessTypeLabel, detailLabel, directionLabel, statusLabel, supplierErrorCodeLabel } from "@/lib/admin/display-labels";
import { getRefundReasonLabel, resolveRefundChannelDisplay } from "@/lib/refunds/refund-breakdown";

import { loadOrderEvidence } from "@/lib/legal/legal-service";
import { hasEsimLpaDelivery } from "@/lib/orders/esim-delivery";
import { sanitizeCustomerDeliveryText } from "@/lib/orders/sanitize-customer-delivery";

export type RelationGroupKey =
  | "order"
  | "items"
  | "payment_sessions"
  | "payments"
  | "chain_payment_sessions"
  | "coupons"
  | "refunds"
  | "supplier_fulfillment"
  | "balance"
  | "inventory"
  | "deliveries"
  | "notifications"
  | "agreements"
  | "evidence"
  | "audit";

export type BusinessRelationItem = {
  id: string;
  label: string;
  businessNo: string | null;
  summary: string;
  status: string | null;
  amount: string | null;
  createdAt: string | null;
  href: string | null;
};

export type BusinessRelationGroup = {
  key: RelationGroupKey;
  label: string;
  items: BusinessRelationItem[];
  error?: string;
};

export type BusinessTimelineEvent = {
  id: string;
  source: string;
  title: string;
  summary: string;
  status: string | null;
  occurredAt: string;
  href: string | null;
};

export type OrderRelationsPaymentMeta = {
  providerOrderNo: string | null;
  paymentSessionNo: string | null;
  provider: string | null;
};

export type OrderRelationRefundRecord = {
  id: string;
  refundNo: string;
  status: string;
  requestedAmount: number;
  approvedAmount: number | null;
  effectiveAmount: number;
  currency: string;
  refundMethod: string;
  channelKey: string;
  channelLabel: string;
  reasonCode: string;
  reasonLabel: string;
  reasonDetail: string | null;
  providerStatus: string | null;
  providerRefundId: string | null;
  reviewNote: string | null;
  userVisibleNote: string | null;
  createdAt: string | null;
  reviewedAt: string | null;
  completedAt: string | null;
  failedAt: string | null;
};

export type OrderRelationCouponRedemption = {
  id: string;
  couponId: string;
  couponCode: string;
  originalAmount: number;
  discountAmount: number;
  finalAmount: number;
  status: string;
  createdAt: string | null;
  releasedAt: string | null;
};

export type OrderRelationCouponMeta = {
  id: string;
  code: string;
  name: string;
  batchLabel: string | null;
  discountType: string;
  discountAmount: number;
  minOrderAmount: number;
  usedCount: number;
  maxUses: number;
  status: string;
  expiresAt: string | null;
};

export type OrderRelationCouponDiagnostic = {
  code: string;
  level: "warning" | "error";
  message: string;
};

export type OrderRelationCouponSummary = {
  hasCoupon: boolean;
  couponCode: string | null;
  originalTotalAmount: number | null;
  discountAmount: number;
  finalTotalAmount: number;
  redemptions: OrderRelationCouponRedemption[];
  coupon: OrderRelationCouponMeta | null;
  diagnostics: OrderRelationCouponDiagnostic[];
  manageHref: string | null;
};

export type OrderRelationEsimDelivery = {
  id: string;
  orderItemId: string | null;
  productName: string;
  content: string;
  deliveredAt: string | null;
  deliveryNote: string | null;
};

export type OrderRelationsPayload = {
  orderId: string;
  orderNo: string;
  paymentMeta?: OrderRelationsPaymentMeta;
  couponSummary?: OrderRelationCouponSummary;
  refundRecords?: OrderRelationRefundRecord[];
  esimDeliveries?: OrderRelationEsimDelivery[];
  groups: BusinessRelationGroup[];
  timeline: BusinessTimelineEvent[];
};

const RELATION_LABELS: Record<RelationGroupKey, string> = {
  order: "订单",
  items: "订单项",
  payment_sessions: "支付会话",
  payments: "成功支付记录",
  chain_payment_sessions: "链上支付会话",
  coupons: "优惠券核销",
  refunds: "退款申请",
  supplier_fulfillment: "供应商采购单",
  balance: "余额流水",
  inventory: "数字库存预留",
  deliveries: "交付记录",
  notifications: "站内通知",
  agreements: "协议确认",
  evidence: "订单证据",
  audit: "管理员审计记录",
};

function text(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function asArray<T = Record<string, unknown>>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function money(amount: unknown, currency: unknown = "CNY") {
  if (amount === null || typeof amount === "undefined") return null;
  const n = Number(amount);
  if (!Number.isFinite(n)) return null;
  return `${String(currency || "CNY") === "CNY" ? "¥" : String(currency || "")}${n.toFixed(2)}`;
}

function exactMoney(amount: unknown, currency: unknown) {
  if (amount === null || typeof amount === "undefined") return null;
  const value = String(amount).trim();
  if (!/^\d+(?:\.\d+)?$/.test(value)) return null;
  const code = String(currency ?? "").trim().toUpperCase();
  return code === "CNY" ? `¥${value}` : `${value}${code ? ` ${code}` : ""}`;
}

function isOptionalTableMissing(error: unknown): boolean {
  const err = error as { code?: unknown; message?: unknown } | null;
  const textVal = `${String(err?.code ?? "")} ${String(err?.message ?? "")}`;
  return /PGRST205|42P01|42703|PGRST204|schema cache|does not exist/i.test(textVal);
}

async function safeQuery<T>(
  fn: () => any,
  options: { ignoreSchemaMissing?: boolean } = {}
): Promise<{ rows: T[]; error?: string }> {
  try {
    const { data, error } = await fn();
    if (error) {
      if (options.ignoreSchemaMissing && isOptionalTableMissing(error)) {
        return { rows: [] };
      }
      return { rows: [], error: "读取失败" };
    }
    return { rows: data ? (Array.isArray(data) ? data : [data]) : [] };
  } catch {
    return { rows: [], error: "读取失败" };
  }
}

function toFiniteNumber(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeSupplierRelationStatus(status: unknown, retryable?: unknown): string | null {
  const raw = text(status);
  if (!raw) return null;
  const upper = raw.toUpperCase();
  if (upper === "PENDING") return "pending";
  if (upper === "PURCHASING") return "processing";
  if (upper === "RECONCILIATION") return "reviewing";
  if (upper === "FULFILLED") return "completed";
  if (upper === "UNCERTAIN") return "uncertain";
  if (upper === "NEEDS_INPUT") return "needs_input";
  if (upper === "FAILED" || upper === "FAILED_VALIDATION") {
    return retryable === true ? "retryable_failed" : "permanent_failed";
  }
  return raw;
}

export function buildOrderCouponSummary(input: {
  order: Record<string, unknown>;
  redemptionRows: Array<Record<string, unknown>>;
  couponRow?: Record<string, unknown> | null;
}): OrderRelationCouponSummary {
  const { order, redemptionRows, couponRow } = input;
  const orderCouponCode = text(order.coupon_code);
  const orderDiscountAmount = toFiniteNumber(order.discount_amount, 0);
  const orderTotalAmount = toFiniteNumber(order.total_amount, 0);
  const orderOriginalAmount =
    order.original_total_amount === null || order.original_total_amount === undefined
      ? null
      : toFiniteNumber(order.original_total_amount, orderTotalAmount);

  const redemptions: OrderRelationCouponRedemption[] = redemptionRows.map((row) => ({
    id: String(row.id ?? ""),
    couponId: String(row.coupon_id ?? ""),
    couponCode: text(row.coupon_code) ?? orderCouponCode ?? "",
    originalAmount: toFiniteNumber(row.original_amount, orderOriginalAmount ?? orderTotalAmount),
    discountAmount: toFiniteNumber(row.discount_amount, orderDiscountAmount),
    finalAmount: toFiniteNumber(row.final_amount, orderTotalAmount),
    status: text(row.status) ?? "applied",
    createdAt: text(row.created_at),
    releasedAt: text(row.released_at),
  }));

  const coupon: OrderRelationCouponMeta | null = couponRow
    ? {
        id: String(couponRow.id ?? ""),
        code: text(couponRow.code) ?? "",
        name: text(couponRow.name) ?? "优惠券",
        batchLabel: text(couponRow.batch_label),
        discountType: text(couponRow.discount_type) ?? "fixed",
        discountAmount: toFiniteNumber(couponRow.discount_amount, 0),
        minOrderAmount: toFiniteNumber(couponRow.min_order_amount, 0),
        usedCount: Math.max(0, Math.trunc(toFiniteNumber(couponRow.used_count, 0))),
        maxUses: Math.max(1, Math.trunc(toFiniteNumber(couponRow.max_uses, 1))),
        status: text(couponRow.status) ?? "active",
        expiresAt: text(couponRow.expires_at),
      }
    : null;

  const latestRedemption = redemptions[0] ?? null;
  const effectiveCode = orderCouponCode ?? latestRedemption?.couponCode ?? coupon?.code ?? null;
  const effectiveDiscount = orderDiscountAmount > 0 ? orderDiscountAmount : latestRedemption?.discountAmount ?? 0;
  const effectiveOriginal =
    orderOriginalAmount ??
    latestRedemption?.originalAmount ??
    (effectiveDiscount > 0 ? Number((orderTotalAmount + effectiveDiscount).toFixed(2)) : null);
  const hasCoupon = Boolean(effectiveCode || effectiveDiscount > 0 || redemptions.length > 0);

  const diagnostics: OrderRelationCouponDiagnostic[] = [];
  if (hasCoupon) {
    const paymentStatus = text(order.payment_status) ?? "unpaid";
    const orderStatus = text(order.status) ?? "pending_payment";
    const isOrderPaid =
      paymentStatus === "paid" ||
      paymentStatus === "partially_refunded" ||
      ["paid", "processing", "delivered", "completed"].includes(orderStatus);
    const hasAppliedRedemption = redemptions.some((item) => item.status === "applied");
    const hasReleasedRedemption = redemptions.some((item) => item.status === "released");

    if (isOrderPaid && !hasAppliedRedemption && hasReleasedRedemption) {
      diagnostics.push({
        code: "PAID_ORDER_COUPON_RELEASED",
        level: "error",
        message: "异常提醒：订单已支付但核销记录为已释放（可能因超时释放与支付回调并发导致优惠券额度退回，请人工核对）",
      });
    }

    if ((orderCouponCode || orderDiscountAmount > 0) && redemptions.length === 0) {
      diagnostics.push({
        code: "ORDER_COUPON_MISSING_REDEMPTION",
        level: "warning",
        message: "异常提醒：订单记录了优惠券或立减金额，但未找到对应的核销流水记录",
      });
    }

    if (
      orderCouponCode &&
      latestRedemption?.couponCode &&
      orderCouponCode.toUpperCase() !== latestRedemption.couponCode.toUpperCase()
    ) {
      diagnostics.push({
        code: "COUPON_CODE_MISMATCH",
        level: "warning",
        message: `异常提醒：订单券码（${orderCouponCode}）与核销记录券码（${latestRedemption.couponCode}）不一致`,
      });
    }

    if (effectiveCode && !coupon) {
      diagnostics.push({
        code: "COUPON_RECORD_NOT_FOUND",
        level: "warning",
        message: "提示：优惠券主表中未找到该券码元数据，请核查是否已被清理",
      });
    }

    if (!isOrderPaid && ["cancelled", "expired"].includes(orderStatus) && hasAppliedRedemption) {
      diagnostics.push({
        code: "CLOSED_UNPAID_ORDER_COUPON_STILL_APPLIED",
        level: "warning",
        message: "提示：未支付订单已取消或过期，但优惠券核销记录仍处于已核销状态",
      });
    }
  }

  return {
    hasCoupon,
    couponCode: effectiveCode,
    originalTotalAmount: effectiveOriginal,
    discountAmount: effectiveDiscount,
    finalTotalAmount: orderTotalAmount,
    redemptions,
    coupon,
    diagnostics,
    manageHref: effectiveCode ? `/admin/coupons?search=${encodeURIComponent(effectiveCode)}` : null,
  };
}

function group(key: RelationGroupKey, items: BusinessRelationItem[], error?: string): BusinessRelationGroup {
  return { key, label: RELATION_LABELS[key], items, error };
}

function relationItem(input: Partial<BusinessRelationItem> & { id: string; label: string; summary: string }): BusinessRelationItem {
  return {
    businessNo: null,
    status: null,
    amount: null,
    createdAt: null,
    href: null,
    ...input,
  };
}

function addEvent(events: BusinessTimelineEvent[], event: Omit<BusinessTimelineEvent, "id"> & { id?: string }) {
  if (!event.occurredAt) return;
  const id = event.id ?? `${event.source}:${event.title}:${event.occurredAt}`;
  if (events.some((item) => item.id === id)) return;
  events.push({ ...event, id });
}

export async function loadAdminOrderRelations(
  supabase: SupabaseClient,
  orderId: string,
  options: { isSuperAdmin?: boolean } = {}
): Promise<OrderRelationsPayload | null> {
  // Fail closed: only an explicit `true` unlocks super-admin-only fields.
  const isSuperAdmin = options.isSuperAdmin === true;
  let orderResult = await safeQuery<Record<string, unknown>>(() =>
    supabase
      .from("orders")
      .select("id,order_no,user_id,customer_email,subtotal,discount_amount,coupon_code,original_total_amount,total_amount,addon_amount,refunded_amount,refund_status,payment_method,currency,status,payment_status,delivery_type,created_at,paid_at,processed_at,completed_at,cancelled_at,updated_at")
      .eq("id", orderId)
      .limit(1)
      .single()
  );
  if (orderResult.error || orderResult.rows.length === 0) {
    orderResult = await safeQuery<Record<string, unknown>>(() =>
      supabase
        .from("orders")
        .select("id,order_no,user_id,customer_email,subtotal,discount_amount,total_amount,addon_amount,refunded_amount,refund_status,payment_method,currency,status,payment_status,delivery_type,created_at,paid_at,processed_at,completed_at,cancelled_at,updated_at")
        .eq("id", orderId)
        .limit(1)
        .single()
    );
  }
  const order = orderResult.rows[0];
  if (!order) return null;

  const orderNo = text(order.order_no) ?? String(order.id);
  const events: BusinessTimelineEvent[] = [];
  const groups: BusinessRelationGroup[] = [];

  groups.push(group("order", [relationItem({
    id: String(order.id),
    label: "订单",
    businessNo: orderNo,
    summary: `订单状态 ${statusLabel(order.status)} / 支付 ${statusLabel(order.payment_status)}`,
    status: text(order.status),
    amount: money(order.total_amount, order.currency),
    createdAt: text(order.created_at),
    href: `/admin/orders?search=${encodeURIComponent(orderNo)}`,
  })], orderResult.error));
  addEvent(events, { source: "订单", title: "订单创建", summary: `订单 ${orderNo}`, status: text(order.status), occurredAt: text(order.created_at) ?? "", href: `/admin/orders?search=${encodeURIComponent(orderNo)}` });
  if (text(order.paid_at)) addEvent(events, { source: "订单", title: "订单已支付", summary: orderNo, status: text(order.payment_status), occurredAt: text(order.paid_at)!, href: `/admin/orders?search=${encodeURIComponent(orderNo)}` });
  if (text(order.completed_at)) addEvent(events, { source: "订单", title: "订单完成", summary: orderNo, status: text(order.status), occurredAt: text(order.completed_at)!, href: `/admin/orders?search=${encodeURIComponent(orderNo)}` });
  if (text(order.cancelled_at)) addEvent(events, { source: "订单", title: "订单取消", summary: orderNo, status: text(order.status), occurredAt: text(order.cancelled_at)!, href: `/admin/orders?search=${encodeURIComponent(orderNo)}` });

  const [
    itemsResult,
    sessionsResult,
    paymentsResult,
    chainSessionsResult,
    couponRedemptionsResult,
    refundsResult,
    supplierFulfillmentResult,
    balanceResult,
    deliveriesResult,
    inventoryResult,
    notificationResult,
    evidenceResult,
    auditResult,
  ] = await Promise.all([
    safeQuery<Record<string, unknown>>(() =>
      supabase
        .from("order_items")
        .select("id,order_id,product_id,sku_id,sku_code,product_name,sku_title,quantity,unit_price,line_total,delivery_type,delivery_status,created_at,delivery_started_at,delivery_completed_at")
        .eq("order_id", orderId)
        .order("created_at", { ascending: true })
    ),
    safeQuery<Record<string, unknown>>(() =>
      supabase
        .from("payment_sessions")
        .select("id,session_no,business_type,business_id,business_no,provider,provider_order_no,provider_transaction_id,status,payable_amount,currency,created_at,paid_at,closed_at,last_error,updated_at")
        .eq("business_type", "order")
        .eq("business_id", orderId)
        .order("created_at", { ascending: false })
        .limit(20)
    ),
    safeQuery<Record<string, unknown>>(() =>
      supabase
        .from("order_payments")
        .select("id,payment_no,payment_session_id,order_id,user_id,payment_method,channel,status,amount,currency,payable_amount,payable_currency,received_amount,received_currency,provider_trade_no,created_at,paid_at,submitted_at,reviewed_at")
        .eq("order_id", orderId)
        .order("created_at", { ascending: false })
        .limit(20)
    ),
    safeQuery<Record<string, unknown>>(() =>
      supabase
        .from("chain_payment_sessions")
        .select("id,order_id,payment_session_id,payment_id,payment_method,network,chain_id,asset,token_contract,order_currency,order_amount,payment_currency,exchange_rate,exchange_rate_source,expected_amount,confirmed_amount,receive_address,status,submitted_tx_hash,confirmed_at,expires_at,manual_review_reason,failure_reason,created_at,updated_at")
        .eq("order_id", orderId)
        .order("created_at", { ascending: false })
        .limit(20)
    ),
    safeQuery<Record<string, unknown>>(
      () =>
        supabase
          .from("coupon_redemptions")
          .select("id,coupon_id,coupon_code,order_id,user_id,original_amount,discount_amount,final_amount,status,created_at,released_at")
          .eq("order_id", orderId)
          .order("created_at", { ascending: false })
          .limit(10),
      { ignoreSchemaMissing: true }
    ),
    safeQuery<Record<string, unknown>>(() =>
      supabase
        .from("refund_requests")
        .select("id,refund_no,order_id,payment_id,user_id,requested_amount,approved_amount,currency,status,refund_method,provider_status,provider_refund_id,reason_code,reason_detail,review_note,user_visible_note,created_at,reviewed_at,completed_at,failed_at")
        .eq("order_id", orderId)
        .order("created_at", { ascending: false })
        .limit(20)
    ),
    safeQuery<Record<string, unknown>>(
      () =>
        supabase
          .from("supplier_fulfillment_requests")
          .select("id,order_id,order_item_id,supplier,supplier_sku,request_id,status,retryable,provider_order_code,attempt_count,last_error_code,created_at,completed_at,updated_at")
          .eq("order_id", orderId)
          .order("created_at", { ascending: false })
          .limit(20),
      { ignoreSchemaMissing: true }
    ),
    isSuperAdmin
      ? safeQuery<Record<string, unknown>>(() =>
          supabase
            .from("balance_transactions")
            .select("id,transaction_no,user_id,business_type,business_id,direction,amount,currency,status,created_at")
            .or(`business_id.eq.${orderId},business_id.eq.${orderNo}`)
            .order("created_at", { ascending: false })
            .limit(20)
        )
      : Promise.resolve({ rows: [] as Record<string, unknown>[], error: undefined as string | undefined }),
    safeQuery<Record<string, unknown>>(() =>
      supabase
        .from("order_deliveries")
        .select("id,order_id,order_item_id,user_id,product_id,inventory_id,delivery_type,delivery_status,delivery_no,delivered_at,created_at,updated_at")
        .eq("order_id", orderId)
        .order("created_at", { ascending: false })
        .limit(20)
    ),
    safeQuery<Record<string, unknown>>(() =>
      supabase
        .from("digital_inventory")
        .select("id,batch_no,batch_id,product_id,sku_id,status,reserved_order_id,delivered_order_id,reserved_at,delivered_at,created_at")
        .or(`reserved_order_id.eq.${orderId},delivered_order_id.eq.${orderId}`)
        .order("created_at", { ascending: false })
        .limit(20)
    ),
    safeQuery<Record<string, unknown>>(() =>
      supabase
        .from("site_notifications")
        .select("id,user_id,title,type,content,link_url,related_type,related_id,created_at,read_at")
        .eq("related_type", "order")
        .eq("related_id", orderId)
        .order("created_at", { ascending: false })
        .limit(20)
    ),
    loadOrderEvidence(supabase, orderId).catch(() => ({
      agreements: [],
      agreementError: "订单证据读取失败",
      documents: [],
      documentError: null,
      events: [],
      evidenceError: "订单证据读取失败",
    })),
    isSuperAdmin
      ? safeQuery<Record<string, unknown>>(() =>
          supabase
            .from("admin_audit_logs")
            .select("id,request_id,admin_email,module,action,target_type,target_id,result,created_at")
            .or(`target_id.eq.${orderId},target_id.eq.${orderNo}`)
            .order("created_at", { ascending: false })
            .limit(20)
        )
      : Promise.resolve({ rows: [] as Record<string, unknown>[], error: undefined as string | undefined }),
  ]);

  const orderItems = itemsResult.rows;
  groups.push(group("items", orderItems.map((item) => relationItem({
    id: String(item.id),
    label: text(item.sku_code) ? "商品规格订单项" : "订单项",
    businessNo: text(item.sku_code),
    summary: `${text(item.product_name) ?? "订单商品"}${text(item.sku_title) ? ` / ${text(item.sku_title)}` : ""} x ${Number(item.quantity ?? 0)}`,
    status: text(item.delivery_status) ?? text(item.delivery_type),
    amount: money(item.line_total, order.currency),
    createdAt: text(item.created_at),
    href: item.product_id ? `/admin/products?search=${encodeURIComponent(text(item.product_name) ?? String(item.product_id))}` : null,
  })), itemsResult.error));
  for (const item of orderItems) {
    if (text(item.delivery_started_at)) addEvent(events, { source: "订单项", title: "开始交付", summary: text(item.product_name) ?? "订单商品", status: text(item.delivery_status), occurredAt: text(item.delivery_started_at)!, href: null });
    if (text(item.delivery_completed_at)) addEvent(events, { source: "订单项", title: "交付完成", summary: text(item.product_name) ?? "订单商品", status: text(item.delivery_status), occurredAt: text(item.delivery_completed_at)!, href: null });
  }

  groups.push(group("payment_sessions", sessionsResult.rows.map((session) => {
    const providerNo = text(session.provider_order_no) ?? text(session.provider_transaction_id);
    return relationItem({
      id: String(session.id),
      label: "支付会话",
      businessNo: text(session.session_no) ?? providerNo,
      summary: `${session.provider ? statusLabel(session.provider) : "支付渠道"}${providerNo ? ` / 平台单号 ${providerNo}` : ""}`,
      status: text(session.status),
      amount: money(session.payable_amount, session.currency),
      createdAt: text(session.paid_at) ?? text(session.created_at),
      href: `/admin/payments?search=${encodeURIComponent(orderNo)}`,
    });
  }), sessionsResult.error));
  for (const session of sessionsResult.rows) {
    addEvent(events, { source: "支付会话", title: "支付会话创建", summary: text(session.session_no) ?? "支付会话", status: text(session.status), occurredAt: text(session.created_at) ?? "", href: `/admin/payments?search=${encodeURIComponent(orderNo)}` });
    if (text(session.paid_at)) addEvent(events, { source: "支付会话", title: "支付成功", summary: text(session.session_no) ?? "支付会话", status: text(session.status), occurredAt: text(session.paid_at)!, href: `/admin/payments?search=${encodeURIComponent(orderNo)}` });
    if (text(session.status) === "failed") addEvent(events, { source: "支付会话", title: "支付失败", summary: text(session.session_no) ?? "支付会话", status: text(session.status), occurredAt: text(session.closed_at) ?? text(session.updated_at) ?? "", href: `/admin/payments?search=${encodeURIComponent(orderNo)}` });
  }

  groups.push(group("payments", paymentsResult.rows.map((payment) => relationItem({
    id: String(payment.id),
    label: "支付记录",
    businessNo: text(payment.payment_no) ?? text(payment.provider_trade_no),
    summary: [
      payment.channel || payment.payment_method ? statusLabel(payment.channel ?? payment.payment_method) : "支付记录",
      exactMoney(payment.payable_amount, payment.payable_currency) ? `应付 ${exactMoney(payment.payable_amount, payment.payable_currency)}` : null,
      exactMoney(payment.received_amount, payment.received_currency) ? `到账 ${exactMoney(payment.received_amount, payment.received_currency)}` : null,
    ].filter(Boolean).join(" / "),
    status: text(payment.status),
    amount: money(payment.amount, payment.currency),
    createdAt: text(payment.paid_at) ?? text(payment.created_at),
    href: `/admin/payments?search=${encodeURIComponent(text(payment.payment_no) ?? orderNo)}`,
  })), paymentsResult.error));
  for (const payment of paymentsResult.rows) {
    addEvent(events, { source: "支付记录", title: text(payment.paid_at) ? "支付确认" : "支付记录创建", summary: text(payment.payment_no) ?? "支付记录", status: text(payment.status), occurredAt: text(payment.paid_at) ?? text(payment.created_at) ?? "", href: `/admin/payments?search=${encodeURIComponent(text(payment.payment_no) ?? orderNo)}` });
  }

  groups.push(group("chain_payment_sessions", chainSessionsResult.rows.map((session) => relationItem({
    id: String(session.id),
    label: `${text(session.asset) ?? "USDT"}-${text(session.network) ?? "链上支付"}`,
    businessNo: text(session.submitted_tx_hash),
    summary: [
      `Chain ID ${String(session.chain_id ?? "—")}`,
      exactMoney(session.expected_amount, session.payment_currency) ? `应付 ${exactMoney(session.expected_amount, session.payment_currency)}` : null,
      exactMoney(session.confirmed_amount, session.payment_currency) ? `到账 ${exactMoney(session.confirmed_amount, session.payment_currency)}` : null,
    ].filter(Boolean).join(" / "),
    status: text(session.status),
    amount: exactMoney(session.confirmed_amount ?? session.expected_amount, session.payment_currency),
    createdAt: text(session.confirmed_at) ?? text(session.created_at),
    href: `/admin/payments?search=${encodeURIComponent(orderNo)}`,
  })), chainSessionsResult.error));
  for (const session of chainSessionsResult.rows) {
    addEvent(events, {
      source: "链上支付",
      title: text(session.confirmed_at) ? "链上到账确认" : "链上支付会话创建",
      summary: text(session.submitted_tx_hash) ?? `${text(session.asset) ?? "USDT"}-${text(session.network) ?? "BEP20"}`,
      status: text(session.status),
      occurredAt: text(session.confirmed_at) ?? text(session.created_at) ?? "",
      href: `/admin/payments?search=${encodeURIComponent(orderNo)}`,
    });
  }

  const couponIds = Array.from(
    new Set(
      couponRedemptionsResult.rows
        .map((row) => text(row.coupon_id))
        .filter((value): value is string => Boolean(value))
    )
  );
  const orderCouponCode = text(order.coupon_code);
  let couponRow: Record<string, unknown> | null = null;
  if (couponIds.length > 0 || orderCouponCode) {
    const couponMetaResult = await safeQuery<Record<string, unknown>>(
      () => {
        const q = supabase
          .from("coupons")
          .select("id,code,name,batch_label,discount_type,discount_amount,min_order_amount,used_count,max_uses,status,expires_at")
          .limit(5);
        if (couponIds.length > 0) {
          return q.in("id", couponIds);
        }
        return q.eq("code", orderCouponCode!.toUpperCase());
      },
      { ignoreSchemaMissing: true }
    );
    couponRow = couponMetaResult.rows[0] ?? null;
  }

  const couponSummary = buildOrderCouponSummary({
    order,
    redemptionRows: couponRedemptionsResult.rows,
    couponRow,
  });

  groups.push(
    group(
      "coupons",
      couponSummary.redemptions.length > 0
        ? couponSummary.redemptions.map((item) =>
            relationItem({
              id: item.id,
              label: couponSummary.coupon?.name ?? "优惠券核销",
              businessNo: item.couponCode,
              summary: [
                couponSummary.coupon?.name ? `${couponSummary.coupon.name}` : "优惠券抵扣",
                `立减 ${money(item.discountAmount, order.currency) ?? "¥0.00"}`,
                couponSummary.coupon?.batchLabel ? `批次 ${couponSummary.coupon.batchLabel}` : null,
              ]
                .filter(Boolean)
                .join(" · "),
              status: item.status,
              amount: money(item.discountAmount, order.currency),
              createdAt: item.releasedAt ?? item.createdAt,
              href: item.couponCode ? `/admin/coupons?search=${encodeURIComponent(item.couponCode)}` : "/admin/coupons",
            })
          )
        : couponSummary.couponCode
          ? [
              relationItem({
                id: `order-coupon:${orderId}`,
                label: couponSummary.coupon?.name ?? "订单优惠券",
                businessNo: couponSummary.couponCode,
                summary: `订单记录券码 ${couponSummary.couponCode}（未查到核销流水）`,
                status: "missing",
                amount: couponSummary.discountAmount > 0 ? money(couponSummary.discountAmount, order.currency) : null,
                createdAt: text(order.created_at),
                href: `/admin/coupons?search=${encodeURIComponent(couponSummary.couponCode)}`,
              }),
            ]
          : [],
      couponRedemptionsResult.error
    )
  );
  for (const item of couponSummary.redemptions) {
    const couponHref = item.couponCode ? `/admin/coupons?search=${encodeURIComponent(item.couponCode)}` : "/admin/coupons";
    if (item.createdAt) {
      addEvent(events, {
        source: "优惠券",
        title: "应用优惠券",
        summary: `${item.couponCode} · 抵扣 ${money(item.discountAmount, order.currency) ?? "¥0.00"}`,
        status: "applied",
        occurredAt: item.createdAt,
        href: couponHref,
      });
    }
    if (item.releasedAt) {
      addEvent(events, {
        source: "优惠券",
        title: "释放优惠券",
        summary: `${item.couponCode} · 核销记录已释放`,
        status: "released",
        occurredAt: item.releasedAt,
        href: couponHref,
      });
    }
  }

  const orderPaymentMethod = text(order.payment_method);
  const refundRecords: OrderRelationRefundRecord[] = refundsResult.rows.map((refund) => {
    const channel = resolveRefundChannelDisplay({
      refund_method: refund.refund_method,
      provider_status: refund.provider_status,
      reason_code: refund.reason_code,
      payment_method: orderPaymentMethod,
    });
    const requestedAmount = Number.isFinite(Number(refund.requested_amount)) ? Number(refund.requested_amount) : 0;
    const approvedAmount =
      refund.approved_amount === null || refund.approved_amount === undefined
        ? null
        : Number.isFinite(Number(refund.approved_amount))
          ? Number(refund.approved_amount)
          : null;
    const effectiveAmount = approvedAmount ?? requestedAmount;
    const reasonCode = text(refund.reason_code) ?? "other";
    return {
      id: String(refund.id),
      refundNo: text(refund.refund_no) ?? String(refund.id),
      status: text(refund.status) ?? "requested",
      requestedAmount,
      approvedAmount,
      effectiveAmount,
      currency: text(refund.currency) ?? text(order.currency) ?? "CNY",
      refundMethod: text(refund.refund_method) ?? "balance",
      channelKey: channel.key,
      channelLabel: channel.label,
      reasonCode,
      reasonLabel: getRefundReasonLabel(reasonCode),
      reasonDetail: text(refund.reason_detail),
      providerStatus: text(refund.provider_status),
      providerRefundId: text(refund.provider_refund_id),
      reviewNote: text(refund.review_note),
      userVisibleNote: text(refund.user_visible_note),
      createdAt: text(refund.created_at),
      reviewedAt: text(refund.reviewed_at),
      completedAt: text(refund.completed_at),
      failedAt: text(refund.failed_at),
    };
  });

  groups.push(group("refunds", refundRecords.map((refund) => relationItem({
    id: refund.id,
    label: refund.channelLabel,
    businessNo: refund.refundNo,
    summary: `${refund.channelLabel} · ${refund.reasonLabel}`,
    status: refund.status,
    amount: money(refund.effectiveAmount, refund.currency),
    createdAt: refund.createdAt,
    href: `/admin/refunds?search=${encodeURIComponent(refund.refundNo || orderNo)}`,
  })), refundsResult.error));
  for (const refund of refundsResult.rows) {
    addEvent(events, { source: "退款", title: "退款申请", summary: text(refund.refund_no) ?? "退款申请", status: text(refund.status), occurredAt: text(refund.created_at) ?? "", href: `/admin/refunds?search=${encodeURIComponent(text(refund.refund_no) ?? orderNo)}` });
    if (text(refund.reviewed_at)) addEvent(events, { source: "退款", title: "退款审核", summary: text(refund.refund_no) ?? "退款审核", status: text(refund.status), occurredAt: text(refund.reviewed_at)!, href: `/admin/refunds?search=${encodeURIComponent(text(refund.refund_no) ?? orderNo)}` });
    if (text(refund.completed_at)) addEvent(events, { source: "退款", title: "退款完成", summary: text(refund.refund_no) ?? "退款完成", status: text(refund.status), occurredAt: text(refund.completed_at)!, href: `/admin/refunds?search=${encodeURIComponent(text(refund.refund_no) ?? orderNo)}` });
    if (text(refund.failed_at)) addEvent(events, { source: "退款", title: "退款失败", summary: text(refund.refund_no) ?? "退款失败", status: text(refund.status), occurredAt: text(refund.failed_at)!, href: `/admin/refunds?search=${encodeURIComponent(text(refund.refund_no) ?? orderNo)}` });
  }

  groups.push(
    group(
      "supplier_fulfillment",
      supplierFulfillmentResult.rows.map((req) => {
        const normalizedStatus = normalizeSupplierRelationStatus(req.status, req.retryable);
        return relationItem({
          id: String(req.id),
          label: "供应商采购单",
          businessNo: text(req.provider_order_code) ?? text(req.request_id),
          summary: [
            req.supplier ? statusLabel(req.supplier) : "供应商采购",
            text(req.supplier_sku) ? `SKU ${text(req.supplier_sku)}` : null,
            Number(req.attempt_count ?? 0) > 0 ? `第 ${Number(req.attempt_count)} 次尝试` : null,
            text(req.last_error_code) ? `异常：${supplierErrorCodeLabel(req.last_error_code)}` : null,
          ]
            .filter(Boolean)
            .join(" / "),
          status: normalizedStatus,
          amount: null,
          createdAt: text(req.completed_at) ?? text(req.updated_at) ?? text(req.created_at),
          href: `/admin/supplier-fulfillment?search=${encodeURIComponent(orderNo)}`,
        });
      }),
      supplierFulfillmentResult.error
    )
  );
  for (const req of supplierFulfillmentResult.rows) {
    addEvent(events, {
      source: "供应商采购",
      title: text(req.completed_at) ? "供应商采购完成" : "发起供应商采购",
      summary: `${req.supplier ? statusLabel(req.supplier) : "供应商"} · ${text(req.provider_order_code) ?? text(req.request_id) ?? "采购单"}`,
      status: normalizeSupplierRelationStatus(req.status, req.retryable),
      occurredAt: text(req.completed_at) ?? text(req.created_at) ?? "",
      href: `/admin/supplier-fulfillment?search=${encodeURIComponent(orderNo)}`,
    });
  }

  if (isSuperAdmin) {
    groups.push(group("balance", balanceResult.rows.map((tx) => relationItem({
      id: String(tx.id),
      label: "余额流水",
      businessNo: text(tx.transaction_no),
      summary: `${businessTypeLabel(tx.business_type)} / ${directionLabel(tx.direction)}`,
      status: text(tx.status),
      amount: money(tx.amount, tx.currency),
      createdAt: text(tx.created_at),
      href: `/admin/balance-ledger?q=${encodeURIComponent(text(tx.transaction_no) ?? String(tx.id))}`,
    })), balanceResult.error));
    for (const tx of balanceResult.rows) {
      addEvent(events, { source: "余额流水", title: "余额流水产生", summary: text(tx.transaction_no) ?? text(tx.business_type) ?? "余额流水", status: text(tx.status), occurredAt: text(tx.created_at) ?? "", href: `/admin/balance-ledger?q=${encodeURIComponent(text(tx.transaction_no) ?? String(tx.id))}` });
    }
  }

  groups.push(group("deliveries", deliveriesResult.rows.map((delivery) => relationItem({
    id: String(delivery.id),
    label: "交付记录",
    businessNo: text(delivery.delivery_no),
    summary: delivery.delivery_type ? statusLabel(delivery.delivery_type) : "交付记录",
    status: text(delivery.delivery_status),
    amount: null,
    createdAt: text(delivery.delivered_at) ?? text(delivery.created_at),
    href: `/admin/orders?search=${encodeURIComponent(orderNo)}`,
  })), deliveriesResult.error));
  for (const delivery of deliveriesResult.rows) {
    addEvent(events, { source: "交付", title: text(delivery.delivered_at) ? "交付完成" : "交付记录创建", summary: text(delivery.delivery_no) ?? (delivery.delivery_type ? statusLabel(delivery.delivery_type) : "交付记录"), status: text(delivery.delivery_status), occurredAt: text(delivery.delivered_at) ?? text(delivery.created_at) ?? "", href: `/admin/orders?search=${encodeURIComponent(orderNo)}` });
  }

  groups.push(group("inventory", inventoryResult.rows.map((inventory) => relationItem({
    id: String(inventory.id),
    label: "数字库存",
    businessNo: text(inventory.batch_no),
    summary: `库存 ${statusLabel(inventory.status)}`,
    status: text(inventory.status),
    amount: null,
    createdAt: text(inventory.delivered_at) ?? text(inventory.reserved_at) ?? text(inventory.created_at),
    href: text(inventory.batch_no) ? `/admin/inventory?batch=${encodeURIComponent(text(inventory.batch_no)!)}` : "/admin/inventory",
  })), inventoryResult.error));
  for (const inventory of inventoryResult.rows) {
    if (text(inventory.reserved_at)) addEvent(events, { source: "数字库存", title: "库存预留", summary: text(inventory.batch_no) ?? "数字库存", status: text(inventory.status), occurredAt: text(inventory.reserved_at)!, href: text(inventory.batch_no) ? `/admin/inventory?batch=${encodeURIComponent(text(inventory.batch_no)!)}` : "/admin/inventory" });
    if (text(inventory.delivered_at)) addEvent(events, { source: "数字库存", title: "库存交付", summary: text(inventory.batch_no) ?? "数字库存", status: text(inventory.status), occurredAt: text(inventory.delivered_at)!, href: text(inventory.batch_no) ? `/admin/inventory?batch=${encodeURIComponent(text(inventory.batch_no)!)}` : "/admin/inventory" });
  }

  groups.push(group("notifications", notificationResult.rows.map((notice) => relationItem({
    id: String(notice.id),
    label: "站内通知",
    businessNo: null,
    summary: text(notice.title) ?? text(notice.type) ?? "站内通知",
    status: text(notice.status) ?? (text(notice.read_at) ? "read" : "unread"),
    amount: null,
    createdAt: text(notice.created_at),
    href: null,
  })), notificationResult.error));
  for (const notice of notificationResult.rows) {
    addEvent(events, { source: "通知", title: "站内通知", summary: text(notice.title) ?? "站内通知", status: text(notice.status) ?? (text(notice.read_at) ? "read" : "unread"), occurredAt: text(notice.created_at) ?? "", href: null });
  }

  const agreementRows = asArray<Record<string, unknown>>(evidenceResult.agreements);
  groups.push(group("agreements", agreementRows.length ? agreementRows.map((agreement) => relationItem({
    id: String(agreement.id),
    label: "协议确认",
    businessNo: text(agreement.document_version),
    summary: `${agreement.document_type ? statusLabel(agreement.document_type) : "协议"} / 摘要 ${text(agreement.content_hash)?.slice(0, 12) ?? "—"}`,
    status: text(agreement.acceptance_source) ?? "checkout",
    amount: null,
    createdAt: text(agreement.accepted_at) ?? text(agreement.created_at),
    href: null,
  })) : [relationItem({
    id: `missing-agreements:${orderId}`,
    label: "历史记录缺失",
    businessNo: null,
    summary: "该订单没有保存协议确认版本，不能自动补写或伪造历史确认。",
    status: "missing",
    amount: null,
    createdAt: text(order.created_at),
    href: null,
  })], evidenceResult.agreementError ?? undefined));
  for (const agreement of agreementRows) {
    addEvent(events, {
      source: "协议确认",
      title: "用户确认协议版本",
      summary: `${agreement.document_type ? statusLabel(agreement.document_type) : "协议"} ${text(agreement.document_version) ?? ""}`.trim(),
      status: text(agreement.acceptance_source) ?? "checkout",
      occurredAt: text(agreement.accepted_at) ?? "",
      href: null,
    });
  }

  const evidenceRows = asArray<Record<string, unknown>>(evidenceResult.events);
  groups.push(group("evidence", evidenceRows.map((event) => relationItem({
    id: String(event.id),
    label: text(event.title) ?? text(event.event_type) ?? "证据事件",
    businessNo: text(event.request_id),
    summary: text(event.summary) ?? text(event.source) ?? "订单证据事件",
    status: text(event.source),
    amount: null,
    createdAt: text(event.created_at),
    href: null,
  })), evidenceResult.evidenceError ?? undefined));
  for (const event of evidenceRows) {
    addEvent(events, {
      source: text(event.source) ?? "订单证据",
      title: text(event.title) ?? text(event.event_type) ?? "证据事件",
      summary: text(event.summary) ?? "订单证据事件",
      status: text(event.source),
      occurredAt: text(event.created_at) ?? "",
      href: null,
    });
  }

  if (isSuperAdmin) {
    groups.push(group("audit", auditResult.rows.map((log) => relationItem({
      id: String(log.id),
      label: "审计记录",
      businessNo: text(log.request_id),
      summary: `${statusLabel(text(log.module) ?? "system")} / ${detailLabel(text(log.action) ?? "操作")}`,
      status: text(log.result),
      amount: null,
      createdAt: text(log.created_at),
      href: text(log.request_id) ? `/admin/audit-logs?requestId=${encodeURIComponent(text(log.request_id)!)}` : "/admin/audit-logs",
    })), auditResult.error));
    for (const log of auditResult.rows) {
      addEvent(events, { source: "管理员操作", title: log.action ? detailLabel(log.action) : "管理员操作", summary: text(log.admin_email) ? `操作人 ${text(log.admin_email)}` : "管理员操作", status: text(log.result), occurredAt: text(log.created_at) ?? "", href: text(log.request_id) ? `/admin/audit-logs?requestId=${encodeURIComponent(text(log.request_id)!)}` : "/admin/audit-logs" });
    }
  }

  const primarySession =
    sessionsResult.rows.find((s) => s.status === "paid" && (text(s.provider_order_no) || text(s.provider_transaction_id))) ??
    sessionsResult.rows.find((s) => text(s.provider_order_no) || text(s.provider_transaction_id)) ??
    sessionsResult.rows[0] ??
    null;
  const primaryPayment =
    paymentsResult.rows.find((p) => p.status === "paid" && text(p.provider_trade_no)) ??
    paymentsResult.rows.find((p) => text(p.provider_trade_no)) ??
    null;
  const paymentMeta: OrderRelationsPaymentMeta = {
    providerOrderNo:
      text(primarySession?.provider_order_no) ??
      text(primarySession?.provider_transaction_id) ??
      text(primaryPayment?.provider_trade_no),
    paymentSessionNo: text(primarySession?.session_no),
    provider: text(primarySession?.provider),
  };

  const deliveredIds = deliveriesResult.rows
    .filter((d) => text(d.delivery_status) === "delivered")
    .map((d) => text(d.id))
    .filter((id): id is string => Boolean(id));

  const itemNameById = new Map<string, string>();
  for (const item of itemsResult.rows) {
    const id = text(item.id);
    const name = text(item.product_name);
    if (id && name) itemNameById.set(id, name);
  }

  const esimDeliveries: OrderRelationEsimDelivery[] = [];
  if (deliveredIds.length > 0) {
    const secretsResult = await safeQuery<Record<string, unknown>>(
      () =>
        supabase
          .from("digital_delivery_secrets")
          .select("delivery_id,content")
          .in("delivery_id", deliveredIds),
      { ignoreSchemaMissing: true }
    );
    const secretByDeliveryId = new Map<string, string>();
    for (const row of secretsResult.rows) {
      const deliveryId = text(row.delivery_id);
      const rawContent = typeof row.content === "string" ? row.content.trim() : "";
      if (deliveryId && rawContent) {
        secretByDeliveryId.set(deliveryId, rawContent);
      }
    }
    for (const d of deliveriesResult.rows) {
      if (text(d.delivery_status) !== "delivered") continue;
      const deliveryId = text(d.id);
      if (!deliveryId) continue;
      const rawSecret = secretByDeliveryId.get(deliveryId);
      const safeContent = sanitizeCustomerDeliveryText(rawSecret);
      if (!safeContent || !hasEsimLpaDelivery(safeContent)) continue;
      const orderItemId = text(d.order_item_id);
      esimDeliveries.push({
        id: deliveryId,
        orderItemId,
        productName: (orderItemId ? itemNameById.get(orderItemId) : null) ?? "国际旅行流量 eSIM",
        content: safeContent,
        deliveredAt: text(d.delivered_at) ?? text(d.created_at),
        deliveryNote: null,
      });
    }
  }

  const timeline = events
    .filter((event) => Boolean(event.occurredAt))
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));

  return { orderId: String(order.id), orderNo, paymentMeta, couponSummary, refundRecords, esimDeliveries, groups, timeline };
}




