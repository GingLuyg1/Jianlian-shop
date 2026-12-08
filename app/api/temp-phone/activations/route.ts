import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { checkRateLimit, getUserRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

function isTempPhoneSchemaMissing(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const text = `${error.code ?? ""} ${error.message ?? ""}`;
  return /temp_phone_activations|42P01|PGRST205|schema cache/i.test(text);
}

export async function GET(request: Request) {
  if (!hasSupabaseServerConfig()) {
    return NextResponse.json({ error: "服务端配置未就绪" }, { status: 500 });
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
    return NextResponse.json({ activations: [], total: 0 });
  }

  const rate = checkRateLimit("catalog_read", getUserRateLimitKey(user.id, "temp_phone_activations"));
  if (!rate.allowed) return rate.response!;

  const url = new URL(request.url);
  const orderNo = String(url.searchParams.get("orderNo") ?? "").trim();

  const reader = getSupabaseServiceRoleClient() ?? supabase;
  let query = reader
    .from("temp_phone_activations")
    .select(
      "id,order_id,order_no,phone,country,country_label,operator,product_code,product_label,status,upstream_status,sell_price_cny,sms_messages,latest_code,received_at,expires_at,refunded,refund_reason,refunded_at,last_polled_at,created_at,updated_at"
    )
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(50);

  if (orderNo) {
    query = query.eq("order_no", orderNo);
  }

  const { data, error } = await query;
  if (error) {
    if (isTempPhoneSchemaMissing(error)) {
      return NextResponse.json({ activations: [], total: 0, schemaReady: false });
    }
    return NextResponse.json({ error: "临时号码记录读取失败" }, { status: 500 });
  }

  const activations = Array.isArray(data) ? data : [];
  return NextResponse.json(
    { activations, total: activations.length, schemaReady: true },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
