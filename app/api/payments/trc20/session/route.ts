import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import {
  createTrc20PaymentSession,
  getTrc20ErrorMessage,
  getTrc20PaymentSession,
} from "@/lib/payments/trc20-chain-service";
import { assertUserBusinessAllowed, isAccountRestrictionError } from "@/lib/users/account-guard";
import { hasGuestOrderAccess } from "@/lib/security/guest-order-cookie";
import { checkRateLimit, getBusinessRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const userContext = await requireUser();
  if (!userContext.ok) return userContext.response;
  const orderNo = (new URL(request.url).searchParams.get("order") ?? "").trim();
  if (!orderNo) return NextResponse.json({ error: "缺少订单编号" }, { status: 400 });
  if (isGuestAuthUser(userContext.user) && !hasGuestOrderAccess(request, userContext.user.id, orderNo)) {
    return NextResponse.json({ error: "订单不存在或无权查看" }, { status: 404 });
  }

  const rateLimit = checkRateLimit("payment_status_query", getBusinessRateLimitKey(userContext.user.id, orderNo, "trc20_session"));
  if (!rateLimit.allowed) return rateLimit.response!;

  try {
    const session = await getTrc20PaymentSession(orderNo, userContext.user.id);
    return NextResponse.json(session);
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  const userContext = await requireUser();
  if (!userContext.ok) return userContext.response;
  const body = (await request.json().catch(() => null)) as { order?: string; orderNo?: string } | null;
  const orderNo = String(body?.order ?? body?.orderNo ?? "").trim();
  if (!orderNo) return NextResponse.json({ error: "缺少订单编号" }, { status: 400 });
  if (isGuestAuthUser(userContext.user) && !hasGuestOrderAccess(request, userContext.user.id, orderNo)) {
    return NextResponse.json({ error: "订单不存在或无权操作" }, { status: 404 });
  }

  const rateLimit = checkRateLimit("payment_session_create", getBusinessRateLimitKey(userContext.user.id, orderNo, "trc20_session_create"));
  if (!rateLimit.allowed) return rateLimit.response!;

  try {
    await assertUserBusinessAllowed(getSupabaseServerClient(), userContext.user.id, "create_payment");
  } catch (guardErr) {
    if (isAccountRestrictionError(guardErr)) {
      return NextResponse.json({ error: guardErr.message, code: guardErr.code }, { status: guardErr.status });
    }
    return NextResponse.json({ error: "账户状态校验失败，请稍后重试" }, { status: 500 });
  }

  try {
    const session = await createTrc20PaymentSession(orderNo, userContext.user.id);
    return NextResponse.json(session);
  } catch (error) {
    return failure(error);
  }
}

async function requireUser() {
  if (!hasSupabaseServerConfig()) {
    return { ok: false as const, response: NextResponse.json({ error: "Supabase 环境变量未配置" }, { status: 503 }) };
  }
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return { ok: false as const, response: NextResponse.json({ error: "请先登录后再操作" }, { status: 401 }) };
  }
  return { ok: true as const, user: data.user };
}

function failure(error: unknown) {
  const status = typeof (error as { status?: unknown })?.status === "number" ? Number((error as { status: number }).status) : 500;
  const code = typeof (error as { code?: unknown })?.code === "string" ? String((error as { code: string }).code) : "TRC20_PAYMENT_ERROR";
  return NextResponse.json({ error: getTrc20ErrorMessage(error), code }, { status });
}
