import type { NextRequest } from "next/server";

import {
  acgJsonError,
  acgJsonSuccess,
  authenticateAcgFakaRequest,
} from "@/lib/shared-protocol/acg-faka-auth";
import { loadAcgCatalogTree } from "@/lib/shared-protocol/acg-faka-catalog";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await authenticateAcgFakaRequest(request, { rateLimitPolicy: "v1_merchant_catalog_sync" });
  if (!auth.ok) return auth.response;

  try {
    const items = await loadAcgCatalogTree(auth.service, {
      pricingConfig: auth.pricingConfig,
    });
    return acgJsonSuccess(items);
  } catch (err) {
    console.error("[AcgShared] items error:", err instanceof Error ? err.message : String(err));
    return acgJsonError("商品目录读取失败，请稍后重试", 500);
  }
}
