// Node crypto helpers for Admin MFA one-time recovery codes.
// Stores ONLY SHA-256 hashes in DB; plaintext is returned once at generation time and never logged.

import { createHash, randomBytes } from "node:crypto";

// Standard 32-char Base32 alphabet (A-Z, 2-7; excludes 0/1/8/9; exact length 32 = 2^5 for unbiased 0x1f indexing)
const RECOVERY_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const ADMIN_MFA_RECOVERY_CODE_COUNT = 8;
const CODE_GROUPS = 3;
const GROUP_LENGTH = 4;
const RAW_CODE_LENGTH = CODE_GROUPS * GROUP_LENGTH; // 12 chars = 60 bits of entropy

/**
 * Generate a single high-entropy recovery code formatted as XXXX-XXXX-XXXX.
 * Uses rejection-free indexing because RECOVERY_ALPHABET.length === 32 (exact power of 2).
 * @returns {string}
 */
export function generateSingleRecoveryCode() {
  const bytes = randomBytes(RAW_CODE_LENGTH);
  let raw = "";
  for (let i = 0; i < RAW_CODE_LENGTH; i += 1) {
    raw += RECOVERY_ALPHABET[bytes[i] & 0x1f];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

/**
 * Normalize user-submitted recovery code (strip spaces/hyphens, uppercase, validate length & charset).
 * Returns null if invalid.
 * @param {unknown} input
 * @returns {string | null}
 */
export function normalizeRecoveryCode(input) {
  if (typeof input !== "string") return null;
  const compact = input.trim().toUpperCase().replace(/[\s-]+/g, "");
  if (!compact || compact.length < 8 || compact.length > 24) return null;
  if (!/^[A-Z2-9]+$/.test(compact)) return null;
  return compact;
}

/**
 * Compute lowercase 64-char SHA-256 hex digest of a normalized recovery code.
 * Throws if input cannot be normalized.
 * @param {string} input
 * @returns {string}
 */
export function hashRecoveryCode(input) {
  const normalized = normalizeRecoveryCode(input);
  if (!normalized) {
    throw new Error("INVALID_RECOVERY_CODE_FORMAT");
  }
  return createHash("sha256").update(normalized, "utf8").digest("hex");
}

/**
 * Generate a unique set of recovery codes (default 8) and their SHA-256 hashes.
 * @param {number} [count]
 * @returns {{ codes: string[]; hashes: string[] }}
 */
export function generateRecoveryCodeSet(count = ADMIN_MFA_RECOVERY_CODE_COUNT) {
  const targetCount = Number.isInteger(count) && count > 0 && count <= 16 ? count : ADMIN_MFA_RECOVERY_CODE_COUNT;
  const codes = [];
  const hashes = [];
  const seenHashes = new Set();

  while (codes.length < targetCount) {
    const code = generateSingleRecoveryCode();
    const hash = hashRecoveryCode(code);
    if (seenHashes.has(hash)) continue;
    seenHashes.add(hash);
    codes.push(code);
    hashes.push(hash);
  }

  return { codes, hashes };
}

/**
 * Execute the recovery code unbind workflow with injectable dependencies for deterministic unit tests.
 *
 * Order (Spec v1.1 §4.2):
 * 1. Normalize & hash recovery code.
 * 2. Atomically consume 1 unused recovery code in DB.
 * 3. List & delete all TOTP factors via Supabase Admin MFA API.
 * 4. Immediately revoke all remaining unused recovery codes for this admin.
 * 5. Record audit log (never plaintext code) + send Telegram security alert.
 *
 * @param {{
 *   userId: string;
 *   userEmail?: string | null;
 *   recoveryCode: unknown;
 *   consumeCode: (userId: string, codeHash: string) => Promise<{ consumedId: string | null; error?: unknown }>;
 *   listFactors: (userId: string) => Promise<{ factors: Array<{ id: string; factor_type?: string; status?: string }>; error?: unknown }>;
 *   deleteFactor: (params: { id: string; userId: string }) => Promise<{ error?: unknown }>;
 *   revokeRemainingCodes: (userId: string) => Promise<{ revokedCount: number; error?: unknown }>;
 *   writeAudit: (entry: {
 *     result: "success" | "failed";
 *     errorCode?: string;
 *     errorMessage?: string;
 *     metadata?: Record<string, unknown>;
 *   }) => Promise<unknown>;
 *   sendAlert?: (payload: {
 *     deletedFactorCount: number;
 *     revokedRemainingCount: number;
 *     revokeWarning?: boolean;
 *     failed?: boolean;
 *     reason?: string;
 *   }) => Promise<unknown>;
 * }} deps
 */
export async function executeAdminMfaRecoveryUnbind(deps) {
  const normalized = normalizeRecoveryCode(deps.recoveryCode);
  if (!normalized) {
    await deps.writeAudit({
      result: "failed",
      errorCode: "INVALID_RECOVERY_CODE_FORMAT",
      errorMessage: "恢复码格式无效",
      metadata: { reason: "invalid_format" },
    });
    return {
      ok: false,
      status: 400,
      code: "INVALID_RECOVERY_CODE",
      error: "恢复码无效或已被使用",
    };
  }

  const codeHash = hashRecoveryCode(normalized);
  const consumeRes = await deps.consumeCode(deps.userId, codeHash);
  if (consumeRes.error) {
    await deps.writeAudit({
      result: "failed",
      errorCode: "RECOVERY_CODE_CONSUME_ERROR",
      errorMessage: "恢复码核验服务异常",
      metadata: { stage: "consume_code" },
    });
    return {
      ok: false,
      status: 500,
      code: "RECOVERY_CODE_CONSUME_ERROR",
      error: "恢复码核验失败，请稍后重试",
    };
  }

  if (!consumeRes.consumedId) {
    await deps.writeAudit({
      result: "failed",
      errorCode: "INVALID_RECOVERY_CODE",
      errorMessage: "恢复码无效或已被使用",
      metadata: { stage: "consume_code", matched: false },
    });
    return {
      ok: false,
      status: 400,
      code: "INVALID_RECOVERY_CODE",
      error: "恢复码无效或已被使用",
    };
  }

  const listRes = await deps.listFactors(deps.userId);
  if (listRes.error) {
    await deps.writeAudit({
      result: "failed",
      errorCode: "MFA_LIST_FACTORS_FAILED",
      errorMessage: "查询管理员 MFA Factor 失败",
      metadata: { consumedRecordId: consumeRes.consumedId },
    });
    if (deps.sendAlert) {
      await Promise.resolve(
        deps.sendAlert({
          deletedFactorCount: 0,
          revokedRemainingCount: 0,
          failed: true,
          reason: "list_factors_failed",
        })
      ).catch(() => undefined);
    }
    return {
      ok: false,
      status: 502,
      code: "MFA_DELETE_FACTOR_FAILED",
      error: "解绑旧验证器失败，请稍后重试",
    };
  }

  const totpFactors = (Array.isArray(listRes.factors) ? listRes.factors : []).filter(
    (factor) => !factor.factor_type || factor.factor_type === "totp"
  );
  const deletedFactorIds = [];

  for (const factor of totpFactors) {
    const delRes = await deps.deleteFactor({ id: factor.id, userId: deps.userId });
    if (delRes.error) {
      await deps.writeAudit({
        result: "failed",
        errorCode: "MFA_DELETE_FACTOR_FAILED",
        errorMessage: "卸载管理员 TOTP Factor 失败",
        metadata: {
          consumedRecordId: consumeRes.consumedId,
          deletedFactorCount: deletedFactorIds.length,
          failedFactorId: factor.id,
        },
      });
      if (deps.sendAlert) {
        await Promise.resolve(
          deps.sendAlert({
            deletedFactorCount: deletedFactorIds.length,
            revokedRemainingCount: 0,
            failed: true,
            reason: "delete_factor_failed",
          })
        ).catch(() => undefined);
      }
      return {
        ok: false,
        status: 502,
        code: "MFA_DELETE_FACTOR_FAILED",
        error: "解绑旧验证器失败，请稍后重试",
      };
    }
    deletedFactorIds.push(factor.id);
  }

  // Immediately revoke all remaining unused recovery codes to prevent residual reuse.
  let revokedRemainingCount = 0;
  let revokeWarning = false;
  const revokeRes = await deps.revokeRemainingCodes(deps.userId);
  if (revokeRes.error) {
    revokeWarning = true;
  } else {
    revokedRemainingCount = Number(revokeRes.revokedCount ?? 0);
  }

  await deps.writeAudit({
    result: "success",
    metadata: {
      consumedRecordId: consumeRes.consumedId,
      deletedFactorCount: deletedFactorIds.length,
      revokedRemainingCount,
      revokeWarning,
    },
  });

  if (deps.sendAlert) {
    await Promise.resolve(
      deps.sendAlert({
        deletedFactorCount: deletedFactorIds.length,
        revokedRemainingCount,
        revokeWarning,
        failed: false,
      })
    ).catch(() => undefined);
  }

  return {
    ok: true,
    status: 200,
    deletedFactorCount: deletedFactorIds.length,
    revokedRemainingCount,
    revokeWarning,
    nextUrl: "/admin/security?setup=required",
  };
}
