import type { SupabaseClient } from "@supabase/supabase-js";

export const STALE_EXPIRY_GRACE_MS = 60_000;
const DEFAULT_SWEEP_COOLDOWN_MS = 30_000;

export type StaleExpirySweepResult = {
  skipped: boolean;
  expiredRecharges: number;
  expiredPaymentSessions: number;
  expiredChainSessions: number;
  syncedOrderPayments: number;
};

let lastSweepCompletedAt = 0;
let inFlightSweep: Promise<StaleExpirySweepResult> | null = null;

export function resetStaleExpirySweepThrottle() {
  lastSweepCompletedAt = 0;
  inFlightSweep = null;
}

export function isTimestampOverdue(
  expiresAt: string | null | undefined,
  nowMs = Date.now(),
  graceMs = STALE_EXPIRY_GRACE_MS
): boolean {
  if (!expiresAt) return false;
  const expMs = Date.parse(expiresAt);
  return Number.isFinite(expMs) && expMs + graceMs < nowMs;
}

export function isOverdueUnpaidRecharge(
  row: {
    status?: string | null;
    expires_at?: string | null;
    paid_at?: string | null;
    completed_at?: string | null;
    matched_at?: string | null;
    submitted_at?: string | null;
    credited_amount?: number | string | null;
    transaction_reference?: string | null;
  },
  nowMs = Date.now(),
  graceMs = STALE_EXPIRY_GRACE_MS
): boolean {
  const status = String(row.status ?? "").trim().toLowerCase();
  if (status !== "pending" && status !== "waiting_payment" && status !== "created" && status !== "processing") {
    return false;
  }
  if (row.paid_at || row.completed_at || row.matched_at || row.submitted_at) return false;
  if (typeof row.transaction_reference === "string" && row.transaction_reference.trim().length > 0) {
    return false;
  }
  const credited = Number(row.credited_amount ?? 0);
  if (Number.isFinite(credited) && credited > 0) return false;
  return isTimestampOverdue(row.expires_at, nowMs, graceMs);
}

export function isOverdueUnpaidChainSession(
  row: {
    status?: string | null;
    expires_at?: string | null;
    submitted_tx_hash?: string | null;
    confirmed_at?: string | null;
  },
  nowMs = Date.now(),
  graceMs = STALE_EXPIRY_GRACE_MS
): boolean {
  const status = String(row.status ?? "").trim().toLowerCase();
  if (status !== "pending" && status !== "waiting_payment" && status !== "created") {
    return false;
  }
  if (row.confirmed_at) return false;
  if (typeof row.submitted_tx_hash === "string" && row.submitted_tx_hash.trim().length > 0) {
    return false;
  }
  return isTimestampOverdue(row.expires_at, nowMs, graceMs);
}

