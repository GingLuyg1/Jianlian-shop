import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { DYNAMIC_EN_PATTERNS } from "../../lib/i18n/dynamic-patterns.ts";
import { CORE_UI_EN_MAP } from "../../lib/i18n/dictionaries/core-ui.ts";
import { CHECKOUT_PAYMENT_EN_MAP } from "../../lib/i18n/dictionaries/checkout-payment.ts";
import { ACCOUNT_PROMO_EN_MAP } from "../../lib/i18n/dictionaries/account-promo.ts";
import { TOOLS_TUTORIALS_EN_MAP } from "../../lib/i18n/dictionaries/tools-tutorials.ts";
import {
  CATALOG_EXACT_EN_MAP,
  CATALOG_DYNAMIC_PATTERNS,
  CATALOG_PHRASE_PAIRS,
} from "../../lib/i18n/dictionaries/catalog-products.ts";
import { PRODUCT_DETAILS_EN_MAP } from "../../lib/i18n/dictionaries/product-details.ts";
import { API_OTP_AND_DOCS_EN_MAP } from "../../lib/i18n/dictionaries/api-otp-docs.ts";
import { SIM_DETAILS_EN_MAP } from "../../lib/i18n/dictionaries/sim-details.ts";
import { GIFTCARD_SIM_EXTRA_EN_MAP } from "../../lib/i18n/dictionaries/giftcard-sim-extra.ts";
import { GIFTCARD_BRANDS_STATIC_EN_MAP } from "../../lib/i18n/dictionaries/giftcard-brands-static.ts";
import { GIFTCARD_BRANDS_DYNAMIC_PATTERNS } from "../../lib/i18n/dictionaries/giftcard-brands-dynamic.ts";
import { TUTORIAL_BODY_APPLE_EN_MAP } from "../../lib/i18n/dictionaries/tutorial-body-apple.ts";
import { TUTORIAL_BODY_SIM_EN_MAP } from "../../lib/i18n/dictionaries/tutorial-body-sim.ts";
import { TUTORIAL_BODY_AI_EN_MAP } from "../../lib/i18n/dictionaries/tutorial-body-ai.ts";
import { TUTORIAL_BODY_GOOGLE_EN_MAP } from "../../lib/i18n/dictionaries/tutorial-body-google.ts";
import { TUTORIAL_BODY_SOCIAL_MISC_EN_MAP } from "../../lib/i18n/dictionaries/tutorial-body-social-misc.ts";
import { TUTORIAL_BODY_DYNAMIC_PATTERNS } from "../../lib/i18n/dictionaries/tutorial-body-dynamic.ts";
import {
  convertCnyTextToUsd,
  convertCnyToUsd,
  convertSplitCurrencyPair,
  formatCnyAsUsd,
  formatStorefrontRateDisplay,
} from "../../lib/i18n/storefront-currency.ts";

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");

const combinedMap = {
  ...CORE_UI_EN_MAP,
  ...CHECKOUT_PAYMENT_EN_MAP,
  ...ACCOUNT_PROMO_EN_MAP,
  ...TOOLS_TUTORIALS_EN_MAP,
  ...CATALOG_EXACT_EN_MAP,
  ...PRODUCT_DETAILS_EN_MAP,
  ...API_OTP_AND_DOCS_EN_MAP,
  ...SIM_DETAILS_EN_MAP,
  ...GIFTCARD_SIM_EXTRA_EN_MAP,
  ...GIFTCARD_BRANDS_STATIC_EN_MAP,
  ...TUTORIAL_BODY_APPLE_EN_MAP,
  ...TUTORIAL_BODY_SIM_EN_MAP,
  ...TUTORIAL_BODY_AI_EN_MAP,
  ...TUTORIAL_BODY_GOOGLE_EN_MAP,
  ...TUTORIAL_BODY_SOCIAL_MISC_EN_MAP,
};

const combinedDynamicPatterns = [
  ...DYNAMIC_EN_PATTERNS,
  ...CATALOG_DYNAMIC_PATTERNS,
  ...GIFTCARD_BRANDS_DYNAMIC_PATTERNS,
  ...TUTORIAL_BODY_DYNAMIC_PATTERNS,
];

