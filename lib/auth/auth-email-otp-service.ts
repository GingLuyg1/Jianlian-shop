import "server-only";

import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import { renderAuthOtpEmail, type AuthEmailOtpPurpose } from "@/lib/email/auth-otp-templates";
import { sendEmail } from "@/lib/email/provider";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { isGuestAuthUser } from "@/lib/auth/guest-user";

export type { AuthEmailOtpPurpose };

export const AUTH_OTP_TTL_SECONDS = 10 * 60;
export const AUTH_OTP_COOLDOWN_SECONDS = 60;
export const AUTH_OTP_MAX_ATTEMPTS = 5;
export const AUTH_OTP_MAX_PER_HOUR_EMAIL = 6;
export const AUTH_OTP_MAX_PER_HOUR_IP = 20;

export type IssueAuthEmailOtpResult =
  | {
      ok: true;
      otpId: string;
      expiresInSeconds: number;
      cooldownSeconds: number;
      message: string;
    }
  | {
      ok: false;
      code: string;
      message: string;
      status: number;
      waitSeconds?: number;
    };

export type VerifyAuthEmailOtpResult =
  | {
      valid: true;
      otpId: string;
    }
  | {
      valid: false;
      code: string;
      message: string;
      remainingAttempts?: number;
    };

export type AuthEmailUserLookupResult =
  | {
      ok: true;
      found: boolean;
      userId: string | null;
      email: string | null;
      emailConfirmed: boolean;
      isGuest: boolean;
      bannedUntil: string | null;
      degraded?: boolean;
    }
  | {
      ok: false;
      code: string;
      message: string;
    };

type AuthOtpRow = {
  id: string;
  purpose: string;
  email: string;
  user_id: string | null;
  code_hash: string;
  attempt_count: number;
  max_attempts: number;
  status: string;
  expires_at: string;
  consumed_at: string | null;
  created_at: string;
};

export function normalizeOtpEmail(email: string): string {
  return email.trim().toLowerCase();
}

function getAuthOtpPepper(): string {
  const configured =
    process.env.AUTH_OTP_PEPPER?.trim() ||
    process.env.EMAIL_CODE_PEPPER?.trim() ||
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    "";
  return configured ? `v2:${configured}` : "v2:jianlian-auth-otp-default-pepper";
}

export function hashAuthOtpCode(code: string): string {
  return createHash("sha256")
    .update(`${getAuthOtpPepper()}:${code.trim()}`, "utf8")
    .digest("hex");
}

export function safeOtpHashEquals(expectedHex: string, actualHex: string): boolean {
  const a = Buffer.from(expectedHex.trim().toLowerCase(), "utf8");
  const b = Buffer.from(actualHex.trim().toLowerCase(), "utf8");
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function isMissingRpcOrTableError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = String((error as { code?: unknown }).code ?? "");
  const message = String((error as { message?: unknown }).message ?? "");
  const details = String((error as { details?: unknown }).details ?? "");
  const text = `${code} ${message} ${details}`;
  return (
    code === "42883" ||
    code === "PGRST202" ||
    code === "42P01" ||
    code === "PGRST205" ||
    /Could not find the function|function .* does not exist|schema cache/i.test(text)
  );
}

function normalizeClientIp(raw: string | null | undefined): string | null {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed || trimmed.toLowerCase() === "unknown") return null;
  return trimmed.slice(0, 64);
}

