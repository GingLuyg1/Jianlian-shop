import test from "node:test";
import assert from "node:assert/strict";

import { formatBitrefillRedemptionContent } from "../../lib/providers/bitrefill/live-client.mjs";

test("[BITREFILL-SANITIZE] extracts pure code and pin while stripping upstream links and brand text", () => {
  const formatted = formatBitrefillRedemptionContent([
    {
      product: { name: "Google Play Colombia", value: "20000", currency: "COP" },
      redemption_info: {
        code: "GPCO-AAAA-BBBB-1111",
        link: "https://www.bitrefill.com/redeem/secret-upstream-token-1",
        extra_fields: {
          instructions: "Redeem via Bitrefill portal https://bitrefill.com/help",
        },
      },
    },
    {
      product: { name: "Apple Gift Card US", value: "100", currency: "USD" },
      redemption_info: {
        code: "X8Q2-M9K7-PL4N-6VR3",
        pin: "8492",
        link: "https://bitrefill.com/redeem/secret-upstream-token-2",
      },
    },
  ]);

  assert.equal(formatted, "GPCO-AAAA-BBBB-1111\nX8Q2-M9K7-PL4N-6VR3 | PIN: 8492");
  assert.doesNotMatch(formatted, /bitrefill/i);
  assert.doesNotMatch(formatted, /https?:\/\//i);
});

test("[BITREFILL-SANITIZE] drops entries whose code field only contains an upstream link", () => {
  const formatted = formatBitrefillRedemptionContent([
    {
      redemption_info: {
        code: "https://www.bitrefill.com/redeem/only-link",
        link: "https://www.bitrefill.com/redeem/only-link",
      },
    },
  ]);

  assert.equal(formatted, "");
});
