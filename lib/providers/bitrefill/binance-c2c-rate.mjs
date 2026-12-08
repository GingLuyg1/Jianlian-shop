const BINANCE_C2C_SEARCH_URL =
  "https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search";

const MIN_VALID_USDT_CNY_RATE = 5.5;
const MAX_VALID_USDT_CNY_RATE = 9.0;

/**
 * Always round a positive rate UP to 1 decimal place (0.1 step) using integer math
 * to avoid IEEE-754 float drift:
 *   6.66 -> 6.7
 *   6.70 -> 6.7
 *   6.71 -> 6.8
 *   6.72 -> 6.8
 *   6.80 -> 6.8
 *   6.81 -> 6.9
 */
export function ceilRateToTenth(rate) {
  const num = Number(rate);
  if (!Number.isFinite(num) || num <= 0) return null;
  const micro = Math.round(num * 1_000_000);
  return Math.ceil(micro / 100_000) / 10;
}

export function extractMedianMerchantPrice(prices) {
  const valid = (Array.isArray(prices) ? prices : [])
    .map((p) => Number(p))
    .filter(
      (n) =>
        Number.isFinite(n) &&
        n >= MIN_VALID_USDT_CNY_RATE &&
        n <= MAX_VALID_USDT_CNY_RATE
    )
    .sort((a, b) => a - b);

  if (valid.length === 0) return null;
  const mid = Math.floor(valid.length / 2);
  if (valid.length % 2 === 1) return valid[mid];
  return Number(((valid[mid - 1] + valid[mid]) / 2).toFixed(4));
}

export async function fetchBinanceC2cUsdtCnyBuyRate(options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = Number(options.timeoutMs ?? 8000);
  const transAmount = String(options.transAmount ?? "5000");
  const rows = Number(options.rows ?? 10);

  if (typeof fetchImpl !== "function") {
    throw new Error("FETCH_UNAVAILABLE");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(BINANCE_C2C_SEARCH_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0 (compatible; JianlianRateSync/1.0)",
      },
      body: JSON.stringify({
        fiat: "CNY",
        page: 1,
        rows,
        tradeType: "BUY",
        asset: "USDT",
        publisherType: "merchant",
        transAmount,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`BINANCE_C2C_HTTP_${res.status}`);
    }
    const json = await res.json();
    const rawPrices = (Array.isArray(json?.data) ? json.data : []).map(
      (item) => item?.adv?.price
    );
    const rawMedian = extractMedianMerchantPrice(rawPrices);
    if (rawMedian === null) {
      throw new Error("BINANCE_C2C_NO_VALID_PRICES");
    }
    const roundedRate = ceilRateToTenth(rawMedian);
    if (roundedRate === null) {
      throw new Error("BINANCE_C2C_ROUND_FAILED");
    }
    return {
      rawMedian,
      roundedRate,
      sampleCount: rawPrices.length,
      source: `binance_c2c:raw=${rawMedian}->ceil=${roundedRate.toFixed(1)}`,
    };
  } finally {
    clearTimeout(timer);
  }
}
