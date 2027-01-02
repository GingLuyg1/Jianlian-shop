import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { isSyntheticGuestEmail } from "@/lib/admin/guest-email";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import {
  computeCustomerTrustProfile,
  normalizeUserPaymentRiskOverride,
  TRUST_TIER_QUALIFYING_MIN_ORDER_CNY,
  USER_PAYMENT_RISK_OVERRIDES_SETTING_KEY,
} from "@/lib/risk/customer-trust-policy.mjs";

export type UserPaymentRiskOverride = {
  bypassNewAccountRisk: boolean;
  blockFiatRecharge: boolean;
  blockFiatOrder: boolean;
  customSingleLimitCny: number | null;
  note: string;
  updatedAt: string | null;
  updatedByEmail: string | null;
  updatedById: string | null;
};

export type CustomerTrustProfile = ReturnType<typeof computeCustomerTrustProfile>;

const OVERRIDE_CACHE_TTL_MS = 30_000;
const PAID_ORDER_STATUSES = ["paid", "processing", "delivered", "completed"];
const PAID_RECHARGE_STATUSES = ["paid", "succeeded"];
export const REFUND_PENALTY_STATUSES = ["approved", "processing", "succeeded", "completed", "refunded"] as const;
const HIGH_RISK_LEVELS = ["high", "critical"];
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let overridesCache: { expiresAt: number; map: Record<string, UserPaymentRiskOverride> } | null = null;

function readOverrideUsers(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || !("users" in value)) return {};
  const users = value.users;
  return users && typeof users === "object" && !Array.isArray(users) ? (users as Record<string, unknown>) : {};
}

export function invalidateUserPaymentRiskOverridesCache() {
  overridesCache = null;
}

export async function loadAllUserPaymentRiskOverrides(
  supabase?: SupabaseClient | null,
  options?: { bypassCache?: boolean }
): Promise<Record<string, UserPaymentRiskOverride>> {
  if (!options?.bypassCache && overridesCache && overridesCache.expiresAt > Date.now()) {
    return overridesCache.map;
  }

  const client = getSupabaseServiceRoleClient() ?? supabase;
  if (!client) return {};

  try {
    const { data, error } = await client
      .from("site_settings")
      .select("setting_value")
      .eq("setting_key", USER_PAYMENT_RISK_OVERRIDES_SETTING_KEY)
      .maybeSingle();

    if (error || !data) {
      return {};
    }

    const map: Record<string, UserPaymentRiskOverride> = {};
    for (const [uid, entry] of Object.entries(readOverrideUsers(data.setting_value))) {
      if (!UUID_PATTERN.test(uid)) continue;
      const normalized = normalizeUserPaymentRiskOverride(entry);
      if (normalized) {
        map[uid] = normalized;
      }
    }

    overridesCache = {
      expiresAt: Date.now() + OVERRIDE_CACHE_TTL_MS,
      map,
    };
    return map;
  } catch {
    return {};
  }
}

export async function loadUserPaymentRiskOverride(
  supabase: SupabaseClient | null | undefined,
  userId: string,
  options?: { bypassCache?: boolean }
): Promise<UserPaymentRiskOverride | null> {
  if (!userId || !UUID_PATTERN.test(userId)) return null;
  const map = await loadAllUserPaymentRiskOverrides(supabase, options);
  return map[userId] ?? null;
}

