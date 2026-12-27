import { NextRequest, NextResponse } from "next/server";

import {
  authenticateAgentV1Request,
  v1JsonError,
  v1RateLimitError,
  v1SuccessHeaders,
} from "@/lib/auth/agent-v1-auth";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";
import { cancelMerchantTempPhoneOrder } from "@/lib/v1/temp-phone-open-api-service";

export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const ipLimit = checkRateLimit("order_create_ip", `v1_tp_cancel:${getRequestSourceKey(request)}`);
  if (!ipLimit.allowed) {
    return v1RateLimitError(ipLimit, "Too many requests from this IP. Please retry later.");
  }

  const auth = await authenticateAgentV1Request(request, { requireMerchantCredentials: true });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!id || id.length > 80 || !/^[A-Za-z0-9._:-]+$/.test(id)) {
    return v1JsonError(400, "Invalid activation id or order_no");
  }

  const res = await cancelMerchantTempPhoneOrder(auth.reader, {
    userId: auth.userId,
    idOrOrderNo: id,
  });

  if (!res.ok) {
    return v1JsonError(
      res.status,
      res.error,
      v1SuccessHeaders(auth.rateLimit),
      "activation" in res && res.activation ? { activation: res.activation } : undefined
    );
  }
  return NextResponse.json(
    { code: 200, message: "success", timestamp: Date.now(), data: res.data },
    { headers: { "Cache-Control": "no-store", ...v1SuccessHeaders(auth.rateLimit) } }
  );
}
