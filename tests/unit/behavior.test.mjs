import test from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
async function load(name) {
  const code = buildSync({
    entryPoints: ["lib/analytics/" + name + ".ts"],
    bundle: true,
    write: false,
    platform: "node",
    format: "esm",
  }).outputFiles[0].text;
  return import(
    "data:text/javascript;base64," + Buffer.from(code).toString("base64")
  );
}
const { report } = await load("report");
const { cleanPath, source } = await load("privacy");
const { identity } = await load("identity");
const iso = (i) => new Date(1700000000000 + i * 1000).toISOString();
function row(k, i, extra = {}) {
  return {
    v: "secret visitor",
    s: "secret session",
    t: iso(i),
    k,
    ...(k === "page"
      ? { path: "/?token=secret", device: "手机", ref: "www.google.com" }
      : { product: "p", title: "A", sku: "S", sku_id: "s", category: "卡" }),
    ...extra,
  };
}
const run = (a, filters = "") =>
  report(structuredClone(a), new URLSearchParams(filters), Date.parse(iso(20)));
const flow = ["page", "show", "click", "detail", "sku", "buy"].map((k, i) =>
  row(k, i),
);
const order = row("order", 6, {
  link: 7,
  paid: iso(7),
  amount: 20,
  currency: "CNY",
});
test("controlled paths, hosts and pseudonyms", () => {
  assert.equal(cleanPath("/en/products/secret?query=secret"), "/products/:id");
  assert.equal(cleanPath("/admin"), "");
  assert.equal(cleanPath("/account/orders/secret"), "/account/orders/:id");
  assert.equal(source("evilgoogle.com"), "其他外部");
  assert.equal(identity("input", "input"), null);
  const id = "00000000-0000-4000-8000-000000000001";
  assert.match(identity(id, id).visitor_key, /^anon:[a-f0-9]{64}$/);
});
test("same-order, same-SKU payment and product performance", () => {
  const d = run(
    [...flow, order].reverse(),
    "device=手机&source=google.com&category=卡&sku=S&entry=/",
  );
  assert.deepEqual(d.products[0], [
    "A",
    "卡",
    1,
    1,
    1,
    1,
    1,
    1,
    1,
    "CNY 20.00",
    "100.0%",
  ]);
  assert.deepEqual(
    d.session.map((x) => x[1]),
    [1, 1, 1, 1, 1],
  );
  assert.equal(d.details[0].seconds, 5);
  assert.ok(!JSON.stringify(d).includes("secret"));
  assert.equal(run(flow, "sku=missing").total, 0);
});
test("no stitching across sessions, SKUs or orders; include skips", () => {
  const d = run([
    ...flow,
    row("page", 7, { s: "other" }),
    { ...order, s: "other", t: iso(8), paid: iso(9) },
  ]);
  assert.deepEqual(d.metrics, [1, 2, 2]);
  assert.deepEqual(d.session[4].slice(1, 3), [0, 1]);
  assert.equal(d.visitor[0][1], 1);
  for (const bad of [{ sku_id: "other" }, { product: "other" }])
    assert.equal(run([...flow, { ...order, ...bad }]).visitor[4][1], 0);
  const other = { ...order, link: 8, product: "other" };
  assert.equal(
    run([...flow, { ...order, paid: null }, other]).visitor[4][1],
    0,
  );
});
test("historical pages and unpaid or late orders never fabricate conversions", () => {
  const legacy = run([
    row("page", 0, { device: null }),
    row("page", 1, { s: null, device: null }),
  ]);
  assert.deepEqual(legacy.metrics, [1, 2, 1]);
  assert.equal(legacy.visitor[0][1], 0);
  for (const paid of [null, iso(25)])
    assert.equal(run([...flow, { ...order, paid }]).products[0][8], 0);
});
