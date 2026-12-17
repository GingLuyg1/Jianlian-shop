import { NextResponse } from "next/server";
import {
  cacheFivemailLatestMailForMailbox,
  fetchFivemailLatestMailSummary,
  fetchFivemailOtpCode,
} from "@/lib/providers/fivemail/client";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { evaluatePublicOtpAccess, type PublicOtpOrderRelation } from "@/lib/providers/fivemail/public-otp-access.mjs";

export const dynamic = "force-dynamic";

const PUBLIC_TOKEN_PATTERN = /^[a-f0-9]{24,64}$/i;
const UPSTREAM_MIN_POLL_INTERVAL_MS = 2500;
// In-process 60s cache for terminal answers (done / expired / revoked), isolated by
// response mode ("text:" vs "json:") so ?format=text never pollutes rich JSON payloads
// while still eliminating repeated Supabase reads from scripted polling.
const TERMINAL_RESPONSE_CACHE_TTL_MS = 60_000;
const TERMINAL_RESPONSE_CACHE_MAX_ENTRIES = 4000;
const POLL_STATE_CACHE_MAX_ENTRIES = 5000;
const POLL_STATE_TTL_MS = 30 * 60_000;

type TerminalResponse = {
  body: Record<string, unknown>;
  status: number;
  textBody: string;
  expiresAt: number;
};

type InProcessPollState = {
  lastFetchedAtMs: number;
  fetchCount: number;
  expiresAt: number;
};

const terminalResponseCache = new Map<string, TerminalResponse>();
const pollStateCache = new Map<string, InProcessPollState>();

function buildTerminalCacheKey(token: string, asText: boolean): string {
  return `${asText ? "text" : "json"}:${token}`;
}

function readTerminalResponse(token: string, asText: boolean): TerminalResponse | null {
  const key = buildTerminalCacheKey(token, asText);
  const hit = terminalResponseCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    terminalResponseCache.delete(key);
    return null;
  }
  // Refresh LRU order
  terminalResponseCache.delete(key);
  terminalResponseCache.set(key, hit);
  return hit;
}

function rememberTerminalResponse(
  token: string,
  asText: boolean,
  body: Record<string, unknown>,
  status: number,
  textBody: string
) {
  const key = buildTerminalCacheKey(token, asText);
  if (terminalResponseCache.size >= TERMINAL_RESPONSE_CACHE_MAX_ENTRIES && !terminalResponseCache.has(key)) {
    const oldestKey = terminalResponseCache.keys().next().value;
    if (oldestKey !== undefined) terminalResponseCache.delete(oldestKey);
  }
  terminalResponseCache.delete(key);
  terminalResponseCache.set(key, {
    body,
    status,
    textBody,
    expiresAt: Date.now() + TERMINAL_RESPONSE_CACHE_TTL_MS,
  });
}

function rememberTerminalResponseForBothModes(
  token: string,
  body: Record<string, unknown>,
  status: number,
  textBody: string
) {
  rememberTerminalResponse(token, false, body, status, textBody);
  rememberTerminalResponse(token, true, body, status, textBody);
}

function readInProcessPollState(mailboxId: string): InProcessPollState | null {
  const hit = pollStateCache.get(mailboxId);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    pollStateCache.delete(mailboxId);
    return null;
  }
  return hit;
}

function recordInProcessPollState(mailboxId: string, nowMs: number, fetchCount: number) {
  if (pollStateCache.size >= POLL_STATE_CACHE_MAX_ENTRIES && !pollStateCache.has(mailboxId)) {
    const oldestKey = pollStateCache.keys().next().value;
    if (oldestKey !== undefined) pollStateCache.delete(oldestKey);
  }
  pollStateCache.delete(mailboxId);
  pollStateCache.set(mailboxId, {
    lastFetchedAtMs: nowMs,
    fetchCount,
    expiresAt: nowMs + POLL_STATE_TTL_MS,
  });
}

type RouteContext = {
  params: Promise<{
    token: string;
  }>;
};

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

/**
 * Jianlian 自有安全脱敏接码中转网关：GET /api/otp/[token]
 * - 严格隔离 5mail 上游主 Token 与 uid，绝不暴露给外部请求方
 * - 支持 `?format=text` 直接返回纯文本验证码（适配自动化脚本）
 * - 内置 2.5s 冷却保护与已出码 DB 缓存，防刷且极速响应
 */
