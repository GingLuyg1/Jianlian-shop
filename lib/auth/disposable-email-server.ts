import {
  BLOCKED_EMAIL_DOMAINS_SETTING_KEY,
  parseBlockedEmailDomainsSetting,
  validateRegistrationEmail,
  type RegistrationEmailValidationResult,
} from "@/lib/auth/disposable-email-policy";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

const CACHE_TTL_MS = 60_000;
let cachedExtraDomains: { value: string[]; expiresAt: number } | null = null;

export function invalidateBlockedEmailDomainsCache() {
  cachedExtraDomains = null;
}

export async function loadDynamicBlockedEmailDomains(): Promise<string[]> {
  if (cachedExtraDomains && cachedExtraDomains.expiresAt > Date.now()) {
    return cachedExtraDomains.value;
  }
  const service = getSupabaseServiceRoleClient();
  if (!service) return [];
  try {
    const { data, error } = await service
      .from("site_settings")
      .select("setting_value")
      .eq("setting_key", BLOCKED_EMAIL_DOMAINS_SETTING_KEY)
      .maybeSingle();
    const parsed = !error && data?.setting_value
      ? parseBlockedEmailDomainsSetting(data.setting_value)
      : [];
    cachedExtraDomains = { value: parsed, expiresAt: Date.now() + CACHE_TTL_MS };
    return parsed;
  } catch {
    return [];
  }
}

export async function validateRegistrationEmailServer(
  email: string | null | undefined
): Promise<RegistrationEmailValidationResult> {
  const extraDomains = await loadDynamicBlockedEmailDomains();
  return validateRegistrationEmail(email, extraDomains);
}
