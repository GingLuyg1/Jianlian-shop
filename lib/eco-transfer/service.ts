import "server-only";

import type { User } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { getEcoTransferConfig } from "./config";
import { lookupEcoTargetAccount, submitEcoAuditToHub } from "./hub-client";
import { sendEcoTransferEmailOtp, verifyAndConsumeEcoTransferOtp } from "./otp-service";
import {
  buildSourceFreezeProofMessage,
  ECO_ERROR_CODES,
  ECO_MAX_AMOUNT_CENTS,
  ECO_MIN_AMOUNT_CENTS,
  ECO_NONCE_TTL_SECONDS,
  ECO_SITE_ID,
  generateTransferId,
  isAllowedFundSource,
  isAllowedTargetSite,
  isValidAmountCents,
  isValidTransferId,
  normalizeEcoEmail,
  sha256LowerHex,
  signEd25519Base64,
  type EcoFundSource,
  type EcoTargetSite,
} from "./protocol.mjs";

export type EcoEligibilitySnapshot = {
  user_id: string;
  profile_balance_cny: number;
  paid_transferable_cents: number;
  matured_commission_cents: number;
  frozen_commission_cents: number;
  pending_audit_cents: number;
  total_paid_cents: number;
  in_email_cooldown: boolean;
  email_changed_at: string | null;
  email_cooldown_until: string | null;
  registered_at: string | null;
};

export type EcoTransferOutRecordView = {
  transferId: string;
  targetSite: EcoTargetSite;
  fundSource: EcoFundSource;
  amountCents: number;
  status: "pending_audit" | "completed" | "rejected_refunded" | "expired_refunded";
  frozenAt: number;
  expiresAt: number;
  hubSubmitted: boolean;
  hubLastError: string | null;
  dstLedgerId: string | null;
  completedAt: number | null;
  refundReason: string | null;
  refundedAt: number | null;
  createdAt: string;
};

export function assertVerifiedFormalUser(user: User | null | undefined):
  | { ok: true; userId: string; normalizedEmail: string; emailSha256: string }
  | { ok: false; status: number; code: string; message: string } {
  if (!user) {
    return { ok: false, status: 401, code: "AUTH_REQUIRED", message: "请先登录正式账号" };
  }
  if (isGuestAuthUser(user)) {
    return { ok: false, status: 403, code: ECO_ERROR_CODES.EMAIL_NOT_VERIFIED, message: "游客账号不支持跨站余额划转，请先注册并验证正式邮箱" };
  }
  const normalizedEmail = normalizeEcoEmail(user.email);
  if (!normalizedEmail || !user.email_confirmed_at) {
    return {
      ok: false,
      status: 403,
      code: ECO_ERROR_CODES.EMAIL_NOT_VERIFIED,
      message: "请先完成当前账号的邮箱验证后再发起跨站划转",
    };
  }
  return {
    ok: true,
    userId: user.id,
    normalizedEmail,
    emailSha256: sha256LowerHex(normalizedEmail),
  };
}

function mapRpcError(rawMessage: string): { status: number; code: string; message: string } {
  const text = String(rawMessage ?? "");
  if (text.includes(ECO_ERROR_CODES.ONE_WAY_VALVE_BLOCKED)) {
    return { status: 403, code: ECO_ERROR_CODES.ONE_WAY_VALVE_BLOCKED, message: "仅支持单向划转至 Weave Tok 或奶芙云" };
  }
  if (text.includes(ECO_ERROR_CODES.EMAIL_CHANGE_COOLDOWN)) {
    return { status: 403, code: ECO_ERROR_CODES.EMAIL_CHANGE_COOLDOWN, message: "修改绑定邮箱后 72 小时内暂不允许发起跨站余额划转" };
  }
  if (text.includes(ECO_ERROR_CODES.AMOUNT_OUT_OF_RANGE)) {
    return { status: 400, code: ECO_ERROR_CODES.AMOUNT_OUT_OF_RANGE, message: "单笔划转金额须在 ¥1.00 至 ¥200.00 之间" };
  }
  if (text.includes(ECO_ERROR_CODES.INSUFFICIENT_MATURED_FUNDS)) {
    return { status: 400, code: ECO_ERROR_CODES.INSUFFICIENT_MATURED_FUNDS, message: "可用实充余额或满 72 小时已解冻返佣不足（人工调整余额不可划转）" };
  }
  if (text.includes(ECO_ERROR_CODES.DUPLICATE_TRANSFER_ID)) {
    return { status: 409, code: ECO_ERROR_CODES.DUPLICATE_TRANSFER_ID, message: "划转流水号重复，请刷新后重试" };
  }
  if (text.includes("TRANSFER_NOT_FOUND")) {
    return { status: 404, code: "TRANSFER_NOT_FOUND", message: "未找到对应跨站划转记录" };
  }
  if (text.includes("TRANSFER_ALREADY_COMPLETED")) {
    return { status: 409, code: "TRANSFER_ALREADY_COMPLETED", message: "该划转单已入账完成，无法退回" };
  }
  if (text.includes("TRANSFER_ALREADY_REFUNDED")) {
    return { status: 409, code: "TRANSFER_ALREADY_REFUNDED", message: "该划转单已退回，无法标记完成" };
  }
  return { status: 500, code: "ECO_TRANSFER_RPC_ERROR", message: "跨站划转服务处理失败，请稍后重试" };
}

