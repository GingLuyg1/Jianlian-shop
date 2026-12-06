import type { SupabaseClient } from "@supabase/supabase-js";

import {
  pickPreferredEmail,
  resolveGuestContactEmailsByUserIds,
  sanitizeAdminEmail,
} from "@/lib/admin/guest-email";
import { isUuid } from "@/lib/business/business-ids";
import type { AdminPaymentReconciliation } from "@/lib/payments/admin-payment-types";
import { chunkArray } from "@/lib/supabase/paginated-select";

type SessionSummary = {
  status: string | null;
  business_id: string | null;
  business_no: string | null;
  user_id: string | null;
};

type OrderAccountSummary = {
  id: string;
  order_no: string | null;
  user_id: string | null;
  customer_email: string | null;
};

type RechargeAccountSummary = {
  id: string;
  recharge_no: string | null;
  user_id: string | null;
  user_email: string | null;
};

export type ReconciliationAccountLookupMaps = {
  sessionById: Map<string, SessionSummary>;
  orderById: Map<string, OrderAccountSummary>;
  orderByNo: Map<string, OrderAccountSummary>;
  rechargeById: Map<string, RechargeAccountSummary>;
  rechargeByNo: Map<string, RechargeAccountSummary>;
  profileEmailByUserId: Map<string, string | null>;
  guestContactByUserId: Map<string, string>;
};

export function resolveReconciliationAccountInfo(
  row: AdminPaymentReconciliation,
  maps: ReconciliationAccountLookupMaps,
): {
  session_status: string | null;
  business_no: string | null;
  user_email: string | null;
} {
  const sInfo = row.payment_session_id ? maps.sessionById.get(row.payment_session_id) : undefined;
  const candidateId = sInfo?.business_id ?? row.business_id ?? null;
  const candidateNo = sInfo?.business_no ?? row.business_no ?? row.business_id ?? null;

  if (row.business_type === "recharge") {
    const recharge =
      (candidateId ? maps.rechargeById.get(candidateId) : undefined) ??
      (candidateNo ? maps.rechargeByNo.get(candidateNo) : undefined) ??
      (row.business_id ? maps.rechargeByNo.get(row.business_id) : undefined);
    const userId = recharge?.user_id ?? sInfo?.user_id ?? null;
    const userEmail = pickPreferredEmail(
      recharge?.user_email,
      userId ? maps.profileEmailByUserId.get(userId) : null,
      userId ? maps.guestContactByUserId.get(userId) : null,
    );
    return {
      session_status: sInfo?.status ?? row.session_status ?? null,
      business_no: sInfo?.business_no ?? recharge?.recharge_no ?? row.business_no ?? row.business_id,
      user_email: userEmail,
    };
  }

  const order =
    (candidateId ? maps.orderById.get(candidateId) : undefined) ??
    (candidateNo ? maps.orderByNo.get(candidateNo) : undefined) ??
    (row.business_id ? maps.orderByNo.get(row.business_id) : undefined);
  const userId = order?.user_id ?? sInfo?.user_id ?? null;
  const userEmail = pickPreferredEmail(
    order?.customer_email,
    userId ? maps.profileEmailByUserId.get(userId) : null,
    userId ? maps.guestContactByUserId.get(userId) : null,
  );
  return {
    session_status: sInfo?.status ?? row.session_status ?? null,
    business_no: sInfo?.business_no ?? order?.order_no ?? row.business_no ?? row.business_id,
    user_email: userEmail,
  };
}

