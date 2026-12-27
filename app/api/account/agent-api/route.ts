import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";

import { isValidMerchantIpOrCidr } from "@/lib/auth/agent-v1-auth";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { invalidateServerCache } from "@/lib/cache/server-memory-cache";
import { assertUserBusinessAllowed, isAccountRestrictionError } from "@/lib/users/account-guard";
import { checkRateLimit, readBoundedJsonBody } from "@/lib/security/rate-limit";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { syncAgentHmacSecret } from "@/lib/v1/agent-credentials-store";

export const dynamic = "force-dynamic";

const SAFE_FILTER_TOKEN_REGEX = /^[a-zA-Z0-9_-]{1,80}$/;
const MAX_POST_BODY_BYTES = 16 * 1024;

function isMissingAgentTableError(error: { code?: string; message?: string } | null | undefined) {
  if (!error) return false;
  const code = String(error.code ?? "").toUpperCase();
  if (code === "42P01" || code === "PGRST205") return true;
  return /agent_applications|agent_ip_whitelists|schema cache/i.test(String(error.message ?? ""));
}

function generateMerchantAppSecret() {
  const raw = `jl_live_${randomBytes(24).toString("hex")}`;
  const hash = createHash("sha256").update(raw).digest("hex");
  const prefix = `${raw.slice(0, 14)}****${raw.slice(-4)}`;
  return { raw, hash, prefix };
}

async function getAuthenticatedUser() {
  const supabase = await getSupabaseServerClient();
  if (!supabase) return { ok: false as const, status: 503, error: "认证服务未配置" };
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user || !user.email) {
    return { ok: false as const, status: 401, error: "请先登录账户" };
  }
  if (isGuestAuthUser(user)) {
    return { ok: false as const, status: 403, error: "游客账号不支持 API 商户管理，请先登录正式账号" };
  }
  return { ok: true as const, user };
}

