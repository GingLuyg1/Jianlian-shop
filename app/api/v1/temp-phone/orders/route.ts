import { NextRequest, NextResponse } from "next/server";

import {
  authenticateAgentV1Request,
  v1JsonError,
  v1RateLimitError,
  v1SuccessHeaders,
} from "@/lib/auth/agent-v1-auth";
import { checkRateLimit, getRequestSourceKey, readBoundedJsonBody } from "@/lib/security/rate-limit";
import {
  createMerchantTempPhoneOrder,
  listMerchantTempPhoneOrders,
} from "@/lib/v1/temp-phone-open-api-service";

export const dynamic = "force-dynamic";

const ALLOWED_STATUS_FILTER = new Set(["pending", "received", "finished", "canceled", "timeout", "banned"]);

export async function GET(request: NextRequest) {
  const ipLimit = checkRateLimit("catalog_read", `v1_tp_orders:${getRequestSourceKey(request)}`);
  if (!ipLimit.allowed) {
    return v1RateLimitError(ipLimit, "Too many requests from this IP. Please retry later.");
  }

  const auth = await authenticateAgentV1Request(request, { requireMerchantCredentials: true });
  if (!auth.ok) return auth.response;

  const sp = request.nextUrl.searchParams;
  const rawPage = Number(sp.get("page") ?? "1");
  const rawPageSize = Number(sp.get("page_size") ?? "20");
  const page = Number.isInteger(rawPage) && rawPage >= 1 && rawPage <= 1000 ? rawPage : 1;
  const pageSize = Number.isInteger(rawPageSize) && rawPageSize >= 1 && rawPageSize <= 50 ? rawPageSize : 20;
  const statusRaw = String(sp.get("status") ?? "").trim().toLowerCase();
  if (statusRaw && !ALLOWED_STATUS_FILTER.has(statusRaw)) {
    return v1JsonError(400, "Invalid status filter");
  }

  const res = await listMerchantTempPhoneOrders(auth.reader, {
    userId: auth.userId,
    page,
    pageSize,
    status: statusRaw || undefined,
  });
  if (!res.ok) {
    return v1JsonError(res.status, res.error, v1SuccessHeaders(auth.rateLimit));
  }
  return NextResponse.json(
    { code: 200, message: "success", timestamp: Date.now(), data: res.data },
    { headers: { "Cache-Control": "no-store", ...v1SuccessHeaders(auth.rateLimit) } }
  );
}

export async function POST(request: NextRequest) {
  const ipLimit = checkRateLimit("v1_order_create_ip", `v1_tp_create:${getRequestSourceKey(request)}`);
  if (!ipLimit.allowed) {
    return v1RateLimitError(ipLimit, "Too many requests from this IP. Please retry later.");
  }

  const auth = await authenticateAgentV1Request(request, { requireMerchantCredentials: true });
  if (!auth.ok) return auth.response;

  const parsed = await readBoundedJsonBody<{
    country?: string;
    operator?: string;
    product?: string;
    request_no?: string;
  }>(request, 16 * 1024);
  if (!parsed.ok) return parsed.response;

  const body = parsed.data ?? {};
  const res = await createMerchantTempPhoneOrder(auth.reader, {
    userId: auth.userId,
    email: auth.email,
    appId: auth.appId ?? "UNKNOWN",
    country: String(body.country ?? ""),
    operator: String(body.operator ?? "any"),
    product: String(body.product ?? ""),
    requestNo: String(body.request_no ?? ""),
  });

  if (!res.ok) {
    return v1JsonError(res.status, res.error, v1SuccessHeaders(auth.rateLimit));
  }
  return NextResponse.json(
    { code: 200, message: "success", timestamp: Date.now(), data: res.data },
    { headers: { "Cache-Control": "no-store", ...v1SuccessHeaders(auth.rateLimit) } }
  );
}
