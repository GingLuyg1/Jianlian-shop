import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  classifyTigeraccItem,
  TIGERACC_CATEGORY_ICON_MAP,
} from "../../scripts/ops/sync-tigeracc-full-catalog.mjs";
import { TG_SUBCATEGORY_MERGE_MAP } from "../../scripts/ops/polish-catalog-and-appleid-finished-20270102.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../..");

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(repoRoot, relPath), "utf8");
}

test("detail-matchers & checkout-navigation isolate TigerAcc/other-services from wrong templates", () => {
  const matchersSrc = readRepoFile("lib/products/detail-matchers.ts");
  const navSrc = readRepoFile("lib/products/checkout-navigation.ts");
  const cardSrc = readRepoFile("components/checkout/CheckoutProductDetailCard.tsx");

  assert.match(matchersSrc, /export function isTigeraccOrAutoAccountProduct/);
  assert.match(matchersSrc, /isPhysicalSimDetailCandidate\(product\)[\s\S]{0,220}"structured-sim"/);
  assert.doesNotMatch(matchersSrc, /\^【google】\|gmail\/i\.test\(name\)/);
  assert.doesNotMatch(matchersSrc, /catSlug === "steam" \|\| slugLower\.startsWith\("steam-"\) \|\| \/steam\/i\.test\(name\)/);

  assert.match(navSrc, /slugLower\.startsWith\("acct-"\)/);
  assert.match(navSrc, /supplierLower === "tigeracc"/);

  assert.match(cardSrc, /isPhysicalSimDetailCandidate\(product\) && hasStructuredSimDetail/);
  assert.match(cardSrc, /!isTigeraccOrAutoAccountProduct\(product\)/);
});

test("storefront list uses 20-item progressive loading, browse cache, and lazy HoverMarqueeText", () => {
  const mallSrc = readRepoFile("components/products/SupabaseMallContent.tsx");
  const marqueeSrc = readRepoFile("components/ui/HoverMarqueeText.tsx");
  const apiSrc = readRepoFile("app/api/catalog/products/route.ts");

  assert.match(mallSrc, /const CATALOG_PAGE_SIZE = 20;/);
  assert.match(mallSrc, /getStorefrontBrowseCache/);
  assert.match(mallSrc, /setStorefrontBrowseCache/);
  assert.match(mallSrc, /IntersectionObserver/);
  assert.match(mallSrc, /loading=\{priority \? "eager" : "lazy"\}/);

  assert.match(marqueeSrc, /const needsInitialMeasure = enabled && \(hovered \|\| autoScroll \|\| alwaysFadeEdges\);/);
  assert.match(apiSrc, /ttlMs:\s*300_000/);
  assert.match(apiSrc, /extractPopulatedSubcategories/);
  assert.match(apiSrc, /availableSubcategories/);
});

test("all 17 new brand SVG icons exist and are mapped consistently", () => {
  const expectedFiles = [
    "digital-reddit.svg",
    "digital-quora.svg",
    "digital-pinterest.svg",
    "digital-snapchat.svg",
    "digital-trustpilot.svg",
    "digital-bluesky.svg",
    "digital-overseas-email.svg",
    "ai-cursor.svg",
    "ai-elevenlabs.svg",
    "ai-higgsfield.svg",
    "service-spotify.svg",
    "service-capcut.svg",
    "service-windows.svg",
    "service-cloud.svg",
    "service-memberships.svg",
    "service-tools.svg",
    "service-price-diff.svg",
  ];
  for (const name of expectedFiles) {
    const full = path.join(repoRoot, "public/assets", name);
    assert.equal(fs.existsSync(full), true, `Missing SVG icon: ${name}`);
    const content = fs.readFileSync(full, "utf8");
    assert.match(content, /<svg\b[^>]*viewBox="0 0 80 80"/, `${name} must use 80x80 viewBox`);
    assert.match(content, /rx="18"/, `${name} must use rx="18" rounded style`);
  }

  const visualsSrc = readRepoFile("lib/catalog/storefront-category-visuals.ts");
  assert.match(visualsSrc, /\/products\/category\/other-services/);
  assert.match(visualsSrc, /digital-reddit\.svg/);
  assert.match(visualsSrc, /ai-cursor\.svg/);
  assert.match(visualsSrc, /service-spotify\.svg/);

  assert.equal(TIGERACC_CATEGORY_ICON_MAP.reddit, "/assets/digital-reddit.svg");
  assert.equal(TIGERACC_CATEGORY_ICON_MAP.cursor, "/assets/ai-cursor.svg");
  assert.equal(TIGERACC_CATEGORY_ICON_MAP.deepseek, "/assets/ai-deepseek-icon.svg");
  assert.equal(TIGERACC_CATEGORY_ICON_MAP.spotify, "/assets/service-spotify.svg");
});

test("Google merges into gmail and Telegram duplicates normalize cleanly", () => {
  const g = classifyTigeraccItem({ title: "Google 账号" }, "Google", "Gmail 2FA");
  assert.equal(g.action, "onboard");
  assert.equal(g.subSlug, "gmail");
  assert.equal(g.subName, "Gmail 邮箱");

  const tg1 = classifyTigeraccItem({ title: "TG" }, "Telegram", "成品号「30天+」");
  assert.equal(tg1.subcategory, "月/半年老号「30–180天+」");
  const tg2 = classifyTigeraccItem({ title: "TG" }, "Telegram", "1-2年老号");
  assert.equal(tg2.subcategory, "1-2年老号「365天+」");
  const tg3 = classifyTigeraccItem({ title: "TG" }, "Telegram", "会员成品号");
  assert.equal(tg3.subcategory, "Telegram 会员号");

  assert.equal(TG_SUBCATEGORY_MERGE_MAP["成品号「180天+」"], "月/半年老号「30–180天+」");
  assert.equal(TG_SUBCATEGORY_MERGE_MAP["成品号「365天+」"], "1-2年老号「365天+」");
  assert.equal(TG_SUBCATEGORY_MERGE_MAP["会员号"], "Telegram 会员号");
  assert.equal(TG_SUBCATEGORY_MERGE_MAP["TG协议+Tdata+API ｢一年+｣"], "Telegram TDATA / 协议直登号");
});
