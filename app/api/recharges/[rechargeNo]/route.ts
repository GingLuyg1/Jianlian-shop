import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { getPaymentErrorMessage, isPaymentSchemaUnavailable, normalizeRechargeRow } from "@/lib/payments/recharge-utils";
import { expireOverdueLiuhaoyiRecharges } from "@/lib/payments/recharge-expiry-service";
import { tryAutoVerifyAccountRechargeTrc20 } from "@/lib/payments/trc20-chain-service";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const rechargeDetailSelect =
  "id,recharge_no,channel,channel_code,channel_name,currency,settlement_currency,network,amount,requested_amount,fee_amount,payable_amount,received_amount,credited_amount,payment_address,payment_token_contract,requested_cny_amount,expected_usdt_amount,actual_received_usdt,credited_cny_amount,locked_market_rate,locked_settlement_rate,rate_source,rate_effective_date,rate_locked_at,expires_at,matched_at,match_method,status,created_at,paid_at";

type RouteContext = {
  params: Promise<{
    rechargeNo: string;
  }>;
};

export async function GET(_request: Request, props: RouteContext) {
  const params = await props.params;
  if (!hasSupabaseServerConfig()) {
    return NextResponse.json(
      { error: "Recharge service is unavailable.", code: "RECHARGE_DETAIL_READ_FAILED" },
      { status: 503 }
    );
  }

  const supabase = getSupabaseServerClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) {
    return NextResponse.json(
      { error: "Please sign in before viewing recharge records.", code: "RECHARGE_AUTH_REQUIRED" },
      { status: 401 }
    );
  }
  if (isGuestAuthUser(authData.user)) {
    return NextResponse.json(
      { error: "游客账号不支持账户充值功能，请先登录正式账号。", code: "GUEST_FORBIDDEN" },
      { status: 403 }
    );
  }

  const rechargeNo = params.rechargeNo.trim();
  if (!rechargeNo) {
    return NextResponse.json(
      { error: "Recharge record not found.", code: "RECHARGE_NOT_FOUND" },
      { status: 404 }
    );
  }

  try {
    const service = getSupabaseServiceRoleClient();
    if (service) {
      await expireOverdueLiuhaoyiRecharges(service, {
        userId: authData.user.id,
        rechargeNo,
      });
    }
    const { data, error } = await supabase
      .from("account_recharges")
      .select(rechargeDetailSelect)
      .eq("recharge_no", rechargeNo)
      .eq("user_id", authData.user.id)
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      return NextResponse.json(
        { error: "Recharge record not found.", code: "RECHARGE_NOT_FOUND" },
        { status: 404 }
      );
    }

    let currentRow = data as Record<string, unknown>;
    if (
      service
      && (currentRow.channel_code === "usdt_trc20" || currentRow.channel === "usdt_trc20")
      && ["pending", "waiting_payment"].includes(String(currentRow.status ?? ""))
    ) {
      const settled = await tryAutoVerifyAccountRechargeTrc20(service, currentRow);
      if (settled) {
        const { data: refreshed } = await supabase
          .from("account_recharges")
          .select(rechargeDetailSelect)
          .eq("recharge_no", rechargeNo)
          .eq("user_id", authData.user.id)
          .maybeSingle();
        if (refreshed) {
          currentRow = refreshed as Record<string, unknown>;
        }
      }
    }

    return NextResponse.json({ data: normalizeRechargeRow(currentRow) });
  } catch (error) {
    console.error("[Recharge detail]", getPaymentErrorMessage(error, "Recharge detail read failed"));
    return NextResponse.json(
      {
        error: isPaymentSchemaUnavailable(error)
          ? "Recharge database is not initialized. Please apply the payment management migration."
          : "Recharge record loading failed. Please try again later.",
        code: "RECHARGE_DETAIL_READ_FAILED",
      },
      { status: isPaymentSchemaUnavailable(error) ? 503 : 500 }
    );
  }
}
