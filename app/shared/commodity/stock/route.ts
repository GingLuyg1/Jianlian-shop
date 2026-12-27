import type { NextRequest } from "next/server";

import {
  acgJsonError,
  acgJsonSuccess,
  authenticateAcgFakaRequest,
  getScalarParam,
} from "@/lib/shared-protocol/acg-faka-auth";
import {
  resolveAcgProductByCode,
  resolveSelectedSku,
} from "@/lib/shared-protocol/acg-faka-catalog";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await authenticateAcgFakaRequest(request, { rateLimitPolicy: "v1_merchant_catalog_sync" });
  if (!auth.ok) return auth.response;

  const code = (
    getScalarParam(auth.params, "code") || getScalarParam(auth.params, "sharedCode")
  ).trim();
  const race = getScalarParam(auth.params, "race").trim();

  if (!code) {
    return acgJsonError("商品代码不能为空");
  }

  try {
    const product = await resolveAcgProductByCode(auth.service, code);
    if (!product) {
      return acgJsonError("商品不存在或当前已停售");
    }

    let stock = product.stock;
    if (race) {
      const selected = resolveSelectedSku(product, race);
      if (!selected.ok) {
        return acgJsonError(selected.msg);
      }
      stock = selected.stock;
    }
    return acgJsonSuccess({ stock });
  } catch (err) {
    console.error("[AcgShared] stock error:", err instanceof Error ? err.message : String(err));
    return acgJsonError("库存读取失败，请稍后重试", 500);
  }
}
