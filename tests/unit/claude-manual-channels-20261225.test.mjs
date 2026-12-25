import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  CLAUDE_MANUAL_DEFAULT_IMAGE_URL,
  CLAUDE_MANUAL_PRODUCTS,
  isClaudeManualVerificationProduct,
  isLegacyClaudeVerificationToRetire,
  resolveClaudeManualVariant,
} from "../../lib/products/claude-manual-catalog.mjs";
import { buildOrderSuccessGuide } from "../../lib/orders/order-success-guide.mjs";

const root = process.cwd();
const read = (relPath) => fs.readFileSync(path.join(root, relPath), "utf8");

test("CLAUDE_MANUAL_PRODUCTS defines exact 5 channels with white-label copy and exact prices/costs", () => {
  assert.equal(CLAUDE_MANUAL_PRODUCTS.length, 5);
  assert.equal(CLAUDE_MANUAL_DEFAULT_IMAGE_URL, "/assets/ai-claude-icon.jpg");

  const expected = [
    { slug: "claude-kyc-us", priceCny: 280, costCny: 200, region: "us", serviceKind: "kyc" },
    { slug: "claude-portal-us", priceCny: 440, costCny: 260, region: "us", serviceKind: "portal" },
    { slug: "claude-cvp-us", priceCny: 1300, costCny: 1000, region: "us", serviceKind: "cvp" },
    { slug: "claude-kyc-kr", priceCny: 80, costCny: 50, region: "kr", serviceKind: "kyc" },
    { slug: "claude-portal-kr", priceCny: 160, costCny: 100, region: "kr", serviceKind: "portal" },
  ];

  for (let i = 0; i < expected.length; i += 1) {
    const item = CLAUDE_MANUAL_PRODUCTS[i];
    assert.equal(item.slug, expected[i].slug);
    assert.equal(item.priceCny, expected[i].priceCny);
    assert.equal(item.costCny, expected[i].costCny);
    assert.equal(item.region, expected[i].region);
    assert.equal(item.serviceKind, expected[i].serviceKind);
    assert.equal(item.stock, 99);

    const combined = `${item.name} ${item.shortDescription} ${item.description}`;
    assert.doesNotMatch(combined, /ttzzaaww|拾光|卡密|自动发货/i, `Leak detected in ${item.slug}`);
  }
});

test("resolveClaudeManualVariant matches all 5 new channels and preserves legacy variants", () => {
  assert.equal(resolveClaudeManualVariant({ slug: "claude-kyc-us", name: "Claude KYC 美国渠道（真人人脸）" }), "kyc_us");
  assert.equal(resolveClaudeManualVariant({ slug: "claude-portal-us", name: "Claude 门户 美国渠道（真人人脸）" }), "portal_us");
  assert.equal(resolveClaudeManualVariant({ slug: "claude-cvp-us", name: "Claude CVP 美国渠道（真人人脸）" }), "cvp_us");
  assert.equal(resolveClaudeManualVariant({ slug: "claude-kyc-kr", name: "Claude 韩国渠道 KYC" }), "kyc_kr");
  assert.equal(resolveClaudeManualVariant({ slug: "claude-portal-kr", name: "Claude 韩国渠道 门户" }), "portal_kr");

  // Name heuristics fallback when slug missing
  assert.equal(resolveClaudeManualVariant({ name: "Claude CVP 美国渠道 (真人人脸)" }), "cvp_us");
  assert.equal(resolveClaudeManualVariant({ name: "Claude 门户 美国渠道 (真人人脸)" }), "portal_us");
  assert.equal(resolveClaudeManualVariant({ name: "Claude KYC 美国渠道 (真人人脸)" }), "kyc_us");
  assert.equal(resolveClaudeManualVariant({ name: "Claude 韩国渠道 门户" }), "portal_kr");
  assert.equal(resolveClaudeManualVariant({ name: "Claude 韩国渠道 KYC" }), "kyc_kr");

  // Legacy variants preserved
  assert.equal(resolveClaudeManualVariant({ slug: "claude-portal-verify-uu", name: "Claude 门户验证 UU远程" }), "portal_uu");
  assert.equal(resolveClaudeManualVariant({ slug: "claude-pro-premade-kyc-24h", name: "Claude Pro 已过 KYC 成品号" }), "pro_kyc_24h");
  assert.equal(resolveClaudeManualVariant({ slug: "claude-pro-premade-no-kyc", name: "Claude Pro 免KYC 成品号" }), "pro_no_kyc");
  assert.equal(resolveClaudeManualVariant({ slug: "claude-kyc-service", name: "Claude KYC 代过" }), "kyc");

  // Verification channel predicate
  assert.equal(isClaudeManualVerificationProduct({ slug: "claude-cvp-us" }), true);
  assert.equal(isClaudeManualVerificationProduct({ slug: "claude-kyc-kr" }), true);
  assert.equal(isClaudeManualVerificationProduct({ slug: "claude-pro-premade-no-kyc" }), false);
  assert.equal(isClaudeManualVerificationProduct({ slug: "claude-pro-premade-kyc-24h" }), false);
});