export function requireServiceClient(): SupabaseClient {
  const service = getSupabaseServiceRoleClient();
  if (!service) {
    throw new Error("SUPABASE_SERVICE_ROLE_UNAVAILABLE");
  }
  return service;
}

export async function consumePersistentInternalNonce(caller: string, nonce: string): Promise<boolean> {
  const service = getSupabaseServiceRoleClient();
  if (!service) return false;
  const { data, error } = await service.rpc("consume_eco_internal_nonce", {
    p_caller: caller,
    p_nonce: nonce,
    p_ttl_seconds: ECO_NONCE_TTL_SECONDS,
  });
  if (error) return false;
  return data === true;
}

export async function loadEcoEligibility(service: SupabaseClient, userId: string): Promise<EcoEligibilitySnapshot> {
  const { data, error } = await service.rpc("get_eco_transfer_out_eligibility", {
    p_user_id: userId,
  });
  if (error || !data || typeof data !== "object") {
    throw new Error(error?.message || "ECO_ELIGIBILITY_LOAD_FAILED");
  }
  return data as EcoEligibilitySnapshot;
}

export async function listRecentEcoTransferOut(
  service: SupabaseClient,
  userId: string,
  limit = 15,
): Promise<EcoTransferOutRecordView[]> {
  const { data, error } = await service
    .from("eco_transfer_out")
    .select(
      "transfer_id, target_site, fund_source, amount_cents, status, frozen_at_unix, expires_at_unix, hub_submitted_at, hub_last_error, dst_ledger_id, completed_at_unix, refund_reason, refunded_at_unix, created_at",
    )
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error || !Array.isArray(data)) return [];
  return data.map((row) => ({
    transferId: String(row.transfer_id),
    targetSite: row.target_site as EcoTargetSite,
    fundSource: row.fund_source as EcoFundSource,
    amountCents: Number(row.amount_cents),
    status: row.status as EcoTransferOutRecordView["status"],
    frozenAt: Number(row.frozen_at_unix),
    expiresAt: Number(row.expires_at_unix),
    hubSubmitted: Boolean(row.hub_submitted_at),
    hubLastError: row.hub_last_error ? String(row.hub_last_error) : null,
    dstLedgerId: row.dst_ledger_id ? String(row.dst_ledger_id) : null,
    completedAt: row.completed_at_unix != null ? Number(row.completed_at_unix) : null,
    refundReason: row.refund_reason ? String(row.refund_reason) : null,
    refundedAt: row.refunded_at_unix != null ? Number(row.refunded_at_unix) : null,
    createdAt: String(row.created_at),
  }));
}

async function buildSourceAccountSummary(
  service: SupabaseClient,
  userId: string,
  eligibility: EcoEligibilitySnapshot,
) {
  const registeredMs = eligibility.registered_at ? Date.parse(eligibility.registered_at) : NaN;
  const registeredDays = Number.isFinite(registeredMs)
    ? Math.max(0, Math.floor((Date.now() - registeredMs) / 86_400_000))
    : 0;

  const { data: recentOrders } = await service
    .from("orders")
    .select("order_no, total_amount, status")
    .eq("user_id", userId)
    .eq("payment_status", "paid")
    .order("created_at", { ascending: false })
    .limit(3);

  const summary =
    Array.isArray(recentOrders) && recentOrders.length > 0
      ? recentOrders
          .map((o) => `${String(o.order_no)}(¥${Number(o.total_amount ?? 0).toFixed(2)}/${String(o.status ?? "")})`)
          .join(", ")
      : "暂无历史已付商品订单";

  return {
    registered_days: registeredDays,
    total_paid_cents: Number(eligibility.total_paid_cents ?? 0),
    recent_order_summary: summary.slice(0, 240),
  };
}

