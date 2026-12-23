import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { hashOrderQueryToken, verifyOrderQueryToken } from "@/lib/orders/order-query-service";
import { checkRateLimit, getUserRateLimitKey, readBoundedJsonBody } from "@/lib/security/rate-limit";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const GENERIC_ERROR = "订单信息或验证信息不正确";
const GUEST_EMAIL_SUFFIX = "@guest.jianlian.shop";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAID_PAYMENT_STATUSES = new Set(["paid", "partially_refunded", "refunded"]);
const BLOCKED_ORDER_STATUSES = new Set(["pending_payment", "cancelled", "expired", "failed"]);
const IN_FLIGHT_PAYMENT_STATUSES = ["pending", "processing"];
const IN_FLIGHT_REFUND_STATUSES = ["requested", "reviewing", "approved", "processing"];

// OWASP baseline: source guest eligibility MUST NOT trust client-mutable user_metadata.
function isTrustedGuestSourceAccount(ownerUser: {
  email?: string | null;
  is_anonymous?: boolean;
  app_metadata?: Record<string, unknown> | null;
}): boolean {
  if (ownerUser.is_anonymous === true) return true;
  if (ownerUser.app_metadata?.is_guest === true) return true;
  if (typeof ownerUser.email === "string" && ownerUser.email.trim().toLowerCase().endsWith(GUEST_EMAIL_SUFFIX)) {
    return true;
  }
  return false;
}

function isMissingSchemaObjectError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code ?? "").trim().toUpperCase();
  if (["42883", "42P01", "42703", "PGRST202", "PGRST204", "PGRST205"].includes(code)) {
    return true;
  }
  return /could not find the function|could not find the table|does not exist|schema cache/i.test(
    String(error.message ?? "")
  );
}

function isOrderPaidAndEligibleForBind(row: Record<string, unknown>): boolean {
  const paymentStatus = String(row.payment_status ?? "").trim().toLowerCase();
  const orderStatus = String(row.status ?? "").trim().toLowerCase();
  const hasPaidAt = Boolean(row.paid_at);
  return (PAID_PAYMENT_STATUSES.has(paymentStatus) || hasPaidAt) && !BLOCKED_ORDER_STATUSES.has(orderStatus);
}

function mapBindRpcError(error: { message?: string } | null | undefined): { status: number; code: string; error: string } {
  const msg = String(error?.message ?? "");
  if (msg.includes("ORDER_NOT_PAID_CANNOT_BIND")) {
    return { status: 409, code: "ORDER_NOT_PAID_CANNOT_BIND", error: "仅已支付订单支持绑定到当前账号" };
  }
  if (msg.includes("ORDER_HAS_IN_FLIGHT_PAYMENT_SESSION") || msg.includes("ORDER_HAS_IN_FLIGHT_REFUND_REQUEST")) {
    return {
      status: 409,
      code: "ORDER_HAS_IN_FLIGHT_SESSION",
      error: "该订单存在进行中的支付或退款流程，请待状态完成后再绑定",
    };
  }
  if (msg.includes("BIND_GUEST_ORDER_ALREADY_BOUND_OTHER_USER")) {
    return { status: 403, code: "ORDER_ALREADY_BOUND", error: "该订单已绑定其他账号" };
  }
  if (msg.includes("BIND_GUEST_ORDER_TARGET_INACTIVE")) {
    return { status: 403, code: "ACCOUNT_INACTIVE", error: "当前账号状态受限，无法绑定订单" };
  }
  if (msg.includes("BIND_GUEST_ORDER_INVALID_TOKEN") || msg.includes("BIND_GUEST_ORDER_NOT_FOUND")) {
    return { status: 404, code: "INVALID_ORDER_OR_TOKEN", error: GENERIC_ERROR };
  }
  if (msg.includes("BIND_GUEST_ORDER_OWNER_CHANGED")) {
    return { status: 409, code: "ORDER_OWNER_CHANGED", error: "订单归属状态刚发生变化，请刷新后重试" };
  }
  return { status: 500, code: "ORDER_BIND_FAILED", error: "订单绑定失败，请稍后重试" };
}

