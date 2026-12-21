export const ADMIN_MFA_RECOVERY_CODE_COUNT: number;
export function generateSingleRecoveryCode(): string;
export function normalizeRecoveryCode(input: unknown): string | null;
export function hashRecoveryCode(input: string): string;
export function generateRecoveryCodeSet(count?: number): { codes: string[]; hashes: string[] };

export type AdminMfaRecoveryUnbindResult =
  | {
      ok: true;
      status: 200;
      deletedFactorCount: number;
      revokedRemainingCount: number;
      revokeWarning: boolean;
      nextUrl: "/admin/security?setup=required";
    }
  | {
      ok: false;
      status: 400 | 500 | 502;
      code: "INVALID_RECOVERY_CODE" | "RECOVERY_CODE_CONSUME_ERROR" | "MFA_DELETE_FACTOR_FAILED";
      error: string;
    };

export function executeAdminMfaRecoveryUnbind(deps: {
  userId: string;
  userEmail?: string | null;
  recoveryCode: unknown;
  consumeCode: (
    userId: string,
    codeHash: string
  ) => Promise<{ consumedId: string | null; error?: unknown }>;
  listFactors: (
    userId: string
  ) => Promise<{ factors: Array<{ id: string; factor_type?: string; status?: string }>; error?: unknown }>;
  deleteFactor: (params: { id: string; userId: string }) => Promise<{ error?: unknown }>;
  revokeRemainingCodes: (userId: string) => Promise<{ revokedCount: number; error?: unknown }>;
  writeAudit: (entry: {
    result: "success" | "failed";
    errorCode?: string;
    errorMessage?: string;
    metadata?: Record<string, unknown>;
  }) => Promise<unknown>;
  sendAlert?: (payload: {
    deletedFactorCount: number;
    revokedRemainingCount: number;
    revokeWarning?: boolean;
    failed?: boolean;
    reason?: string;
  }) => Promise<unknown>;
}): Promise<AdminMfaRecoveryUnbindResult>;
