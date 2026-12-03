import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { boundedListInteger } from "@/lib/security/postgrest-sanitize";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import {
  PROMOTION_COMMISSION_FREEZE_HOURS,
  PROMOTION_COMMISSION_RATE,
  PROMOTION_MIN_WITHDRAW_AMOUNT,
  PROMOTION_RECHARGE_COMMISSION_RATE,
} from "@/lib/promotion";
import { getPromotionSettings } from "@/lib/settings/server";

export const dynamic = "force-dynamic";

const COMMISSION_STATUSES = ["all", "pending", "available", "withdrawn", "cancelled"] as const;
const REFERRAL_SCHEMA_NOT_READY =
  "推广功能尚未完成数据库初始化，请管理员执行推广系统 migration。";

// Process-level capability & settings micro-caches to avoid redundant cross-region RTTs on every request.
const SETTINGS_CACHE_TTL_MS = 60_000;
let cachedPromoSettings: {
  expiresAt: number;
  value: { enabled: boolean; commissionRate: number; minWithdrawAmount: number };
} | null = null;
let cachedHasSourceTypeCol: boolean | null = null;
let cachedHasRiskFlagCol: boolean | null = null;
let cachedHasVisitsTable: boolean | null = null;
let cachedHasMatureRpc: boolean | null = null;

async function getCachedPromotionSettings(supabase: ReturnType<typeof getSupabaseServerClient>) {
  const now = Date.now();
  if (cachedPromoSettings && cachedPromoSettings.expiresAt > now) {
    return cachedPromoSettings.value;
  }
  const value = await getPromotionSettings(supabase).catch(() => ({
    enabled: true,
    commissionRate: PROMOTION_COMMISSION_RATE,
    minWithdrawAmount: PROMOTION_MIN_WITHDRAW_AMOUNT,
  }));
  cachedPromoSettings = { expiresAt: now + SETTINGS_CACHE_TTL_MS, value };
  return value;
}

type CommissionStatus = (typeof COMMISSION_STATUSES)[number];

function normalizeCommissionStatus(value: unknown): Exclude<CommissionStatus, "all"> {
  return value === "available" ||
    value === "withdrawn" ||
    value === "cancelled" ||
    value === "pending"
    ? value
    : "pending";
}

function getErrorMessage(error: unknown, fallback: string) {
  if (
    error &&
    typeof error === "object" &&
    "message" in error &&
    typeof (error as { message?: unknown }).message === "string"
  ) {
    const message = (error as { message?: string }).message?.trim();
    if (message) return message;
  }

  return fallback;
}

function isMissingReferralSchemaError(error: unknown) {
  const message = getErrorMessage(error, "").toLowerCase();
  return (
    message.includes("referral_commissions") ||
    message.includes("referrals") ||
    message.includes("ensure_my_referral_code") ||
    message.includes("bind_referrer_by_code") ||
    message.includes("could not find the table") ||
    message.includes("schema cache")
  );
}

function getReferralErrorMessage(error: unknown, fallback: string) {
  if (isMissingReferralSchemaError(error)) return REFERRAL_SCHEMA_NOT_READY;
  return fallback;
}

function maskUserLabel(value: string | null | undefined) {
  if (!value) return "匿名用户";
  const normalized = value.trim();

  if (normalized.includes("@")) {
    const [name, domain] = normalized.split("@");
    if (!domain) return normalized;
    return `${name.slice(0, 3)}${"*".repeat(Math.max(3, name.length - 3))}@${domain}`;
  }

  if (normalized.length <= 7) return normalized;
  return `${normalized.slice(0, 3)}****${normalized.slice(-4)}`;
}

async function safeCount<T>(
  run: () => PromiseLike<{ count: number | null; error: T | null }>
) {
  try {
    const { count, error } = await run();
    if (error) return { value: null, error: getReferralErrorMessage(error, "读取失败") };
    return { value: count ?? 0, error: "" };
  } catch (error) {
    return { value: null, error: getReferralErrorMessage(error, "读取失败") };
  }
}

