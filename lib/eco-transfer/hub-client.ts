import "server-only";

import { getEcoTransferConfig } from "./config";
import {
  buildSignedEcoHttpHeaders,
  ECO_ERROR_CODES,
  ECO_HUB_LOOKUP_TARGET_PATH,
  ECO_HUB_SUBMIT_AUDIT_PATH,
  ECO_SITE_ID,
  normalizeEcoEmail,
  type EcoFundSource,
  type EcoTargetSite,
} from "./protocol.mjs";

const HUB_LOOKUP_TIMEOUT_MS = 8_000;
const HUB_SUBMIT_TIMEOUT_MS = 10_000;

export type HubTargetLookupResult =
  | {
      ok: true;
      exists: boolean;
      emailVerified: boolean;
      canReceive: boolean;
      accountMasked: string | null;
      activePendingCount: number | null;
      maxPendingPerEmail: number | null;
    }
  | {
      ok: false;
      code: string;
      message: string;
      status: number;
    };

export type HubAuditSubmitPayload = {
  transfer_id: string;
  source_site: "jianlian";
  target_site: EcoTargetSite;
  email: string;
  email_sha256: string;
  amount_cents: number;
  fund_source: EcoFundSource;
  source_account_summary: {
    registered_days: number;
    total_paid_cents: number;
    recent_order_summary: string;
  };
  frozen_at: number;
  expires_at: number;
  source_freeze_proof: string;
};

export type HubAuditSubmitResult =
  | { ok: true; status: number; alreadySubmitted: boolean }
  | { ok: false; kind: "deterministic_reject"; status: number; code: string; message: string }
  | { ok: false; kind: "retryable_failure"; status: number; code: string; message: string };

async function signedHubPost(pathWithQuery: string, payload: unknown, timeoutMs: number) {
  const config = getEcoTransferConfig();
  if (!config.configured) {
    return {
      ok: false as const,
      networkError: false,
      status: 503,
      body: { code: ECO_ERROR_CODES.HUB_SUBMIT_FAILED, message: "跨站审核枢纽密钥尚未配置完成" },
    };
  }

  const rawBody = Buffer.from(JSON.stringify(payload), "utf8");
  const authHeaders = buildSignedEcoHttpHeaders({
    caller: ECO_SITE_ID,
    keyId: config.jianlianKeyId,
    method: "POST",
    pathWithQuery,
    rawBody,
    privateKeyPem: config.jianlianPrivateKeyPem,
  });

  try {
    const response = await fetch(`${config.hubBaseUrl}${pathWithQuery}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...authHeaders,
      },
      body: rawBody,
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });

    const text = await response.text();
    let parsed: Record<string, unknown> = {};
    try {
      const json = JSON.parse(text);
      if (json && typeof json === "object") parsed = json as Record<string, unknown>;
    } catch {
      parsed = {};
    }

    return {
      ok: response.ok,
      networkError: false,
      status: response.status,
      body: parsed,
    };
  } catch (error) {
    return {
      ok: false as const,
      networkError: true,
      status: 504,
      body: {
        code: ECO_ERROR_CODES.HUB_SUBMIT_FAILED,
        message: error instanceof Error ? error.message.slice(0, 160) : "HUB_NETWORK_ERROR",
      },
    };
  }
}

export async function lookupEcoTargetAccount(input: {
  targetSite: EcoTargetSite;
  email: string;
}): Promise<HubTargetLookupResult> {
  const normalizedEmail = normalizeEcoEmail(input.email);
  const res = await signedHubPost(
    ECO_HUB_LOOKUP_TARGET_PATH,
    {
      source_site: ECO_SITE_ID,
      target_site: input.targetSite,
      email: normalizedEmail,
    },
    HUB_LOOKUP_TIMEOUT_MS,
  );

  if (!res.ok) {
    const code = typeof res.body.code === "string" && res.body.code ? res.body.code : ECO_ERROR_CODES.HUB_SUBMIT_FAILED;
    const message =
      typeof res.body.message === "string" && res.body.message
        ? res.body.message.slice(0, 180)
        : "目标站点账号核验暂时不可用，请稍后重试";
    return { ok: false, code, message, status: res.status };
  }

  const rawActivePending = Number(res.body.active_pending_count);
  const activePendingCount =
    Number.isInteger(rawActivePending) && rawActivePending >= 0 ? rawActivePending : null;
  const rawMaxPending = Number(res.body.max_pending_per_email);
  const maxPendingPerEmail =
    Number.isInteger(rawMaxPending) && rawMaxPending > 0 ? rawMaxPending : null;

  return {
    ok: true,
    exists: res.body.exists === true,
    emailVerified: res.body.email_verified === true,
    canReceive: res.body.can_receive === true,
    accountMasked: typeof res.body.account_masked === "string" ? res.body.account_masked : null,
    activePendingCount,
    maxPendingPerEmail,
  };
}

export const ECO_HUB_DETERMINISTIC_REJECT_CODES = Object.freeze([
  ECO_ERROR_CODES.ONE_WAY_VALVE_BLOCKED,
  ECO_ERROR_CODES.TARGET_ACCOUNT_NOT_FOUND,
  ECO_ERROR_CODES.TARGET_ACCOUNT_DISABLED,
  ECO_ERROR_CODES.EMAIL_NOT_VERIFIED,
  "AUDIT_ORDER_EXPIRED",
  "TOO_MANY_PENDING_AUDITS",
] as const);

const DETERMINISTIC_REJECT_CODE_SET = new Set<string>(ECO_HUB_DETERMINISTIC_REJECT_CODES);

/**
 * Spec v1.2 Section 0 & 3.4 B:
 * - 2xx => submitted (Hub deduplicates by UNIQUE(transfer_id)).
 * - Explicit safe business-rejection 4xx allowlist => deterministic_reject
 *   (safe for caller to trigger refund_eco_transfer_out_atomic).
 * - Any other 4xx / WAF 403 / malformed 400 / 422 / 5xx / network timeout => retryable_failure
 *   (MUST NOT self-refund; keep hub_submitted_at = NULL for idempotent retry).
 */
export async function submitEcoAuditToHub(payload: HubAuditSubmitPayload): Promise<HubAuditSubmitResult> {
  const res = await signedHubPost(ECO_HUB_SUBMIT_AUDIT_PATH, payload, HUB_SUBMIT_TIMEOUT_MS);
  if (res.ok) {
    return {
      ok: true,
      status: res.status,
      alreadySubmitted: res.body.already_exists === true || res.body.idempotent === true,
    };
  }

  const code =
    typeof res.body.code === "string" && res.body.code
      ? res.body.code
      : ECO_ERROR_CODES.HUB_SUBMIT_FAILED;
  const message =
    typeof res.body.message === "string" && res.body.message
      ? res.body.message.slice(0, 200)
      : `Hub returned HTTP ${res.status}`;

  const isDeterministicBusinessReject =
    !res.networkError &&
    res.status >= 400 &&
    res.status < 500 &&
    DETERMINISTIC_REJECT_CODE_SET.has(code);

  if (isDeterministicBusinessReject) {
    return {
      ok: false,
      kind: "deterministic_reject",
      status: res.status,
      code,
      message,
    };
  }

  return {
    ok: false,
    kind: "retryable_failure",
    status: res.status,
    code: ECO_ERROR_CODES.HUB_SUBMIT_FAILED,
    message,
  };
}
