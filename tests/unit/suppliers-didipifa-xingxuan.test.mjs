import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  EMPTY_BODY_MD5,
  XINGXUAN_CALLBACK_SIGN_PATH,
  signDujiaoNextRequest,
  verifyDujiaoNextCallbackSignature,
} from "../../lib/providers/xingxuan/signing.mjs";

function read(rel) {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

test("Dujiao-Next 1.0 signing uses empty-body MD5 and strips query string from path", () => {
  const secret = "test-secret-do-not-use-in-prod";
  const ts = "1793923200";
  const res = signDujiaoNextRequest({
    method: "get",
    path: "/api/v1/upstream/products?page=1&page_size=50",
    timestamp: ts,
    rawBody: "",
    apiSecret: secret,
  });

  assert.equal(res.bodyMd5, EMPTY_BODY_MD5);
  assert.equal(res.signString, `GET\n/api/v1/upstream/products\n${ts}\n${EMPTY_BODY_MD5}`);
  const expectedSig = crypto.createHmac("sha256", secret).update(res.signString, "utf8").digest("hex");
  assert.equal(res.signature, expectedSig);
});

test("Dujiao-Next 1.0 callback verification passes valid signature and rejects tampering or stale timestamp", () => {
  const apiKey = "demo-api-key";
  const secret = "demo-secret-key";
  const now = 1793923200;
  const rawBody = JSON.stringify({
    event: "order.fulfilled",
    order_id: 900002,
    downstream_order_no: "JL-DEMO-001",
    status: "delivered",
  });

  const { signature } = signDujiaoNextRequest({
    method: "POST",
    path: XINGXUAN_CALLBACK_SIGN_PATH,
    timestamp: String(now),
    rawBody,
    apiSecret: secret,
  });

  const okRes = verifyDujiaoNextCallbackSignature({
    apiKeyHeader: apiKey,
    timestampHeader: String(now),
    signatureHeader: signature,
    rawBody,
    expectedApiKey: apiKey,
    apiSecret: secret,
    nowUnixSeconds: now + 30,
  });
  assert.equal(okRes.ok, true);

  const tampered = verifyDujiaoNextCallbackSignature({
    apiKeyHeader: apiKey,
    timestampHeader: String(now),
    signatureHeader: signature,
    rawBody: rawBody.replace("delivered", "refunded"),
    expectedApiKey: apiKey,
    apiSecret: secret,
    nowUnixSeconds: now + 10,
  });
  assert.equal(tampered.ok, false);
  assert.equal(tampered.reason, "signature_mismatch");

  const stale = verifyDujiaoNextCallbackSignature({
    apiKeyHeader: apiKey,
    timestampHeader: String(now),
    signatureHeader: signature,
    rawBody,
    expectedApiKey: apiKey,
    apiSecret: secret,
    nowUnixSeconds: now + 120,
  });
  assert.equal(stale.ok, false);
  assert.equal(stale.reason, "timestamp_out_of_window");
});

test("didipifa and xingxuan suppliers are registered with super-admin guards and default-closed purchase gates", () => {
  const registry = read("components/admin/suppliers/supplier-ui-registry.ts");
  assert.match(registry, /code:\s*"didipifa"/);
  assert.match(registry, /code:\s*"xingxuan"/);

  const didipifaRoute = read("app/api/admin/suppliers/didipifa/route.ts");
  const xingxuanRoute = read("app/api/admin/suppliers/xingxuan/route.ts");
  assert.match(didipifaRoute, /getServerSuperAdminContext/);
  assert.match(xingxuanRoute, /getServerSuperAdminContext/);

  const didipifaClient = read("lib/providers/didipifa/client.ts");
  const xingxuanClient = read("lib/providers/xingxuan/client.ts");
  assert.match(didipifaClient, /import "server-only"/);
  assert.match(didipifaClient, /DIDIPIFA_AUTO_PURCHASE_ENABLED/);
  assert.match(xingxuanClient, /import "server-only"/);
  assert.match(xingxuanClient, /XINGXUAN_AUTO_PURCHASE_ENABLED/);
  assert.match(xingxuanClient, /Dujiao-Next-Signature/);

  // P1-4: 星选AI 绑定路由、单品库存查询与定时只读库存同步脚本均已对齐
  assert.match(xingxuanRoute, /resource === "stock"/);
  const xingxuanBindingRoute = read("app/api/admin/suppliers/xingxuan/bindings/[productId]/route.ts");
  assert.match(xingxuanBindingRoute, /getServerSuperAdminContext/);
  assert.match(xingxuanBindingRoute, /bind_xingxuan_supplier/);
  assert.match(xingxuanBindingRoute, /unbind_xingxuan_supplier/);
  const xingxuanSync = read("scripts/ops/sync-xingxuan-stock-snapshots.mjs");
  assert.match(xingxuanSync, /signDujiaoNextRequest/);
  assert.match(xingxuanSync, /supplier_stock_snapshot/);
});
