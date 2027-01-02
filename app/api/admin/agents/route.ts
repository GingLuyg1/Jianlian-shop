import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";

import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { invalidateServerCache } from "@/lib/cache/server-memory-cache";
import { extractMetadataCostCny } from "@/lib/admin/metadata-cost.mjs";
import { isValidMerchantIpOrCidr } from "@/lib/auth/agent-v1-auth";
import { adminAuthErrorResponse, getServerAdminContext, getServerSuperAdminContext } from "@/lib/auth/require-admin";
import { sendAgentApprovalEmail } from "@/lib/email/agent-approval-email";
import { resolveStorefrontUsdtRate } from "@/lib/payments/storefront-usdt-rate";
import {
  EFFECTIVE_PAID_PAYMENT_STATUSES,
  getEffectiveOrderNetAmount,
  isEffectivePaidOrder,
  POSTGREST_CLOSED_ORDER_STATUS_LIST,
  summarizeSucceededRefundsByOrder,
} from "@/lib/reports/order-revenue-metrics";
import { enforceAdminWriteGuard } from "@/lib/security/rate-limit";
import { escapeIlikePattern } from "@/lib/security/postgrest-sanitize";
import { chunkArray, POSTGREST_PAGE_SIZE, selectAllPaginated } from "@/lib/supabase/paginated-select";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { clearAgentHmacSecret, syncAgentHmacSecret } from "@/lib/v1/agent-credentials-store";
import {
  buildAiExcludedCategoryIdSet,
  isAgentPricingDefault,
  normalizeAgentPricingConfig,
  validateAgentPricingInput,
} from "@/lib/v1/agent-pricing.mjs";
import { isMissingAgentPricingColumnsError } from "@/lib/v1/agent-pricing-db";

export const dynamic = "force-dynamic";

const DEFAULT_USD_CNY_RATE = Number(process.env.CNY_USDT_FIXED_RATE || "7.2") || 7.2;

function isMissingAgentTableError(error: { code?: string; message?: string } | null | undefined) {
  if (!error) return false;
  const code = String(error.code ?? "").toUpperCase();
  if (code === "42P01" || code === "PGRST205") return true;
  return /agent_applications|agent_ip_whitelists|schema cache/i.test(String(error.message ?? ""));
}

function isMissingAdminRemarkColumnError(error: { code?: string; message?: string } | null | undefined) {
  if (!error) return false;
  const code = String(error.code ?? "").toUpperCase();
  const msg = String(error.message ?? "");
  return (code === "42703" || /column .* does not exist|schema cache/i.test(msg)) && /admin_remark/i.test(msg);
}

function generateMerchantAppId() {
  return `MCH_${randomBytes(5).toString("hex").toUpperCase()}`;
}

function generateMerchantAppSecret() {
  const raw = `jl_live_${randomBytes(24).toString("hex")}`;
  const hash = createHash("sha256").update(raw).digest("hex");
  const prefix = `${raw.slice(0, 14)}****${raw.slice(-4)}`;
  return { raw, hash, prefix };
}

function toFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function extractExplicitCostCny(metadata: unknown, fallbackUsdCnyRate: number): number | null {
  const extracted = extractMetadataCostCny(metadata, { fallbackUsdCnyRate, allowZero: true });
  return extracted ? extracted.costCny : null;
}

