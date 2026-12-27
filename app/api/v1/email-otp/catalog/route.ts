import { NextRequest, NextResponse } from "next/server";

import {
  authenticateAgentV1Request,
  v1JsonError,
  v1RateLimitError,
  v1SuccessHeaders,
} from "@/lib/auth/agent-v1-auth";
import {
  getCachedFivemailBalance,
  getCachedFivemailShopStockMap,
  isFivemailAutoPurchaseEnabled,
} from "@/lib/providers/fivemail/client";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";
import { sanitizeB2bText } from "@/lib/v1/b2b-catalog-sanitizer.mjs";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const ipLimit = checkRateLimit("catalog_read", `v1_email_otp_catalog:${getRequestSourceKey(request)}`);
  if (!ipLimit.allowed) {
    return v1RateLimitError(ipLimit, "Too many requests from this IP. Please retry later.");
  }

  const auth = await authenticateAgentV1Request(request, { requireMerchantCredentials: true });
  if (!auth.ok) return auth.response;

  const autoPurchaseReady = isFivemailAutoPurchaseEnabled();
  const [liveBalance, liveStockMap] = autoPurchaseReady
    ? await Promise.all([
        getCachedFivemailBalance({ timeoutMs: 3000 }),
        getCachedFivemailShopStockMap({ timeoutMs: 3500 }),
      ])
    : [null, null];

  const { data: rows, error } = await auth.reader
    .from("fivemail_services")
    .select("code,name,category,description,upstream_price_usd,sell_price_cny,stock,is_hot,sort_order")
    .eq("enabled", true)
    .order("sort_order", { ascending: true })
    .order("code", { ascending: true });

  if (error) {
    return v1JsonError(500, "邮箱接码目录读取失败，请稍后重试", v1SuccessHeaders(auth.rateLimit));
  }

  const balanceKnown = liveBalance !== null;
  const items = ((rows ?? []) as Array<Record<string, unknown>>).map((row) => {
    const code = String(row.code ?? "");
    const liveEntry = liveStockMap?.get(code);
    const rawStock = liveEntry ? Math.max(0, liveEntry.stock) : Math.max(0, Number(row.stock ?? 0));
    const unitUsd = Math.max(
      0.01,
      Number(liveEntry?.price && liveEntry.price > 0 ? liveEntry.price : row.upstream_price_usd ?? 0.04)
    );
    const affordable = !balanceKnown || liveBalance + 1e-9 >= unitUsd;
    return {
      service_code: code,
      name: sanitizeB2bText(String(row.name ?? code)) ?? code,
      category: String(row.category ?? "cloud"),
      description: sanitizeB2bText(String(row.description ?? "")) ?? "",
      sell_price_cny: Number(Number(row.sell_price_cny ?? 0).toFixed(2)),
      stock: affordable ? rawStock : 0,
      is_hot: Boolean(row.is_hot),
    };
  });

  return NextResponse.json(
    {
      code: 200,
      message: "success",
      timestamp: Date.now(),
      data: {
        available: autoPurchaseReady,
        total: items.length,
        items,
      },
    },
    { headers: { "Cache-Control": "no-store", ...v1SuccessHeaders(auth.rateLimit) } }
  );
}
