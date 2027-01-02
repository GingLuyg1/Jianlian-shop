import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { ipMatchesWhitelist } from "@/lib/auth/agent-v1-auth";
import { getTrustedClientIp } from "@/lib/security/client-ip";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import type { AgentPricingConfig } from "@/lib/v1/agent-pricing.mjs";
import { loadApprovedAgentRowWithPricing } from "@/lib/v1/agent-pricing-db";

export const ACG_MAX_BODY_BYTES = 64 * 1024;
const DUMMY_SECRET_HASH = createHash("sha256")
  .update("jianlian_acg_shared_dummy_constant_time_secret")
  .digest("hex");

export type AcgParamValue = string | Record<string, string>;
export type AcgParams = Record<string, AcgParamValue>;

export type AcgAuthResult =
  | {
      ok: true;
      userId: string;
      email: string | null;
      appId: string;
      balance: number;
      pricingConfig: AgentPricingConfig;
      params: AcgParams;
      service: NonNullable<ReturnType<typeof getSupabaseServiceRoleClient>>;
    }
  | {
      ok: false;
      response: NextResponse;
    };

/**
 * ACG-Faka clients (Guzzle in Bind/Shared.php) treat non-2xx HTTP statuses as
 * network/WAF errors ("连接失败, 疑似被对方防火墙拦截"). Protocol-level errors
 * must therefore return HTTP 200 with `{ code != 200, msg }`.
 */
export function acgJsonSuccess(data: unknown = [], msg = "success"): NextResponse {
  return NextResponse.json(
    { code: 200, msg, data },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    }
  );
}

export function acgJsonError(msg: string, code = 0): NextResponse {
  return NextResponse.json(
    { code, msg, data: null },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    }
  );
}

function safeSha256Equals(rawSecret: string, expectedHexHash: string): boolean {
  const actualHex = createHash("sha256").update(rawSecret, "utf8").digest("hex");
  const a = Buffer.from(actualHex, "utf8");
  const b = Buffer.from(String(expectedHexHash ?? "").trim().toLowerCase(), "utf8");
  if (a.length !== b.length || a.length === 0) return false;
  return timingSafeEqual(a, b);
}

function safeMd5Equals(provided: string, expected: string): boolean {
  const a = Buffer.from(provided.trim().toLowerCase(), "utf8");
  const b = Buffer.from(expected.trim().toLowerCase(), "utf8");
  if (a.length !== 32 || b.length !== 32) return false;
  return timingSafeEqual(a, b);
}

function phpDecodeFormComponent(raw: string): string {
  try {
    return decodeURIComponent(raw.replace(/\+/g, "%20"));
  } catch {
    return raw.replace(/\+/g, " ");
  }
}

/**
 * Parses `application/x-www-form-urlencoded` (including PHP nested `sku[k]=v`)
 * or `application/json` payloads with strict 64KB body size limit.
 */
export async function parseAcgRequestParams(request: NextRequest): Promise<{
  ok: true;
  params: AcgParams;
} | {
  ok: false;
  msg: string;
}> {
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > ACG_MAX_BODY_BYTES) {
    return { ok: false, msg: "请求体过大" };
  }

  let rawText = "";
  try {
    const buf = await request.arrayBuffer();
    if (buf.byteLength > ACG_MAX_BODY_BYTES) {
      return { ok: false, msg: "请求体过大" };
    }
    rawText = Buffer.from(buf).toString("utf8");
  } catch {
    return { ok: false, msg: "请求体读取失败" };
  }

  const trimmed = rawText.trim();
  const params: AcgParams = {};
  if (!trimmed) {
    return { ok: true, params };
  }

  const contentType = (request.headers.get("content-type") ?? "").toLowerCase();
  if (contentType.includes("application/json") || (trimmed.startsWith("{") && trimmed.endsWith("}"))) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { ok: false, msg: "请求参数格式不正确" };
      }
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (!k || k === "__proto__" || k === "constructor" || k === "prototype") continue;
        if (v === null || v === undefined) continue;
        if (typeof v === "object" && !Array.isArray(v)) {
          const nested: Record<string, string> = {};
          for (const [nk, nv] of Object.entries(v as Record<string, unknown>)) {
            if (!nk || nk === "__proto__" || nk === "constructor" || nk === "prototype") continue;
            if (typeof nv === "string" || typeof nv === "number" || typeof nv === "boolean") {
              nested[nk] = String(nv);
            }
          }
          params[k] = nested;
        } else if (Array.isArray(v)) {
          const nested: Record<string, string> = {};
          v.forEach((item, idx) => {
            if (typeof item === "string" || typeof item === "number" || typeof item === "boolean") {
              nested[String(idx)] = String(item);
            }
          });
          params[k] = nested;
        } else if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
          params[k] = String(v);
        }
      }
      return { ok: true, params };
    } catch {
      return { ok: false, msg: "JSON 请求体解析失败" };
    }
  }

  for (const pair of rawText.split("&")) {
    if (!pair) continue;
    const eqIdx = pair.indexOf("=");
    const rawKey = eqIdx === -1 ? pair : pair.slice(0, eqIdx);
    const rawVal = eqIdx === -1 ? "" : pair.slice(eqIdx + 1);
    const key = phpDecodeFormComponent(rawKey);
    const val = phpDecodeFormComponent(rawVal);
    if (!key) continue;

    // Support PHP bracket notation: e.g. sku[color]=red
    const bracketMatch = /^([^[\]]+)\[([^[\]]*)\]$/.exec(key);
    if (bracketMatch) {
      const parent = bracketMatch[1];
      const child = bracketMatch[2];
      if (parent === "__proto__" || parent === "constructor" || parent === "prototype") continue;
      if (child === "__proto__" || child === "constructor" || child === "prototype") continue;
      const existing = params[parent];
      const target: Record<string, string> =
        existing && typeof existing === "object" ? existing : {};
      const nestedKey = child || String(Object.keys(target).length);
      target[nestedKey] = val;
      params[parent] = target;
      continue;
    }

    if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
    params[key] = val;
  }

  return { ok: true, params };
}

