import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { adminAuthErrorResponse, getServerSuperAdminContext } from "@/lib/auth/require-admin";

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

export async function GET() {
  const requestId = randomUUID();
  const admin = await getServerSuperAdminContext();
  if (!admin.ok) {
    return adminAuthErrorResponse(admin, { fallbackCode: "KUAJINGZY_ADMIN_REQUIRED", requestId });
  }
  return retiredResponse();
}

export async function POST() {
  const requestId = randomUUID();
  const admin = await getServerSuperAdminContext();
  if (!admin.ok) {
    return adminAuthErrorResponse(admin, { fallbackCode: "KUAJINGZY_ADMIN_REQUIRED", requestId });
  }
  return retiredResponse();
}
