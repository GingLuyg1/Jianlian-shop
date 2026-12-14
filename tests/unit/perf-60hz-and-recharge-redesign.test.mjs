import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("perf-tier engine downgrades low-core, low-memory, reduced-motion, and saveData devices to lite", async () => {
  const mod = await import("../../lib/motion/perf-tier.ts");
  assert.equal(mod.evaluateHardwarePerfTier({ hardwareConcurrency: 2, deviceMemory: 8 }), "lite");
  assert.equal(mod.evaluateHardwarePerfTier({ hardwareConcurrency: 4, deviceMemory: 8 }), "lite");
  assert.equal(mod.evaluateHardwarePerfTier({ hardwareConcurrency: 8, deviceMemory: 4 }), "lite");
  assert.equal(mod.evaluateHardwarePerfTier({ hardwareConcurrency: 12, deviceMemory: 16, reducedMotion: true }), "lite");
  assert.equal(mod.evaluateHardwarePerfTier({ hardwareConcurrency: 12, deviceMemory: 16, saveData: true }), "lite");
  assert.equal(mod.evaluateHardwarePerfTier({ hardwareConcurrency: 8, deviceMemory: 16 }), "full");
});

test("site-wide 60Hz guards: background tab pause, offscreen IntersectionObserver pause, lite CSS fallbacks, and passive listeners", () => {
  const providers = read("components/layout/StorefrontGlobalProviders.tsx");
  const globals = read("app/globals.css");
  const home = read("components/home/FlagshipHomeExperience.tsx");
  const homeCss = read("components/home/FlagshipHomeExperience.module.css");
  const sidebarList = read("components/layout/SidebarSlidingList.tsx");
  const tilt = read("hooks/use-payment-card-tilt.ts");
  const chatMenu = read("components/support/ChatMessageContextMenu.tsx");
  const poster = read("components/promotion/PromotionPosterCarousel.tsx");
  const chars = read("components/auth/AnimatedCharacters.tsx");

  assert.match(providers, /installStorefrontPerfTierGuard\(\)/);
  assert.match(globals, /html\[data-page-hidden="true"\]/);
  assert.match(globals, /\[data-offscreen="true"\]/);
  assert.match(globals, /html\[data-perf-tier="lite"\]/);
  assert.match(home, /IntersectionObserver/);
  assert.match(home, /el\.dataset\.offscreen\s*=\s*"true"/);
  assert.match(homeCss, /:global\(html\[data-perf-tier="lite"\]\)/);
  assert.match(tilt, /dataset\.perfTier\s*===\s*"lite"/);
  assert.match(sidebarList, /requestAnimationFrame/);
  assert.match(sidebarList, /addEventListener\("scroll",\s*scheduleUpdate,\s*\{\s*passive:\s*true,\s*capture:\s*true\s*\}\)/);
  assert.match(chatMenu, /addEventListener\("scroll",\s*handleScroll,\s*\{\s*passive:\s*true,\s*capture:\s*true\s*\}\)/);
  assert.match(poster, /addEventListener\("scroll",\s*handleScroll,\s*\{\s*passive:\s*true,\s*capture:\s*true\s*\}\)/);
  assert.match(chars, /addEventListener\("pointermove",\s*onPointerMoveGlobal,\s*\{\s*passive:\s*true\s*\}\)/);
});

test("account recharge merges USDT into one card with warm ceramic header and top-notice / bottom-amount layout", () => {
  const recharge = read("components/account/AccountRechargeContent.tsx");
  assert.match(recharge, /MERGED_CHANNEL_GROUPS/);
  assert.match(recharge, /data-usdt-merged/);
  assert.match(recharge, /data-testid="recharge-usdt-network-bar"/);
  assert.match(recharge, /data-usdt-network=/);
  assert.match(recharge, /headerGlass/);
  assert.doesNotMatch(recharge, /USDT 合并通道 · 免手续费/);
  assert.doesNotMatch(recharge, /recharge-layout-switcher/);
  const idxNotice = recharge.indexOf("{compactNoticeNode}");
  const idxChannel = recharge.indexOf("{channelPickerNode}");
  const idxAmount = recharge.indexOf("{amountAndNoteNode}");
  assert.ok(idxNotice > 0 && idxNotice < idxChannel && idxChannel < idxAmount, "notice must sit above channel picker, with amount/summary anchored at bottom");
});

test("order center adopts unified warm ceramic glass header, dual-column guest console, filter pills, and lite-tier perf guard", () => {
  const ordersPage = read("app/account/orders/page.tsx");
  const ordersCss = read("components/account/orders/OrdersGlass.module.css");

  assert.match(ordersPage, /styles\.headerGlass/);
  assert.match(ordersPage, /styles\.panelGlass/);
  assert.match(ordersPage, /styles\.modeTabs/);
  assert.match(ordersPage, /styles\.slideTrack/);
  assert.match(ordersPage, /data-testid="guest-orders-guide-panel"/);
  assert.match(ordersPage, /data-testid="order-list-card"/);
  assert.match(ordersPage, /orders-status-filter-/);
  assert.match(ordersPage, /member-orders-live-search/);
  assert.match(ordersPage, /已解锁数字交付内容/);
  assert.doesNotMatch(ordersPage, /blur-\[1px\]/);

  assert.match(ordersCss, /\.headerGlass\s*\{/);
  assert.match(ordersCss, /\.modeIndicator\s*\{/);
  assert.match(ordersCss, /html\[data-perf-tier="lite"\]\)\s*\.overlay/);
});
