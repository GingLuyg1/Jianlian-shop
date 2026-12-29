import type { SupabaseClient } from "@supabase/supabase-js";
import { humanizeErrorMessage } from "@/lib/errors/humanize-error.mjs";
import { resolveAdminDateRangeBounds } from "@/lib/admin/date-range";
import { sanitizePublicSkuCode, toPublicProductSlug } from "@/lib/products/public-slug.mjs";
import { escapeIlikePattern, sanitizePostgrestSearchKeepUnderscore } from "@/lib/security/postgrest-sanitize";
import {
  ACTIVE_DELIVERY_ATTENTION_ORDER_STATUSES,
  AUTO_DELIVERY_TYPES,
  INVENTORY_SHORTAGE_POSTGREST_OR,
  MANUAL_DELIVERY_POSTGREST_OR,
} from "@/lib/orders/delivery-attention";
import {
  normalizeOrderStatus,
  normalizePaymentStatus,
  type OrderStatus,
  type PaymentStatus,
} from "./order-status";
import {
  isValueAddedServiceSchemaMissing,
  normalizeRightsSummary,
  type OrderAddonRecord,
} from "@/lib/addons/value-added-service";
import type {
  Bep20PaymentState,
  OrderDeliveryRecord,
  OrderItemRecord,
  OrderListResult,
  OrderLogRecord,
  OrderRecord,
} from "./order-types";

// Authenticated users only have column-level SELECT grants on safe order_deliveries columns
// (explicitly excluding delivery_note per 20260720_digital_delivery_security_hardening.sql).
// Keep user and admin selects strictly separated so user APIs never hit permission denied.
const userOrderSelect = `
  id,order_no,user_id,status,payment_status,payment_method,subtotal,addon_amount,discount_amount,total_amount,refund_status,refunded_amount,currency,
  customer_email,customer_name,customer_phone,shipping_address,customer_note,admin_note,delivery_type,
  fulfillment_status,paid_at,processed_at,completed_at,cancelled_at,created_at,updated_at,
  order_items(*),
  order_addons(*),
  order_status_logs(*),
  order_deliveries(id,order_id,order_item_id,delivery_type,delivery_status,delivered_at,created_at,updated_at)
`;

const userOrderSelectLegacy = `
  id,order_no,user_id,status,payment_status,payment_method,subtotal,discount_amount,total_amount,currency,
  customer_email,customer_name,customer_phone,shipping_address,customer_note,admin_note,delivery_type,
  fulfillment_status,paid_at,processed_at,completed_at,cancelled_at,created_at,updated_at,
  order_items(*),
  order_status_logs(*),
  order_deliveries(id,order_id,order_item_id,delivery_type,delivery_status,delivered_at,created_at,updated_at)
`;

const adminOrderSelect = `
  id,order_no,user_id,status,payment_status,payment_method,subtotal,addon_amount,discount_amount,coupon_code,original_total_amount,total_amount,refund_status,refunded_amount,currency,
  customer_email,customer_name,customer_phone,shipping_address,customer_note,admin_note,delivery_type,
  fulfillment_status,paid_at,processed_at,completed_at,cancelled_at,created_at,updated_at,
  order_items(*),
  order_addons(*),
  order_status_logs(*),
  order_deliveries(id,order_id,order_item_id,delivery_type,delivery_status,failure_reason,delivery_note,delivered_at,created_at,updated_at)
`;

const adminOrderSelectLegacy = `
  id,order_no,user_id,status,payment_status,payment_method,subtotal,discount_amount,total_amount,currency,
  customer_email,customer_name,customer_phone,shipping_address,customer_note,admin_note,delivery_type,
  fulfillment_status,paid_at,processed_at,completed_at,cancelled_at,created_at,updated_at,
  order_items(*),
  order_status_logs(*),
  order_deliveries(id,order_id,order_item_id,delivery_type,delivery_status,failure_reason,delivery_note,delivered_at,created_at,updated_at)
`;

const adminAuthenticatedOrderSelect = `
  id,order_no,user_id,status,payment_status,payment_method,subtotal,addon_amount,discount_amount,coupon_code,original_total_amount,total_amount,refund_status,refunded_amount,currency,
  customer_email,customer_name,customer_phone,shipping_address,customer_note,admin_note,delivery_type,
  fulfillment_status,paid_at,processed_at,completed_at,cancelled_at,created_at,updated_at,
  order_items(*),
  order_addons(*),
  order_status_logs(*),
  order_deliveries(id,order_id,order_item_id,delivery_type,delivery_status,failure_reason,delivered_at,created_at,updated_at)
`;

const adminAuthenticatedOrderSelectLegacy = `
  id,order_no,user_id,status,payment_status,payment_method,subtotal,discount_amount,total_amount,currency,
  customer_email,customer_name,customer_phone,shipping_address,customer_note,admin_note,delivery_type,
  fulfillment_status,paid_at,processed_at,completed_at,cancelled_at,created_at,updated_at,
  order_items(*),
  order_status_logs(*),
  order_deliveries(id,order_id,order_item_id,delivery_type,delivery_status,failure_reason,delivered_at,created_at,updated_at)
`;

type Bep20SessionSummary = {
  order_id?: string | null;
  status?: string | null;
  manual_review_decision?: string | null;
  expires_at?: string | null;
  submitted_tx_hash?: string | null;
  failure_reason?: string | null;
  created_at?: string | null;
};

