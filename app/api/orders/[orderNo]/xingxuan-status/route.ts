import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { createXingxuanClient } from "@/lib/providers/xingxuan/client";
import { hasGuestOrderAccess } from "@/lib/security/guest-order-cookie";
import { checkRateLimit, getUserRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ orderNo: string }> };

function json(body: unknown, init?: ResponseInit) {
  const response = NextResponse.json(body, init);
  response.headers.set("Cache-Control", "no-store, max-age=0");
  response.headers.set("Pragma", "no-cache");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function extractMuseInviteCode(note: unknown): string | null {
  if (typeof note !== "string") return null;
  const trimmed = note.trim();
  if (!trimmed) return null;
  const labeled = trimmed.match(/Muse\s*邀请码[：:]\s*([A-Za-z0-9]{6})/i);
  if (labeled?.[1]) return labeled[1].toUpperCase();
  const direct = trimmed.match(/^[A-Za-z0-9]{6}$/);
  if (direct?.[0]) return direct[0].toUpperCase();
  return null;
}

function mapUpstreamBoostStage(rawStatus: string): {
  stage: "completed" | "processing" | "queued" | "failed";
  stageLabel: string;
  detailNote: string;
  stepIndex: 1 | 2 | 3;
} {
  const normalized = rawStatus.trim().toLowerCase();
  if (["completed", "delivered", "finished", "success"].includes(normalized)) {
    return {
      stage: "completed",
      stageLabel: "助力已完成",
      detailNote: "本次邀请码自动助力已全部执行完毕，请刷新您的 Muse 账户查看 Token 余额到账情况。",
      stepIndex: 3,
    };
  }
  if (["processing", "delivering", "running", "in_progress"].includes(normalized)) {
    return {
      stage: "processing",
      stageLabel: "自动助力执行中",
      detailNote: "系统正在为您的邀请码执行自动助力，无需额外操作，可稍后点击刷新查看最新进度。",
      stepIndex: 2,
    };
  }
  if (["failed", "cancelled", "refunded"].includes(normalized)) {
    return {
      stage: "failed",
      stageLabel: "助力状态异常",
      detailNote: "当前助力任务未能自动完成，请携带订单号联系在线客服为您核查补发或退回站内余额。",
      stepIndex: 1,
    };
  }
  return {
    stage: "queued",
    stageLabel: "已进入自动助力队列",
    detailNote: "您的邀请码助力任务已成功提交至自动队列，系统将按顺序自动完成助力。",
    stepIndex: 1,
  };
}

export async function GET(request: Request, context: RouteContext) {
  try {
    if (!hasSupabaseServerConfig()) {
      return json({ error: "服务未配置" }, { status: 500 });
    }

    const supabase = getSupabaseServerClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return json({ error: "请先登录" }, { status: 401 });
    }

    const requestedOrderNo = String((await context.params).orderNo || "").trim();
    if (!requestedOrderNo) {
      return json({ error: "订单号无效" }, { status: 400 });
    }

    const isGuest = isGuestAuthUser(user);
    if (isGuest && !hasGuestOrderAccess(request, user.id, requestedOrderNo)) {
      return json({ error: "订单不存在或无权查看" }, { status: 404 });
    }

    const rateLimit = checkRateLimit("payment_status_query", getUserRateLimitKey(user.id, "xingxuan_status"));
    if (!rateLimit.allowed) return rateLimit.response!;

    const service = getSupabaseServiceRoleClient();
    if (!service) {
      return json({ error: "实时状态服务暂不可用" }, { status: 503 });
    }

    const { data: order, error: orderError } = await service
      .from("orders")
      .select("id,order_no,user_id,payment_status,status,customer_note")
      .eq("order_no", requestedOrderNo)
      .maybeSingle();

    if (orderError || !order) {
      return json({ error: "订单不存在或无权查看" }, { status: 404 });
    }
    if (order.user_id !== user.id) {
      return json({ error: "订单不存在或无权查看" }, { status: 404 });
    }
    if (order.payment_status !== "paid") {
      return json({ supported: false, reason: "unpaid" });
    }

    const { data: items } = await service
      .from("order_items")
      .select("id,quantity,product_name,product_snapshot")
      .eq("order_id", order.id);

    const museItem = (items ?? []).find((item) => {
      const snap = asRecord(item.product_snapshot);
      const binding = asRecord(snap.supplier_binding);
      const name = String(item.product_name ?? "").toLowerCase();
      const isXingxuan = String(binding.supplier ?? "").trim() === "xingxuan";
      const isMuseBoost = name.includes("muse") && (name.includes("邀请码") || name.includes("助力"));
      return isXingxuan && (isMuseBoost || "invite_code" in asRecord(binding.inputs_mapping ?? binding.supplier_inputs_mapping));
    });

    if (!museItem) {
      return json({ supported: false });
    }

    const inviteCode = extractMuseInviteCode(order.customer_note);
    const quantity = Math.max(1, Number(museItem.quantity ?? 1));
    const tokenAmountLabel = `${quantity * 10} 亿 Token`;

    const { data: job } = await service
      .from("supplier_fulfillment_requests")
      .select("status,provider_order_code,updated_at,completed_at")
      .eq("order_id", order.id)
      .eq("order_item_id", museItem.id)
      .eq("supplier", "xingxuan")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const checkedAt = new Date().toISOString();
    const providerOrderCode = typeof job?.provider_order_code === "string" ? job.provider_order_code.trim() : "";

    if (providerOrderCode && /^[0-9]{1,32}$/.test(providerOrderCode)) {
      try {
        const client = createXingxuanClient();
        const raw = await client.getOrder(providerOrderCode);
        const orderObj = Object.keys(asRecord(raw.order)).length > 0 ? asRecord(raw.order) : raw;
        const upstreamStatus = String(orderObj.status ?? raw.status ?? "").trim().toLowerCase();
        const mapped = mapUpstreamBoostStage(upstreamStatus);
        return json({
          supported: true,
          liveChecked: true,
          inviteCode,
          quantity,
          tokenAmountLabel,
          ...mapped,
          updatedAt: checkedAt,
        });
      } catch {
        // Upstream transiently unavailable; fall back to local fulfillment job state without leaking internal error details.
      }
    }

    const localStatus = String(job?.status ?? "").trim().toUpperCase();
    if (localStatus === "FULFILLED" || localStatus === "COMPLETED") {
      return json({
        supported: true,
        liveChecked: false,
        inviteCode,
        quantity,
        tokenAmountLabel,
        stage: "processing",
        stageLabel: "已提交自动助力队列",
        detailNote: "助力任务已由系统自动提交执行，请留意 Muse 账户 Token 到账变化，也可稍后点击刷新重试查询。",
        stepIndex: 2,
        updatedAt: job?.updated_at ?? checkedAt,
      });
    }
    if (localStatus === "FAILED" || localStatus === "PERMANENT_FAILED") {
      return json({
        supported: true,
        liveChecked: false,
        inviteCode,
        quantity,
        tokenAmountLabel,
        stage: "failed",
        stageLabel: "助力任务异常",
        detailNote: "自动助力派发未成功，请联系在线客服核查处理或退回站内余额。",
        stepIndex: 1,
        updatedAt: job?.updated_at ?? checkedAt,
      });
    }

    return json({
      supported: true,
      liveChecked: false,
      inviteCode,
      quantity,
      tokenAmountLabel,
      stage: "queued",
      stageLabel: "正在提交自动助力队列",
      detailNote: "订单已支付成功，系统正在自动提交您的邀请码助力任务，请稍候片刻后刷新。",
      stepIndex: 1,
      updatedAt: job?.updated_at ?? checkedAt,
    });
  } catch {
    return json({ error: "实时助力状态查询失败，请稍后重试" }, { status: 500 });
  }
}
