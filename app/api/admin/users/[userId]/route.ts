import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";

import { requireApiSuperAdmin } from "@/lib/admin/api-auth";
import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { isSyntheticGuestEmail, SYNTHETIC_GUEST_EMAIL_PATTERN } from "@/lib/admin/guest-email";
import {
  ADMIN_USER_PROFILE_CORE_SELECT,
  ADMIN_USER_PROFILE_EXTENDED_SELECT,
  ADMIN_USER_PROFILE_LEGACY_SELECT,
  classifyAdminUserProfileSchemaError,
  parseAdminUserManagementCompatibility,
} from "@/lib/admin/user-management-compatibility.mjs";
import { POSTGREST_PAGE_SIZE, selectAllPaginated } from "@/lib/supabase/paginated-select";
import { escapeIlikePattern } from "@/lib/security/postgrest-sanitize";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { resolveUserPaymentTrustProfile } from "@/lib/risk/customer-trust-service";

export const dynamic = "force-dynamic";

const GUEST_ACCOUNT_EMAIL = SYNTHETIC_GUEST_EMAIL_PATTERN;
const CONTACT_EMAIL = /^[^\s@%\\]+@[^\s@%\\]+\.[^\s@%\\]+$/;
const PAID_SPEND_ORDER_STATUSES = new Set(["paid", "processing", "delivered", "completed"]);
const GENERIC_SKU_TITLES = new Set(["默认规格", "单规格", "单规格商品", "default"]);
const DETAIL_AGGREGATION_MAX_ROWS = 5_000;
const DETAIL_DISPLAY_LIMIT = 50;

type RouteContext = { params: Promise<{ userId: string }> };
type Row = Record<string, unknown>;

function json(body: unknown, init?: ResponseInit) {
  return NextResponse.json(body, init);
}

async function requireSuperAdmin(request: Request) {
  const admin = await requireApiSuperAdmin();
  if (!admin.ok) return admin;
  return admin;
}

