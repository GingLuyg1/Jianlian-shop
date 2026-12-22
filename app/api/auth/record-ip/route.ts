import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { mergeSameEmailGuestsForVerifiedAccount } from "@/lib/orders/claim-guest-orders";
import { recordUserNetworkAndEvaluateReferralSafe } from "@/lib/promotion/referral-commission-service";
import { checkRateLimit, getClientIp, getRequestSourceKey } from "@/lib/security/rate-limit";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const sourceKey = getRequestSourceKey(request);
  const limit = checkRateLimit("auth_ip_record", sourceKey);
  if (!limit.allowed) {
    return limit.response ?? NextResponse.json({ ok: false, error: "请求过于频繁" }, { status: 429 });
  }

  if (!hasSupabaseServerConfig()) {
    return NextResponse.json({ ok: false }, { status: 200 });
  }

  try {
    const supabase = getSupabaseServerClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ ok: false, error: "未登录" }, { status: 401 });
    }

    const body = (await request.json().catch(() => null)) as {
      eventType?: string;
    } | null;
    const eventType = body?.eventType === "register" ? "register" : "login";
    const clientIp = getClientIp(request);

    const result = await recordUserNetworkAndEvaluateReferralSafe({
      userId: user.id,
      clientIp,
      eventType,
    });

    // Server-verified formal account with confirmed email: best-effort idempotent
    // merge of any historical zero-balance same-email guest accounts.
    if (!isGuestAuthUser(user) && user.email && user.email_confirmed_at) {
      const service = getSupabaseServiceRoleClient();
      if (service) {
        await mergeSameEmailGuestsForVerifiedAccount(service, {
          userId: user.id,
          email: user.email,
          emailConfirmedAt: user.email_confirmed_at,
          isGuest: false,
        }).catch(() => undefined);
      }
    }

    return NextResponse.json({
      ok: true,
      evaluated: result.ok,
      flagged: result.flagged,
    });
  } catch {
    return NextResponse.json({ ok: false }, { status: 200 });
  }
}
