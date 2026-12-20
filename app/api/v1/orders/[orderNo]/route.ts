import { NextRequest, NextResponse } from "next/server";

import {
  authenticateAgentV1Request,
  v1JsonError,
  v1RateLimitError,
  v1SuccessHeaders,
} from "@/lib/auth/agent-v1-auth";
import { sanitizeCustomerDeliveryText } from "@/lib/orders/sanitize-customer-delivery";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";
import {
  normalizeB2bDeliveryType,
  sanitizeB2bDeliveryContent,
  sanitizeB2bLogistics,
  sanitizeB2bText,
} from "@/lib/v1/b2b-catalog-sanitizer.mjs";

export const dynamic = "force-dynamic";

const BLOCKED_ORDER_STATUSES = new Set(["cancelled", "expired", "failed", "refunded"]);
const ORDER_SELECT =
  "id, order_no, status, payment_status, fulfillment_status, total_amount, currency, paid_at, created_at, updated_at, shipping_address, order_items(id, product_id, sku_id, product_name, sku_title, quantity, unit_price, line_total, delivery_type, delivery_status), order_deliveries(id, order_item_id, delivery_status, delivery_note, delivered_at)";

type RouteContext = {
  params: Promise<{
    orderNo: string;
  }>;
};

function toSafeMoney(value: unknown): number {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return 0;
  return Number(n.toFixed(2));
}

function toSafeQuantity(value: unknown): number {
  const n = Number(value ?? 1);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.trunc(n);
}

