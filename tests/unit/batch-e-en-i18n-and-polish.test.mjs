import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  sanitizeCsvCell,
  maskExportEmail,
  formatOrderItemsSummaryForCsv,
} from "../../lib/reports/csv-export.mjs";
import { evaluateFivemailProfitGuard } from "../../lib/providers/fivemail/pricing.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "../..");

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function findDuplicateKeysInFile(relPath) {
  const src = readText(relPath);
  const re = /^\s*"((?:\\.|[^"\\])+)"\s*:/gm;
  const seen = new Set();
  const dups = [];
  let match;
  while ((match = re.exec(src)) !== null) {
    const key = match[1];
    if (seen.has(key)) dups.push(key);
    seen.add(key);
  }
  return dups;
}

test("Batch E i18n dictionaries contain all new Package C & storefront keys with zero duplicate keys", () => {
  const checks = [
    {
      file: "lib/i18n/dictionaries/api-otp-docs.ts",
      keys: [
        "登录后即可结算，当前所选项目与数量将自动保留",
        "已为您暂存选购配置，登录后自动恢复",
        "已恢复登录前的选购配置",
        "余额支付需先登录正式账号",
        "当前所选项目暂时缺货或分配失败，请刷新库存或更换其他项目重试",
        "复制 API",
        "全球接码需先登录（未收码自动退余额），已选通道将自动保留",
        "请先登录后再使用全球接码，已选通道将自动保留",
        "已恢复登录前所选接码通道",
        "请先阅读并勾选同意用户协议与退款政策",
        "退款政策",
        "刷新下一条短信",
        "当前所选通道暂无可用号码，请更换其他国家或运营商重试",
        "接码记录加载失败，请稍后重试",
        "检测到未收码超时订单已自动全额退回站内余额",
        "拉取短信失败，请检查网络后重试",
      ],
    },
    {
      file: "lib/i18n/dictionaries/account-promo.ts",
      keys: [
        "已暂存工单草稿，登录后自动恢复",
        "去登录并保留草稿",
        "已恢复工单内容，请重新选择图片或附件后再提交",
        "已恢复登录前暂存的工单草稿",
        "提示：提交工单需先登录正式账号，点击登录将自动暂存当前已填内容（已下单游客也可在订单查询页核验订单）。",
        "提交工单需先登录，当前填写内容将在点击登录或提交时自动暂存",
        "24 小时内回复",
        "客服专员将在 24 小时内核验回复，紧急情况请联系 Telegram 客服",
        "工单提交成功！客服团队将在 24 小时内为您回复。",
        "知道了",
        "上传图片 / PDF",
      ],
    },
    {
      file: "lib/i18n/dictionaries/checkout-payment.ts",
      keys: [
        "请输入密码。",
        "游客临时账号不支持直接登录，请注册正式账号。",
        "注册失败，请核对验证码和密码后重试。",
        "账号注册成功，请直接使用邮箱和密码登录。",
        "验证码已发送，重发前需重新验证",
        "请设置 8–72 位密码",
        "✓ 验证码已发送",
        "我已阅读并同意用户协议和隐私政策",
        "此邮箱不可用",
        "已拦截临时/一次性邮箱：",
        "验证并继续",
        "更换邮箱",
        "返回全球接码换通道",
        "返回邮箱接码换项目",
        "全球接码工作台",
        "收银台预计实付（含通道费）",
        "物流发货摘要",
        "查看交付详情 / 卡密",
        "英文收据",
        "创建支付会话",
        "预计实付",
        "商品本金",
        "预计手续费",
        "如有未发货或售后问题请直接联系本站客服，切勿点击账单「对订单有疑问」发起通道投诉。",
        "该订单已全额退款至站内余额，请勿继续转账。如已转账请联系在线客服提供订单号和 TxHash 核验。",
        "提交链上校验",
        "建议留 Telegram 用户名或微信方便客服对接（勿填密码或证件信息）",
        "请完成安全确认",
        "点击数字可手动输入数量",
        "（无手续费 · BSC / TRC）",
        "联系人工客服",
      ],
    },
  ];

  for (const { file, keys } of checks) {
    const src = readText(file);
    assert.deepEqual(
      findDuplicateKeysInFile(file),
      [],
      `${file} should have zero duplicate object keys`
    );
    for (const key of keys) {
      assert.ok(src.includes(`${JSON.stringify(key)}:`), `${file} missing key: ${key}`);
    }
  }
});

