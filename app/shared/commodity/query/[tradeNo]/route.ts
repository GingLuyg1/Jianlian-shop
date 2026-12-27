import type { NextRequest } from "next/server";

import {
  acgJsonError,
  acgJsonSuccess,
  authenticateAcgFakaRequest,
} from "@/lib/shared-protocol/acg-faka-auth";
import { querySharedOrderByTradeNo } from "@/lib/shared-protocol/acg-faka-trade";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{
    tradeNo: string;
  }>;
};

export async function POST(request: NextRequest, context: RouteContext) {
  const auth = await authenticateAcgFakaRequest(request, { rateLimitPolicy: "v1_merchant_catalog_sync" });
  if (!auth.ok) return auth.response;

  const { tradeNo } = await context.params;
  try {
    const order = await querySharedOrderByTradeNo(auth.service, auth.userId, String(tradeNo ?? ""));
    if (!order) {
      return acgJsonError("订单不存在");
    }
    return acgJsonSuccess(order, "success");
  } catch (err) {
    console.error("[AcgShared] query error:", err instanceof Error ? err.message : String(err));
    return acgJsonError("订单查询失败，请稍后重试", 500);
  }
}
