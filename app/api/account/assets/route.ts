import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import {
  ACCOUNT_ASSETS_CORE_PROFILE_SELECT,
  ACCOUNT_ASSETS_PROFILE_SELECT,
  getAccountAssetsAvailableBalance,
  normalizeAccountAssetsProfile,
} from "@/lib/account/assets-profile-compat.mjs";
import { normalizeOrderStatus } from "@/lib/orders/order-status";
import { getUserBep20UnderpaymentBalanceDispositions } from "@/lib/payments/bep20-underpayment-user";
import { POSTGREST_PAGE_SIZE, selectAllPaginated } from "@/lib/supabase/paginated-select";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const ACCOUNT_RECENT_LIST_LIMIT = 100;
const ACCOUNT_AGGREGATE_MAX_ROWS = 50000;
const paidRechargeStatuses = new Set(["paid", "succeeded"]);
const spendOrderStatuses = new Set(["paid", "processing", "delivered", "completed"]);
const unfinishedOrderStatuses = new Set(["pending_payment", "paid", "processing", "delivered"]);

export async function GET(request: Request) {
  if (!hasSupabaseServerConfig()) {
    return NextResponse.json({ error: "Supabase 环境变量未配置" }, { status: 503 });
  }

  const supabase = getSupabaseServerClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) {
    return NextResponse.json({ error: "请先登录后再查看账户资产" }, { status: 401 });
  }

  const user = authData.user;
  const liteMode = request ? new URL(request.url).searchParams.get("lite") === "1" : false;
  if (isGuestAuthUser(user)) {
    if (liteMode) {
      return NextResponse.json({
        profile: null,
        summary: {
          availableBalance: 0,
        },
        diagnostics: {
          profileError: null,
        },
      });
    }
    return NextResponse.json(
      { error: "游客账号不支持查看账户资产与历史记录，请登录正式账号" },
      { status: 403 }
    );
  }
  if (liteMode) {
    const profileResult = await loadProfile(supabase, user.id, user.email ?? null, user.created_at ?? null);
    return NextResponse.json({
      profile: profileResult.profile,
      summary: {
        availableBalance: getAccountAssetsAvailableBalance(profileResult.profile),
      },
      diagnostics: {
        profileError: profileResult.error,
      },
    });
  }
  const diagnostics: Record<string, string | boolean | null> = {
    profileError: null,
    orderError: null,
    rechargeError: null,
    balanceTransactionError: null,
    balanceTransactionsReady: true,
  };

  const [profileResult, orderResult, rechargeResult, balanceResult] = await Promise.all([
    loadProfile(supabase, user.id, user.email ?? null, user.created_at ?? null),
    loadOrders(supabase, user.id),
    loadRecharges(supabase, user.id),
    loadBalanceTransactions(supabase, user.id),
  ]);

  if (profileResult.error) diagnostics.profileError = profileResult.error;
  if (orderResult.error) diagnostics.orderError = orderResult.error;
  if (rechargeResult.error) diagnostics.rechargeError = rechargeResult.error;
  if (balanceResult.error) diagnostics.balanceTransactionError = balanceResult.error;
  diagnostics.balanceTransactionsReady = balanceResult.ready;

  const orders = orderResult.orders;
  const recharges = rechargeResult.recharges;
  const underpaymentDispositions = await getUserBep20UnderpaymentBalanceDispositions(
    balanceResult.transactions.map((transaction) => transaction.businessId),
    user.id,
  );
  const orderNoById = new Map(orders.map((order) => [order.id, order.orderNo]));
  const balanceTransactions = balanceResult.transactions.map((transaction) => {
    const disposition = underpaymentDispositions.get(transaction.businessId);
    if (!disposition) {
      return {
        ...transaction,
        orderNo: transaction.orderId ? orderNoById.get(transaction.orderId) ?? null : null,
      };
    }
    return {
      ...transaction,
      businessId: disposition.order_no,
      subtype: "bep20_underpayment_wallet_credit",
      orderId: null,
      orderNo: disposition.order_no,
      receivedUsdt: disposition.received_usdt,
      expectedUsdt: disposition.expected_usdt,
      shortfallUsdt: disposition.shortfall_usdt,
      exchangeRate: disposition.exchange_rate,
      creditedCny: disposition.credited_cny,
      txHashSummary: disposition.tx_hash_summary,
      processedAt: disposition.processed_at,
    };
  });

  const [orderAggregate, rechargeAggregate] = await Promise.all([
    !orderResult.error && orders.length >= ACCOUNT_RECENT_LIST_LIMIT
      ? loadOrderAggregateStats(supabase, user.id)
      : Promise.resolve(null),
    !rechargeResult.error && recharges.length >= ACCOUNT_RECENT_LIST_LIMIT
      ? loadRechargeAggregateStats(supabase, user.id)
      : Promise.resolve(null),
  ]);

  const transactionSpend = balanceTransactions
    .filter((item) => item.direction === "debit" && item.status === "completed")
    .reduce((sum, item) => sum + item.amount, 0);
  const orderSpend =
    orderAggregate && !orderAggregate.error
      ? orderAggregate.orderSpend
      : orders
          .filter((order) => spendOrderStatuses.has(normalizeOrderStatus(order.status)))
          .reduce((sum, order) => sum + order.totalAmount, 0);
  const orderCount =
    orderAggregate && !orderAggregate.error ? orderAggregate.orderCount : orders.length;
  const unfinishedOrderCount =
    orderAggregate && !orderAggregate.error
      ? orderAggregate.unfinishedOrderCount
      : orders.filter((order) => unfinishedOrderStatuses.has(normalizeOrderStatus(order.status))).length;
  const totalRecharge =
    rechargeAggregate && !rechargeAggregate.error
      ? rechargeAggregate.totalRecharge
      : recharges
          .filter((record) => paidRechargeStatuses.has(record.status))
          .reduce((sum, record) => sum + (record.creditedAmount || record.requestedAmount), 0);

  if (orderAggregate?.truncated || rechargeAggregate?.truncated) {
    diagnostics.summaryTruncated = true;
  }

  return NextResponse.json({
    profile: profileResult.profile,
    orders,
    recentRecharges: recharges.slice(0, 5),
    recentBalanceTransactions: balanceTransactions.slice(0, 5),
    summary: {
      availableBalance: getAccountAssetsAvailableBalance(profileResult.profile),
      frozenBalance: null,
      totalRecharge,
      totalSpend: orderResult.error ? transactionSpend : orderSpend,
      orderCount,
      unfinishedOrderCount,
    },
    diagnostics,
  });
}

