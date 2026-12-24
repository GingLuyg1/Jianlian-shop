import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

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
    process.env.REFERRAL_MATURE_SECRET,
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

function authorizeMatureJob(request: Request, requestId: string) {
  const preAuthLimit = checkRateLimit(
    "internal_task_ip",
    `internal:referral_mature:${getRequestSourceKey(request)}`
  );
  if (!preAuthLimit.allowed) {
    return { ok: false as const, response: preAuthLimit.response! };
  }

  const expectedSecrets = getExpectedSecrets();
  if (expectedSecrets.length === 0) {
    return {
      ok: false as const,
      response: json(
        {
          ok: false,
          code: "INTERNAL_SECRET_NOT_CONFIGURED",
          error: "返佣到期成熟任务密钥未配置",
          requestId,
        },
        503
      ),
    };
  }

  const provided = extractProvidedSecret(request);
  const matched = expectedSecrets.find((expected) =>
    verifyInternalSecret(provided, expected)
  );
  if (!matched) {
    return {
      ok: false as const,
      response: json(
        {
          ok: false,
          code: "INTERNAL_UNAUTHORIZED",
          error: "无权执行返佣到期成熟任务",
          requestId,
        },
        401
      ),
    };
  }

  const taskLimit = checkRateLimit(
    "internal_task",
    getInternalTaskRateLimitKey(matched, "referral_mature")
  );
  if (!taskLimit.allowed) {
    return { ok: false as const, response: taskLimit.response! };
  }

  return { ok: true as const };
}

function parseLimit(raw: unknown, fallback = 200): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.max(1, Math.min(Math.trunc(num), 1000));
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
    return json(
      {
        ok: false,
        code: "METHOD_NOT_ALLOWED",
        error: "执行批量成熟必须使用 POST（GET 仅支持 dry_run=1）",
        requestId,
      },
      405
    );
  }

  const auth = authorizeMatureJob(request, requestId);
  if (!auth.ok) return auth.response;

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return json({ ok: false, error: "服务角色客户端未配置", requestId }, 500);
  }

  const { count, error } = await service
    .from("referral_commissions")
    .select("id", { count: "exact", head: true })
    .eq("status", "pending")
    .not("available_at", "is", null)
    .lte("available_at", new Date().toISOString());

  if (error) {
    console.error("[InternalReferralMature] dry-run query failed", { message: error.message });
    return json(
      { ok: false, error: "查询待成熟返佣失败", requestId },
      500
    );
  }

  return json({
    ok: true,
    dryRun: true,
    dueCount: count ?? 0,
    requestId,
  });
}

export async function POST(request: Request) {
  const requestId = randomUUID();
  const auth = authorizeMatureJob(request, requestId);
  if (!auth.ok) return auth.response;

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return json({ ok: false, error: "服务角色客户端未配置", requestId }, 500);
  }

  let limit = 200;
  try {
    const raw = await readBoundedRawBytes(request, 4096);
    if (!raw.ok) return raw.response;
    if (raw.bytes.length > 0) {
      const parsed = JSON.parse(raw.bytes.toString("utf8")) as { limit?: unknown };
      limit = parseLimit(parsed?.limit, 200);
    }
  } catch {
    limit = 200;
  }

  const { data, error } = await service.rpc(
    "mature_due_referral_commissions_batch",
    {
      p_limit: limit,
    }
  );

  if (error) {
    console.error("[InternalReferralMature] batch rpc failed", { message: error.message });
    return json(
      { ok: false, error: "执行返佣到期成熟失败", requestId },
      500
    );
  }

  return json({ ok: true, result: data, requestId });
}
