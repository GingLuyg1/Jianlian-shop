import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  ALIPAY_INVOICE_SITE_FEE_RATE,
  EXTERNAL_CASHIER_FEE_RATE,
  WECHAT_SITE_FEE_RATE,
  calculateEffectiveFeeRate,
  estimateExternalBuyerFee,
  expectedExternalCashierFeeRateForChannel,
  expectedSiteFeeRateForChannel,
} from "../../lib/payments/online-payment-policy.mjs";
import { resolveCheckoutFeeSummary } from "../../lib/checkout/stock-button-state.mjs";
import { SEO_RASTER_IMAGE_MAP } from "../../lib/seo-raster-manifest.mjs";
import {
  DEFAULT_OG_IMAGE_EN,
  DEFAULT_OG_IMAGE_ZH,
  isSvgOrDataSvgImageUrl,
  resolveSeoRasterImageForSvg,
  resolveStructuredDataProductImagePath,
} from "../../lib/seo-product-image.mjs";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function walkSvgAssets(dir, out = []) {
  const rasterDir = path.join(ROOT, "public", "assets", "seo-raster");
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (path.resolve(abs) === path.resolve(rasterDir)) continue;
      walkSvgAssets(abs, out);
      continue;
    }
    if (entry.isFile() && /\.svg$/i.test(entry.name)) {
      const rel = path.relative(path.join(ROOT, "public"), abs).replaceAll("\\", "/");
      out.push(`/${rel}`);
    }
  }
  return out.sort();
}

test("[P1-1] WeChat ¥70 compound fee rate (4.545% -> 4.55%) & ¥73.18 total are unified across policy, checkout, recharge, and QR cashier", () => {
  // Backend site fee rates remain strictly untouched
  assert.equal(WECHAT_SITE_FEE_RATE, 0.015);
  assert.equal(ALIPAY_INVOICE_SITE_FEE_RATE, 0.05);
  assert.equal(EXTERNAL_CASHIER_FEE_RATE, 0.03);

  const wxRate = calculateEffectiveFeeRate(WECHAT_SITE_FEE_RATE, EXTERNAL_CASHIER_FEE_RATE);
  assert.equal(wxRate.effectiveFeeRate, 0.04545);
  assert.equal(wxRate.effectiveFeePercent, 4.55);
  assert.equal(wxRate.effectiveFeePercentLabel, "4.55%");

  const invRate = calculateEffectiveFeeRate(ALIPAY_INVOICE_SITE_FEE_RATE, EXTERNAL_CASHIER_FEE_RATE);
  assert.equal(invRate.effectiveFeeRate, 0.0815);
  assert.equal(invRate.effectiveFeePercent, 8.15);
  assert.equal(invRate.effectiveFeePercentLabel, "8.15%");

  const aliRate = calculateEffectiveFeeRate(0, EXTERNAL_CASHIER_FEE_RATE);
  assert.equal(aliRate.effectiveFeeRate, 0.03);
  assert.equal(aliRate.effectiveFeePercentLabel, "3%");

  // ¥70 WeChat Pay exact compound math: ¥70.00 -> site ¥1.05 (¥71.05) -> SNPay 3% ¥2.13 -> total fee ¥3.18 -> cashier ¥73.18
  const wx70 = estimateExternalBuyerFee(
    "70.00",
    expectedSiteFeeRateForChannel("wechat"),
    expectedExternalCashierFeeRateForChannel("wechat")
  );
  assert.ok(wx70);
  assert.equal(wx70.principal, "70.00");
  assert.equal(wx70.siteFee, "1.05");
  assert.equal(wx70.apiPayable, "71.05");
  assert.equal(wx70.buyerFeeEstimate, "2.13");
  assert.equal(wx70.totalFeeEstimate, "3.18");
  assert.equal(wx70.cashierTotalEstimate, "73.18");
  assert.equal(wx70.effectiveFeeRate, 0.04545);
  assert.equal(wx70.effectiveFeePercentLabel, "4.55%");

  // Checkout summary matches policy identically (no ¥0.03 drift)
  const checkoutWx70 = resolveCheckoutFeeSummary({ paymentMethod: "wechat_pay", principal: 70 });
  assert.ok(checkoutWx70);
  assert.equal(checkoutWx70.totalFeeEstimate, "3.18");
  assert.equal(checkoutWx70.cashierTotalEstimate, "73.18");
  assert.equal(checkoutWx70.effectiveFeeRate, 0.04545);
  assert.equal(checkoutWx70.effectiveFeePercentLabel, "4.55%");
  assert.equal(checkoutWx70.totalFeePercent, 4.55);

  // Source contracts across all 4 display surfaces
  const feeSummarySrc = read("components/payments/ExternalCashierFeeSummary.tsx");
  assert.match(feeSummarySrc, /estimate\.effectiveFeePercentLabel/);
  assert.match(feeSummarySrc, /站内费.*收银台费.*综合约/);
  assert.doesNotMatch(feeSummarySrc, /\(resolvedSiteFeeRate \+ externalFeeRate\)/);

  const rechargeSrc = read("components/account/AccountRechargeContent.tsx");
  assert.match(rechargeSrc, /calculateEffectiveFeeRate/);
  assert.match(rechargeSrc, /effectiveFeePercentLabel/);
  assert.match(rechargeSrc, /4\.55%/);
  assert.doesNotMatch(rechargeSrc, /selectedChannel\?\.feeRate \?\? 0\) \+ externalFeeRate/);

  const qrWidgetsSrc = read("components/payment/PaymentQrWidgets.tsx");
  assert.match(qrWidgetsSrc, /estimateExternalBuyerFee/);
  assert.match(qrWidgetsSrc, /expectedSiteFeeRateForChannel/);
  assert.match(qrWidgetsSrc, /expectedExternalCashierFeeRateForChannel/);
  assert.doesNotMatch(qrWidgetsSrc, /principalNum \* \(1 \+ visual\.totalRate\)/);
  assert.doesNotMatch(qrWidgetsSrc, /totalRate:\s*0\.045/);
  assert.doesNotMatch(qrWidgetsSrc, /feePct:\s*"约 4\.5%"/);
});

