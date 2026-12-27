import "server-only";

import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { sanitizeCustomerDeliveryText } from "@/lib/orders/sanitize-customer-delivery";
import { applyTgCodeProxiesToDeliveries } from "@/lib/tg-code/proxy-service";
import type { PublicOrderDeliveryItem } from "./order-query-service";

/**
 * Loads delivered digital credentials ONLY after `lookupGuestOrder(orderNo, token)`
 * has verified a valid, unexpired, unrevoked cryptographic query token for a paid order.
 * Kept isolated from `order-query-service.ts` so email-only lookups can never touch credentials.
 */
export async function loadVerifiedTokenDeliveries(
  orderNo: string
): Promise<PublicOrderDeliveryItem[]> {
  const service = getSupabaseServiceRoleClient();
  if (!service) return [];

  const { data: order } = await service
    .from("orders")
    .select("id,status,payment_status")
    .eq("order_no", orderNo.trim())
    .maybeSingle();

  if (
    !order ||
    order.status === "refunded" ||
    (order.payment_status !== "paid" && order.payment_status !== "partially_refunded")
  ) {
    return [];
  }

  const { data: rows } = await service
    .from("order_deliveries")
    .select("id,order_item_id,delivery_type,delivery_status,delivery_note,delivered_at")
    .eq("order_id", order.id)
    .eq("delivery_status", "delivered")
    .order("delivered_at", { ascending: true });

  const deliveryRows = (rows ?? []) as Array<Record<string, unknown>>;
  if (deliveryRows.length === 0) return [];

  const deliveryIds = deliveryRows
    .map((d) => String(d.id ?? "").trim())
    .filter(Boolean);

  const secretByDeliveryId = new Map<string, string>();
  if (deliveryIds.length > 0) {
    const { data: secrets } = await service
      .from("digital_delivery_secrets")
      .select("delivery_id,content")
      .in("delivery_id", deliveryIds);

    for (const row of (secrets ?? []) as Array<{ delivery_id?: unknown; content?: unknown }>) {
      const id = String(row.delivery_id ?? "").trim();
      const content = typeof row.content === "string" ? row.content.trim() : "";
      if (id && content) {
        secretByDeliveryId.set(id, content);
      }
    }
  }

  const proxiedMap = await applyTgCodeProxiesToDeliveries(
    service,
    deliveryRows.map((d) => {
      const id = String(d.id ?? "");
      return { deliveryId: id, content: secretByDeliveryId.get(id) ?? null };
    })
  );

  return deliveryRows
    .map((d) => {
      const id = String(d.id ?? "");
      const content = sanitizeCustomerDeliveryText(
        proxiedMap.get(id) ?? secretByDeliveryId.get(id) ?? null
      );
      return {
        id,
        orderItemId: d.order_item_id ? String(d.order_item_id) : null,
        deliveryType: d.delivery_type ? String(d.delivery_type) : null,
        deliveryStatus: String(d.delivery_status ?? "delivered"),
        content,
        deliveryNote: sanitizeCustomerDeliveryText(d.delivery_note ? String(d.delivery_note) : null),
        deliveredAt: d.delivered_at ? String(d.delivered_at) : null,
      };
    })
    .filter((item) => Boolean(item.content));
}
