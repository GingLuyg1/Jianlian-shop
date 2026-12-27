import { NextRequest, NextResponse } from "next/server";

import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { decryptAgentSecret } from "@/lib/v1/agent-secret-crypto.mjs";
import {
  isAllowlistedTgCodeUrl,
  parseTgUpstreamResponse,
} from "@/lib/tg-code/upstream-parser.mjs";

export const dynamic = "force-dynamic";

const PUBLIC_TOKEN_PATTERN = /^[a-f0-9]{24,64}$/i;
const UPSTREAM_COOLDOWN_MS = 2500;
const UPSTREAM_TIMEOUT_MS = 8000;
const MAX_UPSTREAM_BYTES = 256 * 1024;
const CACHE_MAX_ENTRIES = 4000;
const BLOCKED_ORDER_STATUSES = new Set(["refunded", "cancelled", "expired", "failed"]);
const ACTIVE_PAYMENT_STATUSES = new Set(["paid", "partially_refunded"]);

type CachedTgResponse = {
  payload: Record<string, unknown>;
  status: number;
  textBody: string;
  fetchedAtMs: number;
};

const responseCache = new Map<string, CachedTgResponse>();

function readCache(token: string): CachedTgResponse | null {
  const hit = responseCache.get(token);
  if (!hit) return null;
  if (Date.now() - hit.fetchedAtMs >= UPSTREAM_COOLDOWN_MS) {
    return null;
  }
  responseCache.delete(token);
  responseCache.set(token, hit);
  return hit;
}

function writeCache(token: string, entry: CachedTgResponse) {
  if (responseCache.size >= CACHE_MAX_ENTRIES && !responseCache.has(token)) {
    const oldest = responseCache.keys().next().value;
    if (oldest !== undefined) responseCache.delete(oldest);
  }
  responseCache.delete(token);
  responseCache.set(token, entry);
}

function respond(
  body: Record<string, unknown>,
  options: { status?: number; asText?: boolean; textBody?: string } = {}
) {
  const status = options.status ?? 200;
  const headers = {
    "Cache-Control": "no-store, max-age=0",
    Pragma: "no-cache",
    "X-Content-Type-Options": "nosniff",
  };
  if (options.asText) {
    return new NextResponse(options.textBody ?? "", {
      status,
      headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  return NextResponse.json(body, { status, headers });
}

type RouteContext = {
  params: Promise<{
    token: string;
  }>;
};

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) {
    return (await response.text()).slice(0, maxBytes);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        chunks.push(value);
      }
    }
  } finally {
    void reader.cancel().catch(() => undefined);
  }
  const merged = Buffer.concat(chunks, Math.min(total, maxBytes));
  return merged.toString("utf8");
}

