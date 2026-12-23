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
    assert.match(src, /initialProducts=\{ssrData\.products\}/, `${rel} must pass SSR initialProducts`);
    assert.match(src, /initialCategories=\{ssrData\.categories\}/, `${rel} must pass SSR initialCategories`);
    assert.equal(UPSTREAM_LEAK_RE.test(src), false, `${rel} must contain zero upstream brand tokens`);
  }

  // Sim cards keeps FAQ removed & keeps its exact H1
  const simPage = read("app/products/sim-cards/page.tsx");
  assert.doesNotMatch(simPage, /SimCardsSeoFooterSection/);
  assert.doesNotMatch(simPage, /heroIntro=/);
  const enSimPage = read("app/en/products/sim-cards/page.tsx");
  assert.doesNotMatch(enSimPage, /SimCardsSeoFooterSection/);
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
  assert.match(seoContent.CORE_CATEGORY_SEO_COPY["ai-membership"].descriptionZh, /Gemini Advanced/);
  assert.match(seoContent.CORE_CATEGORY_SEO_COPY["ai-membership"].descriptionZh, /Cursor/);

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