export async function handleEcoTransferSendOtp(input: {
  user: User | null | undefined;
  targetSite: unknown;
  fundSource: unknown;
  amountCents: unknown;
}) {
  const config = getEcoTransferConfig();
  if (!config.enabled || !config.configured) {
    return { ok: false as const, status: 503, code: "ECO_TRANSFER_DISABLED", message: "跨站余额单向转出暂未开放" };
  }

  const verified = assertVerifiedFormalUser(input.user);
  if (!verified.ok) return verified;

  if (!isAllowedTargetSite(input.targetSite)) {
    return {
      ok: false as const,
      status: 400,
      code: ECO_ERROR_CODES.ONE_WAY_VALVE_BLOCKED,
      message: "目标站点仅支持 Weave Tok 或奶芙云",
    };
  }
  if (!isAllowedFundSource(input.fundSource)) {
    return { ok: false as const, status: 400, code: "ECO_INVALID_FUND_SOURCE", message: "无效的资金来源类型" };
  }
  if (!isValidAmountCents(input.amountCents)) {
    return {
      ok: false as const,
      status: 400,
      code: ECO_ERROR_CODES.AMOUNT_OUT_OF_RANGE,
      message: `单笔划转金额须在 ¥${(ECO_MIN_AMOUNT_CENTS / 100).toFixed(2)} 至 ¥${(ECO_MAX_AMOUNT_CENTS / 100).toFixed(2)} 之间`,
    };
  }

  const service = requireServiceClient();
  const eligibility = await loadEcoEligibility(service, verified.userId);
  if (eligibility.in_email_cooldown) {
    return {
      ok: false as const,
      status: 403,
      code: ECO_ERROR_CODES.EMAIL_CHANGE_COOLDOWN,
      message: "修改绑定邮箱后 72 小时内暂不允许发起跨站余额划转",
    };
  }

  const availableCents =
    input.fundSource === "matured_commission"
      ? eligibility.matured_commission_cents
      : eligibility.paid_transferable_cents;

  if (availableCents < input.amountCents) {
    return {
      ok: false as const,
      status: 400,
      code: ECO_ERROR_CODES.INSUFFICIENT_MATURED_FUNDS,
      message:
        input.fundSource === "matured_commission"
          ? "满 72 小时已解冻返佣不足，无法发起该金额划转"
          : "可划转实充余额不足（人工补偿调账不可转出）",
    };
  }

  // Spec v1.2 Section 3.5: verify target account exists, is verified, and can_receive before sending OTP.
  const lookup = await lookupEcoTargetAccount({
    targetSite: input.targetSite,
    email: verified.normalizedEmail,
  });
  if (!lookup.ok) {
    return { ok: false as const, status: lookup.status >= 400 ? lookup.status : 502, code: lookup.code, message: lookup.message };
  }
  if (!lookup.exists || !lookup.emailVerified) {
    return {
      ok: false as const,
      status: 404,
      code: ECO_ERROR_CODES.TARGET_ACCOUNT_NOT_FOUND,
      message: "未在目标站点找到同一已验证邮箱账号，请先使用完全相同的邮箱在目标站点注册并验证邮箱",
    };
  }
  if (!lookup.canReceive) {
    return {
      ok: false as const,
      status: 403,
      code: ECO_ERROR_CODES.TARGET_ACCOUNT_DISABLED,
      message: "目标站点账号当前处于禁用/受限状态，无法接收跨站划转",
    };
  }

  const otpRes = await sendEcoTransferEmailOtp({
    service,
    userId: verified.userId,
    email: verified.normalizedEmail,
    targetSite: input.targetSite,
    fundSource: input.fundSource,
    amountCents: input.amountCents,
  });
  if (!otpRes.ok) return otpRes;

  return {
    ok: true as const,
    status: 200,
    otpId: otpRes.otpId,
    expiresInSeconds: otpRes.expiresInSeconds,
    cooldownSeconds: otpRes.cooldownSeconds,
    targetAccountMasked: lookup.accountMasked,
  };
}

