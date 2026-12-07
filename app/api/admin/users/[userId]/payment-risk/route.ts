import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { requireApiSuperAdmin } from "@/lib/admin/api-auth";
import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import {
  TRUST_ADMIN_CUSTOM_MAX_CNY,
  TRUST_ADMIN_CUSTOM_MIN_CNY,
} from "@/lib/risk/customer-trust-policy.mjs";
import {
  loadUserPaymentRiskOverride,
  resolveUserPaymentTrustProfile,
  saveUserPaymentRiskOverride,
} from "@/lib/risk/customer-trust-service";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ userId: string }> };

type PaymentRiskBody = {
  bypassNewAccountRisk?: boolean;
  blockFiatRecharge?: boolean;
  blockFiatOrder?: boolean;
  customSingleLimitCny?: number | string | null;
  note?: string;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GUEST_EMAIL_PATTERN = /^guest_[0-9a-f_]+@guest\.jianlian\.shop$|@guest\.jianlian\.shop$/i;

function jsonNoStore(body: unknown, status = 200) {
  const response = NextResponse.json(body, { status });
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export async function GET(_request: Request, context: RouteContext) {
  const admin = await requireApiSuperAdmin();
  if (!admin.ok) return admin.response;

  const userId = (await context.params).userId;
  if (!UUID_PATTERN.test(userId)) {
    return jsonNoStore({ error: "用户编号格式无效。" }, 400);
  }

  const supabase = getSupabaseServiceRoleClient() ?? admin.supabase;
  const { data: profileRow, error } = await supabase
    .from("profiles")
    .select("id,email,created_at")
    .eq("id", userId)
    .maybeSingle();

  if (error || !profileRow) {
    return jsonNoStore({ error: "用户不存在。" }, 404);
  }

  const isGuest = Boolean(profileRow.email && GUEST_EMAIL_PATTERN.test(String(profileRow.email)));
  const paymentTrustProfile = await resolveUserPaymentTrustProfile(supabase, {
    userId,
    isGuest,
    accountCreatedAt: typeof profileRow.created_at === "string" ? profileRow.created_at : null,
    bypassOverrideCache: true,
  });

  return jsonNoStore({ paymentTrustProfile });
}

export async function POST(request: Request, context: RouteContext) {
  const admin = await requireApiSuperAdmin();
  if (!admin.ok) return admin.response;

  const limit = checkRateLimit("admin_write", getAdminRateLimitKey(admin.user.id, "user_payment_risk"));
  if (!limit.allowed) return limit.response!;

  const userId = (await context.params).userId;
  if (!UUID_PATTERN.test(userId)) {
    return jsonNoStore({ error: "用户编号格式无效。" }, 400);
  }

  const body = (await request.json().catch(() => null)) as PaymentRiskBody | null;
  if (!body || typeof body !== "object") {
    return jsonNoStore({ error: "请求参数格式不正确。" }, 400);
  }

  const bypassNewAccountRisk = body.bypassNewAccountRisk === true;
  const blockFiatRecharge = body.blockFiatRecharge === true;
  const blockFiatOrder = body.blockFiatOrder === true;
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 300) : "";

  let customSingleLimitCny: number | null = null;
  if (
    body.customSingleLimitCny !== null &&
    body.customSingleLimitCny !== undefined &&
    body.customSingleLimitCny !== ""
  ) {
    const parsed = Number(body.customSingleLimitCny);
    if (!Number.isFinite(parsed) || parsed < TRUST_ADMIN_CUSTOM_MIN_CNY || parsed > TRUST_ADMIN_CUSTOM_MAX_CNY) {
      return jsonNoStore(
        {
          error: `自定义单笔法币限额必须在 ¥${TRUST_ADMIN_CUSTOM_MIN_CNY} 到 ¥${TRUST_ADMIN_CUSTOM_MAX_CNY} 之间。`,
        },
        400
      );
    }
    customSingleLimitCny = Math.round(parsed);
  }

  const supabase = getSupabaseServiceRoleClient() ?? admin.supabase;
  const { data: profileRow, error: profileErr } = await supabase
    .from("profiles")
    .select("id,email,created_at")
    .eq("id", userId)
    .maybeSingle();

  if (profileErr || !profileRow) {
    return jsonNoStore({ error: "用户不存在。" }, 404);
  }

  const requestId = randomUUID();
  const before = await loadUserPaymentRiskOverride(supabase, userId, { bypassCache: true });

  const saveResult = await saveUserPaymentRiskOverride(supabase, {
    userId,
    bypassNewAccountRisk,
    blockFiatRecharge,
    blockFiatOrder,
    customSingleLimitCny,
    note,
    adminId: admin.user.id,
    adminEmail: admin.user.email ?? null,
  });

  if (!saveResult.ok) {
    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email },
      action: "update_user_payment_risk",
      module: "users",
      targetType: "user",
      targetId: userId,
      targetLabel: typeof profileRow.email === "string" ? profileRow.email : null,
      requestId,
      result: "failed",
      errorMessage: saveResult.error,
    });
    return jsonNoStore({ error: saveResult.error, request_id: requestId }, 500);
  }

  const isGuest = Boolean(profileRow.email && GUEST_EMAIL_PATTERN.test(String(profileRow.email)));
  const paymentTrustProfile = await resolveUserPaymentTrustProfile(supabase, {
    userId,
    isGuest,
    accountCreatedAt: typeof profileRow.created_at === "string" ? profileRow.created_at : null,
    bypassOverrideCache: true,
  });

  await writeAdminAuditLog({
    request,
    admin: { id: admin.user.id, email: admin.user.email },
    action: "update_user_payment_risk",
    module: "users",
    targetType: "user",
    targetId: userId,
    targetLabel: typeof profileRow.email === "string" ? profileRow.email : null,
    requestId,
    result: "success",
    beforeSummary: before,
    afterSummary: saveResult.override,
    metadata: {
      tierCode: paymentTrustProfile.tierCode,
      singleLimitCny: paymentTrustProfile.singleLimitCny,
      bypassNewAccountRisk,
      blockFiatRecharge,
      blockFiatOrder,
      customSingleLimitCny,
      note,
    },
  });

  return jsonNoStore({
    ok: true,
    request_id: requestId,
    paymentTrustProfile,
  });
}
