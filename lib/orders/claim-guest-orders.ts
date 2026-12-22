import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { isSyntheticGuestEmail } from "@/lib/admin/guest-email";

const SIMPLE_EMAIL_RE = /^[^\s@%\\]+@[^\s@%\\]+\.[^\s@%\\]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAID_ORDER_STATUSES = ["paid", "processing", "delivered", "completed", "refunded"];

export type GuestAccountMergeInput = {
  userId: string;
  email: string;
  emailConfirmedAt: string | null | undefined;
  isGuest?: boolean;
};

export type GuestAccountMergeResult = {
  ok: boolean;
  usedRpc: boolean;
  mergedGuests: number;
  movedOrders: number;
  claimedCount: number;
  skippedWithBalanceCount: number;
  skippedMixedEmailCount: number;
  skippedUnpaidOnlyCount: number;
  createdAtUpdated: boolean;
};

function emptyMergeResult(ok = false, usedRpc = false): GuestAccountMergeResult {
  return {
    ok,
    usedRpc,
    mergedGuests: 0,
    movedOrders: 0,
    claimedCount: 0,
    skippedWithBalanceCount: 0,
    skippedMixedEmailCount: 0,
    skippedUnpaidOnlyCount: 0,
    createdAtUpdated: false,
  };
}

function isMissingMergeRpcError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };
  const code = typeof e.code === "string" ? e.code.trim().toUpperCase() : "";
  if (code === "42883" || code === "PGRST202") return true;
  const text = `${String(e.message ?? "")} ${String(e.details ?? "")} ${String(e.hint ?? "")}`.toLowerCase();
  return text.includes("merge_same_email_guests_into_registered") &&
    (text.includes("does not exist") || text.includes("could not find the function"));
}

function sanitizeErrorSummary(error: unknown): { code: string; message: string } {
  if (!error || typeof error !== "object") {
    return { code: "UNKNOWN", message: String(error ?? "").slice(0, 120) };
  }
  const e = error as { code?: unknown; message?: unknown };
  return {
    code: typeof e.code === "string" && e.code.trim() ? e.code.trim().slice(0, 32) : "UNKNOWN",
    message: typeof e.message === "string" ? e.message.replace(/[^\s@]+@[^\s@]+/g, "[redacted-email]").slice(0, 160) : "",
  };
}

function finiteNonNegativeInt(value: unknown): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : 0;
}

/**
 * Atomically merges same-email zero-balance guest accounts holding genuine paid orders
 * into a server-verified formal registered account via
 * `public.merge_same_email_guests_into_registered(uuid, text)`.
 *
 * Security invariants (OWASP):
 * - Caller MUST pass a non-empty authoritative `emailConfirmedAt` from Auth server
 *   (and the RPC re-verifies `auth.users.email_confirmed_at IS NOT NULL`, exact email
 *   equality, `is_anonymous = false`, and non-admin regular user role).
 * - Never throws or blocks user login/registration; failures only emit redacted logs.
 * - Falls back to paid-only legacy order/delivery claim ONLY when the DB migration has
 *   not yet been applied (`42883` / `PGRST202`).
 */
export async function mergeSameEmailGuestsForVerifiedAccount(
  service: SupabaseClient | null | undefined,
  input: GuestAccountMergeInput
): Promise<GuestAccountMergeResult> {
  if (!service) return emptyMergeResult(false, false);

  const userId = String(input.userId ?? "").trim();
  const normalizedEmail = String(input.email ?? "").trim().toLowerCase();
  const confirmedAt = typeof input.emailConfirmedAt === "string" ? input.emailConfirmedAt.trim() : "";

  if (
    input.isGuest === true ||
    !confirmedAt ||
    !UUID_RE.test(userId) ||
    !normalizedEmail ||
    normalizedEmail.length > 254 ||
    !SIMPLE_EMAIL_RE.test(normalizedEmail) ||
    isSyntheticGuestEmail(normalizedEmail)
  ) {
    return emptyMergeResult(false, false);
  }

  try {
    const { data, error } = await service.rpc("merge_same_email_guests_into_registered", {
      p_registered_user_id: userId,
      p_verified_email: normalizedEmail,
    });

    if (!error) {
      const payload = (data && typeof data === "object" && !Array.isArray(data)
        ? data
        : {}) as Record<string, unknown>;
      const mergedGuests = finiteNonNegativeInt(payload.merged_guests);
      const movedOrders = finiteNonNegativeInt(payload.moved_orders);
      const skippedWithBalanceCount = Array.isArray(payload.skipped_with_balance)
        ? payload.skipped_with_balance.length
        : 0;
      const skippedMixedEmailCount = Array.isArray(payload.skipped_mixed_email)
        ? payload.skipped_mixed_email.length
        : 0;
      const skippedUnpaidOnlyCount = Array.isArray(payload.skipped_unpaid_only)
        ? payload.skipped_unpaid_only.length
        : 0;
      const createdAtUpdated = payload.created_at_updated === true;

      if (mergedGuests > 0 || movedOrders > 0 || skippedWithBalanceCount > 0 || skippedMixedEmailCount > 0) {
        console.info("[GuestAccountMerge] merge completed", {
          userPrefix: userId.slice(0, 8),
          mergedGuests,
          movedOrders,
          skippedWithBalanceCount,
          skippedMixedEmailCount,
          skippedUnpaidOnlyCount,
          createdAtUpdated,
        });
      }

      return {
        ok: true,
        usedRpc: true,
        mergedGuests,
        movedOrders,
        claimedCount: movedOrders,
        skippedWithBalanceCount,
        skippedMixedEmailCount,
        skippedUnpaidOnlyCount,
        createdAtUpdated,
      };
    }

    if (isMissingMergeRpcError(error)) {
      const fallback = await claimGuestOrdersLegacyFallback(service, { userId, normalizedEmail });
      return {
        ok: true,
        usedRpc: false,
        mergedGuests: 0,
        movedOrders: fallback.claimedCount,
        claimedCount: fallback.claimedCount,
        skippedWithBalanceCount: 0,
        skippedMixedEmailCount: 0,
        skippedUnpaidOnlyCount: 0,
        createdAtUpdated: false,
      };
    }

    console.warn("[GuestAccountMerge] rpc merge skipped", {
      userPrefix: userId.slice(0, 8),
      ...sanitizeErrorSummary(error),
    });
    return emptyMergeResult(false, true);
  } catch (err) {
    console.warn("[GuestAccountMerge] unexpected merge error", {
      userPrefix: userId.slice(0, 8),
      ...sanitizeErrorSummary(err),
    });
    return emptyMergeResult(false, false);
  }
}

