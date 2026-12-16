import type { SupabaseClient } from "@supabase/supabase-js";
import {
  LEGACY_WECHAT_PRE_20261216_EFFECTIVE_LOSS_RATE,
  WECHAT_RATE_45_EFFECTIVE_AT,
  resolveUnlockedChannelEffectiveLossRate,
} from "./wechat-fee-cutoff.mjs";

export {
  LEGACY_WECHAT_PRE_20261216_EFFECTIVE_LOSS_RATE,
  WECHAT_RATE_45_EFFECTIVE_AT,
  resolveUnlockedChannelEffectiveLossRate,
};

export const FINANCE_CHANNEL_FEE_SETTING_KEY = "finance_channel_fee_config_v1";

export type FinanceChannelCode =
  | "alipay"
  | "alipay_invoice"
  | "wechat"
  | "usdt_trc20"
  | "usdt_bep20";

export type ChannelFeeRule = {
  code: FinanceChannelCode;
  label: string;
  /** 通道总费率，如 0.03 = 3% */
  gatewayRate: number;
  /** 开票税费率，如支付宝开票 0.05 = 5% */
  invoiceRate: number;
  /** 提现手续费率，如 0.01 = 1% */
  withdrawalRate: number;
  /** 客户承担费率，如普通通道 0.03 = 3%，发票通道 0.08 = 8% */
  buyerRate: number;
  /** 商户补贴通道费率，如 0 = 0%（通道 3% 已由客户全额承担） */
  merchantSubsidyRate: number;
  /** 财务净利润与对账核算的商户净承担损耗率（当前法币 0.01 = 总损耗4%[3%通道+1%提现] - 客出3%，即仅承担1%提现费；USDT 为 0） */
  effectiveLossRate: number;
  note?: string;
};

export type FinanceChannelFeeHistoryEntry = {
  version: number;
  updatedAt: string;
  updatedBy?: string | null;
  note?: string | null;
  channels: Record<FinanceChannelCode, ChannelFeeRule>;
};

export type FinanceChannelFeeConfig = {
  version: number;
  updatedAt: string;
  updatedBy?: string | null;
  note?: string | null;
  channels: Record<FinanceChannelCode, ChannelFeeRule>;
  history: FinanceChannelFeeHistoryEntry[];
};

export type LockedChannelFeeSnapshot = {
  version: number;
  locked_at: string;
  channel_code: string;
  gateway_rate: number;
  invoice_rate: number;
  withdrawal_rate: number;
  total_loss_rate: number;
  buyer_rate: number;
  merchant_subsidy_rate: number;
  effective_loss_rate: number;
  fee_base_amount: number;
  locked_fee_amount: number;
  net_settlement_amount: number;
  source: "payment_completed" | "session_created" | "historical_backfill";
};

export const FINANCE_CHANNEL_ORDER: FinanceChannelCode[] = [
  "alipay",
  "alipay_invoice",
  "wechat",
  "usdt_trc20",
  "usdt_bep20",
];

export const DEFAULT_FINANCE_CHANNEL_RULES: Record<FinanceChannelCode, ChannelFeeRule> = {
  alipay: {
    code: "alipay",
    label: "支付宝",
    gatewayRate: 0.03,
    invoiceRate: 0,
    withdrawalRate: 0.01,
    buyerRate: 0.03,
    merchantSubsidyRate: 0,
    effectiveLossRate: 0.01,
    note: "总损耗4%(通道3%+提现1%)，客出3%，商户实出1%(仅提现1%)",
  },
  alipay_invoice: {
    code: "alipay_invoice",
    label: "支付宝开票",
    gatewayRate: 0.03,
    invoiceRate: 0.05,
    withdrawalRate: 0.01,
    buyerRate: 0.08,
    merchantSubsidyRate: 0,
    effectiveLossRate: 0.01,
    note: "通道3%+发票5%+提现1%=9%，客出8%(含发票5%)，商户实出1%(仅提现1%)",
  },
  wechat: {
    code: "wechat",
    label: "微信支付",
    gatewayRate: 0.045,
    invoiceRate: 0,
    withdrawalRate: 0.01,
    buyerRate: 0.045,
    merchantSubsidyRate: 0,
    effectiveLossRate: 0.01,
    note: "总损耗5.5%(德云付通道4.5%+提现1%)，客出4.5%，商户实出1%(仅提现1%)",
  },
  usdt_trc20: {
    code: "usdt_trc20",
    label: "USDT-TRC20",
    gatewayRate: 0,
    invoiceRate: 0,
    withdrawalRate: 0,
    buyerRate: 0,
    merchantSubsidyRate: 0,
    effectiveLossRate: 0,
    note: "链上直收 0% 损耗",
  },
  usdt_bep20: {
    code: "usdt_bep20",
    label: "USDT-BEP20",
    gatewayRate: 0,
    invoiceRate: 0,
    withdrawalRate: 0,
    buyerRate: 0,
    merchantSubsidyRate: 0,
    effectiveLossRate: 0,
    note: "链上直收 0% 损耗",
  },
};

