import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Best-effort post-refund closure for fully refunded orders:
 * 1. Marks any undelivered `order_deliveries` (`pending`, `processing`, `failed`)
 *    as `cancelled` while keeping `failure_reason` intact as historical audit context.
 * 2. Marks any undelivered `order_items` (`pending`, `processing`, `failed`) as `cancelled`.
 * 3. Appends an `order_status_logs` entry (`to_status = 'refunded'`) if none exists yet
 *    so the order timeline explicitly reflects the refund closure.
 */
export async function closeUndeliveredRecordsForRefundedOrder(
  serviceClient: SupabaseClient | null,
  params: {
    orderId: string;
    operatorId?: string | null;
    fromStatus?: string | null;
    reason?: string | null;
  }
): Promise<void> {
  if (!serviceClient || !params.orderId) return;

  const nowIso = new Date().toISOString();
  try {
    await Promise.all([
      serviceClient
        .from("order_deliveries")
        .update({ delivery_status: "cancelled", updated_at: nowIso })
        .eq("order_id", params.orderId)
        .in("delivery_status", ["pending", "processing", "failed"]),
      serviceClient
        .from("order_items")
        .update({ delivery_status: "cancelled" })
        .eq("order_id", params.orderId)
        .in("delivery_status", ["pending", "processing", "failed"]),
      serviceClient
        .from("order_addons")
        .update({ service_status: "cancelled", updated_at: nowIso })
        .eq("order_id", params.orderId)
        .eq("service_status", "active"),
    ]);

    // Atomically release any undelivered `reserved` digital inventory back to `available`
    // and re-sync SKU/product stock counts. Never touches `delivered`/`sold` inventory.
    if (typeof serviceClient.rpc === "function") {
      try {
        await serviceClient.rpc("release_order_inventory", {
          p_order_id: params.orderId,
          p_reason: params.reason ? `refund:${params.reason.slice(0, 120)}` : "refund:full_refund_closure",
        });
      } catch (releaseErr) {
        console.warn("[Refund Closure] release_order_inventory skipped", {
          orderId: params.orderId,
          error: releaseErr instanceof Error ? releaseErr.message : String(releaseErr),
        });
      }
    }

    const { data: existingRefundLog } = await serviceClient
      .from("order_status_logs")
      .select("id")
      .eq("order_id", params.orderId)
      .eq("to_status", "refunded")
      .limit(1);

    if (!existingRefundLog || existingRefundLog.length === 0) {
      await serviceClient.from("order_status_logs").insert({
        order_id: params.orderId,
        from_status: params.fromStatus ?? null,
        to_status: "refunded",
        operator_id: params.operatorId ?? null,
        operator_type: "admin",
        note: params.reason ? `[退款] ${params.reason}` : "[退款] 订单已全额退款并关闭待交付状态",
      });
    }
  } catch (error) {
    console.warn("[Refund Closure] best-effort delivery cleanup skipped", {
      orderId: params.orderId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
