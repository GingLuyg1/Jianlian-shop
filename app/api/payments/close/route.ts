import { NextResponse } from "next/server";

import { requireApiUser } from "@/lib/admin/api-auth";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { getSafeErrorMessage, isPaymentSchemaMissing } from "@/lib/payments/payment-errors";
import {
  closePaymentSession,
  PaymentSessionError,
} from "@/lib/payments/payment-session-service";
import { hasGuestOrderAccess } from "@/lib/security/guest-order-cookie";
import { checkRateLimit, checkRequestSize, getRequestSourceKey, getUserRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const context = await requireApiUser();
  if (!context.ok) return context.response;
  const sizeError = checkRequestSize(request, 4 * 1024);
  if (sizeError) return sizeError;

  const body = (await request.json().catch(() => null)) as { sessionNo?: string } | null;
  const sessionNo = body?.sessionNo?.trim();
  if (!sessionNo) {
    return NextResponse.json({ code: "SESSION_NO_REQUIRED", error: "缺少支付会话编号" }, { status: 400 });
  }

  const userLimit = checkRateLimit(
    "payment_close",
    getUserRateLimitKey(context.user.id, "payment_close")
  );
  if (!userLimit.allowed) return userLimit.response!;
  const ipLimit = checkRateLimit(
    "payment_close",
    `payment_close:${getRequestSourceKey(request)}`
  );
  if (!ipLimit.allowed) return ipLimit.response!;

  if (isGuestAuthUser(context.user)) {
    const service = getSupabaseServiceRoleClient();
    if (!service) {
      return NextResponse.json({ code: "SERVICE_UNAVAILABLE", error: "支付会话服务暂不可用" }, { status: 503 });
    }
    const { data: sessionRow } = await service
      .from("payment_sessions")
      .select("business_type,business_no,user_id")
      .eq("session_no", sessionNo)
      .maybeSingle();
    const orderNo = sessionRow?.business_type === "order" ? String(sessionRow.business_no ?? "") : "";
    if (!sessionRow || sessionRow.user_id !== context.user.id || !orderNo || !hasGuestOrderAccess(request, context.user.id, orderNo)) {
      return NextResponse.json({ code: "SESSION_FORBIDDEN", error: "支付会话不存在或无权关闭" }, { status: 404 });
    }
  }

  try {
    return NextResponse.json(await closePaymentSession(sessionNo, context.user.id));
  } catch (error) {
    const schemaMissing = isPaymentSchemaMissing(error);
    const code =
      error instanceof PaymentSessionError
        ? error.code
        : schemaMissing
          ? "PAYMENT_SCHEMA_NOT_READY"
          : "PAYMENT_SESSION_CLOSE_FAILED";
    const message = schemaMissing
      ? "支付会话数据表尚未初始化，请先执行 payment migration。"
      : getSafeErrorMessage(error, "支付会话关闭失败");
    const status = schemaMissing
      ? 503
      : code === "SESSION_CLOSE_UNSUPPORTED"
        ? 409
        : 400;
    return NextResponse.json({ code, error: message }, { status });
  }
}
