import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Batch 8: browser-md5 implementation matches Node crypto MD5 byte-for-byte including UTF-8 Chinese", async () => {
  const src = read("lib/docs/browser-md5.ts");
  assert.match(src, /export function md5Hex/);
  assert.match(src, /export function computeAcgSignatureClient/);
  // Must stay strictly pure-browser (zero node:* imports, zero fetch/network calls).
  assert.doesNotMatch(src, /node:|fetch\(|XMLHttpRequest|localStorage|sessionStorage/);

  // Execute the pure TS helper by stripping lightweight type annotations in-memory.
  const jsBody = src
    .replace(/^\/\/.*$/gm, "")
    .replace(/: number\[\]/g, "")
    .replace(/: Record<string, string>/g, "")
    .replace(/: \{ signBase: string; sign: string \}/g, "")
    .replace(/: (number|string|void)/g, "")
    .replace(/new Array<number>\(/g, "new Array(");

  const modUrl = `data:text/javascript;base64,${Buffer.from(jsBody, "utf8").toString("base64")}`;
  const { md5Hex, computeAcgSignatureClient } = await import(modUrl);

  const samples = [
    "",
    "a",
    "abc",
    "message digest",
    "app_id=MCH_7034144F10&num=0&race=月付 规格A&shared_code=uuid-123&key=jl_live_testsecret",
  ];
  for (const s of samples) {
    const expected = crypto.createHash("md5").update(s, "utf8").digest("hex");
    assert.equal(md5Hex(s), expected, `MD5 mismatch for sample: ${s}`);
  }

  const res = computeAcgSignatureClient(
    {
      sign: "ignore-me",
      empty: "",
      num: "0",
      race: "月付 规格A",
      app_id: "MCH_7034144F10",
      shared_code: "uuid-123",
    },
    "jl_live_testsecret"
  );
  assert.equal(
    res.signBase,
    "app_id=MCH_7034144F10&num=0&race=月付 规格A&shared_code=uuid-123&key=jl_live_testsecret"
  );
  assert.equal(
    res.sign,
    crypto.createHash("md5").update(res.signBase, "utf8").digest("hex")
  );
});

test("Batch 8: api-v1-spec, /api-docs, and /account/api remove stale AcgFaka-unavailable claims and expose all 15 live endpoints", () => {
  const spec = read("lib/docs/api-v1-spec.ts");
  assert.match(spec, /export const LIVE_ACG_SHARED_ENDPOINTS/);
  assert.match(spec, /export const ACG_PREFLIGHT_CHECKLIST/);
  assert.match(spec, /LIVE PRODUCTION ENDPOINTS \(29 Endpoints\)/);
  assert.doesNotMatch(spec, /AcgFaka 货源 \/ 增强异步表单网关/);
  assert.doesNotMatch(spec, /AcgFaka form gateway \(not live\)/);
  assert.doesNotMatch(spec, /暂未对普通商户公网开放/);

  const client = read("components/docs/ApiDocsClient.tsx");
  assert.match(client, /AcgSharedDocsSection/);
  assert.match(client, /已开放接口（15 个公网在线接口）/);
  assert.match(client, /异次元 V3\.1\.2 一键接入/);
  assert.match(client, /acg:\s*"acg-shared"/);
  assert.doesNotMatch(client, /已开放接口（5 个公网在线接口）/);
  assert.doesNotMatch(client, /独角兽对接指南/);
  assert.doesNotMatch(client, /异次元（AcgFaka）与异步 Webhook 草案/);

  const section = read("components/docs/AcgSharedDocsSection.tsx");
  assert.match(section, /id="acg-shared"/);
  assert.match(section, /data-testid="acg-local-sign-debugger"/);
  assert.match(section, /纯浏览器本地计算 · 绝不上传或保存任何密钥/);
  assert.doesNotMatch(section, /fetch\(|XMLHttpRequest/);

  const accountApi = read("app/account/api/page.tsx");
  assert.match(accountApi, /已上线接口速查表（15 个生产接口）/);
  assert.match(accountApi, /异次元发卡 \(V3\.1\.2\) 零代码一键对接指南/);
  assert.doesNotMatch(accountApi, /异次元（AcgFaka）网关目前属于/);
  // Slimmed console should no longer repeat 4 giant inline REST response JSON walls.
  assert.doesNotMatch(accountApi, /EXAMPLE-PIN-XXXX-YYYY/);
});