function formatDateTime(value: unknown) {
  if (!value) return "—";
  const dt = new Date(String(value));
  if (Number.isNaN(dt.getTime())) return String(value);
  return dt.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  if (url.searchParams.get("summary") === "1") {
    // Badge summary only returns pending count — regular admins are allowed, never any sensitive rows.
    const admin = await getServerAdminContext();
    if (!admin.ok) {
      return adminAuthErrorResponse(admin);
    }
    const service = getSupabaseServiceRoleClient() ?? admin.supabase;
    const { count, error } = await service
      .from("agent_applications")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending");
    if (error && !isMissingAgentTableError(error)) {
      return NextResponse.json(
        { error: "代理申请统计读取失败" },
        { status: 500, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      { pendingApplications: error ? 0 : count ?? 0 },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  // Full agent profiles, IP whitelists, and supplier cost/profit metrics require super_admin.
  const superAdmin = await getServerSuperAdminContext();
  if (!superAdmin.ok) {
    return adminAuthErrorResponse(superAdmin);
  }

  const service = getSupabaseServiceRoleClient() ?? superAdmin.supabase;

  try {
    let adminRemarkSupported = true;
    let discountSupported = true;
    const baseAppSelect =
      "id,user_id,email,merchant_name,business_scenario,server_ips,contact,status,app_id,app_secret_prefix,reviewed_at,created_at,updated_at";

    const buildAppSelect = (withRemark: boolean, withDiscount: boolean) => {
      const cols = [baseAppSelect];
      if (withRemark) cols.push("admin_remark");
      if (withDiscount) cols.push("discount_rate,category_discounts");
      return cols.join(",");
    };

    const [appsInitialRes, whitelistsRes, categoriesRes] = await Promise.all([
      service
        .from("agent_applications")
        .select(buildAppSelect(true, true))
        .order("created_at", { ascending: false })
        .limit(500),
      service
        .from("agent_ip_whitelists")
        .select("id,application_id,email,merchant_name,app_id,ip,remark,status,created_at")
        .order("created_at", { ascending: false })
        .limit(1000),
      service
        .from("categories")
        .select("id,name,slug,parent_id,is_active,sort_order")
        .order("sort_order", { ascending: true })
        .order("id", { ascending: true }),
    ]);

    let appsRes = appsInitialRes as { data: unknown[] | null; error: { code?: string; message?: string } | null };
    if (
      appsInitialRes.error &&
      (isMissingAdminRemarkColumnError(appsInitialRes.error) ||
        isMissingAgentPricingColumnsError(appsInitialRes.error))
    ) {
      if (isMissingAdminRemarkColumnError(appsInitialRes.error)) {
        adminRemarkSupported = false;
      }
      if (isMissingAgentPricingColumnsError(appsInitialRes.error)) {
        discountSupported = false;
      }
      const secondTry = await service
        .from("agent_applications")
        .select(buildAppSelect(adminRemarkSupported, discountSupported))
        .order("created_at", { ascending: false })
        .limit(500);
      appsRes = secondTry as { data: unknown[] | null; error: { code?: string; message?: string } | null };
      if (
        secondTry.error &&
        (isMissingAdminRemarkColumnError(secondTry.error) ||
          isMissingAgentPricingColumnsError(secondTry.error))
      ) {
        if (isMissingAdminRemarkColumnError(secondTry.error)) adminRemarkSupported = false;
        if (isMissingAgentPricingColumnsError(secondTry.error)) discountSupported = false;
        const thirdTry = await service
          .from("agent_applications")
          .select(buildAppSelect(adminRemarkSupported, discountSupported))
          .order("created_at", { ascending: false })
          .limit(500);
        appsRes = thirdTry as { data: unknown[] | null; error: { code?: string; message?: string } | null };
      }
    }

    const schemaReady =
      !isMissingAgentTableError(appsRes.error) && !isMissingAgentTableError(whitelistsRes.error);

    if (appsRes.error && !isMissingAgentTableError(appsRes.error)) {
      return NextResponse.json({ error: "代理申请列表读取失败" }, { status: 500 });
    }
    if (whitelistsRes.error && !isMissingAgentTableError(whitelistsRes.error)) {
      return NextResponse.json({ error: "IP 白名单列表读取失败" }, { status: 500 });
    }

    const rawCats = ((categoriesRes.data ?? []) as Array<Record<string, unknown>>);
    const aiExcludedCatIds = buildAiExcludedCategoryIdSet(rawCats);
    const catNameById = new Map<string, string>();
    for (const c of rawCats) {
      if (c.id) catNameById.set(String(c.id), String(c.name ?? ""));
    }
    const discountCategories = rawCats
      .filter((c) => {
        const id = String(c.id ?? "").trim();
        const slug = String(c.slug ?? "").trim().toLowerCase();
        return Boolean(id && slug) && c.is_active !== false && !aiExcludedCatIds.has(id);
      })
      .map((c) => {
        const parentId = c.parent_id ? String(c.parent_id).trim() : "";
        const parentName = parentId ? catNameById.get(parentId) || undefined : undefined;
        return {
          slug: String(c.slug ?? "").trim().toLowerCase(),
          name: String(c.name ?? ""),
          ...(parentName ? { parentName } : {}),
        };
      });

    const applications = ((appsRes.data ?? []) as Array<Record<string, unknown>>).map((row) => {
      const pricing = discountSupported
        ? normalizeAgentPricingConfig(row)
        : normalizeAgentPricingConfig(null);
      return {
        id: String(row.id),
        email: String(row.email ?? ""),
        merchantName: String(row.merchant_name ?? ""),
        businessScenario: String(row.business_scenario ?? ""),
        adminRemark: adminRemarkSupported ? String(row.admin_remark ?? "") : "",
        discountRate: pricing.discountRate,
        categoryDiscounts: pricing.categoryDiscounts,
        serverIps: Array.isArray(row.server_ips) ? row.server_ips.map((ip) => String(ip)).filter(Boolean) : [],
        contact: String(row.contact ?? ""),
        status: String(row.status ?? "pending"),
        appliedAt: formatDateTime(row.created_at),
        reviewedAt: row.reviewed_at ? formatDateTime(row.reviewed_at) : undefined,
        appId: row.app_id ? String(row.app_id) : undefined,
        appSecret: row.app_secret_prefix ? String(row.app_secret_prefix) : undefined,
      };
    });

    const whitelists = ((whitelistsRes.data ?? []) as Array<Record<string, unknown>>).map((row) => ({
      id: String(row.id),
      applicationId: row.application_id ? String(row.application_id) : undefined,
      email: String(row.email ?? ""),
      merchantName: String(row.merchant_name ?? ""),
      appId: String(row.app_id ?? ""),
      ip: String(row.ip ?? ""),
      remark: String(row.remark ?? ""),
      addedAt: formatDateTime(row.created_at),
      status: row.status === "disabled" ? "disabled" : "active",
    }));

    // Match orders belonging to approved agent merchants and aggregate real cost/profit
    const approvedByEmail = new Map<string, { appId: string }>();
    const approvedEmailList: string[] = [];
    for (const app of applications) {
      if (app.status === "approved" && app.email && app.appId) {
        const rawEmail = app.email.trim();
        const lower = rawEmail.toLowerCase();
        approvedByEmail.set(lower, { appId: app.appId });
        if (!approvedEmailList.includes(rawEmail)) approvedEmailList.push(rawEmail);
        if (lower !== rawEmail && !approvedEmailList.includes(lower)) approvedEmailList.push(lower);
      }
    }

    const agentRawOrders: Array<Record<string, unknown>> = [];
    if (approvedEmailList.length > 0) {
      for (const emailChunk of chunkArray(approvedEmailList, 100)) {
        const ordersRes = await selectAllPaginated<Record<string, unknown>>(
          (from, to) =>
            service
              .from("orders")
              .select("id,order_no,customer_email,total_amount,refunded_amount,subtotal,status,payment_status,created_at,order_items(id,product_id,sku_id,product_name,quantity,line_total)")
              .in("customer_email", emailChunk)
              .in("payment_status", [...EFFECTIVE_PAID_PAYMENT_STATUSES])
              .not("status", "in", POSTGREST_CLOSED_ORDER_STATUS_LIST)
              .order("created_at", { ascending: false })
              .range(from, to) as unknown as PromiseLike<{
              data: Record<string, unknown>[] | null;
              error: { code?: string; message?: string } | null;
            }>,
          { pageSize: POSTGREST_PAGE_SIZE, maxRows: 5000 }
        );
        if (!ordersRes.error) {
          agentRawOrders.push(...ordersRes.rows);
        }
      }
    }

    const agentOrderIds = agentRawOrders.map((row) => String(row.id ?? "")).filter(Boolean);
    const agentRefundRows: Array<{
      order_id?: string | null;
      status?: string | null;
      approved_amount?: number | string | null;
      requested_amount?: number | string | null;
    }> = [];
    if (agentOrderIds.length > 0) {
      const refundChunks = await Promise.all(
        chunkArray(agentOrderIds, 200).map((ids) =>
          service
            .from("refund_requests")
            .select("order_id,status,approved_amount,requested_amount")
            .eq("status", "succeeded")
            .in("order_id", ids)
        )
      );
      for (const res of refundChunks) {
        if (!res.error && Array.isArray(res.data)) {
          agentRefundRows.push(...(res.data as typeof agentRefundRows));
        }
      }
    }
    const agentRefundByOrderId = summarizeSucceededRefundsByOrder(agentRefundRows);
    const effectiveAgentOrders = agentRawOrders.filter((row) =>
      isEffectivePaidOrder(
        {
          status: typeof row.status === "string" ? row.status : null,
          payment_status: typeof row.payment_status === "string" ? row.payment_status : null,
          total_amount: typeof row.total_amount === "number" || typeof row.total_amount === "string" ? row.total_amount : 0,
          refunded_amount: typeof row.refunded_amount === "number" || typeof row.refunded_amount === "string" ? row.refunded_amount : 0,
        },
        agentRefundByOrderId.get(String(row.id ?? ""))
      )
    );

    const itemIds: string[] = [];
    const skuIds = new Set<string>();
    const productIds = new Set<string>();
    for (const ord of effectiveAgentOrders) {
      const items = Array.isArray(ord.order_items) ? (ord.order_items as Array<Record<string, unknown>>) : [];
      for (const it of items) {
        if (it.id) itemIds.push(String(it.id));
        if (it.sku_id) skuIds.add(String(it.sku_id));
        if (it.product_id) productIds.add(String(it.product_id));
      }
    }

    const [sfrChunks, skuChunks, prodChunks] = await Promise.all([
      Promise.all(
        chunkArray(itemIds, 200).map((ids) =>
          service
            .from("supplier_fulfillment_requests")
            .select("order_item_id,supplier_total_price,supplier_unit_price,status")
            .in("order_item_id", ids)
        )
      ),
      Promise.all(
        chunkArray(Array.from(skuIds), 200).map((ids) =>
          service.from("product_skus").select("id,metadata").in("id", ids)
        )
      ),
      Promise.all(
        chunkArray(Array.from(productIds), 200).map((ids) =>
          service.from("products").select("id,metadata").in("id", ids)
        )
      ),
    ]);

    const sfrCostByItem = new Map<string, number>();
    for (const res of sfrChunks) {
      for (const row of (res.data ?? []) as Array<Record<string, unknown>>) {
        if (!row.order_item_id) continue;
        const total = toFiniteNumber(row.supplier_total_price) ?? toFiniteNumber(row.supplier_unit_price);
        if (total !== null && total >= 0) sfrCostByItem.set(String(row.order_item_id), total);
      }
    }
    const liveUsdCnyRate = await resolveStorefrontUsdtRate({ service })
      .then((r) => (Number.isFinite(r?.rate) && r.rate >= 5 && r.rate <= 12 ? r.rate : DEFAULT_USD_CNY_RATE))
      .catch(() => DEFAULT_USD_CNY_RATE);

    const skuCostById = new Map<string, number>();
    for (const res of skuChunks) {
      for (const row of (res.data ?? []) as Array<Record<string, unknown>>) {
        const c = extractExplicitCostCny(row.metadata, liveUsdCnyRate);
        if (c !== null) skuCostById.set(String(row.id), c);
      }
    }
    const prodCostById = new Map<string, number>();
    for (const res of prodChunks) {
      for (const row of (res.data ?? []) as Array<Record<string, unknown>>) {
        const c = extractExplicitCostCny(row.metadata, liveUsdCnyRate);
        if (c !== null) prodCostById.set(String(row.id), c);
      }
    }

    const orders = effectiveAgentOrders.map((row) => {
      const email = String(row.customer_email ?? "").trim();
      const agentInfo = approvedByEmail.get(email.toLowerCase());
      const items = Array.isArray(row.order_items) ? (ordItemsOf(row)) : [];
      const itemSummary =
        items.length > 0
          ? items.map((it) => `${String(it.product_name ?? "商品")} x${Number(it.quantity ?? 1)}`).join("、")
          : "平台数字商品订单";

      let totalCost = 0;
      let hasConfiguredCost = false;
      for (const it of items) {
        const qty = Math.max(1, Number(it.quantity ?? 1));
        const itemId = it.id ? String(it.id) : "";
        const skuId = it.sku_id ? String(it.sku_id) : "";
        const productId = it.product_id ? String(it.product_id) : "";
        if (itemId && sfrCostByItem.has(itemId)) {
          totalCost += sfrCostByItem.get(itemId)!;
          hasConfiguredCost = true;
        } else if (skuId && skuCostById.has(skuId)) {
          totalCost += skuCostById.get(skuId)! * qty;
          hasConfiguredCost = true;
        } else if (productId && prodCostById.has(productId)) {
          totalCost += prodCostById.get(productId)! * qty;
          hasConfiguredCost = true;
        }
      }

      const paidAmount = getEffectiveOrderNetAmount(
        {
          status: typeof row.status === "string" ? row.status : null,
          payment_status: typeof row.payment_status === "string" ? row.payment_status : null,
          total_amount: typeof row.total_amount === "number" || typeof row.total_amount === "string" ? row.total_amount : 0,
          refunded_amount: typeof row.refunded_amount === "number" || typeof row.refunded_amount === "string" ? row.refunded_amount : 0,
        },
        agentRefundByOrderId.get(String(row.id ?? ""))
      );
      const orderAmount = Math.max(paidAmount, Number(row.subtotal ?? row.total_amount ?? paidAmount));
      const costAmount = hasConfiguredCost ? Number(totalCost.toFixed(2)) : 0;
      const profitAmount = Number((paidAmount - costAmount).toFixed(2));
      const statusStr = String(row.status ?? "").toLowerCase();
      const deliveryStatus =
        statusStr === "delivered" || statusStr === "completed"
          ? "auto_delivered"
          : statusStr === "pending_payment"
            ? "pending"
            : statusStr === "failed"
              ? "failed"
              : statusStr === "refunded" || statusStr === "cancelled" || statusStr === "expired"
                ? statusStr
                : "processing";

      return {
        id: String(row.id),
        orderNo: String(row.order_no ?? row.id),
        merchantEmail: email || "未知商户",
        appId: agentInfo?.appId ?? "API_AGENT",
        productName: itemSummary,
        amount: paidAmount,
        orderAmount,
        costAmount,
        profitAmount,
        costConfigured: hasConfiguredCost,
        deliveryStatus,
        createdAt: formatDateTime(row.created_at),
      };
    });

    return NextResponse.json(
      {
        schemaReady,
        adminRemarkSupported,
        discountSupported,
        discountCategories,
        applications,
        whitelists,
        orders,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json({ error: "代理与分销数据加载失败" }, { status: 500 });
  }
}

function ordItemsOf(row: Record<string, unknown>): Array<Record<string, unknown>> {
  return Array.isArray(row.order_items) ? (row.order_items as Array<Record<string, unknown>>) : [];
}

export async function POST(request: Request) {
  const admin = await getServerSuperAdminContext();
  if (!admin.ok) return adminAuthErrorResponse(admin);

  const guardError = enforceAdminWriteGuard(request, admin.user.id, "agent_manage", 32 * 1024);
  if (guardError) return guardError;

  const service = getSupabaseServiceRoleClient();
  if (!service) return NextResponse.json({ error: "服务端数据库写入权限未配置" }, { status: 503 });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = String(body?.action ?? "").trim();
  const auditActor = { id: admin.user.id, email: admin.user.email ?? null };

  try {
    if (action === "approve") {
      const id = String(body?.id ?? "").trim();
      if (!id) return NextResponse.json({ error: "缺少申请记录 ID" }, { status: 400 });

      const { data: existing, error: readErr } = await service
        .from("agent_applications")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (readErr) {
        if (isMissingAgentTableError(readErr)) {
          return NextResponse.json({ error: "代理数据表尚未初始化，请先执行数据库迁移" }, { status: 503 });
        }
        return NextResponse.json({ error: "读取申请记录失败" }, { status: 500 });
      }
      if (!existing) return NextResponse.json({ error: "代理申请不存在" }, { status: 404 });

      const currentStatus = String(existing.status ?? "").trim().toLowerCase();
      if (currentStatus !== "pending" && currentStatus !== "rejected") {
        return NextResponse.json(
          { error: `当前申请状态为「${currentStatus || "unknown"}」，仅允许审批待审核或已拒绝记录` },
          { status: 409 }
        );
      }

      // Ensure the same user_id has no other approved application record.
      if (existing.user_id) {
        const { data: siblingApproved, error: siblingErr } = await service
          .from("agent_applications")
          .select("id,app_id")
          .eq("user_id", existing.user_id)
          .eq("status", "approved")
          .neq("id", id)
          .limit(1);
        if (siblingErr) {
          return NextResponse.json({ error: "校验商户唯一性失败" }, { status: 500 });
        }
        if (siblingApproved && siblingApproved.length > 0) {
          return NextResponse.json(
            { error: "该用户已存在另一条已开通的 API 商户记录，请先处理原有记录" },
            { status: 409 }
          );
        }
      }

      // Strictly validate & deduplicate server_ips before approving and inserting whitelists.
      const candidateIps = Array.isArray(existing.server_ips)
        ? Array.from(
            new Set(
              (existing.server_ips as unknown[])
                .map((v) => String(v ?? "").trim())
                .filter((v) => isValidMerchantIpOrCidr(v))
            )
          )
        : [];

      const { data: preExistingWls, error: preExistingWlErr } = await service
        .from("agent_ip_whitelists")
        .select("id,ip,status")
        .eq("application_id", id);
      if (preExistingWlErr) {
        return NextResponse.json({ error: "读取商户现有 IP 白名单失败，请重试" }, { status: 500 });
      }
      const existingWlRows = (preExistingWls ?? []) as Array<{ id?: unknown; ip?: unknown; status?: unknown }>;
      const activeExistingIpCount = existingWlRows.filter(
        (r) => (!r.status || r.status === "active") && String(r.ip ?? "").trim().length > 0
      ).length;
      if (candidateIps.length === 0 && activeExistingIpCount === 0) {
        return NextResponse.json(
          { error: "该申请缺少有效的服务器公网 IP / CIDR（IPv4 仅支持 /24~/32，IPv6 仅支持 /64~/128，拒绝私网与保留段），请补充后再审批" },
          { status: 400 }
        );
      }

      const appId = existing.app_id ? String(existing.app_id) : generateMerchantAppId();
      const secret = generateMerchantAppSecret();

      const { data: updatedRows, error: updErr } = await service
        .from("agent_applications")
        .update({
          status: "approved",
          app_id: appId,
          app_secret_hash: secret.hash,
          app_secret_prefix: secret.prefix,
          reviewed_by: admin.user.id,
          reviewed_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", id)
        .in("status", ["pending", "rejected"])
        .select("id");
      if (updErr) return NextResponse.json({ error: "审批通过保存失败" }, { status: 500 });
      if (!updatedRows || updatedRows.length === 0) {
        return NextResponse.json({ error: "申请状态已发生变化，请刷新后重试" }, { status: 409 });
      }

      if (existing.user_id) {
        await syncAgentHmacSecret(service, {
          applicationId: id,
          userId: String(existing.user_id),
          appId,
          rawSecret: secret.raw,
        });
      }

      const rollbackApproval = async (reason: string) => {
        await clearAgentHmacSecret(service, id);
        const { error: rollbackErr } = await service
          .from("agent_applications")
          .update({
            status: currentStatus,
            app_id: existing.app_id ?? null,
            app_secret_hash: existing.app_secret_hash ?? null,
            app_secret_prefix: existing.app_secret_prefix ?? null,
            reviewed_by: existing.reviewed_by ?? null,
            reviewed_at: existing.reviewed_at ?? null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", id)
          .eq("status", "approved");

        if (rollbackErr) {
          console.error("[AdminAgents] CRITICAL: failed to roll back agent application approval", {
            applicationId: id,
            targetStatus: currentStatus,
            error: rollbackErr.message ?? rollbackErr.code ?? "ROLLBACK_FAILED",
          });
        }

        await writeAdminAuditLog({
          request,
          admin: auditActor,
          action: "approve_agent_application",
          module: "users",
          targetType: "agent_application",
          targetId: id,
          targetLabel: String(existing.merchant_name ?? existing.email ?? id),
          result: "failed",
          errorCode: rollbackErr ? "AGENT_WHITELIST_INIT_AND_ROLLBACK_FAILED" : "AGENT_WHITELIST_INIT_FAILED",
          errorMessage: reason,
          metadata: { rollback_failed: Boolean(rollbackErr) },
        });
      };

      let insertedIpCount = 0;
      let reactivatedIpCount = 0;
      if (candidateIps.length > 0) {
        const existingByIp = new Map<string, Array<{ id: string; status: string }>>();
        for (const r of existingWlRows) {
          const ipKey = String(r.ip ?? "").trim().toLowerCase();
          const rowId = String(r.id ?? "").trim();
          if (!ipKey) continue;
          const list = existingByIp.get(ipKey) ?? [];
          list.push({ id: rowId, status: String(r.status ?? "active") });
          existingByIp.set(ipKey, list);
        }

        const newIps: string[] = [];
        const disabledIdsToReactivate: string[] = [];
        for (const ip of candidateIps) {
          const existingEntries = existingByIp.get(ip.toLowerCase()) ?? [];
          if (existingEntries.length === 0) {
            newIps.push(ip);
            continue;
          }
          const hasActive = existingEntries.some((entry) => !entry.status || entry.status === "active");
          if (!hasActive) {
            const firstDisabled = existingEntries.find((entry) => entry.id);
            if (firstDisabled) disabledIdsToReactivate.push(firstDisabled.id);
          }
        }

        if (disabledIdsToReactivate.length > 0) {
          const { error: reactivateErr } = await service
            .from("agent_ip_whitelists")
            .update({
              status: "active",
              app_id: appId,
              remark: "API重新审核通过自动激活",
            })
            .in("id", disabledIdsToReactivate);
          if (reactivateErr) {
            await rollbackApproval("重新激活已有 IP 白名单失败，已自动回滚商户审批状态");
            return NextResponse.json(
              {
                error: "激活商户 IP 白名单失败，已自动回滚商户审批状态，未发送开通邮件，请稍后重试",
                code: "AGENT_WHITELIST_INIT_FAILED",
              },
              { status: 500 }
            );
          }
          reactivatedIpCount = disabledIdsToReactivate.length;
        }

        if (newIps.length > 0) {
          const { error: wlInsErr } = await service.from("agent_ip_whitelists").insert(
            newIps.map((ip) => ({
              application_id: id,
              email: String(existing.email ?? ""),
              merchant_name: String(existing.merchant_name ?? ""),
              app_id: appId,
              ip,
              remark: "API审核通过自动加白",
              status: "active",
              created_by: admin.user.id,
            }))
          );
          if (wlInsErr) {
            await rollbackApproval("初始 IP 白名单写入失败，已自动回滚商户审批状态");
            return NextResponse.json(
              {
                error: "写入初始 IP 白名单失败，已自动回滚商户审批状态，未发送开通邮件，请稍后重试",
                code: "AGENT_WHITELIST_INIT_FAILED",
              },
              { status: 500 }
            );
          }
          insertedIpCount = newIps.length;
        }
      }

      const totalActiveWhitelistedIpCount = activeExistingIpCount + reactivatedIpCount + insertedIpCount;
      if (totalActiveWhitelistedIpCount <= 0) {
        await rollbackApproval("审批后未形成有效激活中的 IP 白名单，已自动回滚商户审批状态");
        return NextResponse.json(
          {
            error: "审批后无有效激活中的 IP 白名单，已自动回滚审批状态，请核实商户白名单记录后重试",
            code: "AGENT_WHITELIST_EMPTY_AFTER_APPROVE",
          },
          { status: 500 }
        );
      }

      const recipientEmail = String(existing.email ?? "").trim();
      const emailResult = recipientEmail
        ? await sendAgentApprovalEmail({
            applicationId: id,
            recipientEmail,
            merchantName: String(existing.merchant_name ?? recipientEmail),
            appId,
            whitelistedIpCount: totalActiveWhitelistedIpCount,
          }).catch(() => ({ sent: false, reason: "send_exception" }))
        : { sent: false, reason: "missing_email" };

      await writeAdminAuditLog({
        request,
        admin: auditActor,
        action: "approve_agent_application",
        module: "users",
        targetType: "agent_application",
        targetId: id,
        targetLabel: String(existing.merchant_name ?? existing.email ?? id),
        result: "success",
        beforeSummary: { status: currentStatus },
        afterSummary: {
          status: "approved",
          app_id: appId,
          auto_whitelisted_ips: insertedIpCount,
          email_notified: emailResult.sent,
        },
      });

      invalidateServerCache("admin_badges");

      return NextResponse.json(
        {
          ok: true,
          appId,
          issuedSecret: secret.raw,
          secretPrefix: secret.prefix,
          emailNotified: emailResult.sent,
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    if (action === "reject") {
      const id = String(body?.id ?? "").trim();
      if (!id) return NextResponse.json({ error: "缺少申请记录 ID" }, { status: 400 });
      const { data: existing, error: readErr } = await service
        .from("agent_applications")
        .select("id,email,merchant_name,status")
        .eq("id", id)
        .maybeSingle();
      if (readErr) {
        if (isMissingAgentTableError(readErr)) {
          return NextResponse.json({ error: "代理数据表尚未初始化，请先执行数据库迁移" }, { status: 503 });
        }
        return NextResponse.json({ error: "读取申请记录失败" }, { status: 500 });
      }
      if (!existing) return NextResponse.json({ error: "代理申请不存在" }, { status: 404 });

      const currentStatus = String(existing.status ?? "").trim().toLowerCase();
      if (currentStatus !== "pending") {
        return NextResponse.json(
          { error: `仅待审核状态的申请可执行拒绝操作（当前状态：${currentStatus || "unknown"}）` },
          { status: 409 }
        );
      }

      const { data: updatedRows, error: updErr } = await service
        .from("agent_applications")
        .update({
          status: "rejected",
          reviewed_by: admin.user.id,
          reviewed_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", id)
        .eq("status", "pending")
        .select("id");
      if (updErr) return NextResponse.json({ error: "拒绝申请失败" }, { status: 500 });
      if (!updatedRows || updatedRows.length === 0) {
        return NextResponse.json({ error: "申请状态已发生变化，请刷新后重试" }, { status: 409 });
      }

      await writeAdminAuditLog({
        request,
        admin: auditActor,
        action: "reject_agent_application",
        module: "users",
        targetType: "agent_application",
        targetId: id,
        targetLabel: String(existing.merchant_name ?? existing.email ?? id),
        result: "success",
        beforeSummary: { status: String(existing.status ?? "") },
        afterSummary: { status: "rejected" },
      });
      invalidateServerCache("admin_badges");
      return NextResponse.json({ ok: true });
    }

    if (action === "revoke") {
      const id = String(body?.id ?? "").trim();
      if (!id) return NextResponse.json({ error: "缺少商户记录 ID" }, { status: 400 });
      const { data: existing, error: readErr } = await service
        .from("agent_applications")
        .select("id,email,merchant_name,app_id,status")
        .eq("id", id)
        .maybeSingle();
      if (readErr) {
        if (isMissingAgentTableError(readErr)) {
          return NextResponse.json({ error: "代理数据表尚未初始化，请先执行数据库迁移" }, { status: 503 });
        }
        return NextResponse.json({ error: "读取商户记录失败" }, { status: 500 });
      }
      if (!existing) {
        return NextResponse.json({ error: "商户记录不存在" }, { status: 404 });
      }

      const { error: updErr } = await service
        .from("agent_applications")
        .update({
          status: "revoked",
          app_secret_hash: null,
          app_secret_prefix: null,
          reviewed_by: admin.user.id,
          reviewed_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", id);
      if (updErr) return NextResponse.json({ error: "吊销商户权限失败" }, { status: 500 });

      // Clean up whitelist entries matched by both application_id and app_id so no orphan IP rows remain.
      await service.from("agent_ip_whitelists").delete().eq("application_id", id);
      if (existing.app_id) {
        await service.from("agent_ip_whitelists").delete().eq("app_id", String(existing.app_id));
      }
      await clearAgentHmacSecret(service, id);

      await writeAdminAuditLog({
        request,
        admin: auditActor,
        action: "revoke_agent_application",
        module: "users",
        targetType: "agent_application",
        targetId: id,
        targetLabel: String(existing.merchant_name ?? existing.email ?? id),
        result: "success",
        beforeSummary: { status: String(existing.status ?? ""), app_id: existing.app_id ?? null },
        afterSummary: { status: "revoked", app_id: existing.app_id ?? null },
      });
      invalidateServerCache("admin_badges");
      return NextResponse.json({ ok: true });
    }

    if (action === "add_whitelist") {
      const ip = String(body?.ip ?? "").trim();
      if (!isValidMerchantIpOrCidr(ip)) {
        return NextResponse.json(
          {
            error:
              "请输入有效的服务器公网 IP 或 CIDR（IPv4 仅支持单 IP 或 /24~/32，IPv6 仅支持单 IP 或 /64~/128，拒绝私网与保留段）",
          },
          { status: 400 }
        );
      }
      const email = String(body?.email ?? "").trim();
      if (!email) {
        return NextResponse.json({ error: "请输入已开通 API 商户的登录邮箱" }, { status: 400 });
      }
      const remark = String(body?.remark ?? "").trim().slice(0, 200) || "管理员手动加白";

      const { data: matchedApps, error: lookupErr } = await service
        .from("agent_applications")
        .select("id,app_id,email,merchant_name")
        .ilike("email", escapeIlikePattern(email))
        .eq("status", "approved")
        .order("created_at", { ascending: false })
        .limit(5);

      if (lookupErr) {
        if (isMissingAgentTableError(lookupErr)) {
          return NextResponse.json({ error: "代理数据表尚未初始化，请先执行数据库迁移" }, { status: 503 });
        }
        return NextResponse.json({ error: "查询已开通商户失败" }, { status: 500 });
      }

      const verifiedMatchedApp = ((matchedApps ?? []) as Array<Record<string, unknown>>).find(
        (row) => String(row.email ?? "").trim().toLowerCase() === email.toLowerCase() && Boolean(row.app_id)
      );

      if (!verifiedMatchedApp) {
        return NextResponse.json(
          { error: "未找到该邮箱对应的已开通 API 商户，请确认商户已审核通过后再添加白名单" },
          { status: 404 }
        );
      }

      const appId = String(verifiedMatchedApp.app_id);
      const applicationId = String(verifiedMatchedApp.id);
      const merchantName =
        String(body?.merchantName ?? "").trim().slice(0, 100) ||
        String(verifiedMatchedApp.merchant_name ?? "").trim() ||
        "平台受控代理商户";

      const { data: dupRows } = await service
        .from("agent_ip_whitelists")
        .select("id")
        .eq("application_id", applicationId)
        .eq("ip", ip)
        .limit(1);
      if (dupRows && dupRows.length > 0) {
        return NextResponse.json({ error: "该 IP 已存在于该商户的白名单中" }, { status: 409 });
      }

      const { data: inserted, error: insErr } = await service
        .from("agent_ip_whitelists")
        .insert({
          application_id: applicationId,
          email: String(verifiedMatchedApp.email ?? email),
          merchant_name: merchantName,
          app_id: appId,
          ip,
          remark,
          status: "active",
          created_by: admin.user.id,
        })
        .select("id,ip,app_id")
        .single();
      if (insErr) {
        if (isMissingAgentTableError(insErr)) {
          return NextResponse.json({ error: "代理白名单数据表尚未初始化，请先执行数据库迁移" }, { status: 503 });
        }
        return NextResponse.json({ error: "新增 IP 白名单失败" }, { status: 500 });
      }

      await writeAdminAuditLog({
        request,
        admin: auditActor,
        action: "add_agent_ip_whitelist",
        module: "users",
        targetType: "agent_ip_whitelist",
        targetId: String(inserted?.id ?? ip),
        targetLabel: ip,
        result: "success",
        afterSummary: { email: String(verifiedMatchedApp.email ?? email), merchantName, appId, ip, remark },
      });
      return NextResponse.json({ ok: true, entry: inserted }, { status: 201 });
    }

    if (action === "update_application") {
      const id = String(body?.id ?? "").trim();
      if (!id) return NextResponse.json({ error: "缺少申请/商户记录 ID" }, { status: 400 });

      const merchantName = String(body?.merchantName ?? "").trim().slice(0, 100);
      if (!merchantName) {
        return NextResponse.json({ error: "承接网站 / 商户名称不能为空" }, { status: 400 });
      }
      const businessScenario = String(body?.businessScenario ?? "").trim().slice(0, 500);
      const contact = String(body?.contact ?? "").trim().slice(0, 120);
      const adminRemarkRaw = String(body?.adminRemark ?? "").trim().slice(0, 500);
      const adminRemarkValue = adminRemarkRaw || null;

      const hasPricingInput =
        body?.discountRate !== undefined || body?.categoryDiscounts !== undefined;
      const pricingValidation = hasPricingInput
        ? validateAgentPricingInput({
            discountRate: body?.discountRate,
            categoryDiscounts: body?.categoryDiscounts,
          })
        : null;
      if (pricingValidation && !pricingValidation.ok) {
        return NextResponse.json({ error: pricingValidation.error }, { status: 400 });
      }

      // Reject configuring category overrides on AI-excluded descendant slugs.
      if (pricingValidation?.ok && Object.keys(pricingValidation.config.categoryDiscounts).length > 0) {
        const { data: catRows } = await service
          .from("categories")
          .select("id,slug,parent_id");
        const rawCats = (catRows ?? []) as Array<Record<string, unknown>>;
        const aiExcludedIds = buildAiExcludedCategoryIdSet(rawCats);
        const aiExcludedSlugs = new Set<string>();
        for (const c of rawCats) {
          if (c.id && aiExcludedIds.has(String(c.id)) && c.slug) {
            aiExcludedSlugs.add(String(c.slug).trim().toLowerCase());
          }
        }
        for (const slug of Object.keys(pricingValidation.config.categoryDiscounts)) {
          if (aiExcludedSlugs.has(slug)) {
            return NextResponse.json(
              { error: `分类「${slug}」属于不开放分销的 AI 分类，不能配置分销折扣` },
              { status: 400 }
            );
          }
        }
      }

      let hasAdminRemarkColumn = true;
      let hasPricingColumns = true;
      let existingRow: Record<string, unknown> | null = null;
      const baseReadCols = "id,email,merchant_name,business_scenario,contact,status,app_id";
      const makeReadCols = (withRemark: boolean, withPricing: boolean) => {
        const cols = [baseReadCols];
        if (withRemark) cols.push("admin_remark");
        if (withPricing) cols.push("discount_rate,category_discounts");
        return cols.join(",");
      };

      const initialRead = await service
        .from("agent_applications")
        .select(makeReadCols(true, true))
        .eq("id", id)
        .maybeSingle();

      if (
        initialRead.error &&
        (isMissingAdminRemarkColumnError(initialRead.error) ||
          isMissingAgentPricingColumnsError(initialRead.error))
      ) {
        if (isMissingAdminRemarkColumnError(initialRead.error)) hasAdminRemarkColumn = false;
        if (isMissingAgentPricingColumnsError(initialRead.error)) hasPricingColumns = false;
        const retryRead = await service
          .from("agent_applications")
          .select(makeReadCols(hasAdminRemarkColumn, hasPricingColumns))
          .eq("id", id)
          .maybeSingle();
        if (
          retryRead.error &&
          (isMissingAdminRemarkColumnError(retryRead.error) ||
            isMissingAgentPricingColumnsError(retryRead.error))
        ) {
          if (isMissingAdminRemarkColumnError(retryRead.error)) hasAdminRemarkColumn = false;
          if (isMissingAgentPricingColumnsError(retryRead.error)) hasPricingColumns = false;
          const thirdRead = await service
            .from("agent_applications")
            .select(makeReadCols(hasAdminRemarkColumn, hasPricingColumns))
            .eq("id", id)
            .maybeSingle();
          if (thirdRead.error) {
            if (isMissingAgentTableError(thirdRead.error)) {
              return NextResponse.json({ error: "代理数据表尚未初始化，请先执行数据库迁移" }, { status: 503 });
            }
            return NextResponse.json({ error: "读取商户记录失败" }, { status: 500 });
          }
          existingRow = (thirdRead.data as Record<string, unknown> | null) ?? null;
        } else if (retryRead.error) {
          if (isMissingAgentTableError(retryRead.error)) {
            return NextResponse.json({ error: "代理数据表尚未初始化，请先执行数据库迁移" }, { status: 503 });
          }
          return NextResponse.json({ error: "读取商户记录失败" }, { status: 500 });
        } else {
          existingRow = (retryRead.data as Record<string, unknown> | null) ?? null;
        }
      } else if (initialRead.error) {
        if (isMissingAgentTableError(initialRead.error)) {
          return NextResponse.json({ error: "代理数据表尚未初始化，请先执行数据库迁移" }, { status: 503 });
        }
        return NextResponse.json({ error: "读取商户记录失败" }, { status: 500 });
      } else {
        existingRow = (initialRead.data as Record<string, unknown> | null) ?? null;
      }

      if (!existingRow) {
        return NextResponse.json({ error: "代理申请或商户记录不存在" }, { status: 404 });
      }

      if (!hasAdminRemarkColumn && adminRemarkValue !== null) {
        return NextResponse.json(
          {
            error:
              "数据库尚未添加管理员备注列（admin_remark），请先在 Supabase SQL Editor 执行最新迁移脚本后再保存备注",
            code: "ADMIN_REMARK_COLUMN_MISSING",
          },
          { status: 409 }
        );
      }

      if (
        !hasPricingColumns &&
        pricingValidation?.ok &&
        !isAgentPricingDefault(pricingValidation.config)
      ) {
        return NextResponse.json(
          {
            error:
              "数据库尚未添加代理供货折扣列（discount_rate / category_discounts），请先在 Supabase SQL Editor 执行最新迁移脚本后再设置专属折扣",
            code: "AGENT_PRICING_COLUMNS_MISSING",
          },
          { status: 409 }
        );
      }

      const previousPricing = hasPricingColumns
        ? normalizeAgentPricingConfig(existingRow)
        : normalizeAgentPricingConfig(null);
      const nextPricing = pricingValidation?.ok ? pricingValidation.config : previousPricing;

      const nowIso = new Date().toISOString();
      const updatePayload: Record<string, unknown> = {
        merchant_name: merchantName,
        business_scenario: businessScenario,
        contact,
        updated_at: nowIso,
      };
      if (hasAdminRemarkColumn) {
        updatePayload.admin_remark = adminRemarkValue;
      }
      if (hasPricingColumns && pricingValidation?.ok) {
        updatePayload.discount_rate = nextPricing.discountRate;
        updatePayload.category_discounts = nextPricing.categoryDiscounts;
      }

      const { error: updErr } = await service
        .from("agent_applications")
        .update(updatePayload)
        .eq("id", id);
      if (updErr) {
        return NextResponse.json({ error: "保存代理商户信息失败，请稍后重试" }, { status: 500 });
      }

      const previousMerchantName = String(existingRow.merchant_name ?? "").trim();
      if (previousMerchantName !== merchantName) {
        await service
          .from("agent_ip_whitelists")
          .update({ merchant_name: merchantName, updated_at: nowIso })
          .eq("application_id", id)
          .then(() => undefined, () => undefined);
      }

      await writeAdminAuditLog({
        request,
        admin: auditActor,
        action: "update_agent_application",
        module: "users",
        targetType: "agent_application",
        targetId: id,
        targetLabel: merchantName || String(existingRow.email ?? id),
        result: "success",
        beforeSummary: {
          merchant_name: previousMerchantName,
          business_scenario: String(existingRow.business_scenario ?? ""),
          contact: String(existingRow.contact ?? ""),
          ...(hasAdminRemarkColumn ? { admin_remark: String(existingRow.admin_remark ?? "") } : {}),
          ...(hasPricingColumns
            ? {
                discount_rate: previousPricing.discountRate,
                category_discounts: previousPricing.categoryDiscounts,
              }
            : {}),
        },
        afterSummary: {
          merchant_name: merchantName,
          business_scenario: businessScenario,
          contact,
          ...(hasAdminRemarkColumn ? { admin_remark: adminRemarkRaw } : {}),
          ...(hasPricingColumns
            ? {
                discount_rate: nextPricing.discountRate,
                category_discounts: nextPricing.categoryDiscounts,
              }
            : {}),
        },
      });

      return NextResponse.json({
        ok: true,
        application: {
          id,
          merchantName,
          businessScenario,
          contact,
          adminRemark: hasAdminRemarkColumn ? adminRemarkRaw : "",
          discountRate: hasPricingColumns ? nextPricing.discountRate : 1,
          categoryDiscounts: hasPricingColumns ? nextPricing.categoryDiscounts : {},
        },
      });
    }

    if (action === "update_whitelist") {
      const id = String(body?.id ?? "").trim();
      if (!id) return NextResponse.json({ error: "缺少白名单记录 ID" }, { status: 400 });
      const remark = String(body?.remark ?? "").trim().slice(0, 200);

      const { data: existingWl, error: readWlErr } = await service
        .from("agent_ip_whitelists")
        .select("id,ip,remark")
        .eq("id", id)
        .maybeSingle();
      if (readWlErr) {
        if (isMissingAgentTableError(readWlErr)) {
          return NextResponse.json({ error: "代理白名单数据表尚未初始化，请先执行数据库迁移" }, { status: 503 });
        }
        return NextResponse.json({ error: "读取白名单记录失败" }, { status: 500 });
      }
      if (!existingWl) {
        return NextResponse.json({ error: "IP 白名单记录不存在" }, { status: 404 });
      }

      const { error: updWlErr } = await service
        .from("agent_ip_whitelists")
        .update({ remark, updated_at: new Date().toISOString() })
        .eq("id", id);
      if (updWlErr) {
        return NextResponse.json({ error: "保存白名单备注失败，请稍后重试" }, { status: 500 });
      }

      await writeAdminAuditLog({
        request,
        admin: auditActor,
        action: "update_agent_ip_whitelist",
        module: "users",
        targetType: "agent_ip_whitelist",
        targetId: id,
        targetLabel: String(existingWl.ip ?? id),
        result: "success",
        beforeSummary: { remark: String(existingWl.remark ?? "") },
        afterSummary: { remark },
      });

      return NextResponse.json({ ok: true, id, remark });
    }

    if (action === "delete_whitelist") {
      const id = String(body?.id ?? "").trim();
      if (!id) return NextResponse.json({ error: "缺少白名单 ID" }, { status: 400 });

      const { data: targetWl, error: targetWlErr } = await service
        .from("agent_ip_whitelists")
        .select("id,application_id,app_id,ip,status")
        .eq("id", id)
        .maybeSingle();
      if (targetWlErr) {
        return NextResponse.json({ error: "查询白名单记录失败" }, { status: 500 });
      }
      if (!targetWl) {
        return NextResponse.json({ error: "IP 白名单记录不存在" }, { status: 404 });
      }

      const targetIsActive = !targetWl.status || String(targetWl.status) === "active";
      if (targetIsActive && (targetWl.application_id || targetWl.app_id)) {
        const safeAppId = String(targetWl.app_id ?? "").replace(/[^a-zA-Z0-9_-]/g, "");
        const appQuery = targetWl.application_id
          ? service
              .from("agent_applications")
              .select("id,app_id,status,app_secret_hash")
              .eq("id", String(targetWl.application_id))
              .maybeSingle()
          : service
              .from("agent_applications")
              .select("id,app_id,status,app_secret_hash")
              .eq("app_id", safeAppId)
              .maybeSingle();
        const { data: merchantApp, error: merchantAppErr } = await appQuery;
        if (merchantAppErr) {
          return NextResponse.json({ error: "校验商户密钥状态失败" }, { status: 500 });
        }
        const hasActiveApiKey =
          Boolean(merchantApp) &&
          String(merchantApp?.status ?? "").toLowerCase() === "approved" &&
          Boolean(merchantApp?.app_secret_hash);

        if (hasActiveApiKey) {
          const wlOrParts: string[] = [];
          if (merchantApp?.id) wlOrParts.push(`application_id.eq.${merchantApp.id}`);
          const merchantAppIdSafe = String(merchantApp?.app_id ?? safeAppId).replace(/[^a-zA-Z0-9_-]/g, "");
          if (merchantAppIdSafe) wlOrParts.push(`app_id.eq.${merchantAppIdSafe}`);

          const { data: siblingWls, error: siblingWlErr } = await service
            .from("agent_ip_whitelists")
            .select("id,status")
            .or(wlOrParts.join(","));
          if (siblingWlErr) {
            return NextResponse.json({ error: "校验商户剩余白名单失败" }, { status: 500 });
          }
          const remainingActiveCount = ((siblingWls ?? []) as Array<{ id?: unknown; status?: unknown }>).filter(
            (row) => String(row.id ?? "") !== id && (!row.status || String(row.status) === "active")
          ).length;

          if (remainingActiveCount === 0) {
            return NextResponse.json(
              {
                error: "该商户仍有启用中的 API 密钥，不能删除最后一条生效中的 IP 白名单；请先新增新的服务器 IP 或先吊销/停用商户密钥",
                code: "LAST_ACTIVE_WHITELIST_FORBIDDEN",
              },
              { status: 400 }
            );
          }
        }
      }

      const { error: delErr } = await service.from("agent_ip_whitelists").delete().eq("id", id);
      if (delErr) return NextResponse.json({ error: "移除 IP 白名单失败" }, { status: 500 });

      await writeAdminAuditLog({
        request,
        admin: auditActor,
        action: "delete_agent_ip_whitelist",
        module: "users",
        targetType: "agent_ip_whitelist",
        targetId: id,
        targetLabel: String(targetWl.ip ?? id),
        result: "success",
      });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "不支持的代理管理操作" }, { status: 400 });
  } catch {
    return NextResponse.json({ error: "代理管理操作执行失败，请稍后重试" }, { status: 500 });
  }
}
