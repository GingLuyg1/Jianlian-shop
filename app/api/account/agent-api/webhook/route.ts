import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { checkRateLimit, readBoundedJsonBody } from "@/lib/security/rate-limit";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { isMissingAgentCredentialsTableError } from "@/lib/v1/agent-credentials-store";
import {
  encryptAgentSecret,
  generateWebhookSecret,
} from "@/lib/v1/agent-secret-crypto.mjs";
import {
  AGENT_WEBHOOK_EVENTS,
  redeliverAgentWebhookById,
  sendTestAgentWebhook,
} from "@/lib/v1/agent-webhook-service";
import { validateWebhookUrlSyntax } from "@/lib/v1/webhook-ssrf-guard.mjs";

export const dynamic = "force-dynamic";

const ALLOWED_EVENT_SET = new Set<string>(AGENT_WEBHOOK_EVENTS);
const MAX_BODY_BYTES = 16 * 1024;

async function getApprovedMerchantContext() {
  const supabase = await getSupabaseServerClient();
  if (!supabase) {
    return { ok: false as const, status: 503, error: "认证服务未配置" };
  }
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    return { ok: false as const, status: 401, error: "请先登录账户" };
  }
  if (isGuestAuthUser(user)) {
    return { ok: false as const, status: 403, error: "游客账号不支持 Webhook 配置" };
  }

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return { ok: false as const, status: 503, error: "服务端数据库访问未配置" };
  }

  const { data: appRow, error: appErr } = await service
    .from("agent_applications")
    .select("id,user_id,app_id,status")
    .eq("user_id", user.id)
    .eq("status", "approved")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (appErr || !appRow?.id || !appRow?.app_id) {
    return { ok: false as const, status: 403, error: "当前账户尚未开通 API 商户权限" };
  }

  return {
    ok: true as const,
    userId: user.id,
    applicationId: String(appRow.id),
    appId: String(appRow.app_id),
    service,
  };
}

