export const BITREFILL_ANOMALY_LABELS: Readonly<Record<string, string>>;

export function formatBitrefillSyncTelegramHtml(input: {
  mode?: "dry_run" | "apply";
  usdCnyRate: number;
  markupPercent: number;
  simMarkupPercent?: number;
  maxPriceDriftPercent: number;
  scannedSkus: number;
  priceAdjustments: Array<{
    productName?: string;
    skuTitle: string;
    previousRetailCny: number;
    nextRetailCny: number;
    liveUsdCost: number;
    driftPercent: number;
  }>;
  stockAdjustments?: Array<{
    productName?: string;
    skuTitle: string;
    previousStatus: string;
    nextStatus: string;
    previousStock: number;
    nextStock: number;
    reason: string;
  }>;
  anomalies?: Array<{
    kind: string;
    productName?: string;
    skuTitle: string;
    currentMaxUnitCostUsd: number | null;
    liveUsdCost: number | null;
    currentRetailCny: number;
    detail?: string;
  }>;
  failedProductIds?: string[];
  dailySpendCap?: {
    dailyLimitUsd: number | null;
    spentTodayUsd: number;
    remainingUsd: number | null;
    limitReached: boolean;
  } | null;
  checkedAt?: string | Date;
}): string;

export function formatBitrefillSingleAnomalyTelegramHtml(input: {
  reason: string;
  usdCnyRate?: number;
  orderId?: string | null;
  anomalies: Array<{
    kind: string;
    productName?: string;
    skuTitle: string;
    currentMaxUnitCostUsd: number | null;
    liveUsdCost: number | null;
    currentRetailCny: number;
    detail?: string;
  }>;
  timestamp?: string | Date;
}): string;