/**
 * Backward-compatible entry point used by registration completion and contract tests.
 * Requires an authoritative `emailConfirmedAt` timestamp and delegates to the atomic RPC.
 */
export async function claimGuestOrdersForVerifiedEmail(
  service: SupabaseClient,
  input: { userId: string; email: string; emailConfirmedAt: string | null | undefined }
): Promise<{ claimedCount: number; mergedGuests: number }> {
  const result = await mergeSameEmailGuestsForVerifiedAccount(service, {
    userId: input.userId,
    email: input.email,
    emailConfirmedAt: input.emailConfirmedAt,
  });
  return {
    claimedCount: result.claimedCount,
    mergedGuests: result.mergedGuests,
  };
}

/**
 * Legacy pre-migration fallback: ONLY runs if `merge_same_email_guests_into_registered`
 * has not yet been deployed to the database. Strictly restricted to paid orders from
 * zero-balance synthetic guest accounts.
 */
async function claimGuestOrdersLegacyFallback(
  service: SupabaseClient,
  input: { userId: string; normalizedEmail: string }
): Promise<{ claimedCount: number }> {
  const { userId, normalizedEmail } = input;
  try {
    const escapedEmail = normalizedEmail.replace(/[\\%_]/g, "\\$&");
    const { data: candidateOrders, error: ordersErr } = await service
      .from("orders")
      .select("id,user_id,customer_email,payment_status,status")
      .ilike("customer_email", escapedEmail)
      .neq("user_id", userId)
      .eq("payment_status", "paid")
      .in("status", PAID_ORDER_STATUSES)
      .order("created_at", { ascending: false })
      .limit(50);

    if (ordersErr || !Array.isArray(candidateOrders) || candidateOrders.length === 0) {
      return { claimedCount: 0 };
    }

    const exactMatches = candidateOrders.filter(
      (row) => String(row.customer_email ?? "").trim().toLowerCase() === normalizedEmail
    );
    if (exactMatches.length === 0) return { claimedCount: 0 };

    const ownerIds = Array.from(
      new Set(
        exactMatches
          .map((row) => (typeof row.user_id === "string" ? row.user_id.trim() : ""))
          .filter(Boolean)
      )
    );

    const guestOwnerIds = new Set<string>();
    if (ownerIds.length > 0) {
      const { data: ownerProfiles, error: profErr } = await service
        .from("profiles")
        .select("id,email,role,balance,promotion_balance")
        .in("id", ownerIds);
      if (profErr) return { claimedCount: 0 };
      for (const profile of (ownerProfiles ?? []) as Array<{
        id?: unknown;
        email?: unknown;
        role?: unknown;
        balance?: unknown;
        promotion_balance?: unknown;
      }>) {
        const pid = String(profile.id ?? "").trim();
        const pEmail = String(profile.email ?? "").trim().toLowerCase();
        const role = String(profile.role ?? "user").trim().toLowerCase();
        const bal = Number(profile.balance ?? 0);
        const promo = Number(profile.promotion_balance ?? 0);
        if (pid && role === "user" && bal === 0 && promo === 0 && isSyntheticGuestEmail(pEmail)) {
          guestOwnerIds.add(pid);
        }
      }
    }

    const eligibleOrders = exactMatches.filter((row) => {
      const oid = typeof row.user_id === "string" ? row.user_id.trim() : "";
      return !oid || guestOwnerIds.has(oid);
    });
    if (eligibleOrders.length === 0) return { claimedCount: 0 };

    const nowIso = new Date().toISOString();
    let claimedCount = 0;

    for (const order of eligibleOrders) {
      const orderId = String(order.id ?? "").trim();
      if (!orderId) continue;
      const oldUserId = typeof order.user_id === "string" ? order.user_id.trim() : "";

      let updateQuery = service
        .from("orders")
        .update({ user_id: userId, updated_at: nowIso })
        .eq("id", orderId)
        .eq("payment_status", "paid");
      updateQuery = oldUserId ? updateQuery.eq("user_id", oldUserId) : updateQuery.is("user_id", null);

      const { data: updatedOrder, error: updErr } = await updateQuery.select("id").maybeSingle();
      if (updErr || !updatedOrder?.id) continue;

      await service
        .from("order_deliveries")
        .update({ user_id: userId, updated_at: nowIso })
        .eq("order_id", orderId)
        .then(() => undefined, () => undefined);

      claimedCount += 1;
    }

    return { claimedCount };
  } catch (err) {
    console.warn("[ClaimGuestOrders] legacy fallback skipped:", sanitizeErrorSummary(err));
    return { claimedCount: 0 };
  }
}
