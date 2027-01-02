import { NextResponse } from "next/server";

import { requireApiSuperAdmin } from "@/lib/admin/api-auth";
import { resolveAdminDateRangeBounds } from "@/lib/admin/date-range";
import { mergeSameEmailUsers, type DedupableAdminUser } from "@/lib/admin/user-dedup";
import {
  ADMIN_USER_PROFILE_CORE_SELECT,
  ADMIN_USER_PROFILE_EXTENDED_SELECT,
  ADMIN_USER_PROFILE_LEGACY_SELECT,
  classifyAdminUserProfileSchemaError,
  parseAdminUserManagementCompatibility,
} from "@/lib/admin/user-management-compatibility.mjs";
import { sanitizePostgrestFilterTerm } from "@/lib/security/postgrest-sanitize";
import { chunkArray } from "@/lib/supabase/paginated-select";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { loadAllUserPaymentRiskOverrides } from "@/lib/risk/customer-trust-service";

export const dynamic = "force-dynamic";

const USER_COMPAT_CACHE_TTL_MS = 300_000;
let userCompatCache: { expiresAt: number; value: ReturnType<typeof parseAdminUserManagementCompatibility> } | null = null;

const PAGE_SIZE_DEFAULT = 20;
const MAX_SPEND_SORT_PROFILES = 1000;
const GUEST_LOOKUP_BATCH_SIZE = 12;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GUEST_ACCOUNT_EMAIL = /^guest_[0-9a-f_]+@guest\.jianlian\.shop$|@guest\.jianlian\.shop$/i;
const CONTACT_EMAIL = /^[^\s@%\\]+@[^\s@%\\]+\.[^\s@%\\]+$/;
const ACCOUNT_STATUSES = new Set(["active", "restricted", "suspended", "disabled"]);
const RISK_STATUSES = new Set(["normal", "watch", "high_risk", "blocked"]);
const ROLES = new Set(["user", "admin"]);
const AMOUNT_RANGES = new Set(["all", "positive", "gte_50", "gte_200", "gte_500", "zero"]);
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
  const { startIso: registeredFromIso, endIso: registeredToIso } = resolveAdminDateRangeBounds(
    url.searchParams.get("registeredFrom"),
    url.searchParams.get("registeredTo")
  );
  const registeredFrom = registeredFromIso ?? null;
  const registeredTo = registeredToIso ?? null;
  const requestedBalanceRange = url.searchParams.get("balanceRange") ?? "all";
  const requestedSpendRange = url.searchParams.get("spendRange") ?? "all";
  const balanceRange = AMOUNT_RANGES.has(requestedBalanceRange) ? requestedBalanceRange : "all";
  const spendRange = AMOUNT_RANGES.has(requestedSpendRange) ? requestedSpendRange : "all";
  const requestedSort = url.searchParams.get("sort") ?? "newest";
  const sort = SORTS.has(requestedSort) ? requestedSort : "newest";

  const isSpendSort = sort === "spend_desc" || sort === "spend_asc";
  const needsSpendWindow = isSpendSort || spendRange !== "all";
  const from = (page - 1) * pageSize;

  try {
    // DB-level filtering & pagination (.range + count:"exact") instead of pulling 20k profiles + 50k orders.
    const rangeFrom = needsSpendWindow ? 0 : from;
    const rangeTo = needsSpendWindow ? MAX_SPEND_SORT_PROFILES - 1 : from + pageSize - 1;

    const [profileResult, compatibility, paymentRiskOverrides] = await Promise.all([
      loadPagedProfiles(supabase, {
        search,
        accountStatus,
        riskStatus,
        role,
        balanceRange,
        registeredFrom,
        registeredTo,
        sort,
        rangeFrom,
        rangeTo,
      }),
      loadUserManagementCompatibility(admin.supabase),
      loadAllUserPaymentRiskOverrides(supabase).catch(() => ({} as Record<string, never>)),
    ]);

    if (!profileResult.ok) {
      return json({ users: [], count: 0, page, pageSize, schemaReady: false, error: profileResult.error }, { status: 503 });
    }

    const normalizedPage = profileResult.rows.map(normalizeProfile);
    const pageUserIds = normalizedPage.map((u) => u.id).filter(Boolean);
    const pageEmails = Array.from(
      new Set(
        normalizedPage
          .map((u) => u.email?.trim().toLowerCase() ?? "")
          .filter((email) => Boolean(email) && !GUEST_ACCOUNT_EMAIL.test(email))
      )
    );

    // Fetch paid order metrics ONLY for the users on this page (<= 20 users, or bounded spend window).
    const paidOrdersResult = await loadPaidOrdersForUsers(supabase, pageUserIds, pageEmails);

    let truncated = false;
    let totalCount = profileResult.totalCount;
    let pageUsersBase: NormalizedUser[];

    if (needsSpendWindow) {
      // Compute spend filtering & sorting BEFORE expensive Auth Admin getUserById lookups
      // so we only ever call resolveGuestContacts for the final <= pageSize users.
      let windowed = attachUserSpendMetrics(normalizedPage, paidOrdersResult.rows);
      truncated = profileResult.totalCount > MAX_SPEND_SORT_PROFILES;
      if (spendRange !== "all") {
        windowed = windowed.filter((user) =>
          matchesAmountRange(Number(user.totalSpend) || 0, spendRange)
        );
        totalCount = windowed.length;
      } else if (truncated) {
        totalCount = windowed.length;
      }
      if (isSpendSort) {
        const ts = (iso: string | null | undefined) => {
          if (!iso) return 0;
          const ms = Date.parse(iso);
          return Number.isFinite(ms) ? ms : 0;
        };
        windowed.sort((a, b) => {
          const diff =
            sort === "spend_desc"
              ? (Number(b.totalSpend) || 0) - (Number(a.totalSpend) || 0)
              : (Number(a.totalSpend) || 0) - (Number(b.totalSpend) || 0);
          return diff !== 0 ? diff : ts(b.createdAt) - ts(a.createdAt);
        });
      }
      const sliced = windowed.slice(from, from + pageSize);
      const resolved = await resolveGuestContacts(sliced, serviceClient, paidOrdersResult.rows);
      const grouped = await groupPageContacts(supabase, resolved, paidOrdersResult.rows, {
        allowCrossPage: false,
        includeLinked: !UUID_PATTERN.test(search) && balanceRange === "all" && accountStatus === "all" && riskStatus === "all" && !registeredFrom && !registeredTo,
      });
      pageUsersBase = attachUserSpendMetrics(grouped, paidOrdersResult.rows);
    } else {
      const resolved = await resolveGuestContacts(normalizedPage, serviceClient, paidOrdersResult.rows);
      const grouped = await groupPageContacts(supabase, resolved, paidOrdersResult.rows, {
        allowCrossPage: balanceRange === "all" && !search && accountStatus === "all" && riskStatus === "all" && !registeredFrom && !registeredTo,
        includeLinked: !UUID_PATTERN.test(search) && balanceRange === "all" && accountStatus === "all" && riskStatus === "all" && !registeredFrom && !registeredTo,
      });
      pageUsersBase = attachUserSpendMetrics(grouped, paidOrdersResult.rows);
    }

    const pageUsers = pageUsersBase.map((user) => ({
      ...user,
      paymentRiskOverride: paymentRiskOverrides[user.id] ?? null,
    }));

    return json({
      users: pageUsers,
      count: totalCount,
      page,
      pageSize,
      filters: { accountStatus, riskStatus, role, balanceRange, spendRange, sort },
      truncated,
      warnings: truncated
        ? [`按消费筛选或排序仅在最新 ${MAX_SPEND_SORT_PROFILES} 条匹配用户中计算。`]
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

async function loadPaidOrdersForUsers(
  supabase: any,
  userIds: string[],
  emails: string[]
): Promise<{ rows: PaidOrderSpendRow[] }> {
  if (userIds.length === 0 && emails.length === 0) return { rows: [] };
  const PAGE = 1000;
  const MAX_PAGES_PER_CHUNK = 10;

  async function fetchChunk(column: "user_id" | "customer_email", values: string[]) {
    const collected: Record<string, unknown>[] = [];
    for (let pageIndex = 0; pageIndex < MAX_PAGES_PER_CHUNK; pageIndex++) {
      const from = pageIndex * PAGE;
      const to = from + PAGE - 1;
      const res = await supabase
        .from("orders")
        .select("id,user_id,customer_email,total_amount,status,payment_status")
        .in(column, values)
        .eq("payment_status", "paid")
        .in("status", PAID_SPEND_ORDER_STATUSES)
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to);
      if (res.error || !Array.isArray(res.data) || res.data.length === 0) break;
      collected.push(...res.data);
      if (res.data.length < PAGE) break;
    }
    return collected;
  }

  try {
    const chunkTasks: Array<Promise<Record<string, unknown>[]>> = [];
    for (const ids of chunkArray(userIds, 100)) {
      chunkTasks.push(fetchChunk("user_id", ids));
    }
    for (const mailChunk of chunkArray(emails, 100)) {
      chunkTasks.push(fetchChunk("customer_email", mailChunk));
    }

    const results = await Promise.all(chunkTasks);
    const seen = new Set<string>();
    const rows: PaidOrderSpendRow[] = [];
    for (const data of results) {
      for (const r of data) {
        const id = String(r.id ?? "");
        if (!id || seen.has(id)) continue;
        seen.add(id);
        rows.push({
          id,
          user_id: textOrNull(r.user_id),
          customer_email: textOrNull(r.customer_email)?.toLowerCase() ?? null,
          total_amount: finiteNumber(r.total_amount),
          status: String(r.status ?? "").toLowerCase(),
          payment_status: String(r.payment_status ?? "").toLowerCase(),
        });
      }
    }
    return { rows };
  } catch {
    return { rows: [] };
  }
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

// Only expand paid guest orders matching page contacts. Never associate a
// registered buyer by the contact address they entered on someone else's order.
async function groupPageContacts(
  supabase: NonNullable<ReturnType<typeof getSupabaseServiceRoleClient>>,
  users: NormalizedUser[], orders: PaidOrderSpendRow[],
  options: { allowCrossPage: boolean; includeLinked: boolean }
) {
  const page = new Set(users.map(user => user.id));
  const members = new Set(users.filter(user => user.role === "user" && !user.isGuest)
    .map(user => user.email?.trim().toLowerCase()).filter(Boolean));
  const candidates = new Map<string, string>();
  const guests = new Map<string, string>();
  for (const order of orders) {
    const email = order.customer_email?.trim().toLowerCase();
    if (!order.user_id || !email || !CONTACT_EMAIL.test(email)) continue;
    if (page.has(order.user_id)) {
      if (!guests.has(order.user_id)) guests.set(order.user_id, email);
    } else if (options.includeLinked && members.has(email) && !candidates.has(order.user_id)) {
      candidates.set(order.user_id, email);
    }
  }
  const linked: NormalizedUser[] = [];
  for (const ids of chunkArray(Array.from(candidates.keys()), 100)) {
    const { data, error } = await supabase.from("profiles").select("id,email,role,balance,created_at")
      .in("id", ids).eq("role", "user");
    if (error) throw new Error("GUEST_PROFILES_LOOKUP_FAILED");
    for (const row of data ?? []) {
      const email = candidates.get(row.id);
      if (email && row.role === "user" && GUEST_ACCOUNT_EMAIL.test(row.email ?? "")) {
        linked.push({ ...normalizeProfile(row), email, isGuest: true });
      }
    }
  }
  // Keep the registered row on its own database page. Filtered searches by
  // guest ID, risk or date must still be able to retrieve the original row.
  const shadowed = new Set<string>();
  if (options.allowCrossPage) {
    const contacts = users.flatMap(user => {
      const email = user.email?.trim().toLowerCase();
      return user.isGuest && email && guests.get(user.id) === email && !members.has(email) ? [email] : [];
    });
    for (const emails of chunkArray(Array.from(new Set(contacts)), 40)) {
      const { data, error } = await supabase.from("profiles").select("email")
        .in("email", emails).eq("role", "user");
      if (error) throw new Error("CONTACT_LOOKUP_FAILED");
      for (const row of data ?? []) if (row.email) shadowed.add(row.email.trim().toLowerCase());
    }
  }
  return mergeSameEmailUsers([...users, ...linked]).filter(user =>
    !user.isGuest || !shadowed.has(user.email?.trim().toLowerCase() ?? "")
  );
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

type ProfilePageLoadInput = {
  search: string;
  accountStatus: string;
  riskStatus: string;
  role: string;
  balanceRange: string;
  registeredFrom: string | null;
  registeredTo: string | null;
  sort: string;
  rangeFrom: number;
  rangeTo: number;
};

function isMissingMergedIntoColumnError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };
  const text = [e.code, e.message, e.details, e.hint]
    .filter((v): v is string => typeof v === "string")
    .join(" ")
    .toLowerCase();
  return text.includes("merged_into_user_id") && (
    text.includes("42703") ||
    text.includes("does not exist") ||
    text.includes("pgrst204") ||
    text.includes("could not find")
  );
}

async function runPagedProfileQueryWithMergeCompat(
  supabase: any,
  select: string,
  input: ProfilePageLoadInput,
  tier: "extended" | "core" | "legacy"
) {
  const withFilter = await runPagedProfileQuery(supabase, select, input, tier, true);
  if (!withFilter.error || !isMissingMergedIntoColumnError(withFilter.error)) {
    return withFilter;
  }
  return runPagedProfileQuery(supabase, select, input, tier, false);
}

async function loadPagedProfiles(supabase: any, input: ProfilePageLoadInput) {
  const extended = await runPagedProfileQueryWithMergeCompat(supabase, ADMIN_USER_PROFILE_EXTENDED_SELECT, input, "extended");
  if (!extended.error) {
    return { ok: true as const, rows: extended.rows, totalCount: extended.totalCount, schemaReady: true };
  }

  if (classifyAdminUserProfileSchemaError(extended.error) === "optional_identity_missing") {
    const core = await runPagedProfileQueryWithMergeCompat(supabase, ADMIN_USER_PROFILE_CORE_SELECT, input, "core");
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
  const legacy = await runPagedProfileQueryWithMergeCompat(supabase, ADMIN_USER_PROFILE_LEGACY_SELECT, input, "legacy");
  if (!legacy.error) {
    return { ok: true as const, rows: legacy.rows, totalCount: legacy.totalCount, schemaReady: false };
  }
  return { ok: false as const, rows: [], totalCount: 0, schemaReady: false, error: "用户资料读取失败，请稍后重试。" };
}

async function runPagedProfileQuery(
  supabase: any,
  select: string,
  input: ProfilePageLoadInput,
  tier: "extended" | "core" | "legacy",
  excludeMerged = true
) {
  let query = supabase.from("profiles").select(select, { count: "exact" });

  // Hide absorbed zombie guest rows once merged into a formal registered account,
  // while still allowing exact single-UUID lookup for historical audit traceability.
  const isExactUuidLookup = UUID_PATTERN.test(input.search.trim());
  if (excludeMerged && !isExactUuidLookup) {
    query = query.is("merged_into_user_id", null);
  }

  if (input.role !== "all") {
    query = query.eq("role", input.role);
  }
  if (input.balanceRange === "positive") {
    query = query.gt("balance", 0);
  } else if (input.balanceRange === "gte_50") {
    query = query.gte("balance", 50);
  } else if (input.balanceRange === "gte_200") {
    query = query.gte("balance", 200);
  } else if (input.balanceRange === "gte_500") {
    query = query.gte("balance", 500);
  } else if (input.balanceRange === "zero") {
    query = query.lte("balance", 0);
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

function matchesAmountRange(value: number, range: string): boolean {
  const amount = Number.isFinite(value) ? value : 0;
  switch (range) {
    case "positive":
      return amount > 0;
    case "gte_50":
      return amount >= 50;
    case "gte_200":
      return amount >= 200;
    case "gte_500":
      return amount >= 500;
    case "zero":
      return amount <= 0;
    default:
      return true;
  }
}

function textOrNull(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function finiteNumber(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}
