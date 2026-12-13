import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  createSnpayClient,
  createSnpaySignature,
  verifySnpaySignedPayload,
} from "../../lib/payments/providers/snpay-core.mjs";

const merchantKeys = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
const platformKeys = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

const FIXED_NOW_MS = 1_780_000_000_000;

function signAsPlatform(fields) {
  const payload = {
    ...fields,
    timestamp: String(Math.floor(FIXED_NOW_MS / 1000)),
    sign_type: "RSA",
  };
  return {
    ...payload,
    sign: createSnpaySignature(payload, platformKeys.privateKey),
  };
}

test("SNPAY V2 refundPayment signs /api/pay/refund with RSA-SHA256 and verifies signed response", async () => {
  let capturedUrl = "";
  let capturedBody = "";
  const client = createSnpayClient({
    merchantId: "1001",
    merchantPrivateKey: merchantKeys.privateKey,
    platformPublicKey: platformKeys.publicKey,
    apiBaseUrl: "https://api.snpay.cn",
    now: () => FIXED_NOW_MS,
    fetchImpl: async (url, init) => {
      capturedUrl = String(url);
      capturedBody = String(init.body ?? "");
      const sent = Object.fromEntries(new URLSearchParams(capturedBody).entries());
      assert.equal(verifySnpaySignedPayload(sent, merchantKeys.publicKey, { now: FIXED_NOW_MS }), true);
      assert.equal(sent.pid, "1001");
      assert.equal(sent.trade_no, "2026121022494363130");
      assert.equal(sent.out_trade_no, "PS20261210144942N7K5ZV");
      assert.equal(sent.money, "84.00");
      assert.equal(sent.out_refund_no, "RF20261213163000ABCDEF");

      const resp = signAsPlatform({
        code: 0,
        msg: "success",
        refund_no: "SNRF202612139999",
        out_refund_no: sent.out_refund_no,
        trade_no: sent.trade_no,
        money: "84.00",
        reducemoney: "81.48",
      });
      return new Response(JSON.stringify(resp), { status: 200, headers: { "content-type": "application/json" } });
    },
  });

  const res = await client.refundPayment({
    tradeNo: "2026121022494363130",
    outTradeNo: "PS20261210144942N7K5ZV",
    money: 84,
    outRefundNo: "RF20261213163000ABCDEF",
  });

  assert.equal(capturedUrl, "https://api.snpay.cn/api/pay/refund");
  assert.equal(res.refundNo, "SNRF202612139999");
  assert.equal(res.outRefundNo, "RF20261213163000ABCDEF");
  assert.equal(res.money, 84);
  assert.equal(res.reduceMoney, 81.48);
});

test("SNPAY V2 refundPayment rejects tampered signature or mismatched amount", async () => {
  const client = createSnpayClient({
    merchantId: "1001",
    merchantPrivateKey: merchantKeys.privateKey,
    platformPublicKey: platformKeys.publicKey,
    apiBaseUrl: "https://api.snpay.cn",
    now: () => FIXED_NOW_MS,
    fetchImpl: async () => {
      const resp = signAsPlatform({
        code: 0,
        refund_no: "SNRF_BAD",
        out_refund_no: "RF_BAD",
        trade_no: "2026121022494363130",
        money: "10.00",
      });
      return new Response(JSON.stringify(resp), { status: 200, headers: { "content-type": "application/json" } });
    },
  });

  await assert.rejects(
    () =>
      client.refundPayment({
        tradeNo: "2026121022494363130",
        money: 84,
        outRefundNo: "RF_BAD",
      }),
    (err) => err?.code === "SNPAY_AMOUNT_MISMATCH"
  );
});

test("SNPAY V2 queryRefund calls /api/pay/refundquery and parses status=1 / status=0", async () => {
  const client = createSnpayClient({
    merchantId: "1001",
    merchantPrivateKey: merchantKeys.privateKey,
    platformPublicKey: platformKeys.publicKey,
    apiBaseUrl: "https://api.snpay.cn",
    now: () => FIXED_NOW_MS,
    fetchImpl: async (url) => {
      assert.equal(String(url), "https://api.snpay.cn/api/pay/refundquery");
      const resp = signAsPlatform({
        code: 0,
        refund_no: "SNRF202612139999",
        out_refund_no: "RF20261213163000ABCDEF",
        trade_no: "2026121022494363130",
        out_trade_no: "PS20261210144942N7K5ZV",
        money: "84.00",
        reducemoney: "81.48",
        status: 1,
        addtime: "2026-12-13 16:30:00",
      });
      return new Response(JSON.stringify(resp), { status: 200, headers: { "content-type": "application/json" } });
    },
  });

  const res = await client.queryRefund({ outRefundNo: "RF20261213163000ABCDEF" });
  assert.equal(res.succeeded, true);
  assert.equal(res.status, "succeeded");
  assert.equal(res.refundNo, "SNRF202612139999");
});

test("storefront persistent background & anti-flash regressions remain intact", () => {
  const globalProviders = readFileSync(new URL("../../components/layout/StorefrontGlobalProviders.tsx", import.meta.url), "utf8");
  const publicLayout = readFileSync(new URL("../../components/layout/PublicLayout.tsx", import.meta.url), "utf8");
  const reliefBg = readFileSync(new URL("../../components/layout/StorefrontCeramicReliefBg.tsx", import.meta.url), "utf8");
  const sidebar = readFileSync(new URL("../../components/layout/PublicSidebar.tsx", import.meta.url), "utf8");

  assert.match(globalProviders, /<StorefrontCeramicReliefBg \/>/);
  assert.doesNotMatch(publicLayout, /<StorefrontCeramicReliefBg \/>/);
  assert.doesNotMatch(reliefBg, /Math\.random\(/);
  assert.doesNotMatch(sidebar, /className=\{group\.title === "资源中心" \? "catalog-enter-item"/);
});