export async function handleEcoTransferSubmit(input: {
  user: User | null | undefined;
  targetSite: unknown;
  fundSource: unknown;
  amountCents: unknown;
  otpId: unknown;
  otpCode: unknown;
}) {
  const config = getEcoTransferConfig();
  if (!config.enabled || !config.configured) {
    return { ok: false as const, status: 503, code: "ECO_TRANSFER_DISABLED", message: "跨站余额单向转出暂未开放" };
  }

  const verified = assertVerifiedFormalUser(input.user);
  if (!verified.ok) return verified;

  if (!isAllowedTargetSite(input.targetSite)) {
    return {
      ok: false as const,
      status: 400,
      code: ECO_ERROR_CODES.ONE_WAY_VALVE_BLOCKED,
      message: "目标站点仅支持 Weave Tok 或奶芙云",
    };
  }
  if (!isAllowedFundSource(input.fundSource)) {
    return { ok: false as const, status: 400, code: "ECO_INVALID_FUND_SOURCE", message: "无效的资金来源类型" };
  }
  if (!isValidAmountCents(input.amountCents)) {
    return {
      ok: false as const,
      status: 400,
      code: ECO_ERROR_CODES.AMOUNT_OUT_OF_RANGE,
      message: "单笔划转金额须在 ¥1.00 至 ¥200.00 之间",
    };
  }

  const service = requireServiceClient();

  // 1. Pre-check target account before burning OTP / freezing funds.
  const lookup = await lookupEcoTargetAccount({
    targetSite: input.targetSite,
    email: verified.normalizedEmail,
  });
  if (!lookup.ok) {
    return { ok: false as const, status: 502, code: lookup.code, message: lookup.message };
  }
  if (!lookup.exists || !lookup.emailVerified) {
    return {
      ok: false as const,
      status: 404,
      code: ECO_ERROR_CODES.TARGET_ACCOUNT_NOT_FOUND,
      message: "未在目标站点找到同一已验证邮箱账号",
    };
  }
  if (!lookup.canReceive) {
    return {
      ok: false as const,
      status: 403,
      code: ECO_ERROR_CODES.TARGET_ACCOUNT_DISABLED,
      message: "目标站点账号处于禁用状态，无法接收划转",
    };
  }

  // 2. Verify & atomically consume context-bound 6-digit email OTP.
  const otpCheck = await verifyAndConsumeEcoTransferOtp({
    service,
    userId: verified.userId,
    otpId: String(input.otpId ?? ""),
    code: String(input.otpCode ?? ""),
    targetSite: input.targetSite,
    fundSource: input.fundSource,
    amountCents: input.amountCents,
  });
  if (!otpCheck.ok) {
    return { ok: false as const, status: 400, code: otpCheck.code, message: otpCheck.message };
  }

  // 3. Build immutable Ed25519 source_freeze_proof with UTC int64 Unix seconds.
  const transferId = generateTransferId(input.targetSite);
  const frozenAt = Math.floor(Date.now() / 1000);
  const expiresAt = frozenAt + config.auditExpireSeconds;
  const proofMsg = buildSourceFreezeProofMessage({
    transferId,
    sourceSite: ECO_SITE_ID,
    targetSite: input.targetSite,
    emailSha256: verified.emailSha256,
    amountCents: input.amountCents,
    frozenAt,
    expiresAt,
  });
  const sourceFreezeProof = signEd25519Base64(proofMsg, config.jianlianPrivateKeyPem);

  // 4. Read summary before freeze, then atomically freeze & debit in PostgreSQL.
  const preEligibility = await loadEcoEligibility(service, verified.userId);
  const sourceAccountSummary = await buildSourceAccountSummary(service, verified.userId, preEligibility);

  const { data: rpcData, error: rpcErr } = await service.rpc("create_eco_transfer_out_atomic", {
    p_transfer_id: transferId,
    p_user_id: verified.userId,
    p_normalized_email: verified.normalizedEmail,
    p_email_sha256: verified.emailSha256,
    p_target_site: input.targetSite,
    p_fund_source: input.fundSource,
    p_amount_cents: input.amountCents,
    p_frozen_at_unix: frozenAt,
    p_expires_at_unix: expiresAt,
    p_source_freeze_proof: sourceFreezeProof,
    p_metadata: {
      source_account_summary: sourceAccountSummary,
    },
  });

  if (rpcErr || !rpcData) {
    const mapped = mapRpcError(rpcErr?.message ?? "");
    return { ok: false as const, ...mapped };
  }

  // 5. Push to xilu-eco-hub /internal/v1/submit-audit.
  const hubPayload = {
    transfer_id: transferId,
    source_site: ECO_SITE_ID,
    target_site: input.targetSite,
    email: verified.normalizedEmail,
    email_sha256: verified.emailSha256,
    amount_cents: input.amountCents,
    fund_source: input.fundSource,
    source_account_summary: sourceAccountSummary,
    frozen_at: frozenAt,
    expires_at: expiresAt,
    source_freeze_proof: sourceFreezeProof,
  };

  const hubRes = await submitEcoAuditToHub(hubPayload);
  if (hubRes.ok) {
    await service
      .from("eco_transfer_out")
      .update({
        hub_submitted_at: new Date().toISOString(),
        hub_submit_attempts: 1,
        hub_last_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq("transfer_id", transferId);

    return {
      ok: true as const,
      status: 200,
      transferId,
      transferStatus: "pending_audit" as const,
      hubSubmitted: true,
      pendingSync: false,
      amountCents: input.amountCents,
      targetSite: input.targetSite,
      fundSource: input.fundSource,
      frozenAt,
      expiresAt,
      message: "余额已安全冻结并提交人工审核，批准后将自动入账至目标站点",
    };
  }

  // Spec v1.2 Section 0: ONLY deterministic 4xx (400/403/422) may trigger automatic refund.
  if (hubRes.kind === "deterministic_reject") {
    const nowUnix = Math.floor(Date.now() / 1000);
    await service
      .from("eco_transfer_out")
      .update({
        hub_submit_attempts: 1,
        hub_last_error: `${hubRes.status}:${hubRes.code}`.slice(0, 200),
        updated_at: new Date().toISOString(),
      })
      .eq("transfer_id", transferId);

    await service.rpc("refund_eco_transfer_out_atomic", {
      p_transfer_id: transferId,
      p_reason: "hub_rejected_4xx",
      p_refunded_at_unix: nowUnix,
    });

    return {
      ok: false as const,
      status: hubRes.status,
      code: hubRes.code,
      message: `审核枢纽拒绝受理（${hubRes.message}），冻结金额已自动原路退回至本站余额`,
    };
  }

  // Timeout / 5xx: NEVER self-refund! Keep hub_submitted_at = NULL so caller can idempotently retry with original transfer_id & source_freeze_proof.
  await service
    .from("eco_transfer_out")
    .update({
      hub_submit_attempts: 1,
      hub_last_error: `${hubRes.status}:${hubRes.message}`.slice(0, 200),
      updated_at: new Date().toISOString(),
    })
    .eq("transfer_id", transferId);

  return {
    ok: true as const,
    status: 202,
    code: ECO_ERROR_CODES.HUB_SUBMIT_FAILED,
    transferId,
    transferStatus: "pending_audit" as const,
    hubSubmitted: false,
    pendingSync: true,
    amountCents: input.amountCents,
    targetSite: input.targetSite,
    fundSource: input.fundSource,
    frozenAt,
    expiresAt,
    message: "余额已安全冻结，但推送审核枢纽超时；为防重复入账未自动退回，请点击「重试同步审核」幂等补推（24 小时未审将自动退回）",
  };
}

/**
 * Spec v1.2 Section 0: Idempotent retry for unsubmitted pending_audit rows (hub_submitted_at IS NULL).
 * Reuses the exact frozen transfer_id and source_freeze_proof without touching user balance again.
 */
export async function handleEcoTransferRetrySubmit(input: {
  user: User | null | undefined;
  transferId: unknown;
}) {
  const config = getEcoTransferConfig();
  if (!config.enabled || !config.configured) {
    return { ok: false as const, status: 503, code: "ECO_TRANSFER_DISABLED", message: "跨站余额单向转出暂未开放" };
  }

  const verified = assertVerifiedFormalUser(input.user);
  if (!verified.ok) return verified;

  const transferId = String(input.transferId ?? "").trim();
  if (!isValidTransferId(transferId)) {
    return { ok: false as const, status: 400, code: "ECO_INVALID_TRANSFER_ID", message: "划转单号格式不正确" };
  }

  const service = requireServiceClient();
  const { data: row, error } = await service
    .from("eco_transfer_out")
    .select("*")
    .eq("transfer_id", transferId)
    .eq("user_id", verified.userId)
    .maybeSingle();

  if (error || !row) {
    return { ok: false as const, status: 404, code: "TRANSFER_NOT_FOUND", message: "未找到对应的划转记录" };
  }

  if (row.status !== "pending_audit") {
    return {
      ok: true as const,
      status: 200,
      transferId,
      transferStatus: row.status,
      hubSubmitted: true,
      pendingSync: false,
      message: "该划转单已进入终态，无需重试同步",
    };
  }

  if (row.hub_submitted_at) {
    return {
      ok: true as const,
      status: 200,
      transferId,
      transferStatus: "pending_audit" as const,
      hubSubmitted: true,
      pendingSync: false,
      message: "该划转单已成功推送审核，请等待人工审批",
    };
  }

  const storedMeta = (row.metadata && typeof row.metadata === "object" ? row.metadata : {}) as Record<string, unknown>;
  const summary =
    storedMeta.source_account_summary && typeof storedMeta.source_account_summary === "object"
      ? (storedMeta.source_account_summary as {
          registered_days: number;
          total_paid_cents: number;
          recent_order_summary: string;
        })
      : { registered_days: 0, total_paid_cents: 0, recent_order_summary: "重试推送" };

  const nextAttempts = Number(row.hub_submit_attempts ?? 0) + 1;
  const hubRes = await submitEcoAuditToHub({
    transfer_id: String(row.transfer_id),
    source_site: ECO_SITE_ID,
    target_site: row.target_site as EcoTargetSite,
    email: String(row.normalized_email),
    email_sha256: String(row.email_sha256),
    amount_cents: Number(row.amount_cents),
    fund_source: row.fund_source as EcoFundSource,
    source_account_summary: summary,
    frozen_at: Number(row.frozen_at_unix),
    expires_at: Number(row.expires_at_unix),
    source_freeze_proof: String(row.source_freeze_proof),
  });

  if (hubRes.ok) {
    await service
      .from("eco_transfer_out")
      .update({
        hub_submitted_at: new Date().toISOString(),
        hub_submit_attempts: nextAttempts,
        hub_last_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq("transfer_id", transferId);

    return {
      ok: true as const,
      status: 200,
      transferId,
      transferStatus: "pending_audit" as const,
      hubSubmitted: true,
      pendingSync: false,
      message: "已重新同步至审核枢纽，请等待人工审批",
    };
  }

  if (hubRes.kind === "deterministic_reject") {
    const nowUnix = Math.floor(Date.now() / 1000);
    await service
      .from("eco_transfer_out")
      .update({
        hub_submit_attempts: nextAttempts,
        hub_last_error: `${hubRes.status}:${hubRes.code}`.slice(0, 200),
        updated_at: new Date().toISOString(),
      })
      .eq("transfer_id", transferId);

    await service.rpc("refund_eco_transfer_out_atomic", {
      p_transfer_id: transferId,
      p_reason: "hub_rejected_4xx",
      p_refunded_at_unix: nowUnix,
    });

    return {
      ok: false as const,
      status: hubRes.status,
      code: hubRes.code,
      message: `审核枢纽拒绝受理（${hubRes.message}），冻结金额已自动退回`,
    };
  }

  await service
    .from("eco_transfer_out")
    .update({
      hub_submit_attempts: nextAttempts,
      hub_last_error: `${hubRes.status}:${hubRes.message}`.slice(0, 200),
      updated_at: new Date().toISOString(),
    })
    .eq("transfer_id", transferId);

  return {
    ok: false as const,
    status: 502,
    code: ECO_ERROR_CODES.HUB_SUBMIT_FAILED,
    message: "审核枢纽暂未响应，冻结金额安全保留中，请稍后再次点击重试同步",
  };
}

export async function finalizeEcoTransferOutFromHub(input: {
  transferId: string;
  dstLedgerId: string;
  completedAtUnix: number;
}) {
  const service = requireServiceClient();
  const { data, error } = await service.rpc("finalize_eco_transfer_out_atomic", {
    p_transfer_id: input.transferId,
    p_dst_ledger_id: input.dstLedgerId,
    p_completed_at_unix: input.completedAtUnix,
  });
  if (error || !data) {
    return { ok: false as const, ...mapRpcError(error?.message ?? "") };
  }
  return { ok: true as const, data: data as Record<string, unknown> };
}

export async function refundEcoTransferOutFromHub(input: {
  transferId: string;
  reason: "owner_rejected" | "audit_expired" | "credit_failed";
  refundedAtUnix: number;
}) {
  const service = requireServiceClient();
  const { data, error } = await service.rpc("refund_eco_transfer_out_atomic", {
    p_transfer_id: input.transferId,
    p_reason: input.reason,
    p_refunded_at_unix: input.refundedAtUnix,
  });
  if (error || !data) {
    return { ok: false as const, ...mapRpcError(error?.message ?? "") };
  }
  return { ok: true as const, data: data as Record<string, unknown> };
}
