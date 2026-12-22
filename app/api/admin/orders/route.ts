import { NextResponse } from "next/server";
import { adminAuthErrorResponse, getServerAdminContext } from "@/lib/auth/require-admin";
import { getOrderErrorMessage, listAdminOrders } from "@/lib/orders/order-queries";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const ORDER_ATTENTION_VALUES = new Set(["pending_orders", "manual_delivery", "auto_delivery_failed", "inventory_shortage"]);

export async function GET(request: Request) {
  try {
    const admin = await getServerAdminContext();
    if (!admin.ok) {
      return adminAuthErrorResponse(admin);
    }

    const url = new URL(request.url);
    const page = Number(url.searchParams.get("page") ?? 1);
    const pageSize = Number(url.searchParams.get("pageSize") ?? 20);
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

    // order_deliveries.delivery_note is restricted to service_role by
    // 20260720_digital_delivery_security_hardening.sql. Always read via
    // service role after admin verification; if unavailable, drop restricted
    // delivery columns so /admin/orders never fails with permission denied.
    const serviceClient = getSupabaseServiceRoleClient();
    const result = await listAdminOrders(serviceClient ?? admin.supabase, {
      page,
      pageSize,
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
      includeRestrictedDeliveryColumns: Boolean(serviceClient),
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error("[Admin Orders] list failed", error);
    return NextResponse.json(
      { error: getOrderErrorMessage(error, "订单读取失败") },
      { status: 500 }
    );
  }
}