export async function GET() {
  const ctx = await getApprovedMerchantContext();
  if (!ctx.ok) {
    return NextResponse.json(
      { error: ctx.error },
      { status: ctx.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { data: cred, error: credErr } = await ctx.service
    .from("agent_api_credentials")
    .select("hmac_secret_enc,webhook_url,webhook_secret_prefix,webhook_enabled,webhook_events,updated_at")
    .eq("application_id", ctx.applicationId)
    .maybeSingle();

  if (credErr) {
    if (isMissingAgentCredentialsTableError(credErr)) {
      return NextResponse.json(
        {
          schemaReady: false,
          hmacSynced: false,
          config: {
            webhookUrl: "",
            webhookEnabled: false,
            webhookEvents: [...AGENT_WEBHOOK_EVENTS],
            webhookSecretPrefix: "",
          },
          deliveries: [],
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json({ error: "读取 Webhook 配置失败" }, { status: 500 });
  }

  const { data: deliveries, error: delErr } = await ctx.service
    .from("agent_webhook_deliveries")
    .select("id,order_no,event_type,target_url,status,attempt_count,max_attempts,last_http_status,last_error,delivered_at,created_at,next_retry_at")
    .eq("application_id", ctx.applicationId)
    .order("created_at", { ascending: false })
    .limit(30);

  const row = (cred ?? {}) as {
    hmac_secret_enc?: string | null;
    webhook_url?: string | null;
    webhook_secret_prefix?: string | null;
    webhook_enabled?: boolean | null;
    webhook_events?: string[] | null;
    updated_at?: string | null;
  };

  return NextResponse.json(
    {
      schemaReady: true,
      hmacSynced: Boolean(row.hmac_secret_enc),
      config: {
        webhookUrl: row.webhook_url ? String(row.webhook_url) : "",
        webhookEnabled: Boolean(row.webhook_enabled),
        webhookEvents: Array.isArray(row.webhook_events)
          ? row.webhook_events.filter((e) => ALLOWED_EVENT_SET.has(String(e)))
          : [...AGENT_WEBHOOK_EVENTS],
        webhookSecretPrefix: row.webhook_secret_prefix ? String(row.webhook_secret_prefix) : "",
        updatedAt: row.updated_at ?? null,
      },
      deliveries: delErr || !Array.isArray(deliveries) ? [] : deliveries,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: Request) {
  const ctx = await getApprovedMerchantContext();
  if (!ctx.ok) {
    return NextResponse.json(
      { error: ctx.error },
      { status: ctx.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  const limit = checkRateLimit("ticket_write", `account_webhook:${ctx.userId}`);
  if (!limit.allowed) return limit.response!;

  const parsed = await readBoundedJsonBody<Record<string, unknown>>(request, MAX_BODY_BYTES);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data ?? {};
  const action = String(body.action ?? "save_config").trim();

  if (action === "send_test") {
    const testRes = await sendTestAgentWebhook(ctx.service, {
      applicationId: ctx.applicationId,
      userId: ctx.userId,
      appId: ctx.appId,
    });
    if (!testRes.ok) {
      return NextResponse.json({ error: testRes.error }, { status: testRes.status });
    }
    return NextResponse.json(testRes, { headers: { "Cache-Control": "no-store" } });
  }

  if (action === "redeliver") {
    const deliveryId = String(body.deliveryId ?? "").trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(deliveryId)) {
      return NextResponse.json({ error: "投递记录 ID 格式无效" }, { status: 400 });
    }
    const res = await redeliverAgentWebhookById(ctx.service, {
      deliveryId,
      userId: ctx.userId,
      manual: true,
    });
    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: res.status });
    }
    return NextResponse.json(res, { headers: { "Cache-Control": "no-store" } });
  }

  if (action === "rotate_secret") {
    const fresh = generateWebhookSecret();
    let enc: string;
    try {
      enc = encryptAgentSecret(fresh.raw);
    } catch {
      return NextResponse.json({ error: "服务端密钥加密配置异常" }, { status: 500 });
    }

    const { error: updErr } = await ctx.service.from("agent_api_credentials").upsert(
      {
        application_id: ctx.applicationId,
        user_id: ctx.userId,
        app_id: ctx.appId,
        webhook_secret_enc: enc,
        webhook_secret_prefix: fresh.prefix,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "application_id" }
    );

    if (updErr) {
      if (isMissingAgentCredentialsTableError(updErr)) {
        return NextResponse.json({ error: "Webhook 数据库表尚未初始化，请联系管理员执行迁移" }, { status: 503 });
      }
      return NextResponse.json({ error: "轮换 Webhook 签名密钥失败" }, { status: 500 });
    }

    return NextResponse.json(
      {
        ok: true,
        issuedWebhookSecret: fresh.raw,
        webhookSecretPrefix: fresh.prefix,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  // Default: save_config
  const rawUrl = String(body.webhookUrl ?? "").trim();
  const webhookEnabled = Boolean(body.webhookEnabled);
  const rawEvents = Array.isArray(body.webhookEvents) ? body.webhookEvents : [];
  const webhookEvents = Array.from(
    new Set(rawEvents.map((e) => String(e ?? "").trim()).filter((e) => ALLOWED_EVENT_SET.has(e)))
  );

  if (webhookEnabled && !rawUrl) {
    return NextResponse.json({ error: "启用 Webhook 时必须填写有效的 HTTPS 回调地址" }, { status: 400 });
  }
  if (webhookEnabled && webhookEvents.length === 0) {
    return NextResponse.json({ error: "请至少勾选 1 个订阅事件" }, { status: 400 });
  }

  let normalizedUrl: string | null = null;
  if (rawUrl) {
    const check = validateWebhookUrlSyntax(rawUrl);
    if (!check.ok) {
      return NextResponse.json({ error: check.error }, { status: 400 });
    }
    normalizedUrl = check.normalizedUrl;
  }

  const { data: existing } = await ctx.service
    .from("agent_api_credentials")
    .select("webhook_secret_enc,webhook_secret_prefix")
    .eq("application_id", ctx.applicationId)
    .maybeSingle();

  let issuedWebhookSecret: string | null = null;
  let webhookSecretEnc = (existing as { webhook_secret_enc?: string | null } | null)?.webhook_secret_enc ?? null;
  let webhookSecretPrefix = (existing as { webhook_secret_prefix?: string | null } | null)?.webhook_secret_prefix ?? null;

  if (!webhookSecretEnc && normalizedUrl) {
    const fresh = generateWebhookSecret();
    try {
      webhookSecretEnc = encryptAgentSecret(fresh.raw);
      webhookSecretPrefix = fresh.prefix;
      issuedWebhookSecret = fresh.raw;
    } catch {
      return NextResponse.json({ error: "服务端密钥加密配置异常" }, { status: 500 });
    }
  }

  const { error: saveErr } = await ctx.service.from("agent_api_credentials").upsert(
    {
      application_id: ctx.applicationId,
      user_id: ctx.userId,
      app_id: ctx.appId,
      webhook_url: normalizedUrl,
      webhook_enabled: webhookEnabled,
      webhook_events: webhookEvents.length > 0 ? webhookEvents : [...AGENT_WEBHOOK_EVENTS],
      webhook_secret_enc: webhookSecretEnc,
      webhook_secret_prefix: webhookSecretPrefix,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "application_id" }
  );

  if (saveErr) {
    if (isMissingAgentCredentialsTableError(saveErr)) {
      return NextResponse.json({ error: "Webhook 数据库表尚未初始化，请联系管理员执行迁移" }, { status: 503 });
    }
    return NextResponse.json({ error: "保存 Webhook 配置失败，请稍后重试" }, { status: 500 });
  }

  return NextResponse.json(
    {
      ok: true,
      webhookUrl: normalizedUrl ?? "",
      webhookEnabled,
      webhookEvents: webhookEvents.length > 0 ? webhookEvents : [...AGENT_WEBHOOK_EVENTS],
      webhookSecretPrefix: webhookSecretPrefix ?? "",
      ...(issuedWebhookSecret ? { issuedWebhookSecret } : {}),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
