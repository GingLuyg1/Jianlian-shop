import { REFUND_ACTIVE_STATUSES } from "@/lib/refunds/refund-utils";
import { NextResponse } from "next/server";
import { requireApiAdmin } from "@/lib/admin/api-auth";
import { CLOSED_ORDER_PAYMENTS, CLOSED_RECHARGES, sumActiveSkuStock, productUnits, lowStock } from "@/lib/admin/attention-counts";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { selectAllPaginated } from "@/lib/supabase/paginated-select";
import { getAdminTicketCountsFast } from "@/lib/tickets/server";

export const dynamic = "force-dynamic";

async function count(query: PromiseLike<{ count: number | null; error: unknown }>) {
  const result = await query;
  return result.error ? null : result.count;
}

export async function GET() {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;
  const db = getSupabaseServiceRoleClient();
  const headers = { "Cache-Control": "private, no-store" };
  if (!db) return NextResponse.json({ error: "暂时无法读取提醒" }, { status: 503, headers });
  const allowRefunds = admin.adminAuthorization?.admin_level === "super_admin" && admin.adminAuthorization.status === "active";
  const options = { count: "exact", head: true } as const;
  const [orders, recharges, products, skus, tickets, refunds] = await Promise.all([
    count(db.from("order_payments").select("id", options).not("exception_type", "is", null)
      .not("status", "in", CLOSED_ORDER_PAYMENTS)).catch(() => null),
    count(db.from("account_recharges").select("id", options).not("exception_type", "is", null)
      .not("status", "in", CLOSED_RECHARGES)).catch(() => null),
    selectAllPaginated((from, to) => db.from("products").select("id,slug,stock,has_skus")
      .order("id").range(from, to)).catch(() => null),
    selectAllPaginated((from, to) => db.from("product_skus").select("product_id,stock")
      .eq("status", "active").order("id").range(from, to)).catch(() => null),
    getAdminTicketCountsFast({ readOnly: true }).then((r) => r.processing).catch(() => null),
    allowRefunds ? count(db.from("refund_requests").select("id", options)
      .in("status", [...REFUND_ACTIVE_STATUSES])).catch(() => null) : undefined,
  ]);
  let low = null;
  let empty = null;
  if (products && skus && !products.error && !skus.error && !products.truncated && !skus.truncated) {
    const byProduct = sumActiveSkuStock(skus.rows);
    const catalogRows = products.rows.filter((row) => {
      const slug = String(row.slug ?? "").trim().toLowerCase();
      return (
        slug !== "sms-code" &&
        !slug.startsWith("sms-code-") &&
        slug !== "api-otp-gmail-service" &&
        !slug.startsWith("api-otp-") &&
        slug !== "temp-phone-5sim-service" &&
        !slug.startsWith("temp-phone-")
      );
    });
    const units = catalogRows.map((row) => productUnits(row, byProduct));
    low = units.filter(lowStock).length;
    empty = units.filter((n) => n === 0).length;
  }
  return NextResponse.json({
    payments: orders === null || recharges === null ? null : orders + recharges,
    low, empty, tickets, refunds, checkedAt: new Date().toISOString(),
  }, { headers });
}
