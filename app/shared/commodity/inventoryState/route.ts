import type { NextRequest } from "next/server";

import {
  acgJsonError,
  acgJsonSuccess,
  authenticateAcgFakaRequest,
  getScalarParam,
} from "@/lib/shared-protocol/acg-faka-auth";
import {
  ACG_MAX_ORDER_QUANTITY,
  resolveAcgProductByCode,
  resolveSelectedSku,
} from "@/lib/shared-protocol/acg-faka-catalog";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await authenticateAcgFakaRequest(request, { rateLimitPolicy: "v1_merchant_catalog_sync" });
  if (!auth.ok) return auth.response;

  const sharedCode = (
    getScalarParam(auth.params, "shared_code") || getScalarParam(auth.params, "code")
  ).trim();
  const race = getScalarParam(auth.params, "race").trim();
  const rawNum = Number(getScalarParam(auth.params, "num") || "1");
  const num = Math.trunc(rawNum);

  if (!sharedCode) {
    return acgJsonError("商品代码不能为空");
  }
  if (!Number.isFinite(rawNum) || num < 1 || num > ACG_MAX_ORDER_QUANTITY) {
    return acgJsonError(`购买数量须在 1~${ACG_MAX_ORDER_QUANTITY} 之间`);
  }

  try {
    const product = await resolveAcgProductByCode(auth.service, sharedCode);
    if (!product) {
      return acgJsonError("商品不存在或当前已停售");
    }

    const selected = resolveSelectedSku(product, race);
    if (!selected.ok) {
      return acgJsonError(selected.msg);
    }

    const availableStock =
      selected.normalizedDeliveryType !== "automatic"
        ? selected.stock
        : selected.isSupplierAuto
          ? Math.max(selected.localStock, selected.stock)
          : selected.localStock;

    if (availableStock <= 0 || num > availableStock) {
      return acgJsonError("库存不足");
    }

    return acgJsonSuccess([]);
  } catch (err) {
    console.error("[AcgShared] inventoryState error:", err instanceof Error ? err.message : String(err));
    return acgJsonError("库存状态校验失败，请稍后重试", 500);
  }
}
