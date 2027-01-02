import { NextRequest, NextResponse } from "next/server";

import {
  authenticateAgentV1Request,
  v1JsonError,
  v1RateLimitError,
  v1SuccessHeaders,
} from "@/lib/auth/agent-v1-auth";
import { checkRateLimit, getRequestSourceKey, readBoundedJsonBody } from "@/lib/security/rate-limit";
import { executeDistributionOrder } from "@/lib/v1/distribution-order-service";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const ipLimit = checkRateLimit("v1_order_create_ip", `v1_order_create:${getRequestSourceKey(request)}`);
  if (!ipLimit.allowed) {
    return v1RateLimitError(ipLimit, "Too many requests from this IP. Please retry later.");
  }

  try {
    const auth = await authenticateAgentV1Request(request, { requireMerchantCredentials: true });
    if (!auth.ok) return auth.response;

    const parsed = await readBoundedJsonBody<Record<string, unknown>>(request, 32 * 1024);
    if (!parsed.ok) return parsed.response;

    const body = parsed.data ?? {};
    const productCode = String(body.product_id ?? "").trim();
    const race = String(body.sku_id ?? body.race ?? "").trim();
    const rawQuantity = Number(body.quantity ?? 1);
    const requestNo = String(body.request_no ?? "").trim();
    const contact = String(body.contact ?? "").trim().slice(0, 120);

    if (!productCode) {
      return v1JsonError(400, "product_id is required");
    }
    if (!requestNo || !/^[A-Za-z0-9._:-]{1,64}$/.test(requestNo)) {
      return v1JsonError(400, "request_no is required and must match /^[A-Za-z0-9._:-]{1,64}$/");
    }
    if (!Number.isInteger(rawQuantity) || rawQuantity < 1 || rawQuantity > 50) {
      return v1JsonError(400, "quantity must be an integer between 1 and 50");
    }
    const quantity = rawQuantity;

    const { data: profile, error: profErr } = await auth.reader
      .from("profiles")
      .select("balance,email")
      .eq("id", auth.userId)
      .maybeSingle();

    if (profErr || !profile) {
      return v1JsonError(503, "Failed to verify merchant balance");
    }

    const rawBalance = Number(profile.balance ?? 0);
    const balance = Number.isFinite(rawBalance) ? Number(rawBalance.toFixed(2)) : 0;

    const result = await executeDistributionOrder(auth.reader, {
      channel: "v1_rest",
      userId: auth.userId,
      email: typeof profile.email === "string" ? profile.email : auth.email,
      appId: auth.appId ?? "UNKNOWN",
      balance,
      productCode,
      race,
      quantity,
      contact,
      requestNo,
      formInput: body,
      pricingConfig: auth.pricingConfig,
    });

    if (!result.ok) {
      return v1JsonError(422, result.msg, v1SuccessHeaders(auth.rateLimit));
    }

    const tradeData = result.data;
    const secretText = typeof tradeData.secret === "string" ? tradeData.secret : "";
    const cards =
      Number(tradeData.delivery_status) === 1 && secretText
        ? secretText.split(/\r?\n/).filter((s) => s.length > 0)
        : [];

    return NextResponse.json(
      {
        code: 200,
        message: "success",
        timestamp: Date.now(),
        data: {
          order_no: String(tradeData.tradeNo ?? ""),
          request_no: requestNo,
          status: Number(tradeData.delivery_status) === 1 ? "delivered" : "processing",
          payment_status: "paid",
          delivery_status: Number(tradeData.delivery_status ?? 0),
          delivery_type: String(tradeData.delivery_type ?? "automatic"),
          total_amount: Number(tradeData.amount ?? 0),
          currency: "CNY",
          cards,
          logistics: tradeData.logistics ?? null,
          remaining_stock: Number(tradeData.stock ?? 0),
        },
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
          ...v1SuccessHeaders(auth.rateLimit),
        },
      }
    );
  } catch (err: unknown) {
    console.error("[V1OrderCreate] error", err instanceof Error ? err.message : String(err));
    return v1JsonError(500, "Internal server error");
  }
}
