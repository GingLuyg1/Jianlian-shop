import { requireApiAdmin } from "@/lib/admin/api-auth";
import { createKeyedTtlCache } from "@/lib/cache/server-memory-cache";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { report, type Row } from "@/lib/analytics/report";

const BEHAVIOR_WINDOW_CACHE_TTL_MS = 90_000;

const behaviorWindowCache = createKeyedTtlCache<Row[]>({
  ttlMs: BEHAVIOR_WINDOW_CACHE_TTL_MS,
  staleWhileRevalidateMs: 30_000,
  maxEntries: 8,
});

const behaviorReportCache = createKeyedTtlCache<ReturnType<typeof report>>({
  ttlMs: BEHAVIOR_WINDOW_CACHE_TTL_MS,
  maxEntries: 24,
});

function buildReportCacheKey(lo: number, hi: number, f: URLSearchParams): string {
  const keys = ["entry", "source", "device", "category", "sku", "anomaly", "offset"] as const;
  const parts = keys.map((k) => `${k}=${encodeURIComponent(f.get(k) || "")}`);
  return `${lo}|${hi}|${parts.join("&")}`;
}

export async function GET(request: Request) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;
  const service = getSupabaseServiceRoleClient();
  const f = new URL(request.url).searchParams;
  const date = (k: string) =>
    /^\d{4}-\d\d-\d\d$/.test(f.get(k) || "")
      ? Date.parse(f.get(k) + "T00:00:00+08:00")
      : NaN;
  const minutes = (key: string, fallback: string) => {
    const value = f.get(key) || fallback;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return NaN;
    const [hour, minute] = value.split(":").map(Number);
    return (hour * 60 + minute) * 60000;
  };
  const lo = date("from") + minutes("start", "00:00");
  const hi = date("to") + minutes("end", "23:59") + 60000;
  if (!(hi > lo && hi - lo <= 31 * 86400000)) {
    return Response.json(
      { error: "请选择不超过 31 天的有效时间段" },
      { status: 400 },
    );
  }
  if (!service) {
    return Response.json(
      { error: "分析暂不可用，请检查迁移或缩短时间范围" },
      { status: 503 },
    );
  }

  const forceFresh = f.get("refresh") === "1";
  const windowKey = `${lo}|${hi}`;
  const reportKey = buildReportCacheKey(lo, hi, f);

  let rows: Row[];
  try {
    rows = await behaviorWindowCache.getOrLoad(
      windowKey,
      async () => {
        const result = await service.rpc("behavior_window", {
          lo: new Date(lo).toISOString(),
          hi: new Date(hi).toISOString(),
        });
        if (!result || result.error) {
          throw new Error("BEHAVIOR_RPC_UNAVAILABLE");
        }
        return (result.data || []) as Row[];
      },
      forceFresh,
    );
  } catch {
    return Response.json(
      { error: "分析暂不可用，请检查迁移或缩短时间范围" },
      { status: 503 },
    );
  }

  if (rows.length > 30000) {
    return Response.json(
      { error: "超过三万条，请缩短日期范围" },
      { status: 422 },
    );
  }

  const payload = await behaviorReportCache.getOrLoad(
    reportKey,
    async () => report(rows, f, hi),
    forceFresh,
  );

  return Response.json(payload, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
