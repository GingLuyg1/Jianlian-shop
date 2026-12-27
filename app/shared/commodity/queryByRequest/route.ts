import type { NextRequest } from "next/server";

import {
  acgJsonError,
  acgJsonSuccess,
  authenticateAcgFakaRequest,
  getScalarParam,
} from "@/lib/shared-protocol/acg-faka-auth";
import { querySharedOrderByRequestNo } from "@/lib/shared-protocol/acg-faka-trade";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await authenticateAcgFakaRequest(request, { rateLimitPolicy: "v1_merchant_catalog_sync" });
  if (!auth.ok) return auth.response;

  const requestNo = getScalarParam(auth.params, "request_no").trim();
  if (!requestNo || !/^[A-Za-z0-9._:-]{1,64}$/.test(requestNo)) {
    return acgJsonError("请求号不正确");
  }

  try {
    const payload = await querySharedOrderByRequestNo(
      auth.service,
      auth.userId,
      auth.appId,
      requestNo
    );
    return acgJsonSuccess(payload, "success");
  } catch (err) {
    console.error("[AcgShared] queryByRequest error:", err instanceof Error ? err.message : String(err));
    return acgJsonError("按请求号查单失败，请稍后重试", 500);
  }
}