export async function GET(request: Request, context: RouteContext) {
  const admin = await requireSuperAdmin(request);
  if (!admin.ok) return admin.response;
  const serviceClient = getSupabaseServiceRoleClient();
  const supabase = serviceClient ?? admin.supabase;
  const userId = (await context.params).userId;
  if (!isUuid(userId)) return json({ error: "用户编号格式无效。" }, { status: 400 });

  try {
    const profileResult = await loadProfile(supabase, userId);
    if (!profileResult.profile) {
      await writeAdminAuditLog({
        request,
        admin: { id: admin.user.id, email: admin.user.email },
        action: "view_user_detail",
        module: "users",
        targetType: "user",
        targetId: userId,
        result: "failed",
        errorMessage: profileResult.error ?? "用户不存在",
      });
      return json({ error: profileResult.error ?? "用户不存在" }, { status: profileResult.schemaReady ? 404 : 503 });
    }

    const resolvedGuest = await resolveSingleGuestIdentity(supabase, serviceClient, profileResult.profile);
    const baseProfile = {
      ...profileResult.profile,
      email: resolvedGuest.contactEmail,
      isGuest: resolvedGuest.isGuest,
    };

    const linkedScope = await resolveSameEmailUserScope(supabase, serviceClient, baseProfile);
    const targetUserIds = linkedScope.userIds;
    const effectiveProfile = {
      ...baseProfile,
      balance: Number(baseProfile.balance.toFixed(6)),
    };

    const [compatibility, orders, recharges, transactions, deliveries, statusHistory, riskRecords, riskEvents, auditLogs, paymentTrustProfile] = await Promise.all([
      loadUserManagementCompatibility(admin.supabase),
      loadPaginatedRowsForUsers(supabase, "orders", "id,order_no,status,payment_status,total_amount,currency,delivery_type,created_at,updated_at", targetUserIds, "created_at"),
      loadPaginatedRowsForUsers(supabase, "account_recharges", "id,recharge_no,channel_name,channel_code,currency,amount,requested_amount,credited_amount,status,created_at,paid_at", targetUserIds, "created_at"),
      loadPaginatedRowsForUsers(supabase, "balance_transactions", "id,transaction_no,business_type,business_id,direction,amount,balance_before,balance_after,currency,status,remark,created_at", targetUserIds, "created_at"),
      loadRowsByColumnIn(supabase, "order_deliveries", "id,order_id,order_item_id,product_id,delivery_type,delivery_status,delivered_at,viewed_at,created_at,updated_at", "user_id", targetUserIds, "created_at"),
      loadRowsByColumnIn(supabase, "user_account_status_history", "id,old_status,new_status,reason,admin_email,request_id,created_at", "user_id", targetUserIds, "created_at"),
      loadRowsByColumnIn(supabase, "user_risk_records", "id,old_risk_status,new_risk_status,reason,admin_email,request_id,created_at", "user_id", targetUserIds, "created_at"),
      loadRowsByColumnIn(supabase, "risk_events", "id,rule_code,risk_level,risk_score,recommended_action,business_type,business_id,summary,status,occurrences,last_seen_at,created_at", "user_id", targetUserIds, "last_seen_at"),
      loadAuditLogs(supabase, targetUserIds),
      resolveUserPaymentTrustProfile(supabase, {
        userId,
        isGuest: baseProfile.isGuest,
        accountCreatedAt: baseProfile.createdAt,
        bypassOverrideCache: true,
      }).catch(() => null),
    ]);

    const recentOrderRows = orders.rows.slice(0, DETAIL_DISPLAY_LIMIT);
    const recentOrderIds = recentOrderRows
      .map((row) => textOrNull(row.id))
      .filter((id): id is string => Boolean(id));
    const orderProductNames = await loadOrderProductNamesByOrderId(supabase, recentOrderIds);

    const truncated = Boolean(orders.truncated || recharges.truncated || transactions.truncated);
    const warnings = truncated
      ? [`该用户历史明细已超过单次统计上限（${DETAIL_AGGREGATION_MAX_ROWS} 条），累计汇总可能不完整。`]
      : [];

    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email },
      action: "view_sensitive_user_detail",
      module: "users",
      targetType: "user",
      targetId: userId,
      targetLabel: effectiveProfile.email,
      result: "success",
      metadata: {
        modules: ["profile", "orders", "recharges", "balance", "deliveries", "audit"],
        merged_user_count: targetUserIds.length,
      },
    });

    return json({
      profile: effectiveProfile,
      paymentTrustProfile,
      mergedUserIds: linkedScope.mergedGuestIds,
      unmergedGuestBalance: Number(linkedScope.extraBalance.toFixed(6)),
      unmergedGuests: linkedScope.unmergedGuests,
      summary: buildSummary(effectiveProfile, orders.rows, recharges.rows, riskEvents.rows),
      orders: recentOrderRows.map((row) => normalizeOrder(row, orderProductNames.map)),
      recharges: recharges.rows.slice(0, DETAIL_DISPLAY_LIMIT).map(normalizeRecharge),
      balanceTransactions: transactions.rows.slice(0, DETAIL_DISPLAY_LIMIT).map(normalizeBalanceTransaction),
      deliveries: deliveries.rows.map(normalizeDelivery),
      notifications: [],
      statusHistory: statusHistory.rows,
      riskRecords: riskRecords.rows,
      riskEvents: riskEvents.rows.map(normalizeRiskEvent),
      auditLogs: auditLogs.rows,
      truncated,
      warnings,
      errors: compactErrors({
        userManagement: compatibility.error,
        profile: profileResult.error,
        orders: orders.error,
        orderItems: orderProductNames.error,
        recharges: recharges.error,
        balanceTransactions: transactions.error,
        deliveries: deliveries.error,
        statusHistory: statusHistory.error,
        riskRecords: riskRecords.error,
        riskEvents: riskEvents.error,
        auditLogs: auditLogs.error,
      }),
      schemaReady: profileResult.schemaReady && compatibility.schemaReady,
    });
  } catch (error) {
    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email },
      action: "view_user_detail",
      module: "users",
      targetType: "user",
      targetId: userId,
      result: "failed",
      errorMessage: error,
    });
    return json({ error: "用户详情加载失败，请稍后重试。" }, { status: 500 });
  }
}