test("isLegacyClaudeVerificationToRetire only targets old active verification services and protects premade & new slugs", () => {
  assert.equal(isLegacyClaudeVerificationToRetire({ slug: "claude-kyc-service", name: "Claude KYC 代过", status: "active" }), true);
  assert.equal(isLegacyClaudeVerificationToRetire({ slug: "claude-portal-verify-uu", name: "Claude 门户验证 UU远程", status: "active" }), true);
  assert.equal(isLegacyClaudeVerificationToRetire({ slug: "legacy-kyc-item", name: "Claude KYC 旧版", status: "active" }), true);
  assert.equal(isLegacyClaudeVerificationToRetire({ slug: "claude-kyc-service", name: "Claude KYC 代过", status: "inactive" }), false);

  for (const spec of CLAUDE_MANUAL_PRODUCTS) {
    assert.equal(isLegacyClaudeVerificationToRetire({ slug: spec.slug, name: spec.name, status: "active" }), false);
  }
  assert.equal(isLegacyClaudeVerificationToRetire({ slug: "claude-pro-premade-kyc-24h", name: "Claude Pro 已过 KYC 成品号", status: "active" }), false);
  assert.equal(isLegacyClaudeVerificationToRetire({ slug: "claude-pro-premade-no-kyc", name: "Claude Pro 免KYC 成品号", status: "active" }), false);
  assert.equal(isLegacyClaudeVerificationToRetire({ slug: "giffgaff-sim-blank", name: "Giffgaff 白卡", status: "active" }), false);
});

test("ClaudeManualServiceDetails stays white-label, keeps exactly one openPublicSupport(), and renders key guides", () => {
  const src = read("components/checkout/CheckoutInlineProductDetails.tsx");
  const start = src.indexOf("export function ClaudeManualServiceDetails");
  const end = src.indexOf("function RechargeLink");
  assert.ok(start > 0 && end > start);
  const block = src.slice(start, end);

  assert.equal((block.match(/openPublicSupport\(\)/g) ?? []).length, 1);
  assert.doesNotMatch(block, /ttzzaaww|拾光|卡密|自动发货/i);
  assert.match(block, /大额支付指引（¥1300 档位/);
  assert.match(block, /支付限额温馨提示（¥440 档位）/);
  assert.match(block, /美国渠道验证当场秒封不收费/);
  assert.match(block, /5 分钟内秒封可退/);
  assert.match(block, /过完秒封可退/);
  assert.match(block, /尚未在 KYC 界面提前选择国家/);
  assert.match(block, /选区与验证类型判断指南/);
  assert.match(block, /切勿在订单备注或工单中发送证件照片/);
});

test("CheckoutPurchasePanel and order-success-guide wire tailored manual guidance for 5 new channels", () => {
  const panel = read("components/checkout/CheckoutPurchasePanel.tsx");
  assert.match(panel, /isClaudeManualVerificationProduct\(product\)/);
  assert.match(panel, /建议留 Telegram 用户名或微信方便客服对接（勿填密码或证件信息）/);

  const cvpGuide = buildOrderSuccessGuide({
    orderNo: "JLTEST001",
    productSlug: "claude-cvp-us",
    productName: "Claude CVP 美国渠道（真人人脸）",
    deliveryType: "manual",
  });
  assert.equal(cvpGuide.mode, "manual");
  assert.match(cvpGuide.manualScript, /JLTEST001/);
  assert.match(cvpGuide.warningText, /CVP/);

  const krPortalGuide = buildOrderSuccessGuide({
    orderNo: "JLTEST002",
    productSlug: "claude-portal-kr",
    productName: "Claude 韩国渠道 门户",
    deliveryType: "manual",
  });
  assert.equal(krPortalGuide.mode, "manual");
  assert.match(krPortalGuide.manualScript, /网易 UU 远程/);

  const krKycGuide = buildOrderSuccessGuide({
    orderNo: "JLTEST003",
    productSlug: "claude-kyc-kr",
    productName: "Claude 韩国渠道 KYC",
    deliveryType: "manual",
  });
  assert.equal(krKycGuide.mode, "manual");
  assert.match(krKycGuide.manualScript, /尚未提前选择国家/);
});

test("Ops upsert script enforces fail-closed project confirmation, 0600 backup, default active SKU binding, and never deletes products", () => {
  const script = read("scripts/ops/upsert-claude-manual-catalog-20261225.mjs");
  assert.match(script, /const PRODUCTION_PROJECT_REF = "qvbovrvybirscaurwuov";/);
  assert.match(script, /--confirm-project=/);
  assert.match(script, /0o600/);
  assert.match(script, /isLegacyClaudeVerificationToRetire/);
  assert.match(script, /applyVersionedCostToMetadata/);
  assert.match(script, /SUPABASE_SECRET_KEY/);
  assert.match(script, /slug\.ilike\.%claude%,name\.ilike\.%claude%/);
  assert.match(script, /has_skus:\s*true/);
  assert.doesNotMatch(script, /has_skus:\s*false/);
  assert.match(script, /\.from\("product_skus"\)/);
  assert.match(script, /existingClaudeProductSkus/);
  assert.match(script, /非预期 SKU 记录/);
  assert.doesNotMatch(script, /\.delete\(/);
});
