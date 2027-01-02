import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { POSTGREST_PAGE_SIZE, selectAllPaginated } from "@/lib/supabase/paginated-select";

// Egress guard: 14-day CTR ranking changes slowly; refresh every 6 hours (was 1 hour).
const CTR_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CTR_LOOKBACK_DAYS = 14;
const MAX_VISIT_ROWS = 10_000;

type CtrSnapshot = {
  expiresAt: number;
  ctrByToken: Map<string, number>;
};

let ctrCache: CtrSnapshot | null = null;
let ctrInFlight: Promise<Map<string, number>> | null = null;

async function fetchProductCtrScores(): Promise<Map<string, number>> {
  const service = getSupabaseServiceRoleClient();
  if (!service) return new Map();

  const sinceIso = new Date(Date.now() - CTR_LOOKBACK_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const res = await selectAllPaginated<Record<string, unknown>>(
    (from, to) =>
      service
        .from("page_visit_events")
        .select("page_path,visitor_key")
        .gte("visit_date", sinceIso)
        .not("page_path", "like", "/admin%")
        .order("visit_date", { ascending: false })
        .range(from, to) as unknown as PromiseLike<{
        data: Record<string, unknown>[] | null;
        error: { message?: string } | null;
      }>,
    { pageSize: POSTGREST_PAGE_SIZE, maxRows: MAX_VISIT_ROWS }
  );

  if (res.error || !res.rows.length) {
    return new Map();
  }

  const allExposureVisitors = new Set<string>();
  const uniqueClicksByToken = new Map<string, Set<string>>();
  const rawClicksByToken = new Map<string, number>();

  const recordToken = (rawToken: string, visitorKey: string) => {
    let token = rawToken.trim().toLowerCase();
    try {
      token = decodeURIComponent(token);
    } catch {
      // Keep raw token if malformed percent-encoding.
    }
    if (!token) return;
    rawClicksByToken.set(token, (rawClicksByToken.get(token) ?? 0) + 1);
    if (!visitorKey) return;
    let set = uniqueClicksByToken.get(token);
    if (!set) {
      set = new Set<string>();
      uniqueClicksByToken.set(token, set);
    }
    set.add(visitorKey);
  };

  // New page paths are redacted. Restore catalog ranking signals from verified product IDs.
  const details = await selectAllPaginated<{product_id:string;visitor_key:string}>(
    (from,to)=>service.from("behavior_events").select("product_id,visitor_key")
      .eq("kind","detail").gte("happened_at",sinceIso).order("happened_at",{ascending:false}).range(from,to),
    { pageSize: POSTGREST_PAGE_SIZE, maxRows: MAX_VISIT_ROWS }
  );
  if (!details.error) for (const row of details.rows) recordToken(row.product_id, row.visitor_key);

  for (const row of res.rows) {
    const path = typeof row.page_path === "string" ? row.page_path : "";
    const vk = typeof row.visitor_key === "string" ? row.visitor_key.trim() : "";
    if (vk) allExposureVisitors.add(vk);
    if (!path) continue;

    const m1 = path.match(/\/products\/([^/?#]+)/);
    if (m1?.[1] && !["all", "sim-cards", "digital-accounts", "ai-membership", "gift-cards", "account-recharge", "sms-code"].includes(m1[1].toLowerCase())) {
      recordToken(m1[1], vk);
    }
    const m2 = path.match(/[?&](?:p|product)=([^&#]+)/);
    if (m2?.[1]) {
      recordToken(m2[1], vk);
    }
  }

  const totalUv = Math.max(1, allExposureVisitors.size);
  const ctrByToken = new Map<string, number>();
  for (const [token, rawClicks] of Array.from(rawClicksByToken.entries())) {
    const uniqueClicks = uniqueClicksByToken.get(token)?.size ?? 0;
    const ctr = uniqueClicks > 0 ? Math.min(1, uniqueClicks / totalUv) : Math.min(0.5, rawClicks / (totalUv * 10));
    ctrByToken.set(token, Number(ctr.toFixed(6)));
  }

  return ctrByToken;
}

/**
 * Returns cached 30-day exposure click-through rate (CTR) scores keyed by lowercase product slug or ID.
 * Cache hit takes < 1ms; cache miss refreshes once every 5 minutes and fails open to empty map.
 */
export async function getProductCtrScoreMap(): Promise<Map<string, number>> {
  const now = Date.now();
  if (ctrCache && ctrCache.expiresAt > now) {
    return ctrCache.ctrByToken;
  }

  if (ctrCache && !ctrInFlight) {
    // Stale-while-revalidate: return warm cache immediately and refresh in background.
    ctrInFlight = fetchProductCtrScores()
      .then((map) => {
        ctrCache = { expiresAt: Date.now() + CTR_CACHE_TTL_MS, ctrByToken: map };
        return map;
      })
      .catch(() => ctrCache?.ctrByToken ?? new Map())
      .finally(() => {
        ctrInFlight = null;
      });
    return ctrCache.ctrByToken;
  }

  if (!ctrInFlight) {
    ctrInFlight = fetchProductCtrScores()
      .then((map) => {
        ctrCache = { expiresAt: Date.now() + CTR_CACHE_TTL_MS, ctrByToken: map };
        return map;
      })
      .catch(() => new Map())
      .finally(() => {
        ctrInFlight = null;
      });
  }

  // Non-blocking cold start: return empty map immediately while warming cache in background
  // so first catalog click never waits on scanning 20,000+ visit rows.
  return new Map();
}

export function resolveProductCtrScore(
  product: { id?: string | null; slug?: string | null },
  ctrByToken: Map<string, number>
): number {
  if (!ctrByToken.size) return 0;
  const slugKey = String(product.slug ?? "").trim().toLowerCase();
  const idKey = String(product.id ?? "").trim().toLowerCase();
  return Math.max(
    slugKey ? (ctrByToken.get(slugKey) ?? 0) : 0,
    idKey ? (ctrByToken.get(idKey) ?? 0) : 0
  );
}