export async function GET(request: Request) {
  try {
    if (!hasSupabaseServerConfig()) {
      return NextResponse.json({ error: "Supabase 环境变量未配置" }, { status: 500 });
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
      return NextResponse.json({ error: "游客账号不支持推广中心功能，请先登录正式账号" }, { status: 403 });
    }

    // Best-effort maturation of any pending commissions whose 72h freeze window has elapsed.
    if (cachedHasMatureRpc !== false) {
      const { error: matureErr } = await supabase.rpc("mature_my_referral_commissions");
      if (matureErr) {
        if (/mature_my_referral_commissions|42883|could not find the function/i.test(getErrorMessage(matureErr, ""))) {
          cachedHasMatureRpc = false;
        }
      } else {
        cachedHasMatureRpc = true;
      }
    }

    const url = new URL(request.url);
    const page = boundedListInteger(url.searchParams.get("page"), 1, 1, 10000);
    const pageSize = boundedListInteger(url.searchParams.get("pageSize"), 10, 5, 50);
    const status = (url.searchParams.get("status") ?? "all") as CommissionStatus;
    const safeStatus = COMMISSION_STATUSES.includes(status) ? status : "all";
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    const runCommissionQuery = (withSourceType: boolean) => {
      const baseQuery = withSourceType
        ? supabase
            .from("referral_commissions")
            .select(
              "id,source_type,referred_user_label,order_no,order_amount,paid_at,commission_rate,commission_amount,status,created_at,available_at,withdrawn_at",
              { count: "exact" }
            )
        : supabase
            .from("referral_commissions")
            .select(
              "id,referred_user_label,order_no,order_amount,paid_at,commission_rate,commission_amount,status,created_at,available_at,withdrawn_at",
              { count: "exact" }
            );
      let query = baseQuery
        .eq("referrer_id", user.id)
        .order("created_at", { ascending: false });

      if (safeStatus !== "all") {
        query = query.eq("status", safeStatus);
      }
      return query.range(from, to);
    };

    // Execute all independent reads in a single parallel round-trip instead of 5 sequential waterfalls.
    const trySourceType = cachedHasSourceTypeCol !== false;
    const [
      promotionSettings,
      profileRes,
      visits,
      registrations,
      flaggedRegistrations,
      initialCommissionResult,
      statsResult,
      transfersResult,
    ] = await Promise.all([
      getCachedPromotionSettings(supabase),
      supabase
        .from("profiles")
        .select("invite_code")
        .eq("id", user.id)
        .maybeSingle(),
      cachedHasVisitsTable === false
        ? Promise.resolve({ value: null as number | null, error: "" })
        : safeCount(() =>
            supabase
              .from("promotion_visits")
              .select("id", { count: "exact", head: true })
              .eq("inviter_id", user.id)
          ).then((res) => {
            if (res.value === null && res.error) cachedHasVisitsTable = false;
            else if (res.value !== null) cachedHasVisitsTable = true;
            return res;
          }),
      safeCount(() =>
        supabase
          .from("referrals")
          .select("id", { count: "exact", head: true })
          .eq("referrer_id", user.id)
      ),
      cachedHasRiskFlagCol === false
        ? Promise.resolve({ value: 0 as number | null, error: "" })
        : safeCount(() =>
            supabase
              .from("referrals")
              .select("id", { count: "exact", head: true })
              .eq("referrer_id", user.id)
              .neq("risk_flag", "clean")
          ).then((res) => {
            if (res.value === null && res.error) cachedHasRiskFlagCol = false;
            else if (res.value !== null) cachedHasRiskFlagCol = true;
            return res;
          }),
      runCommissionQuery(trySourceType),
      supabase
        .from("referral_commissions")
        .select("commission_amount,order_amount,status")
        .eq("referrer_id", user.id),
      supabase
        .from("balance_transactions")
        .select("id,transaction_no,amount,balance_after,status,remark,created_at")
        .eq("user_id", user.id)
        .eq("business_type", "promotion")
        .order("created_at", { ascending: false })
        .limit(50),
    ]);

    const commissionRate = promotionSettings.commissionRate;
    let inviteCode = String(profileRes.data?.invite_code ?? "").trim();

    let commissionResult = initialCommissionResult;
    const needFallbackCommissionQuery =
      trySourceType &&
      Boolean(commissionResult.error) &&
      /source_type|42703|column/i.test(getErrorMessage(commissionResult.error, ""));

    if (needFallbackCommissionQuery) {
      cachedHasSourceTypeCol = false;
    } else if (trySourceType && !commissionResult.error) {
      cachedHasSourceTypeCol = true;
    }

    // Only run secondary fallback round-trip if truly needed (first-time invite code generation or schema fallback).
    if (!inviteCode || needFallbackCommissionQuery) {
      const [ensuredRes, fallbackCommission] = await Promise.all([
        !inviteCode ? supabase.rpc("ensure_my_referral_code") : Promise.resolve({ data: inviteCode, error: null }),
        needFallbackCommissionQuery ? runCommissionQuery(false) : Promise.resolve(commissionResult),
      ]);
      if (!inviteCode && !ensuredRes.error && ensuredRes.data) {
        inviteCode = String(ensuredRes.data).trim();
      }
      if (needFallbackCommissionQuery) {
        commissionResult = fallbackCommission;
      }
    }

    if (!promotionSettings.enabled) {
      return NextResponse.json({
        inviteCode,
        promotionEnabled: false,
        commissionRate,
        minWithdrawAmount: promotionSettings.minWithdrawAmount,
        updatedAt: new Date().toISOString(),
        stats: {
          visits: { value: null, error: "" },
          registrations: { value: 0, error: "" },
          referrals: { value: 0, error: "" },
          registrationRate: { value: null, error: "" },
          totalCommission: 0,
          availableCommission: 0,
          commissionError: "",
        },
        records: [],
        recordError: "",
        count: 0,
        page,
        pageSize,
      });
    }

    const { data: commissionRows, count: commissionCount, error: commissionError } = commissionResult;
    const { data: allCommissions, error: statsError } = statsResult;
    const { data: transferRows } = transfersResult;

    const commissionStats = statsError
      ? {
          total: null,
          available: null,
          pending: null,
          withdrawn: null,
          orderCount: 0,
          orderAmount: 0,
          error: getReferralErrorMessage(statsError, "读取失败"),
        }
      : {
          total: (allCommissions ?? []).reduce(
            (sum, item) =>
              item.status === "cancelled"
                ? sum
                : sum + Number(item.commission_amount ?? 0),
            0
          ),
          available: (allCommissions ?? [])
            .filter((item) => item.status === "available")
            .reduce((sum, item) => sum + Number(item.commission_amount ?? 0), 0),
          pending: (allCommissions ?? [])
            .filter((item) => item.status === "pending")
            .reduce((sum, item) => sum + Number(item.commission_amount ?? 0), 0),
          withdrawn: (allCommissions ?? [])
            .filter((item) => item.status === "withdrawn")
            .reduce((sum, item) => sum + Number(item.commission_amount ?? 0), 0),
          orderCount: (allCommissions ?? []).filter((item) => item.status !== "cancelled").length,
          orderAmount: (allCommissions ?? [])
            .filter((item) => item.status !== "cancelled")
            .reduce((sum, item) => sum + Number(item.order_amount ?? 0), 0),
          error: "",
        };

    const registrationRate =
      visits.value === null
        ? null
        : visits.value > 0 && registrations.value !== null
          ? `${((registrations.value / visits.value) * 100).toFixed(2)}%`
          : "0.00%";

    const configuredMinTransfer = Number(promotionSettings.minWithdrawAmount);
    const effectiveMinTransfer =
      Number.isFinite(configuredMinTransfer) && configuredMinTransfer > 0
        ? configuredMinTransfer
        : PROMOTION_MIN_WITHDRAW_AMOUNT;
    const configuredCommissionRate = Number(promotionSettings.commissionRate);
    const effectiveCommissionRate =
      Number.isFinite(configuredCommissionRate) && configuredCommissionRate > 0 && configuredCommissionRate <= 1
        ? configuredCommissionRate
        : PROMOTION_COMMISSION_RATE;

    return NextResponse.json({
      inviteCode,
      userEmail: user.email ?? "",
      promotionEnabled: Boolean(promotionSettings.enabled),
      rechargeCommissionEnabled: Boolean(promotionSettings.enabled),
      commissionRate: effectiveCommissionRate,
      rechargeCommissionRate: PROMOTION_RECHARGE_COMMISSION_RATE,
      freezeHours: PROMOTION_COMMISSION_FREEZE_HOURS,
      minWithdrawAmount: effectiveMinTransfer,
      updatedAt: new Date().toISOString(),
      stats: {
        visits,
        registrations,
        referrals: registrations,
        flaggedRegistrations: flaggedRegistrations.value ?? 0,
        registrationRate: {
          value: registrationRate,
          error: visits.value === null ? visits.error || "访问统计未接入" : "",
        },
        totalCommission: commissionStats.total,
        availableCommission: commissionStats.available,
        pendingCommission: commissionStats.pending,
        withdrawnCommission: commissionStats.withdrawn,
        qualifiedOrderCount: commissionStats.orderCount,
        qualifiedOrderAmount: commissionStats.orderAmount,
        commissionError: commissionStats.error,
      },
      records: commissionError
        ? []
        : (commissionRows ?? []).map((row) => {
            const recordRow = row as Record<string, unknown>;
            const sourceType = recordRow.source_type === "recharge" ? "recharge" : "order";
            return {
              id: String(recordRow.id),
              sourceType,
              referredUser: maskUserLabel(typeof recordRow.referred_user_label === "string" ? recordRow.referred_user_label : null),
              orderNo: typeof recordRow.order_no === "string" && recordRow.order_no ? recordRow.order_no : "-",
              paidAt: (typeof recordRow.paid_at === "string" ? recordRow.paid_at : null) ?? (typeof recordRow.created_at === "string" ? recordRow.created_at : null),
              orderAmount: Number(recordRow.order_amount ?? 0),
              commissionRate: Number(recordRow.commission_rate ?? commissionRate),
              commissionAmount: Number(recordRow.commission_amount ?? 0),
              status: normalizeCommissionStatus(recordRow.status),
              availableAt: typeof recordRow.available_at === "string" ? recordRow.available_at : null,
            };
          }),
      transfers: (transferRows ?? []).map((row) => ({
        id: String(row.id),
        transactionNo: String(row.transaction_no ?? "-"),
        amount: Number(row.amount ?? 0),
        balanceAfter: row.balance_after !== null && row.balance_after !== undefined ? Number(row.balance_after) : null,
        status: String(row.status ?? "completed"),
        remark: String(row.remark ?? "推广返佣转入本站账户余额"),
        createdAt: row.created_at ?? null,
      })),
      recordError: commissionError
        ? getReferralErrorMessage(commissionError, "读取失败")
        : "",
      count: commissionError ? 0 : commissionCount ?? 0,
      page,
      pageSize,
    });
  } catch (error) {
    return NextResponse.json(
      { error: getReferralErrorMessage(error, "推广数据读取失败，请稍后重试") },
      { status: 500 }
    );
  }
}