export async function saveUserPaymentRiskOverride(
  supabase: SupabaseClient,
  input: {
    userId: string;
    bypassNewAccountRisk: boolean;
    blockFiatRecharge: boolean;
    blockFiatOrder: boolean;
    customSingleLimitCny: number | null;
    note?: string;
    adminId: string;
    adminEmail: string | null;
  }
): Promise<{ ok: true; override: UserPaymentRiskOverride | null } | { ok: false; error: string }> {
  const writer = getSupabaseServiceRoleClient() ?? supabase;
  if (!UUID_PATTERN.test(input.userId)) {
    return { ok: false, error: "用户编号格式无效" };
  }

  const settings = writer.from("site_settings");
  const { data: current, error: readError } = await settings
    .select("setting_value,updated_at")
    .eq("setting_key", USER_PAYMENT_RISK_OVERRIDES_SETTING_KEY)
    .maybeSingle();
  if (readError) {
    console.error("[UserPaymentRisk] Cannot read current settings", { code: readError.code });
    return { ok: false, error: "无法读取现有支付风控配置，请重试。" };
  }
  const nextMap = { ...readOverrideUsers(current?.setting_value) };

  const candidate = normalizeUserPaymentRiskOverride({
    bypassNewAccountRisk: input.bypassNewAccountRisk,
    blockFiatRecharge: input.blockFiatRecharge,
    blockFiatOrder: input.blockFiatOrder,
    customSingleLimitCny: input.customSingleLimitCny,
    note: input.note ?? "",
    updatedAt: new Date().toISOString(),
    updatedByEmail: input.adminEmail,
    updatedById: input.adminId,
  });

  if (candidate) {
    nextMap[input.userId] = candidate;
  } else {
    delete nextMap[input.userId];
  }

  const nowIso = new Date().toISOString();
  const payload = {
    setting_key: USER_PAYMENT_RISK_OVERRIDES_SETTING_KEY,
    setting_type: "json",
    setting_group: "security",
    setting_value: {
      version: 1,
      updatedAt: nowIso,
      updatedByEmail: input.adminEmail,
      users: nextMap,
    },
    description: "按用户配置的支付与充值风控策略覆盖（解除新账号风控、禁止法币充值/下单、专属单笔限额）",
    is_public: false,
    updated_at: nowIso,
    updated_by: UUID_PATTERN.test(input.adminId) ? input.adminId : null,
  };

  const write = current
    ? settings.update(payload).eq("setting_key", payload.setting_key).eq("updated_at", current.updated_at)
    : settings.insert(payload);
  const { data: saved, error } = await write.select("setting_key").maybeSingle();

  if ((!current && error?.code === "23505") || (!error && !saved)) {
    return { ok: false, error: "支付风控配置已被其他操作更新，请刷新页面后重试。" };
  }
  if (error) {
    console.error("[UserPaymentRisk] Cannot save settings", { code: error.code });
    return { ok: false, error: "保存用户支付风控配置失败，请重试。" };
  }

  invalidateUserPaymentRiskOverridesCache();
  return { ok: true, override: candidate };
}

