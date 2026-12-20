import { NextRequest, NextResponse } from "next/server";

import {
  authenticateAgentV1Request,
  v1JsonError,
  v1RateLimitError,
  v1SuccessHeaders,
} from "@/lib/auth/agent-v1-auth";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

function toSafeMoney(value: unknown): number {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return 0;
  return Number(n.toFixed(2));
}

export async function GET(request: NextRequest) {
  const ipLimit = checkRateLimit("catalog_read", `v1_assets:${getRequestSourceKey(request)}`);
  if (!ipLimit.allowed) {
    return v1RateLimitError(ipLimit, "Too many requests from this IP. Please retry later.");
  }

  try {
    const auth = await authenticateAgentV1Request(request, { requireMerchantCredentials: true });
    if (!auth.ok) return auth.response;

    const { data: profile, error: profileErr } = await auth.reader
      .from("profiles")
      .select("balance, account_status, created_at")
      .eq("id", auth.userId)
      .maybeSingle();

    if (profileErr || !profile) {
      return v1JsonError(503, "Merchant asset lookup unavailable");
    }

    return NextResponse.json(
      {
        code: 200,
        message: "success",
        timestamp: Date.now(),
        data: {
          userId: auth.userId,
          email: auth.email,
          appId: auth.appId,
          balance: toSafeMoney(profile.balance),
          currency: "CNY",
          accountStatus: String(profile.account_status ?? "active"),
          ipWhitelistEnforced: auth.ipWhitelistEnforced,
          rateLimit: {
            limitPerMinute: auth.rateLimit.limitPerMinute,
            remaining: auth.rateLimit.remaining,
          },
        },
      },
      {
        headers: {
          "Cache-Control": "no-store",
          ...v1SuccessHeaders(auth.rateLimit),
        },
      }
    );
  } catch (err: unknown) {
    console.error("[V1Assets] error", err instanceof Error ? err.message : String(err));
    return v1JsonError(500, "Internal server error");
  }
}
