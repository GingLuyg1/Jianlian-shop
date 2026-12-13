import { NextResponse } from "next/server";

import { resolveStorefrontUsdtRate } from "@/lib/payments/storefront-usdt-rate";
import { tryProxyDevPublicMirrorJson } from "@/lib/dev/public-storefront-mirror";
import { readPublicSettings } from "@/lib/settings/server";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { DEFAULT_PUBLIC_SETTINGS, type PublicAnnouncement } from "@/lib/settings/types";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!hasSupabaseServerConfig()) {
    const mirrored = await tryProxyDevPublicMirrorJson("/api/settings/public");
    if (mirrored) return mirrored;

    const rateInfo = await resolveStorefrontUsdtRate({ service: null }).catch(() => null);
    return NextResponse.json(
      {
        settings: {
          ...DEFAULT_PUBLIC_SETTINGS,
          ...(rateInfo
            ? {
                usdt_display_rate: rateInfo.rate,
                usdt_rate_effective_date: rateInfo.effectiveDate,
              }
            : {}),
        },
        warning: "Supabase 环境变量未配置，已使用默认公开配置。",
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const supabase = getSupabaseServerClient();
  const now = new Date().toISOString();
  const [result, announcementsResult, rateInfo] = await Promise.all([
    readPublicSettings(supabase),
    supabase
      .from("announcements")
      .select("id,title,content,announcement_type,placement,starts_at,ends_at,sort_order")
      .eq("is_enabled", true)
      .or(`starts_at.is.null,starts_at.lte.${now}`)
      .or(`ends_at.is.null,ends_at.gte.${now}`)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false }),
    resolveStorefrontUsdtRate().catch(() => null),
  ]);
  const announcements = announcementsResult.error
    ? []
    : ((announcementsResult.data ?? []) as PublicAnnouncement[]);

  return NextResponse.json(
    {
      settings: {
        ...result.settings,
        announcements,
        ...(rateInfo
          ? {
              usdt_display_rate: rateInfo.rate,
              usdt_rate_effective_date: rateInfo.effectiveDate,
            }
          : {}),
      },
      needsMigration: result.needsMigration,
      warning: result.error,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
