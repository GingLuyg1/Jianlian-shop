import { NextResponse, type NextRequest } from "next/server";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { getSafeInternalRedirect } from "@/lib/auth/redirect";
import { getAuthSiteOrigin, getRequestSiteOrigin } from "@/lib/auth/site-origin";
import { mergeSameEmailGuestsForVerifiedAccount } from "@/lib/orders/claim-guest-orders";
import { recordUserNetworkAndEvaluateReferralSafe } from "@/lib/promotion/referral-commission-service";
import { getClientIp } from "@/lib/security/rate-limit";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { GOOGLE_SIGNUP_COOKIE, readGoogleSignupIntent, isGoogleSignupAfterIntent } from "@/lib/auth/google-signup-intent";

function finish(response: NextResponse) {
  response.cookies.set(GOOGLE_SIGNUP_COOKIE, "", { httpOnly: true, sameSite: "lax", path: "/auth", maxAge: 0 });
  response.headers.set("Cache-Control", "no-store");
  return response;
}

function loginError(
  siteOrigin: string,
  reason: "config" | "invalid_link" | "restricted" | "invite" | "google_failed" | "google_cancelled"
) {
  const target = new URL("/login", siteOrigin);
  target.searchParams.set("auth_error", reason);
  return finish(NextResponse.redirect(target));
}

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const siteOrigin = getAuthSiteOrigin(getRequestSiteOrigin(request));
  const code = requestUrl.searchParams.get("code");
  const next = getSafeInternalRedirect(
    requestUrl.searchParams.get("next") ??
      requestUrl.searchParams.get("redirect") ??
      requestUrl.searchParams.get("returnTo"),
    "/"
  );

  if (!hasSupabaseServerConfig()) return loginError(siteOrigin, "config");
  const oauthError = (requestUrl.searchParams.get("error") ?? "").trim().toLowerCase();
  const oauthErrorDescription = (requestUrl.searchParams.get("error_description") ?? "").trim().toLowerCase();
  if (oauthError) {
    if (oauthError === "access_denied") {
      return loginError(siteOrigin, "google_cancelled");
    }
    if (
      oauthError === "server_error" ||
      oauthError === "temporarily_unavailable" ||
      oauthErrorDescription.includes("exchange external code") ||
      oauthErrorDescription.includes("oauth")
    ) {
      return loginError(siteOrigin, "google_failed");
    }
    return loginError(siteOrigin, "invalid_link");
  }
  if (!code) return loginError(siteOrigin, "invalid_link");

  const supabase = getSupabaseServerClient();
  try {
    const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
    if (exchangeError) {
      await supabase.auth.signOut({ scope: "local" });
      return loginError(siteOrigin, "invalid_link");
    }

    // OTP, Google and password login must respect the same real account locks.
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      await supabase.auth.signOut({ scope: "local" });
      return loginError(siteOrigin, "restricted");
    }
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("account_status,risk_status")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError || !profile || profile.account_status === "disabled" || profile.risk_status === "blocked") {
      await supabase.auth.signOut({ scope: "local" });
      return loginError(siteOrigin, "restricted");
    }

    // A recently created returning account is NOT a new signup. Only a signed,
    // same-browser registration intent predating the Auth server's creation time qualifies.
    const value = request.cookies.get(GOOGLE_SIGNUP_COOKIE)?.value;
    const intent = value ? readGoogleSignupIntent(value, process.env.AUTH_OAUTH_INTENT_SECRET) : null;
    if (value && (!intent || requestUrl.searchParams.get("signup_nonce") !== intent.nonce)) {
      await supabase.auth.signOut({ scope: "local" });
      return loginError(siteOrigin, "invite");
    }
    const isGoogle = user.app_metadata?.provider === "google"
      || user.identities?.some(identity => identity.provider === "google");
    const isFreshGoogleSignup = Boolean(intent && isGoogle && isGoogleSignupAfterIntent(user.created_at, intent));
    if (isFreshGoogleSignup && intent) {
      const { error: bindError } = await supabase.rpc("bind_referrer_by_code", {
        input_invite_code: intent.invite,
      });
      if (bindError) {
        await supabase.auth.signOut({ scope: "local" });
        return loginError(siteOrigin, "invite");
      }
    }

    await recordUserNetworkAndEvaluateReferralSafe({
      userId: user.id,
      clientIp: getClientIp(request),
      eventType: isFreshGoogleSignup ? "register" : "login",
    });

    // Server-verified formal account with confirmed email: best-effort atomic merge
    // of historical zero-balance same-email guest accounts (never blocks sign-in).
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

    return finish(NextResponse.redirect(new URL(next, siteOrigin)));
  } catch {
    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    return loginError(siteOrigin, "restricted");
  }
}
