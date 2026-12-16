import { NextRequest, NextResponse } from "next/server";

import { authenticateAgentV1Request } from "@/lib/auth/agent-v1-auth";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const rateLimit = checkRateLimit("catalog_read", `v1_assets:${getRequestSourceKey(request)}`);
  if (!rateLimit.allowed) return rateLimit.response!;

  try {
    const auth = await authenticateAgentV1Request(request, { requireMerchantCredentials: true });
    if (!auth.ok) return auth.response;

    const { data: profile } = await auth.reader
      .from("profiles")
      .select("balance, account_status, created_at")
      .eq("id", auth.userId)
      .maybeSingle();

    return NextResponse.json(
      {
        code: 200,
        message: "success",
        timestamp: Date.now(),
        data: {
          userId: auth.userId,
          email: auth.email,
          appId: auth.appId,
          balance: profile?.balance ?? 0,
          currency: "CNY",
          rateLimit: {
            limitPerMinute: rateLimit.limit,
            remaining: rateLimit.remaining,
          },
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: unknown) {
    console.error("[V1Assets] error", err instanceof Error ? err.message : String(err));
    return NextResponse.json(
      { code: 500, message: "Internal server error" },
      { status: 500 }
    );
  }
}
