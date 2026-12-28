import "server-only";

import { createHash } from "crypto";
import { NextResponse } from "next/server";
import { getTrustedClientIp } from "@/lib/security/client-ip";

export type RateLimitPolicyName =
  | "catalog_read"
  | "order_create"
  | "order_create_ip"
  | "order_lookup"
  | "admin_lookup"
  | "auth_resend"
  | "auth_ip_record"
  | "payment_session_create"
  | "payment_session_create_ip"
  | "payment_close"
  | "payment_status_query"
  | "payment_callback"
  | "recharge_create"
  | "recharge_create_ip"
  | "refund_create"
  | "admin_write"
  | "ticket_write"
  | "ticket_message"
  | "ticket_read_sync"
  | "inventory_import"
  | "media_upload"
  | "internal_task"
  | "internal_task_ip"
  | "coupon_validate"
  | "csp_report"
  | "snpay_reconciliation_execute"
  | "snpay_reconciliation_readiness"
  | "eco_internal_callback"
  | "otp_proxy_ip"
  | "email_delivery_worker"
  | "temp_phone_reconcile"
  | "v1_merchant_api"
  | "v1_merchant_catalog_sync"
  | "v1_catalog_read_ip"
  | "v1_order_create_ip"
  | "v1_auth_fail"
  | "admin_mfa_recovery_ip"
  | "admin_mfa_recovery_user"
  | "admin_mfa_codes_generate"
  | "analytics_page_view"
  | "analytics_behavior_event";

type RateLimitPolicy = {
  windowMs: number;
  max: number;
  message: string;
};

type RateLimitEntry = {
  count: number;
  resetAt: number;
};

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfter: number;
  response?: NextResponse;
};

const RATE_LIMIT_POLICIES: Record<RateLimitPolicyName, RateLimitPolicy> = {
  catalog_read: { windowMs: 60_000, max: 120, message: "请求过于频繁，请稍后再试。" },
  order_create: { windowMs: 60_000, max: 8, message: "下单请求过于频繁，请稍后再试。" },
  order_create_ip: { windowMs: 60_000, max: 12, message: "当前网络下单请求过于频繁，请稍后再试。" },
  order_lookup: { windowMs: 300_000, max: 8, message: "订单查询尝试过于频繁，请稍后再试。" },
  admin_lookup: { windowMs: 60_000, max: 120, message: "后台查单请求过于频繁，请稍后再试。" },
  auth_resend: { windowMs: 300_000, max: 3, message: "验证邮件发送过于频繁，请稍后再试。" },
  auth_ip_record: { windowMs: 60_000, max: 30, message: "请求过于频繁，请稍后再试。" },
  payment_session_create: { windowMs: 60_000, max: 10, message: "支付请求过于频繁，请稍后再试。" },
  payment_session_create_ip: { windowMs: 60_000, max: 12, message: "当前网络拉起支付过于频繁，请稍后再试。" },
  payment_close: { windowMs: 300_000, max: 5, message: "关闭支付会话过于频繁，请稍后再试。" },
  payment_status_query: { windowMs: 30_000, max: 30, message: "支付状态查询过于频繁，请稍后再试。" },
  payment_callback: { windowMs: 60_000, max: 120, message: "回调请求过于频繁，请稍后重试。" },
  recharge_create: { windowMs: 60_000, max: 6, message: "充值请求过于频繁，请稍后再试。" },
  recharge_create_ip: { windowMs: 60_000, max: 10, message: "当前网络充值请求过于频繁，请稍后再试。" },
  refund_create: { windowMs: 300_000, max: 5, message: "退款申请过于频繁，请稍后再试。" },
  admin_write: { windowMs: 60_000, max: 30, message: "后台操作过于频繁，请稍后再试。" },
  ticket_write: { windowMs: 300_000, max: 15, message: "新建工单过于频繁，请稍后再试。" },
  ticket_message: { windowMs: 60_000, max: 60, message: "发送消息过于频繁，请稍候片刻再试。" },
  ticket_read_sync: { windowMs: 60_000, max: 120, message: "状态同步过于频繁，请稍候片刻再试。" },
  inventory_import: { windowMs: 300_000, max: 6, message: "库存导入过于频繁，请稍后再试。" },
  media_upload: { windowMs: 300_000, max: 10, message: "媒体上传过于频繁，请稍后再试。" },
  internal_task: { windowMs: 300_000, max: 3, message: "内部任务触发过于频繁，请稍后再试。" },
  internal_task_ip: { windowMs: 300_000, max: 15, message: "内部接口请求过于频繁，请稍后再试。" },
  coupon_validate: { windowMs: 300_000, max: 12, message: "优惠券验证尝试过于频繁，请 5 分钟后再试。" },
  csp_report: { windowMs: 60_000, max: 20, message: "请求过于频繁，请稍后再试。" },
  // Separate authenticated, non-mutating admission from the four-candidate
  // worker budget. Do not weaken other internal jobs' 3-per-5-minute policy.
  snpay_reconciliation_execute: { windowMs: 60_000, max: 4, message: "支付核验触发过于频繁，请稍后再试。" },
  snpay_reconciliation_readiness: { windowMs: 60_000, max: 6, message: "支付就绪检查过于频繁，请稍后再试。" },
  eco_internal_callback: { windowMs: 60_000, max: 600, message: "跨站内部回调请求过于频繁，请稍后再试。" },
  otp_proxy_ip: { windowMs: 60_000, max: 60, message: "请求过于频繁，请稍后再试。" },
  email_delivery_worker: { windowMs: 60_000, max: 6, message: "邮件 Worker 触发过于频繁，请稍后再试。" },
  temp_phone_reconcile: { windowMs: 60_000, max: 4, message: "全球接码巡检触发过于频繁，请稍后再试。" },
  v1_merchant_api: { windowMs: 60_000, max: 60, message: "Merchant API rate limit exceeded (60 requests/min)." },
  v1_merchant_catalog_sync: { windowMs: 60_000, max: 600, message: "Merchant catalog sync rate limit exceeded (600 requests/min)." },
  v1_catalog_read_ip: { windowMs: 60_000, max: 600, message: "Too many catalog sync requests from this IP. Please retry later." },
  v1_order_create_ip: { windowMs: 60_000, max: 120, message: "API 下单请求过于频繁，请稍后再试。" },
  v1_auth_fail: { windowMs: 300_000, max: 15, message: "Too many failed authentication attempts. Please try again later." },
  admin_mfa_recovery_ip: { windowMs: 900_000, max: 10, message: "恢复码验证尝试过于频繁，请 15 分钟后再试。" },
  admin_mfa_recovery_user: { windowMs: 900_000, max: 5, message: "当前管理员账号恢复码尝试次数过多，请 15 分钟后再试。" },
  admin_mfa_codes_generate: { windowMs: 600_000, max: 5, message: "恢复码生成操作过于频繁，请稍后再试。" },
  analytics_page_view: { windowMs: 60_000, max: 60, message: "请求过于频繁，请稍后再试。" },
  analytics_behavior_event: { windowMs: 60_000, max: 20, message: "请求过于频繁，请稍后再试。" },
};

