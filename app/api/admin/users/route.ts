import { NextResponse } from "next/server";

import { requireApiSuperAdmin } from "@/lib/admin/api-auth";
import { mergeSameEmailUsers, type DedupableAdminUser } from "@/lib/admin/user-dedup";
import {
  ADMIN_USER_PROFILE_CORE_SELECT,
  ADMIN_USER_PROFILE_EXTENDED_SELECT,
  ADMIN_USER_PROFILE_LEGACY_SELECT,
  classifyAdminUserProfileSchemaError,
  parseAdminUserManagementCompatibility,
} from "@/lib/admin/user-management-compatibility.mjs";
import { POSTGREST_PAGE_SIZE, selectAllPaginated } from "@/lib/supabase/paginated-select";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { loadAllUserPaymentRiskOverrides } from "@/lib/risk/customer-trust-service";

export const dynamic = "force-dynamic";

const USER_COMPAT_CACHE_TTL_MS = 300_000;
let userCompatCache: { expiresAt: number; value: ReturnType<typeof parseAdminUserManagementCompatibility> } | null = null;

const PAGE_SIZE_DEFAULT = 20;
const MAX_PROFILE_ROWS = 20_000;
const GUEST_LOOKUP_BATCH_SIZE = 12;
const GUEST_ACCOUNT_EMAIL = /^guest_[0-9a-f_]+@guest\.jianlian\.shop$|@guest\.jianlian\.shop$/i;
const CONTACT_EMAIL = /^[^\s@%\\]+@[^\s@%\\]+\.[^\s@%\\]+$/;
const ACCOUNT_STATUSES = new Set(["active", "restricted", "suspended", "disabled"]);
const RISK_STATUSES = new Set(["normal", "watch", "high_risk", "blocked"]);
const ROLES = new Set(["user", "admin"]);
const SORTS = new Set([
  "newest",
  "oldest",
  "recent_activity",
  "balance_desc",
  "balance_asc",
  "spend_desc",
  "spend_asc",
]);
const PAID_SPEND_ORDER_STATUSES = new Set(["paid", "processing", "delivered", "completed"]);
type ProfileRow = Record<string, unknown>;
type NormalizedUser = DedupableAdminUser;

function json(body: unknown, init?: ResponseInit) {
  return NextResponse.json(body, init);
}

async function requireSuperAdmin() {
  const admin = await requireApiSuperAdmin();
  if (!admin.ok) return admin;
  return admin;
}

export async function GET(request: Request) {
  const admin = await requireSuperAdmin();
  if (!admin.ok) return admin.response;
  const serviceClient = getSupabaseServiceRoleClient();
  const supabase = serviceClient ?? admin.supabase;
  const url = new URL(request.url);
  const page = positiveInteger(url.searchParams.get("page"), 1);
  const pageSize = Math.min(100, positiveInteger(url.searchParams.get("pageSize"), PAGE_SIZE_DEFAULT));
  const search = sanitizeSearch(url.searchParams.get("search"));
  const requestedStatus = url.searchParams.get("status") ?? url.searchParams.get("accountStatus") ?? "all";
  const requestedRisk = url.searchParams.get("risk") ?? url.searchParams.get("riskStatus") ?? "all";
  const requestedRole = url.searchParams.get("role") ?? "all";
  const accountStatus = ACCOUNT_STATUSES.has(requestedStatus) ? requestedStatus : "all";
  const riskStatus = RISK_STATUSES.has(requestedRisk) ? requestedRisk : "all";
  const role = ROLES.has(requestedRole) ? requestedRole : "all";
  const registeredFrom = validDate(url.searchParams.get("registeredFrom"), false);
  const registeredTo = validDate(url.searchParams.get("registeredTo"), true);
  const requestedSort = url.searchParams.get("sort") ?? "newest";
  const sort = SORTS.has(requestedSort) ? requestedSort : "newest";

  try {
    const [profileResult, compatibility, paidOrdersResult, paymentRiskOverrides] = await Promise.all([
      loadAllProfiles(supabase, {
        accountStatus,
        riskStatus,
        sort,
      }),
      loadUserManagementCompatibility(admin.supabase),
      loadAllPaidOrdersForSpend(supabase),
      loadAllUserPaymentRiskOverrides(supabase).catch(() => ({} as Record<string, never>)),
    ]);
    if (!profileResult.ok) {
      return json({ users: [], count: 0, page, pageSize, schemaReady: false, error: profileResult.error }, { status: 503 });
    }

    const resolvedUsers = await resolveGuestContacts(profileResult.rows.map(normalizeProfile), serviceClient, paidOrdersResult.rows);
    const deduplicatedUsers = mergeSameEmailUsers(resolvedUsers);
    const enrichedUsers = attachUserSpendMetrics(deduplicatedUsers, paidOrdersResult.rows);

    const filteredUsers = filterAndSortUsers(enrichedUsers, {
      search,
      accountStatus,
      riskStatus,
      role,
      registeredFrom,
      registeredTo,
      sort,
    });

    const totalCount = filteredUsers.length;
    const from = (page - 1) * pageSize;
    const pageUsers = filteredUsers.slice(from, from + pageSize).map((user) => ({
      ...user,
      paymentRiskOverride: paymentRiskOverrides[user.id] ?? null,
    }));

    return json({
      users: pageUsers,
      count: totalCount,
      page,
      pageSize,
      filters: { accountStatus, riskStatus, role, sort },
      truncated: profileResult.truncated,
      warnings: profileResult.truncated
        ? [`用户总数已达到单次聚合上限（${MAX_PROFILE_ROWS} 条），统计与搜索结果可能不完整。`]
        : [],
      schemaReady: profileResult.schemaReady && compatibility.schemaReady,
      errors: compactErrors({
        userManagement: compatibility.error,
      }),
    });
  } catch (error) {
    console.error("[Admin Users] list failed", error);
    return json({ users: [], count: 0, page, pageSize, error: "用户列表加载失败，请稍后重试。" }, { status: 500 });
  }
}

