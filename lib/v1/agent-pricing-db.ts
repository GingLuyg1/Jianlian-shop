import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  normalizeAgentPricingConfig,
  type AgentPricingConfig,
} from "@/lib/v1/agent-pricing.mjs";

export function isMissingAgentPricingColumnsError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  const code = String(error.code ?? "").toUpperCase();
  const msg = String(error.message ?? "");
  return (
    (code === "42703" || /column .* does not exist|schema cache/i.test(msg)) &&
    /discount_rate|category_discounts/i.test(msg)
  );
}

/**
 * Loads an approved `agent_applications` row by `app_id`, seamlessly including
 * `discount_rate` and `category_discounts` when migrated and falling back to
 * retail pricing (1.0 / {}) if the pricing migration has not been applied yet.
 */
export async function loadApprovedAgentRowWithPricing(
  service: SupabaseClient,
  appId: string,
  baseColumns: string
): Promise<{
  row: Record<string, unknown> | null;
  pricingConfig: AgentPricingConfig;
  error: { code?: string; message?: string } | null;
}> {
  const initial = await service
    .from("agent_applications")
    .select(`${baseColumns},discount_rate,category_discounts`)
    .eq("app_id", appId)
    .eq("status", "approved")
    .maybeSingle();

  if (initial.error && isMissingAgentPricingColumnsError(initial.error)) {
    const fallback = await service
      .from("agent_applications")
      .select(baseColumns)
      .eq("app_id", appId)
      .eq("status", "approved")
      .maybeSingle();
    const row = (fallback.data as Record<string, unknown> | null) ?? null;
    return {
      row,
      pricingConfig: normalizeAgentPricingConfig(null),
      error: fallback.error ?? null,
    };
  }

  const row = (initial.data as Record<string, unknown> | null) ?? null;
  return {
    row,
    pricingConfig: normalizeAgentPricingConfig(row),
    error: initial.error ?? null,
  };
}
