import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const readRepoFile = (relPath) => fs.readFileSync(path.join(root, relPath), "utf8");

test("TempPhoneWorkspaceClient uses only valid Tailwind v3 opacity scales and opaque inbox drawer", () => {
  const src = readRepoFile("components/temp-phone/TempPhoneWorkspaceClient.tsx");
  const validOpacities = new Set([
    0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100,
  ]);
  const invalid = [];
  const lines = src.split(/\r?\n/);
  lines.forEach((line, idx) => {
    for (const m of line.matchAll(/\b(?:bg|border|text|from|to|via|ring|shadow)-[^\s"'`]+\/(\d{1,3})\b/g)) {
      const n = Number(m[1]);
      if (!validOpacities.has(n)) {
        invalid.push(`${idx + 1}: ${m[0]}`);
      }
    }
  });
  assert.deepEqual(invalid, [], `Invalid Tailwind v3 opacity modifiers found:\n${invalid.join("\n")}`);
  assert.doesNotMatch(src, /bg-\[#fffaf4\]\/84/);
  assert.doesNotMatch(src, /bg-stone-950\/42/);
  assert.match(src, /data-testid="global-sms-inbox-drawer"[\s\S]{0,200}z-\[70\]/);
  assert.match(src, /bg-\[#fffaf4\]\/95/);
});

test("temp-phone checkout API re-reads final order state after balance payment and reports auto_refunded cleanly", () => {
  const src = readRepoFile("app/api/temp-phone/checkout/route.ts");
  assert.match(src, /from\("orders"\)\s*\.select\("status,payment_status,fulfillment_status,refund_status,refunded_amount"\)/);
  assert.match(src, /auto_refunded:\s*autoRefunded/);
  assert.match(src, /fulfillment_status:\s*finalFulfillmentStatus\s*\|\|\s*undefined/);
  assert.match(src, /refunded_amount:\s*normalizedRefundedAmount/);
  assert.match(src, /已自动全额退回您的站内余额，请更换其他国家或运营商重试/);
  assert.doesNotMatch(src, /已自动全额退回您的站内余额.*(?:5sim|fivesim)/i);
});

test("TempPhoneWorkspaceClient shows error toast and refreshes catalog instead of opening empty drawer on auto-refund/failure", () => {
  const src = readRepoFile("components/temp-phone/TempPhoneWorkspaceClient.tsx");
  assert.match(src, /payload\?\.order\?\.auto_refunded/);
  assert.match(src, /payload\?\.order\?\.fulfillment_status === "delivery_failed"/);
  assert.match(src, /toast\.error\(\s*payload\?\.order\?\.delivery_error/);
  assert.match(src, /void loadCatalog\(selectedOffer\.product(?:,\s*\{\s*force:\s*true\s*\})?\);\s*return;/);
});
