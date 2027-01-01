import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  classifyTigeraccItem,
  computeTigeraccPrice,
  normalizeTigeraccTitle,
  stripHtmlToText,
} from "../../scripts/ops/sync-tigeracc-full-catalog.mjs";
import { canSupplierAutoPurchase } from "../../lib/providers/core/supplier-router-core.mjs";

const root = process.cwd();

test("tigeracc is registered as a full_production auto-purchase supplier", () => {
  assert.equal(canSupplierAutoPurchase("tigeracc"), true);
});

test("computeTigeraccPrice enforces >=35% gross margin with NO 1.90 floor", () => {
  const low = computeTigeraccPrice(0.11);
  assert.equal(low.price, 0.17);
  assert.ok((low.price - low.cost) / low.price >= 0.35 - 1e-6);

  const penny = computeTigeraccPrice(0.01);
  assert.equal(penny.price, 0.02);
  assert.ok(penny.price < 1.9);

  const mid = computeTigeraccPrice(1.8);
  assert.equal(mid.price, 2.8);
  assert.ok((mid.price - mid.cost) / mid.price >= 0.35 - 1e-6);
  assert.ok(Number(mid.maxUnitCost) <= mid.price * 0.8 + 1e-6);
});

test("normalizeTigeraccTitle converts separators to ' 丨 ' and strips noise", () => {
  assert.equal(
    normalizeTigeraccTitle("美国 Instagram 账号 | 100+粉丝 | 含邮箱 | 2FA (A渠)"),
    "美国 Instagram 账号 丨 100+粉丝 丨 含邮箱 丨 2FA"
  );
  assert.equal(
    normalizeTigeraccTitle("Instagram 真实设备注册满10天🔥"),
    "Instagram 丨 真实设备注册满10天"
  );
  assert.ok(!normalizeTigeraccTitle("泰格5ee.ee测试 | 2FA").includes("5ee.ee"));
});

test("classifyTigeraccItem enforces exclusions, Steam filter, AI 4-brand filter, and other-services mapping", () => {
  assert.equal(classifyTigeraccItem({ title: "US" }, "AppleID", "老号").action, "skip");
  assert.equal(classifyTigeraccItem({ title: "5G" }, "海外 5G 移动代理 / VPN", "VPN").action, "skip");
  assert.equal(classifyTigeraccItem({ title: "eSIM" }, "eSIM 全球旅游流量卡", "eSIM").action, "skip");
  assert.equal(classifyTigeraccItem({ title: "TG会员" }, "Telegram 会员", "Telegram 会员").action, "skip");

  assert.equal(classifyTigeraccItem({ title: "Gift" }, "Steam", "Steam 美区礼品充值卡").action, "skip");
  assert.equal(classifyTigeraccItem({ title: "New" }, "Steam", "Steam 各国地区新号").subSlug, "steam");

  assert.equal(classifyTigeraccItem({ title: "GPT" }, "AI工具", "ChatGPT / OpenAI").action, "skip");
  assert.equal(classifyTigeraccItem({ title: "Cursor" }, "AI工具", "Cursor").subSlug, "cursor");
  assert.equal(classifyTigeraccItem({ title: "DS" }, "AI工具", "DeepSeek").subSlug, "deepseek");
  assert.equal(classifyTigeraccItem({ title: "11" }, "AI工具", "ElevenLabs").subSlug, "elevenlabs");
  assert.equal(classifyTigeraccItem({ title: "HF" }, "AI工具", "Higgsfield AI").subSlug, "higgsfield-ai");

  assert.equal(classifyTigeraccItem({ title: "WS" }, "WhatsApp 各国成品号", "WhatsApp").subName, "WhatsApp");
  assert.equal(classifyTigeraccItem({ title: "AWS" }, "海外云主机试用 / 开发者额度", "AWS").subName, "云主机试用");
  assert.equal(classifyTigeraccItem({ title: "NF" }, "Canva / Netflix / 海外效率会员", "NF").subName, "其他会员");
  assert.equal(classifyTigeraccItem({ title: "CC" }, "CapCut Pro 剪映国际版", "CC").subName, "CapCut");
  assert.equal(classifyTigeraccItem({ title: "Win" }, "Windows / Office 正版激活码", "Win").subName, "Windows系统");
  assert.equal(classifyTigeraccItem({ title: "SP" }, "Spotify Premium 音乐会员", "SP").subName, "Spotify");
  assert.equal(classifyTigeraccItem({ title: "补差价专用" }, "其他工具", "其他工具").action, "skip");
});

test("white-label sanitizers strip tigeracc, 5ee.ee, 泰格, 老虎网", () => {
  const cleaned = stripHtmlToText("<p>来自 TigerAcc (5ee.ee) 老虎网 泰格 说明</p>");
  assert.doesNotMatch(cleaned, /tigeracc|5ee\.ee|泰格|老虎网/i);
  const deliv = fs.readFileSync(path.join(root, "lib/orders/sanitize-customer-delivery.ts"), "utf8");
  assert.match(deliv, /5ee\\\.ee/);
  assert.match(deliv, /老虎网/);
});

test("tigeracc migration preserves transactional safety, ACL/security checks, and sku guard", () => {
  const sql = fs.readFileSync(path.join(root, "supabase/migrations/20270102020000_tigeracc_order_binding_freeze.sql"), "utf8");
  assert.match(sql, /begin;/i);
  assert.match(sql, /lock_timeout = '5s'/);
  assert.match(sql, /TIGERACC_CREATE_ORDER_SECURITY_DRIFT/);
  assert.match(sql, /TIGERACC_RELEASE_INVENTORY_SECURITY_DRIFT/);
  assert.match(sql, /'tigeracc'/);
});
