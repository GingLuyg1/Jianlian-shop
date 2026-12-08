export function ceilRateToTenth(rate: number): number | null;

export function extractMedianMerchantPrice(prices: unknown[]): number | null;

export function fetchBinanceC2cUsdtCnyBuyRate(options?: {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  transAmount?: string;
  rows?: number;
}): Promise<{
  rawMedian: number;
  roundedRate: number;
  sampleCount: number;
  source: string;
}>;
