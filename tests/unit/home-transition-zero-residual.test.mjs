import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { loadPureTypeScript } from "../helpers/load-pure-typescript.mjs";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

function createFakeElement() {
  const attrs = new Map();
  return {
    dataset: {},
    setAttribute(key, value) {
      attrs.set(key, String(value));
    },
    getAttribute(key) {
      return attrs.has(key) ? attrs.get(key) : null;
    },
    removeAttribute(key) {
      attrs.delete(key);
    },
    hasAttribute(key) {
      return attrs.has(key);
    },
  };
}

test("home -> inner page transition isolates unmount spike via frame-synced opacity fade and visibility:hidden barrier", () => {
  const mod = loadPureTypeScript(
    new URL("../../lib/motion/storefront-page-transition.ts", import.meta.url)
  );

  const stage = createFakeElement();
  const topbar = createFakeElement();
  const sidebar = createFakeElement();
  const docEl = { dataset: {} };

  const rafQueue = [];
  const timeoutQueue = [];
  let nextRafId = 1;
  let nextTimerId = 1;

  const origWindow = globalThis.window;
  const origDocument = globalThis.document;
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;

  globalThis.document = {
    documentElement: docEl,
    querySelector(selector) {
      if (selector === '[data-storefront-page-stage="true"]') return stage;
      if (selector === '[data-storefront-topbar]') return topbar;
      if (selector === '[data-testid="public-desktop-sidebar"]') return sidebar;
      return null;
    },
  };
  globalThis.window = {
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      rafQueue.push({ id, cb, cancelled: false });
      return id;
    },
    cancelAnimationFrame(id) {
      const entry = rafQueue.find((item) => item.id === id);
      if (entry) entry.cancelled = true;
    },
  };
  globalThis.setTimeout = (cb, delay) => {
    const token = { id: nextTimerId++, cb, delay, cleared: false };
    timeoutQueue.push(token);
    return token;
  };
  globalThis.clearTimeout = (token) => {
    if (token) token.cleared = true;
  };

  try {
    let prevented = false;
    let navigated = false;
    let prefetched = false;

    const handled = mod.startStorefrontPageExit(
      {
        button: 0,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        preventDefault: () => {
          prevented = true;
        },
      },
      "/",
      "/products/sim-cards",
      () => {
        navigated = true;
      },
      () => {
        prefetched = true;
      }
    );

    assert.equal(handled, true);
    assert.equal(prevented, true);
    assert.equal(prefetched, true);
    assert.equal(navigated, false, "must not immediately hard-cut before fade-out");
    assert.equal(docEl.dataset.storefrontNavigating, "true");
    assert.equal(docEl.dataset.homeLeaving, "true");
    assert.equal(docEl.dataset.homeSidebarClosed, "true");
    assert.equal(stage.getAttribute("data-home-exiting"), "true");
    assert.equal(stage.hasAttribute("data-home-exited"), false);
    assert.equal(mod.getLastStorefrontTransitionContext(), "from-home");

    // Step 1: First rAF commits the exit start frame and schedules full-tier exit timer (135ms)
    assert.equal(rafQueue.length, 1);
    rafQueue[0].cb();
    const exitTimer = timeoutQueue.find((t) => !t.cleared && t.delay === 135);
    assert.ok(exitTimer, "expected 135ms exit timer after first rAF on full tier");
    assert.equal(navigated, false);

    // Step 2: Fade timer finishes -> stage gets data-home-exited="true" (visibility:hidden barrier)
    exitTimer.cb();
    assert.equal(stage.getAttribute("data-home-exited"), "true");
    assert.equal(navigated, false, "must flush clean hidden frame before router.push");

    // Step 3: Commit rAF + macrotask flushes empty warm backdrop to screen, then triggers navigate()
    assert.equal(rafQueue.length, 2);
    rafQueue[1].cb();
    const commitTimer = timeoutQueue.find((t) => !t.cleared && t.delay === 0);
    assert.ok(commitTimer, "expected 0ms commit handoff timer after flush rAF");
    commitTimer.cb();
    assert.equal(navigated, true);

    // Step 4: Route commit calls clearStorefrontPageExit() -> clears stage immediately, releases doc flags next rAF
    mod.clearStorefrontPageExit();
    assert.equal(stage.hasAttribute("data-home-exiting"), false);
    assert.equal(stage.hasAttribute("data-home-exited"), false);
    assert.equal(docEl.dataset.storefrontNavigating, "true", "keeps nav pause active across mount frame");
    assert.equal(rafQueue.length, 3);
    rafQueue[2].cb();
    assert.equal(docEl.dataset.storefrontNavigating, undefined);
    assert.equal(docEl.dataset.homeLeaving, undefined);
    assert.equal(docEl.dataset.homeSidebarClosed, undefined);

    // Step 5: Lite tier uses shorter 95ms home exit and respects already-open sidebar
    docEl.dataset.perfTier = "lite";
    topbar.dataset.sidebarPushed = "true";
    timeoutQueue.length = 0;
    rafQueue.length = 0;

    mod.startStorefrontPageExit(
      {
        button: 0,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        preventDefault() {},
      },
      "/",
      "/products/all",
      () => {},
      () => {}
    );
    assert.equal(docEl.dataset.homeSidebarClosed, undefined, "keeps topbar steady when home sidebar is already open");
    rafQueue[0].cb();
    const liteTimer = timeoutQueue.find((t) => !t.cleared && t.delay === 95);
    assert.ok(liteTimer, "expected 95ms home exit timer on lite tier");
  } finally {
    globalThis.window = origWindow;
    globalThis.document = origDocument;
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
  }
});