const buckets = new Map<string, RateLimitEntry>();
const MAX_RATE_LIMIT_BUCKETS = 5000;
let lastSweepAt = 0;

export function getRateLimitPolicy(name: RateLimitPolicyName) {
  return RATE_LIMIT_POLICIES[name];
}

export function hashRateLimitValue(value: string) {
  return createHash("sha256").update(value).digest("hex").slice(0, 32);
}

export function getClientIp(request: Request): string {
  return getTrustedClientIp(request) ?? "unknown";
}

export function getRequestSourceKey(request: Request) {
  const ip = getClientIp(request);
  return `src:${hashRateLimitValue(ip)}`;
}

export function getUserRateLimitKey(userId: string, scope = "user") {
  return `${scope}:user:${hashRateLimitValue(userId)}`;
}

export function getAdminRateLimitKey(adminId: string, scope = "admin") {
  return `${scope}:admin:${hashRateLimitValue(adminId)}`;
}

export function getBusinessRateLimitKey(userId: string, businessId: string, scope: string) {
  return `${scope}:business:${hashRateLimitValue(`${userId}:${businessId}`)}`;
}

export function getInternalTaskRateLimitKey(secret: string, task: string) {
  return `internal:${task}:${hashRateLimitValue(secret || "missing")}`;
}

export function checkRateLimit(policyName: RateLimitPolicyName, identityKey: string, now = Date.now()): RateLimitResult {
  sweepExpiredBuckets(now);

  const policy = RATE_LIMIT_POLICIES[policyName];
  const key = `${policyName}:${identityKey}`;
  const current = buckets.get(key);
  const entry =
    current && current.resetAt > now
      ? current
      : {
          count: 0,
          resetAt: now + policy.windowMs,
        };

  entry.count += 1;
  buckets.set(key, entry);

  const remaining = Math.max(0, policy.max - entry.count);
  const retryAfter = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
  if (entry.count <= policy.max) {
    return { allowed: true, limit: policy.max, remaining, resetAt: entry.resetAt, retryAfter };
  }

  const response = NextResponse.json(
    {
      error: policy.message,
      code: "RATE_LIMITED",
      retryAfter,
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(retryAfter),
        "X-RateLimit-Limit": String(policy.max),
        "X-RateLimit-Remaining": "0",
        "X-RateLimit-Reset": String(Math.ceil(entry.resetAt / 1000)),
      },
    }
  );

  return { allowed: false, limit: policy.max, remaining: 0, resetAt: entry.resetAt, retryAfter, response };
}

