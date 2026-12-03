import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { hashOrderQueryToken, verifyOrderQueryToken } from "@/lib/orders/order-query-service";
import { checkRateLimit, checkRequestSize, getUserRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const GENERIC_ERROR = "订单信息或验证信息不正确";

export async function POST(request: Request) {
  if (!hasSupabaseServerConfig()) {
    return NextResponse.json({ error: "订单系统暂时不可用" }, { status: 503 });
  }
  const sizeError = checkRequestSize(request, 8 * 1024);
  if (sizeError) return sizeError;

  const supabase = getSupabaseServerClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError || !user) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }
  if (isGuestAuthUser(user)) {
    return NextResponse.json({ error: "游客账号不支持绑定历史订单，请先登录正式账号" }, { status: 403 });
  }

  const limit = checkRateLimit("order_lookup", getUserRateLimitKey(user.id, "order_bind"));
  if (!limit.allowed) return limit.response!;

  const body = (await request.json().catch(() => null)) as {
    orderNo?: string;
    queryToken?: string;
    confirm?: boolean;
  } | null;
  const orderNo = String(body?.orderNo ?? "").trim();
  const queryToken = String(body?.queryToken ?? "").trim();
  if (!body?.confirm || !orderNo || !queryToken) {
    return NextResponse.json({ error: GENERIC_ERROR }, { status: 400 });
  }

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return NextResponse.json({ error: "订单绑定服务暂不可用" }, { status: 503 });
  }

  const { data, error } = await service
    .from("orders")
    .select("id,user_id,order_no,order_query_token_hash,order_query_token_expires_at,order_query_token_revoked_at")
    .eq("order_no", orderNo)
    .maybeSingle();
  if (error || !data) {
    return NextResponse.json({ error: GENERIC_ERROR }, { status: 404 });
  }

  const row = data as Record<string, any>;
  const expired = row.order_query_token_expires_at
    ? new Date(row.order_query_token_expires_at).getTime() <= Date.now()
    : false;
  if (
    row.order_query_token_revoked_at ||
    expired ||
    !verifyOrderQueryToken(queryToken, row.order_query_token_hash)
  ) {
    return NextResponse.json({ error: GENERIC_ERROR }, { status: 404 });
  }

  if (row.user_id === user.id) {
    return NextResponse.json({ ok: true, orderNo: row.order_no, bound: true });
  }

  // Allow binding when the order currently has null user_id OR belongs to an isolated guest auth account.
  let ownerIsGuest = false;
  if (row.user_id) {
    const { data: ownerAuth } = await service.auth.admin.getUserById(String(row.user_id));
    ownerIsGuest = Boolean(ownerAuth?.user && isGuestAuthUser(ownerAuth.user));
    if (!ownerIsGuest) {
      return NextResponse.json({ error: "该订单已绑定其他账号" }, { status: 403 });
    }
  }

  const nowIso = new Date().toISOString();
  let updateQuery = service
    .from("orders")
    .update({
      user_id: user.id,
      order_query_token_revoked_at: nowIso,
      updated_at: nowIso,
    })
    .eq("id", row.id)
    .eq("order_query_token_hash", hashOrderQueryToken(queryToken));

  updateQuery = row.user_id ? updateQuery.eq("user_id", row.user_id) : updateQuery.is("user_id", null);

  const { data: boundOrder, error: updateError } = await updateQuery.select("id").maybeSingle();
  if (updateError || !boundOrder) {
    return NextResponse.json({ error: "订单绑定失败，请稍后重试" }, { status: 500 });
  }

  // Sync user_id on associated deliveries so the logged-in user can view credentials seamlessly.
  await service
    .from("order_deliveries")
    .update({ user_id: user.id, updated_at: nowIso })
    .eq("order_id", row.id);

  return NextResponse.json({ ok: true, orderNo: row.order_no, bound: true, migratedFromGuest: ownerIsGuest });
}
