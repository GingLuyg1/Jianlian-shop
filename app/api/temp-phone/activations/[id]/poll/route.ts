import { NextResponse } from "next/server";

import { FivesimError } from "@/lib/providers/fivesim/client";
import {
  sanitizeTempPhoneActivationForClient,
  syncTempPhoneActivationWithUpstream,
  type TempPhoneActivationRow,
  type TempPhonePublicActivation,
} from "@/lib/providers/fivesim/fulfillment";
import { checkRateLimit, getUserRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Explicit column allowlist (replaces SELECT * to avoid pulling extraneous columns).
const TEMP_PHONE_POLL_SELECT =
  "id,order_id,order_item_id,order_no,user_id,provider,upstream_order_id,phone,country,country_label,operator,product_code,product_label,status,upstream_status,sell_price_cny,sms_messages,latest_code,received_at,expires_at,refunded,refund_reason,refunded_at,refund_transaction_no,last_polled_at,created_at,updated_at";

const TERMINAL_STATUSES = new Set(["finished", "canceled", "timeout", "banned"]);
const ACTIVE_POLL_COOLDOWN_MS = 2500;
const TERMINAL_CACHE_TTL_MS = 30_000;
const POLL_CACHE_MAX_ENTRIES = 2000;

type PollCacheEntry = {
  activation: TempPhonePublicActivation | null;
  expiresAt: number;
};

const tempPhonePollCache = new Map<string, PollCacheEntry>();

function readPollCache(cacheKey: string): PollCacheEntry | null {
  const hit = tempPhonePollCache.get(cacheKey);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    tempPhonePollCache.delete(cacheKey);
    return null;
  }
  return hit;
}

function writePollCache(cacheKey: string, activation: TempPhonePublicActivation | null, ttlMs: number) {
  if (tempPhonePollCache.size >= POLL_CACHE_MAX_ENTRIES && !tempPhonePollCache.has(cacheKey)) {
    const oldestKey = tempPhonePollCache.keys().next().value;
    if (oldestKey !== undefined) tempPhonePollCache.delete(oldestKey);
  }
  tempPhonePollCache.delete(cacheKey);
  tempPhonePollCache.set(cacheKey, {
    activation,
    expiresAt: Date.now() + ttlMs,
  });
}

function isSettledTerminal(activation: { status?: string; refunded?: boolean; latest_code?: string | null }): boolean {
  return TERMINAL_STATUSES.has(String(activation.status ?? "")) && Boolean(activation.refunded || activation.latest_code);
}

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

  const rate = checkRateLimit("payment_status_query", getUserRateLimitKey(user.id, "temp_phone_poll"));
  if (!rate.allowed) return rate.response!;

  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "无效的记录 ID" }, { status: 400 });
  }

  const cacheKey = `${user.id}:${id}`;
  const cached = readPollCache(cacheKey);
  if (cached) {
    return NextResponse.json({
      activation: cached.activation,
      autoRefunded: false,
    });
  }

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return NextResponse.json({ error: "服务端配置未就绪" }, { status: 500 });
  }

  const { data: row, error } = await service
    .from("temp_phone_activations")
    .select(TEMP_PHONE_POLL_SELECT)
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (error || !row) {
    return NextResponse.json({ error: "未找到该全球接码记录" }, { status: 404 });
  }

  const activation = row as TempPhoneActivationRow;
  if (isSettledTerminal(activation)) {
    const sanitized = sanitizeTempPhoneActivationForClient(activation);
    writePollCache(cacheKey, sanitized, TERMINAL_CACHE_TTL_MS);
    return NextResponse.json({
      activation: sanitized,
      autoRefunded: false,
    });
  }

  try {
    const synced = await syncTempPhoneActivationWithUpstream(service, activation);
    const sanitized = sanitizeTempPhoneActivationForClient(synced.activation);
    const ttlMs = isSettledTerminal(synced.activation) ? TERMINAL_CACHE_TTL_MS : ACTIVE_POLL_COOLDOWN_MS;
    writePollCache(cacheKey, sanitized, ttlMs);
    return NextResponse.json({
      activation: sanitized,
      autoRefunded: synced.autoRefunded,
    });
  } catch (err) {
    if (err instanceof FivesimError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json({ error: "同步短信验证码失败，请稍后重试" }, { status: 502 });
  }
}