function translateSample(text) {
  const trimmed = text.trim();
  if (combinedMap[trimmed]) return combinedMap[trimmed];
  for (const rule of combinedDynamicPatterns) {
    const match = trimmed.match(rule.pattern);
    if (match) return rule.replace(match, translateSample);
  }
  return trimmed;
}

test("modular EN dictionaries cover auth, live chat, checkout risk modal, payment, account, promo, tools & tutorials", () => {
  // Core shell & live chat & auth
  assert.equal(CORE_UI_EN_MAP["Jianlian 在线客服"], "Jianlian Live Support");
  assert.equal(CORE_UI_EN_MAP["欢迎回来"], "Welcome Back");
  assert.equal(CORE_UI_EN_MAP["创建新账号"], "Create Account");
  assert.equal(CORE_UI_EN_MAP["返回登录"], "Back to Sign In");

  // Checkout & new trust-tier risk protection dialog & payment cashier
  assert.equal(CHECKOUT_PAYMENT_EN_MAP["触发新账号风控保护"], "New Account Risk Protection");
  assert.equal(CHECKOUT_PAYMENT_EN_MAP["联系客服解除新账号风控"], "Contact Support to Lift New-Account Limit");
  assert.equal(CHECKOUT_PAYMENT_EN_MAP["切换 USDT 支付（无上限）"], "Switch to USDT (Unlimited)");
  assert.equal(CHECKOUT_PAYMENT_EN_MAP["Jianlian 收银台"], "Jianlian Checkout");
  assert.equal(CHECKOUT_PAYMENT_EN_MAP["支付成功 · 已完成交付"], "Paid · Delivered");

  // Account, recharge, orders, security, privacy, API, promo, tickets
  assert.equal(ACCOUNT_PROMO_EN_MAP["账号安全设置"], "Account Security");
  assert.equal(ACCOUNT_PROMO_EN_MAP["API 开放平台"], "Developer API Platform");
  assert.equal(ACCOUNT_PROMO_EN_MAP["隐私设置"], "Privacy Settings");
  assert.equal(ACCOUNT_PROMO_EN_MAP["创建充值单"], "Create Top-Up");
  assert.equal(ACCOUNT_PROMO_EN_MAP["客服专员将在 12 小时内核验回复"], "Our support team responds within 12 hours");

  // Utility tool modals & tutorials
  assert.equal(TOOLS_TUTORIALS_EN_MAP["2FA 验证码在线解码工具"], "2FA OTP Online Decoder");
  assert.equal(TOOLS_TUTORIALS_EN_MAP["海外免税州账单地址生成器"], "Tax-Free Billing Address Generator");
  assert.equal(TOOLS_TUTORIALS_EN_MAP["USDT 链上地址校验 & TxHash 查账直达"], "USDT Address Validator & TxHash Lookup");
  assert.equal(TOOLS_TUTORIALS_EN_MAP["使用必读"], "Getting Started");

  // Sanity check: no dictionary value accidentally left containing CJK
  for (const [k, v] of Object.entries(combinedMap)) {
    assert.ok(typeof v === "string" && v.length > 0, `Empty translation for ${k}`);
    if (!k.includes("确认注销")) {
      assert.doesNotMatch(v, /[\u4e00-\u9fff]/, `Unexpected CJK left in EN translation for "${k}": "${v}"`);
    }
  }
});

