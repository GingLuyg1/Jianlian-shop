import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";

import { isSyntheticGuestEmail } from "@/lib/admin/guest-email";
import { getGuestContactEmail, isGuestAuthUser } from "@/lib/auth/guest-user";
import { checkRateLimit, getClientIp, getRequestSourceKey, readBoundedJsonBody } from "@/lib/security/rate-limit";
import { checkSilentBotGuard } from "@/lib/security/cf-bot-guard";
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

function buildIsolatedGuestEmail(contactEmail: string) {
  const hash16 = createHash("sha256").update(contactEmail).digest("hex").slice(0, 16);
  const nonce = randomBytes(6).toString("hex");
  return `guest_${hash16}_${nonce}@${GUEST_EMAIL_DOMAIN}`;
}

export async function POST(request: Request) {
  let createdOrphanUserId: string | null = null;
  const serviceForCleanup = getSupabaseServiceRoleClient();

  const cleanupOrphanGuest = async (userId: string | null) => {
    if (!userId || !serviceForCleanup) return;
    await serviceForCleanup.auth.admin.deleteUser(userId).then(() => undefined, () => undefined);
    await serviceForCleanup
      .from("profiles")
      .delete()
      .eq("id", userId)
      .then(() => undefined, () => undefined);
  };

  try {
    if (!hasSupabaseServerConfig()) {
      return NextResponse.json({ error: "服务配置未就绪，请稍后重试" }, { status: 503 });
    }

    const botBlocked = checkSilentBotGuard(request, "auth.guest_session");
    if (botBlocked) return botBlocked;

    const ipRateLimit = checkRateLimit("order_create", `guest_session:ip:${getRequestSourceKey(request)}`);
    if (!ipRateLimit.allowed) return ipRateLimit.response!;

    const parsed = await readBoundedJsonBody<{ email?: string; turnstileToken?: string }>(request, 4 * 1024);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;
    const contactEmail = String(body?.email ?? "").trim().toLowerCase();
    if (!contactEmail || !isValidEmail(contactEmail) || contactEmail.length > 160 || isSyntheticGuestEmail(contactEmail)) {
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
    const rawClientIp = getClientIp(request);
    const normalizedClientIp = rawClientIp && rawClientIp !== "unknown" ? rawClientIp.slice(0, 64) : null;
    const existingGuestContact = getGuestContactEmail(existingUser);
    if (existingUser && existingGuestContact === contactEmail) {
      if (normalizedClientIp) {
        const ipWriter = getSupabaseServiceRoleClient();
        if (ipWriter) {
          await ipWriter
            .from("profiles")
            .update({ last_login_ip: normalizedClientIp })
            .eq("id", existingUser.id)
            .then(() => undefined, () => undefined);
        }
      }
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

    const service = serviceForCleanup ?? getSupabaseServiceRoleClient();
    if (!service) {
      return NextResponse.json({ error: "游客下单通道暂未就绪，请登录后购买" }, { status: 503 });
    }

    // Create a fresh isolated guest account per session with immutable app_metadata.is_guest.
    // Admin user management merges same-contact-email guest/member records at display time.
    const isolatedGuestEmail = buildIsolatedGuestEmail(contactEmail);
    const guestDisplayName = `游客 (${contactEmail.slice(0, 48)})`;
    const sessionPassword = `G!${randomBytes(24).toString("base64url")}9a`;

    const { data: created, error: createError } = await service.auth.admin.createUser({
      email: isolatedGuestEmail,
      password: sessionPassword,
      email_confirm: true,
      app_metadata: {
        is_guest: true,
        contact_email: contactEmail,
        signup_source: "server_guest",
      },
      user_metadata: {
        is_guest: true,
        contact_email: contactEmail,
      },
    });

    if (createError || !created?.user) {
      console.error("[GuestSession] createUser failed", createError?.message ?? "unknown");
      return NextResponse.json({ error: "创建游客会话失败，请稍后重试或登录购买" }, { status: 500 });
    }

    createdOrphanUserId = created.user.id;

    // Best-effort profile bootstrap so all downstream profile & IP-based AML checks work smoothly.
    await service
      .from("profiles")
      .upsert(
        {
          id: created.user.id,
          email: isolatedGuestEmail,
          display_name: guestDisplayName,
          role: "user",
          registration_ip: normalizedClientIp,
          last_login_ip: normalizedClientIp,
        },
        { onConflict: "id" }
      )
      .then(() => undefined, () => undefined);

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: isolatedGuestEmail,
      password: sessionPassword,
    });

    if (signInError) {
      console.error("[GuestSession] signInWithPassword failed", signInError.message);
      await cleanupOrphanGuest(createdOrphanUserId);
      createdOrphanUserId = null;
      return NextResponse.json({ error: "游客会话初始化失败，请重试" }, { status: 500 });
    }

    createdOrphanUserId = null;
    return NextResponse.json({ ok: true, isGuest: true });
  } catch (error) {
    if (createdOrphanUserId) {
      await cleanupOrphanGuest(createdOrphanUserId);
    }
    console.error("[GuestSession] unexpected error", error instanceof Error ? error.message : String(error));
    return NextResponse.json({ error: "游客下单初始化失败，请稍后重试" }, { status: 500 });
  }
}
