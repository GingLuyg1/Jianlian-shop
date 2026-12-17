import "server-only";

import {
  consumeAuthEmailOtp,
  issueAuthEmailOtp,
  peekAuthEmailOtp,
  verifyAndConsumeAuthEmailOtp,
  type AuthEmailOtpPurpose,
} from "@/lib/auth/auth-email-otp-service";

export type VerificationPurpose =
  | "current_email_verify"
  | "new_email_verify"
  | "password_reset"
  | "order_query";

const PURPOSE_MAP: Record<VerificationPurpose, AuthEmailOtpPurpose> = {
  current_email_verify: "change_email_current",
  new_email_verify: "change_email_new",
  password_reset: "reset_password",
  order_query: "order_query",
};

function mapPurpose(purpose: VerificationPurpose): AuthEmailOtpPurpose {
  return PURPOSE_MAP[purpose];
}

export async function generateAndSendEmailCode(
  email: string,
  purpose: VerificationPurpose,
  options?: { userId?: string | null; clientIp?: string | null },
): Promise<{ ok: boolean; message?: string; waitSeconds?: number; status?: number; otpId?: string }> {
  const result = await issueAuthEmailOtp({
    purpose: mapPurpose(purpose),
    email,
    userId: options?.userId ?? null,
    clientIp: options?.clientIp ?? null,
  });

  if (!result.ok) {
    return {
      ok: false,
      message: result.message,
      waitSeconds: result.waitSeconds,
      status: result.status,
    };
  }

  return {
    ok: true,
    otpId: result.otpId,
    message: result.message,
  };
}

export async function peekEmailCode(
  email: string,
  purpose: VerificationPurpose,
  code: string,
): Promise<{ valid: boolean; message?: string; otpId?: string }> {
  const result = await peekAuthEmailOtp({
    purpose: mapPurpose(purpose),
    email,
    code,
  });
  if (!result.valid) {
    return { valid: false, message: result.message };
  }
  return { valid: true, otpId: result.otpId };
}

export async function consumeEmailCode(
  email: string,
  purpose: VerificationPurpose,
  otpId?: string | null,
): Promise<{ consumed: boolean }> {
  const result = await consumeAuthEmailOtp({
    purpose: mapPurpose(purpose),
    email,
    otpId,
  });
  return { consumed: result.consumed };
}

export async function verifyEmailCode(
  email: string,
  purpose: VerificationPurpose,
  code: string,
): Promise<{ valid: boolean; message?: string; otpId?: string }> {
  const result = await verifyAndConsumeAuthEmailOtp({
    purpose: mapPurpose(purpose),
    email,
    code,
  });
  if (!result.valid) {
    return { valid: false, message: result.message };
  }
  return { valid: true, otpId: result.otpId };
}
