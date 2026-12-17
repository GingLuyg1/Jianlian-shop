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

export async function GET(request: Request) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;

  const forceFresh = new URL(request.url).searchParams.get("fresh") === "1";
  const service = getSupabaseServiceRoleClient() ?? admin.supabase;

  const payload = await pendingBadgesCache.getOrLoad(async () => {
    const [ticketsResult, apiApplications, privacyRequests, refunds] = await Promise.all([
      getAdminTicketCountsFast().catch(() => ({ total: 0, processing: 0, completed: 0, flagged: 0, unread: 0 })),
      safeHeadCount(
        service
          .from("agent_applications")
          .select("id", { count: "exact", head: true })
          .eq("status", "pending")
      ),
      safeHeadCount(
        service
          .from("privacy_requests")
          .select("id", { count: "exact", head: true })
          .in("status", ["requested", "verifying", "blocked", "approved", "processing"])
      ),
      safeHeadCount(
        service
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
  }, forceFresh);

  return NextResponse.json(payload, {
    headers: { "Cache-Control": "private, max-age=15" },
  });
}
