import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { retryPendingEcoTransfersBatch } from "@/lib/eco-transfer/service";
import { verifyInternalSecret } from "@/lib/security/internal-secret";
import {
  checkRateLimit,
  getInternalTaskRateLimitKey,
  getRequestSourceKey,
  readBoundedRawBytes,
} from "@/lib/security/rate-limit";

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
    process.env.ECO_TRANSFER_RETRY_SECRET,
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

function authorizeRetryPendingJob(request: Request, requestId: string) {
  const preAuthLimit = checkRateLimit(
    "internal_task_ip",
    `internal:eco_transfer_retry_pending:${getRequestSourceKey(request)}`,
  );
  if (!preAuthLimit.allowed) {
    return { ok: false as const, response: preAuthLimit.response! };
  }

  const expectedSecrets = getExpectedSecrets();
  if (expectedSecrets.length === 0) {
    return {
      ok: false as const,
      response: json(
        { ok: false, code: "INTERNAL_SECRET_NOT_CONFIGURED", error: "跨站孤儿单补推任务密钥未配置", requestId },
        503,
      ),
    };
  }

  const provided = extractProvidedSecret(request);
  const matched = expectedSecrets.find((expected) => verifyInternalSecret(provided, expected));
  if (!matched) {
    return {
      ok: false as const,
      response: json(
        { ok: false, code: "INTERNAL_UNAUTHORIZED", error: "无权执行跨站孤儿单补推任务", requestId },
        401,
      ),
    };
  }

  const taskLimit = checkRateLimit(
    "internal_task",
    getInternalTaskRateLimitKey(matched, "eco_transfer_retry_pending"),
  );
  if (!taskLimit.allowed) {
    return { ok: false as const, response: taskLimit.response! };
  }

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
    return json(
      { ok: false, code: "METHOD_NOT_ALLOWED", error: "执行补推必须使用 POST（GET 仅支持 dry_run=1）", requestId },
      405,
    );
  }

  const auth = authorizeRetryPendingJob(request, requestId);
  if (!auth.ok) return auth.response;

  try {
    const result = await retryPendingEcoTransfersBatch({
      limit: parseLimit(url.searchParams.get("limit"), 20),
      dryRun: true,
    });
    return json({ ...result, requestId });
  } catch (error) {
    console.error("[EcoTransferRetryPending] dry-run failed", {
      requestId,
      message: error instanceof Error ? error.message : String(error),
    });
    return json({ ok: false, code: "ECO_TRANSFER_RETRY_FAILED", error: "扫描未送达跨站划转单失败", requestId }, 503);
  }
}

export async function POST(request: Request) {
  const requestId = randomUUID();
  const auth = authorizeRetryPendingJob(request, requestId);
  if (!auth.ok) return auth.response;

  let payload: Record<string, unknown> = {};
  const rawRead = await readBoundedRawBytes(request, 8 * 1024);
  if (!rawRead.ok) return rawRead.response;
  if (rawRead.bytes.length > 0) {
    try {
      const parsed = JSON.parse(rawRead.bytes.toString("utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        payload = parsed as Record<string, unknown>;
      }
    } catch {
      return json({ ok: false, code: "INVALID_JSON", error: "请求 JSON 格式无效。", requestId }, 400);
    }
  }

  try {
    const result = await retryPendingEcoTransfersBatch({
      limit: parseLimit(payload.limit, 20),
      dryRun: parseDryRun(payload.dry_run),
    });
    return json({ ...result, requestId });
  } catch (error) {
    console.error("[EcoTransferRetryPending] execution failed", {
      requestId,
      message: error instanceof Error ? error.message : String(error),
    });
    return json({ ok: false, code: "ECO_TRANSFER_RETRY_FAILED", error: "跨站孤儿单补推执行失败", requestId }, 503);
  }
}
