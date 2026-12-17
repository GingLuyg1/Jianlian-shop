import { NextResponse } from "next/server";

import { getServerAdminContext } from "@/lib/auth/require-admin";
import { expireOverduePaymentsAndRecharges } from "@/lib/payments/expire-stale-records";
import {
  adminRechargeSelect,
  attachPaymentSessionRefs,
  isPaymentSchemaMissing,
  normalizeRechargeRow,
  sanitizePaymentError,
} from "@/lib/payments/admin-payment-queries";
import { requiresRechargeAdminAttention } from "@/lib/recharges/admin-attention";
import { sanitizePostgrestFilterTerm } from "@/lib/security/postgrest-sanitize";
import { getShanghaiDayBoundsIso } from "@/lib/supabase/paginated-select";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const EXPIRE_SWEEP_COOLDOWN_MS = 60_000;
const REVIEW_CANDIDATE_MAX_ROWS = 500;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let lastExpireSweepAt = 0;

function triggerBackgroundExpireSweep(service: ReturnType<typeof getSupabaseServiceRoleClient>) {
  if (!service) return;
  const now = Date.now();
  if (now - lastExpireSweepAt < EXPIRE_SWEEP_COOLDOWN_MS) return;
  lastExpireSweepAt = now;
  void expireOverduePaymentsAndRecharges(service).catch(() => null);
}

function parsePositiveInt(raw: string | null, fallback: number, min: number, max: number) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

function mapStatusToRechargeStatuses(status: string): string[] | null {
  switch (status) {
    case "paid":
      return ["paid", "succeeded", "completed"];
    case "processing":
      return ["processing", "submitted", "under_review", "reviewing", "approved"];
    case "pending":
      return ["pending", "waiting_payment", "created"];
    case "failed":
      return ["failed", "rejected"];
    case "expired":
      return ["expired"];
    case "cancelled":
      return ["cancelled", "canceled", "closed"];
    case "refunded":
      return ["refunded"];
    default:
      return null;
  }
}

export async function GET(request: Request) {
  const admin = await getServerAdminContext();
  if (!admin.ok) return NextResponse.json({ error: admin.message }, { status: admin.status });

  const { searchParams } = new URL(request.url);
  const page = parsePositiveInt(searchParams.get("page"), 1, 1, 10000);
  const pageSize = parsePositiveInt(searchParams.get("pageSize"), 20, 10, 100);
  const search = (searchParams.get("search") ?? "").trim();
  const channel = (searchParams.get("channel") ?? "all").trim();
  const status = (searchParams.get("status") ?? "all").trim();
  const startDate = searchParams.get("startDate") ?? "";
  const endDate = searchParams.get("endDate") ?? "";
  const sort = searchParams.get("sort") ?? "created_desc";
  const reviewOnly = searchParams.get("view") === "review";

  const startBounds = startDate ? getShanghaiDayBoundsIso(startDate) : null;
  const endBounds = endDate ? getShanghaiDayBoundsIso(endDate) : null;
  const isAmountSort = sort === "amount_desc" || sort === "amount_asc";
  const ascending = sort === "created_asc" || sort === "amount_asc";
  const from = (page - 1) * pageSize;

  try {
    const service = getSupabaseServiceRoleClient();
    const reader = service ?? admin.supabase;
    // Non-blocking throttled expiration sweep (never stalls admin pagination).
    triggerBackgroundExpireSweep(service);

    const safeSearch = search ? sanitizePostgrestFilterTerm(search, 120) : "";
    const safeChannel = channel && channel !== "all" ? sanitizePostgrestFilterTerm(channel, 60) : "";

    let matchedRechargeIds: string[] = [];
    if (safeSearch) {
      const { data: sessionMatches } = await reader
        .from("payment_sessions")
        .select("business_id")
        .eq("business_type", "recharge")
        .or(
          `session_no.ilike.%${safeSearch}%,provider_order_no.ilike.%${safeSearch}%,provider_transaction_id.ilike.%${safeSearch}%`
        )
        .limit(100);
      matchedRechargeIds = Array.from(
        new Set(
          ((sessionMatches ?? []) as Array<{ business_id?: unknown }>)
            .map((r) => (typeof r.business_id === "string" ? r.business_id : ""))
            .filter(Boolean)
        )
      ).slice(0, 100);
    }

    let query = admin.supabase
      .from("account_recharges")
      .select(adminRechargeSelect, { count: "exact" });

    if (startBounds) query = query.gte("created_at", startBounds.startIso);
    if (endBounds) query = query.lte("created_at", endBounds.endIso);
    if (safeChannel) {
      query = query.or(`channel_code.eq.${safeChannel},channel.eq.${safeChannel}`);
    }
    if (status && status !== "all") {
      if (status === "expired") {
        const overdueIso = new Date(Date.now() - 60_000).toISOString();
        query = query.or(
          `status.eq.expired,and(status.in.(pending,waiting_payment,created),expires_at.lt.${overdueIso})`
        );
      } else {
        const mapped = mapStatusToRechargeStatuses(status);
        if (mapped) query = query.in("status", mapped);
        else query = query.eq("status", status);
      }
    }
    if (safeSearch) {
      const clauses = [
        `recharge_no.ilike.%${safeSearch}%`,
        `user_email.ilike.%${safeSearch}%`,
        `provider_trade_no.ilike.%${safeSearch}%`,
        `transaction_reference.ilike.%${safeSearch}%`,
      ];
      if (UUID_PATTERN.test(safeSearch)) {
        clauses.unshift(`id.eq.${safeSearch}`, `user_id.eq.${safeSearch}`);
      }
      if (matchedRechargeIds.length > 0) {
        clauses.push(`id.in.(${matchedRechargeIds.join(",")})`);
      }
      query = query.or(clauses.join(","));
    }

    query = isAmountSort
      ? query.order("payable_amount", { ascending, nullsFirst: false }).order("created_at", { ascending: false })
      : query.order("created_at", { ascending });

    if (reviewOnly) {
      // Narrow DB candidates before applying requiresRechargeAdminAttention predicate; bounded to 500 rows.
      query = query.not("status", "in", "(paid,succeeded)");
      if (!safeSearch && status !== "expired") {
        query = query.or(
          "status.in.(submitted,reviewing,approved,failed),exception_type.not.is.null,error_summary.not.is.null"
        );
      }
      const { data, error } = await query.range(0, REVIEW_CANDIDATE_MAX_ROWS - 1);
      if (error) throw error;
      const attentionRows = ((data ?? []) as Record<string, unknown>[]).filter(requiresRechargeAdminAttention);
      const pageSlice = attentionRows.slice(from, from + pageSize).map(normalizeRechargeRow);
      const payments = await attachPaymentSessionRefs(reader, pageSlice);
      return NextResponse.json({ payments, count: attentionRows.length });
    }

    const { data, error, count } = await query.range(from, from + pageSize - 1);
    if (error) throw error;
    const pageRows = ((data ?? []) as Record<string, unknown>[]).map(normalizeRechargeRow);
    // Enrich payment_sessions ONLY for the current page (<= 20 rows).
    const payments = await attachPaymentSessionRefs(reader, pageRows);
    return NextResponse.json({ payments, count: count ?? pageRows.length });
  } catch (error) {
    return NextResponse.json(
      { error: sanitizePaymentError(error) },
      { status: isPaymentSchemaMissing(error) ? 503 : 500 }
    );
  }
}
