import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

import { processDueEmailDeliveryJobs } from "@/lib/email/jobs";
import {
  checkRateLimit,
  getInternalTaskRateLimitKey,
  hashRateLimitValue,
  readBoundedRawBytes,
} from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

const LOOPBACK_IPS = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1", "localhost"]);

function noStoreJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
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

function getAllowedEmailWorkerIps(): Set<string> {
  const allowed = new Set<string>(LOOPBACK_IPS);
  const extra = String(process.env.EMAIL_WORKER_ALLOWED_IPS ?? "").trim();
  if (extra) {
    for (const part of extra.split(",")) {
      const normalized = normalizeIpToken(part);
      if (normalized) allowed.add(normalized);
    }
  }
  return allowed;
}

/**
 * Loopback source boundary check (same security posture as lib/eco-transfer/internal-source.ts).
 * Rejects any request arriving via Cloudflare or public reverse-proxy forwarded headers.
 */
function assertEmailWorkerLoopbackSource(request: Request):
  | { ok: true; sourceIp: string }
  | { ok: false; response: NextResponse } {
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  const cfRay = request.headers.get("cf-ray")?.trim();
  if (cfIp || cfRay) {
    return {
      ok: false,
      response: noStoreJson({ ok: false, code: "EMAIL_WORKER_SOURCE_FORBIDDEN", error: "禁止公网访问内部邮件任务接口。" }, 403),
    };
  }

  const allowedIps = getAllowedEmailWorkerIps();
  let resolvedSourceIp = "loopback";

  const xff = request.headers.get("x-forwarded-for")?.trim();
  if (xff) {
    const hops = xff
      .split(",")
      .map((item) => normalizeIpToken(item))
      .filter(Boolean);
    if (hops.length === 0 || hops.some((ip) => !allowedIps.has(ip))) {
      return {
        ok: false,
        response: noStoreJson({ ok: false, code: "EMAIL_WORKER_SOURCE_FORBIDDEN", error: "来源地址不在允许的回环白名单中。" }, 403),
      };
    }
    resolvedSourceIp = hops[0];
  }

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) {
    const normalizedRealIp = normalizeIpToken(realIp);
    if (!allowedIps.has(normalizedRealIp)) {
      return {
        ok: false,
        response: noStoreJson({ ok: false, code: "EMAIL_WORKER_SOURCE_FORBIDDEN", error: "来源地址不在允许的回环白名单中。" }, 403),
      };
    }
    if (resolvedSourceIp === "loopback") {
      resolvedSourceIp = normalizedRealIp;
    }
  }

  return { ok: true, sourceIp: resolvedSourceIp };
}

function secureEqual(left: string, right: string) {
  const leftHash = createHash("sha256").update(left).digest();
  const rightHash = createHash("sha256").update(right).digest();
  return timingSafeEqual(leftHash, rightHash);
}

export async function POST(request: NextRequest) {
  const sourceCheck = assertEmailWorkerLoopbackSource(request);
  if (!sourceCheck.ok) return sourceCheck.response;

  const ipLimit = checkRateLimit(
    "internal_task_ip",
    `internal:email_process:${hashRateLimitValue(sourceCheck.sourceIp)}`,
  );
  if (!ipLimit.allowed) return ipLimit.response!;

  const configuredSecret = process.env.EMAIL_WORKER_SECRET?.trim();
  const headerWorkerSecret = request.headers.get("x-email-worker-secret")?.trim() ?? "";
  const bearerSecret = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "";
  const suppliedSecret = headerWorkerSecret || bearerSecret;
  if (!configuredSecret) return noStoreJson({ error: "邮件 Worker 尚未配置。" }, 503);
  if (!suppliedSecret || !secureEqual(suppliedSecret, configuredSecret)) {
    return noStoreJson({ error: "无权执行邮件任务。" }, 401);
  }

  const taskLimit = checkRateLimit(
    "email_delivery_worker",
    getInternalTaskRateLimitKey(configuredSecret, "email_process"),
  );
  if (!taskLimit.allowed) return taskLimit.response!;

  let body: { limit?: unknown } = {};
  const rawRead = await readBoundedRawBytes(request, 8 * 1024);
  if (!rawRead.ok) return rawRead.response;
  if (rawRead.bytes.length > 0) {
    try {
      const parsed = JSON.parse(rawRead.bytes.toString("utf8"));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return noStoreJson({ error: "请求体格式无效。", code: "INVALID_JSON" }, 400);
      }
      body = parsed as { limit?: unknown };
    } catch {
      return noStoreJson({ error: "请求 JSON 格式无效。", code: "INVALID_JSON" }, 400);
    }
  }

  const limit = Math.min(25, Math.max(1, Number(body.limit ?? 20) || 20));
  const result = await processDueEmailDeliveryJobs(limit, "internal_worker");
  if (!result.ok) return noStoreJson({ error: result.error }, 503);
  return noStoreJson(result.summary, 200);
}
