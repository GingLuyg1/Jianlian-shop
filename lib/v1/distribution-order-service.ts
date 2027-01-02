import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { sanitizeCustomerDeliveryText } from "@/lib/orders/sanitize-customer-delivery";
import { applyTgCodeProxiesToDeliveries } from "@/lib/tg-code/proxy-service";
import { executeAcgSharedTrade } from "@/lib/shared-protocol/acg-faka-trade";
import type { AgentPricingConfig } from "@/lib/v1/agent-pricing.mjs";
import { dispatchAgentWebhookForOrder } from "@/lib/v1/agent-webhook-service";
import {
  normalizeB2bDeliveryType,
  sanitizeB2bDeliveryContent,
  sanitizeB2bLogistics,
  sanitizeB2bText,
} from "@/lib/v1/b2b-catalog-sanitizer.mjs";

const BLOCKED_ORDER_STATUSES = new Set(["cancelled", "expired", "failed", "refunded"]);
export const AGENT_ORDER_SELECT =
  "id, order_no, status, payment_status, fulfillment_status, total_amount, currency, paid_at, created_at, updated_at, client_request_id, shipping_address, order_items(id, product_id, sku_id, product_name, sku_title, quantity, unit_price, line_total, delivery_type, delivery_status), order_deliveries(id, order_item_id, delivery_status, delivery_note, delivered_at)";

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

export function extractMerchantRequestNo(clientRequestId: unknown): string | null {
  const raw = String(clientRequestId ?? "").trim();
  if (!raw) return null;
  if (
    raw.startsWith("acg_shared:") ||
    raw.startsWith("v1_rest:") ||
    raw.startsWith("dujiao_upstream:")
  ) {
    return raw.split(":").slice(2).join(":") || null;
  }
  return null;
}

export function serializeAgentOrderRow(
  orderRow: Record<string, unknown>,
  secretByDeliveryId: Map<string, string>,
  options?: { includeDeliveries?: boolean }
) {
  const includeDeliveries = options?.includeDeliveries !== false;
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

  const deliveredRows =
    includeDeliveries && isEffectivePaid
      ? rawDeliveries.filter((d) => String(d.delivery_status ?? "").toLowerCase() === "delivered")
      : [];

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

  return {
    id: String(orderRow.id ?? ""),
    order_no: String(orderRow.order_no ?? ""),
    request_no: extractMerchantRequestNo(orderRow.client_request_id),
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
  };
}

export async function loadSanitizedSecretMap(
  service: SupabaseClient,
  orderRows: Array<Record<string, unknown>>
): Promise<{ ok: true; map: Map<string, string> } | { ok: false }> {
  const deliveredIds: string[] = [];
  for (const row of orderRows) {
    const orderStatusLower = String(row.status ?? "").trim().toLowerCase();
    const paymentStatusLower = String(row.payment_status ?? "").trim().toLowerCase();
    const isEffectivePaid =
      (paymentStatusLower === "paid" || paymentStatusLower === "partially_refunded") &&
      !BLOCKED_ORDER_STATUSES.has(orderStatusLower);
    if (!isEffectivePaid) continue;
    const rawDeliveries = Array.isArray(row.order_deliveries)
      ? (row.order_deliveries as Array<Record<string, unknown>>)
      : [];
    for (const d of rawDeliveries) {
      if (String(d.delivery_status ?? "").toLowerCase() === "delivered" && d.id) {
        deliveredIds.push(String(d.id).trim());
      }
    }
  }

  const secretByDeliveryId = new Map<string, string>();
  if (deliveredIds.length === 0) {
    return { ok: true, map: secretByDeliveryId };
  }

  const uniqueIds = Array.from(new Set(deliveredIds));
  const rawEntries: Array<{ deliveryId: string; content: string | null }> = [];
  for (let i = 0; i < uniqueIds.length; i += 200) {
    const slice = uniqueIds.slice(i, i + 200);
    const { data: secrets, error } = await service
      .from("digital_delivery_secrets")
      .select("delivery_id, content")
      .in("delivery_id", slice);
    if (error) return { ok: false };
    for (const s of (secrets ?? []) as Array<{ delivery_id?: unknown; content?: unknown }>) {
      const did = String(s.delivery_id ?? "").trim();
      const rawContent = typeof s.content === "string" ? s.content : null;
      if (did) rawEntries.push({ deliveryId: did, content: rawContent });
    }
  }
  const proxiedMap = await applyTgCodeProxiesToDeliveries(service, rawEntries);
  for (const entry of rawEntries) {
    const proxied = proxiedMap.get(entry.deliveryId) ?? entry.content;
    const sanitized = sanitizeB2bDeliveryContent(sanitizeCustomerDeliveryText(proxied));
    if (sanitized) {
      secretByDeliveryId.set(entry.deliveryId, sanitized);
    }
  }

  return { ok: true, map: secretByDeliveryId };
}

