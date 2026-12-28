import { NextResponse } from "next/server";

import { requireApiSuperAdmin } from "@/lib/admin/api-auth";
import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { resolveAdminDateRangeBounds } from "@/lib/admin/date-range";
import { formatDateTime } from "@/lib/i18n/datetime";
import {
  applyRefundStatusFilter,
  findRefundIdsForSearch,
  isRefundDisplayChannelFilter,
  loadDisplayChannelFilteredPage,
  loadProfilesById,
  normalizeAdminRefund,
  RefundSearchTooBroadError,
  SEARCH_TOO_BROAD_MESSAGE,
  type RefundQueryRow,
} from "@/lib/refunds/admin-refund-query";
import { normalizeRefundError } from "@/lib/refunds/refund-utils";
import {
  buildCsvDocument,
  CSV_FILTERED_EXPORT_MAX_ROWS,
  maskExportEmail,
} from "@/lib/reports/csv-export.mjs";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

function formatAmount(value: unknown): string {
  if (value === null || value === undefined || value === "") return "";
  const num = Number(value);
  return Number.isFinite(num) ? num.toFixed(2) : "";
}

export async function GET(request: Request) {
  const admin = await requireApiSuperAdmin();
  if (!admin.ok) {
    await writeAdminAuditLog({
      request,
      action: "export_refunds_csv",
      module: "orders",
      result: "denied",
      errorMessage: "无超级管理员权限，不可导出退款台账",
    });
    return admin.response;
  }

  const rateLimit = checkRateLimit("admin_write", getAdminRateLimitKey(admin.user.id, "refunds_export"));
  if (!rateLimit.allowed) return rateLimit.response!;

  const supabase = getSupabaseServiceRoleClient();
  if (!supabase) {
    return NextResponse.json({ error: "退款导出服务暂时不可用，请稍后重试。" }, { status: 503 });
  }

  const { searchParams } = new URL(request.url);
  const status = searchParams.get("status")?.trim();
  const q = (searchParams.get("q") ?? searchParams.get("search") ?? "").trim();
  const channel = searchParams.get("channel")?.trim();
  const startRaw = searchParams.get("start")?.trim() || searchParams.get("startDate")?.trim();
  const endRaw = searchParams.get("end")?.trim() || searchParams.get("endDate")?.trim();
  const { startIso: start, endIso: end } = resolveAdminDateRangeBounds(startRaw, endRaw);

  try {
    const matchingRefundIds = q ? await findRefundIdsForSearch(supabase, q) : null;
    let refundRows: RefundQueryRow[] = [];

    if (matchingRefundIds && matchingRefundIds.length === 0) {
      refundRows = [];
    } else if (isRefundDisplayChannelFilter(channel)) {
      const channelRes = await loadDisplayChannelFilteredPage(supabase, {
        channel,
        status,
        start,
        end,
        matchingRefundIds,
        from: 0,
        to: CSV_FILTERED_EXPORT_MAX_ROWS,
        maxMatched: CSV_FILTERED_EXPORT_MAX_ROWS,
      });
      if (channelRes.error) throw channelRes.error;
      if (channelRes.total > CSV_FILTERED_EXPORT_MAX_ROWS) {
        const errorMessage = `当前筛选结果超过单次导出上限 ${CSV_FILTERED_EXPORT_MAX_ROWS} 条，请缩小日期或筛选范围后重试。`;
        await writeAdminAuditLog({
          request,
          admin: { id: admin.user.id, email: admin.user.email },
          action: "export_refunds_csv",
          module: "orders",
          targetType: "refund_export",
          result: "denied",
          errorCode: "EXPORT_ROW_LIMIT_EXCEEDED",
          errorMessage,
          metadata: { channel, matched: channelRes.total, limit: CSV_FILTERED_EXPORT_MAX_ROWS },
        });
        return NextResponse.json({ error: errorMessage }, { status: 400 });
      }
      refundRows = channelRes.rows.slice(0, CSV_FILTERED_EXPORT_MAX_ROWS);
    } else {
      const batchSize = 1000;
      for (let offset = 0; offset < CSV_FILTERED_EXPORT_MAX_ROWS + 1; offset += batchSize) {
        const to = Math.min(offset + batchSize - 1, CSV_FILTERED_EXPORT_MAX_ROWS);
        let query = supabase
          .from("refund_requests")
          .select(
            "*,orders(order_no,customer_email,total_amount,currency,status,payment_status,payment_method,delivery_type,created_at)",
            offset === 0 ? { count: "exact" } : undefined
          )
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(offset, to);

        query = applyRefundStatusFilter(query, status);
        if (channel && channel !== "all") query = query.eq("refund_method", channel);
        if (start) query = query.gte("created_at", start);
        if (end) query = query.lte("created_at", end);
        if (matchingRefundIds) query = query.in("id", matchingRefundIds);

        const { data, error, count } = await query;
        if (error) throw error;
        if (offset === 0 && typeof count === "number" && count > CSV_FILTERED_EXPORT_MAX_ROWS) {
          const errorMessage = `当前筛选结果共 ${count} 条，超过单次导出上限 ${CSV_FILTERED_EXPORT_MAX_ROWS} 条，请缩小日期或筛选范围后重试。`;
          await writeAdminAuditLog({
            request,
            admin: { id: admin.user.id, email: admin.user.email },
            action: "export_refunds_csv",
            module: "orders",
            targetType: "refund_export",
            result: "denied",
            errorCode: "EXPORT_ROW_LIMIT_EXCEEDED",
            errorMessage,
            metadata: { total: count, limit: CSV_FILTERED_EXPORT_MAX_ROWS },
          });
          return NextResponse.json({ error: errorMessage }, { status: 400 });
        }
        const batch = (data ?? []) as RefundQueryRow[];
        refundRows.push(...batch);
        if (refundRows.length > CSV_FILTERED_EXPORT_MAX_ROWS) {
          const errorMessage = `当前筛选结果超过单次导出上限 ${CSV_FILTERED_EXPORT_MAX_ROWS} 条，请缩小日期或筛选范围后重试。`;
          await writeAdminAuditLog({
            request,
            admin: { id: admin.user.id, email: admin.user.email },
            action: "export_refunds_csv",
            module: "orders",
            targetType: "refund_export",
            result: "denied",
            errorCode: "EXPORT_ROW_LIMIT_EXCEEDED",
            errorMessage,
            metadata: { collected: refundRows.length, limit: CSV_FILTERED_EXPORT_MAX_ROWS },
          });
          return NextResponse.json({ error: errorMessage }, { status: 400 });
        }
        if (batch.length < to - offset + 1) break;
      }
    }

    const profilesById = await loadProfilesById(supabase, refundRows);
    const normalized = refundRows.map((row) =>
      normalizeAdminRefund(row, profilesById.get(String(row.user_id ?? "")) ?? null)
    );

    // Strict export projection: masked email only, NEVER contactInfo, reviewNote, userVisibleNote, or snapshots.
    const headers = [
      "退款单号",
      "订单编号",
      "用户邮箱(脱敏)",
      "申请金额",
      "实退金额",
      "币种",
      "退回渠道",
      "退款原因",
      "状态",
      "创建时间(Asia/Shanghai)",
      "完成时间(Asia/Shanghai)",
    ];
    const rows = normalized.map((item) => [
      item.refundNo,
      item.orderNo,
      item.userEmail ? maskExportEmail(item.userEmail) : "游客（未绑定邮箱）",
      formatAmount(item.requestedAmount),
      formatAmount(item.approvedAmount),
      item.currency.toUpperCase(),
      item.channelLabel,
      item.reasonLabel,
      item.status,
      item.createdAt ? formatDateTime(item.createdAt) : "",
      item.completedAt ? formatDateTime(item.completedAt) : "",
    ]);

    const csv = buildCsvDocument(headers, rows);
    const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const fileName = `jianlian-refunds-filtered-${dateStamp}.csv`;

    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email },
      action: "export_refunds_csv",
      module: "orders",
      targetType: "refund_export",
      targetLabel: fileName,
      result: "success",
      metadata: {
        rowCount: rows.length,
        filters: {
          status: status || "all",
          channel: channel || "all",
          startDate: startRaw || null,
          endDate: endRaw || null,
          hasSearch: Boolean(q),
        },
      },
    });

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${fileName}"`,
        "cache-control": "no-store",
        "x-export-row-count": String(rows.length),
      },
    });
  } catch (error) {
    if (error instanceof RefundSearchTooBroadError) {
      await writeAdminAuditLog({
        request,
        admin: { id: admin.user.id, email: admin.user.email },
        action: "export_refunds_csv",
        module: "orders",
        targetType: "refund_export",
        result: "denied",
        errorCode: "REFUND_SEARCH_TOO_BROAD",
        errorMessage: SEARCH_TOO_BROAD_MESSAGE,
      });
      return NextResponse.json({ error: SEARCH_TOO_BROAD_MESSAGE }, { status: 400 });
    }
    const raw =
      error && typeof error === "object" && "message" in error
        ? String((error as { message?: unknown }).message ?? "").trim()
        : "";
    const normalizedMsg = raw ? normalizeRefundError(raw) : "";
    const message = !raw || normalizedMsg === raw ? "退款导出失败，请稍后重试。" : normalizedMsg;
    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email },
      action: "export_refunds_csv",
      module: "orders",
      targetType: "refund_export",
      result: "failed",
      errorMessage: message,
    });
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
