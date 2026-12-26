import "server-only";

import { normalizeOrderItemDeliveryType } from "@/lib/orders/order-fulfillment-status";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export type GuestDeliveryRow = {
  order_no: string;
  order_status: string;
  payment_status: string;
  product_name: string | null;
  delivery_id: string | null;
  delivery_status: string | null;
  delivery_type: string | null;
  delivered_at: string | null;
  viewed_at: string | null;
  masked_content: string | null;
  content: string | null;
  delivery_note: string | null;
};

export type GuestFulfillmentRow = {
  order_item_id: string;
  product_name: string | null;
  delivery_status: string | null;
  delivery_type: string | null;
  quantity: number | null;
  delivered_quantity: number | null;
  delivered_at: string | null;
  masked_content: string | null;
  content: string | null;
  delivery_note: string | null;
};

function maskDeliverySecret(content: string | null): string | null {
  const trimmed = String(content ?? "").trim();
  if (!trimmed) return null;
  if (trimmed.length <= 8) return "••••••••";
  return `${trimmed.slice(0, 4)} •••• ${trimmed.slice(-4)}`;
}

async function loadOwnedPaidOrder(userId: string, orderNo: string) {
  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return { ok: false as const, status: 503, error: "交付服务暂不可用，请稍后重试" };
  }

  const { data: order, error } = await service
    .from("orders")
    .select("id,order_no,user_id,status,payment_status")
    .eq("order_no", orderNo.trim())
    .eq("user_id", userId)
    .maybeSingle();

  if (error || !order) {
    return { ok: false as const, status: 404, error: "订单不存在或无权查看" };
  }
  if (!["paid", "partially_refunded"].includes(String(order.payment_status ?? ""))) {
    return { ok: false as const, status: 403, error: "订单未支付，不能查看交付内容" };
  }
  if (["cancelled", "expired", "failed", "refunded"].includes(String(order.status ?? ""))) {
    return { ok: false as const, status: 403, error: "当前订单状态不允许查看交付内容" };
  }

  return { ok: true as const, service, order };
}

/**
 * Loads delivery records for a guest order ONLY AFTER `hasGuestOrderAccess(request, userId, orderNo)`
 * has verified the HMAC-signed HttpOnly session cookie.
 */
export async function loadVerifiedGuestDelivery(userId: string, orderNo: string): Promise<
  | { ok: true; rows: GuestDeliveryRow[] }
  | { ok: false; status: number; error: string }
> {
  const owned = await loadOwnedPaidOrder(userId, orderNo);
  if (!owned.ok) return owned;

  const { service, order } = owned;
  const nowIso = new Date().toISOString();

  await service
    .from("order_deliveries")
    .update({ viewed_at: nowIso })
    .eq("order_id", order.id)
    .eq("user_id", userId)
    .eq("delivery_status", "delivered")
    .is("viewed_at", null);

  const [{ data: items }, { data: deliveries }] = await Promise.all([
    service
      .from("order_items")
      .select("id,product_name,delivery_status,delivery_type,created_at")
      .eq("order_id", order.id)
      .order("created_at", { ascending: true }),
    service
      .from("order_deliveries")
      .select("id,order_item_id,delivery_status,delivery_type,delivered_at,viewed_at,delivery_note")
      .eq("order_id", order.id)
      .eq("user_id", userId)
      .order("delivered_at", { ascending: true }),
  ]);

  const itemList = (items ?? []) as Array<Record<string, unknown>>;
  const deliveryList = (deliveries ?? []) as Array<Record<string, unknown>>;
  const deliveredIds = deliveryList
    .filter((d) => String(d.delivery_status ?? "") === "delivered")
    .map((d) => String(d.id ?? ""))
    .filter(Boolean);

  const secretByDeliveryId = new Map<string, string>();
  if (deliveredIds.length > 0) {
    const { data: secrets } = await service
      .from("digital_delivery_secrets")
      .select("delivery_id,content")
      .in("delivery_id", deliveredIds);
    for (const s of (secrets ?? []) as Array<{ delivery_id?: unknown; content?: unknown }>) {
      const id = String(s.delivery_id ?? "").trim();
      const content = typeof s.content === "string" ? s.content : "";
      if (id && content) secretByDeliveryId.set(id, content);
    }
  }

  const itemById = new Map(itemList.map((it) => [String(it.id), it]));

  if (deliveryList.length === 0) {
    const primaryItem = itemList[0] ?? null;
    return {
      ok: true,
      rows: [
        {
          order_no: String(order.order_no),
          order_status: String(order.status ?? ""),
          payment_status: String(order.payment_status ?? ""),
          product_name: primaryItem ? String(primaryItem.product_name ?? "") || null : null,
          delivery_id: null,
          delivery_status: primaryItem ? String(primaryItem.delivery_status ?? "pending") : "pending",
          delivery_type: primaryItem
            ? normalizeOrderItemDeliveryType(String(primaryItem.delivery_type ?? ""))
            : "auto_delivery",
          delivered_at: null,
          viewed_at: null,
          masked_content: null,
          content: null,
          delivery_note: null,
        },
      ],
    };
  }

  const rows: GuestDeliveryRow[] = deliveryList.map((d) => {
    const id = String(d.id ?? "");
    const item = d.order_item_id ? itemById.get(String(d.order_item_id)) : itemList[0];
    const isDelivered = String(d.delivery_status ?? "") === "delivered";
    const content = isDelivered ? secretByDeliveryId.get(id) ?? null : null;
    return {
      order_no: String(order.order_no),
      order_status: String(order.status ?? ""),
      payment_status: String(order.payment_status ?? ""),
      product_name: item ? String(item.product_name ?? "") || null : null,
      delivery_id: id || null,
      delivery_status: String(d.delivery_status ?? "pending"),
      delivery_type: normalizeOrderItemDeliveryType(String(d.delivery_type ?? item?.delivery_type ?? "")),
      delivered_at: d.delivered_at ? String(d.delivered_at) : null,
      viewed_at: d.viewed_at ? String(d.viewed_at) : null,
      masked_content: maskDeliverySecret(content),
      content,
      delivery_note: d.delivery_note ? String(d.delivery_note) : null,
    };
  });

  return { ok: true, rows };
}