export async function GET(request: NextRequest, context: RouteContext) {
  const { token: rawToken } = await context.params;
  const token = String(rawToken ?? "").trim();
  const asText = request.nextUrl.searchParams.get("format")?.trim().toLowerCase() === "text";

  const ipLimit = checkRateLimit("otp_proxy_ip", `tg_code:${getRequestSourceKey(request)}`);
  if (!ipLimit.allowed) {
    return respond(
      { ok: false, status: "rate_limited", message: "请求过于频繁，请稍后重试。" },
      { status: 429, asText, textBody: "RATE_LIMITED" }
    );
  }

  if (!PUBLIC_TOKEN_PATTERN.test(token)) {
    return respond(
      { ok: false, status: "invalid", message: "无效的接码凭证链接。" },
      { status: 400, asText, textBody: "INVALID" }
    );
  }

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return respond(
      { ok: false, status: "error", message: "接码服务暂不可用，请稍后重试。" },
      { status: 503, asText, textBody: "ERROR" }
    );
  }

  const { data: proxyRow, error: proxyErr } = await service
    .from("delivery_link_proxies")
    .select("id, token, order_id, upstream_url_ciphertext, phone_hint, status, last_code, last_two_fa, fetch_count")
    .eq("token", token)
    .maybeSingle();

  if (proxyErr) {
    console.error("[TgCodeApi] lookup error:", proxyErr.message);
    return respond(
      { ok: false, status: "error", message: "接码记录读取失败，请稍后重试。" },
      { status: 500, asText, textBody: "ERROR" }
    );
  }

  if (!proxyRow) {
    return respond(
      { ok: false, status: "not_found", message: "未找到对应的接码链接，请确认地址是否完整。" },
      { status: 404, asText, textBody: "NOT_FOUND" }
    );
  }

  const { data: orderRow, error: orderErr } = await service
    .from("orders")
    .select("id, status, payment_status")
    .eq("id", proxyRow.order_id)
    .maybeSingle();

  if (orderErr) {
    return respond(
      { ok: false, status: "error", message: "订单状态核验失败，请稍后重试。" },
      { status: 500, asText, textBody: "ERROR" }
    );
  }

  const orderStatus = String(orderRow?.status ?? "").trim().toLowerCase();
  const paymentStatus = String(orderRow?.payment_status ?? "").trim().toLowerCase();
  if (
    proxyRow.status !== "active" ||
    !orderRow ||
    BLOCKED_ORDER_STATUSES.has(orderStatus) ||
    !ACTIVE_PAYMENT_STATUSES.has(paymentStatus)
  ) {
    return respond(
      {
        ok: false,
        status: "revoked",
        phone: proxyRow.phone_hint ?? null,
        code: null,
        two_fa: null,
        message: "该订单已退款、取消或失效，此接码链接已作废。",
      },
      { status: 410, asText, textBody: "EXPIRED" }
    );
  }

  // Enforce 2.5s cooldown cache per token to protect upstream from scripted hammering
  const cached = readCache(token);
  if (cached) {
    const remainingMs = Math.max(0, UPSTREAM_COOLDOWN_MS - (Date.now() - cached.fetchedAtMs));
    return respond(
      {
        ...cached.payload,
        cached: true,
        cooldown_remaining_ms: remainingMs,
      },
      { status: cached.status, asText, textBody: cached.textBody }
    );
  }

  let upstreamUrl = "";
  try {
    upstreamUrl = decryptAgentSecret(String(proxyRow.upstream_url_ciphertext ?? ""));
  } catch {
    return respond(
      { ok: false, status: "error", message: "接码通道解密异常，请联系在线客服处理。" },
      { status: 500, asText, textBody: "ERROR" }
    );
  }

  if (!isAllowlistedTgCodeUrl(upstreamUrl)) {
    return respond(
      { ok: false, status: "error", message: "接码通道地址校验未通过，请联系客服。" },
      { status: 502, asText, textBody: "ERROR" }
    );
  }

  let upstreamRes: Response;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    upstreamRes = await fetch(upstreamUrl, {
      method: "GET",
      redirect: "manual",
      signal: controller.signal,
      headers: {
        Accept: "application/json, text/html;q=0.9, text/plain;q=0.8",
        "User-Agent": "JianlianCodeRelay/1.0",
      },
    });
  } catch (err) {
    clearTimeout(timer);
    const isTimeout = err instanceof Error && err.name === "AbortError";
    return respond(
      {
        ok: false,
        status: "error",
        phone: proxyRow.phone_hint ?? null,
        code: null,
        two_fa: proxyRow.last_two_fa ?? null,
        message: isTimeout ? "接码通道响应超时，请稍后重试。" : "接码通道暂时无法连接，请稍后重试。",
      },
      { status: 502, asText, textBody: "ERROR" }
    );
  }
  clearTimeout(timer);

  // Refuse 3xx redirects so we never follow redirects onto non-allowlisted hosts
  if (upstreamRes.status >= 300 && upstreamRes.status < 400) {
    void upstreamRes.body?.cancel().catch(() => undefined);
    return respond(
      {
        ok: false,
        status: "error",
        phone: proxyRow.phone_hint ?? null,
        code: null,
        two_fa: proxyRow.last_two_fa ?? null,
        message: "接码通道返回异常重定向，已安全拦截。",
      },
      { status: 502, asText, textBody: "ERROR" }
    );
  }

  const contentType = upstreamRes.headers.get("content-type") ?? "";
  let bodyText = "";
  try {
    bodyText = await readBoundedText(upstreamRes, MAX_UPSTREAM_BYTES);
  } catch {
    return respond(
      {
        ok: false,
        status: "error",
        phone: proxyRow.phone_hint ?? null,
        code: null,
        two_fa: proxyRow.last_two_fa ?? null,
        message: "读取接码结果失败，请稍后重试。",
      },
      { status: 502, asText, textBody: "ERROR" }
    );
  }

  const parsed = parseTgUpstreamResponse({
    status: upstreamRes.status,
    contentType,
    body: bodyText,
    fallbackPhone: typeof proxyRow.phone_hint === "string" ? proxyRow.phone_hint : null,
  });

  const nowMs = Date.now();
  const payload: Record<string, unknown> = {
    ok: parsed.state !== "error",
    status: parsed.state,
    phone: parsed.phone ?? proxyRow.phone_hint ?? null,
    code: parsed.code,
    two_fa: parsed.twoFaPassword ?? proxyRow.last_two_fa ?? null,
    message: parsed.message,
    checked_at: new Date(nowMs).toISOString(),
    cached: false,
    cooldown_remaining_ms: UPSTREAM_COOLDOWN_MS,
  };

  const httpStatus = parsed.state === "error" && upstreamRes.status === 404 ? 404 : 200;
  const textBody =
    parsed.state === "ready" && parsed.code
      ? parsed.code
      : parsed.state === "waiting"
        ? "WAITING"
        : "ERROR";

  writeCache(token, {
    payload,
    status: httpStatus,
    textBody,
    fetchedAtMs: nowMs,
  });

  // Best-effort metadata persistence (never fail the customer's read on stats write)
  void service
    .from("delivery_link_proxies")
    .update({
      last_code: parsed.code ?? proxyRow.last_code ?? null,
      last_two_fa: parsed.twoFaPassword ?? proxyRow.last_two_fa ?? null,
      last_fetched_at: new Date(nowMs).toISOString(),
      fetch_count: Number(proxyRow.fetch_count ?? 0) + 1,
      updated_at: new Date(nowMs).toISOString(),
    })
    .eq("id", proxyRow.id)
    .then(() => undefined, () => undefined);

  return respond(payload, { status: httpStatus, asText, textBody });
}
