import { NextResponse } from "next/server";

import { resolveStorefrontUsdtRate } from "@/lib/payments/storefront-usdt-rate";

export const dynamic = "force-dynamic";

export async function GET() {
  const rateInfo = await resolveStorefrontUsdtRate();
  return NextResponse.json(
    {
      rate: rateInfo.rate,
      unit: "USDT",
      quoteCurrency: "CNY",
      effectiveDate: rateInfo.effectiveDate,
      source: rateInfo.source,
      updatedAt: rateInfo.updatedAt ?? null,
    },
    {
      headers: {
        "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
      },
    }
  );
}