export function getOrderErrorMessage(
  error: unknown,
  fallback = "操作失败，请稍后重试"
) {
  const message =
    (error as { message?: string } | null | undefined)?.message ??
    (typeof error === "string" ? error : "");
  if (
    message.includes("Could not find the table") ||
    message.includes("schema cache") ||
    message.includes("PGRST205") ||
    message.includes("42P01")
  ) {
    return "订单数据表已创建但接口缓存可能尚未刷新，请稍后重试或重新加载。";
  }
  return humanizeErrorMessage(message || error, fallback);
}

function normalizeNumber(value: unknown, fallback = 0) {
  const next = Number(value);
  return Number.isFinite(next) ? next : fallback;
}

function normalizeItem(row: Record<string, unknown>): OrderItemRecord {
  return {
    id: String(row.id),
    order_id: String(row.order_id),
    product_id: row.product_id ? String(row.product_id) : null,
    sku_id: row.sku_id ? String(row.sku_id) : null,
    sku_code: row.sku_code ? String(row.sku_code) : null,
    sku_title: row.sku_title ? String(row.sku_title) : null,
    option_snapshot:
      row.option_snapshot && typeof row.option_snapshot === "object"
        ? (row.option_snapshot as Array<Record<string, unknown>> | Record<string, unknown>)
        : null,
    product_name: String(row.product_name ?? ""),
    product_slug: row.product_slug ? String(row.product_slug) : null,
    product_image_url: row.product_image_url ? String(row.product_image_url) : null,
    category_name: row.category_name ? String(row.category_name) : null,
    unit_price: normalizeNumber(row.unit_price),
    quantity: normalizeNumber(row.quantity, 1),
    line_total: normalizeNumber(row.line_total),
    delivery_type: row.delivery_type ? String(row.delivery_type) : null,
    delivery_status: row.delivery_status ? String(row.delivery_status) : null,
    delivered_quantity: row.delivered_quantity === null || row.delivered_quantity === undefined ? null : normalizeNumber(row.delivered_quantity),
    delivery_failure_reason: row.delivery_failure_reason ? String(row.delivery_failure_reason) : null,
    delivery_started_at: row.delivery_started_at ? String(row.delivery_started_at) : null,
    delivery_completed_at: row.delivery_completed_at ? String(row.delivery_completed_at) : null,
    product_snapshot:
      row.product_snapshot && typeof row.product_snapshot === "object"
        ? (row.product_snapshot as Record<string, unknown>)
        : null,
    created_at: String(row.created_at ?? ""),
  };
}

function normalizeLog(row: Record<string, unknown>): OrderLogRecord {
  return {
    id: String(row.id),
    order_id: String(row.order_id),
    from_status: row.from_status ? String(row.from_status) : null,
    to_status: String(row.to_status ?? ""),
    operator_id: row.operator_id ? String(row.operator_id) : null,
    operator_type: row.operator_type ? String(row.operator_type) : null,
    note: row.note ? String(row.note) : null,
    created_at: String(row.created_at ?? ""),
  };
}

function normalizeDelivery(row: Record<string, unknown>): OrderDeliveryRecord {
  return {
    id: String(row.id),
    order_id: String(row.order_id),
    order_item_id: row.order_item_id ? String(row.order_item_id) : null,
    delivery_type: row.delivery_type ? String(row.delivery_type) : null,
    delivery_content: null,
    delivery_status: String(row.delivery_status ?? "pending"),
    delivered_at: row.delivered_at ? String(row.delivered_at) : null,
    viewed_at: row.viewed_at ? String(row.viewed_at) : null,
    failure_reason: row.failure_reason ? String(row.failure_reason) : null,
    delivery_note: row.delivery_note ? String(row.delivery_note) : null,
    created_at: String(row.created_at ?? ""),
    updated_at: String(row.updated_at ?? ""),
  };
}

function sanitizeSnapshotForUser(snapshot: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!snapshot) return null;
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(snapshot)) {
    const lower = key.toLowerCase();
    if (
      lower.includes("supplier") ||
      lower.includes("cost") ||
      lower.includes("upstream") ||
      lower.includes("binding") ||
      lower === "admin_note"
    ) {
      continue;
    }
    if ((lower === "slug" || lower === "product_slug") && typeof value === "string") {
      cleaned[key] = toPublicProductSlug(value) || value;
      continue;
    }
    if (lower === "sku_code" && typeof value === "string") {
      cleaned[key] = sanitizePublicSkuCode(value);
      continue;
    }
    cleaned[key] = value;
  }
  return Object.keys(cleaned).length > 0 ? cleaned : null;
}

export function sanitizeOrderForUser(order: OrderRecord): OrderRecord {
  return {
    ...order,
    admin_note: null,
    order_items: (order.order_items ?? []).map((item) => ({
      ...item,
      product_slug: item.product_slug ? toPublicProductSlug(item.product_slug) : item.product_slug,
      sku_code: sanitizePublicSkuCode(item.sku_code),
      sku_title: item.sku_title
        ? item.sku_title
            .replace(/\s*[（(]\s*g_(?:api|account)_[a-z0-9_-]+\s*[)）]\s*/gi, " ")
            .replace(/\s+/g, " ")
            .trim()
        : item.sku_title,
      product_snapshot: sanitizeSnapshotForUser(item.product_snapshot ?? null),
    })),
    order_status_logs: (order.order_status_logs ?? []).map((log) => ({
      ...log,
      operator_id: null,
    })),
  };
}