test("dynamic EN patterns cleanly translate trust limits, timers, counts, coupons, and tool results", () => {
  assert.equal(translateSample("单笔支付金额超过 ¥300"), "Single payment exceeds ¥300");
  assert.equal(translateSample("触发新账号风控保护（单笔上限 ¥300）"), "New Account Risk Protection (Max ¥300 / tx)");
  assert.equal(translateSample("单笔法币上限 ¥800"), "Fiat Limit ¥800 / tx");
  assert.equal(translateSample("L1 进阶信任 · 单笔上限 ¥800"), "L1 Trusted · Max ¥800 / tx");
  assert.equal(translateSample("已使用优惠券，立减 ¥15.00"), "Coupon applied — saved ¥15.00");
  assert.equal(translateSample("剩余 14 分 59 秒"), "14m 59s left");
  assert.equal(translateSample("58s 后重发"), "Resend in 58s");
  assert.equal(translateSample("60 秒后可重新发送。"), "You can resend in 60s.");
  assert.equal(translateSample("3 / 6 个区块确认"), "3 / 6 confirmations");
  assert.equal(translateSample("测活完成：4 / 5 个有效"), "Done: 4 / 5 valid");
  assert.equal(translateSample("共 12 项子分类"), "12 subcategories");
  assert.equal(translateSample("单笔上限 30 件"), "Max 30 / order");
  assert.equal(translateSample("单笔限购 15 张"), "Max 15 cards / order");
  assert.equal(translateSample("已阅读 64%，点击回到顶部"), "64% read — click to scroll to top");
  assert.equal(
    translateSample("再完成 2 笔有效订单（≥¥20）且累计实付达 ¥200（还差 ¥120），单笔法币限额将自动提升至 ¥800"),
    "Complete 2 more qualifying order(s) (≥¥20) and reach ¥200 total spend (¥120 left) to auto-upgrade to ¥800/tx."
  );
});

test("storefront i18n architecture contracts: global sync, admin isolation, characterData tracking, mobile & auth toggles", () => {
  const translator = read("lib/i18n/storefront-translator.ts");
  assert.match(translator, /characterData:\s*true/);
  assert.match(translator, /attributes:\s*true/);
  assert.match(translator, /lastTranslatedByNode/);
  assert.match(translator, /suspendStorefrontTranslationForAdmin/);
  assert.match(translator, /loadExtendedEnglishDictionaries/);
  assert.match(translator, /useStorefrontLocale/);

  const rootLayout = read("app/layout.tsx");
  assert.match(rootLayout, /StorefrontLocaleSync/);

  const publicLayout = read("components/layout/PublicLayout.tsx");
  assert.match(publicLayout, /StorefrontLocaleToggle variant="mobile"/);

  const authScreen = read("components/auth/AuthScreen.tsx");
  assert.match(authScreen, /StorefrontLocaleToggle variant="auth"/);

  const forgotPwd = read("app/forgot-password/page.tsx");
  assert.match(forgotPwd, /StorefrontLocaleToggle variant="auth"/);

  const resetPwd = read("app/reset-password/page.tsx");
  assert.match(resetPwd, /StorefrontLocaleToggle variant="auth"/);
});

