import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { businessTypeLabel, detailLabel, directionLabel, statusLabel } from "@/lib/admin/display-labels";
import { isSyntheticGuestEmail, sanitizeAdminEmail } from "@/lib/admin/guest-email";
import { isLikelyBusinessNo, isUuid, normalizeBusinessKeyword } from "@/lib/business/business-ids";
import { sanitizePostgrestFilterTerm } from "@/lib/security/postgrest-sanitize";

export type GlobalSearchGroup =
  | "orders"
  | "payments"
  | "recharges"
  | "refunds"
  | "balance"
  | "products"
  | "users"
  | "inventory";

export type GlobalSearchResult = {
  id: string;
  group: GlobalSearchGroup;
  typeLabel: string;
  businessNo: string;
  title: string;
  subtitle: string | null;
  itemSummary?: string | null;
  userLabel: string | null;
  amountLabel: string | null;
  status: string | null;
  paymentStatus?: string | null;
  roleLabel?: string | null;
  accountStatus?: string | null;
  ordersHref?: string | null;
  createdAt: string | null;
  href: string;
  exact: boolean;
};

export type GlobalSearchResponse = {
  keyword: string;
  groups: Array<{ group: GlobalSearchGroup; label: string; results: GlobalSearchResult[]; error?: string }>;
  total: number;
};

export type GlobalSearchOptions = {
  isSuperAdmin?: boolean;
};

const GROUP_LABELS: Record<GlobalSearchGroup, string> = {
  orders: "订单",
  payments: "支付",
  recharges: "充值",
  refunds: "退款",
  balance: "余额流水",
  products: "商品与商品规格",
  users: "用户",
  inventory: "库存批次",
};