async function runSweep(
  supabase: SupabaseClient,
  options: { userId?: string; limit?: number; nowMs?: number } = {}
): Promise<StaleExpirySweepResult> {
  const nowMs = options.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const cutoffIso = new Date(nowMs - STALE_EXPIRY_GRACE_MS).toISOString();
  const limit = Math.min(Math.max(options.limit ?? 200, 1), 500);

  let expiredRecharges = 0;
  let expiredPaymentSessions = 0;
  let expiredChainSessions = 0;
  let syncedOrderPayments = 0;

  // 1. Expire overdue unpaid account_recharges (covers USDT-BEP20, USDT-TRC20, SNPay, Liuhaoyi)
  try {
    let q = supabase
      .from("account_recharges")
      .select("id,status,expires_at,paid_at,completed_at,matched_at,submitted_at,credited_amount,transaction_reference")
      .in("status", ["pending", "waiting_payment", "created", "processing"])
      .not("expires_at", "is", null)
      .lt("expires_at", cutoffIso)
      .is("paid_at", null);
    if (options.userId) q = q.eq("user_id", options.userId);
    const { data: candidates, error } = await q.limit(limit);
    if (!error && Array.isArray(candidates) && candidates.length > 0) {
      const ids = candidates
        .filter((row) => isOverdueUnpaidRecharge(row as Record<string, unknown>, nowMs))
        .map((row) => String(row.id));

      if (ids.length > 0) {
        const { error: updErr } = await supabase
          .from("account_recharges")
          .update({
            status: "expired",
            error_summary: "支付已超时自动过期",
            updated_at: nowIso,
          })
          .in("id", ids)
          .in("status", ["pending", "waiting_payment", "created", "processing"])
          .is("paid_at", null);

        if (!updErr) {
          expiredRecharges = ids.length;
          // Also expire any linked recharge payment_sessions
          await supabase
            .from("payment_sessions")
            .update({
              status: "expired",
              closed_at: nowIso,
              last_error: "充值已超时自动过期",
              updated_at: nowIso,
            })
            .eq("business_type", "recharge")
            .in("business_id", ids)
            .in("status", ["pending", "processing"])
            .is("paid_at", null);
        }
      }
    }
  } catch (err) {
    console.warn("[StaleExpirySweep] account_recharges sweep failed", err);
  }

  // Skip global table sweeps when scoped to a single user
  if (!options.userId) {
    // 2. Expire overdue pending/processing payment_sessions without paid_at
    try {
      const { data: psRows, error: psErr } = await supabase
        .from("payment_sessions")
        .select("id")
        .in("status", ["pending", "processing"])
        .not("expires_at", "is", null)
        .lt("expires_at", cutoffIso)
        .is("paid_at", null)
        .limit(limit);

      if (!psErr && Array.isArray(psRows) && psRows.length > 0) {
        const psIds = psRows.map((r) => String(r.id));
        const { error: updErr } = await supabase
          .from("payment_sessions")
          .update({
            status: "expired",
            closed_at: nowIso,
            last_error: "支付会话已超时自动过期",
            updated_at: nowIso,
          })
          .in("id", psIds)
          .in("status", ["pending", "processing"])
          .is("paid_at", null);
        if (!updErr) expiredPaymentSessions = psIds.length;
      }
    } catch (err) {
      console.warn("[StaleExpirySweep] payment_sessions sweep failed", err);
    }

    // 3. Expire overdue unpaid chain_payment_sessions (never touches rows with submitted_tx_hash or confirmed_at)
    try {
      const { data: cpsRows, error: cpsErr } = await supabase
        .from("chain_payment_sessions")
        .select("id,status,expires_at,submitted_tx_hash,confirmed_at")
        .in("status", ["pending", "waiting_payment", "created"])
        .not("expires_at", "is", null)
        .lt("expires_at", cutoffIso)
        .is("confirmed_at", null)
        .limit(limit);

      if (!cpsErr && Array.isArray(cpsRows) && cpsRows.length > 0) {
        const cpsIds = cpsRows
          .filter((r) => isOverdueUnpaidChainSession(r as Record<string, unknown>, nowMs))
          .map((r) => String(r.id));

        if (cpsIds.length > 0) {
          const { error: updErr } = await supabase
            .from("chain_payment_sessions")
            .update({
              status: "expired",
              updated_at: nowIso,
            })
            .in("id", cpsIds)
            .in("status", ["pending", "waiting_payment", "created"])
            .is("confirmed_at", null);
          if (!updErr) expiredChainSessions = cpsIds.length;
        }
      }
    } catch (err) {
      console.warn("[StaleExpirySweep] chain_payment_sessions sweep failed", err);
    }

    // 4. Sync legacy order_payments stuck in pending/waiting_payment when parent order is already expired/cancelled
    try {
      const { data: opRows, error: opErr } = await supabase
        .from("order_payments")
        .select("id,status,paid_at,orders(status,payment_status)")
        .in("status", ["pending", "waiting_payment", "unpaid", "created"])
        .is("paid_at", null)
        .limit(limit);

      if (!opErr && Array.isArray(opRows) && opRows.length > 0) {
        const expiredOpIds: string[] = [];
        const cancelledOpIds: string[] = [];
        for (const row of opRows as Array<{
          id: string;
          orders?: { status?: string | null; payment_status?: string | null } | Array<{ status?: string | null; payment_status?: string | null }> | null;
        }>) {
          const parent = Array.isArray(row.orders) ? row.orders[0] : row.orders;
          if (!parent) continue;
          const pStatus = String(parent.status ?? "").trim().toLowerCase();
          const pPayStatus = String(parent.payment_status ?? "").trim().toLowerCase();
          if (pPayStatus === "paid") continue;
          if (pStatus === "expired") expiredOpIds.push(String(row.id));
          else if (pStatus === "cancelled") cancelledOpIds.push(String(row.id));
        }

        if (expiredOpIds.length > 0) {
          const { error: e1 } = await supabase
            .from("order_payments")
            .update({ status: "expired", updated_at: nowIso })
            .in("id", expiredOpIds)
            .in("status", ["pending", "waiting_payment", "unpaid", "created"])
            .is("paid_at", null);
          if (!e1) syncedOrderPayments += expiredOpIds.length;
        }
        if (cancelledOpIds.length > 0) {
          const { error: e2 } = await supabase
            .from("order_payments")
            .update({ status: "cancelled", updated_at: nowIso })
            .in("id", cancelledOpIds)
            .in("status", ["pending", "waiting_payment", "unpaid", "created"])
            .is("paid_at", null);
          if (!e2) syncedOrderPayments += cancelledOpIds.length;
        }
      }
    } catch (err) {
      console.warn("[StaleExpirySweep] order_payments sync failed", err);
    }
  }

  return {
    skipped: false,
    expiredRecharges,
    expiredPaymentSessions,
    expiredChainSessions,
    syncedOrderPayments,
  };
}

export async function expireOverduePaymentsAndRecharges(
  supabase: SupabaseClient | null | undefined,
  options: { force?: boolean; userId?: string; limit?: number; cooldownMs?: number; nowMs?: number } = {}
): Promise<StaleExpirySweepResult> {
  if (!supabase || typeof supabase.from !== "function") {
    return {
      skipped: true,
      expiredRecharges: 0,
      expiredPaymentSessions: 0,
      expiredChainSessions: 0,
      syncedOrderPayments: 0,
    };
  }

  // User-scoped sweeps are tiny and run directly without affecting global throttle
  if (options.userId) {
    return runSweep(supabase, { userId: options.userId, limit: options.limit ?? 50, nowMs: options.nowMs });
  }

  const now = options.nowMs ?? Date.now();
  const cooldownMs = options.cooldownMs ?? DEFAULT_SWEEP_COOLDOWN_MS;
  if (!options.force && now - lastSweepCompletedAt < cooldownMs) {
    return {
      skipped: true,
      expiredRecharges: 0,
      expiredPaymentSessions: 0,
      expiredChainSessions: 0,
      syncedOrderPayments: 0,
    };
  }

  if (inFlightSweep) {
    return inFlightSweep;
  }

  inFlightSweep = runSweep(supabase, { limit: options.limit, nowMs: now })
    .then((res) => {
      lastSweepCompletedAt = Date.now();
      return res;
    })
    .finally(() => {
      inFlightSweep = null;
    });

  return inFlightSweep;
}
