import type { NextRequest } from "next/server";

import { acgJsonSuccess, authenticateAcgFakaRequest } from "@/lib/shared-protocol/acg-faka-auth";
import { ACG_SHOP_NAME } from "@/lib/shared-protocol/acg-faka-catalog";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await authenticateAcgFakaRequest(request, { rateLimitPolicy: "v1_merchant_catalog_sync" });
  if (!auth.ok) return auth.response;

  return acgJsonSuccess({
    shopName: ACG_SHOP_NAME,
    balance: auth.balance,
    currency_code: "CNY",
  });
}
