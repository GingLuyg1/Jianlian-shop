import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Batch 4: AnimatedCharacters uses rAF damping, cached rects, single active bubble & typo fix", () => {
  const chars = read("components/auth/AnimatedCharacters.tsx");
  assert.match(chars, /mouseRafRef/);
  assert.match(chars, /charRectsRef/);
  assert.match(chars, /lastBubbleTextRef/);
  assert.match(chars, /prefers-reduced-motion: reduce/);
  assert.doesNotMatch(chars, /再拔我我就要叫保安了/);
  assert.match(chars, /再拔我就要叫保安了/);

  const authScreen = read("components/auth/AuthScreen.tsx");
  assert.doesNotMatch(authScreen, /backdrop-blur-2xl/);
  assert.doesNotMatch(authScreen, /blur-3xl/);
  assert.doesNotMatch(authScreen, /translate-x-\[calc\(100%\+8px\)\]/);
  assert.match(authScreen, /translate-x-full/);
  assert.doesNotMatch(authScreen, /setIsEmailFocused/);
  assert.doesNotMatch(authScreen, /setIsPasswordFocused/);
});

test("Batch 4: tailwind 250/350 durations, tactile Button press, Apple dialog/sheet curves", () => {
  const tw = read("tailwind.config.ts");
  assert.match(tw, /transitionDuration:/);
  assert.match(tw, /250:\s*'250ms'/);
  assert.match(tw, /350:\s*'350ms'/);

  const btn = read("components/ui/button.tsx");
  assert.doesNotMatch(btn, /active:scale-\[1\.035\]/);
  assert.match(btn, /active:scale-\[0\.975\]/);
  assert.doesNotMatch(btn, /transition-all/);

  const dialog = read("components/ui/dialog.tsx");
  assert.match(dialog, /data-\[state=open\]:duration-\[240ms\]/);
  assert.match(dialog, /data-\[state=closed\]:duration-\[150ms\]/);
  assert.match(dialog, /motion-reduce:animate-none/);

  const sheet = read("components/ui/sheet.tsx");
  assert.doesNotMatch(sheet, /data-\[state=open\]:duration-500/);
  assert.match(sheet, /data-\[state=open\]:duration-\[300ms\]/);
  assert.match(sheet, /motion-reduce:animate-none/);
});

test("Batch 4: orders zero-flicker scope slider, backdrop-blur-2xl reduction, and shell perf", () => {
  const ordersPage = read("app/account/orders/page.tsx");
  assert.match(ordersPage, /useSlidingIndicator/);
  assert.match(ordersPage, /hasLoadedMemberOnce/);

  const checkoutCss = read("components/checkout/LiquidGlassCheckoutModal.module.css");
  assert.match(checkoutCss, /data-perf-tier="lite"/);

  const fadePanel = read("components/layout/StorefrontScrollFadePanel.tsx");
  assert.doesNotMatch(fadePanel, /attributeFilter:\s*\["style",\s*"class"\]/);
  assert.match(fadePanel, /requestAnimationFrame/);

  const providers = read("components/layout/StorefrontGlobalProviders.tsx");
  assert.match(providers, /isAuthFullScreenRoute/);

  const topbar = read("components/layout/PublicTopInfoBar.tsx");
  assert.match(topbar, /matchMedia/);

  const globals = read("app/globals.css");
  assert.match(globals, /\.animate-ping,/);
});
