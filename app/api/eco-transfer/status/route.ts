import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { getEcoTransferConfig } from "@/lib/eco-transfer/config";
import { lookupEcoTargetAccount } from "@/lib/eco-transfer/hub-client";
import {
  ECO_ERROR_CODES,
  ECO_MAX_AMOUNT_CENTS,
  ECO_MIN_AMOUNT_CENTS,
  isAllowedTargetSite,
  normalizeEcoEmail,
} from "@/lib/eco-transfer/protocol.mjs";
import {
  listRecentEcoTransferOut,
  loadEcoEligibility,
  requireServiceClient,
} from "@/lib/eco-transfer/service";
import { checkRateLimit, getUserRateLimitKey } from "@/lib/security/rate-limit";
import { getTurnstileSiteKey, isTurnstileConfigured } from "@/lib/security/turnstile";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { assertUserBusinessAllowed, isAccountRestrictionError } from "@/lib/users/account-guard";

export const dynamic = "force-dynamic";

function noStoreJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET(request: Request) {
  if (!hasSupabaseServerConfig()) {
    return noStoreJson({ error: "Supabase 环境变量未配置" }, 503);
  }

  const supabase = getSupabaseServerClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return noStoreJson({ error: "请先登录正式账号", code: "AUTH_REQUIRED" }, 401);
  }

  if (isGuestAuthUser(user)) {
    return noStoreJson(
      { error: "游客账号不支持跨站余额划转，请先注册并验证正式邮箱", code: ECO_ERROR_CODES.EMAIL_NOT_VERIFIED },
      403,
    );
  }

  try {
    await assertUserBusinessAllowed(supabase, user.id, "create_payment");
  } catch (guardError) {
    if (isAccountRestrictionError(guardError)) {
      return noStoreJson({ error: guardError.message, code: guardError.code }, guardError.status);
    }
    return noStoreJson({ error: "账户风控状态校验失败，请稍后重试", code: "ACCOUNT_CHECK_FAILED" }, 500);
  }

  const limit = checkRateLimit("payment_status_query", getUserRateLimitKey(user.id, "eco_transfer_status"));
  if (!limit.allowed) return limit.response!;

  const config = getEcoTransferConfig();
  const normalizedEmail = normalizeEcoEmail(user.email);
  const emailVerified = Boolean(normalizedEmail && user.email_confirmed_at);

  const url = new URL(request.url);
  const requestedTarget = url.searchParams.get("targetSite");

  if (requestedTarget && !isAllowedTargetSite(requestedTarget)) {
    return noStoreJson(
      { error: "仅支持单向划转至 Weave Tok 或奶芙云", code: ECO_ERROR_CODES.ONE_WAY_VALVE_BLOCKED },
      400,
    );
  }

  let eligibility = null;
  let recentTransfers: Awaited<ReturnType<typeof listRecentEcoTransferOut>> = [];
  let schemaReady = true;

  try {
    const service = requireServiceClient();
    eligibility = await loadEcoEligibility(service, user.id);
    recentTransfers = await listRecentEcoTransferOut(service, user.id, 15);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/get_eco_transfer_out_eligibility|eco_transfer_out|42883|42P01|schema cache/i.test(msg)) {
      schemaReady = false;
    } else {
      return noStoreJson({ error: "读取跨站划转资格失败，请稍后重试" }, 500);
    }
  }

  let targetCheck: {
    targetSite: string;
    checked: boolean;
    exists: boolean;
    emailVerified: boolean;
    canReceive: boolean;
    accountMasked: string | null;
    activePendingCount?: number | null;
    maxPendingPerEmail?: number | null;
    errorCode?: string;
    errorMessage?: string;
  } | null = null;

  if (requestedTarget && isAllowedTargetSite(requestedTarget)) {
    if (!emailVerified) {
      targetCheck = {
        targetSite: requestedTarget,
        checked: false,
        exists: false,
        emailVerified: false,
        canReceive: false,
        accountMasked: null,
        errorCode: ECO_ERROR_CODES.EMAIL_NOT_VERIFIED,
        errorMessage: "请先验证当前账号邮箱后再核验目标站点账号",
      };
    } else if (!config.enabled || !config.configured) {
      targetCheck = {
        targetSite: requestedTarget,
        checked: false,
        exists: false,
        emailVerified: false,
        canReceive: false,
        accountMasked: null,
        errorCode: "ECO_TRANSFER_DISABLED",
        errorMessage: "跨站余额单向转出暂未开放",
      };
    } else {
      const lookup = await lookupEcoTargetAccount({
        targetSite: requestedTarget,
        email: normalizedEmail,
      });
      if (!lookup.ok) {
        targetCheck = {
          targetSite: requestedTarget,
          checked: false,
          exists: false,
          emailVerified: false,
          canReceive: false,
          accountMasked: null,
          errorCode: lookup.code,
          errorMessage: lookup.message,
        };
      } else {
        targetCheck = {
          targetSite: requestedTarget,
          checked: true,
          exists: lookup.exists,
          emailVerified: lookup.emailVerified,
          canReceive: lookup.canReceive,
          accountMasked: lookup.accountMasked,
          activePendingCount: lookup.activePendingCount,
          maxPendingPerEmail: lookup.maxPendingPerEmail,
          errorCode: !lookup.exists || !lookup.emailVerified
            ? ECO_ERROR_CODES.TARGET_ACCOUNT_NOT_FOUND
            : !lookup.canReceive
              ? ECO_ERROR_CODES.TARGET_ACCOUNT_DISABLED
              : undefined,
          errorMessage: !lookup.exists || !lookup.emailVerified
            ? "未在目标站点找到同一已验证邮箱账号"
            : !lookup.canReceive
              ? "目标站点账号当前不可接收划转"
              : undefined,
        };
      }
    }
  }

  return noStoreJson({
    enabled: config.enabled && config.configured && schemaReady,
    featureFlagEnabled: config.enabled,
    configured: config.configured,
    schemaReady,
    direction: "outbound_only",
    allowedTargetSites: ["weavetok", "naifuair"],
    minAmountCents: ECO_MIN_AMOUNT_CENTS,
    maxAmountCents: ECO_MAX_AMOUNT_CENTS,
    turnstileEnabled: isTurnstileConfigured(),
    turnstileSiteKey: getTurnstileSiteKey(),
    email: normalizedEmail,
    emailVerified,
    eligibility: eligibility
      ? {
          profileBalanceCny: eligibility.profile_balance_cny,
          paidTransferableCents: eligibility.paid_transferable_cents,
          maturedCommissionCents: eligibility.matured_commission_cents,
          frozenCommissionCents: eligibility.frozen_commission_cents,
          pendingAuditCents: eligibility.pending_audit_cents,
          inEmailCooldown: eligibility.in_email_cooldown,
          emailCooldownUntil: eligibility.email_cooldown_until,
        }
      : null,
    targetCheck,
    recentTransfers,
  });
}
