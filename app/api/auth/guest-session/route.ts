import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { checkRateLimit, checkRequestSize, getClientIp, getRequestSourceKey } from "@/lib/security/rate-limit";
import { isTurnstileConfigured, verifyTurnstileToken } from "@/lib/security/turnstile";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const GUEST_EMAIL_DOMAIN = "guest.jianlian.shop";

function isValidEmail(value: string) {
  return /^[^\s@%\\]+@[^\s@%\\]+\.[^\s@%\\]+$/.test(value);
}

function hashEmailBucket(email: string) {
  return createHash("sha256").update(email).digest("hex").slice(0, 24);
}

function buildCanonicalGuestEmail(contactEmail: string) {
  const hash16 = createHash("sha256").update(contactEmail).digest("hex").slice(0, 16);
  return `guest_${hash16}@${GUEST_EMAIL_DOMAIN}`;
}

export async function POST(request: Request) {
  try {
    if (!hasSupabaseServerConfig()) {
      return NextResponse.json({ error: "服务配置未就绪，请稍后重试" }, { status: 503 });
    }

    const sizeError = checkRequestSize(request, 4 * 1024);
    if (sizeError) return sizeError;

    const ipRateLimit = checkRateLimit("order_create", `guest_session:ip:${getRequestSourceKey(request)}`);
    if (!ipRateLimit.allowed) return ipRateLimit.response!;

    const body = (await request.json().catch(() => null)) as { email?: string; turnstileToken?: string } | null;
    const contactEmail = String(body?.email ?? "").trim().toLowerCase();
    if (!contactEmail || !isValidEmail(contactEmail) || contactEmail.length > 160) {
      return NextResponse.json({ error: "请输入有效的接收邮箱后再下单" }, { status: 400 });
    }

    const emailRateLimit = checkRateLimit(
      "auth_resend",
      `guest_session:email:${hashEmailBucket(contactEmail)}`
    );
    if (!emailRateLimit.allowed) {
      return NextResponse.json(
        { error: "该邮箱游客下单初始化过于频繁，请 5 分钟后再试或直接登录购买" },
        { status: 429 }
      );
    }

    const supabase = getSupabaseServerClient();
    const {
      data: { user: existingUser },
    } = await supabase.auth.getUser();

    // Signed-in regular member: never overwrite their session.
    if (existingUser && !isGuestAuthUser(existingUser)) {
      return NextResponse.json({ ok: true, isGuest: false });
    }

    // Signed-in guest already matching this contact email: keep current session cleanly.
    const existingGuestContact = String(existingUser?.user_metadata?.contact_email ?? "").trim().toLowerCase();
    if (existingUser && existingGuestContact === contactEmail) {
      return NextResponse.json({ ok: true, isGuest: true });
    }

    if (isTurnstileConfigured()) {
      const turnstileResult = await verifyTurnstileToken(body?.turnstileToken, getClientIp(request));
      if (!turnstileResult.ok) {
        return NextResponse.json(
          { error: turnstileResult.message || "请先完成安全验证后再提交订单", code: turnstileResult.code },
          { status: turnstileResult.code === "TURNSTILE_UPSTREAM_ERROR" || turnstileResult.code === "TURNSTILE_TIMEOUT" ? 503 : 400 }
        );
      }
    }

    const service = getSupabaseServiceRoleClient();
    if (!service) {
      return NextResponse.json({ error: "游客下单通道暂未就绪，请登录后购买" }, { status: 503 });
    }

    const canonicalEmail = buildCanonicalGuestEmail(contactEmail);
    const guestDisplayName = `游客 (${contactEmail.slice(0, 48)})`;
    const sessionPassword = `G!${randomBytes(24).toString("base64url")}9a`;

    // Deduplicate: reuse existing guest account for the same contact email (canonical or legacy guest row).
    let targetGuestId: string | null = null;
    let targetGuestEmail: string | null = null;

    const { data: canonicalProfile } = await service
      .from("profiles")
      .select("id,email")
      .eq("email", canonicalEmail)
      .maybeSingle();

    if (canonicalProfile?.id && canonicalProfile.email) {
      targetGuestId = String(canonicalProfile.id);
      targetGuestEmail = String(canonicalProfile.email);
    } else {
      const { data: legacyProfiles } = await service
        .from("profiles")
        .select("id,email")
        .eq("display_name", guestDisplayName)
        .ilike("email", `%@${GUEST_EMAIL_DOMAIN}`)
        .order("created_at", { ascending: true })
        .limit(1);

      const legacyMatch = Array.isArray(legacyProfiles) ? legacyProfiles[0] : null;
      if (legacyMatch?.id && legacyMatch.email) {
        targetGuestId = String(legacyMatch.id);
        targetGuestEmail = String(legacyMatch.email);
      }
    }

    if (targetGuestId && targetGuestEmail) {
      const { error: updateError } = await service.auth.admin.updateUserById(targetGuestId, {
        password: sessionPassword,
        email_confirm: true,
        user_metadata: {
          is_guest: true,
          contact_email: contactEmail,
        },
      });
      if (!updateError) {
        const { error: reuseSignInError } = await supabase.auth.signInWithPassword({
          email: targetGuestEmail,
          password: sessionPassword,
        });
        if (!reuseSignInError) {
          return NextResponse.json({ ok: true, isGuest: true, reused: true });
        }
        console.warn("[GuestSession] reuse signInWithPassword failed, falling back", reuseSignInError.message);
      } else {
        console.warn("[GuestSession] updateUserById failed, falling back", updateError.message);
      }
    }

    const { data: created, error: createError } = await service.auth.admin.createUser({
      email: canonicalEmail,
      password: sessionPassword,
      email_confirm: true,
      user_metadata: {
        is_guest: true,
        contact_email: contactEmail,
      },
    });

    if (createError || !created?.user) {
      console.error("[GuestSession] createUser failed", createError?.message ?? "unknown");
      return NextResponse.json({ error: "创建游客会话失败，请稍后重试或登录购买" }, { status: 500 });
    }

    // Best-effort profile bootstrap so all downstream profile checks work smoothly.
    await service
      .from("profiles")
      .upsert(
        {
          id: created.user.id,
          email: canonicalEmail,
          display_name: guestDisplayName,
          role: "user",
        },
        { onConflict: "id" }
      )
      .then(() => undefined, () => undefined);

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: canonicalEmail,
      password: sessionPassword,
    });

    if (signInError) {
      console.error("[GuestSession] signInWithPassword failed", signInError.message);
      return NextResponse.json({ error: "游客会话初始化失败，请重试" }, { status: 500 });
    }

    return NextResponse.json({ ok: true, isGuest: true });
  } catch (error) {
    console.error("[GuestSession] unexpected error", error instanceof Error ? error.message : String(error));
    return NextResponse.json({ error: "游客下单初始化失败，请稍后重试" }, { status: 500 });
  }
}