test("[468 Cleanup] Every SVG under public/assets/ has a valid 800x800 PNG under public/assets/seo-raster/ and manifest stays 1:1", () => {
  const allSvgPaths = walkSvgAssets(path.join(ROOT, "public", "assets"));
  assert.ok(allSvgPaths.length >= 60, `Expected >= 60 SVG assets, found ${allSvgPaths.length}`);
  assert.equal(
    Object.keys(SEO_RASTER_IMAGE_MAP).length,
    allSvgPaths.length,
    "Manifest entry count must exactly match public/assets/**/*.svg count"
  );

  for (const svgPath of allSvgPaths) {
    const pngPath = SEO_RASTER_IMAGE_MAP[svgPath];
    assert.ok(pngPath, `Missing manifest mapping for ${svgPath}`);
    assert.match(pngPath, /^\/assets\/seo-raster\/.+\.png$/);
    assert.equal(resolveSeoRasterImageForSvg(svgPath), pngPath);
    assert.equal(resolveSeoRasterImageForSvg(`https://www.jianlian.shop${svgPath}?v=2#icon`), pngPath);

    const pngAbs = path.join(ROOT, "public", ...pngPath.slice(1).split("/"));
    assert.equal(fs.existsSync(pngAbs), true, `Raster PNG missing on disk: ${pngPath}`);
    const buf = fs.readFileSync(pngAbs);
    assert.equal(buf.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", `${pngPath} must have PNG magic header`);
    assert.equal(buf.readUInt32BE(16), 800, `${pngPath} width must be 800`);
    assert.equal(buf.readUInt32BE(20), 800, `${pngPath} height must be 800`);

    // Resolving every SVG via 4-tier resolver MUST hit L2 dedicated PNG and NEVER output .svg
    const resolved = resolveStructuredDataProductImagePath(svgPath, { slug: "any", name: "Any" }, "zh-CN");
    assert.equal(resolved, pngPath);
    assert.equal(isSvgOrDataSvgImageUrl(resolved), false);
  }
});

test("[468 Cleanup] 4-tier deterministic raster resolver enforces L1 -> L2 -> L3 -> L4 and NEVER outputs .svg or data:image/svg+xml", () => {
  // L1: Original PNG/JPG/WebP passes through unchanged
  assert.equal(
    resolveStructuredDataProductImagePath("/assets/ai-chatgpt-icon.jpg", { slug: "chatgpt-plus", name: "ChatGPT" }),
    "/assets/ai-chatgpt-icon.jpg"
  );
  assert.equal(
    resolveStructuredDataProductImagePath("https://cdn.example.com/item.png?w=800", { slug: "x", name: "X" }),
    "https://cdn.example.com/item.png?w=800"
  );

  // L2: Known public/assets SVG -> dedicated 800x800 PNG (even with query/hash/origin/uppercase)
  assert.equal(
    resolveStructuredDataProductImagePath("/assets/digital-gmail.svg?v=1", { slug: "gmail-old", name: "Gmail" }),
    "/assets/seo-raster/digital-gmail.png"
  );
  assert.equal(
    resolveStructuredDataProductImagePath("/assets/carriers/att.SVG", { slug: "att-pin", name: "AT&T" }),
    "/assets/seo-raster/carriers/att.png"
  );
  assert.equal(
    resolveStructuredDataProductImagePath("https://www.jianlian.shop/assets/flags/gb.svg", { slug: "uk-card", name: "UK" }),
    "/assets/seo-raster/flags/gb.png"
  );

  // L3: Unknown/external SVG or data:image/svg+xml or missing image -> category-level raster PNG/JPG
  assert.equal(
    resolveStructuredDataProductImagePath("https://thirdparty.example/badge.svg", { slug: "giffgaff-sim-blank", name: "Giffgaff 英国卡" }),
    "/assets/sim-uk-icon.png"
  );
  assert.equal(
    resolveStructuredDataProductImagePath("data:image/svg+xml;utf8,<svg></svg>", { slug: "us-sim", name: "美国实体卡" }, "zh-CN", "SIM 卡服务"),
    "/assets/sim-us-icon.png"
  );
  assert.equal(
    resolveStructuredDataProductImagePath("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=", { slug: "ai-pro", name: "Claude 会员" }, "en", "AI 会员"),
    "/assets/ai-claude-icon.jpg"
  );
  assert.equal(
    resolveStructuredDataProductImagePath("", { slug: "apple-usa", name: "美区 Apple 礼品卡" }, "zh-CN", "礼品卡"),
    "/assets/apple-gift-card-icon.jpg"
  );
  assert.equal(
    resolveStructuredDataProductImagePath("", { slug: "mystery-gift", name: "礼品卡" }, "zh-CN", "礼品卡"),
    "/assets/jianlian-brand-logo-v2.png"
  );
  assert.equal(
    resolveStructuredDataProductImagePath(null, { slug: "account-pro", name: "数字账号" }, "zh-CN", "数字账号"),
    "/assets/apple-id-icon.jpg"
  );

  // L4: Truly generic/unmatched product with SVG/data-SVG/empty -> bilingual default OG PNG
  assert.equal(
    resolveStructuredDataProductImagePath("data:image/svg+xml,<svg/>", { slug: "unknown-item", name: "未知商品" }, "zh-CN"),
    DEFAULT_OG_IMAGE_ZH
  );
  assert.equal(
    resolveStructuredDataProductImagePath("https://cdn.example.com/unknown.svg", { slug: "unknown-item", name: "Unknown Item" }, "en"),
    DEFAULT_OG_IMAGE_EN
  );

  // Hard invariant across adversarial SVG/data URI inputs
  const adversarialInputs = [
    "/assets/nonexistent.svg",
    "/assets/nonexistent.SVG?foo=bar#baz",
    "https://evil.example/icon.svg",
    "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>",
    "DATA:IMAGE/SVG+XML;base64,PHN2Zz4=",
    "  data: image/svg+xml;utf8,%3Csvg%3E ",
    "",
    null,
    undefined,
  ];
  for (const bad of adversarialInputs) {
    for (const locale of ["zh-CN", "en"]) {
      const out = resolveStructuredDataProductImagePath(bad, { slug: "generic", name: "Generic" }, locale);
      assert.equal(isSvgOrDataSvgImageUrl(out), false, `Output must never be SVG for input ${String(bad)}`);
      assert.doesNotMatch(out, /\.svg(?:$|[?#])/i);
      assert.doesNotMatch(out, /^data:\s*image\/svg\+xml/i);
    }
  }
});
