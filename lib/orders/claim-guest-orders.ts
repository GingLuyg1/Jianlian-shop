import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { isSyntheticGuestEmail } from "@/lib/admin/guest-email";

const SIMPLE_EMAIL_RE = /^[^\s@%\\]+@[^\s@%\\]+\.[^\s@%\\]+$/;

/**
 * Automatically associates historical guest orders matching an OTP-verified formal
 * email with the newly created formal account so customers who checked out as guests
 * and then registered with the same email immediately see their orders & codes.
 *
 * Security invariants:
 * - Caller MUST have already verified email ownership (e.g., consumed 6-digit register OTP).
 * - ONLY migrates orders whose current owner is null OR a synthetic `@guest.jianlian.shop` user.
 * - NEVER touches orders belonging to another formal user.
 * - Preserves valid `order_query_token_hash` so previously sent delivery short links keep working.
 */
export async function claimGuestOrdersForVerifiedEmail(
  service: SupabaseClient,
  input: { userId: string; email: string }
): Promise<{ claimedCount: number }> {
  const userId = String(input.userId ?? "").trim();
  const normalizedEmail = String(input.email ?? "").trim().toLowerCase();
  if (!userId || !normalizedEmail || !SIMPLE_EMAIL_RE.test(normalizedEmail) || isSyntheticGuestEmail(normalizedEmail)) {
    return { claimedCount: 0 };
  }

  try {
    const escapedEmail = normalizedEmail.replace(/[\\%_]/g, "\\$&");
    const { data: candidateOrders, error: ordersErr } = await service
      .from("orders")
      .select("id,user_id,customer_email")
      .ilike("customer_email", escapedEmail)
      .neq("user_id", userId)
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
        .select("id,email")
        .in("id", ownerIds);
      if (profErr) return { claimedCount: 0 };
      for (const profile of (ownerProfiles ?? []) as Array<{ id?: unknown; email?: unknown }>) {
        const pid = String(profile.id ?? "").trim();
        const pEmail = String(profile.email ?? "").trim().toLowerCase();
        if (pid && isSyntheticGuestEmail(pEmail)) {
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
        .eq("id", orderId);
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
    console.warn(
      "[ClaimGuestOrders] best-effort claim skipped:",
      err instanceof Error ? err.message : String(err)
    );
    return { claimedCount: 0 };
  }
}
