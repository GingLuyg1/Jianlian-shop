import "server-only";

import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { ipMatchesWhitelist } from "@/lib/auth/agent-v1-auth";
import { signDujiaoNextRequest } from "@/lib/providers/xingxuan/signing.mjs";
import { getTrustedClientIp } from "@/lib/security/client-ip";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { loadAgentHmacSecret } from "@/lib/v1/agent-credentials-store";
import type { AgentPricingConfig } from "@/lib/v1/agent-pricing.mjs";
import { loadApprovedAgentRowWithPricing } from "@/lib/v1/agent-pricing-db";
import { timingSafeEqual } from "node:crypto";

export const DUJIAO_MAX_BODY_BYTES = 64 * 1024;
export const DUJIAO_MAX_TIMESTAMP_SKEW_SECONDS = 300;

export type DujiaoUpstreamAuthResult =
  | {
      ok: true;
      applicationId: string;
      userId: string;
      email: string | null;
      appId: string;
      balance: number;
      pricingConfig: AgentPricingConfig;
      rawBody: string;
      service: NonNullable<ReturnType<typeof getSupabaseServiceRoleClient>>;
    }
  | {
      ok: false;
      response: NextResponse;
    };

export function dujiaoJsonError(status: number, errorCode: string, message: string): NextResponse {
  return NextResponse.json(
    {
      ok: false,
      error_code: errorCode,
      message,
    },
    {
      status,
      headers: { "Cache-Control": "no-store" },
    }
  );
}

function safeHexEquals(provided: string, expected: string): boolean {
  const a = Buffer.from(provided.trim().toLowerCase(), "utf8");
  const b = Buffer.from(expected.trim().toLowerCase(), "utf8");
  if (a.length !== 64 || b.length !== 64) return false;
  return timingSafeEqual(a, b);
}