test("zero-residual homepage transition contracts cover all nav entrypoints, lite-tier fallbacks, and mount spike guards", () => {
  const globals = read("app/globals.css");
  const sidebar = read("components/layout/PublicSidebar.tsx");
  const topbar = read("components/layout/PublicTopInfoBar.tsx");
  const topbarCss = read("components/layout/LiquidGlassTopBar.module.css");
  const providers = read("components/layout/StorefrontGlobalProviders.tsx");
  const reliefTsx = read("components/layout/StorefrontCeramicReliefBg.tsx");
  const reliefCss = read("components/layout/StorefrontCeramicReliefBg.module.css");
  const sidebarCss = read("components/layout/PublicSidebarGlass.module.css");
  const slidingList = read("components/layout/SidebarSlidingList.tsx");
  const heroVariants = read("components/home/FlagshipHeroVariants.tsx");
  const mobileHome = read("components/home/FlagshipMobileHome.tsx");
  const homeCss = read("components/home/FlagshipHomeExperience.module.css");
  const allProducts = read("components/products/AllProductsContent.tsx");
  const mallContent = read("components/products/SupabaseMallContent.tsx");

  // 1. Homepage exit must fade all the way to opacity: 0 without stage transform (no fixed-element hijacking or 0.14 ghost)
  assert.match(globals, /\[data-home-exiting="true"\]\s*\{[^}]*opacity:\s*0;/s);
  assert.doesNotMatch(globals, /\[data-home-exiting="true"\]\s*\{[^}]*opacity:\s*0\.14/s);
  assert.doesNotMatch(globals, /\[data-home-exiting="true"\]\s*\{[^}]*translate3d\(/s);
  assert.match(globals, /\[data-home-exited="true"\]\s*\{[^}]*visibility:\s*hidden !important;/s);
  assert.match(globals, /html\[data-storefront-navigating="true"\]/);
  assert.match(globals, /html\[data-perf-tier="lite"\]\s+\.storefront-page-enter-from-home/);
  assert.match(globals, /html\[data-perf-tier="lite"\]\s+\.catalog-enter-item/);

  // 2. All homepage navigation entrypoints funnel through startStorefrontPageExit
  assert.match(sidebar, /if \(isHomeStorefrontPath\(pathname\)\)[\s\S]*?startStorefrontPageExit/);
  assert.match(topbar, /handleTopBarLinkClick/);
  assert.match(topbar, /startStorefrontPageExit/);
  assert.match(heroVariants, /startStorefrontPageExit/);
  assert.match(mobileHome, /startStorefrontPageExit/);
  assert.match(providers, /clearStorefrontPageExit\(\)/);

  // 3. Low-spec (lite) & navigating GPU guards for topbar blur, ceramic relief, sidebar, homepage, and catalog cards
  assert.match(topbarCss, /:global\(html\[data-perf-tier="lite"\]\)\s+\.liquidIsland/);
  assert.match(topbarCss, /:global\(html\[data-storefront-navigating="true"\]\)\s+\.liquidIsland/);
  assert.match(reliefCss, /:global\(html\[data-storefront-navigating="true"\]\)\s+\.driftSlow/);
  assert.match(reliefCss, /:global\(html\[data-perf-tier="lite"\]\)\s+\.node/);
  assert.match(reliefTsx, /routePoseTimerId = window\.setTimeout/);
  assert.match(sidebarCss, /:global\(html\[data-perf-tier="lite"\]\)\s+\.panelReveal/);
  assert.match(slidingList, /const isHomeActive = activeKey === "\/" \|\| activeKey === "\/en"/);
  assert.match(homeCss, /:global\(html\[data-storefront-navigating="true"\]\)\s+\.marqueeTrackLeft/);
  assert.match(allProducts, /!isMobile && index < 14 \? "catalog-enter-item"/);
  assert.match(mallContent, /!isMobile && index < 14 \? "catalog-enter-item"/);
});

test("homepage AI showcase uses timeless 成品 / 代充 naming without stale model versions or 顺丰包邮 claims", () => {
  const home = read("components/home/FlagshipHomeExperience.tsx");
  const showcase = read("lib/home-showcase-projects.ts");

  assert.match(home, /name:\s*"ChatGPT 成品 \/ 代充"/);
  assert.match(home, /name:\s*"Gemini 成品 \/ 代充"/);
  assert.match(home, /name:\s*"Claude 成品 \/ 代充"/);
  assert.match(home, /name:\s*"Grok 成品 \/ 代充"/);

  assert.doesNotMatch(home, /GPT-4o|o3 深度推理|Gemini 2\.5 Pro|Claude 3\.7|Claude Pro 订阅|Grok 3 会员服务|Grok 3/);
  assert.doesNotMatch(home, /顺丰包邮|Giffgaff 白卡包邮/);
  assert.doesNotMatch(showcase, /ChatGPT Plus \/ Pro|Gemini Pro 会员|Claude \/ Grok 等订阅/);
});

test("all 12 reported English UI leaks translate cleanly with zero remaining CJK characters", async () => {
  const [
    { DYNAMIC_EN_PATTERNS },
    { ACCOUNT_PROMO_EN_MAP },
    { API_OTP_AND_DOCS_EN_MAP },
    { GIFTCARD_BRANDS_STATIC_EN_MAP },
    { GIFTCARD_BRANDS_DYNAMIC_PATTERNS },
    { FLAGSHIP_HOME_EN_MAP },
    { convertCnyTextToUsd },
  ] = await Promise.all([
    import("../../lib/i18n/dynamic-patterns.ts"),
    import("../../lib/i18n/dictionaries/account-promo.ts"),
    import("../../lib/i18n/dictionaries/api-otp-docs.ts"),
    import("../../lib/i18n/dictionaries/giftcard-brands-static.ts"),
    import("../../lib/i18n/dictionaries/giftcard-brands-dynamic.ts"),
    import("../../lib/i18n/dictionaries/flagship-home.ts"),
    import("../../lib/i18n/storefront-currency.ts"),
  ]);

  const combinedMap = {
    ...ACCOUNT_PROMO_EN_MAP,
    ...API_OTP_AND_DOCS_EN_MAP,
    ...GIFTCARD_BRANDS_STATIC_EN_MAP,
    ...FLAGSHIP_HOME_EN_MAP,
  };
  const combinedDynamic = [
    ...DYNAMIC_EN_PATTERNS,
    ...GIFTCARD_BRANDS_DYNAMIC_PATTERNS,
  ];
  const translate = (input) => {
    const trimmed = input.trim();
    let out = combinedMap[trimmed];
    if (!out) {
      for (const rule of combinedDynamic) {
        const match = trimmed.match(rule.pattern);
        if (match) {
          out = rule.replace(match, translate);
          break;
        }
      }
    }
    return convertCnyTextToUsd(out ?? trimmed, 6.7);
  };

  const samples = [
    // 1. Developer API application page
    "申请开通 API 接口权限",
    "为保证生产平台交易合规与商户资金安全，API 接口采用",
    "审核与白名单准入制",
    "。开通后系统将分配专属商户 ID (AppID) 与商户密钥 (AppSecret)，并由平台管理员在后台统一加白服务器出口 IP。",
    "商户/企业/个人主体名称",
    "接入业务场景说明",
    "拟加白的服务器外网 IP（选填，支持后续由后台人工加白）",
    // 2. Promotion commission count
    "共 0 条返佣记录",
    "12-20 18:30 解冻",
    // 3. Promotion rule #4 middle segment
    "（满 ¥100.00 即时到账）。系统自动核查注册与登录 IP，",
    // 4. Promotion quick share copy
    "「Jianlian.shop」跨境数字资源一站式平台，涵盖 AI 订阅、数字 / 社媒账号与国际 SIM 卡，我的专属链接注册：https://www.jianlian.shop/r/JL4949B700",
    // 5. Order detail API OTP badge
    "API 接码专区",
    "ChatGPT / OpenAI · API 接码专区",
    // 6. Account Recharge Top-Up Notice 4 cards
    "收款页无法显示请关代理重试；二维码超限请重新获取。",
    "支付成功请等 1 分钟刷新；未到账请带截图联系客服。",
    "余额仅限本站消费不可提现，充值前请核对登录邮箱。",
    "支付宝 3% · 微信 4.5%（开票 8%）；USDT 免手续费。",
    // 7. Global SMS stock badge
    "在库 4",
    // 8. API OTP separator badge
    "分隔符：----",
    // 9. API OTP received count badges
    "0/1 出码",
    "已出码 2 / 5",
    "待取码 3 个",
    // 10-11. Apple Gift Card detail delivery preview & prompt
    "// Apple App Store & iTunes 16 位官方兑换码（示例格式）",
    "② 严格对应 日区 (JP)",
    "还没有 日区 Apple ID？站内提供多国全新/老号独享账号",
    "兑换至您的 日区 Apple 账户余额后，全苹果生态服务均可直接抵扣消费。",
    // 12. PlayStation Store (PSN) Gift Card detail header & subtitle
    "充值后能买什么？PlayStation Store (PSN) 四大热门消费场景",
    "兑换至您的 新加坡区 账号后，下列官方核心内容与会员服务均可直接抵扣消费。",
    // Homepage refreshed AI & SIM strings
    "ChatGPT 成品 / 代充",
    "Gemini 成品 / 代充",
    "Claude 成品 / 代充",
    "Grok 成品 / 代充",
    "现货直发 · 附激活指南",
    "Giffgaff 英国原生白卡 · ¥68",
  ];

  const cjk = /[\u4E00-\u9FFF]/;
  for (const zh of samples) {
    const en = translate(zh);
    assert.equal(cjk.test(en), false, `Expected full English translation for "${zh}", got "${en}"`);
    assert.notEqual(en.trim(), zh.trim(), `Expected translated text to differ from "${zh}"`);
  }

  // Verify JSX text nodes are merged into single template strings so TreeWalker matches whole patterns
  const promo = read("app/promotion/page.tsx");
  const tempPhone = read("components/temp-phone/TempPhoneWorkspaceClient.tsx");
  const apiOtp = read("components/api-otp/ApiOtpWorkspaceClient.tsx");
  const appleGift = read("components/products/details/AppleGiftCardProductDetails.tsx");
  const brandGift = read("components/products/details/BrandGiftCardProductDetails.tsx");

  assert.match(promo, /\{`共 \$\{data\?\.count \?\? 0\} 条返佣记录`\}/);
  assert.match(promo, /\{`（满 \$\{formatMoney\(minTransferAmount\)\} 即时到账）。系统自动核查注册与登录 IP，`\}/);
  assert.match(tempPhone, /\{`在库 \$\{selectedOffer\.stock\.toLocaleString\("zh-CN"\)\}`\}/);
  assert.match(apiOtp, /\{`\$\{done\}\/\$\{total\} 出码`\}/);
  assert.match(apiOtp, /\{`分隔符：\$\{selectedOrder\.separator\}`\}/);
  assert.match(appleGift, /\{"\/\/ Apple App Store & iTunes 16 位官方兑换码（示例格式）"\}/);
  assert.match(appleGift, /\{`② 严格对应 \$\{region\.regionLabel\} \(\$\{region\.code\}\)`\}/);
  assert.match(appleGift, /\{`还没有 \$\{region\.regionLabel\} Apple ID？站内提供多国全新\/老号独享账号`\}/);
  assert.match(brandGift, /\{`充值后能买什么？\$\{brand\.brandName\} 四大热门消费场景`\}/);
  assert.match(brandGift, /\{`兑换至您的 \$\{region\.regionLabel\} 账号后，下列官方核心内容与会员服务均可直接抵扣消费。`\}/);
});
