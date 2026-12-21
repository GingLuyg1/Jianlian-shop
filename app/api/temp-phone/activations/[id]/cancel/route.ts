import { NextResponse } from "next/server";

import {
  cancelFivesimOrder,
  checkFivesimOrder,
  FivesimError,
} from "@/lib/providers/fivesim/client";
import {
  refundTempPhoneActivationIfEligible,
  sanitizeTempPhoneActivationForClient,
  syncTempPhoneActivationWithUpstream,
  TEMP_PHONE_PUBLIC_SELECT,
  type TempPhoneActivationRow,
} from "@/lib/providers/fivesim/fulfillment";
import { checkRateLimit, getUserRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!hasSupabaseServerConfig()) {
    return NextResponse.json({ error: "服务端配置未就绪" }, { status: 500 });
  }

  const supabase = getSupabaseServerClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }

  const rate = checkRateLimit("order_create", getUserRateLimitKey(user.id, "temp_phone_cancel"));
  if (!rate.allowed) return rate.response!;

  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "无效的记录 ID" }, { status: 400 });
  }

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return NextResponse.json({ error: "服务端配置未就绪" }, { status: 500 });
  }

  const { data: row, error } = await service
    .from("temp_phone_activations")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (error || !row) {
    return NextResponse.json({ error: "未找到该全球接码记录" }, { status: 404 });
  }

  const activation = row as TempPhoneActivationRow;
  if (activation.refunded) {
    return NextResponse.json(
      {
        error: "该号码已取消并退回站内余额，请勿重复操作",
        code: "TEMP_PHONE_ALREADY_REFUNDED",
        activation: sanitizeTempPhoneActivationForClient(activation),
      },
      { status: 409 }
    );
  }

  if (activation.status === "finished") {
    return NextResponse.json(
      {
        error: "该号码已完结，不支持取消退款",
        code: "TEMP_PHONE_ALREADY_FINISHED",
        activation: sanitizeTempPhoneActivationForClient(activation),
      },
      { status: 409 }
    );
  }

  const hasLocalSms =
    (Array.isArray(activation.sms_messages) && activation.sms_messages.length > 0) ||
    Boolean(activation.latest_code);

  // Only short-circuit when local DB already has an SMS/code.
  // Legacy rows mistakenly saved as status="received" with 0 SMS fall through to live upstream verification below.
  if (hasLocalSms) {
    return NextResponse.json(
      {
        error: "该号码已收到短信验证码，不支持取消退款",
        code: "SMS_ALREADY_RECEIVED",
        activation: sanitizeTempPhoneActivationForClient(activation),
      },
      { status: 409 }
    );
  }

  const REFUNDABLE_TERMINAL_STATUSES = new Set(["canceled", "timeout", "banned"]);

  try {
    // 1. 先检查一次上游最新状态，防止短信刚刚到达或已完结却被误退
    const latestCheck = await checkFivesimOrder(activation.upstream_order_id);
    if (latestCheck.sms.length > 0 || latestCheck.latestCode || latestCheck.status === "received") {
      const synced = await syncTempPhoneActivationWithUpstream(service, activation, latestCheck);
      return NextResponse.json(
        {
          error: "该号码已收到短信验证码，已为您同步最新验证码，无法取消退款",
          code: "SMS_ALREADY_RECEIVED",
          activation: sanitizeTempPhoneActivationForClient(synced.activation),
        },
        { status: 409 }
      );
    }
    if (latestCheck.status === "finished") {
      const synced = await syncTempPhoneActivationWithUpstream(service, activation, latestCheck);
      return NextResponse.json(
        {
          error: "该号码已在通道侧完结，不支持取消退款",
          code: "TEMP_PHONE_ALREADY_FINISHED",
          activation: sanitizeTempPhoneActivationForClient(synced.activation),
        },
        { status: 409 }
      );
    }

    // 2. 若上游仍处于 pending，向 5sim 发起 cancel；若上游已处于终态白名单（timeout/canceled/banned），直接进入安全退款
    let finalSnapshot = latestCheck;
    if (latestCheck.status === "pending") {
      try {
        finalSnapshot = await cancelFivesimOrder(activation.upstream_order_id);
      } catch (cancelErr) {
        if (cancelErr instanceof FivesimError && cancelErr.code === "FIVESIM_ORDER_HAS_SMS") {
          const synced = await syncTempPhoneActivationWithUpstream(service, activation);
          return NextResponse.json(
            {
              error: "该号码刚刚收到短信验证码，无法取消退款",
              code: "SMS_ALREADY_RECEIVED",
              activation: sanitizeTempPhoneActivationForClient(synced.activation),
            },
            { status: 409 }
          );
        }
        // Re-check status in case the order just expired right before cancel
        const recheck = await checkFivesimOrder(activation.upstream_order_id);
        if (recheck.sms.length === 0 && !recheck.latestCode && REFUNDABLE_TERMINAL_STATUSES.has(recheck.status)) {
          finalSnapshot = recheck;
        } else if (recheck.status === "finished") {
          const synced = await syncTempPhoneActivationWithUpstream(service, activation, recheck);
          return NextResponse.json(
            {
              error: "该号码已在通道侧完结，不支持取消退款",
              code: "TEMP_PHONE_ALREADY_FINISHED",
              activation: sanitizeTempPhoneActivationForClient(synced.activation),
            },
            { status: 409 }
          );
        } else {
          throw cancelErr;
        }
      }
    }

    if (finalSnapshot.sms.length > 0 || finalSnapshot.latestCode || finalSnapshot.status === "received") {
      const synced = await syncTempPhoneActivationWithUpstream(service, activation, finalSnapshot);
      return NextResponse.json(
        {
          error: "该号码已收到短信验证码，无法取消退款",
          code: "SMS_ALREADY_RECEIVED",
          activation: sanitizeTempPhoneActivationForClient(synced.activation),
        },
        { status: 409 }
      );
    }

    // 严格校验上游终态白名单：只有明确进入 canceled/timeout/banned 且 0 短信才允许触发退款，彻底拦截先 /finish 再 /cancel 套利
    if (!REFUNDABLE_TERMINAL_STATUSES.has(finalSnapshot.status)) {
      const synced = await syncTempPhoneActivationWithUpstream(service, activation, finalSnapshot);
      const isFinished = finalSnapshot.status === "finished";
      return NextResponse.json(
        {
          error: isFinished
            ? "该号码已在通道侧完结，不支持取消退款"
            : "上游通道尚未确认取消该号码，暂无法触发退款，请稍后刷新状态重试",
          code: isFinished ? "TEMP_PHONE_ALREADY_FINISHED" : "TEMP_PHONE_CANCEL_NOT_CONFIRMED",
          activation: sanitizeTempPhoneActivationForClient(synced.activation),
        },
        { status: 409 }
      );
    }

    // 3. 更新状态并执行幂等全额退回站内余额
    const nowIso = new Date().toISOString();
    const { data: updatedRow } = await service
      .from("temp_phone_activations")
      .update({
        status: finalSnapshot.status,
        upstream_status: finalSnapshot.upstreamStatus || finalSnapshot.status.toUpperCase(),
        last_polled_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", activation.id)
      .select("*")
      .maybeSingle();

    const current = (updatedRow as TempPhoneActivationRow | null) ?? activation;
    const label = `${current.country_label || current.country} · ${current.product_label || current.product_code}`;
    const refundRes = await refundTempPhoneActivationIfEligible(service, current, {
      reason: `用户取消未收码全球接码（${current.phone}），自动全额退回站内余额`,
      userVisibleNote: `您已取消未收到短信的全球接码（${label}，${current.phone}），实付金额 ¥${Number(current.sell_price_cny).toFixed(2)} 已全额退回您的站内余额`,
    });

    const { data: finalRow } = await service
      .from("temp_phone_activations")
      .select(TEMP_PHONE_PUBLIC_SELECT)
      .eq("id", activation.id)
      .maybeSingle();

    return NextResponse.json({
      ok: true,
      refunded: refundRes.refunded,
      refundAmount: refundRes.amount ?? Number(current.sell_price_cny),
      activation: sanitizeTempPhoneActivationForClient((finalRow as Partial<TempPhoneActivationRow> | null) ?? current),
      message: refundRes.refunded
        ? `号码已取消，¥${Number(refundRes.amount ?? current.sell_price_cny).toFixed(2)} 已全额退回您的站内余额`
        : "号码已取消，退款处理中，请稍后刷新余额",
    });
  } catch (err) {
    if (err instanceof FivesimError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json({ error: "取消全球接码失败，请稍后重试" }, { status: 502 });
  }
}
