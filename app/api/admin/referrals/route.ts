import { NextResponse } from "next/server";

import { requireApiAdmin } from "@/lib/admin/api-auth";
import { resolveAdminDateRangeBounds } from "@/lib/admin/date-range";
import { getPromotionSettings } from "@/lib/settings/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

function maskEmail(email: unknown): string {
  const raw = String(email ?? "").trim();
  if (!raw || !raw.includes("@")) return raw ? `${raw.slice(0, 2)}***` : "-";
  const [local, domain] = raw.split("@");
  const prefix = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${prefix}***@${domain}`;
}

function mapCommissionRow(
  r: Record<string, unknown>,
  profileMap: Map<string, { email: string; promotionBalance: number }>
) {
  const referrerId = String(r.referrer_id ?? "");
  const clawbackAmount = Number(r.clawback_amount ?? 0);
  const clawbackSettledAmount = Number(r.clawback_settled_amount ?? 0);
  return {
    id: String(r.id),
    referrerId,
    referrerEmail: profileMap.get(referrerId)?.email ?? "-",
    referredUserEmail: maskEmail(r.referred_user_label),
    sourceType: String(r.source_type ?? "order"),
    orderNo: String(r.order_no ?? "-"),
    orderAmount: Number(r.order_amount ?? 0),
    commissionRate: Number(r.commission_rate ?? 0),
    commissionAmount: Number(r.commission_amount ?? 0),
    originalCommissionAmount:
      r.original_commission_amount !== null && r.original_commission_amount !== undefined
        ? Number(r.original_commission_amount)
        : null,
    clawbackAmount,
    clawbackSettledAmount,
    clawbackDelta: Number(Math.max(0, clawbackAmount - clawbackSettledAmount).toFixed(2)),
    clawbackStatus: String(r.clawback_status ?? "none"),
    clawbackNote: typeof r.clawback_note === "string" ? r.clawback_note : null,
    status: String(r.status ?? "pending"),
    availableAt: typeof r.available_at === "string" ? r.available_at : null,
    createdAt: typeof r.created_at === "string" ? r.created_at : null,
  };
}

export async function GET(request: Request) {
  const auth = await requireApiAdmin({ request });
  if (!auth.ok) return auth.response;

  const service = getSupabaseServiceRoleClient() ?? auth.supabase;
  const url = new URL(request.url);
  const statusFilter = String(url.searchParams.get("status") ?? "all").trim();
  const clawbackOnly = url.searchParams.get("clawback") === "pending_review";
  const startRaw = url.searchParams.get("startDate")?.trim() || url.searchParams.get("start")?.trim();
  const endRaw = url.searchParams.get("endDate")?.trim() || url.searchParams.get("end")?.trim();
  const { startIso, endIso } = resolveAdminDateRangeBounds(startRaw, endRaw);
  const page = Math.max(1, Number.parseInt(url.searchParams.get("page") ?? "1", 10) || 1);
  const pageSize = Math.min(100, Math.max(10, Number.parseInt(url.searchParams.get("pageSize") ?? "30", 10) || 30));
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  try {
    const promoSettings = await getPromotionSettings(service).catch(() => ({
      enabled: true,
      commissionRate: 0.03,
      minWithdrawAmount: 10,
    }));

    let commissionsQuery = service
      .from("referral_commissions")
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(from, to);

    if (
      statusFilter === "pending" ||
      statusFilter === "available" ||
      statusFilter === "withdrawn" ||
      statusFilter === "cancelled"
    ) {
      commissionsQuery = commissionsQuery.eq("status", statusFilter);
    }
    if (clawbackOnly) {
      commissionsQuery = commissionsQuery.eq("clawback_status", "pending_review");
    }
    if (startIso) commissionsQuery = commissionsQuery.gte("created_at", startIso);
    if (endIso) commissionsQuery = commissionsQuery.lte("created_at", endIso);

    let allStatsQuery = service
      .from("referral_commissions")
      .select("status,commission_amount,clawback_status,clawback_amount,clawback_settled_amount")
      .limit(5000);
    if (startIso) allStatsQuery = allStatsQuery.gte("created_at", startIso);
    if (endIso) allStatsQuery = allStatsQuery.lte("created_at", endIso);

    let pendingClawbacksQuery = service
      .from("referral_commissions")
      .select("*")
      .eq("clawback_status", "pending_review")
      .order("updated_at", { ascending: false })
      .limit(100);
    if (startIso) pendingClawbacksQuery = pendingClawbacksQuery.gte("created_at", startIso);
    if (endIso) pendingClawbacksQuery = pendingClawbacksQuery.lte("created_at", endIso);

    let referralsQuery = service
      .from("referrals")
      .select("id,referrer_id,referred_user_id,referral_code,risk_flag,risk_reason,commission_eligible,referrer_ip,referred_ip,created_at,risk_checked_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (startIso) referralsQuery = referralsQuery.gte("created_at", startIso);
    if (endIso) referralsQuery = referralsQuery.lte("created_at", endIso);

    const [
      commissionsRes,
      allStatsRes,
      pendingClawbacksRes,
      referralsRes,
    ] = await Promise.all([
      commissionsQuery,
      allStatsQuery,
      pendingClawbacksQuery,
      referralsQuery,
    ]);

    if (commissionsRes.error || allStatsRes.error || pendingClawbacksRes.error || referralsRes.error) {
      console.error("[AdminReferrals] query failed", {
        commissions: commissionsRes.error?.message ?? null,
        stats: allStatsRes.error?.message ?? null,
        clawbacks: pendingClawbacksRes.error?.message ?? null,
        referrals: referralsRes.error?.message ?? null,
      });
      return NextResponse.json(
        { error: "读取推广返佣数据失败，请检查数据库迁移状态或稍后重试" },
        { status: 500, headers: { "Cache-Control": "no-store" } }
      );
    }

    const stats = {
      pendingAmount: 0,
      availableAmount: 0,
      withdrawnAmount: 0,
      cancelledCount: 0,
      pendingClawbackCount: 0,
      pendingClawbackAmount: 0,
    };

    for (const row of (allStatsRes.data ?? []) as Array<Record<string, unknown>>) {
      const amt = Number(row.commission_amount ?? 0);
      const status = String(row.status ?? "");
      if (status === "pending") stats.pendingAmount += amt;
      else if (status === "available") stats.availableAmount += amt;
      else if (status === "withdrawn") stats.withdrawnAmount += amt;
      else if (status === "cancelled") stats.cancelledCount += 1;

      if (String(row.clawback_status ?? "none") === "pending_review") {
        const delta = Math.max(0, Number(row.clawback_amount ?? 0) - Number(row.clawback_settled_amount ?? 0));
        if (delta > 0) {
          stats.pendingClawbackCount += 1;
          stats.pendingClawbackAmount += delta;
        }
      }
    }

    const userIds = new Set<string>();
    for (const row of [
      ...((commissionsRes.data ?? []) as Array<Record<string, unknown>>),
      ...((pendingClawbacksRes.data ?? []) as Array<Record<string, unknown>>),
    ]) {
      if (typeof row.referrer_id === "string") userIds.add(row.referrer_id);
      if (typeof row.referred_user_id === "string") userIds.add(row.referred_user_id);
    }
    for (const row of (referralsRes.data ?? []) as Array<Record<string, unknown>>) {
      if (typeof row.referrer_id === "string") userIds.add(row.referrer_id);
      if (typeof row.referred_user_id === "string") userIds.add(row.referred_user_id);
    }

    const profileMap = new Map<string, { email: string; promotionBalance: number }>();
    if (userIds.size > 0) {
      const { data: profiles } = await service
        .from("profiles")
        .select("id,email,promotion_balance")
        .in("id", Array.from(userIds).slice(0, 300));
      for (const p of (profiles ?? []) as Array<Record<string, unknown>>) {
        profileMap.set(String(p.id), {
          email: maskEmail(p.email),
          promotionBalance: Number(p.promotion_balance ?? 0),
        });
      }
    }

    return NextResponse.json(
      {
        ok: true,
        settings: promoSettings,
        stats: {
          pendingAmount: Number(stats.pendingAmount.toFixed(2)),
          availableAmount: Number(stats.availableAmount.toFixed(2)),
          withdrawnAmount: Number(stats.withdrawnAmount.toFixed(2)),
          cancelledCount: stats.cancelledCount,
          pendingClawbackCount: stats.pendingClawbackCount,
          pendingClawbackAmount: Number(stats.pendingClawbackAmount.toFixed(2)),
        },
        commissions: ((commissionsRes.data ?? []) as Array<Record<string, unknown>>).map((row) =>
          mapCommissionRow(row, profileMap)
        ),
        pendingClawbacks: ((pendingClawbacksRes.data ?? []) as Array<Record<string, unknown>>)
          .map((row) => mapCommissionRow(row, profileMap))
          .filter((row) => row.clawbackDelta > 0),
        commissionsCount: commissionsRes.count ?? 0,
        referrals: ((referralsRes.data ?? []) as Array<Record<string, unknown>>).map((row) => {
          const r = row;
          const referrerId = String(r.referrer_id ?? "");
          const referredUserId = String(r.referred_user_id ?? "");
          return {
            id: String(r.id),
            referrerId,
            referrerEmail: profileMap.get(referrerId)?.email ?? "-",
            referrerPromoBalance: profileMap.get(referrerId)?.promotionBalance ?? 0,
            referredUserId,
            referredUserEmail: profileMap.get(referredUserId)?.email ?? "-",
            referralCode: String(r.referral_code ?? "-"),
            riskFlag: String(r.risk_flag ?? "clean"),
            riskReason: typeof r.risk_reason === "string" ? r.risk_reason : null,
            commissionEligible: Boolean(r.commission_eligible),
            createdAt: typeof r.created_at === "string" ? r.created_at : null,
            riskCheckedAt: typeof r.risk_checked_at === "string" ? r.risk_checked_at : null,
          };
        }),
        page,
        pageSize,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("[AdminReferrals] unexpected error", {
      message: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json(
      { error: "读取推广返佣数据失败，请稍后重试" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
