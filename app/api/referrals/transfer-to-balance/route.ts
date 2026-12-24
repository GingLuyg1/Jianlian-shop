import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { PROMOTION_MIN_TRANSFER_AMOUNT } from "@/lib/promotion";
import { assertUserBusinessAllowed, isAccountRestrictionError } from "@/lib/users/account-guard";
import { checkRateLimit, getUserRateLimitKey } from "@/lib/security/rate-limit";
import { getPromotionSettings } from "@/lib/settings/server";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

function mapTransferError(rawMessage: string, minAmount: number): { message: string; status: number } {
  const msg = rawMessage || "";
  if (msg.includes("PROMOTION_LOGIN_REQUIRED")) return { message: "请先登录后再操作。", status: 401 };
  if (msg.includes("PROMOTION_DISABLED")) return { message: "推广返佣功能暂未开放。", status: 403 };
  if (msg.includes("ACCOUNT_RESTRICTED")) return { message: "当前账号状态受限，暂不支持转入余额。", status: 403 };
  if (msg.includes("PROMOTION_CLAWBACK_PENDING")) {
    return { message: "存在退款待核验的已提现返佣记录，暂不支持转入余额，请联系管理员处理。", status: 409 };
  }
  if (msg.includes("PROMOTION_NO_AVAILABLE_COMMISSION")) return { message: "当前暂无可转入余额的推广佣金。", status: 400 };
  if (msg.includes("PROMOTION_BELOW_MIN_TRANSFER")) {
    return { message: `可用佣金尚未达到最低转入门槛（¥${minAmount.toFixed(2)}）。`, status: 400 };
  }
  if (msg.includes("transfer_promotion_commission_to_balance") || msg.includes("could not find the function")) {
    return { message: "推广返佣转入余额功能尚未完成数据库初始化，请联系管理员执行迁移。", status: 503 };
  }
  return { message: "转入余额失败，请稍后重试。", status: 500 };
}

export async function POST(request: Request) {
  if (!hasSupabaseServerConfig()) {
    return NextResponse.json({ error: "服务配置未就绪" }, { status: 500 });
  }

  const supabase = getSupabaseServerClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }
  if (isGuestAuthUser(user)) {
    return NextResponse.json({ error: "游客账号不支持推广返佣转入余额，请先登录正式账号" }, { status: 403 });
  }

  const limit = checkRateLimit("order_create", getUserRateLimitKey(user.id, "promotion_transfer"));
  if (!limit.allowed) return limit.response!;

  try {
    await assertUserBusinessAllowed(supabase, user.id, "create_payment");
  } catch (guardErr) {
    if (isAccountRestrictionError(guardErr)) {
      return NextResponse.json({ error: guardErr.message, code: guardErr.code }, { status: guardErr.status });
    }
    return NextResponse.json({ error: "账户状态校验失败，请稍后重试" }, { status: 500 });
  }

  const body = (await request.json().catch(() => null)) as { requestId?: string } | null;
  const requestId =
    typeof body?.requestId === "string" && body.requestId.trim().length > 0
      ? body.requestId.trim().slice(0, 80)
      : crypto.randomUUID();

  const settings = await getPromotionSettings(supabase).catch(() => ({
    enabled: true,
    commissionRate: 0.03,
    minWithdrawAmount: PROMOTION_MIN_TRANSFER_AMOUNT,
  }));
  if (settings.enabled === false) {
    return NextResponse.json({ error: "推广返佣功能暂未开放" }, { status: 403 });
  }
  const minAmount = Math.max(
    1,
    Number.isFinite(settings.minWithdrawAmount) && settings.minWithdrawAmount > 0
      ? settings.minWithdrawAmount
      : PROMOTION_MIN_TRANSFER_AMOUNT
  );

  const { data, error } = await supabase.rpc("transfer_promotion_commission_to_balance", {
    p_request_id: requestId,
    p_min_amount: minAmount,
  });

  if (error) {
    const mapped = mapTransferError(error.message ?? "", minAmount);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }

  return NextResponse.json({ ok: true, result: data });
}
