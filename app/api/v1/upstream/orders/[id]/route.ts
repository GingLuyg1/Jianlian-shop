import { NextRequest, NextResponse } from "next/server";

import { uuidToStablePositiveInt } from "@/lib/shared-protocol/acg-faka-catalog";
import {
  AGENT_ORDER_SELECT,
  loadSanitizedSecretMap,
  serializeAgentOrderRow,
} from "@/lib/v1/distribution-order-service";
import {
  authenticateDujiaoUpstreamRequest,
  dujiaoJsonError,
} from "@/lib/v1/dujiao-upstream-auth";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(request: NextRequest, context: RouteContext) {
  const auth = await authenticateDujiaoUpstreamRequest(request, "GET", { rateLimitPolicy: "v1_merchant_catalog_sync" });
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const cleanId = String(id ?? "").trim();
    if (!cleanId || cleanId.length > 80 || !/^[A-Za-z0-9._:-]+$/.test(cleanId)) {
      return dujiaoJsonError(400, "invalid_order_id", "订单标识格式无效");
    }

    let order: Record<string, unknown> | null = null;

    // 1. Try exact order_no
    const byNo = await auth.service
      .from("orders")
      .select(AGENT_ORDER_SELECT)
      .eq("order_no", cleanId)
      .eq("user_id", auth.userId)
      .maybeSingle();
    if (byNo.data) {
      order = byNo.data as Record<string, unknown>;
    }

    // 2. Try downstream_order_no via client_request_id
    if (!order) {
      const clientReqId = `dujiao_upstream:${auth.appId}:${cleanId}`.slice(0, 120);
      const byReq = await auth.service
        .from("orders")
        .select(AGENT_ORDER_SELECT)
        .eq("client_request_id", clientReqId)
        .eq("user_id", auth.userId)
        .maybeSingle();
      if (byReq.data) {
        order = byReq.data as Record<string, unknown>;
      }
    }

    // 3. Fallback: stable positive integer order_id lookup within recent orders of this merchant
    if (!order && /^\d+$/.test(cleanId)) {
      const targetNum = Number(cleanId);
      const recent = await auth.service
        .from("orders")
        .select(AGENT_ORDER_SELECT)
        .eq("user_id", auth.userId)
        .order("created_at", { ascending: false })
        .limit(200);
      if (!recent.error && Array.isArray(recent.data)) {
        const hit = (recent.data as Array<Record<string, unknown>>).find(
          (row) => uuidToStablePositiveInt(String(row.order_no ?? "")) === targetNum
        );
        if (hit) order = hit;
      }
    }

    if (!order) {
      return dujiaoJsonError(404, "order_not_found", "未找到该订单");
    }

    const secretRes = await loadSanitizedSecretMap(auth.service, [order]);
    if (!secretRes.ok) {
      return dujiaoJsonError(500, "secret_load_failed", "加载交付内容失败");
    }
    const serialized = serializeAgentOrderRow(order, secretRes.map, { includeDeliveries: true });
    const isDelivered = serialized.cards.length > 0 || serialized.status === "delivered" || serialized.status === "completed";

    return NextResponse.json(
      {
        ok: true,
        order: {
          order_id: uuidToStablePositiveInt(serialized.order_no),
          order_no: serialized.order_no,
          downstream_order_no: serialized.request_no,
          status: serialized.status,
          payment_status: serialized.payment_status,
          total_amount: serialized.total_amount.toFixed(2),
          currency: serialized.currency,
          paid_at: serialized.paid_at,
          created_at: serialized.created_at,
          fulfillment: {
            type: "auto",
            status: isDelivered ? "delivered" : "pending",
            payload: isDelivered ? serialized.cards.join("\n") : "",
            cards: serialized.cards,
          },
          items: serialized.items,
        },
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (err) {
    console.error("[DujiaoUpstream] query order error:", err instanceof Error ? err.message : String(err));
    return dujiaoJsonError(500, "order_query_failed", "查询订单失败，请稍后重试");
  }
}
