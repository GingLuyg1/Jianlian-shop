import { NextResponse } from "next/server";

import { adminAuthErrorResponse, getServerAdminContext } from "@/lib/auth/require-admin";
import type { AdminPaymentReconciliation } from "@/lib/payments/admin-payment-types";
import { enrichReconciliationRows } from "@/lib/payments/reconciliation-account-enrichment";
import {
  RECONCILIATION_DIFFERENCE_TYPES,
  RECONCILIATION_RESULTS,
  getReconciliationErrorMessage,
  isReconciliationSchemaMissing,
  normalizeReconciliationRows,
} from "@/lib/payments/reconciliation-service";
import { isReconciliationTrulyActionable } from "@/lib/payments/reconciliation-live-display";
import { boundedListInteger, sanitizePostgrestFilterTerm } from "@/lib/security/postgrest-sanitize";
import { POSTGREST_PAGE_SIZE, chunkArray, selectAllPaginated } from "@/lib/supabase/paginated-select";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const SELECT =
  "id,reconciliation_no,payment_session_id,business_type,business_id,channel_code,provider,local_status,provider_status,local_amount,provider_amount,currency,result,difference_type,error_code,error_message,checked_at,resolved_at,resolution,risk_level,provider_trade_no,local_trade_no,provider_summary,recovery_action,recovery_status,recovery_error,created_at,updated_at";

// Lightweight column set for dedupe scan (excludes large JSONB `provider_summary` and verbose error text).
const DEDUPE_SCAN_SELECT =
  "id,reconciliation_no,payment_session_id,business_type,business_id,channel_code,provider,local_status,provider_status,local_amount,provider_amount,currency,result,difference_type,checked_at,resolved_at,resolution,risk_level,provider_trade_no,local_trade_no,recovery_action,recovery_status,created_at,updated_at";

const DEFAULT_DEDUPE_WINDOW_DAYS = 30;
const SEARCH_DEDUPE_WINDOW_DAYS = 180;
const MAX_DEDUPE_WINDOW_DAYS = 366;
const DEDUPE_SCAN_MAX_ROWS = 1000;

const ATTENTION_RESULTS = new Set(["mismatched", "query_failed", "manual_review", "pending"]);

function getReconciliationGroupKey(row: AdminPaymentReconciliation): string {
  return row.payment_session_id || row.business_id || row.id;
}

async function resolveSearchBusinessIds(
  reader: any,
  search: string
): Promise<string[]> {
  if (!search) return [];
  const matchedBusinessIds = new Set<string>();
  const [orderMatches, rechargeMatches] = await Promise.all([
    reader
      .from("orders")
      .select("id,order_no")
      .or(`customer_email.ilike.%${search}%,order_no.ilike.%${search}%`)
      .limit(200),
    reader
      .from("account_recharges")
      .select("id,recharge_no")
      .or(`user_email.ilike.%${search}%,recharge_no.ilike.%${search}%`)
      .limit(200),
  ]);
  for (const o of (orderMatches.data ?? []) as Array<{ id?: string | null; order_no?: string | null }>) {
    if (o.id) matchedBusinessIds.add(o.id);
    if (o.order_no) matchedBusinessIds.add(o.order_no);
  }
  for (const r of (rechargeMatches.data ?? []) as Array<{ id?: string | null; recharge_no?: string | null }>) {
    if (r.id) matchedBusinessIds.add(r.id);
    if (r.recharge_no) matchedBusinessIds.add(r.recharge_no);
  }
  return Array.from(matchedBusinessIds).slice(0, 100);
}

function buildSearchOrClause(search: string, matchedBusinessIds: string[]): string {
  const orClauses = [
    `reconciliation_no.ilike.%${search}%`,
    `business_id.ilike.%${search}%`,
    `channel_code.ilike.%${search}%`,
  ];
  if (matchedBusinessIds.length > 0) {
    const safeIds = matchedBusinessIds
      .map((id) => `"${id.replace(/"/g, "")}"`)
      .join(",");
    orClauses.push(`business_id.in.(${safeIds})`);
  }
  return orClauses.join(",");
}