export async function enrichReconciliationRows(
  reader: SupabaseClient,
  rows: AdminPaymentReconciliation[],
): Promise<AdminPaymentReconciliation[]> {
  if (!rows.length) return rows;

  const sessionIds = Array.from(
    new Set(rows.map((r) => r.payment_session_id).filter((id): id is string => Boolean(id))),
  );
  const sessionById = new Map<string, SessionSummary>();
  for (const ids of chunkArray(sessionIds, 200)) {
    const { data: sessionRows } = await reader
      .from("payment_sessions")
      .select("id,status,business_id,business_no,user_id")
      .in("id", ids);
    if (Array.isArray(sessionRows)) {
      for (const s of sessionRows as Array<Record<string, unknown>>) {
        const id = typeof s.id === "string" ? s.id : "";
        if (!id) continue;
        sessionById.set(id, {
          status: typeof s.status === "string" && s.status ? s.status : null,
          business_id: typeof s.business_id === "string" && s.business_id ? s.business_id : null,
          business_no: typeof s.business_no === "string" && s.business_no ? s.business_no : null,
          user_id: typeof s.user_id === "string" && s.user_id ? s.user_id : null,
        });
      }
    }
  }

  const orderIds = new Set<string>();
  const orderNos = new Set<string>();
  const rechargeIds = new Set<string>();
  const rechargeNos = new Set<string>();

  for (const row of rows) {
    const sInfo = row.payment_session_id ? sessionById.get(row.payment_session_id) : undefined;
    const candidates = [sInfo?.business_id, row.business_id, sInfo?.business_no, row.business_no]
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .map((v) => v.trim());

    for (const val of candidates) {
      if (row.business_type === "recharge") {
        if (isUuid(val)) rechargeIds.add(val);
        else rechargeNos.add(val);
      } else {
        if (isUuid(val)) orderIds.add(val);
        else orderNos.add(val);
      }
    }
  }

  const orderById = new Map<string, OrderAccountSummary>();
  const orderByNo = new Map<string, OrderAccountSummary>();
  const recordOrder = (o: Record<string, unknown>) => {
    const id = typeof o.id === "string" ? o.id : "";
    if (!id) return;
    const summary: OrderAccountSummary = {
      id,
      order_no: typeof o.order_no === "string" && o.order_no ? o.order_no : null,
      user_id: typeof o.user_id === "string" && o.user_id ? o.user_id : null,
      customer_email: typeof o.customer_email === "string" && o.customer_email ? o.customer_email : null,
    };
    orderById.set(id, summary);
    if (summary.order_no) orderByNo.set(summary.order_no, summary);
  };

  for (const ids of chunkArray(Array.from(orderIds), 200)) {
    const { data } = await reader
      .from("orders")
      .select("id,order_no,user_id,customer_email")
      .in("id", ids);
    if (Array.isArray(data)) {
      for (const o of data as Array<Record<string, unknown>>) recordOrder(o);
    }
  }
  const missingOrderNos = Array.from(orderNos).filter((no) => !orderByNo.has(no));
  for (const nos of chunkArray(missingOrderNos, 200)) {
    const { data } = await reader
      .from("orders")
      .select("id,order_no,user_id,customer_email")
      .in("order_no", nos);
    if (Array.isArray(data)) {
      for (const o of data as Array<Record<string, unknown>>) recordOrder(o);
    }
  }

  const rechargeById = new Map<string, RechargeAccountSummary>();
  const rechargeByNo = new Map<string, RechargeAccountSummary>();
  const recordRecharge = (r: Record<string, unknown>) => {
    const id = typeof r.id === "string" ? r.id : "";
    if (!id) return;
    const summary: RechargeAccountSummary = {
      id,
      recharge_no: typeof r.recharge_no === "string" && r.recharge_no ? r.recharge_no : null,
      user_id: typeof r.user_id === "string" && r.user_id ? r.user_id : null,
      user_email: typeof r.user_email === "string" && r.user_email ? r.user_email : null,
    };
    rechargeById.set(id, summary);
    if (summary.recharge_no) rechargeByNo.set(summary.recharge_no, summary);
  };

  for (const ids of chunkArray(Array.from(rechargeIds), 200)) {
    const { data } = await reader
      .from("account_recharges")
      .select("id,recharge_no,user_id,user_email")
      .in("id", ids);
    if (Array.isArray(data)) {
      for (const r of data as Array<Record<string, unknown>>) recordRecharge(r);
    }
  }
  const missingRechargeNos = Array.from(rechargeNos).filter((no) => !rechargeByNo.has(no));
  for (const nos of chunkArray(missingRechargeNos, 200)) {
    const { data } = await reader
      .from("account_recharges")
      .select("id,recharge_no,user_id,user_email")
      .in("recharge_no", nos);
    if (Array.isArray(data)) {
      for (const r of data as Array<Record<string, unknown>>) recordRecharge(r);
    }
  }

  const userIdsNeedingLookup = new Set<string>();
  for (const row of rows) {
    const sInfo = row.payment_session_id ? sessionById.get(row.payment_session_id) : undefined;
    const candidateId = sInfo?.business_id ?? row.business_id ?? null;
    const candidateNo = sInfo?.business_no ?? row.business_no ?? row.business_id ?? null;

    if (row.business_type === "recharge") {
      const recharge =
        (candidateId ? rechargeById.get(candidateId) : undefined) ??
        (candidateNo ? rechargeByNo.get(candidateNo) : undefined);
      if (!sanitizeAdminEmail(recharge?.user_email)) {
        const uid = recharge?.user_id ?? sInfo?.user_id;
        if (uid) userIdsNeedingLookup.add(uid);
      }
    } else {
      const order =
        (candidateId ? orderById.get(candidateId) : undefined) ??
        (candidateNo ? orderByNo.get(candidateNo) : undefined);
      if (!sanitizeAdminEmail(order?.customer_email)) {
        const uid = order?.user_id ?? sInfo?.user_id;
        if (uid) userIdsNeedingLookup.add(uid);
      }
    }
  }

  const profileEmailByUserId = new Map<string, string | null>();
  const guestFallbackUserIds: string[] = [];
  for (const uids of chunkArray(Array.from(userIdsNeedingLookup), 200)) {
    const { data } = await reader.from("profiles").select("id,email").in("id", uids);
    if (Array.isArray(data)) {
      for (const p of data as Array<{ id?: unknown; email?: unknown }>) {
        const uid = typeof p.id === "string" ? p.id : "";
        if (!uid) continue;
        const clean = sanitizeAdminEmail(p.email);
        profileEmailByUserId.set(uid, clean);
      }
    }
  }
  for (const uid of Array.from(userIdsNeedingLookup)) {
    if (!profileEmailByUserId.get(uid)) {
      guestFallbackUserIds.push(uid);
    }
  }

  const guestContactByUserId = guestFallbackUserIds.length
    ? await resolveGuestContactEmailsByUserIds(reader, guestFallbackUserIds)
    : new Map<string, string>();

  const maps: ReconciliationAccountLookupMaps = {
    sessionById,
    orderById,
    orderByNo,
    rechargeById,
    rechargeByNo,
    profileEmailByUserId,
    guestContactByUserId,
  };

  return rows.map((row) => ({
    ...row,
    ...resolveReconciliationAccountInfo(row, maps),
  }));
}
