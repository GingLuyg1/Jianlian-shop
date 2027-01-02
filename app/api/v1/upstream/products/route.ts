import { NextRequest, NextResponse } from "next/server";

import {
  authenticateDujiaoUpstreamRequest,
  dujiaoJsonError,
} from "@/lib/v1/dujiao-upstream-auth";
import { loadDujiaoUpstreamCatalog } from "@/lib/v1/dujiao-upstream-catalog";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await authenticateDujiaoUpstreamRequest(request, "GET", { rateLimitPolicy: "v1_merchant_catalog_sync" });
  if (!auth.ok) return auth.response;

  try {
    const sp = request.nextUrl.searchParams;
    const rawPage = Number(sp.get("page") ?? "1");
    const rawPageSize = Number(sp.get("page_size") ?? "50");
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.min(1000, Math.trunc(rawPage)) : 1;
    const pageSize =
      Number.isFinite(rawPageSize) && rawPageSize >= 1 ? Math.min(100, Math.trunc(rawPageSize)) : 50;

    const { products } = await loadDujiaoUpstreamCatalog(auth.service, {
      pricingConfig: auth.pricingConfig,
    });
    const total = products.length;
    const offset = (page - 1) * pageSize;
    const items = products.slice(offset, offset + pageSize);

    return NextResponse.json(
      {
        ok: true,
        page,
        page_size: pageSize,
        total,
        items,
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (err) {
    console.error("[DujiaoUpstream] products error:", err instanceof Error ? err.message : String(err));
    return dujiaoJsonError(500, "catalog_load_failed", "商品目录读取失败，请稍后重试");
  }
}