test("regression: no single-char CJK manglers, live announcements & catalog templates translate cleanly, and React English text updates are preserved", () => {
  const translator = read("lib/i18n/storefront-translator.ts");
  assert.doesNotMatch(translator, /\["单",\s*" orders"\]/);
  assert.doesNotMatch(translator, /\["人",\s*" users"\]/);
  assert.doesNotMatch(translator, /\["笔",\s*""\]/);
  assert.doesNotMatch(translator, /\["年",\s*" Year"\]/);
  // Must update base whenever React mutates a node (even non-CJK like Apple ID -> Telegram)
  assert.match(translator, /if \(base === undefined \|\| current !== prevTranslated\)/);
  assert.doesNotMatch(translator, /current !== prevTranslated && CJK_REGEX\.test\(current\)/);
  // Core stock & sales labels present synchronously
  assert.match(translator, /"库存充裕":\s*"In Stock"/);
  assert.match(translator, /"预约发货":\s*"Pre-Order"/);
  assert.match(translator, /"销量":\s*"Sold"/);
  assert.match(translator, /"其他服务":\s*"More Services"/);

  for (const [zh] of CATALOG_PHRASE_PAIRS) {
    assert.ok(zh.length >= 2, `Single-char CJK phrase pair forbidden in catalog dictionary: "${zh}"`);
  }

  assert.equal(
    translateSample("请牢记域名 www.jianlian.shop，本站不提供任何中国大陆业务。网站出售的商品仅限个人或团体合法电商拓客使用。"),
    "Bookmark www.jianlian.shop. No mainland China services provided. All products are strictly for lawful e-commerce & personal use."
  );
  assert.equal(
    translateSample("第 1 / 27 页（共 1265 个商品）"),
    "Page 1 / 27 (1265 products)"
  );
  assert.equal(
    translateSample("[成品号]安哥拉+244 API链接 精养1年+"),
    "[Ready TG] Angola +244 API · Aged 1 Yr+"
  );
  assert.equal(
    translateSample("苹果 App Store & iTunes 礼品卡（波兰区）"),
    "Apple App Store & iTunes Gift Card (Poland)"
  );
  assert.equal(
    translateSample("官方直采 · 澳大利亚 (AU) · 面额 1 - 200 AUD · 支付后系统自动采购发放兑换码"),
    "Official Direct · Australia (AU) · 1 - 200 AUD · Auto-delivered code"
  );
  assert.equal(
    translateSample("Gemini · AI会员充值 | Jianlian Shop"),
    "Gemini · AI Plans | Jianlian Shop"
  );
  assert.equal(
    translateSample("微软官方 Outlook / Hotmail 邮箱成品账号，支持网页端及客户端直登收发邮件"),
    "Official Microsoft Outlook / Hotmail ready account · Supports Web & email clients"
  );
  assert.equal(
    PRODUCT_DETAILS_EN_MAP["Apple ID 独享成品账号"],
    "Dedicated Ready Apple ID Account"
  );
  assert.equal(
    CHECKOUT_PAYMENT_EN_MAP["我已阅读并同意用户协议、退款政策、"],
    "I have read and agree to the Terms, Refund Policy, "
  );
  // Wave 4: API OTP, API Docs, SIM detail cards, longest-first catalog phrases & /en routes
  assert.equal(API_OTP_AND_DOCS_EN_MAP["API 接码"], "API OTP");
  assert.equal(API_OTP_AND_DOCS_EN_MAP["批量接码工作台"], "Batch OTP Workbench");
  assert.equal(SIM_DETAILS_EN_MAP["可选套餐档位（请在右侧面板点选对应规格下单）"], "Available Plans (Select Your Tier on the Right Panel)");
  assert.equal(translateSample("134 项原生 Gmail 接码"), "134 Native Gmail OTPs");
  assert.equal(translateSample("Onsolo.ai 账号注册与登录专用原生 Gmail 接码"), "Native Gmail OTP for Onsolo.ai signup & login");
  assert.equal(translateSample("去结算下单 · ¥3.40"), "Checkout Now · ¥3.40");
  assert.equal(translateSample("3 档可选"), "3 plans");
  // Longest-first order invariant for CATALOG_PHRASE_PAIRS (used directly by server-side lib/seo-i18n.ts)
  for (let i = 1; i < CATALOG_PHRASE_PAIRS.length; i++) {
    assert.ok(
      CATALOG_PHRASE_PAIRS[i - 1][0].length >= CATALOG_PHRASE_PAIRS[i][0].length,
      `CATALOG_PHRASE_PAIRS not sorted longest-first at index ${i}: "${CATALOG_PHRASE_PAIRS[i - 1][0]}" before "${CATALOG_PHRASE_PAIRS[i][0]}"`
    );
  }
  const localeToggle = read("components/i18n/StorefrontLocaleToggle.tsx");
  assert.match(localeToggle, /pathname === "\/en" \|\| pathname\?\.startsWith\("\/en\/"\)/);
  assert.match(read("app/sitemap.ts"), /\/en\/api-otp/);
  assert.match(read("app/sitemap.ts"), /\/en\/api-docs/);

  // Wave 5: Payment/Account/Tools/Tutorials/Apple Gift Card/8 Flagship SIMs & 100% live catalog
  assert.equal(CHECKOUT_PAYMENT_EN_MAP["提交哈希核验"], "Verify TxHash");
  assert.equal(ACCOUNT_PROMO_EN_MAP["安全守则与防护建议"], "Security Best Practices");
  assert.equal(TOOLS_TUTORIALS_EN_MAP["API 批量接码工作台"], "API Batch OTP Tool");
  assert.equal(TOOLS_TUTORIALS_EN_MAP["Apple ID 教程目录"], "Apple ID Chapters");
  assert.equal(PRODUCT_DETAILS_EN_MAP["24 小时首发包换服务承诺"], "24-Hour Replacement Guarantee");
  assert.equal(GIFTCARD_SIM_EXTRA_EN_MAP["官方正版直供"], "Official Direct");
  assert.equal(GIFTCARD_SIM_EXTRA_EN_MAP["Haha SIM · 香港宽频 0 月租实体电话卡"], "Haha SIM · HKBN Zero-Monthly Physical SIM");
  assert.equal(GIFTCARD_SIM_EXTRA_EN_MAP["香港 Lucky2 SIM 卡 · 长效保号与接码利器"], "Hong Kong Lucky2 SIM · Multi-Year Keep-Alive & SMS");
  assert.equal(translateSample("七月"), "July");
  assert.equal(translateSample("60 天游戏时间卡"), "60-Day Game Time Card");
  assert.equal(translateSample("A套餐（无限语音短信）"), "Plan A (Unlimited Voice & SMS)");
  assert.equal(
    translateSample("[成品号]缅甸+95 API链接 满月+ 高质量促销🔥"),
    "[Ready TG] Myanmar +95 API · 1 Month+ 🔥 Promo"
  );
  assert.equal(
    translateSample("[成品号]哥伦比亚+57 API链接 精养半年+ 促销🔥"),
    "[Ready TG] Colombia +57 API · Aged 6m+ 🔥 Promo"
  );
  assert.equal(
    translateSample("[成品号]🇺🇸美国+1 API链接 30天+ 热卖促销🔥"),
    "[Ready TG] 🇺🇸 United States +1 API · 30d+ 🔥 Promo"
  );
  assert.match(translator, /function lookupExactEn/);
  assert.match(translator, /import\("\.\/dictionaries\/giftcard-sim-extra"\)/);
  assert.match(translator, /import\("\.\/dictionaries\/giftcard-brands-static"\)/);
  assert.match(translator, /import\("\.\/dictionaries\/giftcard-brands-dynamic"\)/);

  // Gift Card detail pages (all 12 brands: Apple + 11 BrandGiftCardProductDetails brands)
  assert.equal(GIFTCARD_BRANDS_STATIC_EN_MAP["4 步极简自助兑换指南（使用方法）"], "4-Step Self-Redemption Guide");
  assert.equal(GIFTCARD_BRANDS_STATIC_EN_MAP["PSN 官方 12 位卡密交付格式说明"], "Official 12-Digit PSN Code Format");
  assert.equal(GIFTCARD_BRANDS_STATIC_EN_MAP["Steam 官方 15 位钱包充值码交付格式"], "Official 15-Digit Steam Wallet Code Format");
  assert.equal(
    translateSample("Apple Official PIN · 土耳其区 (TR)"),
    "Apple Official PIN · Turkey (TR)"
  );
  assert.equal(
    translateSample("Steam Wallet Official 15-Digit PIN · PH区 (PH)"),
    "Steam Wallet Official 15-Digit PIN · Philippines (PH)"
  );
  assert.equal(
    translateSample("充值后能买什么？PlayStation Store (PSN) 四大热门消费场景"),
    "What Can You Buy? Top 4 PlayStation Store (PSN) Uses"
  );
  assert.equal(
    translateSample("Game Pass Premium 1个月 ~ Game Pass Ultimate 3个月（共 6 档）"),
    "Game Pass Premium 1 Month – Game Pass Ultimate 3 Months (6 options)"
  );
  assert.equal(
    translateSample("我的 Steam 国区账号（CNY）能用这张 USD 充值卡吗？"),
    "Can my China (CNY) Steam account redeem this USD wallet code?"
  );
  assert.equal(
    translateSample("适用于 土耳其区 (TRY) Netflix 账号免外卡续费与开号。告别共享拼车号被踢、同户验证拦截与记录串号困扰，自己掌控主账号，充入礼品卡余额按月自动扣费，丝滑畅看 4K HDR 全球原创新剧！"),
    "Renew or open your own Turkey (TRY) Netflix account with zero foreign credit card. Eliminate household locks and shared-account kicks — watch 4K HDR originals seamlessly."
  );
});

