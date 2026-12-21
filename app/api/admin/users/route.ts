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
import { sanitizePostgrestFilterTerm } from "@/lib/security/postgrest-sanitize";
import { chunkArray, selectAllPaginated } from "@/lib/supabase/paginated-select";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { loadAllUserPaymentRiskOverrides } from "@/lib/risk/customer-trust-service";

export const dynamic = "force-dynamic";

const USER_COMPAT_CACHE_TTL_MS = 300_000;
let userCompatCache: { expiresAt: number; value: ReturnType<typeof parseAdminUserManagementCompatibility> } | null = null;

const PAGE_SIZE_DEFAULT = 20;
const MAX_SPEND_SORT_PROFILES = 500;
const GUEST_LOOKUP_BATCH_SIZE = 12;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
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
const PAID_SPEND_ORDER_STATUSES = ["paid", "processing", "delivered", "completed"];
const PAID_SPEND_ORDER_STATUS_SET = new Set(PAID_SPEND_ORDER_STATUSES);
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

  const isSpendSort = sort === "spend_desc" || sort === "spend_asc";
  const from = (page - 1) * pageSize;

  try {
    const [profileResult, compatibility, paymentRiskOverrides] = await Promise.all([
      loadGroupedProfiles(supabase, serviceClient, {
        search, accountStatus, riskStatus, role, registeredFrom, registeredTo, sort,
      }),
      loadUserManagementCompatibility(admin.supabase),
      loadAllUserPaymentRiskOverrides(supabase).catch(() => ({} as Record<string, never>)),
    ]);

    if (!profileResult.ok) {
      return json({ users: [], count: 0, page, pageSize, schemaReady: false, error: profileResult.error }, { status: 503 });
    }

    const normalizedPage = isSpendSort
      ? profileResult.rows.slice(0, MAX_SPEND_SORT_PROFILES)
      : profileResult.rows.slice(from, from + pageSize);
    const pageUserIds = normalizedPage.flatMap(user => [user.id, ...(user.mergedUserIds ?? [])]);
    const paidOrdersResult = await loadPaidOrdersForUsers(supabase, pageUserIds);
    let usersWithSpend = attachUserSpendMetrics(normalizedPage, paidOrdersResult.rows);
    let truncated = false;

    if (isSpendSort) {
      truncated = profileResult.totalCount > MAX_SPEND_SORT_PROFILES;
      const ts = (iso: string | null | undefined) => {
        if (!iso) return 0;
        const ms = Date.parse(iso);
        return Number.isFinite(ms) ? ms : 0;
      };
      usersWithSpend.sort((a, b) => {
        const diff =
          sort === "spend_desc"
            ? (Number(b.totalSpend) || 0) - (Number(a.totalSpend) || 0)
            : (Number(a.totalSpend) || 0) - (Number(b.totalSpend) || 0);
        return diff !== 0 ? diff : ts(b.createdAt) - ts(a.createdAt);
      });
      usersWithSpend = usersWithSpend.slice(from, from + pageSize);
    }

    const pageUsers = usersWithSpend.map((user) => ({
      ...user,
      paymentRiskOverride: paymentRiskOverrides[user.id] ?? null,
    }));

    return json({
      users: pageUsers,
      count: profileResult.totalCount,
      page,
      pageSize,
      filters: { accountStatus, riskStatus, role, sort },
      truncated,
      warnings: truncated
        ? [`按消费排序仅在最新 ${MAX_SPEND_SORT_PROFILES} 条匹配用户中计算。`]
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
  total_amount: number;
  status: string;
  payment_status: string;
};

async function loadPaidOrdersForUsers(
  supabase: any,
  userIds: string[]
): Promise<{ rows: PaidOrderSpendRow[] }> {
  const rows: PaidOrderSpendRow[] = [];
  for (const ids of chunkArray(userIds, 100)) {
    const result = await selectAllPaginated<PaidOrderSpendRow>(
      (start, end) => supabase.from("orders")
        .select("id,user_id,total_amount,status,payment_status")
        .in("user_id", ids)
        .eq("payment_status", "paid")
        .in("status", PAID_SPEND_ORDER_STATUSES)
        .order("id")
        .range(start, end)
    );
    if (result.error || result.truncated) throw new Error("PAID_ORDERS_LOOKUP_FAILED");
    rows.push(...result.rows);
  }
  return { rows };
}

function attachUserSpendMetrics(users: NormalizedUser[], paidOrders: PaidOrderSpendRow[]): NormalizedUser[] {
  const ordersByUserId = new Map<string, PaidOrderSpendRow[]>();

  for (const order of paidOrders) {
    if (order.payment_status !== "paid" || !PAID_SPEND_ORDER_STATUS_SET.has(order.status)) continue;
    if (order.user_id) {
      const list = ordersByUserId.get(order.user_id);
      if (list) list.push(order);
      else ordersByUserId.set(order.user_id, [order]);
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
        totalSpend += finiteNumber(ord.total_amount);
        paidOrderCount += 1;
      }
    };

    addOrders(ordersByUserId.get(user.id));
    for (const gid of user.mergedUserIds ?? user.mergedGuestIds ?? []) {
      addOrders(ordersByUserId.get(gid));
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
  contacts: Map<string, string>
) {
  const guests = users.flatMap((user, index) =>
    user.role === "user" && user.email && GUEST_ACCOUNT_EMAIL.test(user.email)
      ? [{ user, index }]
      : []
  );

  for (let offset = 0; offset < guests.length; offset += GUEST_LOOKUP_BATCH_SIZE) {
    const batch = guests.slice(offset, offset + GUEST_LOOKUP_BATCH_SIZE);
    const results = service
      ? await Promise.allSettled(batch.map(({ user }) => contacts.has(user.id) ? null : service.auth.admin.getUserById(user.id)))
      : [];

    batch.forEach(({ user, index }, position) => {
      const result = results[position];
      const authUser = result?.status === "fulfilled" && result.value && !result.value.error ? result.value.data.user : null;
      const contact = authUser?.id === user.id &&
        authUser.email?.toLowerCase() === user.email?.toLowerCase() &&
        authUser.user_metadata?.is_guest === true
        ? textOrNull(authUser.user_metadata.contact_email)
        : null;
      const fallbackOrderEmail = contacts.get(user.id) ?? null;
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

type ProfilePageLoadInput = {
  search: string;
  accountStatus: string;
  riskStatus: string;
  role: string;
  registeredFrom: string | null;
  registeredTo: string | null;
  sort: string;
  rangeFrom: number;
  rangeTo: number;
};

// Group before slicing the requested page so a guest and their registered
// contact cannot land on separate pages or inflate the result count.
async function loadGroupedProfiles(
  supabase: any,
  service: ReturnType<typeof getSupabaseServiceRoleClient>,
  input: Omit<ProfilePageLoadInput, "rangeFrom" | "rangeTo">
) {
  const rows: NormalizedUser[] = [];
  let schemaReady = true;
  const batchSize = 500;
  const search = input.search.toLowerCase();
  const searchById = UUID_PATTERN.test(search);
  for (let offset = 0; ; offset += batchSize) {
    const batch = await loadPagedProfiles(supabase, {
      ...input, search: searchById ? search : "", rangeFrom: offset, rangeTo: offset + batchSize - 1,
    });
    if (!batch.ok) return batch;
    schemaReady = schemaReady && batch.schemaReady;
    const profiles = batch.rows.map(normalizeProfile);
    const guestIds = profiles.filter(user => user.email && GUEST_ACCOUNT_EMAIL.test(user.email)).map(user => user.id);
    const contacts = new Map<string, string>();
    for (const ids of chunkArray(guestIds, 100)) {
      const orders = await selectAllPaginated<{user_id: string; customer_email: string}>(
        (start, end) => supabase.from("orders").select("user_id,customer_email")
          .in("user_id", ids).not("customer_email", "is", null)
          .order("created_at", { ascending: false }).order("id").range(start, end)
      );
      if (orders.error || orders.truncated) throw new Error("GUEST_CONTACT_LOOKUP_FAILED");
      for (const order of orders.rows) {
        const email = order.customer_email.trim().toLowerCase();
        if (!contacts.has(order.user_id) && CONTACT_EMAIL.test(email) && !GUEST_ACCOUNT_EMAIL.test(email)) {
          contacts.set(order.user_id, email);
        }
      }
    }
    rows.push(...await resolveGuestContacts(profiles, service, contacts));
    if (offset + batch.rows.length >= batch.totalCount || !batch.rows.length) break;
  }
  const grouped = mergeSameEmailUsers(rows);
  const filtered = !search || searchById ? grouped : grouped.filter(user =>
    [user.email, user.displayName].some(value => value?.toLowerCase().includes(search))
  );
  return { ok: true as const, rows: filtered, totalCount: filtered.length, schemaReady };
}

async function loadPagedProfiles(supabase: any, input: ProfilePageLoadInput) {
  const extended = await runPagedProfileQuery(supabase, ADMIN_USER_PROFILE_EXTENDED_SELECT, input, "extended");
  if (!extended.error) {
    return { ok: true as const, rows: extended.rows, totalCount: extended.totalCount, schemaReady: true };
  }

  if (classifyAdminUserProfileSchemaError(extended.error) === "optional_identity_missing") {
    const core = await runPagedProfileQuery(supabase, ADMIN_USER_PROFILE_CORE_SELECT, input, "core");
    if (!core.error) {
      return { ok: true as const, rows: core.rows, totalCount: core.totalCount, schemaReady: true };
    }
    if (classifyAdminUserProfileSchemaError(core.error) !== "required_management_missing") {
      return { ok: false as const, rows: [], totalCount: 0, schemaReady: false, error: "用户资料读取失败，请稍后重试。" };
    }
  } else if (classifyAdminUserProfileSchemaError(extended.error) !== "required_management_missing") {
    return { ok: false as const, rows: [], totalCount: 0, schemaReady: false, error: "用户资料读取失败，请稍后重试。" };
  }

  if (input.accountStatus !== "all" || input.riskStatus !== "all" || input.sort === "recent_activity") {
    return {
      ok: false as const,
      rows: [],
      totalCount: 0,
      schemaReady: false,
      error: "当前数据库缺少所选筛选或排序需要的用户管理字段。",
    };
  }
  const legacy = await runPagedProfileQuery(supabase, ADMIN_USER_PROFILE_LEGACY_SELECT, input, "legacy");
  if (!legacy.error) {
    return { ok: true as const, rows: legacy.rows, totalCount: legacy.totalCount, schemaReady: false };
  }
  return { ok: false as const, rows: [], totalCount: 0, schemaReady: false, error: "用户资料读取失败，请稍后重试。" };
}

async function runPagedProfileQuery(
  supabase: any,
  select: string,
  input: ProfilePageLoadInput,
  tier: "extended" | "core" | "legacy"
) {
  let query = supabase.from("profiles").select(select, { count: "exact" });

  if (input.role !== "all") {
    query = query.eq("role", input.role);
  }
  if (tier !== "legacy") {
    if (input.accountStatus !== "all") {
      query = query.eq("account_status", input.accountStatus);
    }
    if (input.riskStatus !== "all") {
      query = query.eq("risk_status", input.riskStatus);
    }
  }
  if (input.registeredFrom) {
    query = query.gte("created_at", input.registeredFrom);
  }
  if (input.registeredTo) {
    query = query.lte("created_at", input.registeredTo);
  }
  if (input.search) {
    const safeTerm = sanitizePostgrestFilterTerm(input.search, 120);
    if (safeTerm) {
      const orClauses: string[] = [`email.ilike.%${safeTerm}%`];
      if (UUID_PATTERN.test(safeTerm)) {
        orClauses.unshift(`id.eq.${safeTerm}`);
      }
      if (tier === "extended") {
        orClauses.push(
          `display_name.ilike.%${safeTerm}%`,
          `full_name.ilike.%${safeTerm}%`,
          `nickname.ilike.%${safeTerm}%`,
          `name.ilike.%${safeTerm}%`
        );
      }
      query = query.or(orClauses.join(","));
    }
  }

  if (input.sort === "oldest") {
    query = query.order("created_at", { ascending: true });
  } else if (input.sort === "recent_activity" && tier !== "legacy") {
    query = query.order("last_login_at", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false });
  } else if (input.sort === "balance_desc") {
    query = query.order("balance", { ascending: false }).order("created_at", { ascending: false });
  } else if (input.sort === "balance_asc") {
    query = query.order("balance", { ascending: true }).order("created_at", { ascending: false });
  } else {
    query = query.order("created_at", { ascending: false });
  }

  const { data, error, count } = await query.order("id").range(input.rangeFrom, input.rangeTo);
  return {
    rows: Array.isArray(data) ? (data as ProfileRow[]) : [],
    totalCount: typeof count === "number" ? count : Array.isArray(data) ? data.length : 0,
    error,
  };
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
