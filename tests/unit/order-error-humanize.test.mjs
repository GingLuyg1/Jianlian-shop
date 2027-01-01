import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { humanizeErrorMessage } from "../../lib/errors/humanize-error.mjs";

const root = process.cwd();

test("humanizeErrorMessage translates common English order RPC errors to clear Chinese", () => {
  assert.equal(
    humanizeErrorMessage("Selected SKU does not exist or is unavailable"),
    "当前所选规格已售罄或暂不可售，请刷新页面查看最新库存或更换其他项目",
  );
  assert.equal(
    humanizeErrorMessage("Selected product does not exist or is unavailable"),
    "当前商品已下架或暂不可售，请刷新页面后重试",
  );
  assert.equal(
    humanizeErrorMessage("SKU is required"),
    "请先选择有效的商品规格后再下单",
  );
  assert.equal(
    humanizeErrorMessage("Insufficient stock"),
    "当前商品库存不足，请减少购买数量或更换其他项目",
  );
  assert.equal(
    humanizeErrorMessage("Order creation failed. Please try again later."),
    "下单失败，请刷新页面后重试",
  );
});

test("orders API uses Chinese fallback error message instead of English default", () => {
  const source = fs.readFileSync(path.join(root, "app/api/orders/route.ts"), "utf8");
  assert.doesNotMatch(source, /Order creation failed\. Please try again later\./);
  assert.match(source, /下单失败，请刷新页面后重试/);
});

test("ApiOtpWorkspaceClient refreshes catalog stock automatically when order fails due to sold-out/unavailable SKU", () => {
  const source = fs.readFileSync(
    path.join(root, "components/api-otp/ApiOtpWorkspaceClient.tsx"),
    "utf8",
  );
  assert.match(source, /catalogSyncRef\.current\s*=\s*syncCatalog;/);
  assert.match(source, /\/售罄\|库存不足\|不可售\|规格\/\.test\(message\)/);
  assert.match(source, /void catalogSyncRef\.current\?\.\(true\);/);
});