export function createDefaultFinanceChannelFeeConfig(): FinanceChannelFeeConfig {
  return {
    version: 2,
    updatedAt: WECHAT_RATE_45_EFFECTIVE_AT,
    updatedBy: null,
    note: "默认费率：支付宝总损耗4%(客3%/我1%)，支付宝开票客8%/我1%，微信总损耗5.5%(德云付通道4.5%+提现1%，客4.5%/我1%)，USDT 0%",
    channels: structuredClone(DEFAULT_FINANCE_CHANNEL_RULES),
    history: [],
  };
}

export function normalizeFinanceChannelCode(raw: string | null | undefined): FinanceChannelCode | null {
  const code = String(raw ?? "").trim().toLowerCase();
  if (code === "wechat_pay" || code === "wechat") return "wechat";
  if (code === "alipay") return "alipay";
  if (code === "alipay_invoice") return "alipay_invoice";
  if (code === "usdt_trc20" || code === "trc20") return "usdt_trc20";
  if (code === "usdt_bep20" || code === "bep20") return "usdt_bep20";
  return null;
}

function clampRate(raw: unknown, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 0.5) return fallback;
  return Number(n.toFixed(6));
}

function clampSignedRate(raw: unknown, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < -0.5 || n > 0.5) return fallback;
  return Number(n.toFixed(6));
}

function roundMoney(value: number): number {
  return Number((Number.isFinite(value) ? value : 0).toFixed(2));
}

export function normalizeFinanceChannelFeeConfig(raw: unknown): FinanceChannelFeeConfig {
  const fallback = createDefaultFinanceChannelFeeConfig();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return fallback;
  }
  const rec = raw as Record<string, unknown>;
  const rawChannels =
    rec.channels && typeof rec.channels === "object" && !Array.isArray(rec.channels)
      ? (rec.channels as Record<string, unknown>)
      : {};

  const channels = {} as Record<FinanceChannelCode, ChannelFeeRule>;
  for (const code of FINANCE_CHANNEL_ORDER) {
    const def = DEFAULT_FINANCE_CHANNEL_RULES[code];
    const item =
      rawChannels[code] && typeof rawChannels[code] === "object" && !Array.isArray(rawChannels[code])
        ? (rawChannels[code] as Record<string, unknown>)
        : {};
    channels[code] = {
      code,
      label: typeof item.label === "string" && item.label.trim() ? item.label.trim().slice(0, 40) : def.label,
      gatewayRate: clampRate(item.gatewayRate, def.gatewayRate),
      invoiceRate: clampRate(item.invoiceRate, def.invoiceRate),
      withdrawalRate: clampRate(item.withdrawalRate, def.withdrawalRate),
      buyerRate: clampRate(item.buyerRate, def.buyerRate),
      merchantSubsidyRate: clampRate(item.merchantSubsidyRate, def.merchantSubsidyRate),
      effectiveLossRate: clampSignedRate(item.effectiveLossRate, def.effectiveLossRate),
      note: typeof item.note === "string" ? item.note.trim().slice(0, 160) : def.note,
    };
  }

  const version = Number.isSafeInteger(Number(rec.version)) && Number(rec.version) >= 1 ? Number(rec.version) : 1;
  const history = Array.isArray(rec.history)
    ? (rec.history as FinanceChannelFeeHistoryEntry[]).slice(0, 30)
    : [];

  return {
    version,
    updatedAt: typeof rec.updatedAt === "string" && rec.updatedAt.trim() ? rec.updatedAt.trim() : fallback.updatedAt,
    updatedBy: typeof rec.updatedBy === "string" ? rec.updatedBy : null,
    note: typeof rec.note === "string" ? rec.note.trim().slice(0, 240) : fallback.note,
    channels,
    history,
  };
}

export function buildLockedChannelFeeSnapshot(input: {
  channelCode: string | null | undefined;
  feeBaseAmount: number;
  config: FinanceChannelFeeConfig;
  source: LockedChannelFeeSnapshot["source"];
  lockedAt?: string;
}): LockedChannelFeeSnapshot | null {
  const normalized = normalizeFinanceChannelCode(input.channelCode);
  if (!normalized) return null;
  const rule = input.config.channels[normalized] ?? DEFAULT_FINANCE_CHANNEL_RULES[normalized];
  const base = Math.max(0, roundMoney(Number(input.feeBaseAmount ?? 0)));
  const lockedFee = roundMoney(base * rule.effectiveLossRate);
  const net = roundMoney(Math.max(0, base - lockedFee));
  const totalLossRate = Number((rule.gatewayRate + rule.invoiceRate + rule.withdrawalRate).toFixed(6));
  return {
    version: input.config.version,
    locked_at: input.lockedAt ?? new Date().toISOString(),
    channel_code: normalized,
    gateway_rate: rule.gatewayRate,
    invoice_rate: rule.invoiceRate,
    withdrawal_rate: rule.withdrawalRate,
    total_loss_rate: totalLossRate,
    buyer_rate: rule.buyerRate,
    merchant_subsidy_rate: rule.merchantSubsidyRate,
    effective_loss_rate: rule.effectiveLossRate,
    fee_base_amount: base,
    locked_fee_amount: lockedFee,
    net_settlement_amount: net,
    source: input.source,
  };
}