function normalizeOrderAddon(row: Record<string, unknown>): OrderAddonRecord {
  return {
    id: String(row.id),
    order_id: String(row.order_id ?? ""),
    service_id: row.service_id ? String(row.service_id) : null,
    service_code: String(row.service_code ?? ""),
    service_name: String(row.service_name ?? ""),
    short_description: String(row.short_description ?? ""),
    rights_summary: normalizeRightsSummary(row.rights_summary),
    unit_price: normalizeNumber(row.unit_price),
    warranty_days: Math.max(0, Math.trunc(normalizeNumber(row.warranty_days, 0))),
    warranty_expires_at: row.warranty_expires_at ? String(row.warranty_expires_at) : null,
    service_status: String(row.service_status ?? "pending_payment"),
    replacement_limit: Math.max(0, Math.trunc(normalizeNumber(row.replacement_limit, 0))),
    replacement_used: Math.max(0, Math.trunc(normalizeNumber(row.replacement_used, 0))),
    fulfillment_meta:
      row.fulfillment_meta && typeof row.fulfillment_meta === "object" && !Array.isArray(row.fulfillment_meta)
        ? (row.fulfillment_meta as Record<string, unknown>)
        : {},
    created_at: String(row.created_at ?? ""),
    updated_at: String(row.updated_at ?? ""),
  };
}

export function normalizeOrder(row: Record<string, unknown>): OrderRecord {
  const items = Array.isArray(row.order_items)
    ? (row.order_items as Array<Record<string, unknown>>).map(normalizeItem)
    : [];
  const addons = Array.isArray(row.order_addons)
    ? (row.order_addons as Array<Record<string, unknown>>).map(normalizeOrderAddon)
    : [];
  const logs = Array.isArray(row.order_status_logs)
    ? (row.order_status_logs as Array<Record<string, unknown>>).map(normalizeLog)
    : [];
  const deliveries = Array.isArray(row.order_deliveries)
    ? (row.order_deliveries as Array<Record<string, unknown>>).map(normalizeDelivery)
    : [];

  return {
    id: String(row.id),
    order_no: String(row.order_no ?? ""),
    user_id: String(row.user_id ?? ""),
    status: normalizeOrderStatus(row.status),
    payment_status: normalizePaymentStatus(row.payment_status),
    payment_method: row.payment_method ? String(row.payment_method) : null,
    subtotal: normalizeNumber(row.subtotal),
    addon_amount: normalizeNumber(row.addon_amount, 0),
    discount_amount: normalizeNumber(row.discount_amount),
    coupon_code: typeof row.coupon_code === "string" && row.coupon_code.trim() ? row.coupon_code.trim() : null,
    original_total_amount:
      row.original_total_amount === null || row.original_total_amount === undefined
        ? null
        : normalizeNumber(row.original_total_amount),
    total_amount: normalizeNumber(row.total_amount),
    refund_status: row.refund_status ? String(row.refund_status) : null,
    refunded_amount: row.refunded_amount === null || row.refunded_amount === undefined ? 0 : normalizeNumber(row.refunded_amount),
    currency: String(row.currency ?? "CNY"),
    customer_email: row.customer_email ? String(row.customer_email) : null,
    customer_name: row.customer_name ? String(row.customer_name) : null,
    customer_phone: row.customer_phone ? String(row.customer_phone) : null,
    shipping_address:
      row.shipping_address && typeof row.shipping_address === "object"
        ? (row.shipping_address as Record<string, unknown>)
        : null,
    customer_note: row.customer_note ? String(row.customer_note) : null,
    admin_note: row.admin_note ? String(row.admin_note) : null,
    delivery_type: row.delivery_type ? String(row.delivery_type) : null,
    fulfillment_status: row.fulfillment_status ? String(row.fulfillment_status) : null,
    paid_at: row.paid_at ? String(row.paid_at) : null,
    processed_at: row.processed_at ? String(row.processed_at) : null,
    completed_at: row.completed_at ? String(row.completed_at) : null,
    cancelled_at: row.cancelled_at ? String(row.cancelled_at) : null,
    created_at: String(row.created_at ?? ""),
    updated_at: String(row.updated_at ?? ""),
    order_items: items,
    order_addons: addons,
    order_status_logs: logs.sort(
      (first, second) =>
        new Date(second.created_at).getTime() - new Date(first.created_at).getTime()
    ),
    order_deliveries: deliveries.sort(
      (first, second) =>
        new Date(second.updated_at || second.created_at).getTime() -
        new Date(first.updated_at || first.created_at).getTime()
    ),
    bep20_payment_state: typeof row.bep20_payment_state === "string"
      ? (row.bep20_payment_state as Bep20PaymentState)
      : undefined,
  };
}

function isBep20SchemaMissing(error: unknown) {
  const value = error as { code?: string | null; message?: string | null } | null;
  const text = `${value?.code ?? ""} ${value?.message ?? ""}`;
  return /PGRST205|42P01|chain_payment_sessions|schema cache|does not exist/i.test(text);
}

