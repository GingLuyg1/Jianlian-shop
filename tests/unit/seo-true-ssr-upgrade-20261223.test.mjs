import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";

const ROOT = process.cwd();
const requireFromRoot = createRequire(path.join(ROOT, "package.json"));
const esbuild = requireFromRoot("esbuild");
const read = (relPath) => fs.readFileSync(path.join(ROOT, relPath), "utf8");

const UPSTREAM_LEAK_RE =
  /\b(?:bitrefill|xingxuan|kuajingzy|daju|didipifa|5sim|fivesim|hanfolk)\b|滴嘀批发|嘀嘀批发/i;

function loadBundledTsModule(relPath, externalMocks = {}) {
  const result = esbuild.buildSync({
    entryPoints: [path.join(ROOT, relPath)],
    bundle: true,
    format: "cjs",
    platform: "node",
    target: "node20",
    write: false,
    external: Object.keys(externalMocks),
    alias: { "@": ROOT },
  });
  const code = result.outputFiles[0].text;
  const mod = { exports: {} };
  const customRequire = (name) => {
    if (Object.prototype.hasOwnProperty.call(externalMocks, name)) {
      return externalMocks[name];
    }
    return requireFromRoot(name);
  };
  new Function("require", "module", "exports", "__filename", "__dirname", code)(
    customRequire,
    mod,
    mod.exports,
    path.join(ROOT, relPath),
    path.dirname(path.join(ROOT, relPath))
  );
  return mod.exports;
}