async function loadProfile(supabase: any, userId: string) {
  const { data, error } = await supabase.from("profiles").select(ADMIN_USER_PROFILE_EXTENDED_SELECT).eq("id", userId).maybeSingle();
  if (!error) return { profile: normalizeProfile(data as Row | null), error: null as string | null, schemaReady: true };

  if (classifyAdminUserProfileSchemaError(error) === "optional_identity_missing") {
    const core = await supabase.from("profiles").select(ADMIN_USER_PROFILE_CORE_SELECT).eq("id", userId).maybeSingle();
    if (!core.error) return { profile: normalizeProfile(core.data as Row | null), error: null as string | null, schemaReady: true };
    if (classifyAdminUserProfileSchemaError(core.error) !== "required_management_missing") {
      return { profile: null, error: "用户资料加载失败，请稍后重试。", schemaReady: false };
    }
  } else if (classifyAdminUserProfileSchemaError(error) !== "required_management_missing") {
    return { profile: null, error: "用户资料加载失败，请稍后重试。", schemaReady: false };
  }

  const legacy = await supabase.from("profiles").select(ADMIN_USER_PROFILE_LEGACY_SELECT).eq("id", userId).maybeSingle();
  if (!legacy.error) return { profile: normalizeProfile(legacy.data as Row | null), error: null as string | null, schemaReady: false };
  return { profile: null, error: "用户资料加载失败，请稍后重试。", schemaReady: false };
}

async function loadUserManagementCompatibility(supabase: any) {
  const { data, error } = await supabase.rpc("get_admin_user_management_compatibility");
  return parseAdminUserManagementCompatibility(data, error);
}

async function resolveSingleGuestIdentity(
  supabase: any,
  serviceClient: ReturnType<typeof getSupabaseServiceRoleClient>,
  profile: NonNullable<ReturnType<typeof normalizeProfile>>
) {
  const rawEmail = profile.email?.trim() ?? "";
  const isGuest = Boolean(rawEmail && isSyntheticGuestEmail(rawEmail));
  if (!isGuest) {
    return { isGuest: false, contactEmail: profile.email };
  }

  let candidate: string | null = null;
  if (serviceClient) {
    try {
      const authRes = await serviceClient.auth.admin.getUserById(profile.id);
      const authUser = !authRes.error ? authRes.data.user : null;
      const metaContact =
        textOrNull(authUser?.app_metadata?.contact_email) ??
        textOrNull(authUser?.user_metadata?.contact_email);
      if (metaContact && CONTACT_EMAIL.test(metaContact) && !isSyntheticGuestEmail(metaContact)) {
        candidate = metaContact;
      }
    } catch {
      // Fallback to orders table below
    }
  }

  if (!candidate) {
    try {
      const { data: orderRows } = await supabase
        .from("orders")
        .select("customer_email")
        .eq("user_id", profile.id)
        .not("customer_email", "is", null)
        .order("created_at", { ascending: false })
        .limit(5);
      for (const row of (orderRows ?? []) as Array<{ customer_email?: string | null }>) {
        const em = textOrNull(row.customer_email);
        if (em && CONTACT_EMAIL.test(em) && !isSyntheticGuestEmail(em)) {
          candidate = em;
          break;
        }
      }
    } catch {
      // Non-fatal
    }
  }

  return {
    isGuest: true,
    contactEmail: candidate,
  };
}

