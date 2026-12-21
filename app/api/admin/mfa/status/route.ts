import { NextResponse } from "next/server";

import { getAdminMfaAssuranceLevel, getServerAdminContext } from "@/lib/auth/require-admin";
import { isAdmin2FARequired } from "@/lib/auth/admin-security-policy.mjs";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

function noStoreJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET(request: Request) {
  const admin = await getServerAdminContext({ request, mfaMode: "allow_enroll" });
  if (!admin.ok) {
    if (admin.status === 404) {
      return new NextResponse(null, { status: 404 });
    }
    return noStoreJson(
      { error: admin.message, ...(admin.code ? { code: admin.code } : {}) },
      admin.status
    );
  }

  const [aal, factorsResult] = await Promise.all([
    getAdminMfaAssuranceLevel(admin.supabase),
    admin.supabase.auth.mfa.listFactors(),
  ]);

  const totpFactors = (factorsResult.data?.totp ?? []).map((factor) => ({
    id: factor.id,
    friendlyName: factor.friendly_name ?? "Jianlian Admin TOTP",
    factorType: factor.factor_type,
    status: factor.status,
    createdAt: factor.created_at,
  }));

  const hasVerifiedTotp = totpFactors.some((f) => f.status === "verified");

  let remainingRecoveryCodes = 0;
  let totalRecoveryCodes = 0;
  let lastGeneratedAt: string | null = null;
  let recoveryTableReady = true;

  const serviceClient = getSupabaseServiceRoleClient();
  if (serviceClient) {
    const { data: rows, error: codeErr } = await serviceClient
      .from("admin_mfa_recovery_codes")
      .select("id,used_at,created_at")
      .eq("user_id", admin.user.id)
      .order("created_at", { ascending: false });

    if (codeErr) {
      const code = String(codeErr.code ?? "").toUpperCase();
      if (code === "42P01" || code === "PGRST205") {
        recoveryTableReady = false;
      }
    } else if (Array.isArray(rows)) {
      totalRecoveryCodes = rows.length;
      remainingRecoveryCodes = rows.filter((row) => row.used_at == null).length;
      lastGeneratedAt = rows[0]?.created_at ?? null;
    }
  } else {
    recoveryTableReady = false;
  }

  return noStoreJson({
    require2fa: isAdmin2FARequired(process.env),
    currentLevel: aal.currentLevel,
    nextLevel: aal.nextLevel,
    hasVerifiedTotp,
    factors: totpFactors,
    adminEmail: admin.user.email ?? null,
    recoveryCodes: {
      tableReady: recoveryTableReady,
      remaining: remainingRecoveryCodes,
      total: totalRecoveryCodes,
      lastGeneratedAt,
    },
  });
}