/**
 * Loads per-item fulfillment rows for a guest order ONLY AFTER `hasGuestOrderAccess(request, userId, orderNo)`
 * has verified the HMAC-signed HttpOnly session cookie.
 */
export async function loadVerifiedGuestFulfillment(userId: string, orderNo: string): Promise<
  | { ok: true; rows: GuestFulfillmentRow[] }
  | { ok: false; status: number; error: string }
> {
  const owned = await loadOwnedPaidOrder(userId, orderNo);
  if (!owned.ok) return owned;

  const { service, order } = owned;
  const nowIso = new Date().toISOString();

  await service
    .from("order_deliveries")
    .update({ viewed_at: nowIso })
    .eq("order_id", order.id)
    .eq("user_id", userId)
    .eq("delivery_status", "delivered")
    .is("viewed_at", null);

  const [{ data: items }, { data: deliveries }] = await Promise.all([
    service
      .from("order_items")
      .select("id,product_name,delivery_status,delivery_type,quantity,delivered_quantity,delivery_completed_at,created_at")
      .eq("order_id", order.id)
      .order("created_at", { ascending: true }),
    service
      .from("order_deliveries")
      .select("id,order_item_id,delivery_status,delivered_at,delivery_note")
      .eq("order_id", order.id)
      .eq("user_id", userId)
      .eq("delivery_status", "delivered")
      .order("delivered_at", { ascending: true }),
  ]);

  const itemList = (items ?? []) as Array<Record<string, unknown>>;
  const deliveryList = (deliveries ?? []) as Array<Record<string, unknown>>;
  const deliveryIds = deliveryList.map((d) => String(d.id ?? "")).filter(Boolean);

  const secretByDeliveryId = new Map<string, string>();
  if (deliveryIds.length > 0) {
    const { data: secrets } = await service
      .from("digital_delivery_secrets")
      .select("delivery_id,content")
      .in("delivery_id", deliveryIds);
    for (const s of (secrets ?? []) as Array<{ delivery_id?: unknown; content?: unknown }>) {
      const id = String(s.delivery_id ?? "").trim();
      const content = typeof s.content === "string" ? s.content : "";
      if (id && content) secretByDeliveryId.set(id, content);
    }
  }

  const rows: GuestFulfillmentRow[] = itemList.map((oi) => {
    const itemId = String(oi.id);
    const matched = deliveryList.filter((d) => String(d.order_item_id ?? "") === itemId);
    const joinedSecrets = matched
      .map((d) => secretByDeliveryId.get(String(d.id ?? "")) ?? "")
      .filter(Boolean)
      .join("\n");
    const deliveryStatus = String(oi.delivery_status ?? "pending");
    const content = deliveryStatus === "delivered" && joinedSecrets ? joinedSecrets : null;
    const latestDeliveredAt =
      (oi.delivery_completed_at ? String(oi.delivery_completed_at) : null) ??
      (matched.length > 0 && matched[matched.length - 1].delivered_at
        ? String(matched[matched.length - 1].delivered_at)
        : null);
    const note = matched.map((d) => (d.delivery_note ? String(d.delivery_note) : null)).filter(Boolean).pop() ?? null;

    return {
      order_item_id: itemId,
      product_name: oi.product_name ? String(oi.product_name) : null,
      delivery_status: deliveryStatus,
      delivery_type: normalizeOrderItemDeliveryType(String(oi.delivery_type ?? "")),
      quantity: Number(oi.quantity ?? 1),
      delivered_quantity: Number(oi.delivered_quantity ?? 0),
      delivered_at: latestDeliveredAt,
      masked_content: maskDeliverySecret(joinedSecrets || null),
      content,
      delivery_note: note,
    };
  });

  return { ok: true, rows };
}
