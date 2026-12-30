/**
 * Idempotent batch generator for `products.metadata.en` (`name`, `short_description`, `description`).
 * Respects manual overrides (`metadata.en.manual_override === true`) so editors never lose hand-tuned copy.
 *
 * Usage:
 *   node scripts/ops/generate-product-en-metadata.mjs --dry-run
 *   node scripts/ops/generate-product-en-metadata.mjs --apply
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");

const APPLY = process.argv.includes("--apply");
const CJK_RE = /[\u3400-\u9FFF\uF900-\uFAFF]/;

function loadEnv() {
  for (const p of ["/www/jianlian-shop/.env.local", path.resolve(".env.local")]) {
    if (!fs.existsSync(p)) continue;
    const text = fs.readFileSync(p, "utf8");
    const env = {};
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
    return env;
  }
  return process.env;
}

const moduleCache = new Map();
function loadTs(relPath) {
  const full = path.resolve(process.cwd(), relPath.endsWith(".ts") ? relPath : `${relPath}.ts`);
  if (moduleCache.has(full)) return moduleCache.get(full).exports;
  const code = fs.readFileSync(full, "utf8");
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: full,
  });
  const mod = { exports: {} };
  moduleCache.set(full, mod);
  const localRequire = (spec) => {
    if (spec.startsWith(".")) return loadTs(path.relative(process.cwd(), path.resolve(path.dirname(full), spec)));
    if (spec.startsWith("@/")) return loadTs(spec.slice(2));
    return require(spec);
  };
  new Function("require", "module", "exports", outputText)(localRequire, mod, mod.exports);
  return mod.exports;
}

const { translateTextToEnglishSync } = loadTs("lib/i18n/en-ssr-translator.ts");

function cleanFallbackName(zhName, slug) {
  const en = translateTextToEnglishSync(zhName);
  if (en && !CJK_RE.test(en)) return en;
  const prettySlug = String(slug || "")
    .replace(/^bitrefill-|^sim-|^dig-/, "")
    .split("-")
    .filter(Boolean)
    .map((w) => (w.length <= 3 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
    .join(" ");
  return prettySlug || "Jianlian Digital Product";
}

function buildEnFields(product) {
  const name = cleanFallbackName(product.name, product.slug);
  const rawShort = translateTextToEnglishSync(product.short_description || "");
  const short_description =
    rawShort && !CJK_RE.test(rawShort)
      ? rawShort
      : `${name} — Verified digital product with instant or fast guided delivery on Jianlian Shop.`;
  const rawDesc = translateTextToEnglishSync(product.description || "");
  const description =
    rawDesc && !CJK_RE.test(rawDesc)
      ? rawDesc
      : `${name}. Curated global digital product with transparent pricing, secure checkout (USDT, Alipay, WeChat Pay, Balance), and 24/7 support on Jianlian Shop.`;
  return { name, short_description, description, manual_override: false, generated_at: new Date().toISOString() };
}

async function main() {
  const env = loadEnv();
  const sbUrl = env.NEXT_PUBLIC_SUPABASE_URL;
  const sbKey = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  if (!sbUrl || !sbKey) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY");
  }

  const sbFetch = async (p, opts = {}) => {
    const r = await fetch(`${sbUrl}/rest/v1/${p}`, {
      ...opts,
      headers: {
        apikey: sbKey,
        Authorization: `Bearer ${sbKey}`,
        "Content-Type": "application/json",
        ...(opts.headers || {}),
      },
    });
    const text = await r.text();
    if (!r.ok) throw new Error(`${opts.method || "GET"} ${p} (${r.status}): ${text}`);
    return text ? JSON.parse(text) : null;
  };

  const products = await sbFetch("products?status=eq.active&select=id,slug,name,short_description,description,metadata&limit=1000");
  let skippedManual = 0;
  let updated = 0;
  let cjkRemaining = 0;
  const samples = [];

  for (const p of products) {
    const existingEn = p.metadata?.en;
    if (existingEn && existingEn.manual_override === true) {
      skippedManual += 1;
      continue;
    }
    const en = buildEnFields(p);
    if (CJK_RE.test(en.name) || CJK_RE.test(en.short_description) || CJK_RE.test(en.description)) {
      cjkRemaining += 1;
    }
    if (samples.length < 8) {
      samples.push({ slug: p.slug, name: en.name });
    }
    if (APPLY) {
      const nextMeta = { ...(p.metadata || {}), en };
      await sbFetch(`products?id=eq.${p.id}`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ metadata: nextMeta }),
      });
    }
    updated += 1;
  }

  if (APPLY && updated > 0) {
    await sbFetch("admin_audit_logs", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        request_id: "ops-" + crypto.randomUUID(),
        action: "batch_generate_product_en_metadata",
        module: "products",
        target_type: "products",
        target_id: "active_catalog",
        resource_type: "products",
        resource_id: "active_catalog",
        actor_type: "system",
        result: "success",
        after_summary: { updated, skippedManual, cjkRemaining },
        metadata: { updated, skippedManual, cjkRemaining },
      }),
    });
  }

  console.log(JSON.stringify({ mode: APPLY ? "apply" : "dry-run", total: products.length, updated, skippedManual, cjkRemaining, samples }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