export function getScalarParam(params: AcgParams, key: string): string {
  const val = params[key];
  if (typeof val === "string") return val;
  return "";
}

export function getObjectParam(params: AcgParams, key: string): Record<string, string> {
  const val = params[key];
  if (val && typeof val === "object" && !Array.isArray(val)) return val;
  return {};
}

/**
 * Computes ACG-Faka signature matching `App\Util\Str::generateSignature`:
 *   unset($data['sign']);
 *   ksort($data);
 *   foreach ($data as $k => $v) if ($v === '') unset($data[$k]);
 *   return md5(urldecode(http_build_query($data) . "&key=" . $appKey));
 */
export function generateAcgFakaSignature(data: AcgParams, appKey: string): string {
  const entries = Object.entries(data)
    .filter(([k, v]) => {
      if (k === "sign") return false;
      if (typeof v === "string") return v !== "";
      if (v && typeof v === "object") return Object.keys(v).length > 0;
      return false;
    })
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  const segments: string[] = [];
  for (const [k, v] of entries) {
    if (typeof v === "string") {
      segments.push(`${k}=${v}`);
    } else if (v && typeof v === "object") {
      for (const [nk, nv] of Object.entries(v)) {
        if (nv === "") continue;
        segments.push(`${k}[${nk}]=${nv}`);
      }
    }
  }

  const signBase = `${segments.join("&")}&key=${String(appKey)}`;
  return createHash("md5").update(signBase, "utf8").digest("hex");
}

/**
 * Authenticates an ACG-Faka V3.1.2 `/shared/*` request against existing
 * `agent_applications`, `agent_ip_whitelists`, and `profiles`.
 * Zero DB migrations required; strictly fail-closed on secret, sign, IP, and account state.
 */
