import "server-only";

import { createHash, randomBytes, timingSafeEqual } from "crypto";

import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { isValueAddedServiceSchemaMissing } from "@/lib/addons/value-added-service";
import {
  detectEquivalentSplitFulfillment,
  isOrderEligibleForWhiteLabelReceipt,
  type WhiteLabelReceiptSplitFulfillment,
} from "@/lib/orders/white-label-receipt";
import { sanitizePublicSkuCode, toPublicProductSlug } from "@/lib/products/public-slug.mjs";

export type PublicOrderDeliveryItem = {
  id: string;
  orderItemId: string | null;
  deliveryType: string | null;
  deliveryStatus: string;
  content: string | null;
  deliveryNote: string | null;
  deliveredAt: string | null;
};

export type PublicOrderLookupResult = {
  orderNo: string;
  status: string;
  paymentStatus: string;
  paymentMethod?: string | null;
  deliveryStatus: string;
  subtotal?: number;
  addonAmount?: number;
  discountAmount?: number;
  refundedAmount?: number;
  totalAmount: number;
  currency: string;
  customerEmail?: string | null;
  paidAt?: string | null;
  deliveredAt?: string | null;
  createdAt: string;
  updatedAt: string;
  items: Array<{
    productName: string;
    productSlug?: string | null;
    skuTitle: string | null;
    skuCode: string | null;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  deliveries?: PublicOrderDeliveryItem[];
  receiptSplitFulfillment?: WhiteLabelReceiptSplitFulfillment | null;
};

const ORDER_LOOKUP_SELECT = `
  id,order_no,status,payment_status,payment_method,subtotal,addon_amount,discount_amount,refunded_amount,total_amount,currency,paid_at,created_at,updated_at,
  order_query_token_hash,order_query_token_expires_at,order_query_token_revoked_at,
  order_items(product_name,product_slug,sku_title,sku_code,quantity,unit_price,line_total,delivery_status),
  order_deliveries(delivery_status,delivered_at,delivery_note)
`;

const ORDER_LOOKUP_SELECT_LEGACY = `
  id,order_no,status,payment_status,payment_method,subtotal,discount_amount,refunded_amount,total_amount,currency,paid_at,created_at,updated_at,
  order_query_token_hash,order_query_token_expires_at,order_query_token_revoked_at,
  order_items(product_name,product_slug,sku_title,sku_code,quantity,unit_price,line_total,delivery_status),
  order_deliveries(delivery_status,delivered_at,delivery_note)
`;

const ORDER_EMAIL_LOOKUP_SELECT = `
  id,order_no,status,payment_status,payment_method,subtotal,addon_amount,discount_amount,refunded_amount,total_amount,currency,paid_at,created_at,updated_at,
  order_items(product_name,product_slug,sku_title,sku_code,quantity,unit_price,line_total,delivery_status),
  order_deliveries(delivery_status,delivered_at,delivery_note)
`;

const ORDER_EMAIL_LOOKUP_SELECT_LEGACY = `
  id,order_no,status,payment_status,payment_method,subtotal,discount_amount,refunded_amount,total_amount,currency,paid_at,created_at,updated_at,
  order_items(product_name,product_slug,sku_title,sku_code,quantity,unit_price,line_total,delivery_status),
  order_deliveries(delivery_status,delivered_at,delivery_note)
`;

export function generateOrderQueryToken() {
  return randomBytes(24).toString("base64url");
}

export function hashOrderQueryToken(token: string) {
  return createHash("sha256").update(token.trim()).digest("hex");
}

export function verifyOrderQueryToken(inputToken: string, expectedHash: string | null | undefined) {
  if (!inputToken.trim() || !expectedHash) return false;
  const inputHash = hashOrderQueryToken(inputToken);
  const left = Buffer.from(inputHash, "hex");
  const right = Buffer.from(expectedHash, "hex");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function maskOrderLookupValue(value: string | null | undefined) {
  if (!value) return null;
  if (value.length <= 4) return "****";
  return `${value.slice(0, 2)}****${value.slice(-2)}`;
}

function normalizeNumber(value: unknown) {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount) ? Math.round(amount * 100) / 100 : 0;
}

function normalizeOrder(
  row: Record<string, any>,
  options: { verifiedEmail?: string | null } = {}
): PublicOrderLookupResult {
  const items = Array.isArray(row.order_items) ? row.order_items : [];
  const deliveries = Array.isArray(row.order_deliveries) ? row.order_deliveries : [];
  const deliveryStatus =
    items.find((item: Record<string, unknown>) => item.delivery_status)?.delivery_status ??
    deliveries.find((item: Record<string, unknown>) => item.delivery_status)?.delivery_status ??
    "pending";
  const deliveredTimestamps = deliveries
    .map((d: Record<string, unknown>) => (typeof d?.delivered_at === "string" ? d.delivered_at.trim() : ""))
    .filter((value: string) => Boolean(value) && !Number.isNaN(Date.parse(value)))
    .sort((a: string, b: string) => Date.parse(b) - Date.parse(a));
  const deliveredAt = deliveredTimestamps[0] ?? null;

  const normalizedItems = items.map((item: Record<string, unknown>) => ({
    productName: String(item.product_name ?? "订单商品"),
    productSlug: item.product_slug ? toPublicProductSlug(String(item.product_slug)) : null,
    skuTitle: item.sku_title ? String(item.sku_title) : null,
    skuCode: sanitizePublicSkuCode(item.sku_code ? String(item.sku_code) : null),
    quantity: Number(item.quantity ?? 1),
    unitPrice: normalizeNumber(item.unit_price),
    lineTotal: normalizeNumber(item.line_total),
  }));
  const eligibleForReceipt = isOrderEligibleForWhiteLabelReceipt(
    {
      payment_status: row.payment_status,
      status: row.status,
      paid_at: row.paid_at,
      total_amount: row.total_amount,
      refunded_amount: row.refunded_amount,
    },
    { allowRefunded: false }
  );
  const rawDeliveryNotes = eligibleForReceipt
    ? deliveries
        .filter((d: Record<string, unknown>) => {
          const st = String(d?.delivery_status ?? "").trim().toLowerCase();
          return st === "delivered" || st === "completed";
        })
        .sort((a: Record<string, unknown>, b: Record<string, unknown>) => {
          const ta = typeof a?.delivered_at === "string" ? Date.parse(a.delivered_at) : 0;
          const tb = typeof b?.delivered_at === "string" ? Date.parse(b.delivered_at) : 0;
          return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
        })
        .map((d: Record<string, unknown>) => (typeof d?.delivery_note === "string" ? d.delivery_note.trim() : ""))
        .filter(Boolean)
    : [];
  const receiptSplitFulfillment =
    rawDeliveryNotes.length > 0
      ? detectEquivalentSplitFulfillment({ items: normalizedItems }, rawDeliveryNotes)
      : null;

  return {
    orderNo: String(row.order_no ?? ""),
    status: String(row.status ?? ""),
    paymentStatus: String(row.payment_status ?? ""),
    paymentMethod: row.payment_method ? String(row.payment_method) : null,
    deliveryStatus: String(deliveryStatus ?? "pending"),
    subtotal: normalizeNumber(row.subtotal),
    addonAmount: normalizeNumber(row.addon_amount),
    discountAmount: normalizeNumber(row.discount_amount),
    refundedAmount: normalizeNumber(row.refunded_amount),
    totalAmount: normalizeNumber(row.total_amount),
    currency: String(row.currency ?? "CNY"),
    ...(options.verifiedEmail ? { customerEmail: options.verifiedEmail } : {}),
    paidAt: row.paid_at ? String(row.paid_at) : null,
    deliveredAt,
    createdAt: String(row.created_at ?? ""),
    updatedAt: String(row.updated_at ?? ""),
    items: normalizedItems,
    ...(receiptSplitFulfillment ? { receiptSplitFulfillment } : {}),
  };
}

export async function lookupGuestOrder(orderNo: string, token: string) {
  const normalizedOrderNo = orderNo.trim();
  const normalizedToken = token.trim();
  if (!normalizedOrderNo || !normalizedToken) {
    return { ok: false as const, reason: "invalid" };
  }

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return { ok: false as const, reason: "unavailable" };
  }

  const primary = await service
    .from("orders")
    .select(ORDER_LOOKUP_SELECT)
    .eq("order_no", normalizedOrderNo)
    .maybeSingle();

  let data: Record<string, unknown> | null = primary.data as Record<string, unknown> | null;
  let error = primary.error;

  if (error && isValueAddedServiceSchemaMissing(error)) {
    const fallback = await service
      .from("orders")
      .select(ORDER_LOOKUP_SELECT_LEGACY)
      .eq("order_no", normalizedOrderNo)
      .maybeSingle();
    data = fallback.data as Record<string, unknown> | null;
    error = fallback.error;
  }

  if (error || !data) {
    return { ok: false as const, reason: "invalid" };
  }

  const row = data as Record<string, any>;
  const revoked = Boolean(row.order_query_token_revoked_at);
  const expired = row.order_query_token_expires_at
    ? new Date(row.order_query_token_expires_at).getTime() <= Date.now()
    : false;
  if (revoked || expired || !verifyOrderQueryToken(normalizedToken, row.order_query_token_hash)) {
    return { ok: false as const, reason: "invalid" };
  }

  return { ok: true as const, order: normalizeOrder(row) };
}

