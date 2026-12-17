import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("ToolGlassModalShell uses valid LiquidGlassCheckoutModal classes (backdrop & shell, not undefined overlay/modal)", () => {
  const css = read("components/checkout/LiquidGlassCheckoutModal.module.css");
  const shell = read("components/tools/ToolGlassModalShell.tsx");

  assert.match(css, /\.backdrop\s*\{/);
  assert.match(css, /\.shell\s*\{/);
  assert.match(shell, /styles\.backdrop/);
  assert.match(shell, /styles\.shell/);
  assert.doesNotMatch(shell, /styles\.overlay/);
  assert.doesNotMatch(shell, /styles\.modal/);
  assert.match(shell, /createPortal\(/);
  assert.match(shell, /styles\.shareActionBtn/);
});

test("Tools page registers all 8 active local tools including AI Key Checker and USDT Chain Validator", () => {
  const src = read("app/tools/page.tsx");
  const expectedToolIds = [
    "2fa",
    "address",
    "esim-lpa",
    "account-formatter",
    "gmail-alias",
    "ip-check",
    "ai-key-check",
    "usdt-check",
  ];
  for (const id of expectedToolIds) {
    assert.match(src, new RegExp(`id:\\s*"${id}"`), `Missing tool card ${id}`);
  }
  assert.match(src, /<AiKeyCheckToolModal/);
  assert.match(src, /<UsdtChainCheckToolModal/);
  assert.doesNotMatch(src, /PasswordGeneratorToolModal|FxFeeCalculatorToolModal|TokenCodecToolModal/);
});

test("Obsolete static preview demo HTML files are removed from public/preview", () => {
  assert.equal(fs.existsSync(path.join(ROOT, "public/preview/usdt-payment-demo.html")), false);
  assert.equal(fs.existsSync(path.join(ROOT, "public/preview/all-products-demo.html")), false);
});

test("Admin users API deduplicates same-email guest + registered accounts keeping earliest createdAt and upgraded role", () => {
  const dedupSrc = read("lib/admin/user-dedup.ts");
  const routeSrc = read("app/api/admin/users/route.ts");

  assert.match(dedupSrc, /export function mergeSameEmailUsers/);
  assert.match(dedupSrc, /pickEarliestIso/);
  assert.match(dedupSrc, /getRolePriority/);
  assert.match(dedupSrc, /mergedGuestIds/);

  assert.match(routeSrc, /loadPagedProfiles/);
  assert.match(routeSrc, /resolveGuestContacts/);
  assert.match(routeSrc, /attachUserSpendMetrics/);
});

test("Mobile layout removes stale --mobile-zoom division leftover after switching Pro Max scale to root rem", () => {
  const files = [
    "app/globals.css",
    "components/layout/PublicLayout.tsx",
    "app/checkout/page.tsx",
    "hooks/checkout/useCheckoutState.ts",
    "components/checkout/CheckoutPurchasePanel.tsx",
    "components/checkout/CheckoutMobileDrawer.tsx",
    "app/products/[id]/page.tsx",
    "components/checkout/LiquidGlassCheckoutModal.module.css",
  ];
  for (const rel of files) {
    assert.doesNotMatch(read(rel), /--mobile-zoom/, `Stale --mobile-zoom found in ${rel}`);
  }
});