export function extractLockedFeeSnapshot(metadata: unknown): LockedChannelFeeSnapshot | null {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  const raw = (metadata as Record<string, unknown>).fee_snapshot;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const snap = raw as Record<string, unknown>;
  const rate = Number(snap.effective_loss_rate);
  const feeAmount = Number(snap.locked_fee_amount);
  const baseAmount = Number(snap.fee_base_amount);
  if (!Number.isFinite(rate) || rate < -0.5 || rate > 0.5 || !Number.isFinite(feeAmount)) {
    return null;
  }
  const gatewayRate = Number.isFinite(Number(snap.gateway_rate)) ? Number(snap.gateway_rate) : 0;
  const invoiceRate = Number.isFinite(Number(snap.invoice_rate)) ? Number(snap.invoice_rate) : 0;
  const withdrawalRate = Number.isFinite(Number(snap.withdrawal_rate)) ? Number(snap.withdrawal_rate) : 0;
  return {
    version: Number.isFinite(Number(snap.version)) ? Number(snap.version) : 1,
    locked_at: typeof snap.locked_at === "string" ? snap.locked_at : "",
    channel_code: typeof snap.channel_code === "string" ? snap.channel_code : "",
    gateway_rate: gatewayRate,
    invoice_rate: invoiceRate,
    withdrawal_rate: withdrawalRate,
    total_loss_rate: Number.isFinite(Number(snap.total_loss_rate))
      ? Number(snap.total_loss_rate)
      : Number((gatewayRate + invoiceRate + withdrawalRate).toFixed(6)),
    buyer_rate: Number.isFinite(Number(snap.buyer_rate)) ? Number(snap.buyer_rate) : 0,
    merchant_subsidy_rate: Number.isFinite(Number(snap.merchant_subsidy_rate)) ? Number(snap.merchant_subsidy_rate) : 0,
    effective_loss_rate: rate,
    fee_base_amount: Number.isFinite(baseAmount) ? baseAmount : 0,
    locked_fee_amount: roundMoney(feeAmount),
    net_settlement_amount: Number.isFinite(Number(snap.net_settlement_amount))
      ? roundMoney(Number(snap.net_settlement_amount))
      : roundMoney(Math.max(0, (Number.isFinite(baseAmount) ? baseAmount : 0) - feeAmount)),
    source:
      snap.source === "session_created" || snap.source === "historical_backfill"
        ? snap.source
        : "payment_completed",
  };
}

let cachedConfig: { value: FinanceChannelFeeConfig; expiresAt: number } | null = null;
const CACHE_TTL_MS = 30_000;

export function invalidateFinanceChannelFeeConfigCache() {
  cachedConfig = null;
}

