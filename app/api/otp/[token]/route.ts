import { NextResponse } from "next/server";
import {
  cacheFivemailLatestMailForMailbox,
  fetchFivemailLatestMailSummary,
  fetchFivemailOtpCode,
} from "@/lib/providers/fivemail/client";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const PUBLIC_TOKEN_PATTERN = /^[a-f0-9]{24,64}$/i;
const UPSTREAM_MIN_POLL_INTERVAL_MS = 2500;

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

  const rate = checkRateLimit("catalog_read", `otp_proxy:${rawToken.slice(0, 12)}:${getRequestSourceKey(request)}`);
  if (!rate.allowed) {
    return asText
      ? respond({}, { status: 429, asText: true, textBody: "RATE_LIMITED" })
      : rate.response!;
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
    .select("id,email,service_code,service_name,upstream_uid,upstream_url,otp_code,otp_status,last_fetched_at,received_at,fetch_count")
    .eq("public_token", rawToken)
    .maybeSingle();

  if (lookupError || !mailbox) {
    return respond(
      { ok: false, status: "not_found", error: "未找到对应的接码邮箱或链接已失效" },
      { status: 404, asText, textBody: "NOT_FOUND" }
    );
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
    return respond(
      {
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
      },
      { status: 200, asText, textBody: String(mailbox.otp_code) }
    );
  }

  // 2. 终态异常/过期：不再打上游
  if (mailbox.otp_status === "expired") {
    return respond(
      {
        ok: false,
        status: "expired",
        email: mailbox.email,
        service: mailbox.service_name,
        message: "该接码邮箱已过有效期",
      },
      { status: 410, asText, textBody: "EXPIRED" }
    );
  }

  // 3. 2.5s 防刷冷却：避免并发脚本高频打爆上游
  const lastFetchedMs = mailbox.last_fetched_at ? Date.parse(String(mailbox.last_fetched_at)) : 0;
  if (Number.isFinite(lastFetchedMs) && lastFetchedMs > 0 && Date.now() - lastFetchedMs < UPSTREAM_MIN_POLL_INTERVAL_MS) {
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
  const nowIso = new Date().toISOString();
  const nextCount = (Number(mailbox.fetch_count ?? 0) || 0) + 1;
  try {
    const fetched = await fetchFivemailOtpCode({
      uid: String(mailbox.upstream_uid),
      upstreamUrl: mailbox.upstream_url ? String(mailbox.upstream_url) : null,
      serviceCode: mailbox.service_code ? String(mailbox.service_code) : null,
    });

    if (fetched.status === "done") {
      if (fetched.latestMail) {
        cacheFivemailLatestMailForMailbox(String(mailbox.id), fetched.latestMail);
      }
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

      return respond(
        {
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
        },
        { status: 200, asText, textBody: fetched.code }
      );
    }

    if (fetched.status === "waiting") {
      await service
        .from("api_otp_mailboxes")
        .update({
          fetch_count: nextCount,
          last_fetched_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", mailbox.id);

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
    await service
      .from("api_otp_mailboxes")
      .update({
        otp_status: terminalUnavailable ? "expired" : "waiting",
        last_error: fetched.errorCode,
        fetch_count: nextCount,
        last_fetched_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", mailbox.id);

    return respond(
      {
        ok: false,
        status: terminalUnavailable ? "expired" : "error",
        email: mailbox.email,
        service: mailbox.service_name,
        message: fetched.message,
      },
      { status: terminalUnavailable ? 410 : 503, asText, textBody: terminalUnavailable ? "EXPIRED" : "ERROR" }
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