export async function resolveUserPaymentTrustProfile(
  supabase: SupabaseClient | null | undefined,
  input: {
    userId?: string | null;
    isGuest?: boolean;
    email?: string | null;
    accountCreatedAt?: string | null;
    bypassOverrideCache?: boolean;
  }
): Promise<CustomerTrustProfile> {
  const userId = typeof input.userId === "string" && input.userId.trim() ? input.userId.trim() : null;
  if (!userId || input.isGuest || isSyntheticGuestEmail(input.email)) {
    const override = userId ? await loadUserPaymentRiskOverride(supabase, userId, { bypassCache: input.bypassOverrideCache }) : null;
    return computeCustomerTrustProfile(
      {
        userId,
        isGuest: true,
      },
      override
    );
  }

  const reader = getSupabaseServiceRoleClient() ?? supabase;
  if (!reader) {
    return computeCustomerTrustProfile({
      userId,
      isGuest: false,
      accountAgeHours: computeAgeHours(input.accountCreatedAt),
    });
  }

  const since30dIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const since7dIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const [
    override,
    adminWhitelistRes,
    profileRes,
    paidOrdersRes,
    paidRechargesRes,
    recentRefundsRes,
    recentRiskEventsRes,
  ] = await Promise.all([
    loadUserPaymentRiskOverride(reader, userId, { bypassCache: input.bypassOverrideCache }),
    reader
      .from("admin_users")
      .select("admin_level,status")
      .eq("user_id", userId)
      .maybeSingle(),
    reader.from("profiles").select("id,email,created_at,risk_status").eq("id", userId).maybeSingle(),
    reader
      .from("orders")
      .select("id,total_amount,status,payment_status")
      .eq("user_id", userId)
      .eq("payment_status", "paid")
      .in("status", PAID_ORDER_STATUSES)
      .limit(500),
    reader
      .from("account_recharges")
      .select("id,credited_amount,requested_amount,amount,status")
      .eq("user_id", userId)
      .in("status", PAID_RECHARGE_STATUSES)
      .limit(200),
    reader
      .from("refund_requests")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .in("status", [...REFUND_PENALTY_STATUSES])
      .gte("created_at", since30dIso),
    reader
      .from("risk_events")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .in("risk_level", HIGH_RISK_LEVELS)
      .in("recommended_action", ["deny", "temporarily_block"])
      .or("status.is.null,status.not.in.(resolved,approved,expired,cancelled)")
      .gte("created_at", since7dIso),
  ]);

  const adminRow = adminWhitelistRes.data as { admin_level?: unknown; status?: unknown } | null;
  const isWhitelistedAdmin =
    !adminWhitelistRes.error
    && Boolean(adminRow)
    && adminRow?.status === "active"
    && ["admin", "super_admin"].includes(String(adminRow?.admin_level ?? ""));

  const profileRow = profileRes.data as {
    email?: string | null;
    created_at?: string | null;
    risk_status?: string | null;
  } | null;

  // Authoritative guest self-check: even if a caller omitted isGuest, synthetic guest emails
  // stored on profiles MUST always stay confined to guest protection limits.
  if (isSyntheticGuestEmail(profileRow?.email)) {
    return computeCustomerTrustProfile(
      {
        userId,
        isGuest: true,
      },
      override
    );
  }

  // Pick the earlier valid timestamp so merged guest accounts inherit backfilled profiles.created_at age.
  const createdAt = pickEarliestIsoTimestamp(input.accountCreatedAt, profileRow?.created_at);
  const accountAgeHours = computeAgeHours(createdAt);

  let qualifyingOrderCount = 0;
  let cumulativePaidCny = 0;
  for (const row of (paidOrdersRes.data ?? []) as Array<{ total_amount?: unknown }>) {
    const amount = Number(row.total_amount ?? 0);
    if (!Number.isFinite(amount) || amount < TRUST_TIER_QUALIFYING_MIN_ORDER_CNY) continue;
    qualifyingOrderCount += 1;
    cumulativePaidCny += amount;
  }

  let paidRechargeCount = 0;
  let paidRechargeCny = 0;
  for (const row of (paidRechargesRes.data ?? []) as Array<{
    credited_amount?: unknown;
    requested_amount?: unknown;
    amount?: unknown;
  }>) {
    const amount = Number(row.credited_amount ?? row.requested_amount ?? row.amount ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    paidRechargeCount += 1;
    paidRechargeCny += amount;
  }

  return computeCustomerTrustProfile(
    {
      userId,
      isGuest: false,
      isWhitelistedAdmin,
      qualifyingOrderCount,
      cumulativePaidCny,
      paidRechargeCount,
      paidRechargeCny,
      accountAgeHours,
      riskStatus: profileRow?.risk_status ?? "normal",
      recentRefundCount30d: recentRefundsRes.error ? 0 : (recentRefundsRes.count ?? 0),
      recentHighRiskCount7d: recentRiskEventsRes.error ? 0 : (recentRiskEventsRes.count ?? 0),
    },
    override
  );
}

function pickEarliestIsoTimestamp(
  ...candidates: Array<string | null | undefined>
): string | null {
  let earliestIso: string | null = null;
  let earliestMs = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    if (!candidate) continue;
    const parsed = Date.parse(candidate);
    if (!Number.isFinite(parsed)) continue;
    if (parsed < earliestMs) {
      earliestMs = parsed;
      earliestIso = candidate;
    }
  }
  return earliestIso;
}

function computeAgeHours(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, (Date.now() - parsed) / (60 * 60 * 1000));
}