test("[SSR-1] Eliminates global & catalog BAILOUT_TO_CLIENT_SIDE_RENDERING triggers without breaking live-chat or route-progress UX", () => {
  const liveChat = read("components/support/GlobalStorefrontLiveChat.tsx");
  assert.doesNotMatch(liveChat, /ssr:\s*false/, "GlobalStorefrontLiveChat must not use next/dynamic ssr:false");
  assert.doesNotMatch(liveChat, /from\s+["']next\/dynamic["']/);
  assert.match(liveChat, /import\("@\/components\/support\/LiveChatBubbleWidget"\)/);
  assert.match(liveChat, /<LiveChatBubbleWidget/);

  const routeLoader = read("components/layout/RouteLoadingIndicator.tsx");
  assert.match(routeLoader, /function RouteSearchParamsSync\(/);
  assert.match(routeLoader, /const \[hydrated, setHydrated\] = useState\(false\)/);
  assert.match(routeLoader, /hydrated\s*\?\s*\(\s*<Suspense fallback=\{null\}>[\s\S]*?<RouteSearchParamsSync/);
  assert.match(routeLoader, /initialSearchSyncedRef/);
  assert.match(routeLoader, /routeKeyRef\.current = `\$\{pathnameRef\.current\}\?\$\{nextSearch\}`/);

  const mall = read("components/products/SupabaseMallContent.tsx");
  assert.match(mall, /const \[clientMounted, setClientMounted\] = useState\(false\)/);
  assert.match(mall, /clientMounted\s*\?\s*\(\s*<Suspense fallback=\{null\}>[\s\S]*?<CatalogSearchParamsSync/);
  // Protects SSR products from being wiped on transient client category refresh error
  assert.match(mall, /if \(initialCategories && initialCategories\.length > 0\) \{\s*return;\s*\}/);
});

test("[SSR-2] catalog-ssr.ts fixes legacy categories.metadata query failure, uses cookie-free client + cache, and wires all 5 bilingual core catalog routes", () => {
  const catalogSsr = read("lib/seo/catalog-ssr.ts");

  // Root-cause fix: query categories with select("*") just like /api/catalog/categories
  assert.match(catalogSsr, /\.from\("categories"\)\s*\.select\("\*"\)/);
  assert.doesNotMatch(
    catalogSsr,
    /\.from\("categories"\)\s*\.select\("[^"]*metadata[^"]*"\)/,
    "Must not explicitly select optional categories.metadata column"
  );
  assert.match(catalogSsr, /getSupabasePublicAnonClient/);
  assert.match(catalogSsr, /createSingletonTtlCache/);
  assert.match(catalogSsr, /namespaces:\s*\["catalog",\s*"seo"\]/);
  assert.match(catalogSsr, /Promise\.all\(\[\s*queryAllRawCategories/);

  const zhCategoryRoutes = [
    "app/products/sim-cards/page.tsx",
    "app/products/gift-cards/page.tsx",
    "app/products/ai-membership/page.tsx",
    "app/products/digital-accounts/page.tsx",
    "app/products/all/page.tsx",
  ];
  const enCategoryRoutes = [
    "app/en/products/sim-cards/page.tsx",
    "app/en/products/gift-cards/page.tsx",
    "app/en/products/ai-membership/page.tsx",
    "app/en/products/digital-accounts/page.tsx",
    "app/en/products/all/page.tsx",
  ];

  for (const rel of [...zhCategoryRoutes, ...enCategoryRoutes]) {
    const src = read(rel);
    assert.match(src, /export const dynamic = "force-dynamic"/, `${rel} must be force-dynamic SSR`);
    assert.match(src, /export async function generateMetadata\(/, `${rel} must export generateMetadata`);
    assert.match(src, /application\/ld\+json/, `${rel} must emit JSON-LD`);
    assert.match(src, /initialProducts=\{(?:ssrData\.products|ssrProducts)\}/, `${rel} must pass SSR initialProducts`);
    assert.match(src, /initialCategories=\{ssrData\.categories\}/, `${rel} must pass SSR initialCategories`);
    assert.equal(UPSTREAM_LEAK_RE.test(src), false, `${rel} must contain zero upstream brand tokens`);
  }

  // Sim cards keeps heroIntro omitted & removes bottom selection guide / FAQ footer while preserving clean H1 + BreadcrumbList/CollectionPage JSON-LD
  const simPage = read("app/products/sim-cards/page.tsx");
  assert.doesNotMatch(simPage, /SimCardsSeoFooterSection|bottomSeoNode=/);
  assert.doesNotMatch(simPage, /heroIntro=/);
  const enSimPage = read("app/en/products/sim-cards/page.tsx");
  assert.doesNotMatch(enSimPage, /SimCardsSeoFooterSection|bottomSeoNode=|buildSimCardsFaqPageJsonLd/);
  assert.doesNotMatch(enSimPage, /heroIntro=/);
});

test("[SSR-3] Pure SEO content & JSON-LD builders produce clean bilingual metadata, white-label URLs, non-empty ItemList, and zero upstream tokens", () => {
  const seoContent = loadBundledTsModule("lib/seo/catalog-seo-content.ts");

  const allCopyBlob = JSON.stringify({
    homeTitleZh: seoContent.HOME_SEO_TITLE_ZH,
    homeDescZh: seoContent.HOME_SEO_DESCRIPTION_ZH,
    homeSubZh: seoContent.HOME_SEO_SUBTITLE_ZH,
    homeTitleEn: seoContent.HOME_SEO_TITLE_EN,
    homeDescEn: seoContent.HOME_SEO_DESCRIPTION_EN,
    categories: seoContent.CORE_CATEGORY_SEO_COPY,
  });
  assert.equal(UPSTREAM_LEAK_RE.test(allCopyBlob), false, "Static SEO copy must never contain upstream terms");
  assert.ok(seoContent.HOME_SEO_DESCRIPTION_ZH.length <= 160, "HOME_SEO_DESCRIPTION_ZH must stay <= 160 chars");
  assert.ok(seoContent.HOME_SEO_DESCRIPTION_EN.length <= 160, "HOME_SEO_DESCRIPTION_EN must stay <= 160 chars");
  for (const [k, v] of Object.entries(seoContent.CORE_CATEGORY_SEO_COPY)) {
    assert.ok(v.descriptionZh.length <= 160, `${k}.descriptionZh must stay <= 160 chars`);
    assert.ok(v.descriptionEn.length <= 160, `${k}.descriptionEn must stay <= 160 chars`);
  }

  // High-intent buyer keywords across homepage & 5 core categories
  assert.match(seoContent.HOME_SEO_DESCRIPTION_ZH, /Apple Gift Card/);
  assert.match(seoContent.HOME_SEO_DESCRIPTION_ZH, /Google Play/);
  assert.match(seoContent.HOME_SEO_DESCRIPTION_ZH, /Steam/);
  assert.match(seoContent.HOME_SEO_DESCRIPTION_ZH, /ChatGPT\/Claude\/Gemini/);
  assert.match(seoContent.HOME_SEO_DESCRIPTION_ZH, /国际 SIM 卡/);
  assert.match(seoContent.HOME_SEO_DESCRIPTION_ZH, /Apple ID/);

  assert.match(seoContent.CORE_CATEGORY_SEO_COPY["gift-cards"].descriptionZh, /Apple Gift Card/);
  assert.match(seoContent.CORE_CATEGORY_SEO_COPY["gift-cards"].descriptionZh, /Google Play/);
  assert.match(seoContent.CORE_CATEGORY_SEO_COPY["gift-cards"].descriptionZh, /Steam/);
  assert.match(seoContent.CORE_CATEGORY_SEO_COPY["gift-cards"].descriptionZh, /Roblox/);

  assert.match(seoContent.CORE_CATEGORY_SEO_COPY["ai-membership"].descriptionZh, /ChatGPT Plus/);
  assert.match(seoContent.CORE_CATEGORY_SEO_COPY["ai-membership"].descriptionZh, /Claude Pro/);
  assert.match(seoContent.CORE_CATEGORY_SEO_COPY["ai-membership"].descriptionZh, /Gemini/);
  assert.match(seoContent.CORE_CATEGORY_SEO_COPY["ai-membership"].descriptionZh, /Muse/);
  assert.doesNotMatch(seoContent.CORE_CATEGORY_SEO_COPY["ai-membership"].descriptionZh, /Grok|Midjourney|Cursor/i);
  assert.doesNotMatch(seoContent.CORE_CATEGORY_SEO_COPY["ai-membership"].descriptionEn, /Grok|Midjourney|Cursor/i);

  assert.match(seoContent.CORE_CATEGORY_SEO_COPY["digital-accounts"].descriptionZh, /Apple ID/);
  assert.match(seoContent.CORE_CATEGORY_SEO_COPY["digital-accounts"].descriptionZh, /合规数字账号/);

  assert.match(seoContent.CORE_CATEGORY_SEO_COPY.all.descriptionZh, /礼品卡/);
  assert.match(seoContent.CORE_CATEGORY_SEO_COPY.all.descriptionZh, /AI 会员/);
  assert.match(seoContent.CORE_CATEGORY_SEO_COPY.all.descriptionZh, /国际 SIM 卡/);
  assert.match(seoContent.CORE_CATEGORY_SEO_COPY.all.descriptionZh, /Apple ID/);

  // JSON-LD output for all 5 catalog keys with legacy upstream slugs -> stripped white-label URLs
  const sampleItems = [
    { slug: "bitrefill-apple-usa", name: "美区 Apple 礼品卡", price: 368.5, inStock: true },
    { slug: "didipifa-apple-id-us", name: "美区 Apple ID 成品号", price: 7.8, inStock: true },
    { slug: "xingxuan-claude-pro", name: "Claude Pro 月卡", price: 168, inStock: true, isPreorder: true },
    { slug: "temp-phone-5sim-service", name: "全球云端接码服务", price: 12, inStock: false },
  ];

  for (const key of ["sim-cards", "gift-cards", "ai-membership", "digital-accounts", "all"]) {
    for (const locale of ["zh-CN", "en"]) {
      const [breadcrumb, collection] = seoContent.buildCategoryCollectionJsonLd({
        catalogKey: key,
        siteUrl: "https://www.jianlian.shop",
        siteName: "Jianlian Shop",
        canonicalPath:
          locale === "en"
            ? key === "all"
              ? "/en/products/all"
              : `/en/products/${key}`
            : key === "all"
              ? "/products/all"
              : `/products/${key}`,
        locale,
        products: sampleItems,
      });

      const prefix = locale === "en" ? "/en" : "";
      assert.equal(breadcrumb["@type"], "BreadcrumbList");
      assert.equal(breadcrumb.itemListElement.length, 2);
      assert.equal(collection["@type"], "CollectionPage");
      assert.equal(collection.mainEntity["@type"], "ItemList");
      assert.equal(collection.mainEntity.numberOfItems, sampleItems.length);
      assert.equal(collection.mainEntity.itemListElement.length, sampleItems.length);
      assert.equal(
        collection.mainEntity.itemListElement[0].url,
        `https://www.jianlian.shop${prefix}/products/apple-usa`
      );
      assert.equal(
        collection.mainEntity.itemListElement[1].url,
        `https://www.jianlian.shop${prefix}/products/apple-id-us`
      );
      assert.equal(
        collection.mainEntity.itemListElement[2].item.offers.availability,
        "https://schema.org/PreOrder"
      );
      assert.equal(
        collection.mainEntity.itemListElement[3].url,
        `https://www.jianlian.shop${prefix}/products/global-sms-verification`
      );
      assert.equal(
        collection.mainEntity.itemListElement[0].item.offers.priceCurrency,
        locale === "en" ? "USD" : "CNY"
      );

      const serialized = JSON.stringify([breadcrumb, collection]);
      assert.equal(
        UPSTREAM_LEAK_RE.test(serialized),
        false,
        `JSON-LD for ${key} (${locale}) must not leak upstream supplier names`
      );
    }
  }
});

test("[SSR-4] catalog-ssr pure transformers filter disabled categories, retired sms-code, hidden carriers, inactive products (didi-x-593-60d-2fa), preserve SKU price matching, and normalize white-label slugs", () => {
  const catalogSsr = loadBundledTsModule("lib/seo/catalog-ssr.ts", {
    "server-only": {},
    "next/headers": { cookies: async () => ({ getAll: () => [] }) },
    "@supabase/ssr": { createServerClient: () => null },
    "@supabase/supabase-js": { createClient: () => null },
    ws: class FakeWs {},
  });

  // Note: legacy categories table rows intentionally omit `metadata` column to prove compatibility
  const rawCategories = [
    { id: "c-gift", parent_id: null, level: 1, name: "礼品卡 / 充值卡", slug: "gift-cards", sort_order: 1, is_active: true },
    { id: "c-gc-empty", parent_id: "c-gift", level: 2, name: "缺货占位卡", slug: "empty-gc", sort_order: 1, is_active: true },
    { id: "c-gc-apple", parent_id: "c-gift", level: 2, name: "Apple 礼品卡", slug: "apple-gift-card", sort_order: 2, is_active: true },
    { id: "c-ai", parent_id: null, level: 1, name: "AI 会员充值", slug: "ai-membership", sort_order: 2, is_active: true },
    { id: "c-ai-chatgpt", parent_id: "c-ai", level: 2, name: "ChatGPT", slug: "chatgpt", sort_order: 1, is_active: true },
    { id: "c-dig", parent_id: null, level: 1, name: "数字 / 社媒账号", slug: "digital-accounts", sort_order: 3, is_active: true },
    { id: "c-dig-appleid", parent_id: "c-dig", level: 2, name: "Apple ID", slug: "apple-id", sort_order: 1, is_active: true },
    { id: "c-sim", parent_id: null, level: 1, name: "国际 SIM 卡", slug: "sim-cards", sort_order: 4, is_active: true },
    { id: "c-sim-uk", parent_id: "c-sim", level: 2, name: "英国", slug: "sim-cards-uk", sort_order: 1, is_active: true },
    // Disabled root with enabled child + retired sms-code category must be excluded
    { id: "c-disabled-root", parent_id: null, level: 1, name: "停用大类", slug: "disabled-root", sort_order: 90, is_active: false },
    { id: "c-disabled-child", parent_id: "c-disabled-root", level: 2, name: "停用大类子类", slug: "disabled-child", sort_order: 1, is_active: true },
    { id: "c-sms-code", parent_id: null, level: 1, name: "接码", slug: "sms-code", sort_order: 99, is_active: true },
  ];

  const rawProducts = [
    // White-label slug mapping + SKU price match on raw slug before stripping
    {
      id: "p-gc-apple-us",
      category_id: "c-gc-apple",
      name: "美区 Apple 礼品卡",
      slug: "bitrefill-apple-usa",
      short_description: "美区官方礼品卡 PIN",
      price: 100,
      original_price: null,
      stock: 0,
      has_skus: true,
      delivery_type: "automatic",
      status: "active",
      image_url: "/assets/apple-gift-card-icon.jpg",
      sort_order: 1,
      updated_at: "2026-12-22T00:00:00Z",
      metadata: { supplier_cost: 999, subcategory: "美区" },
    },
    // Sold-out product in first gift-card child -> default fallback should skip empty/sold_out child
    {
      id: "p-gc-soldout",
      category_id: "c-gc-empty",
      name: "售罄礼品卡",
      slug: "soldout-gc",
      short_description: "售罄测试",
      price: 50,
      original_price: null,
      stock: 0,
      has_skus: false,
      delivery_type: "automatic",
      status: "sold_out",
      image_url: null,
      sort_order: 1,
      updated_at: "2026-12-22T00:00:00Z",
    },
    // Inactive product didi-x-593-60d-2fa MUST NEVER leak
    {
      id: "p-inactive-didi",
      category_id: "c-dig-appleid",
      name: "已下架商品",
      slug: "didi-x-593-60d-2fa",
      short_description: "inactive test",
      price: 9.9,
      original_price: null,
      stock: 10,
      has_skus: false,
      delivery_type: "automatic",
      status: "inactive",
      image_url: null,
      sort_order: 1,
      updated_at: "2026-12-22T00:00:00Z",
    },
    // Active Apple ID with upstream prefix
    {
      id: "p-dig-appleid-us",
      category_id: "c-dig-appleid",
      name: "美区 Apple ID 成品号",
      slug: "didipifa-apple-id-us",
      short_description: "美区独立 Apple ID",
      price: 7.8,
      original_price: null,
      stock: 50,
      has_skus: false,
      delivery_type: "automatic",
      status: "active",
      image_url: "/assets/apple-id-icon.jpg",
      sort_order: 1,
      updated_at: "2026-12-22T00:00:00Z",
    },
    // Active AI membership (preorder with stock 0 must stay ahead of sold_out)
    {
      id: "p-ai-chatgpt",
      category_id: "c-ai-chatgpt",
      name: "ChatGPT Plus 独享月卡",
      slug: "xingxuan-chatgpt-plus-1m",
      short_description: "ChatGPT Plus 代充",
      price: 148,
      original_price: null,
      stock: 0,
      has_skus: false,
      delivery_type: "manual",
      status: "active",
      image_url: "/assets/ai-chatgpt-icon.jpg",
      sort_order: 1,
      updated_at: "2026-12-22T00:00:00Z",
      metadata: { delivery_mode: "preorder_email" },
    },
    // Active SIM card
    {
      id: "p-sim-giffgaff",
      category_id: "c-sim-uk",
      name: "Giffgaff 英国话费充值卡 PIN",
      slug: "bitrefill-giffgaff-uk-pin",
      short_description: "英国 Giffgaff 官方充值卡",
      price: 95,
      original_price: null,
      stock: 20,
      has_skus: false,
      delivery_type: "automatic",
      status: "active",
      image_url: "/assets/sim-uk-icon.png",
      sort_order: 1,
      updated_at: "2026-12-22T00:00:00Z",
    },
    // Hidden carrier + disabled parent + retired sms-code must all be excluded
    {
      id: "p-hidden-carrier",
      category_id: "c-dig-appleid",
      name: "隐藏接码载体",
      slug: "api-otp-gmail-service",
      short_description: "",
      price: 1,
      original_price: null,
      stock: 99,
      has_skus: false,
      delivery_type: "automatic",
      status: "active",
      image_url: null,
      sort_order: 1,
      updated_at: "2026-12-22T00:00:00Z",
      metadata: { hidden_from_standard_catalog: true },
    },
    {
      id: "p-under-disabled-parent",
      category_id: "c-disabled-child",
      name: "停用父分类商品",
      slug: "leaked-disabled",
      short_description: "",
      price: 10,
      original_price: null,
      stock: 10,
      has_skus: false,
      delivery_type: "automatic",
      status: "active",
      image_url: null,
      sort_order: 1,
      updated_at: "2026-12-22T00:00:00Z",
    },
    {
      id: "p-retired-sms",
      category_id: "c-sms-code",
      name: "退役分类商品",
      slug: "sms-code-legacy",
      short_description: "",
      price: 5,
      original_price: null,
      stock: 10,
      has_skus: false,
      delivery_type: "automatic",
      status: "active",
      image_url: null,
      sort_order: 1,
      updated_at: "2026-12-22T00:00:00Z",
    },
  ];

  const rawSkus = [
    {
      id: "sku-apple-us-10",
      product_id: "p-gc-apple-us",
      sku_code: "bitrefill-apple-usa",
      price: 78.5,
      stock: 15,
      status: "active",
      delivery_type: "automatic",
      image_url: null,
    },
    {
      id: "sku-apple-us-50",
      product_id: "p-gc-apple-us",
      sku_code: "BFR-APPLE-US-50",
      price: 368.0,
      stock: 8,
      status: "active",
      delivery_type: "automatic",
      image_url: null,
    },
  ];

  const base = catalogSsr.buildVisibleCatalogBaseFromRows({ rawCategories, rawProducts, rawSkus });
  const visibleSlugs = base.products.map((p) => p.slug);

  // Zero disabled categories, zero retired sms-code, zero inactive (didi-x-593-60d-2fa), zero hidden carriers
  assert.equal(base.categories.some((c) => c.id === "c-disabled-root" || c.id === "c-disabled-child" || c.id === "c-sms-code"), false);
  assert.equal(visibleSlugs.includes("didi-x-593-60d-2fa"), false);
  assert.equal(visibleSlugs.includes("leaked-disabled"), false);
  assert.equal(visibleSlugs.includes("sms-code-legacy"), false);
  assert.equal(visibleSlugs.includes("api-otp-gmail-service"), false);

  // White-label slugs stripped & private supplier_cost metadata stripped
  assert.ok(visibleSlugs.includes("apple-usa"));
  assert.ok(visibleSlugs.includes("apple-id-us"));
  assert.ok(visibleSlugs.includes("chatgpt-plus-1m"));
  assert.ok(visibleSlugs.includes("giffgaff-uk-pin"));
  assert.equal(UPSTREAM_LEAK_RE.test(JSON.stringify(base.products)), false);

  // Matched SKU price computed before prefix stripping & stock summed across active SKUs
  const appleGc = base.products.find((p) => p.id === "p-gc-apple-us");
  assert.equal(appleGc.price, 78.5);
  assert.equal(appleGc.min_price, 78.5);
  assert.equal(appleGc.max_price, 368);
  assert.equal(appleGc.effective_stock, 23);
  assert.equal("supplier_cost" in (appleGc.metadata ?? {}), false);

  // Gift-cards default landing skips sold-out first child and selects apple-gift-card with active product
  const giftSsr = catalogSsr.buildCategoryMallSsrDataFromBase(base, "gift-cards", "");
  assert.equal(giftSsr.activeCategory.slug, "apple-gift-card");
  assert.equal(giftSsr.products.length, 1);
  assert.equal(giftSsr.products[0].slug, "apple-usa");

  // Sim-cards country alias `?country=uk` matches `sim-cards-uk`
  const simSsr = catalogSsr.buildCategoryMallSsrDataFromBase(base, "sim-cards", "uk");
  assert.equal(simSsr.matchedFilterParam, true);
  assert.equal(simSsr.activeCategory.slug, "sim-cards-uk");
  assert.equal(simSsr.products[0].slug, "giffgaff-uk-pin");

  // AI membership & Digital accounts & All products all yield real white-label SSR lists
  const aiSsr = catalogSsr.buildCategoryMallSsrDataFromBase(base, "ai-membership", "");
  assert.equal(aiSsr.products.length, 1);
  assert.equal(aiSsr.products[0].slug, "chatgpt-plus-1m");

  const digSsr = catalogSsr.buildCategoryMallSsrDataFromBase(base, "digital-accounts", "");
  assert.equal(digSsr.products.length, 1);
  assert.equal(digSsr.products[0].slug, "apple-id-us");

  const allSsr = catalogSsr.buildAllProductsSsrDataFromBase(base, 1, 48);
  assert.equal(allSsr.total, 5);
  // Preorder product must sort ahead of sold_out product
  const preorderIdx = allSsr.products.findIndex((p) => p.id === "p-ai-chatgpt");
  const soldOutIdx = allSsr.products.findIndex((p) => p.id === "p-gc-soldout");
  assert.ok(preorderIdx >= 0 && soldOutIdx >= 0 && preorderIdx < soldOutIdx);
});

test("[SSR-5] Homepage & catalog pages preserve single H1 discipline and keep Xilu Hub & top announcement untouched", () => {
  const desktopHero = read("components/home/FlagshipHeroVariants.tsx");
  const mobileHero = read("components/home/FlagshipMobileHome.tsx");
  const flagship = read("components/home/FlagshipHomeExperience.tsx");
  const mall = read("components/products/SupabaseMallContent.tsx");
  const allProducts = read("components/products/AllProductsContent.tsx");

  assert.equal((desktopHero.match(/<h1\b/g) ?? []).length, 1, "Desktop home hero must have exactly 1 <h1>");
  assert.equal((mobileHero.match(/<h1\b/g) ?? []).length, 1, "Mobile home hero must have exactly 1 <h1>");
  assert.equal((flagship.match(/<h1\b/g) ?? []).length, 0, "FlagshipHomeExperience wrapper must not add extra <h1>");
  assert.equal((mall.match(/<h1\b/g) ?? []).length, 1, "SupabaseMallContent must have exactly 1 <h1>");
  assert.equal((allProducts.match(/<h1\b/g) ?? []).length, 1, "AllProductsContent must have exactly 1 <h1>");
  assert.match(flagship, /Xilu Hub/);
  assert.match(mobileHero, /Xilu Hub/);
});

test("[SSR-6] P0 cache-poisoning & metadata whitelist guards: transient errors throw, only 42703/PGRST204 falls back, SKU errors throw, empty snapshots never cache", async () => {
  const catalogSsrSource = read("lib/seo/catalog-ssr.ts");
  assert.doesNotMatch(catalogSsrSource, /allPrimaryActiveProducts/, "Dead code allPrimaryActiveProducts must be removed");
  assert.doesNotMatch(catalogSsrSource, /\.\.\.\(base\.metadata \?\? \{\}\)/, "Must not spread raw base.metadata into client RSC payload");

  const catalogSsr = loadBundledTsModule("lib/seo/catalog-ssr.ts", {
    "server-only": {},
    "next/headers": { cookies: async () => ({ getAll: () => [] }) },
    "@supabase/ssr": { createServerClient: () => null },
    "@supabase/supabase-js": { createClient: () => null },
    ws: class FakeWs {},
  });
  const cacheMod = loadBundledTsModule("lib/cache/server-memory-cache.ts", {
    "server-only": {},
  });

  function createFakeSupabase(handlers) {
    return {
      from(table) {
        const ctx = { table, selectFields: "*" };
        const builder = {
          select(fields) {
            ctx.selectFields = fields;
            return builder;
          },
          in() {
            return builder;
          },
          order() {
            return builder;
          },
          range() {
            return Promise.resolve(handlers[table](ctx));
          },
          then(resolve, reject) {
            return Promise.resolve(handlers[table](ctx)).then(resolve, reject);
          },
        };
        return builder;
      },
    };
  }

  // 1A: Transient error with preferMetadata=true MUST throw and MUST NOT retry base columns
  const transientSelects = [];
  const transientClient = createFakeSupabase({
    products(ctx) {
      transientSelects.push(ctx.selectFields);
      return { data: null, error: { code: "57014", message: "statement timeout" } };
    },
  });
  await assert.rejects(
    () => catalogSsr.queryAllRawProducts(transientClient, true),
    (err) => String(err?.code) === "57014"
  );
  assert.equal(transientSelects.length, 1, "Transient products error must NOT fall back to base columns without metadata");

  // 1A: Missing column error (42703 / PGRST204) cleanly falls back to PRODUCT_FIELDS_BASE
  for (const missingCode of ["42703", "PGRST204"]) {
    const fallbackSelects = [];
    const missingColClient = createFakeSupabase({
      products(ctx) {
        fallbackSelects.push(ctx.selectFields);
        if (ctx.selectFields.includes("metadata")) {
          return { data: null, error: { code: missingCode, message: "column products.metadata does not exist" } };
        }
        return { data: [{ id: "p-1", slug: "apple-usa", status: "active" }], error: null };
      },
    });
    const rows = await catalogSsr.queryAllRawProducts(missingColClient, true);
    assert.equal(rows.length, 1);
    assert.equal(fallbackSelects.length, 2, `Missing column ${missingCode} must trigger exactly one base fallback`);
    assert.equal(fallbackSelects[1].includes("metadata"), false);
  }

  // 1B: queryAllRawSkus error MUST throw (never return empty/partial SKU array)
  const skuErrorClient = createFakeSupabase({
    product_skus() {
      return { data: null, error: { code: "57P01", message: "connection terminated" } };
    },
  });
  await assert.rejects(
    () => catalogSsr.queryAllRawSkus(skuErrorClient),
    /product_skus query failed/
  );

  // 1C: Empty categories/products snapshot throws and MUST NOT poison TTL cache
  const isolatedCache = cacheMod.createSingletonTtlCache({ ttlMs: 60_000, staleWhileRevalidateMs: 300_000 });
  const emptyClient = createFakeSupabase({
    categories: () => ({ data: [], error: null }),
    products: () => ({ data: [], error: null }),
    product_skus: () => ({ data: [], error: null }),
  });
  await assert.rejects(
    () => isolatedCache.getOrLoad(() => catalogSsr.loadVisibleCatalogBaseWithClient(emptyClient, true)),
    /empty catalog snapshot/
  );
  // Because empty snapshot threw, cache remains clean and next healthy call succeeds immediately
  const healthyClient = createFakeSupabase({
    categories: () => ({
      data: [
        { id: "c1", parent_id: null, level: 1, name: "礼品卡", slug: "gift-cards", sort_order: 1, is_active: true },
        { id: "c2", parent_id: "c1", level: 2, name: "Apple", slug: "apple-gift-card", sort_order: 1, is_active: true },
      ],
      error: null,
    }),
    products: () => ({
      data: [
        {
          id: "p1",
          category_id: "c2",
          name: "Apple Gift Card",
          slug: "bitrefill-apple-usa",
          price: 75,
          stock: 10,
          status: "active",
          metadata: {
            delivery_mode: "preorder_email",
            subcategory: "US",
            supplier_secret_cost: 42,
            upstream_api_key: "secret-leak",
          },
        },
      ],
      error: null,
    }),
    product_skus: () => ({ data: [], error: null }),
  });
  const loaded = await isolatedCache.getOrLoad(() =>
    catalogSsr.loadVisibleCatalogBaseWithClient(healthyClient, true)
  );
  assert.equal(loaded.products.length, 1);
  // 1D: Strictly whitelisted metadata keys only
  assert.deepEqual(loaded.products[0].metadata, {
    delivery_mode: "preorder_email",
    subcategory: "US",
  });
  assert.equal("supplier_secret_cost" in (loaded.products[0].metadata ?? {}), false);
  assert.equal("upstream_api_key" in (loaded.products[0].metadata ?? {}), false);
});

test("[SSR-7] P1-2 & P1-4: /en/products/* preserves /en prefix in links & filter navigation, renders English filtered H1, and keeps fallback secondary category after snapshot hydration", () => {
  const mall = read("components/products/SupabaseMallContent.tsx");
  const allProducts = read("components/products/AllProductsContent.tsx");

  // 2A & 2B: localePrefix wiring in SupabaseMallContent and AllProductsContent
  assert.match(mall, /locale\?:\s*"zh-CN"\s*\|\s*"en"/);
  assert.match(mall, /const localePrefix = isEnLocale \? "\/en" : ""/);
  assert.match(mall, /const effectiveRouteBasePath = routeBasePath \|\| `\$\{localePrefix\}\/products\/\$\{productCategory\}`/);
  assert.match(mall, /const effectiveCountRouteKey = countRouteKey \|\| productCategory/);
  assert.match(mall, /const productDetailHref = `\$\{localePrefix\}\/products\/\$\{encodeURIComponent\(/);
  assert.match(allProducts, /locale\?:\s*"zh-CN"\s*\|\s*"en"/);
  assert.match(allProducts, /const productDetailHref = `\$\{localePrefix\}\/products\/\$\{encodeURIComponent\(slugOrId\)\}`/);
  assert.match(allProducts, /returnTo=\{`\$\{localePrefix\}\/products\/all`\}/);

  // P1-4: Unfiltered fallback category is preserved when categorySnapshot.rows hydrates
  assert.match(
    mall,
    /!routeCategoryKey && initialSelectedCategorySlug[\s\S]*?matchCategoryByRouteKey\(category,\s*initialSelectedCategorySlug\)/
  );
  assert.match(
    mall,
    /!routeCategoryKey && activeCategoryRef\.current[\s\S]*?category\.id === activeCategoryRef\.current\?\.id/
  );

  // 2C & P2-4: All 5 /en/products/* pages pass locale="en"; 4 split pages pass filteredHeadingOverride & avoid double translation
  for (const rel of [
    "app/en/products/sim-cards/page.tsx",
    "app/en/products/gift-cards/page.tsx",
    "app/en/products/ai-membership/page.tsx",
    "app/en/products/digital-accounts/page.tsx",
  ]) {
    const src = read(rel);
    assert.match(src, /locale="en"/, `${rel} must pass locale="en"`);
    assert.match(src, /filteredHeadingOverride=\{filteredHeadingOverride\}/, `${rel} must pass English filteredHeadingOverride`);
    assert.doesNotMatch(src, /translateText:\s*translateSeoTextToEnglish/, `${rel} must not double-translate item names`);
  }
  assert.match(read("app/en/products/all/page.tsx"), /locale="en"/);
});

test("[SSR-8] P1-3: / homepage Server Component exports bidirectional hreflang and /en homepage renders English SSR H1 + /en storefront links", () => {
  const zhHome = read("app/page.tsx");
  const enHome = read("app/en/page.tsx");
  const homeClient = read("components/home/HomePageClient.tsx");
  const desktopHero = read("components/home/FlagshipHeroVariants.tsx");
  const mobileHero = read("components/home/FlagshipMobileHome.tsx");

  assert.doesNotMatch(zhHome, /^"use client"/m, "app/page.tsx must be a Server Component");
  assert.match(zhHome, /export const metadata:\s*Metadata/);
  assert.match(zhHome, /alternatePaths:\s*\{\s*zhPath:\s*"\/",\s*enPath:\s*"\/en"\s*\}/);
  assert.match(zhHome, /<HomePageClient locale="zh-CN" \/>/);

  assert.match(enHome, /alternatePaths:\s*\{\s*zhPath:\s*"\/",\s*enPath:\s*"\/en"\s*\}/);
  assert.match(enHome, /<HomePageClient locale="en" \/>/);
  assert.match(homeClient, /locale=\{resolvedLocale\}/);
  assert.match(desktopHero, /HOME_SEO_SUBTITLE_EN/);
  assert.match(desktopHero, /Global Digital Goods/);
  assert.match(mobileHero, /HOME_SEO_SUBTITLE_EN/);
  assert.match(mobileHero, /Global Digital Goods,/);

  const seoContent = loadBundledTsModule("lib/seo/catalog-seo-content.ts");
  assert.equal(seoContent.localizeStorefrontHref("/products/gift-cards", "en"), "/en/products/gift-cards");
  assert.equal(seoContent.localizeStorefrontHref("/products/all?keyword=apple", "en"), "/en/products/all?keyword=apple");
  assert.equal(seoContent.localizeStorefrontHref("/api-docs", "en"), "/en/api-docs");
  assert.equal(seoContent.localizeStorefrontHref("/", "en"), "/en");
  // Routes without /en pages must NOT be prefixed (avoid 404s)
  assert.equal(seoContent.localizeStorefrontHref("/account/orders", "en"), "/account/orders");
  assert.equal(seoContent.localizeStorefrontHref("/promotion", "en"), "/promotion");
  assert.equal(seoContent.localizeStorefrontHref("/products/category/custom", "en"), "/en/products/category/custom");
  assert.equal(seoContent.localizeStorefrontHref("/products/gift-cards", "zh-CN"), "/products/gift-cards");
});

test("[SSR-9] P1-5 & P2: Empty products omit ItemList, invalid/thin filters emit 2-level deduplicated breadcrumbs, titles fit SERP, and /products/all?keyword= avoids unfiltered payload", () => {
  const seoContent = loadBundledTsModule("lib/seo/catalog-seo-content.ts");
  const simContent = loadBundledTsModule("lib/seo/sim-cards-content.ts");

  // Concise high-intent titles (avoid SERP truncation)
  assert.ok(seoContent.HOME_SEO_TITLE_EN.length <= 80, `HOME_SEO_TITLE_EN too long: ${seoContent.HOME_SEO_TITLE_EN.length}`);
  assert.ok(seoContent.CORE_CATEGORY_SEO_COPY["gift-cards"].titleEn.length <= 80);
  assert.ok(seoContent.CORE_CATEGORY_SEO_COPY["ai-membership"].titleZh.length <= 75);

  // 5A: Empty products MUST omit mainEntity / ItemList
  const [emptyBc, emptyCol] = seoContent.buildCategoryCollectionJsonLd({
    catalogKey: "gift-cards",
    siteUrl: "https://www.jianlian.shop",
    siteName: "Jianlian Shop",
    canonicalPath: "/products/gift-cards",
    locale: "zh-CN",
    products: [],
  });
  assert.equal(emptyBc.itemListElement.length, 2);
  assert.equal(emptyCol.mainEntity, undefined, "Empty product list must omit mainEntity ItemList");

  const [emptySimBc, emptySimCol] = simContent.buildSimCardsJsonLd({
    siteUrl: "https://www.jianlian.shop",
    siteName: "Jianlian Shop",
    canonicalPath: "/products/sim-cards",
    products: [],
  });
  assert.equal(emptySimBc.itemListElement.length, 2);
  assert.equal(emptySimCol.mainEntity, undefined, "Empty SIM cards list must omit mainEntity ItemList");

  // 5B: Thin/invalid filter (canonicalPath equals base path) MUST emit only 2-level BreadcrumbList with unique URLs
  const [thinBc] = seoContent.buildCategoryCollectionJsonLd({
    catalogKey: "gift-cards",
    siteUrl: "https://www.jianlian.shop",
    siteName: "Jianlian Shop",
    canonicalPath: "/products/gift-cards",
    locale: "zh-CN",
    activeCategoryName: "Apple 礼品卡",
    filterParamValue: "not-exist",
    products: [],
  });
  assert.equal(thinBc.itemListElement.length, 2, "Thin/invalid filter must not emit duplicate-URL 3rd breadcrumb");
  const thinUrls = thinBc.itemListElement.map((x) => x.item);
  assert.equal(new Set(thinUrls).size, thinUrls.length);

  const [thinSimBc] = simContent.buildSimCardsJsonLd({
    siteUrl: "https://www.jianlian.shop",
    siteName: "Jianlian Shop",
    canonicalPath: "/products/sim-cards",
    activeCategoryName: "英国",
    countrySlug: "not-exist",
    products: [],
  });
  assert.equal(thinSimBc.itemListElement.length, 2);

  // Page-level guards across all 8 category pages & /products/all keyword guard
  assert.match(read("app/products/sim-cards/page.tsx"), /countrySlug:\s*!isThinCountryFilter && countryParam \? countryParam : null/);
  for (const rel of [
    "app/products/gift-cards/page.tsx",
    "app/products/ai-membership/page.tsx",
    "app/products/digital-accounts/page.tsx",
    "app/en/products/gift-cards/page.tsx",
    "app/en/products/ai-membership/page.tsx",
    "app/en/products/digital-accounts/page.tsx",
  ]) {
    assert.match(read(rel), /filterParamValue:\s*!isThinFilter && categoryParam \? categoryParam : null/, `${rel} must gate breadcrumb filterParamValue`);
  }
  assert.match(read("app/en/products/sim-cards/page.tsx"), /filterParamValue:\s*!isThinFilter && countryParam \? countryParam : null/);

  const zhAll = read("app/products/all/page.tsx");
  const enAll = read("app/en/products/all/page.tsx");
  assert.match(zhAll, /buildAllProductsPageMetadata\(/);
  assert.match(zhAll, /const ssrProducts = keyword \? \[\] : ssrData\.products/);
  assert.match(enAll, /const ssrProducts = keyword \? \[\] : ssrData\.products/);
  assert.match(read("lib/seo/catalog-page-helpers.ts"), /alternatePaths:\s*\{\s*zhPath:/);
});

test("[SSR-10] All 5 core category pages (10 bilingual routes) omit visible heroIntro gray subtitles and any sr-only hidden intro while preserving full white-hat SSR SEO", () => {
  const allTenCategoryRoutes = [
    "app/products/sim-cards/page.tsx",
    "app/en/products/sim-cards/page.tsx",
    "app/products/gift-cards/page.tsx",
    "app/en/products/gift-cards/page.tsx",
    "app/products/ai-membership/page.tsx",
    "app/en/products/ai-membership/page.tsx",
    "app/products/digital-accounts/page.tsx",
    "app/en/products/digital-accounts/page.tsx",
    "app/products/all/page.tsx",
    "app/en/products/all/page.tsx",
  ];

  const HIDDEN_TEXT_RE = /\bsr-only\b|display\s*:\s*["']?none\b|opacity\s*:\s*0(?:\b|;)|opacity-0\b/i;

  for (const rel of allTenCategoryRoutes) {
    const src = read(rel);
    // Zero heroIntro gray subtitle lines passed
    assert.doesNotMatch(src, /\bheroIntro\s*=/, `${rel} must not pass heroIntro`);
    assert.doesNotMatch(src, /\bcopy\.intro(?:Zh|En)\b/, `${rel} must not reference copy.introZh/introEn`);
    assert.doesNotMatch(src, /\bSIM_CARDS_SEO_INTRO\b/, `${rel} must not reference SIM_CARDS_SEO_INTRO`);
    // White-hat SEO rule: never hide intro text via sr-only / display:none / opacity:0
    assert.doesNotMatch(src, HIDDEN_TEXT_RE, `${rel} must not inject hidden SEO text`);

    // Full white-hat SSR SEO assets remain intact
    assert.match(src, /export const dynamic = "force-dynamic"/, `${rel} must keep force-dynamic SSR`);
    assert.match(src, /export async function generateMetadata\(/, `${rel} must keep generateMetadata (<title>/<meta description>/hreflang)`);
    assert.match(src, /\bheroH1=\{/, `${rel} must keep heroH1 for single <h1>`);
    assert.match(src, /initialProducts=\{(?:ssrData\.products|ssrProducts)\}/, `${rel} must keep SSR initialProducts`);
    assert.match(src, /initialCategories=\{ssrData\.categories\}/, `${rel} must keep SSR initialCategories`);
    assert.match(src, /application\/ld\+json/, `${rel} must keep BreadcrumbList + CollectionPage/ItemList JSON-LD`);
  }

  // AllProductsContent removes the gray subtitle fallback beneath <h1> while keeping <h1>, count badge, and SSR <a href> links
  const allProductsSrc = read("components/products/AllProductsContent.tsx");
  assert.doesNotMatch(allProductsSrc, /\bheroIntro\b/, "AllProductsContent must remove heroIntro prop & rendering");
  assert.doesNotMatch(
    allProductsSrc,
    /跨分类一站式检索/,
    "AllProductsContent must not render the fallback gray subtitle beneath <h1>"
  );
  assert.doesNotMatch(allProductsSrc, /\bsr-only\b/, "AllProductsContent must not hide intro text with sr-only");
  assert.equal((allProductsSrc.match(/<h1\b/g) ?? []).length, 1, "AllProductsContent must keep exactly one <h1>");
  const allHeaderBlock = allProductsSrc.slice(
    allProductsSrc.indexOf("<h1"),
    allProductsSrc.indexOf("MarqueePlaceholderInput")
  );
  assert.doesNotMatch(allHeaderBlock, /<p\b/, "AllProductsContent header must not render any subtitle <p> beneath <h1>");
  assert.match(allProductsSrc, /<a\b[\s\S]*?href=\{productDetailHref\}/, "AllProductsContent must keep SSR <a href> product links");

  // SupabaseMallContent also keeps no sr-only hidden intro and preserves single <h1> + SSR <a href>
  const mallSrc = read("components/products/SupabaseMallContent.tsx");
  assert.doesNotMatch(mallSrc, /\bsr-only\b/, "SupabaseMallContent must not hide intro text with sr-only");
  assert.equal((mallSrc.match(/<h1\b/g) ?? []).length, 1, "SupabaseMallContent must keep exactly one <h1>");
  assert.match(mallSrc, /<a\b[\s\S]*?href=\{productDetailHref\}/, "SupabaseMallContent must keep SSR <a href> product links");
});
