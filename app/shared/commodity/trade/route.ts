import type { NextRequest } from "next/server";

import {
  acgJsonError,
  acgJsonSuccess,
  authenticateAcgFakaRequest,
  getScalarParam,
} from "@/lib/shared-protocol/acg-faka-auth";
import { executeAcgSharedTrade } from "@/lib/shared-protocol/acg-faka-trade";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await authenticateAcgFakaRequest(request);
  if (!auth.ok) return auth.response;

  const sharedCode = (
    getScalarParam(auth.params, "shared_code") || getScalarParam(auth.params, "code")
  ).trim();
  const race = getScalarParam(auth.params, "race").trim();
  const contact = getScalarParam(auth.params, "contact").trim();
  const requestNo = getScalarParam(auth.params, "request_no").trim();
  const rawNum = Number(getScalarParam(auth.params, "num") || "1");

  try {
    const result = await executeAcgSharedTrade(auth.service, {
      userId: auth.userId,
      email: auth.email,
      appId: auth.appId,
      balance: auth.balance,
      sharedCode,
      race,
      num: rawNum,
      contact,
      requestNo,
      formInput: auth.params as Record<string, unknown>,
      allowManualAndShipping: true,
      pricingConfig: auth.pricingConfig,
    });

    if (!result.ok) {
      return acgJsonError(result.msg, result.code ?? 0);
    }

    return acgJsonSuccess(result.data, "success");
  } catch (err) {
    console.error("[AcgShared] trade error:", err instanceof Error ? err.message : String(err));
    return acgJsonError("下单处理异常，请稍后通过查单接口核对订单状态", 500);
  }
}