function deriveBep20PaymentState(order: OrderRecord, session?: Bep20SessionSummary | null): Bep20PaymentState {
  if (order.payment_method !== "usdt_bep20" && order.payment_method !== "usdt_trc20") return "not_applicable";
  if (order.payment_status === "paid" || order.status === "paid") return "paid";
  if (["cancelled", "refunded", "failed"].includes(order.status)) return "closed";

  const status = String(session?.status ?? "").trim();
  const decision = String(session?.manual_review_decision ?? "").trim();
  if (order.status === "expired" && decision === "rejected") return "rejected";
  if (order.status === "expired" && status === "expired") return "closed";

  const stillUnpaid = order.status === "pending_payment" && order.payment_status === "unpaid";
  if (!stillUnpaid) return "closed";
  if (!session) return "renew_payment_session";

  if (decision === "rejected") return "rejected";
  if (status === "paid") return "paid";
  if (status === "manual_review") return "manual_review_pending";
  if (status === "confirming") return "confirming";
  if (status === "payment_failed") return "payment_failed";
  if (status === "underpaid") return "underpaid";
  if (["verified", "completing"].includes(status)) return "view_status";
  if (status === "expired") return "closed";
  if (["waiting_payment", "submitted", "failed"].includes(status)) {
    const expiresAt = Date.parse(String(session.expires_at ?? ""));
    return Number.isFinite(expiresAt) && expiresAt > Date.now() ? "continue_active_payment" : "renew_payment_session";
  }
  return "renew_payment_session";
}

async function attachBep20PaymentStates(supabase: SupabaseClient, orders: OrderRecord[]) {
  const targetOrders = orders.filter((order) => order.payment_method === "usdt_bep20" || order.payment_method === "usdt_trc20");
  if (!targetOrders.length) return orders;

  const orderIds = targetOrders.map((order) => order.id);
  const { data, error } = await supabase
    .from("chain_payment_sessions")
    .select("order_id,status,manual_review_decision,expires_at,submitted_tx_hash,failure_reason,created_at")
    .in("order_id", orderIds)
    .in("payment_method", ["usdt_bep20", "usdt_trc20"])
    .order("created_at", { ascending: false })
    .limit(500);

  if (error) {
    if (!isBep20SchemaMissing(error)) throw error;
    return orders.map((order) => ({
      ...order,
      bep20_payment_state: deriveBep20PaymentState(order, null),
    }));
  }

  const latestByOrderId = new Map<string, Bep20SessionSummary>();
  for (const row of (data ?? []) as Bep20SessionSummary[]) {
    const orderId = String(row.order_id ?? "");
    if (orderId && !latestByOrderId.has(orderId)) latestByOrderId.set(orderId, row);
  }

  return orders.map((order) => ({
    ...order,
    bep20_payment_state: deriveBep20PaymentState(order, latestByOrderId.get(order.id) ?? null),
  }));
}

async function loadUserOtpOrderIdSet(supabase: SupabaseClient, userId: string): Promise<Set<string>> {
  const otpIds = new Set<string>();
  const pageSize = 1000;
  let offset = 0;
  while (true) {
    const { data, error } = await supabase
      .from("order_items")
      .select("order_id,product_slug,sku_code,orders!inner(user_id)")
      .eq("orders.user_id", userId)
      .or(
        "product_slug.in.(api-otp-gmail-service,temp-phone-global-sms),sku_code.ilike.fivemail:%,sku_code.ilike.fivesim:%"
      )
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error(getOrderErrorMessage(error, "订单读取失败"));
    if (!Array.isArray(data) || data.length === 0) break;
    for (const row of data as Array<{ order_id?: string | null }>) {
      if (row.order_id) otpIds.add(String(row.order_id));
    }
    if (data.length < pageSize) break;
    offset += pageSize;
  }
  return otpIds;
}