export async function GET() {
  const auth = await getAuthenticatedUser();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status, headers: { "Cache-Control": "no-store" } });
  }

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return NextResponse.json({ error: "服务端数据库访问未配置" }, { status: 503 });
  }

  const userId = auth.user.id;
  const email = auth.user.email!.trim();

  const { data: appRows, error: appErr } = await service
    .from("agent_applications")
    .select("id,user_id,email,merchant_name,business_scenario,server_ips,contact,status,app_id,app_secret_prefix,reviewed_at,created_at,updated_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(5);

  if (appErr) {
    if (isMissingAgentTableError(appErr)) {
      return NextResponse.json(
        {
          status: "unapplied",
          wasRevoked: false,
          application: null,
          whitelistIps: [],
          whitelistState: "unconfigured",
          schemaReady: false,
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json({ error: "API 商户状态读取失败" }, { status: 500 });
  }

  const rows = (appRows ?? []) as Array<Record<string, unknown>>;
  const latest = rows[0] ?? null;

  if (!latest) {
    return NextResponse.json(
      {
        status: "unapplied",
        wasRevoked: false,
        application: null,
        whitelistIps: [],
        whitelistState: "unconfigured",
        schemaReady: true,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const rawStatus = String(latest.status ?? "unapplied").toLowerCase();
  const normalizedStatus =
    rawStatus === "approved"
      ? "approved"
      : rawStatus === "pending"
        ? "pending"
        : "unapplied";
  const wasRevoked = rawStatus === "revoked";
  const wasRejected = rawStatus === "rejected";

  let whitelistIps: string[] = [];
  let whitelistState: "enforced" | "unconfigured" | "all_disabled" = "unconfigured";
  if (normalizedStatus === "approved") {
    const appId = latest.app_id ? String(latest.app_id) : "";
    const wlQuery = service
      .from("agent_ip_whitelists")
      .select("ip,status")
      .order("created_at", { ascending: false })
      .limit(100);

    const safeAppId = SAFE_FILTER_TOKEN_REGEX.test(appId) ? appId : "";
    const { data: wlRows, error: wlErr } = safeAppId
      ? await wlQuery.or(`application_id.eq.${String(latest.id)},app_id.eq.${safeAppId}`)
      : await wlQuery.eq("application_id", String(latest.id));

    if (!wlErr && Array.isArray(wlRows)) {
      const typedRows = wlRows as Array<{ ip?: unknown; status?: unknown }>;
      const activeList = typedRows
        .filter((row) => !row.status || String(row.status) === "active")
        .map((row) => String(row.ip ?? "").trim())
        .filter(Boolean);
      whitelistIps = Array.from(new Set(activeList));
      if (whitelistIps.length > 0) {
        whitelistState = "enforced";
      } else if (typedRows.length > 0) {
        whitelistState = "all_disabled";
      } else {
        whitelistState = "unconfigured";
      }
    }
  }

  return NextResponse.json(
    {
      schemaReady: true,
      status: normalizedStatus,
      wasRevoked,
      wasRejected,
      application: {
        id: String(latest.id),
        email: String(latest.email ?? email),
        merchantName: String(latest.merchant_name ?? ""),
        businessScenario: String(latest.business_scenario ?? ""),
        serverIps: Array.isArray(latest.server_ips) ? latest.server_ips.map((ip) => String(ip)).filter(Boolean) : [],
        contact: String(latest.contact ?? ""),
        status: rawStatus,
        appId: latest.app_id ? String(latest.app_id) : "",
        appSecretPrefix: latest.app_secret_prefix ? String(latest.app_secret_prefix) : "",
        appliedAt: latest.created_at ? String(latest.created_at) : null,
        reviewedAt: latest.reviewed_at ? String(latest.reviewed_at) : null,
      },
      whitelistIps,
      whitelistState,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: Request) {
  const auth = await getAuthenticatedUser();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status, headers: { "Cache-Control": "no-store" } });
  }

  const limit = checkRateLimit("ticket_write", `account_agent_api:${auth.user.id}`);
  if (!limit.allowed) return limit.response!;

  const parsedBody = await readBoundedJsonBody<Record<string, unknown>>(request, MAX_POST_BODY_BYTES);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.data;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "请求参数格式无效" }, { status: 400 });
  }

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return NextResponse.json({ error: "服务端数据库写入未配置" }, { status: 503 });
  }

  try {
    await assertUserBusinessAllowed(service, auth.user.id, "create_order");
  } catch (guardErr) {
    if (isAccountRestrictionError(guardErr)) {
      return NextResponse.json({ error: guardErr.message, code: guardErr.code }, { status: guardErr.status });
    }
    return NextResponse.json({ error: "账户状态校验失败，请稍后重试" }, { status: 500 });
  }

  const action = String(body?.action ?? "apply").trim();
  const userId = auth.user.id;
  const email = auth.user.email!.trim();

  if (action === "reset_secret") {
    const { data: approvedApp, error: findErr } = await service
      .from("agent_applications")
      .select("id,app_id,status")
      .eq("user_id", userId)
      .eq("status", "approved")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (findErr) {
      return NextResponse.json({ error: "读取商户信息失败" }, { status: 500 });
    }
    if (!approvedApp) {
      return NextResponse.json({ error: "当前账户尚未开通 API 商户权限" }, { status: 403 });
    }

    const fresh = generateMerchantAppSecret();
    const { error: updErr } = await service
      .from("agent_applications")
      .update({
        app_secret_hash: fresh.hash,
        app_secret_prefix: fresh.prefix,
        updated_at: new Date().toISOString(),
      })
      .eq("id", approvedApp.id);

    if (updErr) {
      return NextResponse.json({ error: "商户密钥重置失败，请稍后重试" }, { status: 500 });
    }

    const hmacSync = await syncAgentHmacSecret(service, {
      applicationId: String(approvedApp.id),
      userId,
      appId: String(approvedApp.app_id ?? ""),
      rawSecret: fresh.raw,
    });

    return NextResponse.json(
      {
        ok: true,
        appId: String(approvedApp.app_id ?? ""),
        issuedSecret: fresh.raw,
        appSecretPrefix: fresh.prefix,
        hmacSynced: hmacSync.ok,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  // Default action: submit API merchant application
  const merchantName = String(body?.merchantName ?? "").trim().slice(0, 160);
  const businessScenario = String(body?.businessScenario ?? "").trim().slice(0, 1000);
  const contact = (String(body?.contact ?? "").trim() || email).slice(0, 120);
  const rawIps = Array.isArray(body?.serverIps)
    ? body.serverIps.map((v) => String(v ?? "").trim()).filter(Boolean)
    : String(body?.serverIps ?? "")
        .split(/[\n,;\s]+/)
        .map((v) => v.trim())
        .filter(Boolean);

  if (!merchantName) {
    return NextResponse.json({ error: "请填写您的承接网站 / 对接平台名称与网址" }, { status: 400 });
  }
  if (!businessScenario) {
    return NextResponse.json({ error: "请描述您的业务对接场景" }, { status: 400 });
  }
  if (rawIps.length === 0) {
    return NextResponse.json({ error: "请至少填写 1 个拟加白的服务器公网 IP / CIDR" }, { status: 400 });
  }
  if (rawIps.length > 20) {
    return NextResponse.json({ error: "单次最多填写 20 个服务器出口 IP" }, { status: 400 });
  }

  const invalidIps = rawIps.filter((ip) => !isValidMerchantIpOrCidr(ip));
  if (invalidIps.length > 0) {
    return NextResponse.json(
      {
        error: `存在无效的服务器公网 IP 或网段（IPv4 仅支持单 IP 或 /24~/32，IPv6 仅支持单 IP 或 /64~/128，拒绝私网与保留段）：${invalidIps
          .slice(0, 3)
          .join(", ")}`,
      },
      { status: 400 }
    );
  }
  const serverIps = Array.from(new Set(rawIps));

  const { data: existingRows, error: checkErr } = await service
    .from("agent_applications")
    .select("id,status")
    .eq("user_id", userId)
    .in("status", ["pending", "approved"])
    .limit(1);

  if (checkErr) {
    if (isMissingAgentTableError(checkErr)) {
      return NextResponse.json({ error: "API 代理申请服务尚未初始化，请联系管理员" }, { status: 503 });
    }
    return NextResponse.json({ error: "校验申请状态失败" }, { status: 500 });
  }

  if (existingRows && existingRows.length > 0) {
    const existingStatus = String(existingRows[0].status ?? "");
    return NextResponse.json(
      { error: existingStatus === "approved" ? "您已开通 API 商户权限，无需重复申请" : "您已有待审核的 API 申请，请耐心等待管理员审核" },
      { status: 409 }
    );
  }

  const { data: inserted, error: insertErr } = await service
    .from("agent_applications")
    .insert({
      user_id: userId,
      email,
      merchant_name: merchantName,
      business_scenario: businessScenario,
      server_ips: serverIps,
      contact,
      status: "pending",
    })
    .select("id,status,created_at")
    .single();

  if (insertErr) {
    return NextResponse.json({ error: "API 申请提交失败，请稍后重试" }, { status: 500 });
  }

  invalidateServerCache("admin_badges");

  return NextResponse.json(
    {
      ok: true,
      id: String(inserted?.id ?? ""),
      status: "pending",
    },
    { status: 201, headers: { "Cache-Control": "no-store" } }
  );
}
