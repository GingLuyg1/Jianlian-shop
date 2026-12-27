import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  sanitizeB2bImageUrl,
  serializeB2bProduct,
} from "../../lib/v1/b2b-catalog-sanitizer.mjs";
import { SEO_RASTER_IMAGE_MAP } from "../../lib/seo-raster-manifest.mjs";

const REPO_ROOT = process.cwd();

function read(relPath) {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

const LIVE_SVG_COVERS = [
  "/assets/digital-telegram.svg",
  "/assets/giftcard-playstation.svg",
  "/assets/giftcard-xbox.svg",
  "/assets/giftcard-nintendo.svg",
  "/assets/giftcard-airbnb.svg",
  "/assets/giftcard-amazon.svg",
  "/assets/digital-twitch.svg",
  "/assets/travel-esim-card.svg",
  "/assets/giftcard-uber.svg",
  "/assets/giftcard-roblox.svg",
  "/assets/giftcard-valorant.svg",
  "/assets/giffgaff-icon.svg",
  "/assets/giftcard-minecraft.svg",
  "/assets/ultra-mobile-icon.svg",
  "/assets/carriers/o2.svg",
  "/assets/carriers/lebara.svg",
  "/assets/giftcard-blizzard.svg",
  "/assets/giftcard-doordash.svg",
  "/assets/giftcard-walmart.svg",
  "/assets/giftcard-shopee.svg",
  "/assets/giftcard-flightgift.svg",
  "/assets/digital-gmail.svg",
  "/assets/carriers/ee.svg",
  "/assets/carriers/three.svg",
  "/assets/carriers/att.svg",
  "/assets/carriers/telekom.svg",
  "/assets/carriers/lycamobile.svg",
  "/assets/carriers/amaysim.svg",
  "/assets/carriers/simple-mobile.svg",
  "/assets/digital-outlook.svg",
  "/assets/giftcard-openai.svg",
  "/assets/giftcard-nordvpn.svg",
];

test("Batch 12A.1: all 32 live SVG covers map to existing PNG files on disk", () => {
  for (const svgPath of LIVE_SVG_COVERS) {
    assert.ok(SEO_RASTER_IMAGE_MAP[svgPath], `Missing SEO_RASTER_IMAGE_MAP entry for ${svgPath}`);
    const outUrl = sanitizeB2bImageUrl(svgPath, "https://www.jianlian.shop", {
      name: "Test Product",
      slug: "test-product",
    });
    assert.ok(outUrl, `sanitizeB2bImageUrl returned null for ${svgPath}`);
    assert.match(outUrl, /^https:\/\/www\.jianlian\.shop\/assets\/seo-raster\/.+\.png$/i);
    assert.doesNotMatch(outUrl, /\.svg(\?|$)/i);
    const localDiskPath = path.join(
      REPO_ROOT,
      "public",
      outUrl.replace("https://www.jianlian.shop/", "")
    );
    assert.ok(fs.existsSync(localDiskPath), `Raster PNG missing on disk: ${localDiskPath}`);
  }
});

test("Batch 12A.2: unknown SVGs, data SVG URIs, and empty covers fall back to PNG when fallbackContext is provided", () => {
  const unknownSvg = sanitizeB2bImageUrl("/assets/nonexistent-icon.svg", "https://www.jianlian.shop", {
    name: "PlayStation Gift Card US",
    slug: "psn-us",
    categoryPath: "礼品卡",
  });
  assert.ok(unknownSvg && unknownSvg.endsWith(".png"));
  assert.doesNotMatch(unknownSvg, /\.svg/i);

  const dataSvg = sanitizeB2bImageUrl("data:image/svg+xml;base64,PHN2Zz4=", "https://www.jianlian.shop", {
    name: "Telegram Account",
    slug: "tg-acc",
  });
  assert.ok(dataSvg && dataSvg.endsWith(".png"));

  const serializedEmpty = serializeB2bProduct(
    {
      id: "p-empty",
      name: "Standard Product",
      slug: "std-prod",
      price: 10,
      stock: 5,
      status: "active",
      delivery_type: "automatic",
      image_url: "",
    },
    { categoryPath: "数字商品" }
  );
  assert.ok(serializedEmpty.image_url && serializedEmpty.image_url.endsWith(".png"));

  // Without fallbackContext, legacy callers still receive null for empty/upstream URLs.
  assert.equal(sanitizeB2bImageUrl(""), null);
  assert.equal(sanitizeB2bImageUrl("https://bitrefill.com/img.png"), null);

  // Non-SVG PNG/JPG/WebP assets pass through untouched.
  assert.equal(
    sanitizeB2bImageUrl("/assets/giftcard-google-play-v2.png"),
    "https://www.jianlian.shop/assets/giftcard-google-play-v2.png"
  );
});

test("Batch 12A.3: all 17 B2B read-only sync routes use 600/min while write/order routes stay strictly at 60/min", () => {
  const rateLimitSrc = read("lib/security/rate-limit.ts");
  assert.match(rateLimitSrc, /v1_merchant_catalog_sync:\s*\{\s*windowMs:\s*60_000,\s*max:\s*600/);
  assert.match(rateLimitSrc, /v1_catalog_read_ip:\s*\{\s*windowMs:\s*60_000,\s*max:\s*600/);
  assert.match(rateLimitSrc, /v1_merchant_api:\s*\{\s*windowMs:\s*60_000,\s*max:\s*60/);

  const readOnlySyncRoutes = [
    "app/shared/authentication/connect/route.ts",
    "app/shared/commodity/items/route.ts",
    "app/shared/commodity/item/route.ts",
    "app/shared/commodity/inventoryState/route.ts",
    "app/shared/commodity/inventory/route.ts",
    "app/shared/commodity/stock/route.ts",
    "app/shared/commodity/valuation/route.ts",
    "app/shared/commodity/query/[tradeNo]/route.ts",
    "app/shared/commodity/queryByRequest/route.ts",
    "app/api/v1/products/route.ts",
    "app/api/v1/products/[identifier]/route.ts",
    "app/api/v1/orders/route.ts",
    "app/api/v1/orders/[orderNo]/route.ts",
    "app/api/v1/upstream/ping/route.ts",
    "app/api/v1/upstream/products/route.ts",
    "app/api/v1/upstream/products/[id]/route.ts",
    "app/api/v1/upstream/orders/[id]/route.ts",
  ];
  for (const route of readOnlySyncRoutes) {
    assert.match(read(route), /v1_merchant_catalog_sync/, `${route} must use 600/min sync policy`);
  }

  const writeOrderRoutes = [
    "app/shared/commodity/trade/route.ts",
    "app/api/v1/orders/create/route.ts",
    "app/api/v1/upstream/orders/route.ts",
    "app/api/v1/temp-phone/orders/route.ts",
    "app/api/v1/email-otp/orders/route.ts",
  ];
  for (const route of writeOrderRoutes) {
    assert.doesNotMatch(read(route), /v1_merchant_catalog_sync/, `${route} must NOT relax write rate limit`);
  }

  const acgCatalogSrc = read("lib/shared-protocol/acg-faka-catalog.ts");
  assert.equal((acgCatalogSrc.match(/categoryPath:\s*category\.name/g) || []).length, 3);
});
