import type { NextRequest } from "next/server";

import {
  acgJsonError,
  acgJsonSuccess,
  authenticateAcgFakaRequest,
  getScalarParam,
} from "@/lib/shared-protocol/acg-faka-auth";
import {
  buildAcgItemDetail,
  resolveAcgProductByCode,
} from "@/lib/shared-protocol/acg-faka-catalog";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await authenticateAcgFakaRequest(request, { rateLimitPolicy: "v1_merchant_catalog_sync" });
  if (!auth.ok) return auth.response;

  const code = (
    getScalarParam(auth.params, "code") || getScalarParam(auth.params, "sharedCode")
  ).trim();
  if (!code) {
    return acgJsonError("对接CODE不能为空");
  }

  try {
    const product = await resolveAcgProductByCode(auth.service, code, {
      pricingConfig: auth.pricingConfig,
    });
    if (!product) {
      return acgJsonError("商品不存在或未开放自动发货对接");
    }
    return acgJsonSuccess(buildAcgItemDetail(product));
  } catch (err) {
    console.error("[AcgShared] item error:", err instanceof Error ? err.message : String(err));
    return acgJsonError("商品详情读取失败，请稍后重试", 500);
  }
}
