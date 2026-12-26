import { NextResponse } from "next/server";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import {
  hydrateFivemailLatestMailByMailboxIds,
  isInboxStyleFivemailMailbox,
  type FivemailLatestMail,
} from "@/lib/providers/fivemail/client";
import {
  resolveOtpExpiredReasonFromAccess,
  type FivemailOtpExpiredReason,
} from "@/lib/providers/fivemail/otp-expiry-ui.mjs";
import { buildJianlianOtpProxyUrl } from "@/lib/providers/fivemail/pricing.mjs";
import { evaluatePublicOtpAccess } from "@/lib/providers/fivemail/public-otp-access.mjs";
import { hasGuestOrderAccess } from "@/lib/security/guest-order-cookie";
import { checkRateLimit, getUserRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

type MailboxRow = {
  id: string;
  order_id: string;
  order_no: string;
  service_code: string;
  service_name: string;
  seq_no: number;
  email: string;
  public_token: string;
  separator: string | null;
  otp_code: string | null;
  otp_status: string;
  fetch_count: number | null;
  received_at: string | null;
  created_at: string;
};

function resolvePublicOrigin(): string {
  const raw = String(process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.jianlian.shop").trim();
  return /^https?:\/\//i.test(raw) ? raw.replace(/\/+$/, "") : "https://www.jianlian.shop";
}

export async function GET(request: Request) {
  if (!hasSupabaseServerConfig()) {
    return NextResponse.json({ error: "Supabase 环境变量未配置" }, { status: 500 });
  }

  const supabase = getSupabaseServerClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "请先登录后查看您的 API 接码订单" }, { status: 401 });
  }

  const url = new URL(request.url);
  const requestedOrderNo = String(url.searchParams.get("order") ?? "").trim();

  // Guests share synthetic contact-email accounts; only allow reading the single order
  // verified by the HMAC-signed HttpOnly guest session cookie.
  const isGuest = isGuestAuthUser(user);
  if (isGuest && (!requestedOrderNo || !hasGuestOrderAccess(request, user.id, requestedOrderNo))) {
    return NextResponse.json({
      orders: [],
      totals: { orders: 0, mailboxes: 0, done: 0, pending: 0 },
    });
  }

  const rate = checkRateLimit("payment_status_query", getUserRateLimitKey(user.id, "api_otp_orders"));
  if (!rate.allowed) return rate.response!;

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return NextResponse.json({ error: "服务端配置未就绪" }, { status: 500 });
  }

  const keyword = String(url.searchParams.get("q") ?? "").trim().toLowerCase();
  const statusFilter = String(url.searchParams.get("status") ?? "all").trim().toLowerCase();

  // Strictly scoped to user.id (and verified order_no for guests); NEVER selects upstream_uid or upstream_url.
  let mailboxQuery = service
    .from("api_otp_mailboxes")
    .select(
      "id,order_id,order_no,service_code,service_name,seq_no,email,public_token,separator,otp_code,otp_status,fetch_count,received_at,created_at"
    )
    .eq("user_id", user.id);
  if (isGuest) {
    mailboxQuery = mailboxQuery.eq("order_no", requestedOrderNo);
  }
  const { data: mailboxRows, error: mailboxError } = await mailboxQuery
    .order("created_at", { ascending: false })
    .order("seq_no", { ascending: true })
    .limit(500);

  if (mailboxError) {
    const text = `${mailboxError.code ?? ""} ${mailboxError.message ?? ""}`;
    if (/42P01|PGRST205|Could not find the table/i.test(text)) {
      return NextResponse.json({ orders: [], totals: { orders: 0, mailboxes: 0, done: 0, pending: 0 } });
    }
    return NextResponse.json({ error: "API 接码订单读取失败" }, { status: 500 });
  }

  const rows = (mailboxRows ?? []) as MailboxRow[];
  if (rows.length === 0) {
    return NextResponse.json({ orders: [], totals: { orders: 0, mailboxes: 0, done: 0, pending: 0 } });
  }

  const orderIds = Array.from(new Set(rows.map((r) => r.order_id)));
  const { data: orderMetaRows } = await service
    .from("orders")
    .select("id,order_no,total_amount,customer_email,status,payment_status,created_at")
    .in("id", orderIds)
    .eq("user_id", user.id);

  const metaById = new Map<string, Record<string, unknown>>();
  for (const row of orderMetaRows ?? []) {
    metaById.set(String(row.id), row as Record<string, unknown>);
  }

  // Best-effort hydrate rich mail summary (subject/from/snippet/verifyUrl) for recent done inbox-style rows
  // via isolated server helper so this route never queries or touches upstream_uid/upstream_url.
  const doneInboxIds = rows
    .filter(
      (r) =>
        r.otp_status === "done" &&
        isInboxStyleFivemailMailbox({ serviceCode: r.service_code })
    )
    .slice(0, 10)
    .map((r) => r.id);

  const latestMailByMailboxId =
    doneInboxIds.length > 0
      ? await hydrateFivemailLatestMailByMailboxIds(
          service as unknown as Parameters<typeof hydrateFivemailLatestMailByMailboxIds>[0],
          doneInboxIds,
          3500
        )
      : new Map<string, FivemailLatestMail>();