export async function GET(request: NextRequest, context: RouteContext) {
  const ipLimit = checkRateLimit("catalog_read", `v1_order:${getRequestSourceKey(request)}`);
  if (!ipLimit.allowed) {
    return v1RateLimitError(ipLimit, "Too many requests from this IP. Please retry later.");
  }

  try {
    const auth = await authenticateAgentV1Request(request, { requireMerchantCredentials: true });
    if (!auth.ok) return auth.response;

    const { orderNo } = await context.params;
    const normalizedOrderNo = String(orderNo ?? "").trim();
    if (!normalizedOrderNo || normalizedOrderNo.length > 80 || !/^[A-Za-z0-9._:-]+$/.test(normalizedOrderNo)) {
      return v1JsonError(400, "Invalid order number");
    }

    let { data: order, error } = await auth.reader
      .from("orders")
      .select(ORDER_SELECT)
      .eq("order_no", normalizedOrderNo)
      .eq("user_id", auth.userId)
      .maybeSingle();

    if (error) {
      return v1JsonError(500, "Failed to query order");
    }

    // Fallback to uppercase order_no lookup for caller convenience (e.g. jl2026... -> JL2026...).
    if (!order && normalizedOrderNo.toUpperCase() !== normalizedOrderNo) {
      const upperRes = await auth.reader
        .from("orders")
        .select(ORDER_SELECT)
        .eq("order_no", normalizedOrderNo.toUpperCase())
        .eq("user_id", auth.userId)
        .maybeSingle();
      if (upperRes.error) {
        return v1JsonError(500, "Failed to query order");
      }
      order = upperRes.data;
    }

    if (!order) {
      return v1JsonError(404, "Order not found");
    }

    const orderRow = order as Record<string, unknown>;
    const rawItems = Array.isArray(orderRow.order_items)
      ? [...(orderRow.order_items as Array<Record<string, unknown>>)]
      : [];
    const rawDeliveries = Array.isArray(orderRow.order_deliveries)
      ? [...(orderRow.order_deliveries as Array<Record<string, unknown>>)]
      : [];

    rawItems.sort((a, b) => String(a.id ?? "").localeCompare(String(b.id ?? "")));
    rawDeliveries.sort((a, b) => {
      const aTime = a.delivered_at ? String(a.delivered_at) : "";
      const bTime = b.delivered_at ? String(b.delivered_at) : "";
      const timeCmp = aTime.localeCompare(bTime);
      return timeCmp !== 0 ? timeCmp : String(a.id ?? "").localeCompare(String(b.id ?? ""));
    });

    const orderStatusLower = String(orderRow.status ?? "").trim().toLowerCase();
    const paymentStatusLower = String(orderRow.payment_status ?? "").trim().toLowerCase();
    const isBlockedOrderStatus = BLOCKED_ORDER_STATUSES.has(orderStatusLower);
    const isEffectivePaid =
      (paymentStatusLower === "paid" || paymentStatusLower === "partially_refunded") &&
      !isBlockedOrderStatus;

    const deliveredRows = isEffectivePaid
      ? rawDeliveries.filter((d) => String(d.delivery_status ?? "").toLowerCase() === "delivered")
      : [];

    const secretByDeliveryId = new Map<string, string>();
    const deliveredIds = deliveredRows.map((d) => String(d.id ?? "").trim()).filter(Boolean);
    if (deliveredIds.length > 0) {
      const { data: secrets, error: secErr } = await auth.reader
        .from("digital_delivery_secrets")
        .select("delivery_id, content")
        .in("delivery_id", deliveredIds);
      if (secErr) {
        return v1JsonError(500, "Failed to load delivery credentials");
      }
      for (const s of (secrets ?? []) as Array<{ delivery_id?: unknown; content?: unknown }>) {
        const did = String(s.delivery_id ?? "").trim();
        const rawContent = typeof s.content === "string" ? s.content : null;
        const firstPass = sanitizeCustomerDeliveryText(rawContent);
        const sanitized = sanitizeB2bDeliveryContent(firstPass);
        if (did && sanitized) {
          secretByDeliveryId.set(did, sanitized);
        }
      }
    }

    const deliveries = deliveredRows.map((d) => {
      const did = String(d.id ?? "");
      return {
        id: did,
        order_item_id: d.order_item_id ? String(d.order_item_id) : null,
        delivery_status: "delivered",
        content: secretByDeliveryId.get(did) ?? null,
        delivery_note: typeof d.delivery_note === "string" ? sanitizeB2bText(d.delivery_note) : null,
        delivered_at: d.delivered_at ? String(d.delivered_at) : null,
      };
    });

    const cards = deliveries
      .map((d) => d.content)
      .filter((c): c is string => typeof c === "string" && c.length > 0);

    const items = rawItems.map((it) => {
      const hasRawSkuTitle =
        it.sku_title !== null && it.sku_title !== undefined && String(it.sku_title).trim() !== "";
      return {
        id: String(it.id ?? ""),
        product_id: it.product_id ? String(it.product_id) : null,
        sku_id: it.sku_id ? String(it.sku_id) : null,
        product_name: sanitizeB2bText(String(it.product_name ?? "")) ?? "标准商品",
        sku_title: hasRawSkuTitle ? sanitizeB2bText(String(it.sku_title)) ?? "标准规格" : null,
        quantity: toSafeQuantity(it.quantity),
        unit_price: toSafeMoney(it.unit_price),
        line_total: toSafeMoney(it.line_total),
        delivery_type: normalizeB2bDeliveryType(it.delivery_type),
        delivery_status: it.delivery_status ? String(it.delivery_status) : "pending",
      };
    });

    const logistics = isEffectivePaid ? sanitizeB2bLogistics(orderRow.shipping_address) : null;

    return NextResponse.json(
      {
        code: 200,
        message: "success",
        timestamp: Date.now(),
        data: {
          id: String(orderRow.id ?? ""),
          order_no: String(orderRow.order_no ?? ""),
          status: String(orderRow.status ?? ""),
          payment_status: String(orderRow.payment_status ?? ""),
          fulfillment_status: String(orderRow.fulfillment_status ?? ""),
          total_amount: toSafeMoney(orderRow.total_amount),
          currency: String(orderRow.currency ?? "CNY"),
          paid_at: orderRow.paid_at ? String(orderRow.paid_at) : null,
          created_at: orderRow.created_at ? String(orderRow.created_at) : null,
          updated_at: orderRow.updated_at ? String(orderRow.updated_at) : null,
          items,
          cards,
          deliveries,
          logistics,
        },
      },
      {
        headers: {
          "Cache-Control": "no-store",
          ...v1SuccessHeaders(auth.rateLimit),
        },
      }
    );
  } catch (err: unknown) {
    console.error("[V1Order] lookup error", err instanceof Error ? err.message : String(err));
    return v1JsonError(500, "Internal server error");
  }
}
