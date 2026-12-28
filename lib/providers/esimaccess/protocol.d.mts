export const ESIMACCESS_SUPPLIER_CODE: "esimaccess";
export const ESIMACCESS_DEFAULT_BASE_URL: string;
export const ESIMACCESS_DEFAULT_FX_RATE: number;
export const ESIMACCESS_DEFAULT_MARKUP_MULTIPLIER: number;
export const ESIMACCESS_DEFAULT_MAX_ORDER_QUANTITY: number;
export const ESIMACCESS_DEFAULT_DAILY_LIMIT_USD: number;
export const ESIMACCESS_DEFAULT_LOW_BALANCE_USD: number;

export type NormalizedEsimaccessPackage = {
  packageCode: string;
  slug: string | null;
  name: string;
  priceRaw: number | null;
  priceUsd: string | null;
  retailPriceUsd: string | null;
  costCny: string | null;
  suggestedRetailCny: string | null;
  fxRate: number;
  markupMultiplier: number;
  volumeBytes: number | null;
  dataGb: number | null;
  dataLabel: string;
  duration: number | null;
  durationUnit: string;
  locationCode: string;
  location: string;
  speed: string | null;
  ipExport: string | null;
  description: string | null;
  isChinaRoaming: boolean;
  ipExitRisk: "none" | "low" | "unknown" | "high";
  ipExitHint: string;
};

export type EsimaccessExtractedDelivery =
  | {
      ok: true;
      lpa: string;
      smdpAddress: string;
      activationCode: string;
      iccid: string | null;
      expirationDate: string | null;
      block: string;
    }
  | { ok: false; errorCode: string };

export type EsimaccessDeliveryBatchResult =
  | {
      ok: true;
      status: "ready";
      errorCode: null;
      blocks: Array<Extract<EsimaccessExtractedDelivery, { ok: true }>>;
      content: string;
    }
  | {
      ok: false;
      status: "pending" | "invalid";
      errorCode: string;
      blocks: [];
      content: null;
    };

export function buildEsimaccessSignatureString(input: {
  timestamp: string;
  requestId: string;
  accessCode: string;
  rawBody: string;
}): string;

export function computeEsimaccessSignature(input: {
  timestamp: string;
  requestId: string;
  accessCode: string;
  secretKey: string;
  rawBody: string;
}): string;

export function buildEsimaccessAuthHeaders(input: {
  accessCode: string;
  secretKey?: string;
  rawBody?: string;
  timestamp?: string;
  requestId?: string;
  authMode?: "key_pair" | "access_code";
}): Record<string, string>;

export function timingSafeHexEqual(provided: string, expected: string): boolean;

export function verifyEsimaccessWebhookSignature(input: {
  providedSignature: string | null | undefined;
  timestamp?: string | null;
  requestId?: string | null;
  accessCode?: string | null;
  secretKey: string | null | undefined;
  rawBody: string;
}): boolean;

export function esimaccessRawAmountToUsdString(rawAmount: unknown): string | null;
export function usdToEsimaccessRawAmount(usdValue: unknown): number | null;
export function buildEsimaccessRequestId(orderId: string, orderItemId: string): string;
export function isValidEsimaccessPackageCode(value: unknown): boolean;
export function parsePositiveNumber(value: unknown, fallback?: number | null): number | null;

export function parseEsimaccessFxRate(env?: Record<string, string | undefined>): number;
export function parseEsimaccessMaxOrderQuantity(env?: Record<string, string | undefined>): number;
export function parseEsimaccessDailyLimitUsd(env?: Record<string, string | undefined>): number;
export function parseEsimaccessLowBalanceThresholdUsd(env?: Record<string, string | undefined>): number;

export function calculateSuggestedCnyPrice(input: {
  costUsd: number | string;
  fxRate?: number;
  markupMultiplier?: number;
}): { costCny: string; suggestedRetailCny: string; markupMultiplier: number } | null;

export function getBeijingDayStartIso(nowMs?: number): string;
export function bytesToDataLabel(volumeBytes: unknown): { dataGb: number | null; dataLabel: string };
export function detectChinaRoamingIpHint(input: {
  locationCode?: string | null;
  name?: string | null;
  description?: string | null;
  ipExport?: string | null;
}): { isChinaRoaming: boolean; ipExitRisk: "none" | "low" | "unknown" | "high"; ipExitHint: string };

export function normalizeEsimaccessPackage(
  rawPkg: Record<string, unknown>,
  options?: { fxRate?: number; markupMultiplier?: number },
): NormalizedEsimaccessPackage;

export function extractEsimaccessWhiteLabelDelivery(
  profile: Record<string, unknown>,
): EsimaccessExtractedDelivery;

export function formatEsimaccessDeliveryBlocks(
  profiles: Array<Record<string, unknown>>,
  expectedCount?: number,
): EsimaccessDeliveryBatchResult;

export function evaluateEsimaccessProfitGuard(input: {
  effectivePaidUnitCny: number | string;
  liveCostUsd: number | string | null;
  fxRate?: number;
  maxUnitCostUsd?: number | string | null;
}):
  | { allowed: true; code: null; costUsd: number; costCny: number; effectivePaidUnitCny: number }
  | { allowed: false; code: string; reason: string };

export function evaluateEsimaccessDailySpendCap(input: {
  spentUsdToday: number | string;
  proposedCostUsd: number | string;
  dailyLimitUsd?: number;
}):
  | {
      allowed: true;
      code: null;
      spentUsdToday: number;
      proposedCostUsd: number;
      dailyLimitUsd: number;
      remainingUsdToday: number;
    }
  | {
      allowed: false;
      code: string;
      reason: string;
      spentUsdToday?: number;
      proposedCostUsd?: number;
      dailyLimitUsd?: number;
    };

export function isEsimaccessProfileCancelable(
  profile: Record<string, unknown>,
): { cancelable: boolean; reason: string };

export function inferCountryCodeFromEsimItem(item: {
  countryCode?: string | null;
  slug?: string | null;
  productName?: string | null;
  skuTitle?: string | null;
}): string | null;

export function compareBitrefillAndEsimaccessCatalog(
  bitrefillItems: Array<{
    productId: string;
    skuId?: string | null;
    slug?: string | null;
    productName: string;
    skuTitle?: string | null;
    countryCode?: string | null;
    dataGb?: number | null;
    durationDays?: number | null;
    costUsd?: number | string | null;
    retailCny?: number | string | null;
  }>,
  esimaccessPackages: NormalizedEsimaccessPackage[],
  options?: { fxRate?: number },
): Array<{
  productId: string;
  skuId: string | null;
  slug: string | null;
  productName: string;
  skuTitle: string | null;
  countryCode: string | null;
  dataGb: number | null;
  durationDays: number | null;
  retailCny: string | null;
  bitrefillCostUsd: string | null;
  bitrefillCostCny: string | null;
  esimaccessMatch: {
    packageCode: string;
    name: string;
    dataLabel: string;
    duration: number | null;
    priceUsd: string | null;
    costCny: string | null;
    suggestedRetailCny: string | null;
    ipExitRisk: "none" | "low" | "unknown" | "high";
    ipExitHint: string;
  } | null;
  savingUsd: number | null;
  savingPct: number | null;
  recommendation: "SWITCH_TO_ESIMACCESS" | "KEEP_BITREFILL" | "NO_MATCH";
}>;
