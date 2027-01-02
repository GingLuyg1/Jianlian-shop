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
import { MANUAL_FORM_MAX_ORDER_QUANTITY } from "@/lib/v1/manual-order-form.mjs";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await authenticateAcgFakaRequest(request, { rateLimitPolicy: "v1_merchant_catalog_sync" });
  if (!auth.ok) return auth.response;

  const code = (
    getScalarParam(auth.params, "code") || getScalarParam(auth.params, "shared_code")
  ).trim();
  const race = getScalarParam(auth.params, "race").trim();
  const rawNum = Number(getScalarParam(auth.params, "num") || "1");
  const num = Math.trunc(rawNum);

  if (!code) {
    return acgJsonError("商品不存在#0");
  }
  if (!Number.isFinite(rawNum) || num < 1 || num > ACG_MAX_ORDER_QUANTITY) {
    return acgJsonError(`购买数量须在 1~${ACG_MAX_ORDER_QUANTITY} 之间`);
  }

  try {
    const product = await resolveAcgProductByCode(auth.service, code, {
      pricingConfig: auth.pricingConfig,
    });
    if (!product) {
      return acgJsonError("商品不存在#0");
    }

    const selected = resolveSelectedSku(product, race);
    if (!selected.ok) {
      return acgJsonError(selected.msg);
    }
    if (selected.normalizedDeliveryType !== "automatic" && num > MANUAL_FORM_MAX_ORDER_QUANTITY) {
      return acgJsonError(`实体卡/人工代充商品单笔限购 ${MANUAL_FORM_MAX_ORDER_QUANTITY} 件`);
    }

    const price = Number((selected.unitPrice * num).toFixed(2));
    return acgJsonSuccess({ price, currency_code: "CNY" });
  } catch (err) {
    console.error("[AcgShared] valuation error:", err instanceof Error ? err.message : String(err));
    return acgJsonError("商品计价失败，请稍后重试", 500);
  }
}