function cleanPublicServiceName(raw: string | null | undefined): string {
  return String(raw ?? "")
    .replace(/\s*[（(]\s*g_(?:api|account)_[a-z0-9_-]+\s*[)）]\s*/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

  const origin = resolvePublicOrigin();
  const grouped = new Map<
    string,
    {
      orderId: string;
      orderNo: string;
      serviceName: string;
      serviceCode: string;
      separator: string;
      totalAmount: number;
      customerEmail: string;
      createdAt: string;
      mailboxes: Array<{
        id: string;
        seqNo: number;
        serviceCode: string;
        serviceName: string;
        email: string;
        proxyUrl: string;
        publicToken: string;
        otpCode: string | null;
        otpStatus: string;
        expiredReason: FivemailOtpExpiredReason | null;
        fetchCount: number;
        receivedAt: string | null;
        isInboxMailbox: boolean;
        latestMail: FivemailLatestMail | null;
      }>;
    }
  >();

  for (const row of rows) {
    const orderMeta = metaById.get(row.order_id);
    const publicServiceName = cleanPublicServiceName(row.service_name) || row.service_name;
    if (!grouped.has(row.order_id)) {
      grouped.set(row.order_id, {
        orderId: row.order_id,
        orderNo: row.order_no,
        serviceName: publicServiceName,
        serviceCode: row.service_code,
        separator: row.separator || "----",
        totalAmount: Number(orderMeta?.total_amount ?? 0),
        customerEmail: String(orderMeta?.customer_email ?? user.email ?? ""),
        createdAt: String(orderMeta?.created_at ?? row.created_at),
        mailboxes: [],
      });
    }
    const isInboxMailbox = isInboxStyleFivemailMailbox({
      serviceCode: row.service_code,
    });
    const access = evaluatePublicOtpAccess({
      createdAt: row.created_at,
      order: orderMeta
        ? {
            status: orderMeta.status ? String(orderMeta.status) : null,
            payment_status: orderMeta.payment_status ? String(orderMeta.payment_status) : null,
          }
        : null,
    });
    const expiredReason = resolveOtpExpiredReasonFromAccess(access, row.otp_status);
    const hardRevokedOrExpired = !access.allowed;
    const effectiveOtpStatus = hardRevokedOrExpired || expiredReason ? "expired" : row.otp_status;
    const effectiveOtpCode = hardRevokedOrExpired ? null : row.otp_code;
    const effectiveLatestMail = hardRevokedOrExpired ? null : latestMailByMailboxId.get(row.id) ?? null;

    grouped.get(row.order_id)!.mailboxes.push({
      id: row.id,
      seqNo: row.seq_no,
      serviceCode: row.service_code,
      serviceName: publicServiceName,
      email: row.email,
      proxyUrl: buildJianlianOtpProxyUrl(row.public_token, origin),
      publicToken: row.public_token,
      otpCode: effectiveOtpCode,
      otpStatus: effectiveOtpStatus,
      expiredReason,
      fetchCount: Number(row.fetch_count ?? 0),
      receivedAt: row.received_at,
      isInboxMailbox,
      latestMail: effectiveLatestMail,
    });
  }

  const allOrders = Array.from(grouped.values())
    .map((order) => {
      const distinctNames = Array.from(
        new Set(order.mailboxes.map((m) => m.serviceName).filter(Boolean))
      );
      if (distinctNames.length > 1) {
        const preview = distinctNames.slice(0, 2).join("、");
        return {
          ...order,
          serviceName:
            distinctNames.length > 2
              ? `${preview} 等 ${distinctNames.length} 项`
              : preview,
        };
      }
      return order;
    })
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  const totals = allOrders.reduce(
    (acc, order) => {
      acc.orders += 1;
      acc.mailboxes += order.mailboxes.length;
      const done = order.mailboxes.filter((m) => m.otpStatus === "done").length;
      const pending = order.mailboxes.filter((m) => m.otpStatus !== "done" && m.otpStatus !== "expired").length;
      acc.done += done;
      acc.pending += pending;
      return acc;
    },
    { orders: 0, mailboxes: 0, done: 0, pending: 0 }
  );

  const filtered = allOrders.filter((order) => {
    const pending = order.mailboxes.filter((m) => m.otpStatus !== "done" && m.otpStatus !== "expired").length;
    if (statusFilter === "pending" && pending === 0) return false;
    if (statusFilter === "done" && pending > 0) return false;
    if (!keyword) return true;
    const hay = [
      order.orderNo,
      order.serviceName,
      order.customerEmail,
      ...order.mailboxes.map((m) => `${m.email} ${m.otpCode ?? ""}`),
    ]
      .join(" ")
      .toLowerCase();
    return hay.includes(keyword);
  });

  return NextResponse.json(
    { orders: filtered, totals },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
