import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import {
  sanitizeTempPhoneActivationForClient,
  TEMP_PHONE_PUBLIC_SELECT,
  type TempPhoneActivationRow,
} from "@/lib/providers/fivesim/fulfillment";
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

  const reader = getSupabaseServiceRoleClient();
  if (!reader) {
    return NextResponse.json({ error: "服务端配置未就绪" }, { status: 503 });
  }
  let query = reader
    .from("temp_phone_activations")
    .select(TEMP_PHONE_PUBLIC_SELECT)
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

  const activations = (Array.isArray(data) ? data : [])
    .map((row) => sanitizeTempPhoneActivationForClient(row as Partial<TempPhoneActivationRow>))
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
  return NextResponse.json(
    { activations, total: activations.length, schemaReady: true },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
