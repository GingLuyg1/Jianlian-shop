import { NextRequest, NextResponse } from "next/server";

import {
  authenticateAgentV1Request,
  v1JsonError,
  v1RateLimitError,
  v1SuccessHeaders,
} from "@/lib/auth/agent-v1-auth";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";
import { listAgentOrders } from "@/lib/v1/distribution-order-service";

export const dynamic = "force-dynamic";

const ALLOWED_ORDER_STATUSES = new Set([
  "pending_payment",
  "paid",
  "processing",
  "delivered",
  "completed",
  "cancelled",
  "expired",
  "failed",
  "refunded",
]);

const ALLOWED_PAYMENT_STATUSES = new Set([
  "unpaid",
  "paid",
  "partially_refunded",
  "refunded",
]);

function parsePositiveInt(raw: string | null, fallback: number, min: number, max: number): number | null {
  if (raw === null || raw.trim() === "") return fallback;
  if (!/^\d+$/.test(raw.trim())) return null;
  const n = Number(raw.trim());
  if (!Number.isSafeInteger(n) || n < min || n > max) return null;
  return n;
}

function parseIsoTimestamp(raw: string | null): string | null | "invalid" {
  if (!raw || !raw.trim()) return null;
  const d = new Date(raw.trim());
  if (Number.isNaN(d.getTime())) return "invalid";
  return d.toISOString();
}

export async function GET(request: NextRequest) {
  const ipLimit = checkRateLimit("v1_catalog_read_ip", `v1_orders_list:${getRequestSourceKey(request)}`);
  if (!ipLimit.allowed) {
    return v1RateLimitError(ipLimit, "Too many requests from this IP. Please retry later.");
  }

  try {
    const auth = await authenticateAgentV1Request(request, { requireMerchantCredentials: true, rateLimitPolicy: "v1_merchant_catalog_sync" });
    if (!auth.ok) return auth.response;

    const sp = request.nextUrl.searchParams;
    const page = parsePositiveInt(sp.get("page"), 1, 1, 1000);
    const pageSize = parsePositiveInt(sp.get("page_size") ?? sp.get("pageSize"), 20, 1, 50);
    if (page === null || pageSize === null) {
      return v1JsonError(400, "Invalid pagination parameters (page: 1..1000, page_size: 1..50)");
    }

    const status = (sp.get("status") ?? "").trim().toLowerCase();
    if (status && !ALLOWED_ORDER_STATUSES.has(status)) {
      return v1JsonError(400, "Invalid order status filter");
    }

    const paymentStatus = (sp.get("payment_status") ?? sp.get("paymentStatus") ?? "").trim().toLowerCase();
    if (paymentStatus && !ALLOWED_PAYMENT_STATUSES.has(paymentStatus)) {
      return v1JsonError(400, "Invalid payment_status filter");
    }

    const orderNo = (sp.get("order_no") ?? sp.get("orderNo") ?? "").trim();
    if (orderNo && (orderNo.length > 80 || !/^[A-Za-z0-9._:-]+$/.test(orderNo))) {
      return v1JsonError(400, "Invalid order_no filter");
    }

    const createdFrom = parseIsoTimestamp(sp.get("created_from") ?? sp.get("from"));
    const createdTo = parseIsoTimestamp(sp.get("created_to") ?? sp.get("to"));
    if (createdFrom === "invalid" || createdTo === "invalid") {
      return v1JsonError(400, "Invalid created_from / created_to ISO timestamp");
    }

    const includeDeliveriesRaw = (sp.get("include_deliveries") ?? "true").trim().toLowerCase();
    const includeDeliveries = includeDeliveriesRaw !== "false" && includeDeliveriesRaw !== "0";

    const listRes = await listAgentOrders(auth.reader, auth.userId, {
      page,
      pageSize,
      status: status || undefined,
      paymentStatus: paymentStatus || undefined,
      orderNo: orderNo || undefined,
      createdFrom: createdFrom ?? undefined,
      createdTo: createdTo ?? undefined,
      includeDeliveries,
    });

    if (!listRes.ok) {
      return v1JsonError(500, listRes.error);
    }

    return NextResponse.json(
      {
        code: 200,
        message: "success",
        timestamp: Date.now(),
        data: listRes.data,
      },
      {
        headers: {
          "Cache-Control": "no-store",
          ...v1SuccessHeaders(auth.rateLimit),
        },
      }
    );
  } catch (err: unknown) {
    console.error("[V1OrdersList] error", err instanceof Error ? err.message : String(err));
    return v1JsonError(500, "Internal server error");
  }
}