function text(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function money(amount: unknown, currency: unknown = "CNY") {
  const n = Number(amount ?? 0);
  if (!Number.isFinite(n)) return null;
  const symbol = String(currency || "CNY") === "CNY" ? "¥" : String(currency || "");
  return `${symbol}${n.toFixed(2)}`;
}

function emailLabel(value: unknown) {
  const email = sanitizeAdminEmail(value);
  if (!email) return null;
  const [name, domain] = email.split("@");
  if (!domain) return email.length > 8 ? `${email.slice(0, 4)}***${email.slice(-3)}` : email;
  return `${name.slice(0, 3)}***@${domain}`;
}

async function safeQuery<T>(fn: () => any): Promise<{ rows: T[]; error?: string }> {
  try {
    const { data, error } = await fn();
    if (error) return { rows: [] as T[], error: "读取失败" };
    return { rows: data ?? [] };
  } catch {
    return { rows: [] as T[], error: "读取失败" };
  }
}

function sortResults(results: GlobalSearchResult[]) {
  return results.sort((a, b) => Number(b.exact) - Number(a.exact) || (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}

export async function runAdminGlobalSearch(
  supabase: SupabaseClient,
  rawKeyword: string,
  options: GlobalSearchOptions = {}
): Promise<GlobalSearchResponse> {
  const keyword = normalizeBusinessKeyword(rawKeyword);
  if (keyword.length < 2) return { keyword, groups: [], total: 0 };

  const q = sanitizePostgrestFilterTerm(keyword, 80);
  if (!q) return { keyword, groups: [], total: 0 };

  const like = `%${q}%`;
  const exactCandidate = isLikelyBusinessNo(keyword) ? keyword.toLowerCase() : "";
  // Fail closed: only an explicit `true` unlocks super-admin-only fields.
  const isSuperAdmin = options.isSuperAdmin === true;

  const userQuery = isUuid(keyword)
    ? `email.ilike.${like},display_name.ilike.${like},id.eq.${keyword}`
    : `email.ilike.${like},display_name.ilike.${like}`;

  const [
    orderRows,
    orderItemRows,
    sessionRows,
    paymentRows,
    rechargeRows,
    refundRows,
    balanceRows,
    productRows,
    skuRows,
    userRows,
    batchRows,
  ] = await Promise.all([
    safeQuery<Record<string, unknown>>(() =>
      supabase
        .from("orders")
        .select("id,order_no,user_id,customer_email,total_amount,currency,status,payment_status,created_at")
        .or(`order_no.ilike.${like},customer_email.ilike.${like}`)
        .order("created_at", { ascending: false })
        .limit(8)
    ),
    safeQuery<Record<string, unknown>>(() =>
      supabase
        .from("order_items")
        .select("order_id,product_id,product_name,product_slug,sku_title,sku_code,created_at")
        .or(`product_name.ilike.${like},product_slug.ilike.${like},sku_title.ilike.${like},sku_code.ilike.${like}`)
        .order("created_at", { ascending: false })
        .limit(40)
    ),
    safeQuery<Record<string, unknown>>(() =>
      supabase
        .from("payment_sessions")
        .select("id,session_no,business_type,business_id,business_no,provider_order_no,provider_transaction_id,user_id,status,payable_amount,currency,created_at")
        .or(`session_no.ilike.${like},business_no.ilike.${like},provider_order_no.ilike.${like},provider_transaction_id.ilike.${like}`)
        .order("created_at", { ascending: false })
        .limit(8)
    ),
    safeQuery<Record<string, unknown>>(() =>
      supabase
        .from("order_payments")
        .select("id,payment_no,order_id,user_id,status,amount,currency,provider_trade_no,created_at,paid_at")
        .or(`payment_no.ilike.${like},provider_trade_no.ilike.${like}`)
        .order("created_at", { ascending: false })
        .limit(8)
    ),
    safeQuery<Record<string, unknown>>(() =>
      supabase
        .from("account_recharges")
        .select("id,recharge_no,user_email,user_id,channel_name,channel_code,status,amount,payable_amount,currency,provider_trade_no,created_at,paid_at")
        .or(`recharge_no.ilike.${like},user_email.ilike.${like},provider_trade_no.ilike.${like}`)
        .order("created_at", { ascending: false })
        .limit(8)
    ),
    isSuperAdmin
      ? safeQuery<Record<string, unknown>>(() =>
          supabase
            .from("refund_requests")
            .select("id,refund_no,order_id,user_id,requested_amount,approved_amount,currency,status,reason_code,created_at,completed_at")
            .or(`refund_no.ilike.${like},reason_code.ilike.${like}`)
            .order("created_at", { ascending: false })
            .limit(8)
        )
      : Promise.resolve({ rows: [] as Record<string, unknown>[], error: undefined as string | undefined }),
    isSuperAdmin
      ? safeQuery<Record<string, unknown>>(() =>
          supabase
            .from("balance_transactions")
            .select("id,transaction_no,user_id,business_type,business_id,direction,amount,currency,status,created_at")
            .or(`transaction_no.ilike.${like},business_id.ilike.${like}`)
            .order("created_at", { ascending: false })
            .limit(8)
        )
      : Promise.resolve({ rows: [] as Record<string, unknown>[], error: undefined as string | undefined }),
    safeQuery<Record<string, unknown>>(() =>
      supabase
        .from("products")
        .select("id,name,slug,status,price,created_at")
        .or(`name.ilike.${like},slug.ilike.${like}`)
        .order("updated_at", { ascending: false })
        .limit(8)
    ),
    safeQuery<Record<string, unknown>>(() =>
      supabase
        .from("product_skus")
        .select("id,product_id,sku_code,sku_title,price,stock,status,created_at")
        .or(`sku_code.ilike.${like},sku_title.ilike.${like}`)
        .order("created_at", { ascending: false })
        .limit(8)
    ),
    isSuperAdmin
      ? safeQuery<Record<string, unknown>>(() => {
          let query = supabase
            .from("profiles")
            .select("id,email,display_name,role,balance,account_status,risk_status,created_at")
            .or(userQuery)
            .order("created_at", { ascending: false })
            .limit(8);
          if (!isUuid(keyword)) {
            query = query.not("email", "ilike", "%@guest.jianlian.shop");
          }
          return query;
        })
      : Promise.resolve({ rows: [] as Record<string, unknown>[], error: undefined as string | undefined }),
    safeQuery<Record<string, unknown>>(() =>
      supabase
        .from("digital_inventory_batches")
        .select("id,batch_no,batch_name,import_status,total_count,available_count,created_at")
        .or(`batch_no.ilike.${like},batch_name.ilike.${like}`)
        .order("created_at", { ascending: false })
        .limit(8)
    ),
  ]);

  // Also resolve orders linked via matched products (covers historical orders after product rename)
  const matchedProductIds = Array.from(
    new Set(productRows.rows.map((r) => text(r.id)).filter((v): v is string => Boolean(v)))
  ).slice(0, 20);
  const productOrderItemRes = matchedProductIds.length > 0
    ? await safeQuery<Record<string, unknown>>(() =>
        supabase
          .from("order_items")
          .select("order_id,product_id,product_name,product_slug,sku_title,sku_code,created_at")
          .in("product_id", matchedProductIds)
          .order("created_at", { ascending: false })
          .limit(40)
      )
    : { rows: [] as Record<string, unknown>[] };

  const orderItemTitleMap = new Map<string, string>();
  const matchedItemOrderIds: string[] = [];
  for (const row of [...orderItemRows.rows, ...productOrderItemRes.rows]) {
    const oid = text(row.order_id);
    if (!oid) continue;
    matchedItemOrderIds.push(oid);
    if (!orderItemTitleMap.has(oid)) {
      const title = text(row.product_name) ?? text(row.sku_title) ?? text(row.product_slug) ?? text(row.sku_code);
      if (title) orderItemTitleMap.set(oid, title);
    }
  }

  // If searching by third-party platform order no. / payment session no. / product name, also pull linked orders & recharges
  const existingOrderIds = new Set(orderRows.rows.map((r) => String(r.id ?? "")));
  const extraOrderIds = Array.from(
    new Set(
      [
        ...sessionRows.rows
          .filter((r) => r.business_type === "order" && text(r.business_id))
          .map((r) => String(r.business_id)),
        ...paymentRows.rows.filter((r) => text(r.order_id)).map((r) => String(r.order_id)),
        ...matchedItemOrderIds,
      ].filter((id) => id && !existingOrderIds.has(id))
    )
  ).slice(0, 12);
  const existingRechargeIds = new Set(rechargeRows.rows.map((r) => String(r.id ?? "")));
  const extraRechargeIds = Array.from(
    new Set(
      sessionRows.rows
        .filter((r) => r.business_type === "recharge" && text(r.business_id))
        .map((r) => String(r.business_id))
        .filter((id) => id && !existingRechargeIds.has(id))
    )
  ).slice(0, 8);

  const [extraOrderRes, extraRechargeRes] = await Promise.all([
    extraOrderIds.length > 0
      ? safeQuery<Record<string, unknown>>(() =>
          supabase
            .from("orders")
            .select("id,order_no,user_id,customer_email,total_amount,currency,status,payment_status,created_at")
            .in("id", extraOrderIds)
        )
      : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
    extraRechargeIds.length > 0
      ? safeQuery<Record<string, unknown>>(() =>
          supabase
            .from("account_recharges")
            .select("id,recharge_no,user_email,user_id,channel_name,channel_code,status,amount,payable_amount,currency,provider_trade_no,created_at,paid_at")
            .in("id", extraRechargeIds)
        )
      : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
  ]);

  const mergedOrderRowMap = new Map<string, Record<string, unknown>>();
  for (const row of [...orderRows.rows, ...extraOrderRes.rows]) {
    const id = String(row.id ?? "");
    if (!id || mergedOrderRowMap.has(id)) continue;
    mergedOrderRowMap.set(id, row);
  }
  const mergedOrderRows = Array.from(mergedOrderRowMap.values());
  const mergedRechargeRows = [...rechargeRows.rows, ...extraRechargeRes.rows];
  const mergedOrderIds = mergedOrderRows.map((row) => String(row.id ?? "")).filter(Boolean);

  // Backfill linked account profiles (including guest checkout accounts whose profiles.email
  // is synthetic @guest.jianlian.shop) when searching directly by order, recharge, or contact email.
  const matchedItemOrderIdSet = new Set(matchedItemOrderIds);
  const directOrderIdSet = new Set(orderRows.rows.map((r) => String(r.id ?? "")));
  const directLinkedOrders = mergedOrderRows.filter((row) => {
    const id = String(row.id ?? "");
    return directOrderIdSet.has(id) || !matchedItemOrderIdSet.has(id);
  });
  const linkedContactEmailByUserId = new Map<string, string>();
  const linkedUserIdSet = new Set<string>();
  for (const row of directLinkedOrders) {
    const uid = text(row.user_id);
    if (!uid) continue;
    linkedUserIdSet.add(uid);
    const contactEmail = sanitizeAdminEmail(row.customer_email);
    if (contactEmail && !linkedContactEmailByUserId.has(uid)) {
      linkedContactEmailByUserId.set(uid, contactEmail);
    }
  }
  for (const row of mergedRechargeRows) {
    const uid = text(row.user_id);
    if (!uid) continue;
    linkedUserIdSet.add(uid);
    const contactEmail = sanitizeAdminEmail(row.user_email);
    if (contactEmail && !linkedContactEmailByUserId.has(uid)) {
      linkedContactEmailByUserId.set(uid, contactEmail);
    }
  }
  const existingUserIds = new Set(userRows.rows.map((r) => String(r.id ?? "")));
  const missingLinkedUserIds = Array.from(linkedUserIdSet)
    .filter((uid) => uid && !existingUserIds.has(uid))
    .slice(0, 8);
  const linkedUserRes =
    isSuperAdmin && missingLinkedUserIds.length > 0
      ? await safeQuery<Record<string, unknown>>(() =>
          supabase
            .from("profiles")
            .select("id,email,display_name,role,balance,account_status,risk_status,created_at")
            .in("id", missingLinkedUserIds)
        )
      : { rows: [] as Record<string, unknown>[], error: undefined as string | undefined };
  const mergedUserRowMap = new Map<string, Record<string, unknown>>();
  for (const row of [...userRows.rows, ...linkedUserRes.rows]) {
    const id = String(row.id ?? "");
    if (!id || mergedUserRowMap.has(id)) continue;
    mergedUserRowMap.set(id, row);
  }
  const mergedUserRows = Array.from(mergedUserRowMap.values());

  const orderItemSummaryMap = new Map<string, string>();
  if (mergedOrderIds.length > 0) {
    const orderItemsRes = await safeQuery<Record<string, unknown>>(() =>
      supabase
        .from("order_items")
        .select("order_id,product_name,sku_title,quantity")
        .in("order_id", mergedOrderIds)
        .order("created_at", { ascending: true })
        .limit(80)
    );
    const itemsByOrderId = new Map<string, Array<{ name: string; qty: number }>>();
    for (const row of orderItemsRes.rows) {
      const oid = text(row.order_id);
      if (!oid) continue;
      const name = text(row.product_name) ?? text(row.sku_title) ?? "未命名商品";
      const rawQty = Number(row.quantity ?? 1);
      const qty = Number.isFinite(rawQty) && rawQty > 0 ? Math.trunc(rawQty) : 1;
      const list = itemsByOrderId.get(oid) ?? [];
      list.push({ name, qty });
      itemsByOrderId.set(oid, list);
    }
    itemsByOrderId.forEach((list, oid) => {
      const first = list[0];
      if (!first) return;
      if (list.length === 1) {
        orderItemSummaryMap.set(oid, `${first.name} ×${first.qty}`);
      } else {
        const totalQty = list.reduce((sum, item) => sum + item.qty, 0);
        orderItemSummaryMap.set(oid, `${first.name} ×${first.qty} 等 ${list.length} 项（共 ${totalQty} 件）`);
      }
    });
  }

  const linkedBusinessIds = Array.from(
    new Set(
      [
        ...mergedOrderRows.map((row) => String(row.id ?? "")),
        ...mergedRechargeRows.map((row) => String(row.id ?? "")),
      ].filter(Boolean)
    )
  );
  const linkedSessionMap = new Map<string, { providerOrderNo: string | null; sessionNo: string | null }>();
  if (linkedBusinessIds.length > 0) {
    const linkedSessions = await safeQuery<Record<string, unknown>>(() =>
      supabase
        .from("payment_sessions")
        .select("business_type,business_id,session_no,provider_order_no,provider_transaction_id,status,created_at")
        .in("business_id", linkedBusinessIds)
        .order("created_at", { ascending: false })
        .limit(60)
    );
    for (const row of linkedSessions.rows) {
      const bType = text(row.business_type);
      const bId = text(row.business_id);
      if (!bType || !bId) continue;
      const key = `${bType}:${bId}`;
      const providerOrderNo = text(row.provider_order_no) ?? text(row.provider_transaction_id);
      const sessionNo = text(row.session_no);
      const existing = linkedSessionMap.get(key);
      if (!existing) {
        linkedSessionMap.set(key, { providerOrderNo, sessionNo });
      } else if (!existing.providerOrderNo && providerOrderNo) {
        linkedSessionMap.set(key, { providerOrderNo, sessionNo: sessionNo ?? existing.sessionNo });
      } else if (row.status === "paid" && providerOrderNo) {
        linkedSessionMap.set(key, { providerOrderNo, sessionNo: sessionNo ?? existing.sessionNo });
      }
    }
  }

  const groups: GlobalSearchResponse["groups"] = [
    {
      group: "orders",
      label: GROUP_LABELS.orders,
      error: orderRows.error,
      results: sortResults(
        mergedOrderRows.map((row) => {
          const no = text(row.order_no) ?? String(row.id ?? "");
          const linked = linkedSessionMap.get(`order:${String(row.id)}`);
          const providerNo = linked?.providerOrderNo ?? null;
          const itemSummary =
            orderItemSummaryMap.get(String(row.id)) ??
            orderItemTitleMap.get(String(row.id)) ??
            null;
          return {
            id: String(row.id),
            group: "orders" as const,
            typeLabel: "订单",
            businessNo: no,
            title: `订单 ${no}`,
            itemSummary,
            subtitle: [
              !itemSummary && orderItemTitleMap.get(String(row.id)) ? `商品：${orderItemTitleMap.get(String(row.id))}` : null,
              row.payment_status ? `支付：${statusLabel(row.payment_status)}` : null,
              providerNo ? `平台单号：${providerNo}` : null,
            ]
              .filter(Boolean)
              .join(" · ") || null,
            userLabel: emailLabel(row.customer_email),
            amountLabel: money(row.total_amount, row.currency),
            status: text(row.status),
            paymentStatus: text(row.payment_status),
            createdAt: text(row.created_at),
            href: `/admin/orders?search=${encodeURIComponent(no)}`,
            exact: exactCandidate ? [no, providerNo].some((v) => text(v)?.toLowerCase() === exactCandidate) : false,
          };
        })
      ),
    },
    {
      group: "payments",
      label: GROUP_LABELS.payments,
      error: sessionRows.error || paymentRows.error,
      results: sortResults([
        ...sessionRows.rows.map((row) => {
          const no = text(row.session_no) ?? text(row.provider_order_no) ?? String(row.id ?? "");
          const providerNo = text(row.provider_order_no) ?? text(row.provider_transaction_id);
          const bizNo = text(row.business_no);
          const targetHref =
            row.business_type === "recharge" && bizNo
              ? `/admin/recharges?search=${encodeURIComponent(bizNo)}`
              : row.business_type === "order" && bizNo
                ? `/admin/orders?search=${encodeURIComponent(bizNo)}`
                : `/admin/payments?search=${encodeURIComponent(bizNo ?? providerNo ?? no)}`;
          return {
            id: `session-${String(row.id)}`,
            group: "payments" as const,
            typeLabel: "支付会话",
            businessNo: no,
            title: `${businessTypeLabel(row.business_type)} ${no}`,
            subtitle:
              [providerNo ? `平台单号：${providerNo}` : null, bizNo ? `业务单号：${bizNo}` : null]
                .filter(Boolean)
                .join(" · ") || null,
            userLabel: text(row.user_id),
            amountLabel: money(row.payable_amount, row.currency),
            status: text(row.status),
            createdAt: text(row.created_at),
            href: targetHref,
            exact: exactCandidate ? [row.session_no, row.provider_order_no, row.provider_transaction_id].some((v) => text(v)?.toLowerCase() === exactCandidate) : false,
          };
        }),
        ...paymentRows.rows.map((row) => {
          const no = text(row.payment_no) ?? text(row.provider_trade_no) ?? String(row.id ?? "");
          return {
            id: `payment-${String(row.id)}`,
            group: "payments" as const,
            typeLabel: "支付记录",
            businessNo: no,
            title: `支付 ${no}`,
            subtitle: text(row.provider_trade_no) ? `平台单号：${text(row.provider_trade_no)}` : null,
            userLabel: text(row.user_id),
            amountLabel: money(row.amount, row.currency),
            status: text(row.status),
            createdAt: text(row.paid_at) ?? text(row.created_at),
            href: `/admin/payments?search=${encodeURIComponent(no)}`,
            exact: exactCandidate ? [row.payment_no, row.provider_trade_no].some((v) => text(v)?.toLowerCase() === exactCandidate) : false,
          };
        }),
      ]).slice(0, 10),
    },
    {
      group: "recharges",
      label: GROUP_LABELS.recharges,
      error: rechargeRows.error,
      results: sortResults(
        mergedRechargeRows.map((row) => {
          const no = text(row.recharge_no) ?? String(row.id ?? "");
          const linked = linkedSessionMap.get(`recharge:${String(row.id)}`);
          const providerNo = text(row.provider_trade_no) ?? linked?.providerOrderNo ?? null;
          const channelLabel = text(row.channel_name) ?? (row.channel_code ? statusLabel(row.channel_code) : null);
          return {
            id: String(row.id),
            group: "recharges" as const,
            typeLabel: "充值",
            businessNo: no,
            title: `充值 ${no}`,
            subtitle: [channelLabel, providerNo ? `平台单号：${providerNo}` : null].filter(Boolean).join(" · ") || null,
            userLabel: emailLabel(row.user_email) ?? text(row.user_id),
            amountLabel: money(row.payable_amount ?? row.amount, row.currency),
            status: text(row.status),
            createdAt: text(row.paid_at) ?? text(row.created_at),
            href: `/admin/recharges?search=${encodeURIComponent(no)}`,
            exact: exactCandidate
              ? [row.recharge_no, row.provider_trade_no, providerNo].some((v) => text(v)?.toLowerCase() === exactCandidate)
              : false,
          };
        })
      ),
    },
    ...(isSuperAdmin
      ? [
          {
            group: "refunds" as const,
            label: GROUP_LABELS.refunds,
            error: refundRows.error,
            results: sortResults(
              refundRows.rows.map((row) => {
                const no = text(row.refund_no) ?? String(row.id ?? "");
                return {
                  id: String(row.id),
                  group: "refunds" as const,
                  typeLabel: "退款",
                  businessNo: no,
                  title: `退款 ${no}`,
                  subtitle: row.reason_code ? statusLabel(row.reason_code) : null,
                  userLabel: text(row.user_id),
                  amountLabel: money(row.approved_amount ?? row.requested_amount, row.currency),
                  status: text(row.status),
                  createdAt: text(row.completed_at) ?? text(row.created_at),
                  href: `/admin/refunds?search=${encodeURIComponent(no)}`,
                  exact: exactCandidate ? no.toLowerCase() === exactCandidate : false,
                };
              })
            ),
          },
          {
            group: "balance" as const,
            label: GROUP_LABELS.balance,
            error: balanceRows.error,
            results: sortResults(
              balanceRows.rows.map((row) => {
                const no = text(row.transaction_no) ?? String(row.id ?? "");
                return {
                  id: String(row.id),
                  group: "balance" as const,
                  typeLabel: "余额流水",
                  businessNo: no,
                  title: `${directionLabel(row.direction)} ${no}`,
                  subtitle: businessTypeLabel(row.business_type),
                  userLabel: text(row.user_id),
                  amountLabel: money(row.amount, row.currency),
                  status: text(row.status),
                  createdAt: text(row.created_at),
                  href: `/admin/balance-ledger?q=${encodeURIComponent(no)}`,
                  exact: exactCandidate ? no.toLowerCase() === exactCandidate : false,
                };
              })
            ),
          },
        ]
      : []),
    {
      group: "products",
      label: GROUP_LABELS.products,
      error: productRows.error || skuRows.error,
      results: sortResults([
        ...productRows.rows
          .filter((row) => {
            const slug = String(row.slug ?? "").trim().toLowerCase();
            return (
              slug !== "sms-code" &&
              !slug.startsWith("sms-code-") &&
              slug !== "api-otp-gmail-service" &&
              !slug.startsWith("api-otp-") &&
              slug !== "temp-phone-5sim-service" &&
              !slug.startsWith("temp-phone-")
            );
          })
          .map((row) => ({
          id: String(row.id),
          group: "products" as const,
          typeLabel: "商品",
          businessNo: text(row.slug) ?? String(row.id),
          title: text(row.name) ?? "未命名商品",
          subtitle: text(row.slug),
          userLabel: null,
          amountLabel: money(row.price, "CNY"),
          status: text(row.status),
          createdAt: text(row.created_at),
          href: `/admin/products?search=${encodeURIComponent(text(row.name) ?? text(row.slug) ?? String(row.id))}`,
          exact: false,
        })),
        ...skuRows.rows.map((row) => {
          const no = text(row.sku_code) ?? String(row.id);
          return {
            id: `sku-${String(row.id)}`,
            group: "products" as const,
            typeLabel: "商品规格",
            businessNo: no,
            title: text(row.sku_title) ?? no,
            subtitle: `库存 ${Number(row.stock ?? 0)}`,
            userLabel: null,
            amountLabel: money(row.price),
            status: text(row.status),
            createdAt: text(row.created_at),
            href: `/admin/products?search=${encodeURIComponent(no)}`,
            exact: exactCandidate ? no.toLowerCase() === exactCandidate : false,
          };
        }),
      ]).slice(0, 10),
    },
    ...(isSuperAdmin
      ? [
          {
            group: "users" as const,
            label: GROUP_LABELS.users,
            error: userRows.error || linkedUserRes.error,
            results: sortResults(
              mergedUserRows.map((row) => {
                const userId = String(row.id);
                const rawEmail = text(row.email);
                const isGuest = isSyntheticGuestEmail(rawEmail);
                const linkedContactEmail = linkedContactEmailByUserId.get(userId) ?? null;
                const cleanEmail = sanitizeAdminEmail(rawEmail) ?? linkedContactEmail;
                const maskedEmail = emailLabel(cleanEmail);
                const displayName = text(row.display_name);
                const title = displayName ?? maskedEmail ?? (isGuest ? "游客用户" : "用户");
                const balanceLabel = money(row.balance, "CNY");
                const roleText = isGuest ? "游客账号" : (row.role ? detailLabel(row.role) : null);
                const accountStatusText =
                  row.account_status && String(row.account_status) !== "active"
                    ? statusLabel(row.account_status)
                    : null;
                const secondaryEmail = maskedEmail && maskedEmail !== title ? maskedEmail : "";
                return {
                  id: userId,
                  group: "users" as const,
                  typeLabel: "用户",
                  businessNo: secondaryEmail,
                  title,
                  subtitle: accountStatusText,
                  userLabel: null,
                  amountLabel: balanceLabel ? `余额 ${balanceLabel}` : null,
                  status: text(row.risk_status),
                  roleLabel: roleText,
                  accountStatus: text(row.account_status),
                  ordersHref: cleanEmail ? `/admin/orders?search=${encodeURIComponent(cleanEmail)}` : null,
                  createdAt: text(row.created_at),
                  href: `/admin/users/${encodeURIComponent(userId)}`,
                  exact: keyword.includes("@") ? (cleanEmail?.toLowerCase() === keyword.toLowerCase()) : userId === keyword,
                };
              })
            ),
          },
        ]
      : []),
    {
      group: "inventory",
      label: GROUP_LABELS.inventory,
      error: batchRows.error,
      results: sortResults(
        batchRows.rows.map((row) => {
          const no = text(row.batch_no) ?? String(row.id);
          return {
            id: String(row.id),
            group: "inventory" as const,
            typeLabel: "库存批次",
            businessNo: no,
            title: text(row.batch_name) ?? no,
            subtitle: `可用 ${Number(row.available_count ?? 0)} / 总计 ${Number(row.total_count ?? 0)}`,
            userLabel: null,
            amountLabel: null,
            status: text(row.import_status),
            createdAt: text(row.created_at),
            href: `/admin/inventory?batch=${encodeURIComponent(no)}`,
            exact: exactCandidate ? no.toLowerCase() === exactCandidate : false,
          };
        })
      ),
    },
  ];

  const nonEmptyGroups = groups.map((group) => ({ ...group, results: group.results.slice(0, 10) }));
  // When searching users (email / display name / UUID), always surface the user account group first.
  const userGroupIndex = nonEmptyGroups.findIndex((group) => group.group === "users" && group.results.length > 0);
  const orderedGroups =
    userGroupIndex > 0
      ? [
          nonEmptyGroups[userGroupIndex],
          ...nonEmptyGroups.slice(0, userGroupIndex),
          ...nonEmptyGroups.slice(userGroupIndex + 1),
        ]
      : nonEmptyGroups;
  return { keyword, groups: orderedGroups, total: orderedGroups.reduce((sum, group) => sum + group.results.length, 0) };
}
