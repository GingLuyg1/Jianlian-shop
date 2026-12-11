import assert from "node:assert/strict";
import test from "node:test";
import { formatBitrefillRedemptionContent } from "../../lib/providers/bitrefill/live-client.mjs";

const googlePlay = { id: "google-play-japan", name: "Google Play Japan", value: 500, currency: "JPY" };
const providerLink = "https://www.bitrefill.com/redeem/synthetic";

test("Google Play delivers the code and denomination without upstream links or extra fields", () => {
  const content = formatBitrefillRedemptionContent([{
    product: googlePlay,
    redemption_info: {
      code: "TEST-JAPAN-500",
      link: providerLink,
      extra_fields: { "Receipt": providerLink, "Purchase cost": "SYNTHETIC COST" },
    },
  }]);
  assert.match(content, /500 JPY/);
  assert.match(content, /TEST-JAPAN-500/);
  assert.doesNotMatch(content, /bitrefill|SYNTHETIC COST/i);
});

test("a Google Play batch cannot be delivered with a missing code", () => {
  const first = { product: googlePlay, redemption_info: { pin: "TEST-JAPAN-500" } };
  assert.match(formatBitrefillRedemptionContent([first]), /TEST-JAPAN-500/);
  for (const redemption_info of [null, { link: providerLink }, { code: providerLink }]) {
    assert.equal(formatBitrefillRedemptionContent([first, { product: googlePlay, redemption_info }]), "");
  }
});

test("products that require a link retain their existing delivery content", () => {
  const content = formatBitrefillRedemptionContent([{
    product: { name: "Synthetic eSIM" },
    redemption_info: { link: "https://example.com/activate" },
  }]);
  assert.match(content, /https:\/\/example\.com\/activate/);
});