async function resolveSameEmailUserScope(
  supabase: any,
  serviceClient: ReturnType<typeof getSupabaseServiceRoleClient>,
  profile: NonNullable<ReturnType<typeof normalizeProfile>>
) {
  const email = profile.email?.trim().toLowerCase() ?? "";
  if (!email || isSyntheticGuestEmail(email)) {
    return {
      userIds: [profile.id],
      mergedGuestIds: [] as string[],
      extraBalance: 0,
      unmergedGuests: [] as Array<{ id: string; balance: number }>,
    };
  }

  const linkedIds = new Set<string>([profile.id]);
  const mergedGuestIds: string[] = [];
  const unmergedGuests: Array<{ id: string; balance: number }> = [];
  let extraBalance = 0;

  try {
    const escapedEmail = escapeIlikePattern(email);
    // 1. Same-email profiles (case-insensitive, escaped & verified for exact equality)
    const { data: siblingProfiles } = await supabase
      .from("profiles")
      .select("id,email,balance")
      .ilike("email", escapedEmail)
      .limit(20);
    for (const row of (siblingProfiles ?? []) as Array<{ id?: string; email?: string | null; balance?: unknown }>) {
      const rowEmail = String(row.email ?? "").trim().toLowerCase();
      if (rowEmail !== email) continue;
      if (row.id && row.id !== profile.id && !linkedIds.has(row.id)) {
        const bal = Number(finiteNumber(row.balance).toFixed(6));
        linkedIds.add(row.id);
        mergedGuestIds.push(row.id);
        unmergedGuests.push({ id: row.id, balance: bal });
        extraBalance += bal;
      }
    }

    // 2. Guest accounts that checked out using this contact email
    const { data: emailOrders } = await supabase
      .from("orders")
      .select("user_id,customer_email")
      .ilike("customer_email", escapedEmail)
      .not("user_id", "is", null)
      .limit(100);
    const candidateIds = Array.from(
      new Set(
        ((emailOrders ?? []) as Array<{ user_id?: string | null; customer_email?: string | null }>)
          .filter((row) => String(row.customer_email ?? "").trim().toLowerCase() === email)
          .map((row) => String(row.user_id ?? "").trim())
          .filter((id) => Boolean(id) && !linkedIds.has(id))
      )
    );

    if (candidateIds.length > 0) {
      const { data: candidateProfiles } = await supabase
        .from("profiles")
        .select("id,email,balance")
        .in("id", candidateIds);
      for (const row of (candidateProfiles ?? []) as Array<{ id?: string; email?: string | null; balance?: unknown }>) {
        if (!row.id || linkedIds.has(row.id)) continue;
        const candidateEmail = String(row.email ?? "").trim().toLowerCase();
        if (!isSyntheticGuestEmail(candidateEmail) && !GUEST_ACCOUNT_EMAIL.test(candidateEmail)) continue;
        // Verify guest auth contact_email matches when serviceClient is available
        if (serviceClient) {
          const authRes = await serviceClient.auth.admin.getUserById(row.id).catch(() => null);
          const contact = String(
            authRes?.data?.user?.app_metadata?.contact_email ??
              authRes?.data?.user?.user_metadata?.contact_email ??
              ""
          ).trim().toLowerCase();
          if (contact && contact !== email) continue;
        }
        const bal = Number(finiteNumber(row.balance).toFixed(6));
        linkedIds.add(row.id);
        mergedGuestIds.push(row.id);
        unmergedGuests.push({ id: row.id, balance: bal });
        extraBalance += bal;
      }
    }
  } catch {
    // Non-fatal: fall back to primary userId scope
  }

  return {
    userIds: Array.from(linkedIds),
    mergedGuestIds,
    extraBalance,
    unmergedGuests,
  };
}

async function loadPaginatedRowsForUsers(
  supabase: any,
  table: string,
  select: string,
  userIds: string[],
  orderColumn: string
) {
  const result = await selectAllPaginated<Row>(
    (from, to) =>
      supabase
        .from(table)
        .select(select)
        .in("user_id", userIds)
        .order(orderColumn, { ascending: false })
        .range(from, to),
    { pageSize: POSTGREST_PAGE_SIZE, maxRows: DETAIL_AGGREGATION_MAX_ROWS }
  );
  return {
    rows: result.rows,
    truncated: result.truncated,
    error: result.error ? `${table} 读取失败` : null,
  };
}