type PaidOrderSpendRow = {
  id: string;
  user_id: string | null;
  customer_email: string | null;
  total_amount: number;
  status: string;
  payment_status: string;
};

async function loadAllPaidOrdersForSpend(supabase: any): Promise<{ rows: PaidOrderSpendRow[] }> {
  try {
    const result = await selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        supabase
          .from("orders")
          .select("id,user_id,customer_email,total_amount,status,payment_status")
          .eq("payment_status", "paid")
          .order("created_at", { ascending: false })
          .range(from, to),
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: 50_000 }
    );
    if (result.error) return { rows: [] };
    const rows: PaidOrderSpendRow[] = result.rows.map((r) => ({
      id: String(r.id ?? ""),
      user_id: textOrNull(r.user_id),
      customer_email: textOrNull(r.customer_email)?.toLowerCase() ?? null,
      total_amount: finiteNumber(r.total_amount),
      status: String(r.status ?? "").toLowerCase(),
      payment_status: String(r.payment_status ?? "").toLowerCase(),
    }));
    return { rows };
  } catch {
    return { rows: [] };
  }
}

function attachUserSpendMetrics(users: NormalizedUser[], paidOrders: PaidOrderSpendRow[]): NormalizedUser[] {
  const ordersByUserId = new Map<string, PaidOrderSpendRow[]>();
  const ordersByEmail = new Map<string, PaidOrderSpendRow[]>();

  for (const order of paidOrders) {
    if (order.payment_status !== "paid" || !PAID_SPEND_ORDER_STATUSES.has(order.status)) continue;
    if (order.user_id) {
      const list = ordersByUserId.get(order.user_id);
      if (list) list.push(order);
      else ordersByUserId.set(order.user_id, [order]);
    }
    if (order.customer_email && !GUEST_ACCOUNT_EMAIL.test(order.customer_email)) {
      const list = ordersByEmail.get(order.customer_email);
      if (list) list.push(order);
      else ordersByEmail.set(order.customer_email, [order]);
    }
  }

  return users.map((user) => {
    const seenOrderIds = new Set<string>();
    let totalSpend = 0;
    let paidOrderCount = 0;

    const addOrders = (list?: PaidOrderSpendRow[]) => {
      if (!list) return;
      for (const ord of list) {
        if (!ord.id || seenOrderIds.has(ord.id)) continue;
        seenOrderIds.add(ord.id);
        totalSpend += ord.total_amount;
        paidOrderCount += 1;
      }
    };

    addOrders(ordersByUserId.get(user.id));
    for (const gid of user.mergedUserIds ?? user.mergedGuestIds ?? []) {
      addOrders(ordersByUserId.get(gid));
    }
    const emailKey = user.email?.trim().toLowerCase() ?? "";
    if (emailKey && !GUEST_ACCOUNT_EMAIL.test(emailKey)) {
      addOrders(ordersByEmail.get(emailKey));
    }

    return {
      ...user,
      totalSpend: Number(totalSpend.toFixed(2)),
      paidOrderCount,
    };
  });
}

