import { headers } from "next/headers";
import { NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { hasAdminModulePermission, type AdminModulePermissionKey } from "@/lib/admin/admin-module-permissions.mjs";
import {
  evaluateAdminMfaGate,
  isAdmin2FARequired,
  isAdminHostConfigured,
  isAdminHostRequest,
  resolveServerMfaAssuranceLevel,
  type AdminMfaMode,
} from "@/lib/auth/admin-security-policy.mjs";

type AdminProfile = {
  role?: string | null;
};

export type AdminAuthorization = {
  user_id: string;
  admin_level: "admin" | "super_admin";
  status: "active" | "disabled";
  permissions: Record<string, unknown>;
};

export type AdminAuthOptions = {
  request?: Request;
  mfaMode?: AdminMfaMode;
};

export type AdminAuthFailure = {
  ok: false;
  status: 401 | 403 | 404 | 500;
  code?: "NOT_FOUND" | "MFA_REQUIRED" | "MFA_ENROLL_REQUIRED";
  message: string;
};

function isAdminProfile(profile: AdminProfile | null | undefined) {
  return profile?.role === "admin";
}

function isMissingAdminUsersSchema(error: { code?: string; message?: string } | null) {
  if (!error) return false;
  const code = String(error.code ?? "").trim().toUpperCase();
  if (code === "42P01" || code === "PGRST205") return true;
  const message = String(error.message ?? "");
  return /(?:relation|table) .*admin_users.* does not exist|Could not find the table .*admin_users.* in the schema cache/i.test(message);
}

/**
 * Strictly inspect ONLY the Host header (never x-forwarded-host) to enforce ADMIN_HOST isolation.
 * Returns null if allowed, or an AdminAuthFailure(404) if blocked.
 */
export async function assertAdminHostAllowed(request?: Request): Promise<AdminAuthFailure | null> {
  if (!isAdminHostConfigured(process.env)) {
    return null;
  }

  let hostHeader: string | null = null;
  if (request) {
    hostHeader = request.headers.get("host");
  } else {
    try {
      const hdrs = await headers();
      hostHeader = hdrs.get("host");
    } catch {
      hostHeader = null;
    }
  }

  if (!isAdminHostRequest(hostHeader, process.env)) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      message: "Not Found",
    };
  }

  return null;
}

/**
 * Unified HTTP response builder for AdminAuthFailure in /api/admin/* Route Handlers:
 * - 404 => empty body 404 (never leaks JSON admin fingerprint on non-ADMIN_HOST)
 * - 403 with MFA code => preserves exact { error, code } (MFA_REQUIRED / MFA_ENROLL_REQUIRED)
 * - Optional fallbackCode / requestId / extraHeaders for routes with custom contracts
 */
export function adminAuthErrorResponse(
  failure: AdminAuthFailure,
  options?: {
    fallbackCode?: string;
    requestId?: string;
    headers?: Record<string, string>;
  }
): NextResponse {
  if (failure.status === 404) {
    return new NextResponse(null, { status: 404 });
  }
  const resolvedCode = failure.code ?? options?.fallbackCode;
  return NextResponse.json(
    {
      error: failure.message,
      ...(resolvedCode ? { code: resolvedCode } : {}),
      ...(options?.requestId ? { requestId: options.requestId } : {}),
    },
    {
      status: failure.status,
      headers: {
        "Cache-Control": "no-store",
        ...(options?.headers ?? {}),
      },
    }
  );
}

export async function getAdminMfaAssuranceLevel(
  supabase: SupabaseClient,
  verifiedUser?: User | null
): Promise<{
  currentLevel: "aal1" | "aal2" | null;
  nextLevel: "aal1" | "aal2" | null;
  error: unknown;
}> {
  return resolveServerMfaAssuranceLevel(supabase, verifiedUser ?? null);
}

export async function assertAdminMfaAllowed(
  supabase: SupabaseClient,
  mfaMode: AdminMfaMode = "enforce",
  verifiedUser?: User | null
): Promise<AdminAuthFailure | null> {
  if (mfaMode === "skip_mfa" || !isAdmin2FARequired(process.env)) {
    return null;
  }

  const aal = await getAdminMfaAssuranceLevel(supabase, verifiedUser);
  const gate = evaluateAdminMfaGate({
    require2fa: true,
    currentLevel: aal.error ? null : aal.currentLevel,
    nextLevel: aal.error ? null : aal.nextLevel,
    kind: "api",
    mfaMode,
  });

  if (!gate.allowed) {
    return {
      ok: false,
      status: 403,
      code: gate.code,
      message: gate.message,
    };
  }

  return null;
}

