import { NextResponse } from "next/server";

import { finishFivesimOrder, FivesimError } from "@/lib/providers/fivesim/client";
import {
  sanitizeTempPhoneActivationForClient,
  syncTempPhoneActivationWithUpstream,
  type TempPhoneActivationRow,
} from "@/lib/providers/fivesim/fulfillment";
import { checkRateLimit, getUserRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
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

  const rate = checkRateLimit("order_create", getUserRateLimitKey(user.id, "temp_phone_finish"));
  if (!rate.allowed) return rate.response!;

  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "无效的记录 ID" }, { status: 400 });
  }

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return NextResponse.json({ error: "服务端配置未就绪" }, { status: 500 });
  }

  const { data: row, error } = await service
    .from("temp_phone_activations")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (error || !row) {
    return NextResponse.json({ error: "未找到该临时号码记录" }, { status: 404 });
  }

  const activation = row as TempPhoneActivationRow;
  try {
    const snap = await finishFivesimOrder(activation.upstream_order_id);
    const synced = await syncTempPhoneActivationWithUpstream(service, activation, snap);
    return NextResponse.json({ ok: true, activation: sanitizeTempPhoneActivationForClient(synced.activation) });
  } catch (err) {
    if (err instanceof FivesimError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json({ error: "完结临时号码失败，请稍后重试" }, { status: 502 });
  }
}
