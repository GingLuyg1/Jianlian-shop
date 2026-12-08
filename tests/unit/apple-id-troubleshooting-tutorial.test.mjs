import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("Apple ID troubleshooting tutorial uses renamed title, left-right layout with screenshot asset, and semantic hyperlinks without bare URLs", () => {
  const tutorialPage = read("app/tutorials/page.tsx");
  const verifyTutorial = read("components/account/AppleIdVerifyFailedTutorial.tsx");
  const giftCardTutorial = read("components/account/AppleIdGiftCardSubFailedTutorial.tsx");
  const details = read("components/checkout/CheckoutInlineProductDetails.tsx");

  // Renamed across navigation, header, and product detail cards
  assert.match(tutorialPage, /subTitle:\s*"Apple ID异常处理"/);
  assert.match(tutorialPage, /guide:\s*"verify-failed",\s*label:\s*"Apple ID异常处理"/);
  assert.match(tutorialPage, /renderSubGuideButton\("apple-verify-failed",\s*"Apple ID异常处理",\s*"Apple ID异常处理"/);
  assert.match(details, /title:\s*"Apple ID异常处理"/);

  // Screenshot asset exists on disk and is rendered in left-right layout
  const imageRel = "public/assets/tutorials/apple-id/apple-verify-unknown-error-iphone.jpg";
  assert.equal(fs.existsSync(path.join(root, imageRel)), true, "iPhone screenshot asset must exist");
  assert.match(verifyTutorial, /lg:grid-cols-\[260px_minmax\(0,1fr\)\]/);
  assert.match(verifyTutorial, /\/assets\/tutorials\/apple-id\/apple-verify-unknown-error-iphone\.jpg/);

  // Key troubleshooting sections included
  assert.match(verifyTutorial, /操作前自检：代理节点与 VPN 排查/);
  assert.match(verifyTutorial, /无 SIM 卡设备的网络与系统时间校准/);
  assert.match(verifyTutorial, /还原网络设置/);
  assert.match(verifyTutorial, /检查日期与时间/);
  assert.match(verifyTutorial, /检查设备风控与登录入口/);
  assert.match(verifyTutorial, /账户在 App Store 和 iTunes 中被禁用/);

  // Semantic hyperlinks only — no bare getsupport/account/support URL text
  assert.match(verifyTutorial, /<AppleLink href="https:\/\/getsupport\.apple\.com\/">苹果官方支持页面<\/AppleLink>/);
  assert.doesNotMatch(verifyTutorial, />https?:\/\//);
  assert.doesNotMatch(verifyTutorial, />getsupport\.apple\.com</);
  assert.doesNotMatch(giftCardTutorial, />https?:\/\/(?:getsupport|support)\.apple\.com/);
});
