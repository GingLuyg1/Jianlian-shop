import { NextResponse } from "next/server";

import { hasAdminModulePermission } from "@/lib/admin/admin-module-permissions.mjs";
import { requireApiAdmin } from "@/lib/admin/api-auth";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const ALLOWED_STATUSES = new Set([
  "pending_audit",
  "completed",
  "rejected_refunded",
  "expired_refunded",
]);

const ALLOWED_TARGET_SITES = new Set(["weavetok", "naifuair"]);
const ALLOWED_FUND_SOURCES = new Set(["paid_balance", "matured_commission"]);

function noStoreJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function maskEcoAuditEmail(raw: unknown): string {
  const value = String(raw ?? "").trim().toLowerCase();
  if (!value) return "—";
  if (value.includes("*")) return value;
  const atIdx = value.indexOf("@");
  if (atIdx <= 0) {
    return value.length <= 2 ? `${value[0] ?? "*"}***` : `${value.slice(0, 2)}***`;
  }
  const local = value.slice(0, atIdx);
  const domain = value.slice(atIdx + 1);
  const maskedLocal =
    local.length <= 1
      ? `${local}***`
      : local.length === 2
        ? `${local[0]}***`
        : `${local.slice(0, 2)}***${local.slice(-1)}`;
  return `${maskedLocal}@${domain}`;
}

function sanitizeSearchKeyword(raw: string | null): string {
  if (!raw) return "";
  // Strip PostgREST filter syntax chars (commas, parens) and LIKE wildcards to prevent filter injection.
  return raw
    .trim()
    .slice(0, 80)
    .replace(/[,()%_\\]/g, "")
    .trim();
}

function isMissingEcoTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = String(error.code ?? "").trim().toUpperCase();
  if (code === "42P01" || code === "PGRST205") return true;
  const msg = String(error.message ?? "");
  return /eco_transfer_out.*does not exist|Could not find the table.*eco_transfer_out/i.test(msg);
}

/**
 * Strictly read-only admin audit endpoint for outbound eco_transfer_out records.
 * - Authenticated via requireApiAdmin() + super_admin or reports.export module permission.
 * - Never exposes plaintext email, source_freeze_proof, email_sha256, or raw metadata.
 * - Exposes ZERO write/mutation endpoints (no POST/PUT/PATCH/DELETE).
 */