export async function listUserOrders(
  supabase: SupabaseClient,
  userId: string,
  options: {
    page?: number;
    pageSize?: number;
    orderScope?: "all" | "mall" | "otp";
    status?: OrderStatus | "all";
    paymentStatus?: PaymentStatus | "all";
    deliveryStatus?: string;
    startDate?: string;
    endDate?: string;
    search?: string;
    customerEmail?: string;
    productSearch?: string;
    skuSearch?: string;
  } = {}
): Promise<OrderListResult> {
  const rawPage = Number(options.page ?? 1);
  const rawPageSize = Number(options.pageSize ?? 20);
  const page = Number.isFinite(rawPage) ? Math.max(1, Math.trunc(rawPage)) : 1;
  const pageSize = Number.isFinite(rawPageSize) ? Math.min(Math.max(Math.trunc(rawPageSize), 1), 100) : 20;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const buildUserListQuery = (useLegacy: boolean) => {
    let q = useLegacy
      ? supabase.from("orders").select(userOrderSelectLegacy, { count: "exact" }).eq("user_id", userId)
      : supabase.from("orders").select(userOrderSelect, { count: "exact" }).eq("user_id", userId);

    if (options.status && options.status !== "all") {
      q = options.status === "completed" ? q.in("status", ["completed", "delivered"]) : q.eq("status", options.status);
    }
    if (options.paymentStatus && options.paymentStatus !== "all") {
      q = q.eq("payment_status", options.paymentStatus);
    }
    if (options.startDate) q = q.gte("created_at", options.startDate);
    if (options.endDate) q = q.lte("created_at", options.endDate);
    const customerEmailVal = options.customerEmail?.trim().toLowerCase();
    if (customerEmailVal) q = q.eq("customer_email", customerEmailVal);
    return q;
  };

  let matchedSearchIds: string[] | null = null;
  const search = options.search?.trim();
  if (search) {
    const cleanTerm = escapeIlikePattern(search.slice(0, 100).replace(/[(),*]/g, " ").replace(/\s+/g, " ").trim());
    if (cleanTerm) {
      // Match either order_no OR any order_item product_name / sku_title / sku_code owned by this user
      const [{ data: orderNoRows }, { data: itemRows }] = await Promise.all([
        supabase
          .from("orders")
          .select("id")
          .eq("user_id", userId)
          .ilike("order_no", `%${cleanTerm}%`)
          .limit(500),
        supabase
          .from("order_items")
          .select("order_id,orders!inner(user_id)")
          .eq("orders.user_id", userId)
          .or(`product_name.ilike.%${cleanTerm}%,sku_code.ilike.%${cleanTerm}%,sku_title.ilike.%${cleanTerm}%`)
          .limit(500),
      ]);
      matchedSearchIds = Array.from(
        new Set([
          ...((orderNoRows ?? []) as Array<{ id?: string }>).map((row) => row.id).filter(Boolean),
          ...((itemRows ?? []) as Array<{ order_id?: string }>).map((row) => row.order_id).filter(Boolean),
        ])
      ) as string[];
    }
  }

  let matchedDeliveryIds: string[] | null = null;
  if (options.deliveryStatus && options.deliveryStatus !== "all") {
    const { data: deliveryRows } = await supabase
      .from("order_deliveries")
      .select("order_id")
      .eq("delivery_status", options.deliveryStatus)
      .limit(5000);
    matchedDeliveryIds = Array.from(
      new Set(((deliveryRows ?? []) as Array<{ order_id?: string }>).map((row) => row.order_id).filter(Boolean))
    ) as string[];
  }

  let matchedProductSkuIds: string[] | null = null;
  const productKeyword = (options.productSearch || "").trim();
  const skuKeyword = (options.skuSearch || "").trim();
  if (productKeyword || skuKeyword) {
    const sanitizeTerm = (term: string) =>
      escapeIlikePattern(term.slice(0, 100).replace(/[(),*]/g, " ").replace(/\s+/g, " ").trim());
    const cleanProduct = productKeyword ? sanitizeTerm(productKeyword) : "";
    const cleanSku = skuKeyword ? sanitizeTerm(skuKeyword) : "";

    let intersectedOrderIds: Set<string> | null = null;
    if (cleanProduct) {
      const { data: itemRows } = await supabase
        .from("order_items")
        .select("order_id")
        .or(`product_name.ilike.%${cleanProduct}%,sku_code.ilike.%${cleanProduct}%,sku_title.ilike.%${cleanProduct}%`)
        .limit(5000);
      intersectedOrderIds = new Set(
        ((itemRows ?? []) as Array<{ order_id?: string }>).map((row) => row.order_id).filter(Boolean) as string[]
      );
    }
    if (cleanSku) {
      const { data: skuRows } = await supabase
        .from("order_items")
        .select("order_id")
        .or(`sku_code.ilike.%${cleanSku}%,sku_title.ilike.%${cleanSku}%`)
        .limit(5000);
      const skuSet = new Set(
        ((skuRows ?? []) as Array<{ order_id?: string }>).map((row) => row.order_id).filter(Boolean) as string[]
      );
      intersectedOrderIds = intersectedOrderIds
        ? new Set(Array.from(intersectedOrderIds).filter((id) => skuSet.has(id)))
        : skuSet;
    }
    if (intersectedOrderIds !== null) {
      matchedProductSkuIds = Array.from(intersectedOrderIds);
    }
  }

  const orderScope = options.orderScope ?? "all";
  if (orderScope === "mall" || orderScope === "otp") {
    const otpOrderIdSet = await loadUserOtpOrderIdSet(supabase, userId);
    const matchingOrderIds: string[] = [];
    const idPageSize = 1000;
    let idOffset = 0;
    while (true) {
      let idQuery = supabase.from("orders").select("id").eq("user_id", userId);
      if (options.status && options.status !== "all") {
        idQuery =
          options.status === "completed"
            ? idQuery.in("status", ["completed", "delivered"])
            : idQuery.eq("status", options.status);
      }
      if (options.paymentStatus && options.paymentStatus !== "all") {
        idQuery = idQuery.eq("payment_status", options.paymentStatus);
      }
      if (options.startDate) idQuery = idQuery.gte("created_at", options.startDate);
      if (options.endDate) idQuery = idQuery.lte("created_at", options.endDate);
      const customerEmailVal = options.customerEmail?.trim().toLowerCase();
      if (customerEmailVal) idQuery = idQuery.eq("customer_email", customerEmailVal);
      if (matchedSearchIds !== null) {
        idQuery = matchedSearchIds.length
          ? idQuery.in("id", matchedSearchIds)
          : idQuery.eq("id", "00000000-0000-0000-0000-000000000000");
      }
      if (matchedDeliveryIds !== null) {
        idQuery = matchedDeliveryIds.length
          ? idQuery.in("id", matchedDeliveryIds)
          : idQuery.eq("id", "00000000-0000-0000-0000-000000000000");
      }
      if (matchedProductSkuIds !== null) {
        idQuery = matchedProductSkuIds.length
          ? idQuery.in("id", matchedProductSkuIds)
          : idQuery.eq("id", "00000000-0000-0000-0000-000000000000");
      }
      const { data: idRows, error: idError } = await idQuery
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(idOffset, idOffset + idPageSize - 1);
      if (idError) throw new Error(getOrderErrorMessage(idError, "订单读取失败"));
      if (!Array.isArray(idRows) || idRows.length === 0) break;
      for (const row of idRows as Array<{ id?: string | null }>) {
        if (row.id) matchingOrderIds.push(String(row.id));
      }
      if (idRows.length < idPageSize) break;
      idOffset += idPageSize;
    }

    const mallIds: string[] = [];
    const otpIds: string[] = [];
    for (const id of matchingOrderIds) {
      if (otpOrderIdSet.has(id)) {
        otpIds.push(id);
      } else {
        mallIds.push(id);
      }
    }
    const scopeCounts = { mall: mallIds.length, otp: otpIds.length };
    const targetIds = orderScope === "otp" ? otpIds : mallIds;
    const pageIds = targetIds.slice(from, from + pageSize);
    if (pageIds.length === 0) {
      return { orders: [], count: targetIds.length, scopeCounts };
    }

    const runScopedFetch = (useLegacy: boolean) =>
      useLegacy
        ? supabase.from("orders").select(userOrderSelectLegacy).eq("user_id", userId).in("id", pageIds)
        : supabase.from("orders").select(userOrderSelect).eq("user_id", userId).in("id", pageIds);

    let scoped: { data: unknown[] | null; error: { code?: string | null; message?: string | null } | null } =
      await runScopedFetch(false);
    if (scoped.error && isValueAddedServiceSchemaMissing(scoped.error)) {
      scoped = await runScopedFetch(true);
    }
    if (scoped.error) throw new Error(getOrderErrorMessage(scoped.error, "订单读取失败"));

    const orderPosition = new Map(pageIds.map((id, idx) => [id, idx]));
    const scopedOrders = ((scoped.data ?? []) as unknown as Array<Record<string, unknown>>)
      .map(normalizeOrder)
      .sort((a, b) => (orderPosition.get(a.id) ?? 0) - (orderPosition.get(b.id) ?? 0))
      .map(sanitizeOrderForUser);
    return {
      orders: await attachBep20PaymentStates(supabase, scopedOrders),
      count: targetIds.length,
      scopeCounts,
    };
  }

  const runUserList = (useLegacy: boolean) => {
    let q = buildUserListQuery(useLegacy);
    if (matchedSearchIds !== null) {
      q = matchedSearchIds.length ? q.in("id", matchedSearchIds) : q.eq("id", "00000000-0000-0000-0000-000000000000");
    }
    if (matchedDeliveryIds !== null) {
      q = matchedDeliveryIds.length ? q.in("id", matchedDeliveryIds) : q.eq("id", "00000000-0000-0000-0000-000000000000");
    }
    if (matchedProductSkuIds !== null) {
      q = matchedProductSkuIds.length ? q.in("id", matchedProductSkuIds) : q.eq("id", "00000000-0000-0000-0000-000000000000");
    }
    return q.order("created_at", { ascending: false }).range(from, to);
  };

  let { data, error, count } = await runUserList(false);
  if (error && isValueAddedServiceSchemaMissing(error)) {
    const fallback = await runUserList(true);
    data = fallback.data;
    error = fallback.error;
    count = fallback.count;
  }

  if (error) throw new Error(getOrderErrorMessage(error, "订单读取失败"));

  const orders = ((data ?? []) as unknown as Array<Record<string, unknown>>)
    .map(normalizeOrder)
    .map(sanitizeOrderForUser);
  return {
    orders: await attachBep20PaymentStates(supabase, orders),
    count: count ?? 0,
  };
}
export async function getUserOrderByNo(
  supabase: SupabaseClient,
  userId: string,
  orderNo: string
) {
  const primary = await supabase
    .from("orders")
    .select(userOrderSelect)
    .eq("user_id", userId)
    .eq("order_no", orderNo)
    .maybeSingle();

  let data: Record<string, unknown> | null = primary.data as Record<string, unknown> | null;
  let error = primary.error;

  if (error && isValueAddedServiceSchemaMissing(error)) {
    const fallback = await supabase
      .from("orders")
      .select(userOrderSelectLegacy)
      .eq("user_id", userId)
      .eq("order_no", orderNo)
      .maybeSingle();
    data = fallback.data as Record<string, unknown> | null;
    error = fallback.error;
  }

  if (error) throw new Error(getOrderErrorMessage(error, "订单详情读取失败"));
  if (!data) return null;
  const [order] = await attachBep20PaymentStates(supabase, [
    sanitizeOrderForUser(normalizeOrder(data as unknown as Record<string, unknown>)),
  ]);
  return order;
}