export function checkRequestSize(request: Request, maxBytes: number) {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(length) && length > maxBytes) {
    return NextResponse.json(
      { error: "请求内容过大，请减少单次提交的数据量。", code: "REQUEST_TOO_LARGE" },
      { status: 413 }
    );
  }
  return null;
}

/**
 * Streaming JSON body reader that counts actual bytes read so Transfer-Encoding: chunked
 * requests without Content-Length cannot bypass size limits.
 */
export async function readBoundedJsonBody<T = Record<string, unknown>>(
  request: Request,
  maxBytes = 64 * 1024
): Promise<{ ok: true; data: T } | { ok: false; response: NextResponse }> {
  const headerSizeError = checkRequestSize(request, maxBytes);
  if (headerSizeError) return { ok: false, response: headerSizeError };

  const reader = request.body?.getReader();
  if (!reader) {
    return {
      ok: false,
      response: NextResponse.json({ error: "请求体不能为空。", code: "INVALID_JSON" }, { status: 400 }),
    };
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        void reader.cancel().catch(() => {});
        return {
          ok: false,
          response: NextResponse.json(
            { error: "请求内容过大，请减少单次提交的数据量。", code: "REQUEST_TOO_LARGE" },
            { status: 413 }
          ),
        };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  try {
    const text = Buffer.concat(chunks).toString("utf8");
    const parsed = JSON.parse(text) as T;
    return { ok: true, data: parsed };
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: "请求 JSON 格式无效。", code: "INVALID_JSON" }, { status: 400 }),
    };
  }
}

/**
 * Streaming text body reader that counts actual bytes read so Transfer-Encoding: chunked
 * requests without Content-Length cannot bypass size limits.
 */
export async function readBoundedTextBody(
  request: Request,
  maxBytes = 32 * 1024
): Promise<{ ok: true; text: string } | { ok: false; response: NextResponse }> {
  const headerSizeError = checkRequestSize(request, maxBytes);
  if (headerSizeError) return { ok: false, response: headerSizeError };

  const reader = request.body?.getReader();
  if (!reader) {
    return { ok: true, text: "" };
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        void reader.cancel().catch(() => {});
        return {
          ok: false,
          response: NextResponse.json(
            { error: "请求内容过大，请减少单次提交的数据量。", code: "REQUEST_TOO_LARGE" },
            { status: 413 }
          ),
        };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return { ok: true, text: Buffer.concat(chunks).toString("utf8") };
}

/**
 * Streaming raw-bytes body reader with strict byte ceiling so Transfer-Encoding: chunked
 * requests cannot bypass Content-Length limits while preserving exact bytes for signature hashing.
 */
export async function readBoundedRawBytes(
  request: Request,
  maxBytes = 32 * 1024
): Promise<{ ok: true; bytes: Buffer } | { ok: false; response: NextResponse }> {
  const headerSizeError = checkRequestSize(request, maxBytes);
  if (headerSizeError) return { ok: false, response: headerSizeError };

  const reader = request.body?.getReader();
  if (!reader) {
    return { ok: true, bytes: Buffer.alloc(0) };
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        void reader.cancel().catch(() => {});
        return {
          ok: false,
          response: NextResponse.json(
            { error: "请求内容过大，请减少单次提交的数据量。", code: "REQUEST_TOO_LARGE" },
            { status: 413 }
          ),
        };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return { ok: true, bytes: Buffer.concat(chunks) };
}

export function enforceAdminWriteGuard(
  request: Request,
  adminId: string,
  scope: string,
  maxBytes = 128 * 1024,
  policy: RateLimitPolicyName = "admin_write"
): NextResponse | null {
  const sizeError = checkRequestSize(request, maxBytes);
  if (sizeError) return sizeError;
  const rate = checkRateLimit(policy, getAdminRateLimitKey(adminId, scope));
  if (!rate.allowed) return rate.response!;
  return null;
}

export function clampPageSize(value: number, max: number, fallback: number) {
  if (!Number.isFinite(value) || value <= 0) return fallback;
  return Math.min(Math.trunc(value), max);
}

function sweepExpiredBuckets(now: number) {
  if (buckets.size < MAX_RATE_LIMIT_BUCKETS && now - lastSweepAt < 60_000) return;
  lastSweepAt = now;
  for (const [key, entry] of Array.from(buckets.entries())) {
    if (entry.resetAt <= now) buckets.delete(key);
  }
  if (buckets.size > MAX_RATE_LIMIT_BUCKETS) {
    const excess = buckets.size - MAX_RATE_LIMIT_BUCKETS;
    let removed = 0;
    for (const key of Array.from(buckets.keys())) {
      buckets.delete(key);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}



