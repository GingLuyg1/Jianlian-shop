import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { DYNAMIC_EN_PATTERNS } from "../../lib/i18n/dynamic-patterns.ts";
import { CORE_UI_EN_MAP } from "../../lib/i18n/dictionaries/core-ui.ts";
import { CHECKOUT_PAYMENT_EN_MAP } from "../../lib/i18n/dictionaries/checkout-payment.ts";
import { ACCOUNT_PROMO_EN_MAP } from "../../lib/i18n/dictionaries/account-promo.ts";
import { TOOLS_TUTORIALS_EN_MAP } from "../../lib/i18n/dictionaries/tools-tutorials.ts";

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");

const combinedMap = {
  ...CORE_UI_EN_MAP,
  ...CHECKOUT_PAYMENT_EN_MAP,
  ...ACCOUNT_PROMO_EN_MAP,
  ...TOOLS_TUTORIALS_EN_MAP,
};

function translateSample(text) {
  const trimmed = text.trim();
  if (combinedMap[trimmed]) return combinedMap[trimmed];
  for (const rule of DYNAMIC_EN_PATTERNS) {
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

  const mobileMenu = read("components/layout/MobileMenu.tsx");
  assert.match(mobileMenu, /StorefrontLocaleToggle variant="drawer"/);

  const authScreen = read("components/auth/AuthScreen.tsx");
  assert.match(authScreen, /StorefrontLocaleToggle variant="auth"/);

  const forgotPwd = read("app/forgot-password/page.tsx");
  assert.match(forgotPwd, /StorefrontLocaleToggle variant="auth"/);

  const resetPwd = read("app/reset-password/page.tsx");
  assert.match(resetPwd, /StorefrontLocaleToggle variant="auth"/);
});
