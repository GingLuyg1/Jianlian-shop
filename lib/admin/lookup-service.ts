import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { computeOrderRefundableProductCap } from "@/lib/addons/value-added-service";
import {
  pickPreferredEmail,
  resolveGuestContactEmailsByUserIds,
  sanitizeAdminEmail,
} from "@/lib/admin/guest-email";
import {
  classifyLookupQuery,
  deriveOrderLookupAdvice,
  deriveRechargeLookupAdvice,
  type ClassifiedLookupQuery,
  type LookupAdvice,
} from "@/lib/admin/lookup-classifier.mjs";
import { loadAdminOrderRelations, type BusinessTimelineEvent } from "@/lib/admin/order-relations";

function sanitizePostgrestSearch(raw: string): string {
  return raw.replace(/[,()%*'"\\]/g, "").trim().slice(0, 80);
}

export type LookupCandidate = {
  kind: "order" | "recharge";
  id: string;
  businessNo: string;
  title: string;
  status: string | null;
  paymentStatus: string | null;
  amount: number | null;
  currency: string;
  buyerEmail: string | null;
  createdAt: string | null;
  matchReason: string;
};

export type LookupBuyerSummary = {
  userId: string | null;
  displayEmail: string | null;
  accountStatus: string | null;
  riskStatus: string | null;
  balance: number | null;
  recentOrders: Array<{
    id: string;
    orderNo: string;
    totalAmount: number;
    status: string | null;
    paymentStatus: string | null;
    createdAt: string | null;
  }>;
  recentRecharges: Array<{
    id: string;
    rechargeNo: string;
    amount: number;
    status: string | null;
    createdAt: string | null;
  }>;
};

export type LookupOrderDetail = {
  kind: "order";
  id: string;
  orderNo: string;
  status: string | null;
  paymentStatus: string | null;
  deliveryStatus: string | null;
  deliveryType: string | null;
  paymentMethod: string | null;
  currency: string;
  subtotal: number;
  discountAmount: number;
  addonAmount: number;
  totalAmount: number;
  refundedAmount: number;
  refundableCap: number;
  buyerEmail: string | null;
  customerName: string | null;
  customerNote: string | null;
  adminNote: string | null;
  createdAt: string | null;
  paidAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  advice: LookupAdvice;
  items: Array<{
    id: string;
    productName: string;
    skuTitle: string | null;
    quantity: number;
    unitPrice: number;
    totalPrice: number;
    deliveryType: string | null;
    deliveryStatus: string | null;
  }>;
  addons: Array<{
    id: string;
    serviceName: string;
    price: number;
    serviceStatus: string | null;
    warrantyExpiresAt: string | null;
  }>;
  deliveries: Array<{
    id: string;
    orderItemId: string | null;
    deliveryType: string | null;
    deliveryStatus: string | null;
    failureReason: string | null;
    hasContent: boolean;
    deliveredAt: string | null;
  }>;
  sessions: Array<{
    id: string;
    sessionNo: string;
    provider: string | null;
    channel: string | null;
    status: string | null;
    amount: number | null;
    payableAmount: number | null;
    feeAmount: number | null;
    providerOrderNo: string | null;
    expiresAt: string | null;
    paidAt: string | null;
    createdAt: string | null;
  }>;
  callbacks: Array<{
    id: string;
    provider: string | null;
    channel: string | null;
    sessionNo: string | null;
    verificationStatus: string | null;
    processStatus: string | null;
    httpStatus: number | null;
    errorMessage: string | null;
    createdAt: string | null;
  }>;
  reconciliations: Array<{
    id: string;
    reconciliationNo: string;
    provider: string | null;
    result: string | null;
    localStatus: string | null;
    providerStatus: string | null;
    localAmount: number | null;
    providerAmount: number | null;
    providerTradeNo: string | null;
    errorMessage: string | null;
    checkedAt: string | null;
    resolvedAt: string | null;
  }>;
  refunds: Array<{
    id: string;
    refundNo: string;
    amount: number;
    status: string | null;
    reason: string | null;
    createdAt: string | null;
    processedAt: string | null;
  }>;
  balanceTransactions: Array<{
    id: string;
    transactionNo: string | null;
    direction: string | null;
    businessType: string | null;
    amount: number;
    balanceAfter: number | null;
    remark: string | null;
    createdAt: string | null;
  }>;
  buyer: LookupBuyerSummary;
  timeline: BusinessTimelineEvent[];
};

export type LookupRechargeDetail = {
  kind: "recharge";
  id: string;
  rechargeNo: string;
  status: string | null;
  provider: string | null;
  channelCode: string | null;
  channelName: string | null;
  currency: string;
  amount: number;
  payableAmount: number | null;
  creditedAmount: number | null;
  buyerEmail: string | null;
  reviewMode: string | null;
  reviewReason: string | null;
  transactionReference: string | null;
  exceptionType: string | null;
  errorSummary: string | null;
  createdAt: string | null;
  expiresAt: string | null;
  completedAt: string | null;
  advice: LookupAdvice;
  sessions: LookupOrderDetail["sessions"];
  callbacks: LookupOrderDetail["callbacks"];
  reconciliations: LookupOrderDetail["reconciliations"];
  balanceTransactions: LookupOrderDetail["balanceTransactions"];
  reviewEvents: Array<{
    id: string;
    action: string | null;
    fromStatus: string | null;
    toStatus: string | null;
    reason: string | null;
    createdAt: string | null;
  }>;
  buyer: LookupBuyerSummary;
  timeline: BusinessTimelineEvent[];
};

export type AdminLookupPayload = {
  query: string;
  classified: ClassifiedLookupQuery;
  isSuperAdmin: boolean;
  candidates: LookupCandidate[];
  selected: LookupOrderDetail | LookupRechargeDetail | null;
};

function num(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function nullableNum(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

async function safeRows<T = Record<string, unknown>>(
  fn: () => PromiseLike<{ data: unknown; error: unknown }>
): Promise<T[]> {
  try {
    const { data, error } = await fn();
    if (error || !data) return [];
    return (Array.isArray(data) ? data : [data]) as T[];
  } catch {
    return [];
  }
}

async function loadBuyerSummary(
  supabase: SupabaseClient,
  userId: string | null,
  fallbackEmail: string | null
): Promise<LookupBuyerSummary> {
  if (!userId) {
    return {
      userId: null,
      displayEmail: sanitizeAdminEmail(fallbackEmail),
      accountStatus: null,
      riskStatus: null,
      balance: null,
      recentOrders: [],
      recentRecharges: [],
    };
  }

  const [profiles, orders, recharges, guestMap] = await Promise.all([
    safeRows(() =>
      supabase
        .from("profiles")
        .select("id,email,account_status,risk_status,balance")
        .eq("id", userId)
        .limit(1)
    ),
    safeRows(() =>
      supabase
        .from("orders")
        .select("id,order_no,total_amount,status,payment_status,created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(6)
    ),
    safeRows(() =>
      supabase
        .from("account_recharges")
        .select("id,recharge_no,amount,status,created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(6)
    ),
    resolveGuestContactEmailsByUserIds(supabase, [userId]),
  ]);

  const profile = profiles[0] ?? null;
  const displayEmail = pickPreferredEmail(fallbackEmail, profile?.email, guestMap.get(userId));

  return {
    userId,
    displayEmail,
    accountStatus: str(profile?.account_status),
    riskStatus: str(profile?.risk_status),
    balance: nullableNum(profile?.balance),
    recentOrders: orders.map((row) => ({
      id: String(row.id),
      orderNo: str(row.order_no) ?? String(row.id),
      totalAmount: num(row.total_amount),
      status: str(row.status),
      paymentStatus: str(row.payment_status),
      createdAt: str(row.created_at),
    })),
    recentRecharges: recharges.map((row) => ({
      id: String(row.id),
      rechargeNo: str(row.recharge_no) ?? String(row.id),
      amount: num(row.amount),
      status: str(row.status),
      createdAt: str(row.created_at),
    })),
  };
}

async function loadOrderDetail(
  supabase: SupabaseClient,
  orderId: string,
  isSuperAdmin: boolean
): Promise<LookupOrderDetail | null> {
  const orderRows = await safeRows(() =>
    supabase
      .from("orders")
      .select(
        "id,order_no,user_id,customer_email,customer_name,customer_note,admin_note,status,payment_status,delivery_status,delivery_type,payment_method,currency,subtotal,discount_amount,addon_amount,total_amount,refunded_amount,created_at,paid_at,completed_at,cancelled_at"
      )
      .eq("id", orderId)
      .limit(1)
  );
  const order = orderRows[0];
  if (!order) return null;

  const userId = str(order.user_id);
  const [
    items,
    addons,
    deliveries,
    sessions,
    reconciliations,
    refunds,
    balanceTxs,
    buyer,
    relations,
  ] = await Promise.all([
    safeRows(() =>
      supabase
        .from("order_items")
        .select("id,product_name,sku_title,quantity,unit_price,total_price,delivery_type,delivery_status")
        .eq("order_id", orderId)
        .order("created_at", { ascending: true })
    ),
    safeRows(() =>
      supabase
        .from("order_addons")
        .select("id,service_name,price,service_status,warranty_expires_at")
        .eq("order_id", orderId)
        .order("created_at", { ascending: true })
    ),
    safeRows(() =>
      supabase
        .from("order_deliveries")
        .select("id,order_item_id,delivery_type,delivery_status,failure_reason,delivery_content,delivered_at")
        .eq("order_id", orderId)
        .order("created_at", { ascending: false })
    ),
    safeRows(() =>
      supabase
        .from("payment_sessions")
        .select("id,session_no,provider,channel,status,amount,payable_amount,fee_amount,provider_order_no,expires_at,paid_at,created_at")
        .eq("order_id", orderId)
        .order("created_at", { ascending: false })
        .limit(20)
    ),
    safeRows(() =>
      supabase
        .from("payment_reconciliations")
        .select("id,reconciliation_no,provider,result,local_status,provider_status,local_amount,provider_amount,provider_trade_no,error_message,checked_at,resolved_at")
        .eq("business_type", "order")
        .eq("business_id", orderId)
        .order("created_at", { ascending: false })
        .limit(20)
    ),
    safeRows(() =>
      supabase
        .from("refund_requests")
        .select("id,refund_no,amount,status,reason,created_at,processed_at")
        .eq("order_id", orderId)
        .order("created_at", { ascending: false })
        .limit(20)
    ),
    safeRows(() =>
      supabase
        .from("balance_transactions")
        .select("id,transaction_no,direction,business_type,amount,balance_after,remark,created_at")
        .eq("related_order_id", orderId)
        .order("created_at", { ascending: false })
        .limit(20)
    ),
    loadBuyerSummary(supabase, userId, str(order.customer_email)),
    loadAdminOrderRelations(supabase, orderId, { isSuperAdmin }).catch(() => null),
  ]);

  const sessionNos = sessions.map((s) => str(s.session_no)).filter((v): v is string => Boolean(v));
  const callbacks = sessionNos.length
    ? await safeRows(() =>
        supabase
          .from("payment_callback_logs")
          .select("id,provider,channel,session_no,verification_status,process_status,http_status,error_message,created_at")
          .in("session_no", sessionNos)
          .order("created_at", { ascending: false })
          .limit(30)
      )
    : [];

  const cap = computeOrderRefundableProductCap(order);
  const hasMismatchedReconciliation = reconciliations.some((r) =>
    ["mismatched", "manual_review", "query_failed"].includes(String(r.result ?? "").toLowerCase())
  );
  const hasProviderPaidSignal = reconciliations.some((r) =>
    ["paid", "success", "completed", "trade_success"].includes(String(r.provider_status ?? "").toLowerCase())
  );
  const hasPendingRefund = refunds.some((r) =>
    ["pending", "reviewing", "submitted"].includes(String(r.status ?? "").toLowerCase())
  );

  const advice = deriveOrderLookupAdvice({
    status: str(order.status),
    paymentStatus: str(order.payment_status),
    deliveryStatus: str(order.delivery_status),
    hasMismatchedReconciliation,
    hasProviderPaidSignal,
    hasPendingRefund,
  });

  return {
    kind: "order",
    id: String(order.id),
    orderNo: str(order.order_no) ?? String(order.id),
    status: str(order.status),
    paymentStatus: str(order.payment_status),
    deliveryStatus: str(order.delivery_status),
    deliveryType: str(order.delivery_type),
    paymentMethod: str(order.payment_method),
    currency: str(order.currency) ?? "CNY",
    subtotal: num(order.subtotal),
    discountAmount: num(order.discount_amount),
    addonAmount: num(order.addon_amount),
    totalAmount: num(order.total_amount),
    refundedAmount: num(order.refunded_amount),
    refundableCap: cap.remainingRefundable,
    buyerEmail: buyer.displayEmail,
    customerName: str(order.customer_name),
    customerNote: str(order.customer_note),
    adminNote: str(order.admin_note),
    createdAt: str(order.created_at),
    paidAt: str(order.paid_at),
    completedAt: str(order.completed_at),
    cancelledAt: str(order.cancelled_at),
    advice,
    items: items.map((row) => ({
      id: String(row.id),
      productName: str(row.product_name) ?? "未命名商品",
      skuTitle: str(row.sku_title),
      quantity: num(row.quantity, 1),
      unitPrice: num(row.unit_price),
      totalPrice: num(row.total_price),
      deliveryType: str(row.delivery_type),
      deliveryStatus: str(row.delivery_status),
    })),
    addons: addons.map((row) => ({
      id: String(row.id),
      serviceName: str(row.service_name) ?? "增值服务",
      price: num(row.price),
      serviceStatus: str(row.service_status),
      warrantyExpiresAt: str(row.warranty_expires_at),
    })),
    deliveries: deliveries.map((row) => ({
      id: String(row.id),
      orderItemId: str(row.order_item_id),
      deliveryType: str(row.delivery_type),
      deliveryStatus: str(row.delivery_status),
      failureReason: str(row.failure_reason),
      hasContent: Boolean(str(row.delivery_content)),
      deliveredAt: str(row.delivered_at),
    })),
    sessions: sessions.map((row) => ({
      id: String(row.id),
      sessionNo: str(row.session_no) ?? String(row.id),
      provider: str(row.provider),
      channel: str(row.channel),
      status: str(row.status),
      amount: nullableNum(row.amount),
      payableAmount: nullableNum(row.payable_amount),
      feeAmount: nullableNum(row.fee_amount),
      providerOrderNo: str(row.provider_order_no),
      expiresAt: str(row.expires_at),
      paidAt: str(row.paid_at),
      createdAt: str(row.created_at),
    })),
    callbacks: callbacks.map((row) => ({
      id: String(row.id),
      provider: str(row.provider),
      channel: str(row.channel),
      sessionNo: str(row.session_no),
      verificationStatus: str(row.verification_status),
      processStatus: str(row.process_status),
      httpStatus: nullableNum(row.http_status),
      errorMessage: str(row.error_message),
      createdAt: str(row.created_at),
    })),
    reconciliations: reconciliations.map((row) => ({
      id: String(row.id),
      reconciliationNo: str(row.reconciliation_no) ?? String(row.id),
      provider: str(row.provider),
      result: str(row.result),
      localStatus: str(row.local_status),
      providerStatus: str(row.provider_status),
      localAmount: nullableNum(row.local_amount),
      providerAmount: nullableNum(row.provider_amount),
      providerTradeNo: str(row.provider_trade_no),
      errorMessage: str(row.error_message),
      checkedAt: str(row.checked_at),
      resolvedAt: str(row.resolved_at),
    })),
    refunds: refunds.map((row) => ({
      id: String(row.id),
      refundNo: str(row.refund_no) ?? String(row.id),
      amount: num(row.amount),
      status: str(row.status),
      reason: str(row.reason),
      createdAt: str(row.created_at),
      processedAt: str(row.processed_at),
    })),
    balanceTransactions: balanceTxs.map((row) => ({
      id: String(row.id),
      transactionNo: str(row.transaction_no),
      direction: str(row.direction),
      businessType: str(row.business_type),
      amount: num(row.amount),
      balanceAfter: nullableNum(row.balance_after),
      remark: str(row.remark),
      createdAt: str(row.created_at),
    })),
    buyer,
    timeline: relations?.timeline ?? [],
  };
}

async function loadRechargeDetail(
  supabase: SupabaseClient,
  rechargeId: string
): Promise<LookupRechargeDetail | null> {
  const rows = await safeRows(() =>
    supabase
      .from("account_recharges")
      .select(
        "id,recharge_no,user_id,user_email,provider,channel_code,channel_name,currency,amount,payable_amount,credited_amount,status,review_mode,review_reason,transaction_reference,exception_type,error_summary,created_at,expires_at,completed_at"
      )
      .eq("id", rechargeId)
      .limit(1)
  );
  const rec = rows[0];
  if (!rec) return null;

  const userId = str(rec.user_id);
  const [sessions, reconciliations, reviewEvents, balanceTxs, buyer] = await Promise.all([
    safeRows(() =>
      supabase
        .from("payment_sessions")
        .select("id,session_no,provider,channel,status,amount,payable_amount,fee_amount,provider_order_no,expires_at,paid_at,created_at")
        .eq("business_type", "recharge")
        .eq("business_id", rechargeId)
        .order("created_at", { ascending: false })
        .limit(20)
    ),
    safeRows(() =>
      supabase
        .from("payment_reconciliations")
        .select("id,reconciliation_no,provider,result,local_status,provider_status,local_amount,provider_amount,provider_trade_no,error_message,checked_at,resolved_at")
        .eq("business_type", "recharge")
        .eq("business_id", rechargeId)
        .order("created_at", { ascending: false })
        .limit(20)
    ),
    safeRows(() =>
      supabase
        .from("recharge_review_events")
        .select("id,action,from_status,to_status,reason,created_at")
        .eq("recharge_id", rechargeId)
        .order("created_at", { ascending: false })
        .limit(30)
    ),
    safeRows(() =>
      supabase
        .from("balance_transactions")
        .select("id,transaction_no,direction,business_type,amount,balance_after,remark,created_at")
        .eq("related_recharge_id", rechargeId)
        .order("created_at", { ascending: false })
        .limit(20)
    ),
    loadBuyerSummary(supabase, userId, str(rec.user_email)),
  ]);

  const sessionNos = sessions.map((s) => str(s.session_no)).filter((v): v is string => Boolean(v));
  const callbacks = sessionNos.length
    ? await safeRows(() =>
        supabase
          .from("payment_callback_logs")
          .select("id,provider,channel,session_no,verification_status,process_status,http_status,error_message,created_at")
          .in("session_no", sessionNos)
          .order("created_at", { ascending: false })
          .limit(30)
      )
    : [];

  const hasMismatchedReconciliation = reconciliations.some((r) =>
    ["mismatched", "manual_review", "query_failed"].includes(String(r.result ?? "").toLowerCase())
  );

  const timeline: BusinessTimelineEvent[] = [];
  const pushEvent = (id: string, source: string, title: string, summary: string, status: string | null, occurredAt: string | null) => {
    if (!occurredAt) return;
    timeline.push({ id, source, title, summary, status, occurredAt, href: null });
  };
  pushEvent(`rc-create-${rechargeId}`, "充值", "创建充值单", `${str(rec.recharge_no) ?? rechargeId}`, str(rec.status), str(rec.created_at));
  for (const s of sessions) {
    pushEvent(`ps-${s.id}`, "支付会话", `会话 ${str(s.session_no) ?? ""}`, `${str(s.provider) ?? ""} / ${str(s.channel) ?? ""}`, str(s.status), str(s.created_at));
  }
  for (const ev of reviewEvents) {
    pushEvent(`rev-${ev.id}`, "人工审核", str(ev.action) ?? "审核变更", str(ev.reason) ?? `${str(ev.from_status) ?? ""} → ${str(ev.to_status) ?? ""}`, str(ev.to_status), str(ev.created_at));
  }
  for (const bt of balanceTxs) {
    pushEvent(`bt-${bt.id}`, "余额流水", str(bt.transaction_no) ?? "余额入账", `¥${num(bt.amount).toFixed(2)} ${str(bt.remark) ?? ""}`.trim(), str(bt.direction), str(bt.created_at));
  }
  timeline.sort((a, b) => (b.occurredAt || "").localeCompare(a.occurredAt || ""));

  return {
    kind: "recharge",
    id: String(rec.id),
    rechargeNo: str(rec.recharge_no) ?? String(rec.id),
    status: str(rec.status),
    provider: str(rec.provider),
    channelCode: str(rec.channel_code),
    channelName: str(rec.channel_name),
    currency: str(rec.currency) ?? "CNY",
    amount: num(rec.amount),
    payableAmount: nullableNum(rec.payable_amount),
    creditedAmount: nullableNum(rec.credited_amount),
    buyerEmail: buyer.displayEmail,
    reviewMode: str(rec.review_mode),
    reviewReason: str(rec.review_reason),
    transactionReference: str(rec.transaction_reference),
    exceptionType: str(rec.exception_type),
    errorSummary: str(rec.error_summary),
    createdAt: str(rec.created_at),
    expiresAt: str(rec.expires_at),
    completedAt: str(rec.completed_at),
    advice: deriveRechargeLookupAdvice({
      status: str(rec.status),
      hasMismatchedReconciliation,
    }),
    sessions: sessions.map((row) => ({
      id: String(row.id),
      sessionNo: str(row.session_no) ?? String(row.id),
      provider: str(row.provider),
      channel: str(row.channel),
      status: str(row.status),
      amount: nullableNum(row.amount),
      payableAmount: nullableNum(row.payable_amount),
      feeAmount: nullableNum(row.fee_amount),
      providerOrderNo: str(row.provider_order_no),
      expiresAt: str(row.expires_at),
      paidAt: str(row.paid_at),
      createdAt: str(row.created_at),
    })),
    callbacks: callbacks.map((row) => ({
      id: String(row.id),
      provider: str(row.provider),
      channel: str(row.channel),
      sessionNo: str(row.session_no),
      verificationStatus: str(row.verification_status),
      processStatus: str(row.process_status),
      httpStatus: nullableNum(row.http_status),
      errorMessage: str(row.error_message),
      createdAt: str(row.created_at),
    })),
    reconciliations: reconciliations.map((row) => ({
      id: String(row.id),
      reconciliationNo: str(row.reconciliation_no) ?? String(row.id),
      provider: str(row.provider),
      result: str(row.result),
      localStatus: str(row.local_status),
      providerStatus: str(row.provider_status),
      localAmount: nullableNum(row.local_amount),
      providerAmount: nullableNum(row.provider_amount),
      providerTradeNo: str(row.provider_trade_no),
      errorMessage: str(row.error_message),
      checkedAt: str(row.checked_at),
      resolvedAt: str(row.resolved_at),
    })),
    balanceTransactions: balanceTxs.map((row) => ({
      id: String(row.id),
      transactionNo: str(row.transaction_no),
      direction: str(row.direction),
      businessType: str(row.business_type),
      amount: num(row.amount),
      balanceAfter: nullableNum(row.balance_after),
      remark: str(row.remark),
      createdAt: str(row.created_at),
    })),
    reviewEvents: reviewEvents.map((row) => ({
      id: String(row.id),
      action: str(row.action),
      fromStatus: str(row.from_status),
      toStatus: str(row.to_status),
      reason: str(row.reason),
      createdAt: str(row.created_at),
    })),
    buyer,
    timeline,
  };
}

export async function runAdminLookup(
  supabase: SupabaseClient,
  options: {
    q?: string | null;
    kind?: "order" | "recharge" | null;
    id?: string | null;
    isSuperAdmin?: boolean;
  }
): Promise<AdminLookupPayload> {
  const isSuperAdmin = options.isSuperAdmin === true;
  const rawQuery = String(options.q ?? "").trim();
  const classified = classifyLookupQuery(rawQuery);

  // Direct detail mode
  if (options.id && (options.kind === "order" || options.kind === "recharge")) {
    const selected =
      options.kind === "order"
        ? await loadOrderDetail(supabase, options.id, isSuperAdmin)
        : await loadRechargeDetail(supabase, options.id);
    const candidates: LookupCandidate[] = selected
      ? [
          selected.kind === "order"
            ? {
                kind: "order",
                id: selected.id,
                businessNo: selected.orderNo,
                title: `订单 ${selected.orderNo}`,
                status: selected.status,
                paymentStatus: selected.paymentStatus,
                amount: selected.totalAmount,
                currency: selected.currency,
                buyerEmail: selected.buyerEmail,
                createdAt: selected.createdAt,
                matchReason: "直达详情",
              }
            : {
                kind: "recharge",
                id: selected.id,
                businessNo: selected.rechargeNo,
                title: `充值 ${selected.rechargeNo}`,
                status: selected.status,
                paymentStatus: null,
                amount: selected.amount,
                currency: selected.currency,
                buyerEmail: selected.buyerEmail,
                createdAt: selected.createdAt,
                matchReason: "直达详情",
              },
        ]
      : [];
    return {
      query: rawQuery || (selected ? (selected.kind === "order" ? selected.orderNo : selected.rechargeNo) : ""),
      classified,
      isSuperAdmin,
      candidates,
      selected,
    };
  }

  if (!rawQuery) {
    return { query: "", classified, isSuperAdmin, candidates: [], selected: null };
  }

  const safePattern = sanitizePostgrestSearch(rawQuery);
  const likePattern = `%${safePattern}%`;

  const candidateMap = new Map<string, LookupCandidate>();
  const addOrderRow = (row: Record<string, unknown>, matchReason: string) => {
    const id = String(row.id ?? "");
    if (!id) return;
    const key = `order:${id}`;
    if (candidateMap.has(key)) return;
    const no = str(row.order_no) ?? id;
    candidateMap.set(key, {
      kind: "order",
      id,
      businessNo: no,
      title: `订单 ${no}`,
      status: str(row.status),
      paymentStatus: str(row.payment_status),
      amount: nullableNum(row.total_amount),
      currency: str(row.currency) ?? "CNY",
      buyerEmail: sanitizeAdminEmail(row.customer_email),
      createdAt: str(row.created_at),
      matchReason,
    });
  };
  const addRechargeRow = (row: Record<string, unknown>, matchReason: string) => {
    const id = String(row.id ?? "");
    if (!id) return;
    const key = `recharge:${id}`;
    if (candidateMap.has(key)) return;
    const no = str(row.recharge_no) ?? id;
    candidateMap.set(key, {
      kind: "recharge",
      id,
      businessNo: no,
      title: `充值 ${no}`,
      status: str(row.status),
      paymentStatus: null,
      amount: nullableNum(row.amount),
      currency: str(row.currency) ?? "CNY",
      buyerEmail: sanitizeAdminEmail(row.user_email),
      createdAt: str(row.created_at),
      matchReason,
    });
  };

  // Query relevant tables in parallel based on classification
  const orderIdsToFetch = new Map<string, string>();
  const rechargeIdsToFetch = new Map<string, string>();

  if (classified.kind === "order_no") {
    const rows = await safeRows(() =>
      supabase
        .from("orders")
        .select("id,order_no,status,payment_status,total_amount,currency,customer_email,created_at")
        .ilike("order_no", likePattern)
        .order("created_at", { ascending: false })
        .limit(12)
    );
    rows.forEach((r) => addOrderRow(r, "订单号匹配"));
  } else if (classified.kind === "recharge_no") {
    const rows = await safeRows(() =>
      supabase
        .from("account_recharges")
        .select("id,recharge_no,status,amount,currency,user_email,created_at")
        .ilike("recharge_no", likePattern)
        .order("created_at", { ascending: false })
        .limit(12)
    );
    rows.forEach((r) => addRechargeRow(r, "充值单号匹配"));
  } else if (classified.kind === "session_no") {
    const sessions = await safeRows(() =>
      supabase
        .from("payment_sessions")
        .select("id,session_no,order_id,business_type,business_id")
        .ilike("session_no", likePattern)
        .order("created_at", { ascending: false })
        .limit(12)
    );
    for (const s of sessions) {
      if (str(s.order_id)) orderIdsToFetch.set(String(s.order_id), `支付会话 ${str(s.session_no) ?? ""}`);
      if (s.business_type === "recharge" && str(s.business_id)) {
        rechargeIdsToFetch.set(String(s.business_id), `支付会话 ${str(s.session_no) ?? ""}`);
      }
    }
  } else if (classified.kind === "refund_no") {
    const refs = await safeRows(() =>
      supabase
        .from("refund_requests")
        .select("id,refund_no,order_id")
        .ilike("refund_no", likePattern)
        .limit(12)
    );
    for (const r of refs) {
      if (str(r.order_id)) orderIdsToFetch.set(String(r.order_id), `退款单 ${str(r.refund_no) ?? ""}`);
    }
  } else if (classified.kind === "balance_tx_no") {
    const txs = await safeRows(() =>
      supabase
        .from("balance_transactions")
        .select("id,transaction_no,related_order_id,related_recharge_id")
        .ilike("transaction_no", likePattern)
        .limit(12)
    );
    for (const t of txs) {
      if (str(t.related_order_id)) orderIdsToFetch.set(String(t.related_order_id), `余额流水 ${str(t.transaction_no) ?? ""}`);
      if (str(t.related_recharge_id)) rechargeIdsToFetch.set(String(t.related_recharge_id), `余额流水 ${str(t.transaction_no) ?? ""}`);
    }
  } else if (classified.kind === "reconciliation_no") {
    const recs = await safeRows(() =>
      supabase
        .from("payment_reconciliations")
        .select("id,reconciliation_no,business_type,business_id")
        .ilike("reconciliation_no", likePattern)
        .limit(12)
    );
    for (const r of recs) {
      if (r.business_type === "order" && str(r.business_id)) orderIdsToFetch.set(String(r.business_id), `对账单 ${str(r.reconciliation_no) ?? ""}`);
      if (r.business_type === "recharge" && str(r.business_id)) rechargeIdsToFetch.set(String(r.business_id), `对账单 ${str(r.reconciliation_no) ?? ""}`);
    }
  } else if (classified.kind === "email") {
    const [orderRows, rechargeRows, profileRows] = await Promise.all([
      safeRows(() =>
        supabase
          .from("orders")
          .select("id,order_no,status,payment_status,total_amount,currency,customer_email,created_at")
          .ilike("customer_email", likePattern)
          .order("created_at", { ascending: false })
          .limit(12)
      ),
      safeRows(() =>
        supabase
          .from("account_recharges")
          .select("id,recharge_no,status,amount,currency,user_email,created_at")
          .ilike("user_email", likePattern)
          .order("created_at", { ascending: false })
          .limit(8)
      ),
      safeRows(() =>
        supabase
          .from("profiles")
          .select("id")
          .ilike("email", likePattern)
          .limit(5)
      ),
    ]);
    orderRows.forEach((r) => addOrderRow(r, "买家邮箱匹配"));
    rechargeRows.forEach((r) => addRechargeRow(r, "用户邮箱匹配"));
    const userIds = profileRows.map((p) => str(p.id)).filter((v): v is string => Boolean(v));
    if (userIds.length > 0 && candidateMap.size < 12) {
      const [uOrders, uRecharges] = await Promise.all([
        safeRows(() =>
          supabase
            .from("orders")
            .select("id,order_no,status,payment_status,total_amount,currency,customer_email,created_at")
            .in("user_id", userIds)
            .order("created_at", { ascending: false })
            .limit(8)
        ),
        safeRows(() =>
          supabase
            .from("account_recharges")
            .select("id,recharge_no,status,amount,currency,user_email,created_at")
            .in("user_id", userIds)
            .order("created_at", { ascending: false })
            .limit(6)
        ),
      ]);
      uOrders.forEach((r) => addOrderRow(r, "账户邮箱关联订单"));
      uRecharges.forEach((r) => addRechargeRow(r, "账户邮箱关联充值"));
    }
  } else if (classified.kind === "uuid") {
    const [oRows, rRows, sRows] = await Promise.all([
      safeRows(() =>
        supabase
          .from("orders")
          .select("id,order_no,status,payment_status,total_amount,currency,customer_email,created_at")
          .or(`id.eq.${classified.normalized},user_id.eq.${classified.normalized}`)
          .order("created_at", { ascending: false })
          .limit(10)
      ),
      safeRows(() =>
        supabase
          .from("account_recharges")
          .select("id,recharge_no,status,amount,currency,user_email,created_at")
          .or(`id.eq.${classified.normalized},user_id.eq.${classified.normalized}`)
          .order("created_at", { ascending: false })
          .limit(8)
      ),
      safeRows(() =>
        supabase
          .from("payment_sessions")
          .select("id,session_no,order_id,business_type,business_id")
          .eq("id", classified.normalized)
          .limit(5)
      ),
    ]);
    oRows.forEach((r) => addOrderRow(r, "UUID 匹配"));
    rRows.forEach((r) => addRechargeRow(r, "UUID 匹配"));
    for (const s of sRows) {
      if (str(s.order_id)) orderIdsToFetch.set(String(s.order_id), "支付会话 UUID");
      if (s.business_type === "recharge" && str(s.business_id)) rechargeIdsToFetch.set(String(s.business_id), "支付会话 UUID");
    }
  } else {
    // payment_no / tx_hash / provider_order_no / general keyword
    const [oRows, rRows, sRows, recRows] = await Promise.all([
      safeRows(() =>
        supabase
          .from("orders")
          .select("id,order_no,status,payment_status,total_amount,currency,customer_email,created_at")
          .or(`order_no.ilike.${likePattern},customer_email.ilike.${likePattern}`)
          .order("created_at", { ascending: false })
          .limit(8)
      ),
      safeRows(() =>
        supabase
          .from("account_recharges")
          .select("id,recharge_no,status,amount,currency,user_email,created_at")
          .or(`recharge_no.ilike.${likePattern},transaction_reference.ilike.${likePattern}`)
          .order("created_at", { ascending: false })
          .limit(8)
      ),
      safeRows(() =>
        supabase
          .from("payment_sessions")
          .select("id,session_no,order_id,business_type,business_id,provider_order_no")
          .or(`session_no.ilike.${likePattern},provider_order_no.ilike.${likePattern}`)
          .order("created_at", { ascending: false })
          .limit(10)
      ),
      safeRows(() =>
        supabase
          .from("payment_reconciliations")
          .select("id,reconciliation_no,business_type,business_id,provider_trade_no")
          .ilike("provider_trade_no", likePattern)
          .limit(10)
      ),
    ]);
    oRows.forEach((r) => addOrderRow(r, "关键词匹配"));
    rRows.forEach((r) => addRechargeRow(r, "充值单 / 流水匹配"));
    for (const s of sRows) {
      if (str(s.order_id)) orderIdsToFetch.set(String(s.order_id), `渠道单号 ${str(s.provider_order_no) ?? str(s.session_no) ?? ""}`);
      if (s.business_type === "recharge" && str(s.business_id)) {
        rechargeIdsToFetch.set(String(s.business_id), `渠道单号 ${str(s.provider_order_no) ?? str(s.session_no) ?? ""}`);
      }
    }
    for (const r of recRows) {
      if (r.business_type === "order" && str(r.business_id)) orderIdsToFetch.set(String(r.business_id), `对账渠道单号 ${str(r.provider_trade_no) ?? ""}`);
      if (r.business_type === "recharge" && str(r.business_id)) rechargeIdsToFetch.set(String(r.business_id), `对账渠道单号 ${str(r.provider_trade_no) ?? ""}`);
    }
  }

  // Resolve secondary IDs collected from sessions/refunds/reconciliations/balance
  const [resolvedOrders, resolvedRecharges] = await Promise.all([
    orderIdsToFetch.size
      ? safeRows(() =>
          supabase
            .from("orders")
            .select("id,order_no,status,payment_status,total_amount,currency,customer_email,created_at")
            .in("id", Array.from(orderIdsToFetch.keys()))
        )
      : Promise.resolve([]),
    rechargeIdsToFetch.size
      ? safeRows(() =>
          supabase
            .from("account_recharges")
            .select("id,recharge_no,status,amount,currency,user_email,created_at")
            .in("id", Array.from(rechargeIdsToFetch.keys()))
        )
      : Promise.resolve([]),
  ]);

  resolvedOrders.forEach((row) => addOrderRow(row, orderIdsToFetch.get(String(row.id)) ?? "关联订单"));
  resolvedRecharges.forEach((row) => addRechargeRow(row, rechargeIdsToFetch.get(String(row.id)) ?? "关联充值"));

  const candidates = Array.from(candidateMap.values())
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))
    .slice(0, 20);

  let selected: LookupOrderDetail | LookupRechargeDetail | null = null;
  if (candidates.length > 0) {
    const exactMatch = candidates.find(
      (c) => c.businessNo.toUpperCase() === classified.normalized.toUpperCase()
    );
    const primary = exactMatch ?? candidates[0];
    selected =
      primary.kind === "order"
        ? await loadOrderDetail(supabase, primary.id, isSuperAdmin)
        : await loadRechargeDetail(supabase, primary.id);
  }

  return {
    query: rawQuery,
    classified,
    isSuperAdmin,
    candidates,
    selected,
  };
}
