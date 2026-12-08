import { NextResponse } from "next/server";

import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import {
  computeCustomerTrustProfile,
  toPublicPaymentLimitProfile,
} from "@/lib/risk/customer-trust-policy.mjs";
import { resolveUserPaymentTrustProfile } from "@/lib/risk/customer-trust-service";

export const dynamic = "force-dynamic";

function jsonNoStore(body: unknown, status = 200) {
  const response = NextResponse.json(body, { status });
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export async function GET() {
  try {
    if (!hasSupabaseServerConfig()) {
      return jsonNoStore({
        profile: toPublicPaymentLimitProfile(computeCustomerTrustProfile({ isGuest: true })),
      });
    }

    const supabase = getSupabaseServerClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user) {
      return jsonNoStore({
        profile: toPublicPaymentLimitProfile(computeCustomerTrustProfile({ isGuest: true })),
      });
    }

    const isGuest = isGuestAuthUser(user);
    const trustProfile = await resolveUserPaymentTrustProfile(supabase, {
      userId: user.id,
      isGuest,
      accountCreatedAt: user.created_at ?? null,
    });

    return jsonNoStore({
      profile: toPublicPaymentLimitProfile(trustProfile),
    });
  } catch {
    return jsonNoStore({
      profile: toPublicPaymentLimitProfile(computeCustomerTrustProfile({ isGuest: true })),
    });
  }
}
