import "server-only";

import {
  detectEquivalentSplitFulfillment,
  isOrderEligibleForWhiteLabelReceipt,
  type WhiteLabelReceiptSplitFulfillment,
} from "@/lib/orders/white-label-receipt";
import type { OrderRecord } from "@/lib/orders/order-types";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

/**
 * Loads structured equivalent split-fulfillment metadata ONLY for already-authorized
 * paid single-item orders via service_role (because `order_deliveries.delivery_note`
 * is restricted from `authenticated` column grants). Never returns raw `delivery_note`
 * text to buyer clients.
 */
export async function loadAuthorizedOrderReceiptSplits(
  orders: OrderRecord[]
): Promise<Map<string, WhiteLabelReceiptSplitFulfillment>> {
  const result = new Map<string, WhiteLabelReceiptSplitFulfillment>();
  if (!Array.isArray(orders) || orders.length === 0) return result;

  const eligibleOrders = orders.filter(
    (order) =>
      Boolean(order?.id) &&
      isOrderEligibleForWhiteLabelReceipt(order) &&
      Array.isArray(order.order_items) &&
      order.order_items.length === 1 &&
      Math.max(1, Math.trunc(Number(order.order_items[0]?.quantity ?? 1) || 1)) === 1
  );
  if (eligibleOrders.length === 0) return result;

  const service = getSupabaseServiceRoleClient();
  if (!service) return result;

  const orderIds = eligibleOrders.map((o) => String(o.id));
  try {
    const { data, error } = await service
      .from("order_deliveries")
      .select("order_id,delivery_note,delivery_status,delivered_at")
      .in("order_id", orderIds)
      .in("delivery_status", ["delivered", "completed"])
      .not("delivery_note", "is", null)
      .order("delivered_at", { ascending: false })
      .limit(Math.min(500, orderIds.length * 10));

    if (error || !Array.isArray(data) || data.length === 0) return result;

    const notesByOrderId = new Map<string, string[]>();
    for (const row of data as Array<{ order_id?: unknown; delivery_note?: unknown }>) {
      const oid = String(row.order_id ?? "").trim();
      const note = typeof row.delivery_note === "string" ? row.delivery_note.trim() : "";
      if (!oid || !note) continue;
      const list = notesByOrderId.get(oid);
      if (list) list.push(note);
      else notesByOrderId.set(oid, [note]);
    }

    for (const order of eligibleOrders) {
      const notes = notesByOrderId.get(String(order.id));
      if (!notes || notes.length === 0) continue;
      const detected = detectEquivalentSplitFulfillment(order, notes);
      if (detected) {
        result.set(String(order.id), detected);
      }
    }
  } catch {
    // Best-effort structured enrichment; never block order responses
  }

  return result;
}
