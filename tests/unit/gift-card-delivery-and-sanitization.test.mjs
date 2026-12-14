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

test("[GIFT-CARD-MULTICARD] preserves multi-card blocks through sanitization and parses every card with face value", async () => {
  const { sanitizeCustomerDeliveryText } = await import("../../lib/orders/sanitize-customer-delivery.ts");
  const { parseGiftCardDeliveries } = await import("../../lib/orders/gift-card-delivery.ts");

  const rawMultiCard = [
    "【第 1 张】",
    "商品: Google Play Japan(500 JPY)",
    "兑换码 / 卡密: CODE-ONE-1111-AAAA",
    "",
    "【第 2 张】",
    "商品: Google Play Japan(500 JPY)",
    "兑换码 / 卡密: CODE-TWO-2222-BBBB",
  ].join("\n");

  const sanitized = sanitizeCustomerDeliveryText(rawMultiCard);
  assert.ok(sanitized?.includes("\n\n"), "sanitization must preserve blank line between card blocks");

  const cards = parseGiftCardDeliveries(
    [
      {
        id: "del-1",
        product_name: "Google Play 礼品卡（日本区）",
        content: sanitized,
        delivery_note: "已配发 2 张 500 JPY",
      },
    ],
    "Google Play 礼品卡（日本区）"
  );
  assert.equal(cards.length, 2);
  assert.equal(cards[0].code, "CODE-ONE-1111-AAAA");
  assert.equal(cards[0].faceValueLabel, "500.00");
  assert.equal(cards[0].currencyLabel, "JPY");
  assert.equal(cards[1].code, "CODE-TWO-2222-BBBB");
  assert.equal(cards[1].faceValueLabel, "500.00");
  assert.equal(cards[1].currencyLabel, "JPY");

  // Also verify single-newline legacy content without blank lines never drops the second card
  const flattened = rawMultiCard.replace(/\n\n/g, "\n");
  const cardsFromFlattened = parseGiftCardDeliveries(
    [{ id: "del-2", product_name: "Google Play 礼品卡（日本区）", content: flattened }],
    "Google Play 礼品卡（日本区）"
  );
  assert.equal(cardsFromFlattened.length, 2);
  assert.equal(cardsFromFlattened[0].code, "CODE-ONE-1111-AAAA");
  assert.equal(cardsFromFlattened[1].code, "CODE-TWO-2222-BBBB");
});
