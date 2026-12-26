import { NextResponse } from "next/server";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { hasGuestOrderAccess } from "@/lib/security/guest-order-cookie";
import {
  cacheFivemailLatestMailForMailbox,
  fetchFivemailOtpCode,
  isInboxStyleFivemailMailbox,
  peekCachedFivemailLatestMailByMailboxId,
  type FivemailLatestMail,
} from "@/lib/providers/fivemail/client";
import {
  resolveOtpExpiredReasonFromAccess,
  type FivemailOtpExpiredReason,
} from "@/lib/providers/fivemail/otp-expiry-ui.mjs";
import { evaluatePublicOtpAccess, type PublicOtpOrderRelation } from "@/lib/providers/fivemail/public-otp-access.mjs";
import { checkRateLimit, getUserRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const CONCURRENCY = 5;
const MAILBOX_POLL_COOLDOWN_MS = 2000;
const MAILBOX_POLL_STATE_MAX_ENTRIES = 5000;
const MAILBOX_POLL_STATE_TTL_MS = 30 * 60_000;

type MailboxPollState = {
  lastFetchedAtMs: number;
  fetchCount: number;
  expiresAt: number;
};

const mailboxPollStateMap = new Map<string, MailboxPollState>();

function readMailboxPollState(mailboxId: string): MailboxPollState | null {
  const hit = mailboxPollStateMap.get(mailboxId);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    mailboxPollStateMap.delete(mailboxId);
    return null;
  }
  return hit;
}

function recordMailboxPollState(mailboxId: string, nowMs: number, fetchCount: number) {
  if (mailboxPollStateMap.size >= MAILBOX_POLL_STATE_MAX_ENTRIES && !mailboxPollStateMap.has(mailboxId)) {
    const oldestKey = mailboxPollStateMap.keys().next().value;
    if (oldestKey !== undefined) mailboxPollStateMap.delete(oldestKey);
  }
  mailboxPollStateMap.delete(mailboxId);
  mailboxPollStateMap.set(mailboxId, {
    lastFetchedAtMs: nowMs,
    fetchCount,
    expiresAt: nowMs + MAILBOX_POLL_STATE_TTL_MS,
  });
}

type RouteContext = {
  params: Promise<{
    orderNo: string;
  }>;
};

/**
 * 订单内一键并发取码（支持全量待取码邮箱或指定 mailboxId 单刷）
 * - 严格校验登录态与订单所有权（user_id === user.id）
 * - 仅返回脱敏结果，绝不返回 upstream_uid / FIVEMAIL_API_KEY
 */
