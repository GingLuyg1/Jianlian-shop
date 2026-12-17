import type { User } from "@supabase/supabase-js";

const GUEST_EMAIL_SUFFIX = "@guest.jianlian.shop";

export function isGuestAuthUser(user: User | null | undefined): boolean {
  if (!user) return false;
  if (user.app_metadata?.is_guest === true) return true;
  if (user.user_metadata?.is_guest === true) return true;
  if (typeof user.email === "string" && user.email.toLowerCase().endsWith(GUEST_EMAIL_SUFFIX)) {
    return true;
  }
  return false;
}

export function getGuestContactEmail(user: User | null | undefined): string {
  if (!user) return "";
  const fromApp = typeof user.app_metadata?.contact_email === "string" ? user.app_metadata.contact_email.trim().toLowerCase() : "";
  if (fromApp) return fromApp;
  const fromUser = typeof user.user_metadata?.contact_email === "string" ? user.user_metadata.contact_email.trim().toLowerCase() : "";
  return fromUser;
}