async function loadProfile(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  userId: string,
  fallbackEmail: string | null,
  fallbackCreatedAt: string | null
) {
  const fallback = {
    email: fallbackEmail,
    displayName: null,
    role: "user",
    createdAt: fallbackCreatedAt,
    balance: 0,
  };

  const { data, error } = await supabase
    .from("profiles")
    .select(ACCOUNT_ASSETS_PROFILE_SELECT)
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    if (isMissingColumn(error)) {
      const retry = await supabase
        .from("profiles")
        .select(ACCOUNT_ASSETS_CORE_PROFILE_SELECT)
        .eq("id", userId)
        .maybeSingle();
      if (!retry.error) {
        return {
          profile: normalizeAccountAssetsProfile(retry.data as Record<string, unknown> | null, fallback),
          error: null,
        };
      }
      return { profile: fallback, error: getErrorMessage(retry.error, "账户核心资料加载失败") };
    }
    return { profile: fallback, error: getErrorMessage(error, "账户资料加载失败") };
  }

  return { profile: normalizeAccountAssetsProfile(data as Record<string, unknown> | null, fallback), error: null };
}

async function loadOrders(supabase: ReturnType<typeof getSupabaseServerClient>, userId: string) {
  const { data, error } = await supabase
    .from("orders")
    .select("id,order_no,status,payment_status,total_amount,created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(ACCOUNT_RECENT_LIST_LIMIT);

  if (error) return { orders: [], error: getErrorMessage(error, "订单数据加载失败") };

  return {
    orders: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
      id: String(row.id ?? ""),
      orderNo: String(row.order_no ?? ""),
      status: String(row.status ?? "pending_payment"),
      paymentStatus: String(row.payment_status ?? "unpaid"),
      totalAmount: finiteNumber(row.total_amount),
      createdAt: textOrNull(row.created_at),
    })),
    error: null,
  };
}

async function loadOrderAggregateStats(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  userId: string
) {
  const result = await selectAllPaginated<{ status?: string | null; total_amount?: number | string | null }>(
    (from, to) =>
      supabase
        .from("orders")
        .select("status,total_amount")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .range(from, to),
    { pageSize: POSTGREST_PAGE_SIZE, maxRows: ACCOUNT_AGGREGATE_MAX_ROWS }
  );

  if (result.error) {
    return {
      orderCount: 0,
      unfinishedOrderCount: 0,
      orderSpend: 0,
      truncated: false,
      error: getErrorMessage(result.error, "订单汇总统计失败"),
    };
  }

  let orderSpend = 0;
  let unfinishedOrderCount = 0;
  for (const row of result.rows) {
    const normalized = normalizeOrderStatus(row.status);
    if (spendOrderStatuses.has(normalized)) {
      orderSpend += finiteNumber(row.total_amount);
    }
    if (unfinishedOrderStatuses.has(normalized)) {
      unfinishedOrderCount += 1;
    }
  }

  return {
    orderCount: result.rows.length,
    unfinishedOrderCount,
    orderSpend,
    truncated: result.truncated,
    error: null,
  };
}