test("L1/L2 wait-before-jump navigation and mobile bottom white gradient mask removal contracts", () => {
  const sidebar = read("components/layout/PublicSidebar.tsx");
  assert.match(sidebar, /peekDefaultPublicProductPage/);
  assert.match(sidebar, /navTokenRef/);

  const mall = read("components/products/SupabaseMallContent.tsx");
  assert.match(mall, /const \[loadingCategoryId, setLoadingCategoryId\] = useState\(""\)/);
  assert.match(mall, /pendingSelectTokenRef/);
  assert.doesNotMatch(mall, /categories=\{routePending \? \(pendingSecondaryCategories \?\? \[\]\) : activeCategoryPool\}/);

  const globalsCss = read("app/globals.css");
  assert.match(globalsCss, /@media \(min-width: 1024px\)\s*\{\s*\.scroll-fade-y/);
  assert.match(globalsCss, /\[data-mobile-active="true"\] \.scroll-fade-y/);

  const allProducts = read("components/products/AllProductsContent.tsx");
  assert.match(allProducts, /!isMobile && "[^"]*detail-scroll-fade"/);

  const modalCss = read("components/checkout/LiquidGlassCheckoutModal.module.css");
  assert.match(modalCss, /@media \(max-width: 1023px\)[\s\S]*?-webkit-mask-image:\s*none;/);

  const publicLayout = read("components/layout/PublicLayout.tsx");
  assert.match(publicLayout, /const showInlineProMaxAnnouncement = false;/);
});

test("English USD/USDT currency conversion linked to backend daily Binance C2C rate", () => {
  const rate = 6.7;

  // Core numeric conversion & exact upstream USD round-trip (e.g. 5mail $0.05 -> ¥0.34 @ 6.7)
  assert.equal(convertCnyToUsd(299, rate), 44.63);
  assert.equal(convertCnyToUsd(0.34, rate), 0.05);
  assert.equal(convertCnyToUsd(67, rate), 10);
  assert.equal(convertCnyToUsd(0, rate), 0);
  assert.equal(convertCnyToUsd(0.01, rate), 0.01);
  assert.equal(convertCnyToUsd(-26.93, rate), -4.02);
  assert.equal(formatCnyAsUsd(299, rate), "$44.63");
  assert.equal(formatCnyAsUsd(299, rate, { unit: "usdt" }), "44.63 USDT");
  assert.equal(formatCnyAsUsd(299, rate, { unit: "usd" }), "$44.63 USD");
  assert.equal(formatStorefrontRateDisplay(6.7), "1 USDT = ¥6.7");
  assert.equal(formatStorefrontRateDisplay(7), "1 USDT = ¥7.0");

  // Single prices, ranges, mixed CJK-translated UI strings, and API OTP buttons
  assert.equal(convertCnyTextToUsd("¥299.00", rate), "$44.63");
  assert.equal(convertCnyTextToUsd("¥164.00 ~ ¥254.00", rate), "$24.48 ~ $37.91");
  assert.equal(convertCnyTextToUsd("¥14.84-¥742.00", rate), "$2.21-$110.75");
  assert.equal(convertCnyTextToUsd("Per-OTP fees (¥10–30 each)", rate), "Per-OTP fees ($1.49–$4.48 each)");
  assert.equal(convertCnyTextToUsd("Requires top-ups (¥120–200+/yr)", rate), "Requires top-ups ($17.91–$29.85+/yr)");
  assert.equal(convertCnyTextToUsd("Free (¥0 / SMS)", rate), "Free ($0 / SMS)");
  assert.equal(convertCnyTextToUsd("¥0.00", rate), "$0.00");
  assert.equal(convertCnyTextToUsd("￥1,299.00", rate), "$193.88");
  assert.equal(convertCnyTextToUsd("CN¥10,000.00", rate), "$1,492.54");
  assert.equal(convertCnyTextToUsd("¥59 - 30d plan (¥59/30d renew)", rate), "$8.81 - 30d plan ($8.81/30d renew)");
  assert.equal(
    convertCnyTextToUsd(translateSample("结算下单 · 2项 · 10个 · ¥3.40"), rate),
    "Checkout · 2 items · 10 pcs · $0.51"
  );
  assert.equal(
    convertCnyTextToUsd(translateSample("已使用优惠券，立减 ¥15.00"), rate),
    "Coupon applied — saved $2.24"
  );
  assert.equal(
    convertCnyTextToUsd(translateSample("累计 ¥100 / ¥500，再消费 ¥400 可达 VIP2（20.0%）"), rate),
    "Total $14.93 / $74.63 — spend $59.70 more to reach VIP2 (20.0%)"
  );

  // Guard rails: never convert exchange-rate expressions or Japanese Yen
  assert.equal(convertCnyTextToUsd("1 USDT = ¥6.7", rate), "1 USDT = ¥6.7");
  assert.equal(convertCnyTextToUsd("Daily Binance C2C Rate: 1 USDT = ¥6.7", rate), "Daily Binance C2C Rate: 1 USDT = ¥6.7");
  assert.equal(convertCnyTextToUsd("JPY (¥)", rate), "JPY (¥)");
  assert.equal(convertCnyTextToUsd("¥5,000 JPY", rate), "¥5,000 JPY");
  assert.equal(convertCnyTextToUsd("¥1,000 日元", rate), "¥1,000 日元");

  // React JSX split text-node pairing (e.g. `<span>¥{amount}</span>`)
  assert.deepEqual(convertSplitCurrencyPair("¥", "26.93", rate), {
    nextPrefix: "$",
    nextNumeric: "4.02",
  });
  assert.deepEqual(convertSplitCurrencyPair("Paid ¥", "0.34", rate), {
    nextPrefix: "Paid $",
    nextNumeric: "0.05",
  });
  assert.equal(convertSplitCurrencyPair("1 USDT = ¥", "6.7", rate), null);
  assert.equal(convertSplitCurrencyPair("¥", "5000 JPY", rate), null);

  // Wiring contracts across backend rate service, public API, SettingsProvider, translator, checkout & SEO
  const rateService = read("lib/payments/storefront-usdt-rate.ts");
  assert.match(rateService, /fetchBinanceC2cUsdtCnyBuyRate/);
  assert.match(rateService, /fivemail_services/);
  assert.match(rateService, /loadLatestRechargeDailyRate/);
  assert.match(rateService, /deriveOrderUsdtRateFromMarket/);

  const publicSettingsRoute = read("app/api/settings/public/route.ts");
  assert.match(publicSettingsRoute, /resolveStorefrontUsdtRate/);
  assert.match(publicSettingsRoute, /usdt_display_rate/);
  assert.doesNotMatch(publicSettingsRoute, /usdt_rate_source/);

  const settingsProvider = read("components/settings/SettingsProvider.tsx");
  assert.match(settingsProvider, /setStorefrontUsdtRate/);

  const translator = read("lib/i18n/storefront-translator.ts");
  assert.match(translator, /data-no-currency-convert='true'/);
  assert.match(translator, /convertSplitCurrencyPair/);
  assert.match(translator, /Node\.COMMENT_NODE/);
  assert.match(translator, /useStorefrontUsdtRate/);

  const seo = read("lib/seo.ts");
  assert.match(seo, /const offerCurrency = locale === "en" \? "USD" : "CNY"/);

  const seoShell = read("components/products/ProductSeoShell.tsx");
  assert.match(seoShell, /resolveStorefrontUsdtRate/);
  assert.doesNotMatch(seoShell, /Binance C2C|formatStorefrontRateDisplay/);

  // Privacy contract: NEVER display internal exchange rate to customers anywhere on storefront
  const localeToggle = read("components/i18n/StorefrontLocaleToggle.tsx");
  assert.doesNotMatch(localeToggle, /formatStorefrontRateDisplay|useStorefrontUsdtRate|EN · \$/);

  const checkoutPanel = read("components/checkout/CheckoutPurchasePanel.tsx");
  assert.doesNotMatch(checkoutPanel, /checkout-en-usdt-rate-banner|Binance C2C|formatStorefrontRateDisplay/);

  const rechargeContent = read("components/account/AccountRechargeContent.tsx");
  assert.match(rechargeContent, /data-no-currency-convert="true"/);
  assert.doesNotMatch(rechargeContent, /formatStorefrontRateDisplay|Top-up input in CNY/);

  const orderPayment = read("components/payment/OrderPaymentPage.tsx");
  assert.match(orderPayment, /data-no-currency-convert="true"/);
  assert.doesNotMatch(orderPayment, /锁定汇率|1 USDT =|Settled in CNY/);

  const rechargePayment = read("components/payment/RechargePaymentPage.tsx");
  assert.doesNotMatch(rechargePayment, /锁定汇率|1 USDT =/);

  const underpaymentNotice = read("components/account/orders/Bep20UnderpaymentWalletCreditNotice.tsx");
  assert.doesNotMatch(underpaymentNotice, /冻结汇率/);

  const paymentCountdown = read("components/payment/PaymentCountdown.tsx");
  assert.doesNotMatch(paymentCountdown, /汇率已锁定/);

  const qrWidgets = read("components/payment/PaymentQrWidgets.tsx");
  assert.doesNotMatch(qrWidgets, /锁定本单汇率/);

  // New auto-refund, ticket optimistic UI, countdown & overpayment EN translations + USD conversion
  assert.equal(translateSample("14 分 59 秒"), "14m 59s");
  assert.equal(
    convertCnyTextToUsd(translateSample("超额 1.5 USDT，已入账 ¥10.05"), rate),
    "Overpaid 1.5 USDT — credited $1.50 to balance"
  );
  assert.equal(
    convertCnyTextToUsd(translateSample("已自动全额退回站内余额 ¥3.40"), rate),
    "Auto-refunded $0.51 to balance"
  );
  assert.equal(
    convertCnyTextToUsd(
      translateSample("当前暂时缺货，实付金额 ¥3.40 已自动全额退回您的站内余额，可直接换购其他商品。"),
      rate
    ),
    "This item is temporarily out of stock. $0.51 has been auto-refunded to your balance for other items."
  );
  assert.equal(
    translateSample("当前暂时缺货 · 已自动退回余额"),
    "Temporarily Out of Stock · Auto-Refunded to Balance"
  );
  assert.equal(
    translateSample("消息正在发送中，请稍候片刻再操作"),
    "Message is sending — please wait a moment"
  );
  assert.equal(translateSample("截图不能超过 10MB"), "Screenshot cannot exceed 10MB");
});

test("Wave 6 tutorial body EN dictionaries cover all 18 tutorials with zero leftover CJK and route-gated lazy loading", () => {
  const tutorialCombined = {
    ...TUTORIAL_BODY_APPLE_EN_MAP,
    ...TUTORIAL_BODY_SIM_EN_MAP,
    ...TUTORIAL_BODY_AI_EN_MAP,
    ...TUTORIAL_BODY_GOOGLE_EN_MAP,
    ...TUTORIAL_BODY_SOCIAL_MISC_EN_MAP,
  };
  assert.ok(Object.keys(tutorialCombined).length >= 1400, "Expected 1,400+ tutorial body EN entries");

  for (const [k, v] of Object.entries(tutorialCombined)) {
    assert.ok(typeof v === "string" && v.trim().length > 0, `Empty tutorial EN translation for: ${k}`);
    assert.doesNotMatch(v, /[\u4e00-\u9fff]/, `Leftover CJK in tutorial EN translation for "${k}": "${v}"`);
  }

  // Dynamic template expressions used in tutorials
  assert.equal(translateSample("已阅读 65%，点击回到顶部"), "65% read — click to scroll to top");
  assert.equal(translateSample("附加信息 2"), "Extra Info 2");
  assert.equal(translateSample("查看大图：图 1：登录入口"), "View full image: " + translateSample("图 1：登录入口"));
  assert.equal(translateSample("已复制 英文申诉模板"), "Copied " + translateSample("英文申诉模板"));
  assert.equal(translateSample("Apple ID正文"), "Apple ID Guide");

  // Route-gated lazy loader is wired in storefront-translator.ts
  const translatorSrc = read("lib/i18n/storefront-translator.ts");
  assert.match(translatorSrc, /loadTutorialBodyEnglishDictionaries/);
  assert.match(translatorSrc, /isTutorialPath/);
  assert.match(translatorSrc, /ensureTutorialDictionariesIfNeeded/);
});