async function resolveGuestContacts(
  users: NormalizedUser[],
  service: ReturnType<typeof getSupabaseServiceRoleClient>,
  paidOrders: PaidOrderSpendRow[] = []
) {
  const orderEmailByUserId = new Map<string, string>();
  for (const ord of paidOrders) {
    if (ord.user_id && ord.customer_email && CONTACT_EMAIL.test(ord.customer_email) && !GUEST_ACCOUNT_EMAIL.test(ord.customer_email)) {
      if (!orderEmailByUserId.has(ord.user_id)) orderEmailByUserId.set(ord.user_id, ord.customer_email);
    }
  }

  const guests = users.flatMap((user, index) =>
    user.role === "user" && user.email && GUEST_ACCOUNT_EMAIL.test(user.email)
      ? [{ user, index }]
      : []
  );

  for (let offset = 0; offset < guests.length; offset += GUEST_LOOKUP_BATCH_SIZE) {
    const batch = guests.slice(offset, offset + GUEST_LOOKUP_BATCH_SIZE);
    const results = service
      ? await Promise.allSettled(batch.map(({ user }) => service.auth.admin.getUserById(user.id)))
      : [];

    batch.forEach(({ user, index }, position) => {
      const result = results[position];
      const authUser = result?.status === "fulfilled" && !result.value.error ? result.value.data.user : null;
      const contact = authUser?.id === user.id &&
        authUser.email?.toLowerCase() === user.email?.toLowerCase() &&
        authUser.user_metadata?.is_guest === true
        ? textOrNull(authUser.user_metadata.contact_email)
        : null;
      const fallbackOrderEmail = orderEmailByUserId.get(user.id) ?? null;
      const candidate = contact || fallbackOrderEmail;
      const email = candidate && candidate.length <= 160 &&
        CONTACT_EMAIL.test(candidate) && !candidate.toLowerCase().endsWith("@guest.jianlian.shop")
        ? candidate
        : null;
      users[index] = { ...user, email, isGuest: true };
    });
  }
  return users;
}

function filterAndSortUsers(
  users: NormalizedUser[],
  input: {
    search: string;
    accountStatus: string;
    riskStatus: string;
    role: string;
    registeredFrom: string | null;
    registeredTo: string | null;
    sort: string;
  }
) {
  const searchLower = input.search.trim().toLowerCase();
  const fromMs = input.registeredFrom ? Date.parse(input.registeredFrom) : null;
  const toMs = input.registeredTo ? Date.parse(input.registeredTo) : null;

  const filtered = users.filter((user) => {
    if (input.accountStatus !== "all" && user.accountStatus !== input.accountStatus) return false;
    if (input.riskStatus !== "all" && user.riskStatus !== input.riskStatus) return false;
    if (input.role !== "all" && user.role !== input.role) return false;

    if (fromMs !== null || toMs !== null) {
      const createdMs = user.createdAt ? Date.parse(user.createdAt) : Number.NaN;
      if (!Number.isFinite(createdMs)) return false;
      if (fromMs !== null && createdMs < fromMs) return false;
      if (toMs !== null && createdMs > toMs) return false;
    }

    if (searchLower) {
      const idMatch = user.id.toLowerCase().includes(searchLower) ||
        Boolean(user.mergedGuestIds?.some((gid) => gid.toLowerCase().includes(searchLower)));
      const emailMatch = (user.email ?? "").toLowerCase().includes(searchLower);
      const nameMatch = (user.displayName ?? "").toLowerCase().includes(searchLower);
      if (!idMatch && !emailMatch && !nameMatch) return false;
    }

    return true;
  });

  const ts = (iso: string | null | undefined) => {
    if (!iso) return 0;
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? ms : 0;
  };

  filtered.sort((a, b) => {
    if (input.sort === "oldest") {
      return ts(a.createdAt) - ts(b.createdAt);
    }
    if (input.sort === "recent_activity") {
      const loginDiff = ts(b.lastLoginAt) - ts(a.lastLoginAt);
      return loginDiff !== 0 ? loginDiff : ts(b.createdAt) - ts(a.createdAt);
    }
    if (input.sort === "balance_desc") {
      const diff = (Number(b.balance) || 0) - (Number(a.balance) || 0);
      return diff !== 0 ? diff : ts(b.createdAt) - ts(a.createdAt);
    }
    if (input.sort === "balance_asc") {
      const diff = (Number(a.balance) || 0) - (Number(b.balance) || 0);
      return diff !== 0 ? diff : ts(b.createdAt) - ts(a.createdAt);
    }
    if (input.sort === "spend_desc") {
      const diff = (Number(b.totalSpend) || 0) - (Number(a.totalSpend) || 0);
      return diff !== 0 ? diff : ts(b.createdAt) - ts(a.createdAt);
    }
    if (input.sort === "spend_asc") {
      const diff = (Number(a.totalSpend) || 0) - (Number(b.totalSpend) || 0);
      return diff !== 0 ? diff : ts(b.createdAt) - ts(a.createdAt);
    }
    return ts(b.createdAt) - ts(a.createdAt);
  });

  return filtered;
}