export async function GET(request: Request, context: RouteContext) {
  const url = new URL(request.url);
  const asText = url.searchParams.get("format") === "text";
  const rawToken = String((await context.params).token ?? "").trim();

  if (!PUBLIC_TOKEN_PATTERN.test(rawToken)) {
    return respond(
      { ok: false, status: "invalid", error: "无效的接码链接凭证" },
      { status: 400, asText, textBody: "INVALID_TOKEN" }
    );
  }

  const sourceKey = getRequestSourceKey(request);
  const ipRate = checkRateLimit("otp_proxy_ip", `otp_proxy_ip:${sourceKey}`);
  if (!ipRate.allowed) {
    return asText
      ? respond({}, { status: 429, asText: true, textBody: "RATE_LIMITED" })
      : ipRate.response!;
  }

  const rate = checkRateLimit("catalog_read", `otp_proxy:${rawToken.slice(0, 12)}:${sourceKey}`);
  if (!rate.allowed) {
    return asText
      ? respond({}, { status: 429, asText: true, textBody: "RATE_LIMITED" })
      : rate.response!;
  }

  const cachedTerminal = readTerminalResponse(rawToken, asText);
  if (cachedTerminal) {
    return respond(cachedTerminal.body, { status: cachedTerminal.status, asText, textBody: cachedTerminal.textBody });
  }

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return respond(
      { ok: false, status: "error", error: "服务端配置未就绪" },
      { status: 500, asText, textBody: "SERVER_UNAVAILABLE" }
    );
  }

  const { data: mailbox, error: lookupError } = await service
    .from("api_otp_mailboxes")
    .select(
      "id,email,service_code,service_name,upstream_uid,upstream_url,otp_code,otp_status,last_fetched_at,received_at,fetch_count,created_at,order:orders(status,payment_status)"
    )
    .eq("public_token", rawToken)
    .maybeSingle();

  if (lookupError || !mailbox) {
    return respond(
      { ok: false, status: "not_found", error: "未找到对应的接码邮箱或链接已失效" },
      { status: 404, asText, textBody: "NOT_FOUND" }
    );
  }

  // 0. 独立有效期与撤销：订单全额退款/取消后链接失效；超过链接最长有效期后不再返回验证码（只读判定，不写库）
  const access = evaluatePublicOtpAccess({
    createdAt: mailbox.created_at ? String(mailbox.created_at) : null,
    order: (mailbox as { order?: PublicOtpOrderRelation | PublicOtpOrderRelation[] | null }).order ?? null,
  });
  if (!access.allowed) {
    // Keep the public contract backward compatible: existing scripts stop on status "expired" / "EXPIRED".
    const body =
      access.reason === "revoked"
        ? { ok: false, status: "expired", reason: "revoked", message: "该接码链接已失效（订单已退款或取消）" }
        : { ok: false, status: "expired", reason: "link_expired", message: "该接码链接已超过有效期" };
    rememberTerminalResponseForBothModes(rawToken, body, 410, "EXPIRED");
    return respond(body, { status: 410, asText, textBody: "EXPIRED" });
  }

  // 1. 已收到验证码：直接命中缓存秒回（收件箱型如 AnyMail 同步附带主题/发件人/摘要/确认链接）
  if (mailbox.otp_status === "done" && mailbox.otp_code) {
    const latestMail = asText
      ? null
      : await fetchFivemailLatestMailSummary({
          uid: String(mailbox.upstream_uid),
          mailboxId: String(mailbox.id),
          upstreamUrl: mailbox.upstream_url ? String(mailbox.upstream_url) : null,
          serviceCode: mailbox.service_code ? String(mailbox.service_code) : null,
          timeoutMs: 3500,
        });
    const doneBody = {
      ok: true,
      status: "done",
      email: mailbox.email,
      service: mailbox.service_name,
      code: mailbox.otp_code,
      received_at: mailbox.received_at,
      ...(latestMail?.subject ? { subject: latestMail.subject } : {}),
      ...(latestMail?.from ? { from: latestMail.from } : {}),
      ...(latestMail?.snippet ? { snippet: latestMail.snippet } : {}),
      ...(latestMail?.verifyUrl ? { verify_url: latestMail.verifyUrl } : {}),
    };
    // Cache both modes independently using prefixed keys ("text:" vs "json:") so ?format=text
    // hits 60s in-memory cache without polluting full JSON responses with missing mail summaries.
    if (asText) {
      rememberTerminalResponse(rawToken, true, doneBody, 200, String(mailbox.otp_code));
    } else {
      rememberTerminalResponseForBothModes(rawToken, doneBody, 200, String(mailbox.otp_code));
    }
    return respond(doneBody, { status: 200, asText, textBody: String(mailbox.otp_code) });
  }

  // 2. 终态异常/过期：不再打上游
  if (mailbox.otp_status === "expired") {
    const expiredBody = {
      ok: false,
      status: "expired",
      email: mailbox.email,
      service: mailbox.service_name,
      message: "该接码邮箱已过有效期",
    };
    rememberTerminalResponseForBothModes(rawToken, expiredBody, 410, "EXPIRED");
    return respond(expiredBody, { status: 410, asText, textBody: "EXPIRED" });
  }

  // 2b. 超过取码窗口仍未出码：不再代理上游（只读判定，不写库）
  if (!access.upstreamPollAllowed) {
    const windowBody = {
      ok: false,
      status: "expired",
      reason: "poll_window_expired",
      email: mailbox.email,
      service: mailbox.service_name,
      message: "该接码邮箱已超过取码窗口",
    };
    rememberTerminalResponseForBothModes(rawToken, windowBody, 410, "EXPIRED");
    return respond(windowBody, { status: 410, asText, textBody: "EXPIRED" });
  }

  // 3. 2.5s 防刷冷却（进程内 Map + DB 历史兜底）：避免并发脚本高频打爆上游与 Supabase 写库
  const mailboxId = String(mailbox.id);
  const nowMs = Date.now();
  const memState = readInProcessPollState(mailboxId);
  const dbLastFetchedMs = mailbox.last_fetched_at ? Date.parse(String(mailbox.last_fetched_at)) : 0;
  const effectiveLastFetchedMs = Math.max(
    Number.isFinite(dbLastFetchedMs) ? dbLastFetchedMs : 0,
    memState?.lastFetchedAtMs ?? 0
  );
  if (effectiveLastFetchedMs > 0 && nowMs - effectiveLastFetchedMs < UPSTREAM_MIN_POLL_INTERVAL_MS) {
    return respond(
      {
        ok: true,
        status: "waiting",
        email: mailbox.email,
        service: mailbox.service_name,
        message: "暂未收到验证码，请 3 秒后重试",
      },
      { status: 200, asText, textBody: "WAITING" }
    );
  }

  // 4. 安全代理调用 5mail /api/code/fetch
  const nowIso = new Date(nowMs).toISOString();
  const baseFetchCount = Math.max(Number(mailbox.fetch_count ?? 0) || 0, memState?.fetchCount ?? 0);
  const nextCount = baseFetchCount + 1;
  // Record poll attempt in bounded in-process Map immediately to throttle concurrent bursts without writing DB.
  recordInProcessPollState(mailboxId, nowMs, nextCount);
  try {
    const fetched = await fetchFivemailOtpCode({
      uid: String(mailbox.upstream_uid),
      upstreamUrl: mailbox.upstream_url ? String(mailbox.upstream_url) : null,
      serviceCode: mailbox.service_code ? String(mailbox.service_code) : null,
    });

    if (fetched.status === "done") {
      if (fetched.latestMail) {
        cacheFivemailLatestMailForMailbox(mailboxId, fetched.latestMail);
      }
      pollStateCache.delete(mailboxId);
      await service
        .from("api_otp_mailboxes")
        .update({
          otp_code: fetched.code,
          otp_status: "done",
          last_error: null,
          fetch_count: nextCount,
          last_fetched_at: nowIso,
          received_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", mailbox.id);

      const doneBody = {
        ok: true,
        status: "done",
        email: mailbox.email,
        service: mailbox.service_name,
        code: fetched.code,
        received_at: nowIso,
        ...(fetched.latestMail?.subject ? { subject: fetched.latestMail.subject } : {}),
        ...(fetched.latestMail?.from ? { from: fetched.latestMail.from } : {}),
        ...(fetched.latestMail?.snippet ? { snippet: fetched.latestMail.snippet } : {}),
        ...(fetched.latestMail?.verifyUrl ? { verify_url: fetched.latestMail.verifyUrl } : {}),
      };
      // Always cache text mode (60s); cache JSON mode as well since fetchFivemailOtpCode already returned latestMail.
      rememberTerminalResponseForBothModes(rawToken, doneBody, 200, fetched.code);

      return respond(doneBody, { status: 200, asText, textBody: fetched.code });
    }

    if (fetched.status === "waiting") {
      // Egress hemostasis: waiting state stays in-process (pollStateCache); zero DB UPDATEs while polling.
      return respond(
        {
          ok: true,
          status: "waiting",
          email: mailbox.email,
          service: mailbox.service_name,
          message: fetched.message,
        },
        { status: 200, asText, textBody: "WAITING" }
      );
    }

    const terminalUnavailable = fetched.errorCode === "FIVEMAIL_MAILBOX_UNAVAILABLE";
    if (terminalUnavailable) {
      pollStateCache.delete(mailboxId);
      await service
        .from("api_otp_mailboxes")
        .update({
          otp_status: "expired",
          last_error: fetched.errorCode,
          fetch_count: nextCount,
          last_fetched_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", mailbox.id);

      const unavailableBody = {
        ok: false,
        status: "expired",
        email: mailbox.email,
        service: mailbox.service_name,
        message: fetched.message,
      };
      rememberTerminalResponseForBothModes(rawToken, unavailableBody, 410, "EXPIRED");
      return respond(unavailableBody, { status: 410, asText, textBody: "EXPIRED" });
    }

    // Transient upstream errors do NOT write DB; cooldown & fetchCount stay in pollStateCache.
    return respond(
      {
        ok: false,
        status: "error",
        email: mailbox.email,
        service: mailbox.service_name,
        message: fetched.message,
      },
      { status: 503, asText, textBody: "ERROR" }
    );
  } catch {
    return respond(
      {
        ok: false,
        status: "error",
        email: mailbox.email,
        service: mailbox.service_name,
        message: "接码服务暂时繁忙，请稍后重试",
      },
      { status: 503, asText, textBody: "ERROR" }
    );
  }
}
