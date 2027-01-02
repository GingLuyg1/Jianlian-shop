import { NextRequest, NextResponse } from "next/server";

import {
  authenticateDujiaoUpstreamRequest,
  dujiaoJsonError,
} from "@/lib/v1/dujiao-upstream-auth";
import { loadDujiaoUpstreamCatalog } from "@/lib/v1/dujiao-upstream-catalog";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(request: NextRequest, context: RouteContext) {
  const auth = await authenticateDujiaoUpstreamRequest(request, "GET", { rateLimitPolicy: "v1_merchant_catalog_sync" });
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const cleanId = String(id ?? "").trim();
    if (!cleanId || !/^[a-zA-Z0-9_-]{1,64}$/.test(cleanId)) {
      return dujiaoJsonError(400, "invalid_product_id", "商品 ID 格式无效");
    }

    const { products } = await loadDujiaoUpstreamCatalog(auth.service, {
      pricingConfig: auth.pricingConfig,
    });
    const numericId = /^\d+$/.test(cleanId) ? Number(cleanId) : null;
    const matched = products.find(
      (p) => (numericId !== null && p.id === numericId) || p.product_code === cleanId
    );

    if (!matched) {
      return dujiaoJsonError(404, "product_not_found", "商品不存在、已下架或未开放自动发货对接");
    }

    return NextResponse.json(
      {
        ok: true,
        product: matched,
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (err) {
    console.error("[DujiaoUpstream] product detail error:", err instanceof Error ? err.message : String(err));
    return dujiaoJsonError(500, "catalog_load_failed", "商品详情读取失败，请稍后重试");
  }
}