export async function loadFinanceChannelFeeConfig(
  supabase: SupabaseClient,
  options?: { forceRefresh?: boolean }
): Promise<FinanceChannelFeeConfig> {
  if (!options?.forceRefresh && cachedConfig && cachedConfig.expiresAt > Date.now()) {
    return cachedConfig.value;
  }
  try {
    const { data, error } = await supabase
      .from("site_settings")
      .select("setting_value")
      .eq("setting_key", FINANCE_CHANNEL_FEE_SETTING_KEY)
      .maybeSingle();
    if (!error && data?.setting_value) {
      const normalized = normalizeFinanceChannelFeeConfig(data.setting_value);
      cachedConfig = { value: normalized, expiresAt: Date.now() + CACHE_TTL_MS };
      return normalized;
    }
  } catch {
    // Fall back safely to defaults when site_settings is unavailable.
  }
  const fallback = createDefaultFinanceChannelFeeConfig();
  cachedConfig = { value: fallback, expiresAt: Date.now() + CACHE_TTL_MS };
  return fallback;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function saveFinanceChannelFeeConfig(
  supabase: SupabaseClient,
  input: {
    channels: Partial<Record<FinanceChannelCode, Partial<ChannelFeeRule>>>;
    note?: string | null;
    updatedBy?: string | null;
    updatedByUserId?: string | null;
  }
): Promise<FinanceChannelFeeConfig> {
  const current = await loadFinanceChannelFeeConfig(supabase, { forceRefresh: true });
  const nowIso = new Date().toISOString();

  const nextChannels = {} as Record<FinanceChannelCode, ChannelFeeRule>;
  for (const code of FINANCE_CHANNEL_ORDER) {
    const prev = current.channels[code] ?? DEFAULT_FINANCE_CHANNEL_RULES[code];
    const patch = input.channels[code] ?? {};
    nextChannels[code] = {
      code,
      label: prev.label,
      gatewayRate: clampRate(patch.gatewayRate ?? prev.gatewayRate, prev.gatewayRate),
      invoiceRate: clampRate(patch.invoiceRate ?? prev.invoiceRate, prev.invoiceRate),
      withdrawalRate: clampRate(patch.withdrawalRate ?? prev.withdrawalRate, prev.withdrawalRate),
      buyerRate: clampRate(patch.buyerRate ?? prev.buyerRate, prev.buyerRate),
      merchantSubsidyRate: clampRate(patch.merchantSubsidyRate ?? prev.merchantSubsidyRate, prev.merchantSubsidyRate),
      effectiveLossRate: clampSignedRate(patch.effectiveLossRate ?? prev.effectiveLossRate, prev.effectiveLossRate),
      note: typeof patch.note === "string" ? patch.note.trim().slice(0, 160) : prev.note,
    };
  }

  const prevHistoryEntry: FinanceChannelFeeHistoryEntry = {
    version: current.version,
    updatedAt: current.updatedAt,
    updatedBy: current.updatedBy ?? null,
    note: current.note ?? null,
    channels: current.channels,
  };

  const nextConfig: FinanceChannelFeeConfig = {
    version: current.version + 1,
    updatedAt: nowIso,
    updatedBy: input.updatedBy ?? null,
    note: typeof input.note === "string" && input.note.trim() ? input.note.trim().slice(0, 240) : current.note ?? null,
    channels: nextChannels,
    history: [prevHistoryEntry, ...current.history].slice(0, 30),
  };

  const validUpdatedByUuid =
    typeof input.updatedByUserId === "string" && UUID_RE.test(input.updatedByUserId)
      ? input.updatedByUserId
      : typeof input.updatedBy === "string" && UUID_RE.test(input.updatedBy)
        ? input.updatedBy
        : null;

  const { error } = await supabase.from("site_settings").upsert(
    {
      setting_key: FINANCE_CHANNEL_FEE_SETTING_KEY,
      setting_value: nextConfig,
      setting_type: "json",
      setting_group: "order",
      is_public: false,
      description: "Active channel fee schedule for new orders/recharges; historical paid sessions keep immutable snapshots",
      ...(validUpdatedByUuid ? { updated_by: validUpdatedByUuid } : {}),
    },
    { onConflict: "setting_key" }
  );

  if (error) {
    throw new Error(`SAVE_FINANCE_FEE_CONFIG_FAILED: ${error.message}`);
  }

  cachedConfig = { value: nextConfig, expiresAt: Date.now() + CACHE_TTL_MS };
  return nextConfig;
}

/**
 * Locks the currently effective fee schedule onto payment_sessions.metadata.fee_snapshot.
 * Strictly write-once: if a session already has a locked fee_snapshot, it is NEVER overwritten.
 */
export async function lockPaymentSessionFeeSnapshot(
  supabase: SupabaseClient,
  sessionId: string,
  source: LockedChannelFeeSnapshot["source"] = "payment_completed"
): Promise<LockedChannelFeeSnapshot | null> {
  if (!sessionId || typeof supabase?.from !== "function") return null;

  const { data: session, error } = await supabase
    .from("payment_sessions")
    .select("id,channel_code,requested_amount,payable_amount,paid_at,metadata")
    .eq("id", sessionId)
    .maybeSingle();

  if (error || !session) return null;

  const existingSnapshot = extractLockedFeeSnapshot(session.metadata);
  if (existingSnapshot) {
    return existingSnapshot;
  }

  const config = await loadFinanceChannelFeeConfig(supabase);
  const feeBaseAmount = Number(session.requested_amount ?? session.payable_amount ?? 0);
  const snapshot = buildLockedChannelFeeSnapshot({
    channelCode: session.channel_code,
    feeBaseAmount,
    config,
    source,
    lockedAt: typeof session.paid_at === "string" && session.paid_at ? session.paid_at : new Date().toISOString(),
  });
  if (!snapshot) return null;

  const currentMeta =
    session.metadata && typeof session.metadata === "object" && !Array.isArray(session.metadata)
      ? (session.metadata as Record<string, unknown>)
      : {};

  await supabase
    .from("payment_sessions")
    .update({
      metadata: {
        ...currentMeta,
        fee_snapshot: snapshot,
      },
    })
    .eq("id", sessionId);

  return snapshot;
}
