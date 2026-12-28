export declare const FIVEMAIL_INS_MARKUP_USD: number;
export declare const FIVEMAIL_DEFAULT_MARKUP_USD: number;
export declare const FIVEMAIL_DEFAULT_USDT_CNY_RATE: number;
export declare const FIVEMAIL_ALLOWED_SEPARATORS: readonly ["----", ":", "|", ","];

export type FivemailRetailPriceBreakdown = {
  upstreamPriceUsd: number;
  markupUsd: number;
  sellPriceUsd: number;
  exchangeRate: number;
  sellPriceCny: number;
  isInstagram: boolean;
};

export declare function isInstagramFivemailService(code: string, name?: string): boolean;
export declare function getFivemailMarkupUsd(code: string, name?: string): number;
export declare function computeFivemailRetailPrice(input: {
  upstreamPriceUsd: number;
  serviceCode: string;
  serviceName?: string;
  usdtCnyRate?: number;
}): FivemailRetailPriceBreakdown;
export declare function normalizeFivemailSeparator(raw: unknown): "----" | ":" | "|" | ",";
export declare function extractFivemailSeparatorFromNote(note: unknown): "----" | ":" | "|" | ",";
export declare function buildJianlianOtpProxyUrl(publicToken: string, origin?: string): string;
export declare function formatFivemailDeliveryLine(input: {
  email: string;
  publicToken: string;
  separator?: string;
  origin?: string;
}): string;

export declare function evaluateFivemailProfitGuard(input: {
  upstreamUnitUsd: number | string;
  usdtCnyRate?: number | string;
  effectiveUnitPaidCny: number | string;
}): {
  allowed: boolean;
  code: null | "FIVEMAIL_COST_CHECK_INVALID" | "FIVEMAIL_COST_EXCEEDS_PAID_PRICE";
  upstreamUnitCny: number | null;
  effectiveUnitPaidCny: number | null;
};
