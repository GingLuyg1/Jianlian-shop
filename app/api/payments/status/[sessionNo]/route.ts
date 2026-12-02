import { NextResponse } from "next/server";

import { requireApiUser } from "@/lib/admin/api-auth";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { getSafeErrorMessage, isPaymentSchemaMissing } from "@/lib/payments/payment-errors";
import {
  getPaymentSessionStatus,
  PaymentSessionError,
} from "@/lib/payments/payment-session-service";
import { hasGuestOrderAccess } from "@/lib/security/guest-order-cookie";
import { checkRateLimit, getBusinessRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ sessionNo: string }> }) {
  const userContext = await requireApiUser();
  if (!userContext.ok) return userContext.response;
  const sessionNo = (await context.params).sessionNo?.trim();
  if (!sessionNo) {
    return NextResponse.json({ code: "SESSION_NO_REQUIRED", error: "缺少支付会话编号" }, { status: 400 });
  }
  const rateLimit = checkRateLimit(
    "payment_status_query",
    getBusinessRateLimitKey(userContext.user.id, sessionNo, "payment_status")
  );
  if (!rateLimit.allowed) return rateLimit.response!;

  if (isGuestAuthUser(userContext.user)) {
    const service = getSupabaseServiceRoleClient();
    if (!service) {
      return NextResponse.json({ code: "SERVICE_UNAVAILABLE", error: "支付状态服务暂不可用" }, { status: 503 });
    }
    const { data: sessionRow } = await service
      .from("payment_sessions")
      .select("business_type,business_no,user_id")
      .eq("session_no", sessionNo)
      .maybeSingle();
    const orderNo = sessionRow?.business_type === "order" ? String(sessionRow.business_no ?? "") : "";
    if (!sessionRow || sessionRow.user_id !== userContext.user.id || !orderNo || !hasGuestOrderAccess(request, userContext.user.id, orderNo)) {
      return NextResponse.json({ code: "SESSION_NOT_FOUND", error: "支付会话不存在或无权查看" }, { status: 404 });
    }
  }

  try {
    const { data: profile } = await userContext.supabase
      .from("profiles")
      .select("role")
      .eq("id", userContext.user.id)
      .maybeSingle();
    const status = await getPaymentSessionStatus(
      sessionNo,
      userContext.user.id,
      profile?.role === "admin"
    );
    return NextResponse.json(status);
  } catch (error) {
    const schemaMissing = isPaymentSchemaMissing(error);
    const code =
      error instanceof PaymentSessionError
        ? error.code
        : schemaMissing
          ? "PAYMENT_SCHEMA_NOT_READY"
          : "PAYMENT_STATUS_QUERY_FAILED";
    const message = schemaMissing
      ? "支付会话数据表尚未初始化，请先执行 payment migration。"
      : getSafeErrorMessage(error, "支付状态查询失败");
    return NextResponse.json({ code, error: message }, { status: schemaMissing ? 503 : 400 });
  }
}