async function loadRowsByColumnIn(
  supabase: any,
  table: string,
  select: string,
  column: string,
  userIds: string[],
  orderColumn: string
) {
  const { data, error } = await supabase
    .from(table)
    .select(select)
    .in(column, userIds)
    .order(orderColumn, { ascending: false })
    .limit(DETAIL_DISPLAY_LIMIT);
  return { rows: (data ?? []) as Row[], error: error ? `${table} 读取失败` : null };
}

async function loadAuditLogs(supabase: any, userIds: string[]) {
  const { data, error } = await supabase
    .from("admin_audit_logs")
    .select("id,admin_email,action,module,target_type,target_id,target_label,result,created_at,request_id")
    .in("target_id", userIds)
    .eq("target_type", "user")
    .order("created_at", { ascending: false })
    .limit(30);
  return { rows: (data ?? []) as Row[], error: error ? "审计日志读取失败" : null };
}

function normalizeProfile(row: Row | null) {
  if (!row) return null;
  return {
    id: String(row.id ?? ""),
    email: textOrNull(row.email),
    displayName: textOrNull(row.display_name) ?? textOrNull(row.full_name) ?? textOrNull(row.nickname) ?? textOrNull(row.name),
    role: textOrNull(row.role) ?? "user",
    accountStatus: textOrNull(row.account_status) ?? "active",
    riskStatus: textOrNull(row.risk_status) ?? "normal",
    statusReason: textOrNull(row.status_reason),
    riskReason: textOrNull(row.risk_reason),
    balance: finiteNumber(row.balance),
    createdAt: textOrNull(row.created_at),
    updatedAt: textOrNull(row.updated_at),
    lastLoginAt: textOrNull(row.last_login_at),
  };
}

function buildSummary(
  profile: NonNullable<ReturnType<typeof normalizeProfile>>,
  orders: Row[],
  recharges: Row[],
  riskEvents: Row[]
) {
  const paidRecharges = recharges.filter((row) => ["paid", "succeeded"].includes(String(row.status ?? "")));
  const totalRecharge = paidRecharges.reduce(
    (sum, row) => sum + finiteNumber(row.credited_amount ?? row.requested_amount ?? row.amount),
    0
  );
  const paidOrders = orders.filter(
    (row) =>
      String(row.payment_status ?? "").toLowerCase() === "paid" &&
      PAID_SPEND_ORDER_STATUSES.has(String(row.status ?? "").toLowerCase())
  );
  const totalSpend = paidOrders.reduce((sum, row) => sum + finiteNumber(row.total_amount), 0);
  return {
    balance: profile.balance,
    totalRecharge: Number(totalRecharge.toFixed(2)),
    totalSpend: Number(totalSpend.toFixed(2)),
    orderCount: orders.length,
    paidOrderCount: paidOrders.length,
    rechargeCount: recharges.length,
    riskEventCount: riskEvents.length,
  };
}


async function loadOrderProductNamesByOrderId(supabase: SupabaseClient, orderIds: string[]) {
  if (!orderIds.length) {
    return { map: new Map<string, string>(), error: null as string | null };
  }
  const { data, error } = await supabase
    .from("order_items")
    .select("order_id,product_name,sku_title,quantity")
    .in("order_id", orderIds);
  if (error) {
    return { map: new Map<string, string>(), error: "订单商品读取失败" };
  }

  const grouped = new Map<string, Row[]>();
  for (const row of (data ?? []) as Row[]) {
    const orderId = textOrNull(row.order_id);
    if (!orderId) continue;
    const bucket = grouped.get(orderId);
    if (bucket) {
      bucket.push(row);
    } else {
      grouped.set(orderId, [row]);
    }
  }

  const map = new Map<string, string>();
  grouped.forEach((items, orderId) => {
    const summary = formatOrderProductName(items);
    if (summary) map.set(orderId, summary);
  });
  return { map, error: null as string | null };
}

