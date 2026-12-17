import type { SupabaseClient } from "@supabase/supabase-js";

export const SYNTHETIC_GUEST_EMAIL_PATTERN = /^guest_[0-9a-f]{16}(?:_[0-9a-f]{8,24})?@guest\.jianlian\.shop$/i;
const SYNTHETIC_GUEST_EMAIL_SUFFIX = "@guest.jianlian.shop";

export function isSyntheticGuestEmail(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return false;
  return SYNTHETIC_GUEST_EMAIL_PATTERN.test(trimmed) || trimmed.endsWith(SYNTHETIC_GUEST_EMAIL_SUFFIX);
}

export function sanitizeAdminEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || isSyntheticGuestEmail(trimmed)) return null;
  return trimmed;
}

export function pickPreferredEmail(...candidates: unknown[]): string | null {
  for (const candidate of candidates) {
    const clean = sanitizeAdminEmail(candidate);
    if (clean) return clean;
  }
  return null;
}

export async function resolveGuestContactEmailsByUserIds(
  supabase: SupabaseClient,
  userIds: string[],
): Promise<Map<string, string>> {
  const uniqueIds = Array.from(new Set(userIds.map((id) => id.trim()).filter(Boolean)));
  const resolved = new Map<string, string>();
  if (!uniqueIds.length) return resolved;

  try {
    const { data, error } = await supabase
      .from("orders")
      .select("user_id,customer_email,created_at")
      .in("user_id", uniqueIds)
      .not("customer_email", "is", null)
      .order("created_at", { ascending: false })
      .limit(Math.min(2000, uniqueIds.length * 10));

    if (!error && Array.isArray(data)) {
      for (const row of data as Array<{ user_id?: unknown; customer_email?: unknown }>) {
        const uid = typeof row.user_id === "string" ? row.user_id.trim() : "";
        if (!uid || resolved.has(uid)) continue;
        const clean = sanitizeAdminEmail(row.customer_email);
        if (clean) resolved.set(uid, clean);
      }
    }
  } catch {
    // Non-fatal fallback: caller handles unresolved guest users gracefully.
  }

  return resolved;
}
