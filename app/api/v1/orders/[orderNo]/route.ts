import { NextRequest, NextResponse } from "next/server";

import {
  authenticateAgentV1Request,
  v1JsonError,
  v1RateLimitError,
  v1SuccessHeaders,
} from "@/lib/auth/agent-v1-auth";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";
import {
  AGENT_ORDER_SELECT,
  loadSanitizedSecretMap,
  serializeAgentOrderRow,
} from "@/lib/v1/distribution-order-service";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{
    orderNo: string;
  }>;
};

export async function GET(request: NextRequest, context: RouteContext) {
  const ipLimit = checkRateLimit("v1_catalog_read_ip", `v1_order:${getRequestSourceKey(request)}`);
  if (!ipLimit.allowed) {
    return v1RateLimitError(ipLimit, "Too many requests from this IP. Please retry later.");
  }

  try {
    const auth = await authenticateAgentV1Request(request, { requireMerchantCredentials: true, rateLimitPolicy: "v1_merchant_catalog_sync" });
    if (!auth.ok) return auth.response;

    const { orderNo } = await context.params;
    const normalizedOrderNo = String(orderNo ?? "").trim();
    if (!normalizedOrderNo || normalizedOrderNo.length > 80 || !/^[A-Za-z0-9._:-]+$/.test(normalizedOrderNo)) {
      return v1JsonError(400, "Invalid order number");
    }

    let { data: order, error } = await auth.reader
      .from("orders")
      .select(AGENT_ORDER_SELECT)
      .eq("order_no", normalizedOrderNo)
      .eq("user_id", auth.userId)
      .maybeSingle();

    if (error) {
      return v1JsonError(500, "Failed to query order");
    }

    if (!order && normalizedOrderNo.toUpperCase() !== normalizedOrderNo) {
      const upperRes = await auth.reader
        .from("orders")
        .select(AGENT_ORDER_SELECT)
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
    const secretRes = await loadSanitizedSecretMap(auth.reader, [orderRow]);
    if (!secretRes.ok) {
      return v1JsonError(500, "Failed to load delivery credentials");
    }

    return NextResponse.json(
      {
        code: 200,
        message: "success",
        timestamp: Date.now(),
        data: serializeAgentOrderRow(orderRow, secretRes.map, { includeDeliveries: true }),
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
