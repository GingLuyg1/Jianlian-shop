import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Order detail drawer header stacks cleanly on mobile without squeezing title vertically", () => {
  const src = read("app/account/orders/page.tsx");
  assert.match(src, /flex min-w-0 max-w-full shrink-0 flex-col gap-2\.5 overflow-hidden border-b px-4 py-3\.5 sm:flex-row/);
  assert.match(src, /<DialogPrimitive\.Title className="whitespace-nowrap text-base font-semibold text-slate-950 sm:text-lg">订单详情<\/DialogPrimitive\.Title>/);
  assert.match(src, /flex flex-wrap items-center justify-end gap-1\.5 sm:flex-nowrap sm:whitespace-nowrap/);
});

test("GiftCardDeliveryView stacks redeem code and copy button on mobile and prevents badge wrapping", () => {
  const src = read("components/orders/GiftCardDeliveryView.tsx");
  assert.match(src, /whitespace-nowrap[^>]*>第 \{card\.index\} \/ \{cards\.length\} 张/);
  assert.match(src, /flex flex-col gap-2\.5 rounded-xl border border-\[#ebd8c7\]\/80 bg-white px-3 py-2\.5 shadow-2xs sm:flex-row/);
  assert.match(src, /h-9 w-full shrink-0 rounded-lg[\s\S]{0,160}sm:h-7 sm:w-auto/);
  assert.match(src, /whitespace-nowrap[^>]*>\s*复制 PIN/);
});

test("Account refunds page provides dedicated mobile card layout alongside desktop table", () => {
  const src = read("app/account/refunds/page.tsx");
  assert.match(src, /<div className="divide-y divide-orange-100\/70 md:hidden">/);
  assert.match(src, /<div className="hidden overflow-x-auto md:block">/);
});

test("ApiOtpWorkspaceClient quick quantity grid expands to 3 columns on mobile", () => {
  const src = read("components/api-otp/ApiOtpWorkspaceClient.tsx");
  assert.doesNotMatch(src, /className="grid grid-cols-6 gap-1\.5"/);
  assert.match(src, /grid grid-cols-3 gap-1\.5 sm:grid-cols-6/);
});

test("Admin dashboard summary aligns reconciliationFailed count with isReconciliationTrulyActionable", () => {
  const src = read("app/api/admin/dashboard/summary/route.ts");
  assert.match(src, /import \{ isReconciliationTrulyActionable \} from "@\/lib\/payments\/reconciliation-live-display";/);
  assert.match(src, /async function countTrulyActionableReconciliations/);
  assert.match(src, /rpcPayload\.todos\.reconciliationFailed = actionableCount;/);
});