type ProfileLoadInput = {
  accountStatus: string;
  riskStatus: string;
  sort: string;
};

async function loadAllProfiles(supabase: any, input: ProfileLoadInput) {
  const extended = await runAllProfileQuery(supabase, ADMIN_USER_PROFILE_EXTENDED_SELECT);
  if (!extended.error) return { ok: true as const, rows: extended.rows, truncated: extended.truncated, schemaReady: true };

  if (classifyAdminUserProfileSchemaError(extended.error) === "optional_identity_missing") {
    const core = await runAllProfileQuery(supabase, ADMIN_USER_PROFILE_CORE_SELECT);
    if (!core.error) return { ok: true as const, rows: core.rows, truncated: core.truncated, schemaReady: true };
    if (classifyAdminUserProfileSchemaError(core.error) !== "required_management_missing") {
      return { ok: false as const, rows: [], truncated: false, schemaReady: false, error: "用户资料读取失败，请稍后重试。" };
    }
  } else if (classifyAdminUserProfileSchemaError(extended.error) !== "required_management_missing") {
    return { ok: false as const, rows: [], truncated: false, schemaReady: false, error: "用户资料读取失败，请稍后重试。" };
  }

  if (input.accountStatus !== "all" || input.riskStatus !== "all" || input.sort === "recent_activity") {
    return { ok: false as const, rows: [], truncated: false, schemaReady: false, error: "当前数据库缺少所选筛选或排序需要的用户管理字段。" };
  }
  const legacy = await runAllProfileQuery(supabase, ADMIN_USER_PROFILE_LEGACY_SELECT);
  if (!legacy.error) return { ok: true as const, rows: legacy.rows, truncated: legacy.truncated, schemaReady: false };
  return { ok: false as const, rows: [], truncated: false, schemaReady: false, error: "用户资料读取失败，请稍后重试。" };
}

async function runAllProfileQuery(supabase: any, select: string) {
  const result = await selectAllPaginated<ProfileRow>(
    (from, to) =>
      supabase
        .from("profiles")
        .select(select)
        .order("created_at", { ascending: false })
        .range(from, to),
    { pageSize: POSTGREST_PAGE_SIZE, maxRows: MAX_PROFILE_ROWS }
  );
  return { rows: result.rows, truncated: result.truncated, error: result.error };
}

async function loadUserManagementCompatibility(supabase: any) {
  if (userCompatCache && userCompatCache.expiresAt > Date.now()) {
    return userCompatCache.value;
  }
  const { data, error } = await supabase.rpc("get_admin_user_management_compatibility");
  const parsed = parseAdminUserManagementCompatibility(data, error);
  if (!error) {
    userCompatCache = { expiresAt: Date.now() + USER_COMPAT_CACHE_TTL_MS, value: parsed };
  }
  return parsed;
}

function normalizeProfile(row: ProfileRow): NormalizedUser {
  return {
    id: String(row.id ?? ""),
    email: textOrNull(row.email),
    displayName: textOrNull(row.display_name) ?? textOrNull(row.full_name) ?? textOrNull(row.nickname) ?? textOrNull(row.name),
    role: textOrNull(row.role) ?? "user",
    accountStatus: textOrNull(row.account_status) ?? "active",
    riskStatus: textOrNull(row.risk_status) ?? "normal",
    balance: finiteNumber(row.balance),
    createdAt: textOrNull(row.created_at),
    updatedAt: textOrNull(row.updated_at),
    lastLoginAt: textOrNull(row.last_login_at),
    statusReason: textOrNull(row.status_reason),
    riskReason: textOrNull(row.risk_reason),
  };
}

function compactErrors(input: Record<string, string | null>) {
  return Object.fromEntries(Object.entries(input).filter(([, value]) => Boolean(value)));
}

function positiveInteger(value: string | null, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function sanitizeSearch(value: string | null) {
  return (value ?? "").trim().replace(/[^\p{L}\p{N}@._+\-\s]/gu, "").slice(0, 120);
}

function validDate(value: string | null, endOfDay: boolean) {
  if (!value) return null;
  const date = new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function textOrNull(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function finiteNumber(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}
