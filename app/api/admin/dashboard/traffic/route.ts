import { NextResponse } from "next/server";

import { requireApiAdmin } from "@/lib/admin/api-auth";
import {
  loadNginxTrafficMetrics,
  type AdminTrafficTrendPayload,
} from "@/lib/admin/nginx-traffic-metrics";
import { createKeyedTtlCache } from "@/lib/cache/server-memory-cache";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const TRAFFIC_CACHE_TTL_MS = 120_000;

const trafficCache = createKeyedTtlCache<AdminTrafficTrendPayload>({
  ttlMs: TRAFFIC_CACHE_TTL_MS,
  maxEntries: 2,
  namespaces: ["dashboard_series"],
});

async function loadAgentIpLabelMap(
  service: ReturnType<typeof getSupabaseServiceRoleClient>,
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (!service) return map;

  try {
    const [wlRes, appsRes] = await Promise.all([
      service
        .from("agent_ip_whitelists")
        .select("ip,app_id,application_id,status")
        .eq("status", "active")
        .limit(500),
      service
        .from("agent_applications")
        .select("id,app_id,status")
        .eq("status", "approved")
        .limit(500),
    ]);

    if (wlRes.error || appsRes.error) return map;

    const appIdByRecordId = new Map<string, string>();
    for (const app of (appsRes.data ?? []) as Array<{ id?: string | null; app_id?: string | null }>) {
      const recId = typeof app.id === "string" ? app.id.trim() : "";
      const appId = typeof app.app_id === "string" ? app.app_id.trim() : "";
      if (recId && appId) {
        appIdByRecordId.set(recId, appId);
      }
    }

    for (const row of (wlRes.data ?? []) as Array<{
      ip?: string | null;
      app_id?: string | null;
      application_id?: string | null;
    }>) {
      const ip = typeof row.ip === "string" ? row.ip.trim() : "";
      if (!ip) continue;
      const directAppId = typeof row.app_id === "string" ? row.app_id.trim() : "";
      const refAppId =
        typeof row.application_id === "string" ? appIdByRecordId.get(row.application_id.trim()) ?? "" : "";
      const resolvedAppId = directAppId || refAppId;
      if (resolvedAppId) {
        map.set(ip, `商户 ${resolvedAppId}`);
      }
    }
  } catch {
    // 非关键标签映射失败时静默降级为脱敏 IP，不阻断流量统计。
  }

  return map;
}

export async function GET(request: Request) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;

  const url = new URL(request.url);
  const forceFresh = url.searchParams.get("refresh") === "1";

  const payload = await trafficCache.getOrLoad(
    "nginx-traffic",
    async () => {
      const service = getSupabaseServiceRoleClient();
      const ipLabelMap = await loadAgentIpLabelMap(service);
      return loadNginxTrafficMetrics({ ipLabelMap });
    },
    forceFresh,
  );

  return NextResponse.json(payload, {
    headers: { "Cache-Control": "no-store" },
  });
}
