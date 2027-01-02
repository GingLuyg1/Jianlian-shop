import type { NextRequest } from "next/server";

import {
  acgJsonError,
  acgJsonSuccess,
  authenticateAcgFakaRequest,
  getScalarParam,
} from "@/lib/shared-protocol/acg-faka-auth";
import {
  buildAcgInventoryPayload,
  resolveAcgProductByCode,
  resolveSelectedSku,
} from "@/lib/shared-protocol/acg-faka-catalog";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await authenticateAcgFakaRequest(request, { rateLimitPolicy: "v1_merchant_catalog_sync" });
  if (!auth.ok) return auth.response;

  const sharedCode = (
    getScalarParam(auth.params, "sharedCode") ||
    getScalarParam(auth.params, "shared_code") ||
    getScalarParam(auth.params, "code")
  ).trim();
  const race = getScalarParam(auth.params, "race").trim();

  if (!sharedCode) {
    return acgJsonError("商品代码不能为空");
  }

  try {
    const product = await resolveAcgProductByCode(auth.service, sharedCode, {
      pricingConfig: auth.pricingConfig,
    });
    if (!product) {
      return acgJsonError("商品不存在或当前已停售");
    }

    if (race) {
      const selected = resolveSelectedSku(product, race);
      if (!selected.ok) {
        return acgJsonError(selected.msg);
      }
    }

    return acgJsonSuccess(buildAcgInventoryPayload(product, race));
  } catch (err) {
    console.error("[AcgShared] inventory error:", err instanceof Error ? err.message : String(err));
    return acgJsonError("库存详情读取失败，请稍后重试", 500);
  }
}