export async function authenticateDujiaoUpstreamRequest(
  request: NextRequest,
  method: "GET" | "POST",
  options?: { rateLimitPolicy?: "v1_merchant_api" | "v1_merchant_catalog_sync" }
): Promise<DujiaoUpstreamAuthResult> {
  const sourceKey = getRequestSourceKey(request);
  const apiKey = (request.headers.get("dujiao-next-api-key") ?? "").trim();
  const timestamp = (request.headers.get("dujiao-next-timestamp") ?? "").trim();
  const signature = (request.headers.get("dujiao-next-signature") ?? "").trim();

  if (!apiKey || !timestamp || !signature) {
    return {
      ok: false,
      response: dujiaoJsonError(
        401,
        "missing_auth_headers",
        "缺少 Dujiao-Next-Api-Key / Dujiao-Next-Timestamp / Dujiao-Next-Signature 请求头"
      ),
    };
  }

  const tsNum = Number(timestamp);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(tsNum) || Math.abs(nowSec - tsNum) > DUJIAO_MAX_TIMESTAMP_SKEW_SECONDS) {
    return {
      ok: false,
      response: dujiaoJsonError(401, "timestamp_out_of_window", "时间戳无效或超出 ±300 秒允许窗口"),
    };
  }

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > DUJIAO_MAX_BODY_BYTES) {
    return {
      ok: false,
      response: dujiaoJsonError(413, "payload_too_large", "请求体过大（上限 64KB）"),
    };
  }

  let rawBody = "";
  if (method === "POST") {
    try {
      const buf = await request.arrayBuffer();
      if (buf.byteLength > DUJIAO_MAX_BODY_BYTES) {
        return {
          ok: false,
          response: dujiaoJsonError(413, "payload_too_large", "请求体过大（上限 64KB）"),
        };
      }
      rawBody = Buffer.from(buf).toString("utf8");
    } catch {
      return {
        ok: false,
        response: dujiaoJsonError(400, "invalid_body", "请求体读取失败"),
      };
    }
  }

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return {
      ok: false,
      response: dujiaoJsonError(503, "service_unavailable", "商户鉴权服务暂不可用"),
    };
  }

  const {
    row: appRow,
    pricingConfig,
    error: appErr,
  } = await loadApprovedAgentRowWithPricing(
    service,
    apiKey,
    "id,user_id,email,app_id,status"
  );

  if (appErr || !appRow?.id || !appRow?.user_id) {
    const failLimit = checkRateLimit("v1_auth_fail", `v1_auth_fail:${sourceKey}`);
    if (!failLimit.allowed) {
      return {
        ok: false,
        response: dujiaoJsonError(429, "too_many_failures", "鉴权失败次数过多，请稍后重试"),
      };
    }
    return {
      ok: false,
      response: dujiaoJsonError(401, "invalid_credentials", "商户 API Key 无效或未开通"),
    };
  }

  const hmacRes = await loadAgentHmacSecret(service, String(appRow.id));
  if (!hmacRes.ok) {
    if (hmacRes.code === "SCHEMA_MISSING") {
      return {
        ok: false,
        response: dujiaoJsonError(503, "upstream_schema_unavailable", "独角兽上游凭证表尚未初始化，请联系管理员"),
      };
    }
    return {
      ok: false,
      response: dujiaoJsonError(
        403,
        "hmac_secret_not_synced",
        "当前商户尚未同步 HMAC 签名密钥，请登录 /account/api 重置一次 API 密钥后即可启用独角兽直连"
      ),
    };
  }

  const pathOnly = request.nextUrl.pathname || "/";
  const { signature: expectedSig } = signDujiaoNextRequest({
    method,
    path: pathOnly,
    timestamp,
    rawBody,
    apiSecret: hmacRes.secret,
  });

  if (!safeHexEquals(signature, expectedSig)) {
    const failLimit = checkRateLimit("v1_auth_fail", `v1_auth_fail:${sourceKey}`);
    if (!failLimit.allowed) {
      return {
        ok: false,
        response: dujiaoJsonError(429, "too_many_failures", "鉴权失败次数过多，请稍后重试"),
      };
    }
    return {
      ok: false,
      response: dujiaoJsonError(401, "signature_mismatch", "HMAC-SHA256 签名校验失败"),
    };
  }

  const rateLimitPolicy = options?.rateLimitPolicy ?? "v1_merchant_api";
  const isSyncPolicy = rateLimitPolicy === "v1_merchant_catalog_sync";
  const merchantLimitKey = isSyncPolicy
    ? `v1_merchant_sync:${String(appRow.app_id)}`
    : `v1_merchant:${String(appRow.app_id)}`;
  const merchantLimit = checkRateLimit(rateLimitPolicy, merchantLimitKey);
  if (!merchantLimit.allowed) {
    const limitLabel = isSyncPolicy ? "600" : "60";
    return {
      ok: false,
      response: dujiaoJsonError(429, "rate_limited", `请求过于频繁（单商户限流 ${limitLabel} 次/分钟）`),
    };
  }

  const safeAppId = String(appRow.app_id ?? "").replace(/[^a-zA-Z0-9_-]/g, "");
  const wlFilter = safeAppId
    ? `application_id.eq.${appRow.id},app_id.eq.${safeAppId}`
    : `application_id.eq.${appRow.id}`;
  const { data: wlRows, error: wlErr } = await service
    .from("agent_ip_whitelists")
    .select("ip,status")
    .or(wlFilter);

  if (wlErr) {
    return {
      ok: false,
      response: dujiaoJsonError(503, "whitelist_unavailable", "商户 IP 白名单校验暂不可用"),
    };
  }

  const activeIps = ((wlRows ?? []) as Array<{ ip?: string; status?: string }>)
    .filter((r) => !r.status || r.status === "active")
    .map((r) => String(r.ip ?? "").trim())
    .filter(Boolean);

  if (activeIps.length === 0) {
    return {
      ok: false,
      response: dujiaoJsonError(403, "ip_whitelist_required", "商户尚未配置有效的来源 IP 白名单"),
    };
  }

  const clientIp = getTrustedClientIp(request) ?? "";
  if (!ipMatchesWhitelist(clientIp, activeIps)) {
    return {
      ok: false,
      response: dujiaoJsonError(403, "ip_not_whitelisted", "请求来源 IP 不在商户白名单中"),
    };
  }

  const { data: profile, error: profileErr } = await service
    .from("profiles")
    .select("email,balance,account_status,risk_status")
    .eq("id", appRow.user_id)
    .maybeSingle();

  if (profileErr) {
    return {
      ok: false,
      response: dujiaoJsonError(503, "account_check_unavailable", "商户账户状态校验暂不可用"),
    };
  }
  if (!profile) {
    return {
      ok: false,
      response: dujiaoJsonError(403, "account_not_found", "商户关联账户不存在"),
    };
  }

  const accountStatus = String(profile.account_status ?? "").toLowerCase();
  const riskStatus = String(profile.risk_status ?? "").toLowerCase();
  if (accountStatus !== "active" || riskStatus === "blocked") {
    return {
      ok: false,
      response: dujiaoJsonError(403, "account_restricted", "商户账户当前受限或已停用"),
    };
  }

  const rawBalance = Number(profile.balance ?? 0);
  const balance = Number.isFinite(rawBalance) ? Number(rawBalance.toFixed(2)) : 0;

  return {
    ok: true,
    applicationId: String(appRow.id),
    userId: String(appRow.user_id),
    email:
      typeof profile.email === "string"
        ? profile.email
        : typeof appRow.email === "string"
          ? appRow.email
          : null,
    appId: String(appRow.app_id),
    balance,
    pricingConfig,
    rawBody,
    service,
  };
}
