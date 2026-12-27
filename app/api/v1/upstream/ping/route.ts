import { NextRequest, NextResponse } from "next/server";

import { authenticateDujiaoUpstreamRequest } from "@/lib/v1/dujiao-upstream-auth";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await authenticateDujiaoUpstreamRequest(request, "POST", { rateLimitPolicy: "v1_merchant_catalog_sync" });
  if (!auth.ok) return auth.response;

  return NextResponse.json(
    {
      ok: true,
      site_name: "Jianlian",
      balance: auth.balance.toFixed(2),
      currency: "CNY",
      protocol_version: "1.0",
      member_level: "agent",
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
