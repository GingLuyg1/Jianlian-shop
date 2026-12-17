import { NextResponse } from "next/server";

import { createSingletonTtlCache } from "@/lib/cache/server-memory-cache";
import { resolveStorefrontUsdtRate } from "@/lib/payments/storefront-usdt-rate";
import { tryProxyDevPublicMirrorJson } from "@/lib/dev/public-storefront-mirror";
import { readPublicSettings } from "@/lib/settings/server";
import { getSupabasePublicAnonClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { DEFAULT_PUBLIC_SETTINGS, type PublicAnnouncement } from "@/lib/settings/types";

export const dynamic = "force-dynamic";

type PublicSettingsPayload = {
  settings: Record<string, unknown>;
  needsMigration?: boolean;
  warning?: string;
};

class PublicSettingsRouteDegradedError extends Error {
  readonly degradedPayload: PublicSettingsPayload;

  constructor(degradedPayload: PublicSettingsPayload, message?: string) {
    super(message || degradedPayload.warning || "SETTINGS_DEGRADED");
    this.name = "PublicSettingsRouteDegradedError";
    this.degradedPayload = degradedPayload;
  }
}

const PUBLIC_SETTINGS_CACHE_CONTROL = "public, max-age=30, s-maxage=60, stale-while-revalidate=120";

const publicSettingsRouteCache = createSingletonTtlCache<PublicSettingsPayload>({
  ttlMs: 90_000,
  staleWhileRevalidateMs: 30_000,
  namespaces: ["settings"],
});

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

  try {
    const payload = await publicSettingsRouteCache.getOrLoad(async () => {
      // Use cookie-free static anon client so SWR background refreshes never touch Next.js cookies().
      const supabase = getSupabasePublicAnonClient();
      const now = new Date().toISOString();
      const [result, announcementsResult, rateInfo] = await Promise.all([
        readPublicSettings(),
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

      const body: PublicSettingsPayload = {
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
      };

      if (result.error || result.needsMigration) {
        throw new PublicSettingsRouteDegradedError(body, result.error || "SETTINGS_DEGRADED");
      }

      return body;
    });

    return NextResponse.json(payload, {
      headers: { "Cache-Control": PUBLIC_SETTINGS_CACHE_CONTROL },
    });
  } catch (err) {
    if (err instanceof PublicSettingsRouteDegradedError) {
      return NextResponse.json(err.degradedPayload, {
        headers: { "Cache-Control": "no-store" },
      });
    }
    return NextResponse.json(
      {
        settings: DEFAULT_PUBLIC_SETTINGS,
        warning: "公开配置读取失败，已使用安全默认配置。",
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }
}