export async function POST(request: Request, context: RouteContext) {
  if (!hasSupabaseServerConfig()) {
    return NextResponse.json({ error: "Supabase 环境变量未配置" }, { status: 500 });
  }

  const supabase = getSupabaseServerClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }

  const rate = checkRateLimit("payment_status_query", getUserRateLimitKey(user.id, "api_otp_poll"));
  if (!rate.allowed) return rate.response!;

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return NextResponse.json({ error: "服务端配置未就绪" }, { status: 500 });
  }

  const orderNo = String((await context.params).orderNo ?? "").trim();
  if (!orderNo) {
    return NextResponse.json({ error: "缺少订单号" }, { status: 400 });
  }

  if (isGuestAuthUser(user) && !hasGuestOrderAccess(request, user.id, orderNo)) {
    return NextResponse.json({ error: "订单不存在或无权查看" }, { status: 404 });
  }

  const body = (await request.json().catch(() => ({}))) as { mailboxId?: string };
  const targetMailboxId = typeof body?.mailboxId === "string" && body.mailboxId.trim() ? body.mailboxId.trim() : null;

  let query = service
    .from("api_otp_mailboxes")
    .select(
      "id,email,service_code,upstream_uid,upstream_url,otp_code,otp_status,fetch_count,received_at,created_at,order:orders(status,payment_status)"
    )
    .eq("order_no", orderNo)
    .eq("user_id", user.id)
    .order("seq_no", { ascending: true })
    .limit(500);

  if (targetMailboxId) {
    query = query.eq("id", targetMailboxId);
  }

  const { data: rows, error: rowsError } = await query;
  if (rowsError) {
    return NextResponse.json({ error: "查询接码邮箱失败" }, { status: 500 });
  }
  if (!rows || rows.length === 0) {
    return NextResponse.json({ error: "未找到对应的 API 接码邮箱" }, { status: 404 });
  }

  const expiredReasons: Record<string, FivemailOtpExpiredReason> = {};
  const rowsToPoll = rows.filter((r) => {
    const access = evaluatePublicOtpAccess({
      createdAt: r.created_at ? String(r.created_at) : null,
      order: (r as { order?: PublicOtpOrderRelation | PublicOtpOrderRelation[] | null }).order ?? null,
    });
    const reason = resolveOtpExpiredReasonFromAccess(access, r.otp_status);
    if (reason) {
      expiredReasons[String(r.id)] = reason;
      return false;
    }
    if (r.otp_status === "expired") return false;
    if (r.otp_status !== "done") return true;
    // Never proxy upstream 5mail once the 7-day upstream poll window has elapsed,
    // even for explicit single-mailbox refresh on already-done inbox-style rows.
    if (!access.allowed || !access.upstreamPollAllowed) return false;
    // Allow explicit single-mailbox refresh on AnyMail / inbox-viewer rows to pick up newer mail or confirm links
    return Boolean(
      targetMailboxId &&
        isInboxStyleFivemailMailbox({
          upstreamUrl: r.upstream_url ? String(r.upstream_url) : null,
          serviceCode: r.service_code ? String(r.service_code) : null,
        })
    );
  });
  const primaryExpiredReason = Object.values(expiredReasons)[0] ?? null;
  let newlyReceived = 0;
  let transientErrorCount = 0;
  const mailSummaries: Record<string, FivemailLatestMail> = {};

  for (const r of rows) {
    const rowId = String(r.id);
    if (expiredReasons[rowId]) continue;
    if (r.otp_status === "done") {
      const cached = peekCachedFivemailLatestMailByMailboxId(rowId);
      if (cached) mailSummaries[rowId] = cached;
    }
  }

  for (let i = 0; i < rowsToPoll.length; i += CONCURRENCY) {
    const batch = rowsToPoll.slice(i, i + CONCURRENCY);
    await Promise.allSettled(
      batch.map(async (row) => {
        const rowId = String(row.id);
        const nowMs = Date.now();
        const memState = readMailboxPollState(rowId);
        // Batch polling respects per-mailbox 2s cooldown in-process to avoid storming upstream;
        // explicit single-mailbox clicks (targetMailboxId) bypass the short batch cooldown.
        if (!targetMailboxId && memState && nowMs - memState.lastFetchedAtMs < MAILBOX_POLL_COOLDOWN_MS) {
          return;
        }
        const nowIso = new Date(nowMs).toISOString();
        const nextCount = Math.max(Number(row.fetch_count ?? 0) || 0, memState?.fetchCount ?? 0) + 1;
        recordMailboxPollState(rowId, nowMs, nextCount);

        const result = await fetchFivemailOtpCode({
          uid: String(row.upstream_uid),
          upstreamUrl: row.upstream_url ? String(row.upstream_url) : null,
          serviceCode: row.service_code ? String(row.service_code) : null,
        });

        if (result.status === "done") {
          const codeChanged = row.otp_status !== "done" || String(row.otp_code ?? "") !== result.code;
          if (codeChanged) {
            newlyReceived += 1;
          }
          if (result.latestMail) {
            cacheFivemailLatestMailForMailbox(rowId, result.latestMail);
            mailSummaries[rowId] = result.latestMail;
          }
          if (codeChanged) {
            mailboxPollStateMap.delete(rowId);
            await service
              .from("api_otp_mailboxes")
              .update({
                otp_code: result.code,
                otp_status: "done",
                last_error: null,
                fetch_count: nextCount,
                last_fetched_at: nowIso,
                received_at: row.received_at ?? nowIso,
                updated_at: nowIso,
              })
              .eq("id", row.id);
          }
        } else if (result.status === "waiting") {
          // Egress hemostasis: waiting polls keep fetch_count/last_fetched_at in bounded memory; zero DB UPDATEs.
          return;
        } else {
          const isExpired = result.errorCode === "FIVEMAIL_MAILBOX_UNAVAILABLE";
          if (isExpired && row.otp_status !== "expired") {
            mailboxPollStateMap.delete(rowId);
            await service
              .from("api_otp_mailboxes")
              .update({
                otp_status: "expired",
                last_error: result.errorCode,
                fetch_count: nextCount,
                last_fetched_at: nowIso,
                updated_at: nowIso,
              })
              .eq("id", row.id);
          } else if (!isExpired) {
            transientErrorCount += 1;
          }
          // Transient errors stay in-process without writing DB.
        }
      })
    );
  }

  return NextResponse.json(
    {
      ok: true,
      polled: rowsToPoll.length,
      newlyReceived,
      transientErrorCount,
      warning:
        transientErrorCount > 0 && newlyReceived === 0
          ? "部分邮箱通道暂时繁忙，正在自动重试，请稍候"
          : null,
      mailSummaries,
      expiredReasons,
      primaryExpiredReason,
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