export async function lookupAuthUserByEmail(
  email: string,
  serviceOverride?: SupabaseClient | null,
): Promise<AuthEmailUserLookupResult> {
  const normalizedEmail = normalizeOtpEmail(email);
  const service = serviceOverride ?? getSupabaseServiceRoleClient();
  if (!service) {
    return {
      ok: false,
      code: "AUTH_SERVICE_UNAVAILABLE",
      message: "认证服务暂不可用，请稍后重试",
    };
  }

  const { data, error } = await service.rpc("auth_lookup_user_by_email", {
    p_email: normalizedEmail,
  });

  if (!error && data && typeof data === "object") {
    const payload = data as {
      found?: unknown;
      user_id?: unknown;
      email?: unknown;
      email_confirmed?: unknown;
      is_guest?: unknown;
      banned_until?: unknown;
    };
    return {
      ok: true,
      found: Boolean(payload.found),
      userId: typeof payload.user_id === "string" && payload.user_id ? payload.user_id : null,
      email: typeof payload.email === "string" && payload.email ? payload.email : null,
      emailConfirmed: Boolean(payload.email_confirmed),
      isGuest: Boolean(payload.is_guest),
      bannedUntil: typeof payload.banned_until === "string" && payload.banned_until ? payload.banned_until : null,
    };
  }

  // Backward-compatible degradation when target database has not yet applied the RPC migration.
  if (isMissingRpcOrTableError(error)) {
    try {
      const { data: profile, error: profileErr } = await service
        .from("profiles")
        .select("id, email")
        .eq("email", normalizedEmail)
        .maybeSingle();

      if (profileErr) {
        return {
          ok: false,
          code: "AUTH_LOOKUP_FAILED",
          message: "账号校验暂不可用，请稍后重试",
        };
      }

      if (!profile?.id) {
        return {
          ok: true,
          found: false,
          userId: null,
          email: null,
          emailConfirmed: false,
          isGuest: false,
          bannedUntil: null,
          degraded: true,
        };
      }

      const authRes = await service.auth.admin.getUserById(String(profile.id)).catch(() => null);
      const authUser = authRes?.data?.user ?? null;
      const bannedUntil =
        authUser && "banned_until" in authUser && typeof (authUser as { banned_until?: unknown }).banned_until === "string"
          ? ((authUser as { banned_until?: string }).banned_until ?? null)
          : null;

      return {
        ok: true,
        found: true,
        userId: String(profile.id),
        email: normalizedEmail,
        emailConfirmed: Boolean(authUser?.email_confirmed_at),
        isGuest: authUser ? isGuestAuthUser(authUser) : normalizedEmail.endsWith("@guest.jianlian.shop"),
        bannedUntil,
        degraded: true,
      };
    } catch {
      return {
        ok: false,
        code: "AUTH_LOOKUP_FAILED",
        message: "账号校验暂不可用，请稍后重试",
      };
    }
  }

  return {
    ok: false,
    code: "AUTH_LOOKUP_FAILED",
    message: "账号校验暂不可用，请稍后重试",
  };
}

export async function revokeAuthUserSessions(
  userId: string,
  serviceOverride?: SupabaseClient | null,
): Promise<{ ok: boolean; degraded?: boolean }> {
  const service = serviceOverride ?? getSupabaseServiceRoleClient();
  if (!service || !userId) {
    return { ok: false, degraded: true };
  }

  try {
    const { error } = await service.rpc("auth_revoke_user_sessions", {
      p_user_id: userId,
    });

    if (!error) {
      return { ok: true };
    }

    if (isMissingRpcOrTableError(error)) {
      const adminAuth = service.auth.admin as unknown as {
        signOut?: (jwt: string, scope?: "global" | "local" | "others") => Promise<unknown>;
      };
      if (typeof adminAuth.signOut === "function") {
        // Note: Supabase JS admin.signOut expects a user JWT; without a JWT it cannot revoke by userId alone.
        console.warn("[AuthSessionRevoke] RPC auth_revoke_user_sessions not migrated yet; skipping server-side session wipe for user", userId);
      } else {
        console.warn("[AuthSessionRevoke] RPC auth_revoke_user_sessions not migrated yet", userId);
      }
      return { ok: false, degraded: true };
    }

    console.warn("[AuthSessionRevoke] auth_revoke_user_sessions failed:", error.message);
    return { ok: false };
  } catch (err) {
    console.warn("[AuthSessionRevoke] unexpected error:", err instanceof Error ? err.message : String(err));
    return { ok: false };
  }
}

