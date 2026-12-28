import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { reconcileEsimaccessOrderWithSupabase } from "@/lib/providers/esimaccess/fulfillment";
import { verifyInternalSecret } from "@/lib/security/internal-secret";
import {
  checkRateLimit,
  getInternalTaskRateLimitKey,
  getRequestSourceKey,
  readBoundedRawBytes,
} from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function getExpectedSecrets(): string[] {
  return [
    process.env.ESIMACCESS_RECONCILE_SECRET,
    process.env.INTERNAL_CRON_SECRET,
    process.env.INTERNAL_JOB_SECRET,
    process.env.CRON_SECRET,
  ]
    .map((value) => String(value ?? "").trim())
    .filter(Boolean);
}

function extractProvidedSecret(request: Request): string {
  const headerSecret = request.headers.get("x-internal-job-secret")?.trim();
  if (headerSecret) return headerSecret;
  const auth = request.headers.get("authorization")?.trim() ?? "";
  if (/^Bearer\s+/i.test(auth)) {
    return auth.replace(/^Bearer\s+/i, "").trim();
  }
  return "";
}

function normalizeIpToken(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return "";
  if (trimmed.startsWith("[")) {
    const end = trimmed.indexOf("]");
    return end > 1 ? trimmed.slice(1, end) : trimmed;
  }
  if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(trimmed)) {
    return trimmed.slice(0, trimmed.lastIndexOf(":"));
  }
  return trimmed;
}

function isLoopbackIp(raw: string): boolean {
  const normalized = normalizeIpToken(raw).replace(/^::ffff:/, "");
  return normalized === "127.0.0.1" || normalized === "::1" || normalized === "localhost";
}

function isAllowedLoopbackSource(request: Request): boolean {
  if (request.headers.get("cf-connecting-ip")?.trim() || request.headers.get("cf-ray")?.trim()) {
    return false;
  }
  const xff = request.headers.get("x-forwarded-for")?.trim();
  if (xff) {
    const hops = xff.split(",").map((item) => normalizeIpToken(item)).filter(Boolean);
    if (hops.length === 0 || hops.some((ip) => !isLoopbackIp(ip))) return false;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp && !isLoopbackIp(realIp)) return false;
  return true;
}

function authorize(request: Request, requestId: string) {
  const preAuthLimit = checkRateLimit(
    "internal_task_ip",
    `internal:esimaccess_reconcile:${getRequestSourceKey(request)}`,
  );
  if (!preAuthLimit.allowed) return { ok: false as const, response: preAuthLimit.response! };

  if (!isAllowedLoopbackSource(request)) {
    return {
      ok: false as const,
      response: json({ ok: false, code: "INTERNAL_SOURCE_FORBIDDEN", error: "仅允许本机回环调用 eSIM 对账任务", requestId }, 403),
    };
  }

  const expectedSecrets = getExpectedSecrets();
  if (expectedSecrets.length === 0) {
    return {
      ok: false as const,
      response: json({ ok: false, code: "INTERNAL_SECRET_NOT_CONFIGURED", error: "eSIM 对账任务密钥未配置", requestId }, 503),
    };
  }

  const provided = extractProvidedSecret(request);
  const matched = expectedSecrets.find((expected) => verifyInternalSecret(provided, expected));
  if (!matched) {
    return {
      ok: false as const,
      response: json({ ok: false, code: "INTERNAL_UNAUTHORIZED", error: "无权执行 eSIM 对账任务", requestId }, 401),
    };
  }

  const taskLimit = checkRateLimit("internal_task_ip", getInternalTaskRateLimitKey(matched, "esimaccess_reconcile"));
  if (!taskLimit.allowed) return { ok: false as const, response: taskLimit.response! };

  return { ok: true as const };
}

function parseLimit(raw: unknown, fallback = 20): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.max(1, Math.min(Math.trunc(num), 50));
}

function parseDryRun(raw: unknown): boolean {
  if (raw === true) return true;
  const text = String(raw ?? "").trim().toLowerCase();
  return text === "1" || text === "true" || text === "yes";
}

export async function GET(request: Request) {
  const requestId = randomUUID();
  const url = new URL(request.url);
  if (!parseDryRun(url.searchParams.get("dry_run"))) {
    return json({ ok: false, code: "METHOD_NOT_ALLOWED", error: "执行 eSIM 巡检必须使用 POST（GET 仅支持 dry_run=1）", requestId }, 405);
  }
  const auth = authorize(request, requestId);
  if (!auth.ok) return auth.response;

  const service = getSupabaseServiceRoleClient();
  if (!service) return json({ ok: false, code: "SERVICE_ROLE_UNAVAILABLE", requestId }, 503);

  try {
    const summary = await reconcileEsimaccessOrderWithSupabase(service, {
      limit: parseLimit(url.searchParams.get("limit"), 20),
      dryRun: true,
      triggerSource: "esimaccess_reconcile_dry_run",
    });
    return json({ ok: true, dryRun: true, ...summary, requestId });
  } catch (err) {
    return json({ ok: false, code: err instanceof Error ? err.message : "ESIMACCESS_RECONCILE_FAILED", requestId }, 500);
  }
}

export async function POST(request: Request) {
  const requestId = randomUUID();
  const auth = authorize(request, requestId);
  if (!auth.ok) return auth.response;

  const service = getSupabaseServiceRoleClient();
  if (!service) return json({ ok: false, code: "SERVICE_ROLE_UNAVAILABLE", requestId }, 503);

  let body: Record<string, unknown> = {};
  const rawRead = await readBoundedRawBytes(request, 8 * 1024);
  if (rawRead.ok && rawRead.bytes.length > 0) {
    try {
      const parsed = JSON.parse(Buffer.from(rawRead.bytes).toString("utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        body = parsed as Record<string, unknown>;
      }
    } catch {
      return json({ ok: false, code: "INVALID_JSON", requestId }, 400);
    }
  }

  try {
    const summary = await reconcileEsimaccessOrderWithSupabase(service, {
      orderNo: typeof body.orderNo === "string" ? body.orderNo : null,
      transactionId: typeof body.transactionId === "string" ? body.transactionId : null,
      limit: parseLimit(body.limit, 20),
      dryRun: parseDryRun(body.dry_run ?? body.dryRun),
      triggerSource: "esimaccess_reconcile_cron",
    });
    return json({ ok: true, ...summary, requestId });
  } catch (err) {
    return json({ ok: false, code: err instanceof Error ? err.message : "ESIMACCESS_RECONCILE_FAILED", requestId }, 500);
  }
}