export async function GET(request: Request) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;

  const authz = admin.adminAuthorization;
  if (
    authz &&
    authz.admin_level !== "super_admin" &&
    !hasAdminModulePermission(authz, "reports.export")
  ) {
    return noStoreJson(
      { error: "无权查看跨站划转审计流水（需超级管理员或报表权限）。", code: "ADMIN_MODULE_PERMISSION_DENIED" },
      403,
    );
  }

  const limit = checkRateLimit("admin_lookup", getAdminRateLimitKey(admin.user.id, "eco_transfers_audit"));
  if (!limit.allowed) return limit.response!;

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return noStoreJson({ error: "服务端读取客户端未配置，无法查询跨站划转流水。" }, 503);
  }

  const url = new URL(request.url);
  const rawPage = Number(url.searchParams.get("page") ?? 1);
  const rawPageSize = Number(url.searchParams.get("pageSize") ?? 20);
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? Math.min(rawPage, 500) : 1;
  const pageSize = Number.isInteger(rawPageSize) && rawPageSize >= 1 ? Math.min(rawPageSize, 100) : 20;

  const statusParam = String(url.searchParams.get("status") ?? "").trim().toLowerCase();
  const targetSiteParam = String(url.searchParams.get("targetSite") ?? "").trim().toLowerCase();
  const fundSourceParam = String(url.searchParams.get("fundSource") ?? "").trim().toLowerCase();
  const keyword = sanitizeSearchKeyword(url.searchParams.get("q"));

  let query = service
    .from("eco_transfer_out")
    .select(
      "id,transfer_id,user_id,normalized_email,target_site,fund_source,amount_cents,amount_cny,status,frozen_at_unix,expires_at_unix,hub_submitted_at,hub_submit_attempts,hub_last_error,dst_ledger_id,completed_at_unix,refund_reason,refunded_at_unix,debit_transaction_no,refund_transaction_no,created_at,updated_at",
      { count: "exact" },
    );

  if (statusParam && statusParam !== "all" && ALLOWED_STATUSES.has(statusParam)) {
    query = query.eq("status", statusParam);
  }
  if (targetSiteParam && targetSiteParam !== "all" && ALLOWED_TARGET_SITES.has(targetSiteParam)) {
    query = query.eq("target_site", targetSiteParam);
  }
  if (fundSourceParam && fundSourceParam !== "all" && ALLOWED_FUND_SOURCES.has(fundSourceParam)) {
    query = query.eq("fund_source", fundSourceParam);
  }
  if (keyword) {
    query = query.or(
      [
        `transfer_id.ilike.%${keyword}%`,
        `normalized_email.ilike.%${keyword}%`,
        `debit_transaction_no.ilike.%${keyword}%`,
        `refund_transaction_no.ilike.%${keyword}%`,
        `dst_ledger_id.ilike.%${keyword}%`,
      ].join(","),
    );
  }

  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  const { data, count, error } = await query
    .order("created_at", { ascending: false })
    .range(from, to);

  if (error) {
    if (isMissingEcoTableError(error)) {
      return noStoreJson({
        ok: true,
        schemaReady: false,
        readOnly: true,
        page,
        pageSize,
        total: 0,
        rows: [],
      });
    }
    console.error("[Admin EcoTransfers Audit] query error:", error.message);
    return noStoreJson({ error: "读取跨站划转审计流水失败，请稍后重试。" }, 500);
  }

  const rows = (Array.isArray(data) ? data : []).map((row) => {
    const r = row as Record<string, unknown>;
    const completedUnix = typeof r.completed_at_unix === "number" ? r.completed_at_unix : null;
    const refundedUnix = typeof r.refunded_at_unix === "number" ? r.refunded_at_unix : null;
    const terminalAtIso = completedUnix
      ? new Date(completedUnix * 1000).toISOString()
      : refundedUnix
        ? new Date(refundedUnix * 1000).toISOString()
        : null;
    return {
      id: String(r.id ?? ""),
      transferId: String(r.transfer_id ?? ""),
      userId: String(r.user_id ?? ""),
      maskedEmail: maskEcoAuditEmail(r.normalized_email),
      targetSite: String(r.target_site ?? ""),
      fundSource: String(r.fund_source ?? ""),
      amountCents: Number(r.amount_cents ?? 0),
      amountCny: Number(r.amount_cny ?? 0),
      status: String(r.status ?? ""),
      hubSubmitted: Boolean(r.hub_submitted_at),
      hubSubmittedAt: typeof r.hub_submitted_at === "string" ? r.hub_submitted_at : null,
      hubSubmitAttempts: Number(r.hub_submit_attempts ?? 0),
      hubLastError:
        typeof r.hub_last_error === "string" && r.hub_last_error.trim()
          ? r.hub_last_error.trim().slice(0, 160)
          : null,
      dstLedgerId: typeof r.dst_ledger_id === "string" ? r.dst_ledger_id : null,
      debitTransactionNo: typeof r.debit_transaction_no === "string" ? r.debit_transaction_no : null,
      refundTransactionNo: typeof r.refund_transaction_no === "string" ? r.refund_transaction_no : null,
      refundReason:
        typeof r.refund_reason === "string" && r.refund_reason.trim()
          ? r.refund_reason.trim().slice(0, 200)
          : null,
      createdAt: typeof r.created_at === "string" ? r.created_at : null,
      terminalAt: terminalAtIso,
      frozenAtUnix: typeof r.frozen_at_unix === "number" ? r.frozen_at_unix : null,
      expiresAtUnix: typeof r.expires_at_unix === "number" ? r.expires_at_unix : null,
    };
  });

  return noStoreJson({
    ok: true,
    schemaReady: true,
    readOnly: true,
    page,
    pageSize,
    total: typeof count === "number" ? count : rows.length,
    rows,
  });
}