export async function listAgentOrders(
  service: SupabaseClient,
  userId: string,
  filters: {
    page: number;
    pageSize: number;
    status?: string;
    paymentStatus?: string;
    orderNo?: string;
    createdFrom?: string;
    createdTo?: string;
    includeDeliveries?: boolean;
  }
) {
  const from = (filters.page - 1) * filters.pageSize;
  const to = from + filters.pageSize - 1;

  let query = service
    .from("orders")
    .select(AGENT_ORDER_SELECT, { count: "exact" })
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .range(from, to);

  if (filters.status) {
    query = query.eq("status", filters.status);
  }
  if (filters.paymentStatus) {
    query = query.eq("payment_status", filters.paymentStatus);
  }
  if (filters.orderNo) {
    query = query.eq("order_no", filters.orderNo);
  }
  if (filters.createdFrom) {
    query = query.gte("created_at", filters.createdFrom);
  }
  if (filters.createdTo) {
    query = query.lte("created_at", filters.createdTo);
  }

  const { data, error, count } = await query;
  if (error) {
    return { ok: false as const, error: "Failed to list orders" };
  }

  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const includeDeliveries = filters.includeDeliveries === true;
  const secretRes = includeDeliveries
    ? await loadSanitizedSecretMap(service, rows)
    : { ok: true as const, map: new Map<string, string>() };
  if (!secretRes.ok) {
    return { ok: false as const, error: "Failed to load delivery credentials" };
  }

  const total = Math.max(0, Number(count ?? rows.length) || 0);
  const totalPages = total === 0 ? 0 : Math.ceil(total / filters.pageSize);
  const items = rows.map((row) =>
    serializeAgentOrderRow(row, secretRes.map, { includeDeliveries })
  );

  return {
    ok: true as const,
    data: {
      page: filters.page,
      page_size: filters.pageSize,
      total,
      total_pages: totalPages,
      has_more: filters.page * filters.pageSize < total,
      items,
    },
  };
}

export async function executeDistributionOrder(
  service: SupabaseClient,
  input: {
    channel: "v1_rest" | "dujiao_upstream";
    userId: string;
    email: string | null;
    appId: string;
    balance: number;
    productCode: string;
    race: string;
    quantity: number;
    contact: string;
    requestNo: string;
    formInput?: Record<string, unknown> | null;
    overrideCallbackUrl?: string | null;
    pricingConfig?: AgentPricingConfig | null;
  }
) {
  return executeAcgSharedTrade(service, {
    userId: input.userId,
    email: input.email,
    appId: input.appId,
    balance: input.balance,
    sharedCode: input.productCode,
    race: input.race,
    num: input.quantity,
    contact: input.contact,
    requestNo: input.requestNo,
    formInput: input.formInput ?? null,
    allowManualAndShipping: input.channel !== "dujiao_upstream",
    pricingConfig: input.pricingConfig ?? null,
    channelPrefix: input.channel,
    onDelivered: ({ orderId, orderNo }) => {
      void dispatchAgentWebhookForOrder(service, {
        userId: input.userId,
        orderId,
        orderNo,
        eventType: "order.delivered",
        overrideCallbackUrl: input.overrideCallbackUrl,
      }).catch(() => undefined);
    },
    onRefunded: ({ orderId, orderNo, amount, reason }) => {
      void dispatchAgentWebhookForOrder(service, {
        userId: input.userId,
        orderId,
        orderNo,
        eventType: "order.refunded",
        overrideCallbackUrl: input.overrideCallbackUrl,
        refundAmount: amount,
        reason,
      }).catch(() => undefined);
    },
  });
}