async function migrateOrderScopedTable(
  service: NonNullable<ReturnType<typeof getSupabaseServiceRoleClient>>,
  options: {
    table: string;
    targetUserId: string;
    guestUserId: string | null;
    matchColumn: string;
    matchValue: string;
    extraEq?: [string, string];
    includeUpdatedAt: boolean;
    nowIso: string;
  }
): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const patch: Record<string, unknown> = { user_id: options.targetUserId };
  if (options.includeUpdatedAt) {
    patch.updated_at = options.nowIso;
  }

  let q = service.from(options.table).update(patch).eq(options.matchColumn, options.matchValue);
  if (options.extraEq) {
    q = q.eq(options.extraEq[0], options.extraEq[1]);
  }
  if (options.guestUserId) {
    q = UUID_RE.test(options.guestUserId)
      ? q.or(`user_id.eq.${options.guestUserId},user_id.is.null`)
      : q.eq("user_id", options.guestUserId);
  } else {
    q = q.is("user_id", null);
  }

  const { error } = await q;
  if (!error) return { ok: true };
  if (isMissingSchemaObjectError(error)) return { ok: true, skipped: true };
  return { ok: false, error: String(error.message ?? error.code ?? "UPDATE_FAILED") };
}

export async function POST(request: Request) {
  if (!hasSupabaseServerConfig()) {
    return NextResponse.json({ error: "订单系统暂时不可用" }, { status: 503 });
  }

  const supabase = getSupabaseServerClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError || !user) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }
  if (isGuestAuthUser(user)) {
    return NextResponse.json({ error: "游客账号不支持绑定历史订单，请先登录正式账号" }, { status: 403 });
  }

  const limit = checkRateLimit("order_lookup", getUserRateLimitKey(user.id, "order_bind"));
  if (!limit.allowed) return limit.response!;

  const parsed = await readBoundedJsonBody<{
    orderNo?: string;
    queryToken?: string;
    confirm?: boolean;
  }>(request, 8 * 1024);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data;
  const orderNo = String(body?.orderNo ?? "").trim();
  const queryToken = String(body?.queryToken ?? "").trim();
  if (!body?.confirm || !orderNo || !queryToken) {
    return NextResponse.json({ error: GENERIC_ERROR }, { status: 400 });
  }

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return NextResponse.json({ error: "订单绑定服务暂不可用" }, { status: 503 });
  }

  const { data, error } = await service
    .from("orders")
    .select("id,user_id,order_no,status,payment_status,paid_at,order_query_token_hash,order_query_token_expires_at,order_query_token_revoked_at")
    .eq("order_no", orderNo)
    .maybeSingle();
  if (error || !data) {
    return NextResponse.json({ error: GENERIC_ERROR }, { status: 404 });
  }

  const row = data as Record<string, any>;
  const expired = row.order_query_token_expires_at
    ? new Date(row.order_query_token_expires_at).getTime() <= Date.now()
    : false;
  if (
    row.order_query_token_revoked_at ||
    expired ||
    !verifyOrderQueryToken(queryToken, row.order_query_token_hash)
  ) {
    return NextResponse.json({ error: GENERIC_ERROR }, { status: 404 });
  }

  if (row.user_id === user.id) {
    return NextResponse.json({ ok: true, orderNo: row.order_no, bound: true });
  }

  const { data: targetProfile, error: targetProfileErr } = await service
    .from("profiles")
    .select("id,account_status")
    .eq("id", user.id)
    .maybeSingle();
  if (targetProfileErr && !isMissingSchemaObjectError(targetProfileErr)) {
    return NextResponse.json({ error: "校验账号状态失败，请稍后重试" }, { status: 503 });
  }
  const targetAccountStatus = String((targetProfile as { account_status?: unknown } | null)?.account_status ?? "active")
    .trim()
    .toLowerCase();
  if (!targetProfile || targetAccountStatus === "disabled" || targetAccountStatus === "deleted") {
    return NextResponse.json(
      { error: "当前账号状态受限，无法绑定订单", code: "ACCOUNT_INACTIVE" },
      { status: 403 }
    );
  }

  // Allow binding only when the order has null user_id OR belongs to an isolated guest auth account.
  // Never trust client-mutable user_metadata.is_guest and never migrate from non-user/admin accounts.
  let ownerIsGuest = false;
  const guestUserId = row.user_id ? String(row.user_id) : null;
  if (guestUserId) {
    const [{ data: ownerAuth }, { data: ownerProfile, error: ownerProfileErr }] = await Promise.all([
      service.auth.admin.getUserById(guestUserId),
      service.from("profiles").select("role,email").eq("id", guestUserId).maybeSingle(),
    ]);
    if (ownerProfileErr && !isMissingSchemaObjectError(ownerProfileErr)) {
      return NextResponse.json({ error: "校验订单归属失败，请稍后重试" }, { status: 503 });
    }
    const ownerRole = String((ownerProfile as { role?: unknown } | null)?.role ?? "user")
      .trim()
      .toLowerCase();
    const ownerProfileEmail = String((ownerProfile as { email?: unknown } | null)?.email ?? "")
      .trim()
      .toLowerCase();
    ownerIsGuest = Boolean(
      ownerRole === "user" &&
        ownerAuth?.user &&
        isGuestAuthUser(ownerAuth.user) &&
        (isTrustedGuestSourceAccount(ownerAuth.user) || ownerProfileEmail.endsWith(GUEST_EMAIL_SUFFIX))
    );
    if (!ownerIsGuest) {
      return NextResponse.json({ error: "该订单已绑定其他账号" }, { status: 403 });
    }
  }

  // Only genuinely paid orders without in-flight payment or refund sessions may be bound.
  if (!isOrderPaidAndEligibleForBind(row)) {
    return NextResponse.json(
      { error: "仅已支付订单支持绑定到当前账号", code: "ORDER_NOT_PAID_CANNOT_BIND" },
      { status: 409 }
    );
  }

  const [inFlightPaymentRes, inFlightRefundRes] = await Promise.all([
    service
      .from("payment_sessions")
      .select("id")
      .eq("business_type", "order")
      .eq("business_id", row.id)
      .in("status", IN_FLIGHT_PAYMENT_STATUSES)
      .limit(1),
    service
      .from("refund_requests")
      .select("id")
      .eq("order_id", row.id)
      .in("status", IN_FLIGHT_REFUND_STATUSES)
      .limit(1),
  ]);

  if (inFlightPaymentRes.error && !isMissingSchemaObjectError(inFlightPaymentRes.error)) {
    return NextResponse.json({ error: "校验订单支付状态失败，请稍后重试" }, { status: 503 });
  }
  if (inFlightRefundRes.error && !isMissingSchemaObjectError(inFlightRefundRes.error)) {
    return NextResponse.json({ error: "校验订单退款状态失败，请稍后重试" }, { status: 503 });
  }
  if (
    (Array.isArray(inFlightPaymentRes.data) && inFlightPaymentRes.data.length > 0) ||
    (Array.isArray(inFlightRefundRes.data) && inFlightRefundRes.data.length > 0)
  ) {
    return NextResponse.json(
      {
        error: "该订单存在进行中的支付或退款流程，请待状态完成后再绑定",
        code: "ORDER_HAS_IN_FLIGHT_SESSION",
      },
      { status: 409 }
    );
  }

  const tokenHash = hashOrderQueryToken(queryToken);

  // Prefer atomic DB RPC when migration 20261223160500_atomic_bind_guest_order.sql is deployed.
  const { data: rpcData, error: rpcError } = await service.rpc("atomic_bind_guest_order", {
    p_order_id: row.id,
    p_target_user_id: user.id,
    p_expected_token_hash: tokenHash,
    p_expected_guest_user_id: guestUserId,
  });

  if (!rpcError && rpcData) {
    const rpcRecord = rpcData as Record<string, unknown>;
    return NextResponse.json({
      ok: true,
      orderNo: String(rpcRecord.order_no ?? row.order_no),
      bound: true,
      migratedFromGuest: Boolean(rpcRecord.migrated_from_guest ?? ownerIsGuest),
    });
  }

  // If the RPC exists and explicitly rejected the bind (business/auth error), surface that decision.
  if (rpcError && !isMissingSchemaObjectError(rpcError)) {
    const mapped = mapBindRpcError(rpcError);
    return NextResponse.json({ error: mapped.error, code: mapped.code }, { status: mapped.status });
  }

  // Zero-downtime fallback when atomic_bind_guest_order RPC migration has not been applied yet:
  // perform CAS update on orders + controlled migration across all order-scoped asset tables.
  const nowIso = new Date().toISOString();
  let updateQuery = service
    .from("orders")
    .update({
      user_id: user.id,
      order_query_token_revoked_at: nowIso,
      updated_at: nowIso,
    })
    .eq("id", row.id)
    .eq("order_query_token_hash", tokenHash)
    .is("order_query_token_revoked_at", null);

  updateQuery = guestUserId ? updateQuery.eq("user_id", guestUserId) : updateQuery.is("user_id", null);

  const { data: boundOrder, error: updateError } = await updateQuery.select("id").maybeSingle();
  if (updateError || !boundOrder) {
    return NextResponse.json({ error: "订单绑定失败，请稍后重试" }, { status: 500 });
  }

  // Sync user_id on order_deliveries and all associated order-scoped tables strictly scoped to original owner (or legacy NULL).
  const deliveryBase = service
    .from("order_deliveries")
    .update({ user_id: user.id, updated_at: nowIso })
    .eq("order_id", row.id);
  const deliveryUpdate = guestUserId
    ? UUID_RE.test(guestUserId)
      ? deliveryBase.or(`user_id.eq.${guestUserId},user_id.is.null`)
      : deliveryBase.eq("user_id", guestUserId)
    : deliveryBase.is("user_id", null);

  const relatedMigrations = await Promise.all([
    deliveryUpdate.then(({ error: err }) =>
      !err || isMissingSchemaObjectError(err) ? { ok: true } : { ok: false, error: err.message }
    ),
    migrateOrderScopedTable(service, {
      table: "order_payments",
      targetUserId: user.id,
      guestUserId,
      matchColumn: "order_id",
      matchValue: String(row.id),
      includeUpdatedAt: true,
      nowIso,
    }),
    migrateOrderScopedTable(service, {
      table: "payment_sessions",
      targetUserId: user.id,
      guestUserId,
      matchColumn: "business_id",
      matchValue: String(row.id),
      extraEq: ["business_type", "order"],
      includeUpdatedAt: true,
      nowIso,
    }),
    migrateOrderScopedTable(service, {
      table: "refund_requests",
      targetUserId: user.id,
      guestUserId,
      matchColumn: "order_id",
      matchValue: String(row.id),
      includeUpdatedAt: true,
      nowIso,
    }),
    migrateOrderScopedTable(service, {
      table: "api_otp_mailboxes",
      targetUserId: user.id,
      guestUserId,
      matchColumn: "order_id",
      matchValue: String(row.id),
      includeUpdatedAt: true,
      nowIso,
    }),
    migrateOrderScopedTable(service, {
      table: "temp_phone_activations",
      targetUserId: user.id,
      guestUserId,
      matchColumn: "order_id",
      matchValue: String(row.id),
      includeUpdatedAt: true,
      nowIso,
    }),
    migrateOrderScopedTable(service, {
      table: "coupon_redemptions",
      targetUserId: user.id,
      guestUserId,
      matchColumn: "order_id",
      matchValue: String(row.id),
      includeUpdatedAt: false,
      nowIso,
    }),
    migrateOrderScopedTable(service, {
      table: "support_tickets",
      targetUserId: user.id,
      guestUserId,
      matchColumn: "order_id",
      matchValue: String(row.id),
      includeUpdatedAt: false,
      nowIso,
    }),
    migrateOrderScopedTable(service, {
      table: "support_tickets",
      targetUserId: user.id,
      guestUserId,
      matchColumn: "order_no",
      matchValue: String(row.order_no),
      includeUpdatedAt: false,
      nowIso,
    }),
    migrateOrderScopedTable(service, {
      table: "order_agreement_acceptances",
      targetUserId: user.id,
      guestUserId,
      matchColumn: "order_id",
      matchValue: String(row.id),
      includeUpdatedAt: false,
      nowIso,
    }),
    migrateOrderScopedTable(service, {
      table: "order_evidence_events",
      targetUserId: user.id,
      guestUserId,
      matchColumn: "order_id",
      matchValue: String(row.id),
      includeUpdatedAt: false,
      nowIso,
    }),
  ]);

  const failedRelated = relatedMigrations.filter((r) => !r.ok);
  if (failedRelated.length > 0) {
    console.warn("[OrderQueryBind] some related tables failed during fallback migration", {
      orderId: row.id,
      failedCount: failedRelated.length,
    });
  }

  return NextResponse.json({ ok: true, orderNo: row.order_no, bound: true, migratedFromGuest: ownerIsGuest });
}