async function loadAdminAuthorization(supabase: SupabaseClient, userId: string) {
  // Always read admin_users via service role when available so disabled rows
  // can never be hidden by user-scoped RLS policies.
  const reader = getSupabaseServiceRoleClient() ?? supabase;
  const { data, error } = await reader
    .from("admin_users")
    .select("user_id,admin_level,status,permissions")
    .eq("user_id", userId)
    .maybeSingle();
  return {
    authorization: data as AdminAuthorization | null,
    error,
    schemaMissing: isMissingAdminUsersSchema(error),
  };
}

export async function getServerAdminContext(options?: AdminAuthOptions): Promise<
  | { ok: true; supabase: SupabaseClient; user: User; profile: AdminProfile; adminAuthorization: AdminAuthorization | null }
  | AdminAuthFailure
> {
  const hostFailure = await assertAdminHostAllowed(options?.request);
  if (hostFailure) return hostFailure;

  if (!hasSupabaseServerConfig()) {
    return { ok: false, status: 500, message: "Supabase 环境变量未配置" };
  }

  const supabase = getSupabaseServerClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return { ok: false, status: 401, message: "请先登录" };
  }

  const [authorizationResult, profileResult] = await Promise.all([
    loadAdminAuthorization(supabase, user.id),
    supabase.from("profiles").select("role").eq("id", user.id).maybeSingle(),
  ]);

  if (authorizationResult.error && !authorizationResult.schemaMissing) {
    return { ok: false, status: 500, message: "无法验证后台权限" };
  }
  if (
    authorizationResult.authorization &&
    (authorizationResult.authorization.status !== "active" ||
      !["admin", "super_admin"].includes(authorizationResult.authorization.admin_level))
  ) {
    return { ok: false, status: 403, message: "无后台访问权限" };
  }

  if (profileResult.error) {
    return { ok: false, status: 500, message: "无法验证后台权限" };
  }

  const profile = profileResult.data as AdminProfile | null;

  // Strictly only allow legacy profiles.role fallback when the admin_users table
  // itself does not exist (42P01 / PGRST205). Never fall back when admin_users exists.
  if (!authorizationResult.authorization) {
    if (!authorizationResult.schemaMissing || !isAdminProfile(profile)) {
      return { ok: false, status: 403, message: "无后台访问权限" };
    }
  }

  const mfaFailure = await assertAdminMfaAllowed(supabase, options?.mfaMode ?? "enforce", user);
  if (mfaFailure) return mfaFailure;

  return { ok: true, supabase, user, profile: profile as AdminProfile, adminAuthorization: authorizationResult.authorization };
}

export const ADMIN_MODULE_PERMISSION_DENIED_MESSAGE = "无该后台模块的操作权限，请联系超级管理员授权";

/**
 * P2-1 fine-grained module check. Call it AFTER getServerAdminContext() succeeded.
 * Active super admins are always allowed; regular admins need admin_users.permissions[key] === true.
 */
export function checkAdminModulePermission(
  adminAuthorization: AdminAuthorization | null,
  key: AdminModulePermissionKey
): { ok: true } | { ok: false; status: 403; message: string } {
  if (hasAdminModulePermission(adminAuthorization, key)) return { ok: true };
  return { ok: false, status: 403, message: ADMIN_MODULE_PERMISSION_DENIED_MESSAGE };
}

export async function getServerSuperAdminContext(options?: AdminAuthOptions): Promise<
  | { ok: true; supabase: SupabaseClient; user: User; profile: AdminProfile; adminAuthorization: AdminAuthorization }
  | AdminAuthFailure
> {
  const hostFailure = await assertAdminHostAllowed(options?.request);
  if (hostFailure) return hostFailure;

  if (!hasSupabaseServerConfig()) return { ok: false, status: 500, message: "Supabase 环境变量未配置" };
  const supabase = getSupabaseServerClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { ok: false, status: 401, message: "请先登录" };
  const result = await loadAdminAuthorization(supabase, user.id);
  if (result.error && !result.schemaMissing) {
    return { ok: false, status: 500, message: "无法验证超级管理员权限" };
  }
  if (!result.authorization || result.authorization.status !== "active" || result.authorization.admin_level !== "super_admin") {
    return { ok: false, status: 403, message: "无超级管理员权限" };
  }

  const mfaFailure = await assertAdminMfaAllowed(supabase, options?.mfaMode ?? "enforce", user);
  if (mfaFailure) return mfaFailure;

  return { ok: true, supabase, user, profile: { role: "admin" }, adminAuthorization: result.authorization };
}