export async function GET(request: Request) {
  const admin = await getServerAdminContext();
  if (!admin.ok) return adminAuthErrorResponse(admin);

  const { searchParams } = new URL(request.url);
  const page = boundedListInteger(searchParams.get("page"), 1, 1, 100000);
  const pageSize = boundedListInteger(searchParams.get("pageSize"), 20, 10, 100);
  const search = sanitizePostgrestFilterTerm(searchParams.get("search") ?? "", 120);
  const result = searchParams.get("result") ?? "all";
  const differenceType = searchParams.get("differenceType") ?? "all";
  const dedupe = searchParams.get("dedupe") !== "all";
  const rawDays = searchParams.get("days");
  const windowDays = rawDays
    ? boundedListInteger(rawDays, DEFAULT_DEDUPE_WINDOW_DAYS, 1, MAX_DEDUPE_WINDOW_DAYS)
    : search
      ? SEARCH_DEDUPE_WINDOW_DAYS
      : DEFAULT_DEDUPE_WINDOW_DAYS;
  const sinceIso = new Date(Date.now() - windowDays * 86_400_000).toISOString();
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
        const matchedBusinessIds = await resolveSearchBusinessIds(reader, search);
        query = query.or(buildSearchOrClause(search, matchedBusinessIds));
      }
      const { data, error, count } = await query.range(from, from + pageSize - 1);
      if (error) throw error;
      const normalized = normalizeReconciliationRows((data ?? []) as Record<string, unknown>[]);
      const enriched = await enrichReconciliationRows(reader, normalized);
      return NextResponse.json({ reconciliations: enriched, count: count ?? 0, deduped: false });
    }

    // Default owner-friendly mode: collapse multiple historical check attempts per payment_session / business_id
    // into a single latest row, with DB-side time-window & search/filter pushdown, lean scan columns,
    // and enrichment strictly limited to the current page (<= pageSize rows) instead of 5000 rows.
    const matchedBusinessIds = search ? await resolveSearchBusinessIds(reader, search) : [];
    const searchOrClause = search ? buildSearchOrClause(search, matchedBusinessIds) : null;

    const allRes = await selectAllPaginated<Record<string, unknown>>(
      (rangeFrom, rangeTo) => {
        let q = reader
          .from("payment_reconciliations")
          .select(DEDUPE_SCAN_SELECT)
          .gte("created_at", sinceIso)
          .order("checked_at", { ascending: false });
        if (RECONCILIATION_DIFFERENCE_TYPES.includes(differenceType as any)) {
          q = q.eq("difference_type", differenceType);
        }
        if (searchOrClause) {
          q = q.or(searchOrClause);
        }
        return q.range(rangeFrom, rangeTo) as unknown as PromiseLike<{
          data: Record<string, unknown>[] | null;
          error: { code?: string; message?: string } | null;
        }>;
      },
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: DEDUPE_SCAN_MAX_ROWS }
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

    const latestRows: AdminPaymentReconciliation[] = Array.from(latestMap.entries()).map(([key, row]) => ({
      ...row,
      attempt_count: countsByKey.get(key) ?? 1,
    }));

    let rowsForFilter = latestRows;
    if (result === "attention") {
      const candidateSessionIds = Array.from(
        new Set(
          latestRows
            .filter((row) => ATTENTION_RESULTS.has(row.result) && row.payment_session_id)
            .map((row) => row.payment_session_id as string)
        )
      );
      if (candidateSessionIds.length > 0) {
        const sessionStatusById = new Map<string, string>();
        for (const ids of chunkArray(candidateSessionIds, 200)) {
          const { data: sessionRows } = await reader
            .from("payment_sessions")
            .select("id,status")
            .in("id", ids);
          if (Array.isArray(sessionRows)) {
            for (const s of sessionRows as Array<{ id?: string | null; status?: string | null }>) {
              if (s.id && s.status) {
                sessionStatusById.set(s.id, s.status);
              }
            }
          }
        }
        rowsForFilter = latestRows.map((row) => {
          const liveStatus = row.payment_session_id ? sessionStatusById.get(row.payment_session_id) : undefined;
          return liveStatus ? { ...row, session_status: liveStatus } : row;
        });
      }
    }

    const filtered = rowsForFilter.filter((row) => {
      if (result === "attention") {
        if (!isReconciliationTrulyActionable(row)) return false;
      } else if (result !== "all" && RECONCILIATION_RESULTS.includes(result as any)) {
        if (row.result !== result) return false;
      }
      if (differenceType !== "all" && RECONCILIATION_DIFFERENCE_TYPES.includes(differenceType as any)) {
        if (row.difference_type !== differenceType) return false;
      }
      return true;
    });

    const pageCandidates = filtered.slice(from, from + pageSize);
    if (pageCandidates.length === 0) {
      return NextResponse.json({
        reconciliations: [],
        count: filtered.length,
        totalRawCount: normalizedAll.length,
        deduped: true,
        windowDays,
      });
    }

    // Hydrate full detail columns (including provider_summary / error_message) ONLY for the current page.
    const pageIds = pageCandidates.map((r) => r.id).filter(Boolean);
    const { data: fullRows } = await reader
      .from("payment_reconciliations")
      .select(SELECT)
      .in("id", pageIds);
    const fullById = new Map<string, AdminPaymentReconciliation>();
    if (Array.isArray(fullRows)) {
      for (const r of normalizeReconciliationRows(fullRows as Record<string, unknown>[])) {
        fullById.set(r.id, r);
      }
    }
    const hydratedPageRows = pageCandidates.map((candidate) => {
      const full = fullById.get(candidate.id);
      return full ? { ...full, attempt_count: candidate.attempt_count } : candidate;
    });

    // Enrich with live payment_sessions status, readable business_no, and user email ONLY for the current page!
    const enrichedPageRows = await enrichReconciliationRows(reader, hydratedPageRows);

    return NextResponse.json({
      reconciliations: enrichedPageRows,
      count: filtered.length,
      totalRawCount: normalizedAll.length,
      deduped: true,
      windowDays,
    });
  } catch (error) {
    return NextResponse.json(
      { error: getReconciliationErrorMessage(error) },
      { status: isReconciliationSchemaMissing(error) ? 503 : 500 }
    );
  }
}