export async function issueAuthEmailOtp(input: {
  purpose: AuthEmailOtpPurpose;
  email: string;
  userId?: string | null;
  clientIp?: string | null;
  metadata?: Record<string, unknown>;
  service?: SupabaseClient | null;
}): Promise<IssueAuthEmailOtpResult> {
  const normalizedEmail = normalizeOtpEmail(input.email);
  const clientIp = normalizeClientIp(input.clientIp);
  const service = input.service ?? getSupabaseServiceRoleClient();
  if (!service) {
    return {
      ok: false,
      code: "OTP_SERVICE_UNAVAILABLE",
      message: "验证码服务暂不可用，请稍后重试",
      status: 503,
    };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const oneHourAgoIso = new Date(nowMs - 3600 * 1000).toISOString();

  // Persistent per-email cooldown (60s) and hourly quota, ignoring rows that failed to send.
  const { data: recentEmailRows, error: recentEmailErr } = await service
    .from("auth_email_otps")
    .select("id, created_at, status")
    .eq("purpose", input.purpose)
    .eq("email", normalizedEmail)
    .neq("status", "failed")
    .gte("created_at", oneHourAgoIso)
    .order("created_at", { ascending: false })
    .limit(AUTH_OTP_MAX_PER_HOUR_EMAIL + 1);

  if (recentEmailErr) {
    console.error("[AuthEmailOtp] Failed to check email rate limit:", recentEmailErr.message);
    return {
      ok: false,
      code: "OTP_STORAGE_UNAVAILABLE",
      message: "验证码服务暂不可用，请稍后重试",
      status: 503,
    };
  }

  const emailRows = (recentEmailRows ?? []) as Array<{ id: string; created_at: string; status: string }>;
  if (emailRows.length > 0) {
    const latestMs = Date.parse(emailRows[0].created_at);
    if (Number.isFinite(latestMs)) {
      const elapsedSec = Math.floor((nowMs - latestMs) / 1000);
      if (elapsedSec < AUTH_OTP_COOLDOWN_SECONDS) {
        const waitSeconds = Math.max(1, AUTH_OTP_COOLDOWN_SECONDS - elapsedSec);
        return {
          ok: false,
          code: "OTP_COOLDOWN",
          message: `请等待 ${waitSeconds} 秒后再重新获取验证码`,
          status: 429,
          waitSeconds,
        };
      }
    }
  }

  if (emailRows.length >= AUTH_OTP_MAX_PER_HOUR_EMAIL) {
    return {
      ok: false,
      code: "OTP_EMAIL_RATE_LIMITED",
      message: "该邮箱获取验证码过于频繁，请 1 小时后再试",
      status: 429,
    };
  }

  // Persistent per-IP hourly quota across auth email OTP sends, ignoring failed deliveries.
  if (clientIp) {
    const { count: ipCount, error: ipCountErr } = await service
      .from("auth_email_otps")
      .select("id", { count: "exact", head: true })
      .eq("client_ip", clientIp)
      .neq("status", "failed")
      .gte("created_at", oneHourAgoIso);

    if (ipCountErr) {
      console.error("[AuthEmailOtp] Failed to check IP rate limit:", ipCountErr.message);
      return {
        ok: false,
        code: "OTP_STORAGE_UNAVAILABLE",
        message: "验证码服务暂不可用，请稍后重试",
        status: 503,
      };
    }

    if ((ipCount ?? 0) >= AUTH_OTP_MAX_PER_HOUR_IP) {
      return {
        ok: false,
        code: "OTP_IP_RATE_LIMITED",
        message: "当前网络获取验证码过于频繁，请稍后再试",
        status: 429,
      };
    }
  }

  // Revoke any previous active OTPs for the same (purpose, email).
  await service
    .from("auth_email_otps")
    .update({ status: "revoked", updated_at: nowIso })
    .eq("purpose", input.purpose)
    .eq("email", normalizedEmail)
    .eq("status", "active");

  const code = String(randomInt(100000, 1000000));
  const codeHash = hashAuthOtpCode(code);
  const expiresAtIso = new Date(nowMs + AUTH_OTP_TTL_SECONDS * 1000).toISOString();

  const { data: inserted, error: insertErr } = await service
    .from("auth_email_otps")
    .insert({
      purpose: input.purpose,
      email: normalizedEmail,
      user_id: input.userId ?? null,
      code_hash: codeHash,
      attempt_count: 0,
      max_attempts: AUTH_OTP_MAX_ATTEMPTS,
      status: "active",
      expires_at: expiresAtIso,
      client_ip: clientIp,
      metadata: input.metadata ?? {},
    })
    .select("id")
    .single();

  if (insertErr || !inserted?.id) {
    console.error("[AuthEmailOtp] Failed to persist OTP:", insertErr?.message ?? "unknown");
    return {
      ok: false,
      code: "OTP_STORAGE_ERROR",
      message: "生成验证码失败，请稍后重试",
      status: 500,
    };
  }

  const otpId = String(inserted.id);
  const rendered = renderAuthOtpEmail({
    purpose: input.purpose,
    code,
    expiresMinutes: Math.floor(AUTH_OTP_TTL_SECONDS / 60),
  });

  const markFailed = async () => {
    await service
      .from("auth_email_otps")
      .update({ status: "failed", updated_at: new Date().toISOString() })
      .eq("id", otpId)
      .then(() => undefined, () => undefined);
  };

  try {
    const sendResult = await sendEmail({
      to: normalizedEmail,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      replyTo: rendered.replyTo,
      templateCode: rendered.templateCode,
      businessType: rendered.businessType,
      idempotencyKey: `auth-otp-${input.purpose}-${otpId}`,
      tags: [
        { name: "category", value: "auth_otp" },
        { name: "purpose", value: input.purpose },
      ],
    });

    if (sendResult.status !== "sent") {
      await markFailed();
      console.error("[AuthEmailOtp] Email send failed:", sendResult.status, sendResult.errorCode, sendResult.errorMessage);
      return {
        ok: false,
        code: sendResult.status === "not_configured" ? "EMAIL_PROVIDER_NOT_CONFIGURED" : "OTP_EMAIL_SEND_FAILED",
        message:
          sendResult.status === "not_configured"
            ? "邮件服务尚未配置，暂时无法发送验证码"
            : `邮件发送失败：${sendResult.errorMessage || "请稍后重试"}`,
        status: sendResult.status === "not_configured" ? 503 : 502,
      };
    }

    return {
      ok: true,
      otpId,
      expiresInSeconds: AUTH_OTP_TTL_SECONDS,
      cooldownSeconds: AUTH_OTP_COOLDOWN_SECONDS,
      message: "验证码已成功发送至邮箱，请查收",
    };
  } catch (err) {
    await markFailed();
    console.error("[AuthEmailOtp] Unexpected error sending email:", err instanceof Error ? err.message : String(err));
    return {
      ok: false,
      code: "OTP_EMAIL_SEND_ERROR",
      message: "发送邮件验证码异常，请稍后重试",
      status: 502,
    };
  }
}

async function incrementOtpAttemptCas(
  service: SupabaseClient,
  row: AuthOtpRow,
): Promise<{ finalAttempts: number; exhausted: boolean }> {
  const maxAttempts = Math.max(1, Number(row.max_attempts || AUTH_OTP_MAX_ATTEMPTS));
  let observedAttempts = Math.max(0, Number(row.attempt_count || 0));
  let finalAttempts = observedAttempts + 1;
  let exhausted = finalAttempts >= maxAttempts;

  for (let retry = 0; retry < maxAttempts; retry += 1) {
    const nextAttempts = observedAttempts + 1;
    const shouldRevoke = nextAttempts >= maxAttempts;
    const nowIso = new Date().toISOString();
    const patch: Record<string, unknown> = {
      attempt_count: nextAttempts,
      updated_at: nowIso,
    };
    if (shouldRevoke) {
      patch.status = "revoked";
    }

    const { data: updatedRows, error: updateErr } = await service
      .from("auth_email_otps")
      .update(patch)
      .eq("id", row.id)
      .eq("status", "active")
      .eq("attempt_count", observedAttempts)
      .select("attempt_count, status");

    if (!updateErr && Array.isArray(updatedRows) && updatedRows.length === 1) {
      finalAttempts = Number(updatedRows[0].attempt_count ?? nextAttempts);
      exhausted = updatedRows[0].status !== "active" || finalAttempts >= maxAttempts;
      return { finalAttempts, exhausted };
    }

    const { data: latestRow } = await service
      .from("auth_email_otps")
      .select("attempt_count, status")
      .eq("id", row.id)
      .maybeSingle();

    if (!latestRow || latestRow.status !== "active") {
      return { finalAttempts: maxAttempts, exhausted: true };
    }

    const latestAttempts = Number(latestRow.attempt_count ?? 0);
    if (latestAttempts >= maxAttempts) {
      await service
        .from("auth_email_otps")
        .update({ status: "revoked", updated_at: new Date().toISOString() })
        .eq("id", row.id)
        .eq("status", "active");
      return { finalAttempts: latestAttempts, exhausted: true };
    }

    observedAttempts = latestAttempts;
  }

  return { finalAttempts, exhausted };
}

export async function peekAuthEmailOtp(input: {
  purpose: AuthEmailOtpPurpose;
  email: string;
  code: string;
  service?: SupabaseClient | null;
}): Promise<VerifyAuthEmailOtpResult> {
  const normalizedEmail = normalizeOtpEmail(input.email);
  const trimmedCode = String(input.code ?? "").trim();
  if (!trimmedCode) {
    return {
      valid: false,
      code: "OTP_REQUIRED",
      message: "请输入收到的 6 位邮箱验证码",
    };
  }

  const service = input.service ?? getSupabaseServiceRoleClient();
  if (!service) {
    return {
      valid: false,
      code: "OTP_SERVICE_UNAVAILABLE",
      message: "验证码服务暂不可用，请稍后重试",
    };
  }

  const { data: row, error } = await service
    .from("auth_email_otps")
    .select("id, purpose, email, user_id, code_hash, attempt_count, max_attempts, status, expires_at, consumed_at, created_at")
    .eq("purpose", input.purpose)
    .eq("email", normalizedEmail)
    .eq("status", "active")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error("[AuthEmailOtp] peek query failed:", error.message);
    return {
      valid: false,
      code: "OTP_STORAGE_UNAVAILABLE",
      message: "验证码校验暂不可用，请稍后重试",
    };
  }

  if (!row) {
    return {
      valid: false,
      code: "OTP_NOT_FOUND",
      message: "验证码不存在或已过期，请重新获取",
    };
  }

  const typedRow = row as AuthOtpRow;
  const expiresMs = Date.parse(String(typedRow.expires_at ?? ""));
  if (!Number.isFinite(expiresMs) || Date.now() > expiresMs) {
    await service
      .from("auth_email_otps")
      .update({ status: "expired", updated_at: new Date().toISOString() })
      .eq("id", typedRow.id)
      .eq("status", "active");
    return {
      valid: false,
      code: "OTP_EXPIRED",
      message: "验证码已过期，请重新获取",
    };
  }

  const maxAttempts = Math.max(1, Number(typedRow.max_attempts || AUTH_OTP_MAX_ATTEMPTS));
  const currentAttempts = Math.max(0, Number(typedRow.attempt_count || 0));
  if (currentAttempts >= maxAttempts) {
    await service
      .from("auth_email_otps")
      .update({ status: "revoked", updated_at: new Date().toISOString() })
      .eq("id", typedRow.id)
      .eq("status", "active");
    return {
      valid: false,
      code: "OTP_MAX_ATTEMPTS",
      message: "验证码错误次数过多，请重新获取",
      remainingAttempts: 0,
    };
  }

  const candidateHash = hashAuthOtpCode(trimmedCode);
  if (!safeOtpHashEquals(String(typedRow.code_hash ?? ""), candidateHash)) {
    const { finalAttempts, exhausted } = await incrementOtpAttemptCas(service, typedRow);
    const remaining = exhausted ? 0 : Math.max(0, maxAttempts - finalAttempts);
    return {
      valid: false,
      code: exhausted ? "OTP_MAX_ATTEMPTS" : "OTP_INVALID",
      message:
        remaining > 0
          ? `验证码错误，请重新核对（还可尝试 ${remaining} 次）`
          : "验证码错误次数过多，请重新获取",
      remainingAttempts: remaining,
    };
  }

  return {
    valid: true,
    otpId: typedRow.id,
  };
}

