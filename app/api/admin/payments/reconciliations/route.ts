import { NextResponse } from "next/server";

import { getServerAdminContext } from "@/lib/auth/require-admin";
import type { AdminPaymentReconciliation } from "@/lib/payments/admin-payment-types";
import {
  RECONCILIATION_DIFFERENCE_TYPES,
  RECONCILIATION_RESULTS,
  getReconciliationErrorMessage,
  isReconciliationSchemaMissing,
  normalizeReconciliationRows,
} from "@/lib/payments/reconciliation-service";
import { boundedListInteger, sanitizePostgrestFilterTerm } from "@/lib/security/postgrest-sanitize";
import { chunkArray, POSTGREST_PAGE_SIZE, selectAllPaginated } from "@/lib/supabase/paginated-select";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const SELECT =
  "id,reconciliation_no,payment_session_id,business_type,business_id,channel_code,provider,local_status,provider_status,local_amount,provider_amount,currency,result,difference_type,error_code,error_message,checked_at,resolved_at,resolution,risk_level,provider_trade_no,local_trade_no,provider_summary,recovery_action,recovery_status,recovery_error,created_at,updated_at";

const ATTENTION_RESULTS = new Set(["mismatched", "query_failed", "manual_review", "pending"]);

function getReconciliationGroupKey(row: AdminPaymentReconciliation): string {
  return row.payment_session_id || row.business_id || row.id;
}

export async function GET(request: Request) {
  const admin = await getServerAdminContext();
  if (!admin.ok) return NextResponse.json({ error: admin.message }, { status: admin.status });

  const { searchParams } = new URL(request.url);
  const page = boundedListInteger(searchParams.get("page"), 1, 1, 100000);
  const pageSize = boundedListInteger(searchParams.get("pageSize"), 20, 10, 100);
  const search = sanitizePostgrestFilterTerm(searchParams.get("search") ?? "", 120);
  const result = searchParams.get("result") ?? "all";
  const differenceType = searchParams.get("differenceType") ?? "all";
  const dedupe = searchParams.get("dedupe") !== "all";
  const from = (page - 1) * pageSize;

  const reader = getSupabaseServiceRoleClient() ?? admin.supabase;

  try {
    if (!dedupe) {
      let query = admin.supabase
        .from("payment_reconciliations")
        .select(SELECT, { count: "exact" })
        .order("checked_at", { ascending: false });
      if (result === "attention") {
        query = query.in("result", ["mismatched", "query_failed", "manual_review", "pending"]);
      } else if (RECONCILIATION_RESULTS.includes(result as any)) {
        query = query.eq("result", result);
      }
      if (RECONCILIATION_DIFFERENCE_TYPES.includes(differenceType as any)) {
        query = query.eq("difference_type", differenceType);
      }
      if (search) {
        query = query.or(`reconciliation_no.ilike.%${search}%,business_id.ilike.%${search}%,channel_code.ilike.%${search}%`);
      }
      const { data, error, count } = await query.range(from, from + pageSize - 1);
      if (error) throw error;
      const normalized = normalizeReconciliationRows((data ?? []) as Record<string, unknown>[]);
      return NextResponse.json({ reconciliations: normalized, count: count ?? 0, deduped: false });
    }

    // Default owner-friendly mode: collapse multiple historical check attempts per payment_session / business_id
    // into a single latest row, so already-resolved orders never trigger false alarms from earlier failed attempts.
    const allRes = await selectAllPaginated<Record<string, unknown>>(
      (rangeFrom, rangeTo) =>
        reader
          .from("payment_reconciliations")
          .select(SELECT)
          .order("checked_at", { ascending: false })
          .range(rangeFrom, rangeTo) as unknown as PromiseLike<{
          data: Record<string, unknown>[] | null;
          error: { code?: string; message?: string } | null;
        }>,
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: 5000 }
    );
    if (allRes.error) throw allRes.error;

    const normalizedAll = normalizeReconciliationRows(allRes.rows);
    const latestMap = new Map<string, AdminPaymentReconciliation>();
    const countsByKey = new Map<string, number>();

    for (const row of normalizedAll) {
      const key = getReconciliationGroupKey(row);
      countsByKey.set(key, (countsByKey.get(key) ?? 0) + 1);
      if (!latestMap.has(key)) {
        latestMap.set(key, row);
      }
    }

    let latestRows: AdminPaymentReconciliation[] = Array.from(latestMap.entries()).map(([key, row]) => ({
      ...row,
      attempt_count: countsByKey.get(key) ?? 1,
    }));

    // Enrich with live payment_sessions status & readable business_no
    const sessionIds = Array.from(
      new Set(latestRows.map((r) => r.payment_session_id).filter((id): id is string => Boolean(id)))
    );
    const sessionInfoById = new Map<string, { status: string | null; business_no: string | null }>();
    for (const ids of chunkArray(sessionIds, 200)) {
      const { data: sessionRows } = await reader
        .from("payment_sessions")
        .select("id,status,business_no")
        .in("id", ids);
      if (Array.isArray(sessionRows)) {
        for (const s of sessionRows as Array<{ id: string; status?: string | null; business_no?: string | null }>) {
          sessionInfoById.set(String(s.id), {
            status: s.status ? String(s.status) : null,
            business_no: s.business_no ? String(s.business_no) : null,
          });
        }
      }
    }

    latestRows = latestRows.map((row) => {
      const sInfo = row.payment_session_id ? sessionInfoById.get(row.payment_session_id) : undefined;
      return {
        ...row,
        session_status: sInfo?.status ?? null,
        business_no: sInfo?.business_no ?? row.business_id,
      };
    });

    const lowerSearch = search.toLowerCase();
    const filtered = latestRows.filter((row) => {
      if (result === "attention") {
        if (!ATTENTION_RESULTS.has(row.result)) return false;
      } else if (result !== "all" && RECONCILIATION_RESULTS.includes(result as any)) {
        if (row.result !== result) return false;
      }
      if (differenceType !== "all" && RECONCILIATION_DIFFERENCE_TYPES.includes(differenceType as any)) {
        if (row.difference_type !== differenceType) return false;
      }
      if (lowerSearch) {
        const hay = [row.reconciliation_no, row.business_no, row.business_id, row.channel_code, row.payment_session_id]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(lowerSearch)) return false;
      }
      return true;
    });

    const pageRows = filtered.slice(from, from + pageSize);
    return NextResponse.json({
      reconciliations: pageRows,
      count: filtered.length,
      totalRawCount: normalizedAll.length,
      deduped: true,
    });
  } catch (error) {
    return NextResponse.json(
      { error: getReconciliationErrorMessage(error) },
      { status: isReconciliationSchemaMissing(error) ? 503 : 500 }
    );
  }
}