export async function authenticateAcgFakaRequest(
  request: NextRequest,
  options?: { rateLimitPolicy?: "v1_merchant_api" | "v1_merchant_catalog_sync" }
): Promise<AcgAuthResult> {
  const parsed = await parseAcgRequestParams(request);
  if (!parsed.ok) {
    return { ok: false, response: acgJsonError(parsed.msg, 400) };
  }

  const { params } = parsed;
  const appId = getScalarParam(params, "app_id").trim();
  const appKey = getScalarParam(params, "app_key").trim();
  const sign = getScalarParam(params, "sign").trim();

  if (!appId || !appKey || !sign) {
    return {
      ok: false,
      response: acgJsonError("缺少必要鉴权参数（app_id / app_key / sign）", 401),
    };
  }

  const sourceKey = getRequestSourceKey(request);
  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return { ok: false, response: acgJsonError("商户对接鉴权服务暂不可用", 503) };
  }

  const {
    row: appRow,
    pricingConfig,
    error: appErr,
  } = await loadApprovedAgentRowWithPricing(
    service,
    appId,
    "id,user_id,email,app_id,app_secret_hash,status"
  );

  const hasValidRow = !appErr && Boolean(appRow?.user_id) && Boolean(appRow?.app_secret_hash);
  const secretMatched = hasValidRow
    ? safeSha256Equals(appKey, String(appRow!.app_secret_hash))
    : (safeSha256Equals(appKey, DUMMY_SECRET_HASH), false);

  if (!hasValidRow || !secretMatched) {
    const failLimit = checkRateLimit("v1_auth_fail", `v1_auth_fail:${sourceKey}`);
    if (!failLimit.allowed) {
      return { ok: false, response: acgJsonError("鉴权失败次数过多，请稍后重试", 429) };
    }
    return { ok: false, response: acgJsonError("商户ID或密钥错误", 401) };
  }

  // Verify MD5 signature using the authenticated app_key (constant-time)
  const expectedSign = generateAcgFakaSignature(params, appKey);
  if (!safeMd5Equals(sign, expectedSign)) {
    const failLimit = checkRateLimit("v1_auth_fail", `v1_auth_fail:${sourceKey}`);
    if (!failLimit.allowed) {
      return { ok: false, response: acgJsonError("鉴权失败次数过多，请稍后重试", 429) };
    }
    return { ok: false, response: acgJsonError("密钥签名校验失败", 401) };
  }

  // Per-merchant rate limit (60 req/min default; 600 req/min for read-only catalog/order sync)
  const rateLimitPolicy = options?.rateLimitPolicy ?? "v1_merchant_api";
  const isSyncPolicy = rateLimitPolicy === "v1_merchant_catalog_sync";
  const merchantLimitKey = isSyncPolicy
    ? `v1_merchant_sync:${String(appRow!.app_id)}`
    : `v1_merchant:${String(appRow!.app_id)}`;
  const merchantLimit = checkRateLimit(rateLimitPolicy, merchantLimitKey);
  if (!merchantLimit.allowed) {
    const limitLabel = isSyncPolicy ? "600" : "60";
    return {
      ok: false,
      response: acgJsonError(`请求过于频繁（单商户限流 ${limitLabel} 次/分钟），请稍后重试`, 429),
    };
  }

  // Strict fail-closed IP whitelist enforcement
  const safeAppId = String(appRow!.app_id ?? "").replace(/[^a-zA-Z0-9_-]/g, "");
  const wlFilter = safeAppId
    ? `application_id.eq.${appRow!.id},app_id.eq.${safeAppId}`
    : `application_id.eq.${appRow!.id}`;
  const { data: wlRows, error: wlErr } = await service
    .from("agent_ip_whitelists")
    .select("ip,status")
    .or(wlFilter);

  if (wlErr) {
    return { ok: false, response: acgJsonError("商户 IP 白名单校验暂不可用", 503) };
  }

  const activeIps = ((wlRows ?? []) as Array<{ ip?: string; status?: string }>)
    .filter((r) => !r.status || r.status === "active")
    .map((r) => String(r.ip ?? "").trim())
    .filter(Boolean);

  if (activeIps.length === 0) {
    return { ok: false, response: acgJsonError("商户尚未配置有效的来源 IP 白名单", 403) };
  }

  const clientIp = getTrustedClientIp(request) ?? "";
  if (!ipMatchesWhitelist(clientIp, activeIps)) {
    return { ok: false, response: acgJsonError("请求来源 IP 不在商户白名单中", 403) };
  }

  // Account status & live balance
  const { data: profile, error: profileErr } = await service
    .from("profiles")
    .select("email,balance,account_status,risk_status")
    .eq("id", appRow!.user_id)
    .maybeSingle();

  if (profileErr) {
    return { ok: false, response: acgJsonError("商户账户状态校验暂不可用", 503) };
  }
  if (!profile) {
    return { ok: false, response: acgJsonError("商户关联账户不存在", 403) };
  }

  const accountStatus = String(profile.account_status ?? "").toLowerCase();
  const riskStatus = String(profile.risk_status ?? "").toLowerCase();
  if (accountStatus !== "active" || riskStatus === "blocked") {
    return { ok: false, response: acgJsonError("商户账户当前受限或已停用", 403) };
  }

  const rawBalance = Number(profile.balance ?? 0);
  const balance = Number.isFinite(rawBalance) ? Number(rawBalance.toFixed(2)) : 0;

  return {
    ok: true,
    userId: String(appRow!.user_id),
    email: typeof profile.email === "string" ? profile.email : (typeof appRow!.email === "string" ? appRow!.email : null),
    appId: String(appRow!.app_id),
    balance,
    pricingConfig,
    params,
    service,
  };
}