async function loadRecharges(supabase: ReturnType<typeof getSupabaseServerClient>, userId: string) {
  const { data, error } = await supabase
    .from("account_recharges")
    .select("recharge_no,channel_name,channel_code,currency,requested_amount,amount,credited_amount,status,created_at,paid_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(ACCOUNT_RECENT_LIST_LIMIT);

  if (error) return { recharges: [], error: getErrorMessage(error, "充值记录加载失败") };

  return {
    recharges: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
      rechargeNo: String(row.recharge_no ?? ""),
      channelName: String(row.channel_name ?? row.channel_code ?? "—"),
      currency: String(row.currency ?? "CNY"),
      requestedAmount: finiteNumber(row.requested_amount ?? row.amount),
      creditedAmount: finiteNumber(row.credited_amount),
      status: String(row.status ?? "pending"),
      createdAt: textOrNull(row.created_at),
      paidAt: textOrNull(row.paid_at),
    })),
    error: null,
  };
}

async function loadRechargeAggregateStats(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  userId: string
) {
  const result = await selectAllPaginated<{
    status?: string | null;
    requested_amount?: number | string | null;
    amount?: number | string | null;
    credited_amount?: number | string | null;
  }>(
    (from, to) =>
      supabase
        .from("account_recharges")
        .select("status,requested_amount,amount,credited_amount")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .range(from, to),
    { pageSize: POSTGREST_PAGE_SIZE, maxRows: ACCOUNT_AGGREGATE_MAX_ROWS }
  );

  if (result.error) {
    return {
      totalRecharge: 0,
      truncated: false,
      error: getErrorMessage(result.error, "充值汇总统计失败"),
    };
  }

  let totalRecharge = 0;
  for (const row of result.rows) {
    const status = String(row.status ?? "");
    if (paidRechargeStatuses.has(status)) {
      totalRecharge += finiteNumber(row.credited_amount) || finiteNumber(row.requested_amount ?? row.amount);
    }
  }

  return {
    totalRecharge,
    truncated: result.truncated,
    error: null,
  };
}

async function loadBalanceTransactions(supabase: ReturnType<typeof getSupabaseServerClient>, userId: string) {
  const { data, error } = await supabase
    .from("balance_transactions")
    .select("transaction_no,business_type,business_id,direction,amount,balance_before,balance_after,currency,status,remark,created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    return {
      ready: false,
      transactions: [],
      error: isSchemaUnavailable(error)
        ? "余额流水表尚未初始化，请执行 balance_transactions migration。"
        : getErrorMessage(error, "余额流水加载失败"),
    };
  }

  return {
    ready: true,
    transactions: ((data ?? []) as Record<string, unknown>[]).map(normalizeBalanceTransaction),
    error: null,
  };
}

function normalizeBalanceTransaction(row: Record<string, unknown>) {
  const direction = row.direction === "debit" ? "debit" : "credit";
  return {
    transactionNo: String(row.transaction_no ?? ""),
    businessType: String(row.business_type ?? "system"),
    businessId: String(row.business_id ?? ""),
    direction,
    amount: finiteNumber(row.amount),
    balanceBefore: numberOrNull(row.balance_before),
    balanceAfter: numberOrNull(row.balance_after),
    currency: String(row.currency ?? "CNY"),
    status: String(row.status ?? "completed"),
    remark: textOrNull(row.remark),
    subtype: null,
    orderId: null,
    receivedUsdt: null,
    expectedUsdt: null,
    shortfallUsdt: null,
    exchangeRate: null,
    creditedCny: null,
    txHashSummary: null,
    processedAt: null,
    createdAt: textOrNull(row.created_at),
  };
}

function finiteNumber(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function numberOrNull(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function textOrNull(value: unknown) {
  return typeof value === "string" && value.trim() ? value : null;
}

function getErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === "object") {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return fallback;
}

function isMissingColumn(error: unknown) {
  const message = getErrorMessage(error, "");
  return /42703|column|schema cache/i.test(message);
}

function isSchemaUnavailable(error: unknown) {
  const message = getErrorMessage(error, "");
  return /balance_transactions|schema cache|PGRST205|42P01|42703/i.test(message);
}
