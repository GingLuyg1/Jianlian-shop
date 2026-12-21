export type AdminHostDecision =
  | { action: "allow"; mode: "unconfigured" | "admin_host" | "non_admin_host" }
  | { action: "not_found"; mode: "admin_host" | "non_admin_host"; status: 404 }
  | { action: "redirect_admin_root"; mode: "admin_host"; status: 302; target: "/admin" };

export type AdminMfaMode = "enforce" | "allow_recovery" | "allow_enroll" | "skip_mfa";

export type AdminMfaGateResult =
  | {
      allowed: true;
      state:
        | "disabled"
        | "aal2_verified"
        | "mfa_enroll_whitelisted"
        | "mfa_verify_whitelisted"
        | "mfa_recovery_whitelisted";
    }
  | {
      allowed: false;
      state: "mfa_required" | "mfa_enroll_required";
      status: 302 | 403;
      code: "MFA_REQUIRED" | "MFA_ENROLL_REQUIRED";
      redirectPath?: "/admin/mfa-verify" | "/admin/security";
      redirectTo?: string;
      message: string;
    };

export function normalizePolicyPathname(pathname: string | null | undefined): string;
export function extractHostHeaderHostname(raw: string | null | undefined): string;
export function parseAdminHosts(rawAdminHost: string | null | undefined): string[];
export function isAdminHostConfigured(env?: Record<string, string | undefined>): boolean;
export function isAdminHostRequest(
  hostHeader: string | null | undefined,
  env?: Record<string, string | undefined>
): boolean;
export function isAdminPagePath(pathname: string): boolean;
export function isAdminApiPath(pathname: string): boolean;
export function isAdminRoutePath(pathname: string): boolean;
export function isStaticAssetPath(pathname: string): boolean;
export function isAdminHostAllowedPath(pathname: string): boolean;
export function evaluateAdminHostDecision(input: {
  hostHeader: string | null | undefined;
  pathname: string;
  adminHostEnv?: string | null;
}): AdminHostDecision;
export function isAdmin2FARequired(env?: Record<string, string | undefined>): boolean;
export function evaluateAdminMfaGate(input: {
  require2fa: boolean;
  currentLevel: string | null | undefined;
  nextLevel: string | null | undefined;
  pathname?: string;
  kind: "page" | "api";
  mfaMode?: AdminMfaMode;
}): AdminMfaGateResult;

export type AuthoritativeMfaAssuranceLevel = {
  currentLevel: "aal1" | "aal2" | null;
  nextLevel: "aal1" | "aal2" | null;
  error: unknown;
};

export function decodeJwtPayload(jwt: string | null | undefined): Record<string, unknown> | null;
export function deriveAuthoritativeMfaAssuranceLevel(input: {
  accessToken: string | null | undefined;
  verifiedUser: { id?: string; factors?: Array<{ status?: string }> } | null | undefined;
}): {
  currentLevel: "aal1" | "aal2" | null;
  nextLevel: "aal1" | "aal2" | null;
  error: string | null;
};
export function resolveServerMfaAssuranceLevel(
  supabase: {
    auth: {
      getSession: () => Promise<{ data?: { session?: { access_token?: string } | null } | null; error?: unknown }>;
      getUser: (jwt?: string) => Promise<{
        data?: { user?: { id?: string; factors?: Array<{ status?: string }> } | null } | null;
        error?: unknown;
      }>;
    };
  },
  verifiedUser?: { id?: string; factors?: Array<{ status?: string }> } | null
): Promise<AuthoritativeMfaAssuranceLevel>;
