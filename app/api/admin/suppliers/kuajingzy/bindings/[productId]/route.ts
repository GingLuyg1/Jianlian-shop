import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { adminAuthErrorResponse, getServerSuperAdminContext } from "@/lib/auth/require-admin";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

function retiredResponse() {
  const response = NextResponse.json(
    { error: "跨境资源网渠道已下线停用", code: "KUAJINGZY_RETIRED" },
    { status: 410 }
  );
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}

export async function POST() {
  const requestId = randomUUID();
  const admin = await getServerSuperAdminContext();
  if (!admin.ok) {
    return adminAuthErrorResponse(admin, { fallbackCode: "KUAJINGZY_ADMIN_REQUIRED", requestId });
  }
  const limit = checkRateLimit("admin_write", getAdminRateLimitKey(admin.user.id, "kuajingzy_binding_write"));
  if (!limit.allowed) return limit.response!;
  return retiredResponse();
}

export async function DELETE() {
  const requestId = randomUUID();
  const admin = await getServerSuperAdminContext();
  if (!admin.ok) {
    return adminAuthErrorResponse(admin, { fallbackCode: "KUAJINGZY_ADMIN_REQUIRED", requestId });
  }
  const limit = checkRateLimit("admin_write", getAdminRateLimitKey(admin.user.id, "kuajingzy_binding_write"));
  if (!limit.allowed) return limit.response!;
  return retiredResponse();
}
