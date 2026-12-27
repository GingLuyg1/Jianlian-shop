import { NextRequest, NextResponse } from "next/server";

import {
  authenticateAgentV1Request,
  v1JsonError,
  v1RateLimitError,
  v1SuccessHeaders,
} from "@/lib/auth/agent-v1-auth";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";
import { loadMerchantTempPhoneCatalog } from "@/lib/v1/temp-phone-open-api-service";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const ipLimit = checkRateLimit("catalog_read", `v1_tp_catalog:${getRequestSourceKey(request)}`);
  if (!ipLimit.allowed) {
    return v1RateLimitError(ipLimit, "Too many requests from this IP. Please retry later.");
  }

  const auth = await authenticateAgentV1Request(request, { requireMerchantCredentials: true });
  if (!auth.ok) return auth.response;

  const sp = request.nextUrl.searchParams;
  const rawProduct = String(sp.get("product") ?? "telegram").trim().toLowerCase();
  const product = /^[a-z0-9][a-z0-9_-]{0,40}$/.test(rawProduct) ? rawProduct : "telegram";
  const rawCountry = String(sp.get("country") ?? "").trim().toLowerCase();
  const country = rawCountry && /^[a-z0-9][a-z0-9_-]{0,40}$/.test(rawCountry) ? rawCountry : "";
  const inStockOnly = sp.get("in_stock_only") !== "false";

  try {
    const data = await loadMerchantTempPhoneCatalog({ product, country, inStockOnly });
    return NextResponse.json(
      { code: 200, message: "success", timestamp: Date.now(), data },
      { headers: { "Cache-Control": "no-store", ...v1SuccessHeaders(auth.rateLimit) } }
    );
  } catch (err) {
    console.error("[V1TempPhoneCatalog] error", err instanceof Error ? err.message : String(err));
    return v1JsonError(503, "全球接码实时目录暂不可用，请稍后重试");
  }
}
