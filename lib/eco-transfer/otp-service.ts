import "server-only";

import { randomInt, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendEmail } from "@/lib/email/provider";
import {
  buildOtpAntiPhishingText,
  ECO_ERROR_CODES,
  ECO_OTP_COOLDOWN_SECONDS,
  ECO_OTP_MAX_ATTEMPTS,
  ECO_OTP_MAX_PER_HOUR,
  ECO_OTP_TTL_SECONDS,
  formatCentsToYuan,
  normalizeEcoEmail,
  sha256LowerHex,
  targetSiteDisplayName,
  type EcoFundSource,
  type EcoTargetSite,
} from "./protocol.mjs";

export type SendEcoOtpResult =
  | {
      ok: true;
      otpId: string;
      expiresInSeconds: number;
      cooldownSeconds: number;
    }
  | {
      ok: false;
      code: string;
      message: string;
      status: number;
      waitSeconds?: number;
    };

export type VerifyEcoOtpResult =
  | { ok: true }
  | { ok: false; code: "OTP_INVALID_OR_EXPIRED"; message: string; remainingAttempts?: number };

function safeHexEquals(expectedHex: string, actualHex: string): boolean {
  const a = Buffer.from(expectedHex, "utf8");
  const b = Buffer.from(actualHex, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export async function sendEcoTransferEmailOtp(input: {
  service: SupabaseClient;
  userId: string;
  email: string;
  targetSite: EcoTargetSite;
  fundSource: EcoFundSource;
  amountCents: number;
}): Promise<SendEcoOtpResult> {
  const { service, userId, targetSite, fundSource, amountCents } = input;
  const normalizedEmail = normalizeEcoEmail(input.email);
  const nowMs = Date.now();
  const oneHourAgoIso = new Date(nowMs - 3600 * 1000).toISOString();

  // Persistent rate limit: 60s cooldown & max 5 emails per hour per account.
  const { data: recentRows, error: recentErr } = await service
    .from("eco_transfer_otps")
    .select("otp_id, created_at")
    .eq("user_id", userId)
    .gte("created_at", oneHourAgoIso)
    .order("created_at", { ascending: false })
    .limit(ECO_OTP_MAX_PER_HOUR + 1);

  if (recentErr) {
    return {
      ok: false,
      code: "ECO_OTP_STORAGE_ERROR",
      message: "验证码服务暂不可用，请稍后重试",
      status: 503,
    };
  }

  const rows = (recentRows ?? []) as Array<{ otp_id: string; created_at: string }>;
  if (rows.length > 0) {
    const latestMs = Date.parse(rows[0].created_at);
    if (Number.isFinite(latestMs)) {
      const elapsedSec = Math.floor((nowMs - latestMs) / 1000);
      if (elapsedSec < ECO_OTP_COOLDOWN_SECONDS) {
        const waitSeconds = Math.max(1, ECO_OTP_COOLDOWN_SECONDS - elapsedSec);
        return {
          ok: false,
          code: ECO_ERROR_CODES.OTP_RATE_LIMITED,
          message: `操作过于频繁，请等待 ${waitSeconds} 秒后再获取确认码`,
          status: 429,
          waitSeconds,
        };
      }
    }
  }

  if (rows.length >= ECO_OTP_MAX_PER_HOUR) {
    return {
      ok: false,
      code: ECO_ERROR_CODES.OTP_RATE_LIMITED,
      message: "每小时最多发送 5 次跨站划转确认码，请稍后再试",
      status: 429,
    };
  }

  // Invalidate any previously active unconsumed OTPs for this user so only the latest context-bound code works.
  await service
    .from("eco_transfer_otps")
    .update({ invalidated_at: new Date(nowMs).toISOString() })
    .eq("user_id", userId)
    .is("consumed_at", null)
    .is("invalidated_at", null);

  const code = String(randomInt(100000, 1000000));
  const codeSha256 = sha256LowerHex(code);
  const expiresAtIso = new Date(nowMs + ECO_OTP_TTL_SECONDS * 1000).toISOString();

  const { data: inserted, error: insertErr } = await service
    .from("eco_transfer_otps")
    .insert({
      user_id: userId,
      normalized_email: normalizedEmail,
      target_site: targetSite,
      fund_source: fundSource,
      amount_cents: amountCents,
      code_sha256: codeSha256,
      attempts: 0,
      expires_at: expiresAtIso,
    })
    .select("otp_id")
    .single();

  if (insertErr || !inserted?.otp_id) {
    return {
      ok: false,
      code: "ECO_OTP_STORAGE_ERROR",
      message: "生成确认码失败，请稍后重试",
      status: 500,
    };
  }

  const otpId = String(inserted.otp_id);
  const plainText = buildOtpAntiPhishingText({ amountCents, targetSite, code });
  const yuan = formatCentsToYuan(amountCents);
  const dstLabel = escapeHtml(targetSiteDisplayName(targetSite));
  const fundLabel = fundSource === "matured_commission" ? "已解冻推广返佣" : "实充可用余额";

  const html = `<!DOCTYPE html>
<html>
  <head><meta charset="utf-8" /></head>
  <body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;background:#faf7f2;margin:0;padding:24px;color:#1f1915;">
    <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #ece3d8;border-radius:16px;padding:28px;">
      <h2 style="margin:0 0 12px;font-size:18px;color:#1a1410;">Jianlian 发卡网 · 跨站余额单向划转确认</h2>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.7;color:#4a3d33;">
        您正在将 <strong>¥${escapeHtml(yuan)}</strong>（来源：${escapeHtml(fundLabel)}）从 <strong>Jianlian 发卡网</strong> 划转至本人同邮箱 <strong>${dstLabel}</strong> 账号，一次性确认码如下（<strong>5 分钟内有效</strong>）：
      </p>
      <div style="background:#fff7ed;border:1px dashed #ea580c;border-radius:12px;padding:18px;text-align:center;margin:20px 0;">
        <div style="font-size:32px;font-weight:800;letter-spacing:6px;color:#c2410c;font-family:'Courier New',monospace;">${escapeHtml(code)}</div>
      </div>
      <p style="margin:0;font-size:12px;line-height:1.6;color:#786759;">
        • 本确认码仅绑定本次划转目标（${dstLabel}）与金额（¥${escapeHtml(yuan)}），篡改金额或目标将自动失效。<br />
        • 如非本人操作，切勿向任何人泄露此码并立即修改登录密码。
      </p>
    </div>
  </body>
</html>`;

  const emailRes = await sendEmail({
    to: normalizedEmail,
    subject: `【Jianlian】${code} 是您的跨站划转确认码（¥${yuan} → ${targetSiteDisplayName(targetSite)}）`,
    html,
    text: plainText,
    templateCode: "email_verification",
    businessType: "auth",
    idempotencyKey: `eco-otp-${otpId}`,
  });

  if (emailRes.status !== "sent") {
    await service
      .from("eco_transfer_otps")
      .update({ invalidated_at: new Date().toISOString() })
      .eq("otp_id", otpId);
    return {
      ok: false,
      code: "ECO_OTP_EMAIL_FAILED",
      message: emailRes.errorMessage || "确认码邮件发送失败，请稍后重试",
      status: 502,
    };
  }

  return {
    ok: true,
    otpId,
    expiresInSeconds: ECO_OTP_TTL_SECONDS,
    cooldownSeconds: ECO_OTP_COOLDOWN_SECONDS,
  };
}

export async function verifyAndConsumeEcoTransferOtp(input: {
  service: SupabaseClient;
  userId: string;
  otpId: string;
  code: string;
  targetSite: EcoTargetSite;
  fundSource: EcoFundSource;
  amountCents: number;
}): Promise<VerifyEcoOtpResult> {
  const { service, userId, otpId, code, targetSite, fundSource, amountCents } = input;
  const trimmedCode = String(code ?? "").trim();
  const trimmedOtpId = String(otpId ?? "").trim();

  if (!/^[0-9]{6}$/.test(trimmedCode) || !/^[0-9a-f-]{36}$/i.test(trimmedOtpId)) {
    return {
      ok: false,
      code: ECO_ERROR_CODES.OTP_INVALID_OR_EXPIRED,
      message: "确认码格式不正确或已失效，请重新获取",
    };
  }

  const { data: row, error } = await service
    .from("eco_transfer_otps")
    .select("otp_id, user_id, target_site, fund_source, amount_cents, code_sha256, attempts, expires_at, consumed_at, invalidated_at")
    .eq("otp_id", trimmedOtpId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error || !row) {
    return {
      ok: false,
      code: ECO_ERROR_CODES.OTP_INVALID_OR_EXPIRED,
      message: "确认码不存在或已失效，请重新获取",
    };
  }

  if (row.consumed_at || row.invalidated_at) {
    return {
      ok: false,
      code: ECO_ERROR_CODES.OTP_INVALID_OR_EXPIRED,
      message: "确认码已使用或已失效，请重新获取",
    };
  }

  const expiresMs = Date.parse(String(row.expires_at ?? ""));
  if (!Number.isFinite(expiresMs) || Date.now() > expiresMs) {
    await service
      .from("eco_transfer_otps")
      .update({ invalidated_at: new Date().toISOString() })
      .eq("otp_id", trimmedOtpId)
      .is("invalidated_at", null);
    return {
      ok: false,
      code: ECO_ERROR_CODES.OTP_INVALID_OR_EXPIRED,
      message: "确认码已过期（5 分钟有效），请重新获取",
    };
  }

  // Strict context binding: target_site, fund_source, and amount_cents must match identically.
  if (
    row.target_site !== targetSite ||
    row.fund_source !== fundSource ||
    Number(row.amount_cents) !== amountCents
  ) {
    return {
      ok: false,
      code: ECO_ERROR_CODES.OTP_INVALID_OR_EXPIRED,
      message: "划转目标、资金来源或金额与确认码不一致，请重新获取确认码",
    };
  }

  const currentAttempts = Number(row.attempts ?? 0);
  if (currentAttempts >= ECO_OTP_MAX_ATTEMPTS) {
    await service
      .from("eco_transfer_otps")
      .update({ invalidated_at: new Date().toISOString() })
      .eq("otp_id", trimmedOtpId)
      .is("invalidated_at", null);
    return {
      ok: false,
      code: ECO_ERROR_CODES.OTP_INVALID_OR_EXPIRED,
      message: "确认码错误次数已达上限（5 次），已自动作废，请重新获取",
      remainingAttempts: 0,
    };
  }

  const candidateHash = sha256LowerHex(trimmedCode);
  if (!safeHexEquals(String(row.code_sha256), candidateHash)) {
    let observedAttempts = currentAttempts;
    let finalAttempts = currentAttempts + 1;
    let invalidated = finalAttempts >= ECO_OTP_MAX_ATTEMPTS;

    // CAS retry loop prevents concurrent wrong-code submissions from losing attempt increments.
    for (let retry = 0; retry < ECO_OTP_MAX_ATTEMPTS; retry += 1) {
      const nextAttempts = observedAttempts + 1;
      const shouldInvalidate = nextAttempts >= ECO_OTP_MAX_ATTEMPTS;
      const patch: Record<string, unknown> = { attempts: nextAttempts };
      if (shouldInvalidate) {
        patch.invalidated_at = new Date().toISOString();
      }
      const { data: updatedRows, error: updateErr } = await service
        .from("eco_transfer_otps")
        .update(patch)
        .eq("otp_id", trimmedOtpId)
        .eq("user_id", userId)
        .eq("attempts", observedAttempts)
        .is("consumed_at", null)
        .is("invalidated_at", null)
        .select("attempts, invalidated_at");

      if (!updateErr && Array.isArray(updatedRows) && updatedRows.length === 1) {
        finalAttempts = Number(updatedRows[0].attempts ?? nextAttempts);
        invalidated = Boolean(updatedRows[0].invalidated_at) || finalAttempts >= ECO_OTP_MAX_ATTEMPTS;
        break;
      }

      const { data: latestRow } = await service
        .from("eco_transfer_otps")
        .select("attempts, consumed_at, invalidated_at")
        .eq("otp_id", trimmedOtpId)
        .eq("user_id", userId)
        .maybeSingle();

      if (!latestRow || latestRow.consumed_at || latestRow.invalidated_at) {
        finalAttempts = ECO_OTP_MAX_ATTEMPTS;
        invalidated = true;
        break;
      }

      const latestAttempts = Number(latestRow.attempts ?? 0);
      if (latestAttempts >= ECO_OTP_MAX_ATTEMPTS) {
        await service
          .from("eco_transfer_otps")
          .update({ invalidated_at: new Date().toISOString() })
          .eq("otp_id", trimmedOtpId)
          .eq("user_id", userId)
          .is("invalidated_at", null);
        finalAttempts = latestAttempts;
        invalidated = true;
        break;
      }
      observedAttempts = latestAttempts;
    }

    const remaining = invalidated ? 0 : Math.max(0, ECO_OTP_MAX_ATTEMPTS - finalAttempts);
    return {
      ok: false,
      code: ECO_ERROR_CODES.OTP_INVALID_OR_EXPIRED,
      message:
        remaining > 0
          ? `确认码错误，还可尝试 ${remaining} 次`
          : "确认码连续输错 5 次已作废，请重新获取",
      remainingAttempts: remaining,
    };
  }

  // Atomic single-use consume (prevents concurrent double-spend of the same OTP).
  const { data: consumedRows, error: consumeErr } = await service
    .from("eco_transfer_otps")
    .update({ consumed_at: new Date().toISOString() })
    .eq("otp_id", trimmedOtpId)
    .eq("user_id", userId)
    .is("consumed_at", null)
    .is("invalidated_at", null)
    .lt("attempts", ECO_OTP_MAX_ATTEMPTS)
    .select("otp_id");

  if (consumeErr || !consumedRows || consumedRows.length !== 1) {
    return {
      ok: false,
      code: ECO_ERROR_CODES.OTP_INVALID_OR_EXPIRED,
      message: "确认码已被使用或失效，请重新获取",
    };
  }

  return { ok: true };
}