test("Batch E dynamic patterns cover status counts, stock badge, resend timer, and checkout summary", () => {
  const src = readText("lib/i18n/dynamic-patterns.ts");
  assert.ok(src.includes("全部\\s*\\((\\d+)\\)"));
  assert.ok(src.includes("全部订单\\s*\\((\\d+)\\)"));
  assert.ok(src.includes("等码\\s*\\((\\d+)\\)"));
  assert.ok(src.includes("已退款\\s*\\((\\d+)\\)"));
  assert.ok(src.includes("在库\\s*([\\d,]+)"));
  assert.ok(src.includes("(\\d+)s\\s*后重发"));
  assert.ok(src.includes("结算下单\\s*·\\s*(\\d+)项\\s*·\\s*(\\d+)个\\s*·\\s*¥([\\d.,]+)"));
});

test("Batch E CSV sanitizer blocks NUL-prefixed formulas, fixes fractional qty < 1, and masks multi-@ emails", () => {
  assert.equal(sanitizeCsvCell("\x00=1+1"), `"\'\x00=1+1"`);
  assert.equal(sanitizeCsvCell("\x00+CMD|' /C calc'!A0"), `"\'\x00+CMD|' /C calc'!A0"`);
  assert.equal(sanitizeCsvCell("\x00hello"), `"\'\x00hello"`);
  assert.equal(sanitizeCsvCell("  =SUM(A1)"), `"'  =SUM(A1)"`);
  assert.equal(sanitizeCsvCell("normal"), `"normal"`);

  assert.equal(
    formatOrderItemsSummaryForCsv([{ product_name: "Demo", quantity: 0.5 }]),
    "Demo × 1"
  );
  assert.equal(
    formatOrderItemsSummaryForCsv([{ product_name: "Demo", quantity: 2.9 }]),
    "Demo × 2"
  );
  assert.equal(
    formatOrderItemsSummaryForCsv([{ product_name: "Demo", quantity: 0 }]),
    "Demo × 1"
  );

  assert.equal(maskExportEmail("alice@evil.com@real.com"), "a***@real.com");
  assert.equal(maskExportEmail("alice@example.com"), "al***@example.com");
  assert.equal(maskExportEmail("ab@example.com"), "a***@example.com");
});

test("Batch E fivemail profit guard rejects abnormally small exchange rates (< 1)", () => {
  for (const rate of [0.00001, 0.5, 0.99, 0, -6.8]) {
    const res = evaluateFivemailProfitGuard({
      upstreamUnitUsd: 0.1,
      usdtCnyRate: rate,
      effectiveUnitPaidCny: 1.0,
    });
    assert.equal(res.allowed, false);
    assert.equal(res.code, "FIVEMAIL_COST_CHECK_INVALID");
  }

  const okRes = evaluateFivemailProfitGuard({
    upstreamUnitUsd: 0.1,
    usdtCnyRate: 6.8,
    effectiveUnitPaidCny: 0.75,
  });
  assert.equal(okRes.allowed, true);
  assert.equal(okRes.upstreamUnitCny, 0.68);

  const lossRes = evaluateFivemailProfitGuard({
    upstreamUnitUsd: 0.1,
    usdtCnyRate: 6.8,
    effectiveUnitPaidCny: 0.5,
  });
  assert.equal(lossRes.allowed, false);
  assert.equal(lossRes.code, "FIVEMAIL_COST_EXCEEDS_PAID_PRICE");
});

test("Batch E export routes enforce maxMatched early stop and audit denied 400 responses", () => {
  const querySrc = readText("lib/refunds/admin-refund-query.ts");
  assert.ok(querySrc.includes("maxMatched?: number"));
  assert.ok(querySrc.includes("exceededLimit = true"));

  const ordersExportSrc = readText("app/api/admin/orders/export/route.ts");
  assert.equal(
    (ordersExportSrc.match(/EXPORT_ROW_LIMIT_EXCEEDED/g) ?? []).length,
    2,
    "orders export should audit both row-limit denial paths"
  );

  const refundsExportSrc = readText("app/api/admin/refunds/export/route.ts");
  assert.ok(refundsExportSrc.includes("maxMatched: CSV_FILTERED_EXPORT_MAX_ROWS"));
  assert.equal(
    (refundsExportSrc.match(/EXPORT_ROW_LIMIT_EXCEEDED/g) ?? []).length,
    3,
    "refunds export should audit all three row-limit denial paths"
  );
  assert.ok(refundsExportSrc.includes("REFUND_SEARCH_TOO_BROAD"));
});