function formatOrderProductName(items: Row[]) {
  const parts: string[] = [];
  for (const item of items) {
    const productName = textOrNull(item.product_name);
    const skuTitle = textOrNull(item.sku_title);
    const quantity = finiteNumber(item.quantity);
    let label = productName ?? skuTitle;
    if (!label) continue;
    if (
      productName &&
      skuTitle &&
      !GENERIC_SKU_TITLES.has(skuTitle.toLowerCase()) &&
      !productName.toLowerCase().includes(skuTitle.toLowerCase())
    ) {
      label = `${productName}（${skuTitle}）`;
    }
    if (quantity > 1) {
      label = `${label} × ${quantity}`;
    }
    parts.push(label);
  }
  return parts.length ? parts.join("、") : null;
}

function normalizeOrder(row: Row, productNameMap?: Map<string, string>) {
  const id = String(row.id ?? "");
  return {
    id,
    orderNo: textOrNull(row.order_no),
    productName: productNameMap?.get(id) ?? null,
    status: textOrNull(row.status) ?? "pending_payment",
    paymentStatus: textOrNull(row.payment_status) ?? "unpaid",
    totalAmount: finiteNumber(row.total_amount),
    currency: textOrNull(row.currency) ?? "CNY",
    deliveryType: textOrNull(row.delivery_type),
    createdAt: textOrNull(row.created_at),
    updatedAt: textOrNull(row.updated_at),
  };
}

function normalizeRecharge(row: Row) {
  return {
    id: String(row.id ?? ""),
    rechargeNo: textOrNull(row.recharge_no),
    channelName: textOrNull(row.channel_name) ?? textOrNull(row.channel_code),
    amount: finiteNumber(row.requested_amount ?? row.amount),
    creditedAmount: finiteNumber(row.credited_amount),
    currency: textOrNull(row.currency) ?? "CNY",
    status: textOrNull(row.status) ?? "pending",
    createdAt: textOrNull(row.created_at),
    paidAt: textOrNull(row.paid_at),
  };
}

function normalizeBalanceTransaction(row: Row) {
  return {
    id: String(row.id ?? ""),
    transactionNo: textOrNull(row.transaction_no),
    businessType: textOrNull(row.business_type),
    businessId: textOrNull(row.business_id),
    direction: textOrNull(row.direction) ?? "credit",
    amount: finiteNumber(row.amount),
    balanceBefore: numberOrNull(row.balance_before),
    balanceAfter: numberOrNull(row.balance_after),
    currency: textOrNull(row.currency) ?? "CNY",
    status: textOrNull(row.status) ?? "completed",
    remark: textOrNull(row.remark),
    createdAt: textOrNull(row.created_at),
  };
}

function normalizeDelivery(row: Row) {
  return {
    id: String(row.id ?? ""),
    orderId: textOrNull(row.order_id),
    orderItemId: textOrNull(row.order_item_id),
    productId: textOrNull(row.product_id),
    deliveryType: textOrNull(row.delivery_type),
    deliveryStatus: textOrNull(row.delivery_status),
    deliveredAt: textOrNull(row.delivered_at),
    viewedAt: textOrNull(row.viewed_at),
    createdAt: textOrNull(row.created_at),
    updatedAt: textOrNull(row.updated_at),
  };
}

function normalizeRiskEvent(row: Row) {
  return {
    id: String(row.id ?? ""),
    ruleCode: textOrNull(row.rule_code),
    riskLevel: textOrNull(row.risk_level) ?? "low",
    riskScore: finiteNumber(row.risk_score),
    recommendedAction: textOrNull(row.recommended_action),
    businessType: textOrNull(row.business_type),
    businessId: textOrNull(row.business_id),
    summary: textOrNull(row.summary),
    status: textOrNull(row.status) ?? "open",
    occurrences: finiteNumber(row.occurrences),
    lastSeenAt: textOrNull(row.last_seen_at),
    createdAt: textOrNull(row.created_at),
  };
}

function compactErrors(input: Record<string, string | null>) {
  return Object.fromEntries(Object.entries(input).filter(([, value]) => Boolean(value)));
}

function textOrNull(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function finiteNumber(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function numberOrNull(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}