function isAdminOrderExtendedSchemaMissing(error: { code?: string | null; message?: string | null } | null): boolean {
  if (!error) return false;
  if (isValueAddedServiceSchemaMissing(error)) return true;
  const text = `${error.code ?? ""} ${error.message ?? ""}`;
  return /coupon_code|original_total_amount|42703|PGRST204/i.test(text);
}

export async function listAdminOrders(
  supabase: SupabaseClient,
  options: {
    page?: number;
    pageSize?: number;
    status?: OrderStatus | "all";
    paymentStatus?: PaymentStatus | "all";
    deliveryType?: string;
    hasAddons?: boolean;
    hasCoupon?: boolean;
    startDate?: string;
    endDate?: string;
    sortBy?: "created_at" | "updated_at" | "total_amount";
    sortDirection?: "asc" | "desc";
    search?: string;
    attention?: "pending_orders" | "manual_delivery" | "auto_delivery_failed" | "inventory_shortage";
    includeRestrictedDeliveryColumns?: boolean;
  } = {}
): Promise<OrderListResult> {
  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(Math.max(options.pageSize ?? 20, 1), 100);
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const hasDeliveryAttention = Boolean(options.attention && options.attention !== "pending_orders");
  const ALLOWED_SORT_COLUMNS = new Set(["created_at", "updated_at", "total_amount", "paid_at", "status"]);
  const sortBy = options.sortBy && ALLOWED_SORT_COLUMNS.has(options.sortBy) ? options.sortBy : "created_at";
  const sortDirection = options.sortDirection === "asc" ? "asc" : "desc";

  const rawSearch = options.search?.trim() ?? "";
  const isUuidSearch = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawSearch);
  const cleanAdminSearchTerm = !isUuidSearch
    ? sanitizePostgrestSearchKeepUnderscore(rawSearch, 120)
    : "";

  // Also resolve orders by third-party payment platform order no. / payment session no. / payment no. / coupon redemption code / product name or SKU
  let matchedOrderIdsByPayment: string[] = [];
  let matchedOrderIdsByCoupon: string[] = [];
  let matchedOrderIdsByProduct: string[] = [];
  if (cleanAdminSearchTerm && cleanAdminSearchTerm.length >= 2 && !cleanAdminSearchTerm.includes("@")) {
    const likeTerm = `%${cleanAdminSearchTerm}%`;
    const escapedIlikeTerm = `%${escapeIlikePattern(cleanAdminSearchTerm, 120)}%`;
    const [sessionHits, paymentHits, couponRedemptionHits, orderItemHits, productHits] = await Promise.all([
      cleanAdminSearchTerm.length >= 4
        ? supabase
            .from("payment_sessions")
            .select("business_id")
            .eq("business_type", "order")
            .or(`provider_order_no.ilike.${likeTerm},provider_transaction_id.ilike.${likeTerm},session_no.ilike.${likeTerm}`)
            .limit(50)
        : Promise.resolve({ data: [] as Array<{ business_id?: string | null }> }),
      cleanAdminSearchTerm.length >= 4
        ? supabase
            .from("order_payments")
            .select("order_id")
            .or(`provider_trade_no.ilike.${likeTerm},payment_no.ilike.${likeTerm}`)
            .limit(50)
        : Promise.resolve({ data: [] as Array<{ order_id?: string | null }> }),
      cleanAdminSearchTerm.length >= 3
        ? Promise.resolve(
            supabase
              .from("coupon_redemptions")
              .select("order_id")
              .ilike("coupon_code", escapedIlikeTerm)
              .limit(50)
          ).catch(() => ({ data: [] as Array<{ order_id?: string | null }> }))
        : Promise.resolve({ data: [] as Array<{ order_id?: string | null }> }),
      Promise.resolve(
        supabase
          .from("order_items")
          .select("order_id,created_at")
          .or(`product_name.ilike.${likeTerm},product_slug.ilike.${likeTerm},sku_title.ilike.${likeTerm},sku_code.ilike.${likeTerm}`)
          .order("created_at", { ascending: false })
          .limit(120)
      ).catch(() => ({ data: [] as Array<{ order_id?: string | null }> })),
      Promise.resolve(
        supabase
          .from("products")
          .select("id")
          .or(`name.ilike.${likeTerm},slug.ilike.${likeTerm}`)
          .limit(30)
      ).catch(() => ({ data: [] as Array<{ id?: string | null }> })),
    ]);
    const paymentIdSet = new Set<string>();
    for (const row of (sessionHits?.data ?? []) as Array<{ business_id?: string | null }>) {
      if (row.business_id) paymentIdSet.add(row.business_id);
    }
    for (const row of (paymentHits?.data ?? []) as Array<{ order_id?: string | null }>) {
      if (row.order_id) paymentIdSet.add(row.order_id);
    }
    matchedOrderIdsByPayment = Array.from(paymentIdSet);

    const couponIdSet = new Set<string>();
    for (const row of (couponRedemptionHits?.data ?? []) as Array<{ order_id?: string | null }>) {
      if (row.order_id) couponIdSet.add(row.order_id);
    }
    matchedOrderIdsByCoupon = Array.from(couponIdSet);

    const uuidRegex = /^[0-9a-f-]{36}$/i;
    const productOrderIdSet = new Set<string>();
    for (const row of (orderItemHits?.data ?? []) as Array<{ order_id?: string | null }>) {
      if (row.order_id && uuidRegex.test(row.order_id)) productOrderIdSet.add(row.order_id);
    }
    const matchedProductIds = Array.from(
      new Set(
        ((productHits?.data ?? []) as Array<{ id?: string | null }>)
          .map((row) => (typeof row.id === "string" ? row.id.trim() : ""))
          .filter((id) => uuidRegex.test(id))
      )
    );
    if (matchedProductIds.length > 0) {
      const productLinkedItems = await Promise.resolve(
        supabase
          .from("order_items")
          .select("order_id,created_at")
          .in("product_id", matchedProductIds)
          .order("created_at", { ascending: false })
          .limit(120)
      ).catch(() => ({ data: [] as Array<{ order_id?: string | null }> }));
      for (const row of (productLinkedItems?.data ?? []) as Array<{ order_id?: string | null }>) {
        if (row.order_id && uuidRegex.test(row.order_id)) productOrderIdSet.add(row.order_id);
      }
    }
    matchedOrderIdsByProduct = Array.from(productOrderIdSet).slice(0, 120);
  }
  const relatedUuidRegex = /^[0-9a-f-]{36}$/i;
  const matchedOrderIdsByRelated = Array.from(
    new Set([...matchedOrderIdsByPayment, ...matchedOrderIdsByCoupon, ...matchedOrderIdsByProduct])
  )
    .filter((id) => relatedUuidRegex.test(id))
    .slice(0, 120);

  const runAdminList = (legacyMode: boolean) => {
    const baseSelect = legacyMode
      ? (options.includeRestrictedDeliveryColumns === false ? adminAuthenticatedOrderSelectLegacy : adminOrderSelectLegacy)
      : (options.includeRestrictedDeliveryColumns === false ? adminAuthenticatedOrderSelect : adminOrderSelect);
    const select = hasDeliveryAttention
      ? `${baseSelect},attention_deliveries:order_deliveries!inner(order_id,delivery_status,delivery_type,failure_reason)`
      : baseSelect;
    let query = supabase.from("orders").select(select, { count: "exact" });

    if (options.attention === "pending_orders") {
      query = query.eq("payment_status", "paid").in("status", ["paid", "processing"]);
    }
    if (options.status && options.status !== "all") {
      query = options.status === "completed" ? query.in("status", ["completed", "delivered"]) : query.eq("status", options.status);
    }
    if (options.paymentStatus && options.paymentStatus !== "all") {
      query = query.eq("payment_status", options.paymentStatus);
    }
    if (options.deliveryType && options.deliveryType !== "all") {
      query = query.eq("delivery_type", options.deliveryType);
    }
    if (!legacyMode && typeof options.hasAddons === "boolean") {
      query = options.hasAddons ? query.gt("addon_amount", 0) : query.eq("addon_amount", 0);
    }
    let noCouponOrClause: string | null = null;
    if (typeof options.hasCoupon === "boolean") {
      if (legacyMode) {
        query = options.hasCoupon ? query.gt("discount_amount", 0) : query.eq("discount_amount", 0);
      } else if (options.hasCoupon) {
        query = query.not("coupon_code", "is", null).neq("coupon_code", "");
      } else {
        // Match both NULL and empty-string coupon_code; combined with search via single top-level `.or(...)`
        noCouponOrClause = "coupon_code.is.null,coupon_code.eq.";
      }
    }
    const { startIso: resolvedStartDate, endIso: resolvedEndDate } = resolveAdminDateRangeBounds(
      options.startDate,
      options.endDate
    );
    if (resolvedStartDate) query = query.gte("created_at", resolvedStartDate);
    if (resolvedEndDate) query = query.lte("created_at", resolvedEndDate);

    if (options.attention === "manual_delivery") {
      query = query
        .eq("payment_status", "paid")
        .in("status", [...ACTIVE_DELIVERY_ATTENTION_ORDER_STATUSES])
        .eq("attention_deliveries.delivery_status", "pending")
        .or(MANUAL_DELIVERY_POSTGREST_OR, { foreignTable: "attention_deliveries" });
    }
    if (options.attention === "auto_delivery_failed") {
      query = query
        .eq("payment_status", "paid")
        .in("status", [...ACTIVE_DELIVERY_ATTENTION_ORDER_STATUSES])
        .eq("attention_deliveries.delivery_status", "failed")
        .in("attention_deliveries.delivery_type", [...AUTO_DELIVERY_TYPES]);
    }
    if (options.attention === "inventory_shortage") {
      query = query
        .eq("payment_status", "paid")
        .in("status", [...ACTIVE_DELIVERY_ATTENTION_ORDER_STATUSES])
        .eq("attention_deliveries.delivery_status", "failed")
        .or(INVENTORY_SHORTAGE_POSTGREST_OR, { foreignTable: "attention_deliveries" });
    }

    let searchOrClause: string | null = null;
    if (isUuidSearch) {
      searchOrClause = `id.eq.${rawSearch},user_id.eq.${rawSearch},order_no.ilike.%${rawSearch}%`;
    } else if (cleanAdminSearchTerm) {
      const orClauses = [
        `order_no.ilike.%${cleanAdminSearchTerm}%`,
        `customer_email.ilike.%${cleanAdminSearchTerm}%`,
      ];
      if (!legacyMode) {
        orClauses.push(`coupon_code.ilike.%${cleanAdminSearchTerm}%`);
      }
      if (matchedOrderIdsByRelated.length > 0) {
        orClauses.push(`id.in.(${matchedOrderIdsByRelated.join(",")})`);
      }
      searchOrClause = orClauses.join(",");
    }

    if (noCouponOrClause && searchOrClause) {
      query = query.or(`and(or(${noCouponOrClause}),or(${searchOrClause}))`);
    } else if (noCouponOrClause) {
      query = query.or(noCouponOrClause);
    } else if (searchOrClause) {
      query = query.or(searchOrClause);
    }

    return query
      .order(sortBy, { ascending: sortDirection === "asc" })
      .range(from, to);
  };

  let { data, error, count } = await runAdminList(false);
  if (error && isAdminOrderExtendedSchemaMissing(error)) {
    if (options.hasAddons === true) {
      return { orders: [], count: 0 };
    }
    const fallback = await runAdminList(true);
    data = fallback.data;
    error = fallback.error;
    count = fallback.count;
  }

  if (error) throw new Error(getOrderErrorMessage(error, "订单读取失败"));

  return {
    orders: ((data ?? []) as unknown as Array<Record<string, unknown>>).map(normalizeOrder),
    count: count ?? 0,
  };
}