export async function consumeAuthEmailOtp(input: {
  purpose: AuthEmailOtpPurpose;
  email: string;
  otpId?: string | null;
  service?: SupabaseClient | null;
}): Promise<{ consumed: boolean; otpId?: string }> {
  const normalizedEmail = normalizeOtpEmail(input.email);
  const service = input.service ?? getSupabaseServiceRoleClient();
  if (!service) return { consumed: false };

  const nowIso = new Date().toISOString();
  let query = service
    .from("auth_email_otps")
    .update({
      status: "consumed",
      consumed_at: nowIso,
      updated_at: nowIso,
    })
    .eq("purpose", input.purpose)
    .eq("email", normalizedEmail)
    .eq("status", "active")
    .gt("expires_at", nowIso);

  if (input.otpId) {
    query = query.eq("id", input.otpId);
  }

  const { data: consumedRows, error } = await query.select("id");
  if (error || !Array.isArray(consumedRows) || consumedRows.length === 0) {
    return { consumed: false };
  }
  return {
    consumed: true,
    otpId: String(consumedRows[0].id),
  };
}

export async function verifyAndConsumeAuthEmailOtp(input: {
  purpose: AuthEmailOtpPurpose;
  email: string;
  code: string;
  service?: SupabaseClient | null;
}): Promise<VerifyAuthEmailOtpResult> {
  const peeked = await peekAuthEmailOtp(input);
  if (!peeked.valid) return peeked;

  const consumed = await consumeAuthEmailOtp({
    purpose: input.purpose,
    email: input.email,
    otpId: peeked.otpId,
    service: input.service,
  });

  if (!consumed.consumed) {
    return {
      valid: false,
      code: "OTP_ALREADY_USED",
      message: "验证码已被使用或已失效，请重新获取",
    };
  }

  return {
    valid: true,
    otpId: peeked.otpId,
  };
}
