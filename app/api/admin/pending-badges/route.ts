import { NextResponse } from "next/server";

import { requireApiAdmin } from "@/lib/admin/api-auth";
import { createSingletonTtlCache } from "@/lib/cache/server-memory-cache";
import { REFUND_ACTIVE_STATUSES } from "@/lib/refunds/refund-utils";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { getAdminTicketCountsFast } from "@/lib/tickets/server";

export const dynamic = "force-dynamic";

type PendingBadgesPayload = {
  tickets: number;
  refunds: number;
  apiApplications: number;
  privacyRequests: number;
  groups: {
    trade: number;
    users: number;
  };
};

const PENDING_BADGES_CACHE_TTL_MS = 30_000;
const pendingBadgesCache = createSingletonTtlCache<PendingBadgesPayload>({
  ttlMs: PENDING_BADGES_CACHE_TTL_MS,
  staleWhileRevalidateMs: 10_000,
  namespaces: ["admin_badges"],
});

async function safeHeadCount(
  queryPromise: PromiseLike<{ count: number | null; error: { code?: string; message?: string } | null }>
): Promise<number> {
  try {
    const { count, error } = await queryPromise;
    if (error) return 0;
    return Number(count ?? 0);
  } catch {
    return 0;
  }
}

async function loadPendingBadgesWithClient(client: NonNullable<ReturnType<typeof getSupabaseServiceRoleClient>>): Promise<PendingBadgesPayload> {
  const [ticketsResult, apiApplications, privacyRequests, refunds] = await Promise.all([
    getAdminTicketCountsFast().catch(() => ({ total: 0, processing: 0, completed: 0, flagged: 0, unread: 0 })),
    safeHeadCount(
      client
        .from("agent_applications")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending")
    ),
    safeHeadCount(
      client
        .from("privacy_requests")
        .select("id", { count: "exact", head: true })
        .in("status", ["requested", "verifying", "blocked", "approved", "processing"])
    ),
    safeHeadCount(
      client
        .from("refund_requests")
        .select("id", { count: "exact", head: true })
        .in("status", [...REFUND_ACTIVE_STATUSES])
    ),
  ]);

  const tickets = Number(ticketsResult?.processing ?? 0);
  return {
    tickets,
    refunds,
    apiApplications,
    privacyRequests,
    groups: {
      trade: tickets + refunds,
      users: apiApplications + privacyRequests,
    },
  };
}

export async function GET(request: Request) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;

  const forceFresh = new URL(request.url).searchParams.get("fresh") === "1";
  const hasServiceRole = Boolean(getSupabaseServiceRoleClient());

  // Only share the SWR cache when backed by the cookie-free service role client;
  // never capture a request-scoped cookie client inside SWR background refresh closures.
  const payload = hasServiceRole
    ? await pendingBadgesCache.getOrLoad(async () => {
        const service = getSupabaseServiceRoleClient();
        if (!service) {
          throw new Error("SERVICE_ROLE_UNAVAILABLE");
        }
        return loadPendingBadgesWithClient(service);
      }, forceFresh)
    : await loadPendingBadgesWithClient(admin.supabase);

  return NextResponse.json(payload, {
    headers: { "Cache-Control": "private, max-age=15" },
  });
}
