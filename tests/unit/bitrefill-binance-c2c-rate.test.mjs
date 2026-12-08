import assert from "node:assert/strict";
import test from "node:test";

import {
  ceilRateToTenth,
  extractMedianMerchantPrice,
  fetchBinanceC2cUsdtCnyBuyRate,
} from "../../lib/providers/bitrefill/binance-c2c-rate.mjs";

test("ceilRateToTenth always rounds up to the next 0.1 step without float drift", () => {
  assert.equal(ceilRateToTenth(6.66), 6.7);
  assert.equal(ceilRateToTenth(6.7), 6.7);
  assert.equal(ceilRateToTenth(6.701), 6.8);
  assert.equal(ceilRateToTenth(6.71), 6.8);
  assert.equal(ceilRateToTenth(6.72), 6.8);
  assert.equal(ceilRateToTenth(6.8), 6.8);
  assert.equal(ceilRateToTenth(6.81), 6.9);
  assert.equal(ceilRateToTenth(0), null);
  assert.equal(ceilRateToTenth(-1), null);
  assert.equal(ceilRateToTenth(Number.NaN), null);
});

test("extractMedianMerchantPrice filters outliers and computes median cleanly", () => {
  assert.equal(extractMedianMerchantPrice([1.2, 6.71, 6.71, 6.72, 6.72, 6.72, 99.9]), 6.72);
  assert.equal(extractMedianMerchantPrice([6.65, 6.66, 6.66, 6.67]), 6.66);
  assert.equal(extractMedianMerchantPrice([]), null);
});

test("fetchBinanceC2cUsdtCnyBuyRate parses Binance C2C payload and applies ceil-to-tenth rule", async () => {
  const mockFetch = async () => ({
    ok: true,
    status: 200,
    async json() {
      return {
        data: [
          { adv: { price: "6.71" } },
          { adv: { price: "6.71" } },
          { adv: { price: "6.72" } },
          { adv: { price: "6.72" } },
          { adv: { price: "6.72" } },
        ],
      };
    },
  });

  const result = await fetchBinanceC2cUsdtCnyBuyRate({ fetchImpl: mockFetch });
  assert.equal(result.rawMedian, 6.72);
  assert.equal(result.roundedRate, 6.8);
  assert.equal(result.source, "binance_c2c:raw=6.72->ceil=6.8");
});
