import "server-only";

import { queueRechargeSuccessEmailBestEffort } from "@/lib/email/recharge-success";
import { compareRechargeDecimals } from "@/lib/payments/recharge-rate.mjs";
import {
  decimalToRawTokenAmount,
  TRON_USDT_DECIMALS,
} from "@/lib/payments/trc20-chain-logic.mjs";
import {
  findMatchingTrc20IncomingTxHashes,
  inspectAccountRechargeTrc20Transfer,
  Trc20PaymentError,
} from "@/lib/payments/trc20-chain-service";
import { syncRechargeReferralCommissionSafe } from "@/lib/promotion/referral-commission-service";
import { verifyInternalSecret } from "@/lib/security/internal-secret";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

const ACTIVE_TRC20_RECHARGE_STATUSES = ["pending", "waiting_payment", "confirming"] as const;
const MAX_RECHARGES_PER_SCAN = 50;
const EXPIRY_GRACE_MS = 5 * 60_000;
const EARLY_TRANSFER_TOLERANCE_MS = 2 * 60_000;

type PendingTrc20RechargeRow = {
  id: string;
  recharge_no: string;
  user_id: string;
  status: string;
  channel: string | null;
  channel_code: string | null;
  currency: string | null;
  settlement_currency: string | null;
  payment_address: string | null;
  payment_token_contract: string | null;
  requested_cny_amount: number | string | null;
  expected_usdt_amount: number | string | null;
  created_at: string | null;
  expires_at: string | null;
};

export type RechargeTrc20ScanResult = {
  dryRun: boolean;
  scannedRecharges: number;
  matched: number;
  credited: number;
  alreadyCredited: number;
  unmatched: number;
  ambiguous: number;
  skipped: number;
  errors: number;
};

export class RechargeTrc20ScannerError extends Error {
  code: string;
  status: number;

  constructor(code: string, message: string, status = 503) {
    super(message);
    this.name = "RechargeTrc20ScannerError";
    this.code = code;
    this.status = status;
  }
}

export function assertRechargeTrc20ScannerAuthorized(request: Request) {
  const expected =
    process.env.CRON_SECRET
    || process.env.RECHARGE_TRC20_SCAN_JOB_SECRET
    || process.env.RECHARGE_BEP20_SCAN_JOB_SECRET
    || process.env.INTERNAL_JOB_SECRET;
  if (!expected) {
    return { ok: false, status: 503, message: "TRC20 充值链上扫描任务密钥未配置" } as const;
  }
  const provided =
    request.headers.get("x-internal-job-secret")
    || request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!verifyInternalSecret(provided, expected)) {
    return { ok: false, status: 401, message: "无权执行 TRC20 充值链上扫描任务" } as const;
  }
  return { ok: true } as const;
}