const STRICT_EMAIL_REGEX = /^[^\s@%\\]+@[^\s@%\\]+\.[^\s@%\\]+$/;

export async function lookupGuestOrdersByEmail(email: string) {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || normalizedEmail.length > 254 || !STRICT_EMAIL_REGEX.test(normalizedEmail)) {
    return { ok: false as const, reason: "invalid" };
  }

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return { ok: false as const, reason: "unavailable" };
  }

  const primary = await service
    .from("orders")
    .select(ORDER_EMAIL_LOOKUP_SELECT)
    .eq("customer_email", normalizedEmail)
    .order("created_at", { ascending: false })
    .limit(20);

  let data: Array<Record<string, unknown>> | null = primary.data as Array<Record<string, unknown>> | null;
  let error = primary.error;

  if (error && isValueAddedServiceSchemaMissing(error)) {
    const fallback = await service
      .from("orders")
      .select(ORDER_EMAIL_LOOKUP_SELECT_LEGACY)
      .eq("customer_email", normalizedEmail)
      .order("created_at", { ascending: false })
      .limit(20);
    data = fallback.data as Array<Record<string, unknown>> | null;
    error = fallback.error;
  }

  if (error) {
    return { ok: false as const, reason: "unavailable" };
  }

  const rows = Array.isArray(data) ? (data as Array<Record<string, any>>) : [];
  return {
    ok: true as const,
    orders: rows.map((row) => normalizeOrder(row, { verifiedEmail: normalizedEmail })),
  };
}
