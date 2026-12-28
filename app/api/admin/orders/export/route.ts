import { NextResponse } from "next/server";

import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import {
  adminAuthErrorResponse,
  checkAdminModulePermission,
  getServerAdminContext,
} from "@/lib/auth/require-admin";
import { formatDateTime } from "@/lib/i18n/datetime";
import { getOrderErrorMessage, listAdminOrders } from "@/lib/orders/order-queries";
import {
  buildCsvDocument,
  CSV_FILTERED_EXPORT_MAX_ROWS,
  formatOrderItemsSummaryForCsv,
  maskExportEmail,
} from "@/lib/reports/csv-export.mjs";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const ORDER_ATTENTION_VALUES = new Set([
  "pending_orders",
  "manual_delivery",
  "auto_delivery_failed",
  "inventory_shortage",
]);

function formatAmount(value: unknown): string {
  const num = Number(value ?? 0);
  return Number.isFinite(num) ? num.toFixed(2) : "0.00";
}

export async function GET(request: Request) {
  const admin = await getServerAdminContext();
  if (!admin.ok) {
    await writeAdminAuditLog({
      request,
      action: "export_orders_csv",
      module: "orders",
      result: "denied",
      errorMessage: admin.message,
    });
    return adminAuthErrorResponse(admin);
  }

  const exportPermission = checkAdminModulePermission(admin.adminAuthorization, "reports.export");
  if (!exportPermission.ok) {
    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email },
      action: "export_orders_csv",
      module: "orders",
      targetType: "order_export",
      result: "denied",
      errorCode: "ADMIN_MODULE_PERMISSION_DENIED",
      errorMessage: exportPermission.message,
    });
    return NextResponse.json({ error: exportPermission.message }, { status: exportPermission.status });
  }

  const rateLimit = checkRateLimit("admin_write", getAdminRateLimitKey(admin.user.id, "orders_export"));
  if (!rateLimit.allowed) return rateLimit.response!;

  try {
    const url = new URL(request.url);
    const status = url.searchParams.get("status") ?? "all";
    const paymentStatus = url.searchParams.get("paymentStatus") ?? "all";
    const deliveryType = url.searchParams.get("deliveryType") ?? "all";
    const rawHasAddons = url.searchParams.get("hasAddons") ?? "";
    const hasAddons =
      rawHasAddons === "true" || rawHasAddons === "1"
        ? true
        : rawHasAddons === "false" || rawHasAddons === "0"
          ? false
          : undefined;
    const rawHasCoupon = url.searchParams.get("hasCoupon") ?? "";
    const hasCoupon =
      rawHasCoupon === "true" || rawHasCoupon === "1"
        ? true
        : rawHasCoupon === "false" || rawHasCoupon === "0"
          ? false
          : undefined;
    const startDate = url.searchParams.get("startDate") ?? "";
    const endDate = url.searchParams.get("endDate") ?? "";
    const sortBy = url.searchParams.get("sortBy") ?? "created_at";
    const sortDirection = url.searchParams.get("sortDirection") ?? "desc";
    const search = url.searchParams.get("search") ?? "";
    const rawAttention = url.searchParams.get("attention") ?? "";
    if (rawAttention && !ORDER_ATTENTION_VALUES.has(rawAttention)) {
      return NextResponse.json({ error: "未知的运营待办筛选条件" }, { status: 400 });
    }
    const attention = rawAttention || undefined;

    const reader = getSupabaseServiceRoleClient() ?? admin.supabase;
    const baseQuery = {
      status: status as never,
      paymentStatus: paymentStatus as never,
      deliveryType,
      hasAddons,
      hasCoupon,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      sortBy: sortBy as never,
      sortDirection: sortDirection as never,
      search,
      attention: attention as never,
      includeRestrictedDeliveryColumns: false,
    };

    const firstPage = await listAdminOrders(reader, {
      ...baseQuery,
      page: 1,
      pageSize: 100,
    });

    const total = Number(firstPage.count ?? firstPage.orders?.length ?? 0);
    if (total > CSV_FILTERED_EXPORT_MAX_ROWS) {
      const errorMessage = `当前筛选结果共 ${total} 条，超过单次导出上限 ${CSV_FILTERED_EXPORT_MAX_ROWS} 条，请缩小日期或筛选范围后重试。`;
      await writeAdminAuditLog({
        request,
        admin: { id: admin.user.id, email: admin.user.email },
        action: "export_orders_csv",
        module: "orders",
        targetType: "order_export",
        result: "denied",
        errorCode: "EXPORT_ROW_LIMIT_EXCEEDED",
        errorMessage,
        metadata: { total, limit: CSV_FILTERED_EXPORT_MAX_ROWS },
      });
      return NextResponse.json({ error: errorMessage }, { status: 400 });
    }

    const collected = [...(firstPage.orders ?? [])];
    const totalPages = Math.min(
      Math.ceil(CSV_FILTERED_EXPORT_MAX_ROWS / 100),
      Math.ceil(total / 100)
    );
    for (let page = 2; page <= totalPages; page += 1) {
      const next = await listAdminOrders(reader, {
        ...baseQuery,
        page,
        pageSize: 100,
      });
      if (!next.orders?.length) break;
      collected.push(...next.orders);
      if (collected.length > CSV_FILTERED_EXPORT_MAX_ROWS) {
        const errorMessage = `当前筛选结果超过单次导出上限 ${CSV_FILTERED_EXPORT_MAX_ROWS} 条，请缩小日期或筛选范围后重试。`;
        await writeAdminAuditLog({
          request,
          admin: { id: admin.user.id, email: admin.user.email },
          action: "export_orders_csv",
          module: "orders",
          targetType: "order_export",
          result: "denied",
          errorCode: "EXPORT_ROW_LIMIT_EXCEEDED",
          errorMessage,
          metadata: { collected: collected.length, limit: CSV_FILTERED_EXPORT_MAX_ROWS },
        });
        return NextResponse.json({ error: errorMessage }, { status: 400 });
      }
    }

    // Strict export projection: masked email only, NEVER card secrets, delivery notes, or recipient PII.
    const headers = [
      "订单编号",
      "客户邮箱(脱敏)",
      "商品摘要",
      "订单原价",
      "优惠抵扣",
      "订单实付",
      "已退金额",
      "币种",
      "订单状态",
      "支付状态",
      "交付方式",
      "下单时间(Asia/Shanghai)",
    ];
    const rows = collected.map((order) => [
      order.order_no ?? "",
      maskExportEmail(order.customer_email),
      formatOrderItemsSummaryForCsv(order.order_items),
      formatAmount(order.subtotal ?? order.total_amount),
      formatAmount(order.discount_amount ?? 0),
      formatAmount(order.total_amount),
      formatAmount(order.refunded_amount ?? 0),
      String(order.currency ?? "CNY").toUpperCase(),
      order.status ?? "",
      order.payment_status ?? "",
      order.delivery_type ?? "",
      order.created_at ? formatDateTime(order.created_at) : "",
    ]);

    const csv = buildCsvDocument(headers, rows);
    const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const fileName = `jianlian-orders-filtered-${dateStamp}.csv`;

    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email },
      action: "export_orders_csv",
      module: "orders",
      targetType: "order_export",
      targetLabel: fileName,
      result: "success",
      metadata: {
        rowCount: rows.length,
        filters: {
          status,
          paymentStatus,
          deliveryType,
          hasAddons: hasAddons ?? null,
          hasCoupon: hasCoupon ?? null,
          attention: attention ?? null,
          startDate: startDate || null,
          endDate: endDate || null,
          hasSearch: Boolean(search.trim()),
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
    const message = getOrderErrorMessage(error, "订单导出失败");
    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email },
      action: "export_orders_csv",
      module: "orders",
      targetType: "order_export",
      result: "failed",
      errorMessage: message,
    });
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