export async function scanRechargeTrc20Transfers(
  options: { dryRun?: boolean; nowMs?: number } = {}
): Promise<RechargeTrc20ScanResult> {
  const dryRun = Boolean(options.dryRun);
  const nowMs = typeof options.nowMs === "number" && Number.isFinite(options.nowMs) ? options.nowMs : Date.now();
  const service = getSupabaseServiceRoleClient();
  if (!service) {
    throw new RechargeTrc20ScannerError("RECHARGE_SCANNER_SERVICE_UNAVAILABLE", "TRC20 充值扫描数据库服务未配置");
  }

  const expiryCutoffIso = new Date(nowMs - EXPIRY_GRACE_MS).toISOString();
  const { data: recharges, error: queryError } = await service
    .from("account_recharges")
    .select(
      "id,recharge_no,user_id,status,channel,channel_code,currency,settlement_currency,payment_address,payment_token_contract,requested_cny_amount,expected_usdt_amount,created_at,expires_at"
    )
    .eq("channel", "usdt_trc20")
    .eq("channel_code", "usdt_trc20")
    .eq("currency", "CNY")
    .eq("settlement_currency", "USDT")
    .in("status", [...ACTIVE_TRC20_RECHARGE_STATUSES])
    .gte("expires_at", expiryCutoffIso)
    .order("created_at", { ascending: true })
    .limit(MAX_RECHARGES_PER_SCAN);

  if (queryError) {
    throw new RechargeTrc20ScannerError("RECHARGE_TRC20_QUERY_FAILED", "读取待扫描 TRC20 充值单失败");
  }

  const rows = (recharges ?? []) as PendingTrc20RechargeRow[];
  const result: RechargeTrc20ScanResult = {
    dryRun,
    scannedRecharges: rows.length,
    matched: 0,
    credited: 0,
    alreadyCredited: 0,
    unmatched: 0,
    ambiguous: 0,
    skipped: 0,
    errors: 0,
  };

  if (rows.length === 0) {
    return result;
  }

  // 加载近期已认领的链上交易哈希，防止同一笔链上转账被重复匹配到其他充值单
  const earliestCreatedMs = rows.reduce((min, row) => {
    const ts = Date.parse(String(row.created_at ?? ""));
    return Number.isFinite(ts) ? Math.min(min, ts) : min;
  }, nowMs);
  const claimedSinceIso = new Date(Math.max(0, earliestCreatedMs - 24 * 60 * 60_000)).toISOString();
  const { data: claimedRows } = await service
    .from("account_recharge_chain_transfers")
    .select("tx_hash")
    .gte("created_at", claimedSinceIso)
    .limit(500);

  const excludedTxHashes = new Set<string>(
    (claimedRows ?? [])
      .map((item: { tx_hash?: string | null }) => String(item.tx_hash ?? "").trim().toLowerCase())
      .filter(Boolean)
  );

  for (const recharge of rows) {
    const expectedAddress = String(recharge.payment_address ?? "").trim();
    const expectedContract = String(recharge.payment_token_contract ?? "").trim();
    const expectedUsdtAmount = String(recharge.expected_usdt_amount ?? "").trim();
    const requestedCnyAmount = String(recharge.requested_cny_amount ?? "").trim();
    const createdAtMs = Date.parse(String(recharge.created_at ?? ""));
    const expiresAtMs = Date.parse(String(recharge.expires_at ?? ""));

    if (
      !expectedAddress
      || !expectedContract
      || !expectedUsdtAmount
      || !requestedCnyAmount
      || !Number.isFinite(createdAtMs)
      || !Number.isFinite(expiresAtMs)
    ) {
      result.skipped += 1;
      continue;
    }

    let expectedRawAmount: bigint;
    try {
      const parsedRaw = decimalToRawTokenAmount(expectedUsdtAmount, TRON_USDT_DECIMALS);
      if (parsedRaw === null || parsedRaw <= BigInt(0)) {
        result.skipped += 1;
        continue;
      }
      expectedRawAmount = parsedRaw;
    } catch {
      result.skipped += 1;
      continue;
    }

    try {
      const candidates = await findMatchingTrc20IncomingTxHashes({
        receiveAddress: expectedAddress,
        tokenContract: expectedContract,
        expectedRawAmount,
        minTimestampMs: createdAtMs - EARLY_TRANSFER_TOLERANCE_MS,
        maxTimestampMs: expiresAtMs,
        excludedTxHashes,
      });

      if (candidates.length === 0) {
        result.unmatched += 1;
        continue;
      }
      if (candidates.length > 1) {
        // 多笔候选交易 fail-closed：不自动入账，保留人工复核边界
        result.ambiguous += 1;
        continue;
      }

      const candidateTxHash = candidates[0];
      const evidence = await inspectAccountRechargeTrc20Transfer(candidateTxHash, {
        expectedRecipient: expectedAddress,
        expectedContract: expectedContract,
      });

      // TRON Base58Check 地址区分大小写，严格精确比对
      if (expectedAddress !== evidence.toAddress || expectedContract !== evidence.tokenContract) {
        result.skipped += 1;
        continue;
      }
      if (compareRechargeDecimals(evidence.actualReceivedUsdt, expectedUsdtAmount) !== 0) {
        result.skipped += 1;
        continue;
      }
      const blockTimeMs = Date.parse(evidence.blockTimestamp);
      if (
        !Number.isFinite(blockTimeMs)
        || blockTimeMs < createdAtMs - EARLY_TRANSFER_TOLERANCE_MS
        || blockTimeMs > expiresAtMs
      ) {
        result.skipped += 1;
        continue;
      }

      result.matched += 1;
      excludedTxHashes.add(evidence.txHash.toLowerCase());
      if (dryRun) {
        continue;
      }

      const { data: claimData, error: claimError } = await service.rpc("claim_account_recharge_trc20_transfer", {
        p_recharge_id: recharge.id,
        p_chain_id: evidence.chainId,
        p_tx_hash: evidence.txHash,
        p_log_index: evidence.logIndex,
        p_block_number: evidence.blockNumber,
        p_block_hash: evidence.blockHash,
        p_block_timestamp: evidence.blockTimestamp,
        p_token_contract: evidence.tokenContract,
        p_from_address: evidence.fromAddress,
        p_to_address: evidence.toAddress,
        p_raw_amount: evidence.rawAmount,
        p_actual_received_usdt: evidence.actualReceivedUsdt,
        p_confirmation_count: evidence.confirmationCount,
      });
      if (claimError) {
        result.errors += 1;
        continue;
      }

      const { data: completeData, error: completeError } = await service.rpc("complete_account_recharge_usdt_cny_v1", {
        p_recharge_id: recharge.id,
        p_provider_transaction_id: evidence.txHash,
      });
      if (completeError) {
        result.errors += 1;
        continue;
      }

      const claimResult = claimData && typeof claimData === "object" ? (claimData as Record<string, unknown>) : {};
      const completeResult =
        completeData && typeof completeData === "object" ? (completeData as Record<string, unknown>) : {};
      if (claimResult.result === "already_verified" || completeResult.alreadyCompleted === true) {
        result.alreadyCredited += 1;
      } else {
        result.credited += 1;
      }

      await Promise.allSettled([
        queueRechargeSuccessEmailBestEffort(recharge.id, "trc20_scanner"),
        syncRechargeReferralCommissionSafe(service, recharge.id),
      ]);
    } catch (error) {
      if (error instanceof Trc20PaymentError && error.code === "TRC20_CONFIRMATIONS_INSUFFICIENT") {
        // 确认数尚未达标，等待下一轮扫描
        result.unmatched += 1;
        continue;
      }
      result.errors += 1;
    }
  }

  return result;
}
