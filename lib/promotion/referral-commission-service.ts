import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

/**
 * Best-effort sync of referral commission for a paid order via the DB RPC.
 * Passing null for commissionRate lets PostgreSQL resolve the live site_settings
 * configuration on creation and preserve the historical rate on refunds.
 * Never throws to block canonical payment completion.
 */
export async function syncOrderReferralCommissionSafe(
  service: SupabaseClient,
  orderId: string,
  commissionRate?: number | null
) {
  if (!orderId) return;
  try {
    const { error } = await service.rpc("sync_referral_commission_for_order", {
      p_order_id: orderId,
      p_commission_rate:
        typeof commissionRate === "number" && Number.isFinite(commissionRate)
          ? commissionRate
          : null,
    });
    if (error) {
      console.warn("[PromotionCommission] order sync skipped/failed", {
        orderId,
        code: error.code ?? null,
        message: error.message ?? "",
      });
    }
  } catch (err) {
    console.warn("[PromotionCommission] unexpected order sync error", {
      orderId,
      message: err instanceof Error ? err.message : String(err),
    });
  }
}

/**
 * Best-effort sync of referral commission for a paid account recharge via the DB RPC.
 * Respects live site_settings promotion_enabled and promotion_commission_rate.
 * Never throws to block canonical recharge completion.
 */
export async function syncRechargeReferralCommissionSafe(
  service: SupabaseClient,
  rechargeId: string,
  commissionRate?: number | null
) {
  if (!rechargeId) return;
  try {
    const resolvedRate: number | null =
      typeof commissionRate === "number" && Number.isFinite(commissionRate)
        ? commissionRate
        : null;

    const { error } = await service.rpc("sync_referral_commission_for_recharge", {
      p_recharge_id: rechargeId,
      p_commission_rate: resolvedRate,
    });
    if (error) {
      console.warn("[PromotionCommission] recharge sync skipped/failed", {
        rechargeId,
        code: error.code ?? null,
        message: error.message ?? "",
      });
    }
  } catch (err) {
    console.warn("[PromotionCommission] unexpected recharge sync error", {
      rechargeId,
      message: err instanceof Error ? err.message : String(err),
    });
  }
}

/**
 * Best-effort server-side IP recording and bidirectional same-IP affiliate risk evaluation.
 * Silently degrades if the IP risk migration has not been applied yet.
 */
export async function recordUserNetworkAndEvaluateReferralSafe(
  input: {
    userId: string;
    clientIp: string;
    eventType: "register" | "login";
  },
  client?: SupabaseClient
): Promise<{
  ok: boolean;
  flagged: boolean;
  flaggedCount: number;
}> {
  const userId = String(input.userId ?? "").trim();
  const clientIp = String(input.clientIp ?? "").trim();
  if (!userId || !clientIp || clientIp === "unknown") {
    return { ok: false, flagged: false, flaggedCount: 0 };
  }

  const service = client ?? getSupabaseServiceRoleClient();
  if (!service) {
    return { ok: false, flagged: false, flaggedCount: 0 };
  }

  try {
    const { data, error } = await service.rpc("record_user_network_and_evaluate_referral", {
      p_user_id: userId,
      p_client_ip: clientIp,
      p_event_type: input.eventType,
    });
    if (error) {
      console.warn("[PromotionRisk] network IP evaluation skipped/failed", {
        userId,
        eventType: input.eventType,
        code: error.code ?? null,
        message: error.message ?? "",
      });
      return { ok: false, flagged: false, flaggedCount: 0 };
    }
    const row = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
    return {
      ok: row.ok === true,
      flagged: row.flagged === true,
      flaggedCount: Number(row.flaggedCount ?? 0) || 0,
    };
  } catch (err) {
    console.warn("[PromotionRisk] unexpected network IP evaluation error", {
      userId,
      eventType: input.eventType,
      message: err instanceof Error ? err.message : String(err),
    });
    return { ok: false, flagged: false, flaggedCount: 0 };
  }
}
