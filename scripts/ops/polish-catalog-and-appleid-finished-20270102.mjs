#!/usr/bin/env node
/**
 * One-shot idempotent catalog polish & Apple ID finished-account onboarding (2027-01-02):
 *   1. Merge `google` (352 products) into `gmail`, deactivate empty `google`, clean stale empty
 *      `[SUBCATEGORIES:...]` metadata on `instagram`, `tiktok`, `x`, `facebook`.
 *   2. Merge duplicate Telegram subcategories (preserving every product's original supplier & price).
 *   3. Assign official 80x80 SVG icons to all 18 newly covered categories + `price-diff-makeup`
 *      and set `other-services` L1 icon to `Layers`.
 *   4. Onboard the 6 owner-approved TigerAcc Apple ID finished-account products into
 *      `apple-id` / `成品账号` (#6088, #9504, #9505, #9516, #6089, #9513).
 *      STRICTLY skips #5107 (DD-351 Didipifa markup).
 *
 * Defaults to DRY-RUN. Pass `--apply --confirm-project=qvbovrvybirscaurwuov` to mutate Supabase.
 */
import crypto from "node:crypto";
import { signDujiaoNextRequest } from "../../lib/providers/xingxuan/signing.mjs";
import {
  computeTigeraccPrice,
  deterministicUuid,
  normalizeTigeraccTitle,
  pickLocalized,
  stripHtmlToText,
  TIGERACC_CATEGORY_ICON_MAP,
  TIGERACC_DEFAULT_BASE_URL,
  TIGERACC_MARGIN_PCT,
} from "./sync-tigeracc-full-catalog.mjs";

const APPROVED_APPLE_FINISHED_IDS = [6088, 9504, 9505, 6089, 9513];
const SKIPPED_DD_APPLE_IDS = new Set([5107]);
const SKIPPED_FORM_APPLE_IDS = new Set([9516]);
const SKIPPED_APPLE_FINISHED_REPORT = [
  { id: 5107, reason: "DD-351滴滴加价上游(保留滴滴直连)" },
  { id: 9516, reason: "上游要求必填联系电话表单(contact/phone)，防自动提卡卡单跳过" },
];

export const TG_SUBCATEGORY_MERGE_MAP = Object.freeze({
  "成品号「30天+」": "月/半年老号「30–180天+」",
  "成品号「180天+」": "月/半年老号「30–180天+」",
  "Telegram月/半年老号": "月/半年老号「30–180天+」",
  "成品号「365天+」": "1-2年老号「365天+」",
  "1-2年老号": "1-2年老号「365天+」",
  "会员成品号": "Telegram 会员号",
  "会员号": "Telegram 会员号",
  "TG协议+Tdata+API ｢一年+｣": "Telegram TDATA / 协议直登号",
  "Telegram TDATA / 协议直登号": "Telegram TDATA / 协议直登号",
});

export const TG_ORDERED_SUBCATEGORIES = [
  "成品号「0–30天」",
  "月/半年老号「30–180天+」",
  "1-2年老号「365天+」",
  "3-5年老号",
  "Telegram 会员号",
  "亚非新号",
  "欧美/热门新号",
  "混合老号",
  "双向号",
  "Telegram TDATA / 协议直登号",
];

function parseArgs(argv) {
  const apply = argv.includes("--apply");
  const confirmProject =
    argv.find((a) => a.startsWith("--confirm-project="))?.split("=")[1]?.trim() || "";
  return { apply, confirmProject };
}

function getProjectRef(supabaseUrl) {
  const m = String(supabaseUrl || "").match(/^https?:\/\/([a-z0-9-]+)\.supabase\.co/i);
  return m ? m[1] : "";
}

function createSbRest(url, key) {
  const base = url.replace(/\/+$/, "") + "/rest/v1";
  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
    Prefer: "return=representation",
  };
  return {
    async selectAll(path) {
      const out = [];
      for (let off = 0; ; off += 1000) {
        const sep = path.includes("?") ? "&" : "?";
        const res = await fetch(`${base}/${path}${sep}limit=1000&offset=${off}`, { headers });
        const txt = await res.text();
        if (!res.ok) throw new Error(`SB SELECT ${path} ${res.status}: ${txt.slice(0, 200)}`);
        const rows = JSON.parse(txt);
        out.push(...rows);
        if (rows.length < 1000) break;
      }
      return out;
    },
    async patch(path, body) {
      const res = await fetch(`${base}/${path}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify(body),
      });
      const txt = await res.text();
      if (!res.ok) throw new Error(`SB PATCH ${path} ${res.status}: ${txt.slice(0, 200)}`);
      return txt ? JSON.parse(txt) : null;
    },
    async upsert(table, rows, onConflict) {
      if (!rows.length) return [];
      const h = {
        ...headers,
        Prefer: "resolution=merge-duplicates,return=representation",
      };
      const out = [];
      for (let i = 0; i < rows.length; i += 50) {
        const slice = rows.slice(i, i + 50);
        const res = await fetch(`${base}/${table}?on_conflict=${encodeURIComponent(onConflict)}`, {
          method: "POST",
          headers: h,
          body: JSON.stringify(slice),
        });
        const txt = await res.text();
        if (!res.ok) throw new Error(`SB UPSERT ${table} ${res.status}: ${txt.slice(0, 200)}`);
        out.push(...(txt ? JSON.parse(txt) : []));
      }
      return out;
    },
  };
}

async function tigerGet(baseUrl, apiKey, apiSecret, pathWithQuery) {
  const fullPath = `/api/v1/upstream${pathWithQuery}`;
  const pathOnly = fullPath.split("?")[0];
  const timestamp = String(Math.floor(Date.now() / 1000));
  const { signature } = signDujiaoNextRequest({
    method: "GET",
    path: pathOnly,
    timestamp,
    rawBody: "",
    apiSecret,
  });
  const res = await fetch(`${baseUrl.replace(/\/+$/, "")}${fullPath}`, {
    method: "GET",
    headers: {
      "Dujiao-Next-Api-Key": apiKey,
      "Dujiao-Next-Timestamp": timestamp,
      "Dujiao-Next-Signature": signature,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(`TigerAcc GET ${pathWithQuery} failed HTTP ${res.status}`);
  }
  return data;
}

function buildEnglishAppleTitle(rawTitle, productId) {
  const s = String(rawTitle || "");
  if (/24小时网页取号|共享下载号/i.test(s)) {
    return `US Apple ID | Shared Shadowrocket Download Account (24h Web Access) #${productId}`;
  }
  if (/QuantumultX|圈X/i.test(s)) {
    return `US Apple ID | Dedicated Account with Quantumult X (2FA) #${productId}`;
  }
  if (/Stash/i.test(s)) {
    return `US Apple ID | Dedicated 20+ Year Account with Shadowrocket & Stash #${productId}`;
  }
  if (/Minecraft|我的世界/i.test(s)) {
    return `US Apple ID | Dedicated Account with Minecraft Purchased #${productId}`;
  }
  if (/Arcade/i.test(s)) {
    return `US Apple Arcade Subscription | Redeem Code or Dedicated Account #${productId}`;
  }
  if (/多地区.*小火箭|Shadowrocket/i.test(s)) {
    return `Multi-Region Apple ID | Dedicated Account with Shadowrocket Purchased #${productId}`;
  }
  return `Apple ID | Dedicated Purchased App Account #${productId}`;
}

function buildEnglishSkuTitle(sku, idx) {
  const spec = sku.spec_values && typeof sku.spec_values === "object"
    ? Object.values(sku.spec_values).map((v) => String(v || "").trim()).filter(Boolean).join(" / ")
    : "";
  if (spec && !/[\u4e00-\u9fff]/.test(spec)) return spec;
  return `Option ${idx + 1}`;
}

async function run() {
  const { apply, confirmProject } = parseArgs(process.argv.slice(2));
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const tigerBase = process.env.TIGERACC_API_BASE_URL || TIGERACC_DEFAULT_BASE_URL;
  const tigerKey = process.env.TIGERACC_API_KEY;
  const tigerSecret = process.env.TIGERACC_API_SECRET;
  const projectRef = getProjectRef(supabaseUrl);

  if (!supabaseUrl || !serviceKey || !tigerKey || !tigerSecret) {
    throw new Error("Missing required Supabase or TigerAcc environment variables");
  }
  if (apply && confirmProject !== projectRef) {
    throw new Error(`Refusing --apply: expected --confirm-project=${projectRef}`);
  }

  const sb = createSbRest(supabaseUrl, serviceKey);
  const cats = await sb.selectAll("categories?select=id,name,slug,parent_id,level,is_active,sort_order,icon,description");
  const bySlug = new Map(cats.map((c) => [c.slug, c]));

  const gmailCat = bySlug.get("gmail");
  const googleCat = bySlug.get("google");
  const tgCat = bySlug.get("telegram");
  const appleCat = bySlug.get("apple-id");
  const otherServicesCat = bySlug.get("other-services");
  if (!gmailCat || !tgCat || !appleCat || !otherServicesCat) {
    throw new Error("Required categories (gmail, telegram, apple-id, other-services) missing");
  }

  // 1. Google -> Gmail merge plan
  const googleProducts = googleCat
    ? await sb.selectAll(`products?select=id,slug,image_url,metadata&category_id=eq.${googleCat.id}`)
    : [];
  const gmailExisting = await sb.selectAll(`products?select=id,slug,image_url,metadata&category_id=eq.${gmailCat.id}`);
  const gmailSubSet = [];
  for (const p of [...gmailExisting, ...googleProducts]) {
    const sub = String(p.metadata?.subcategory || "").trim();
    if (sub && !gmailSubSet.includes(sub)) gmailSubSet.push(sub);
  }

  // 2. Telegram subcategory merge plan
  const tgProducts = await sb.selectAll(`products?select=id,slug,metadata&category_id=eq.${tgCat.id}`);
  const tgUpdates = [];
  const tgMergeCounts = {};
  for (const p of tgProducts) {
    const oldSub = String(p.metadata?.subcategory || "").trim();
    const mapped = TG_SUBCATEGORY_MERGE_MAP[oldSub];
    if (mapped && mapped !== oldSub) {
      tgUpdates.push({ id: p.id, oldSub, newSub: mapped, metadata: { ...(p.metadata || {}), subcategory: mapped } });
      const k = `${oldSub} -> ${mapped}`;
      tgMergeCounts[k] = (tgMergeCounts[k] || 0) + 1;
    }
  }

  // 3. Icon backfill plan for all active/sold_out products missing official SVG/image
  const catById = new Map(cats.map((c) => [c.id, c]));
  const allProducts = await sb.selectAll("products?select=id,slug,category_id,image_url,status&status=in.(active,sold_out)");
  const iconUpdates = [];
  const iconUpdateByCat = {};
  for (const p of allProducts) {
    if (p.slug === "price-diff-makeup") {
      if (p.image_url !== "/assets/service-price-diff.svg") {
        iconUpdates.push({ id: p.id, image_url: "/assets/service-price-diff.svg" });
        iconUpdateByCat["price-diff-makeup"] = (iconUpdateByCat["price-diff-makeup"] || 0) + 1;
      }
      continue;
    }
    const cur = String(p.image_url || "").trim();
    if (cur && !/jianlian-brand-logo/i.test(cur)) continue;
    const cat = catById.get(p.category_id);
    if (!cat) continue;
    const targetSlug = cat.slug === "google" ? "gmail" : cat.slug;
    const iconPath = TIGERACC_CATEGORY_ICON_MAP[targetSlug];
    if (iconPath) {
      iconUpdates.push({ id: p.id, image_url: iconPath });
      iconUpdateByCat[targetSlug] = (iconUpdateByCat[targetSlug] || 0) + 1;
    }
  }

  // 4. Stale category description cleanup plan
  const staleCatSlugs = ["instagram", "tiktok", "x", "facebook"];
  const staleCatCleanup = staleCatSlugs
    .map((s) => bySlug.get(s))
    .filter((c) => c && /\[SUBCATEGORIES:/i.test(c.description || ""));

  // 5. Fetch the 6 approved TigerAcc Apple ID finished-account products live
  const appleNewProducts = [];
  const appleNewSkus = [];
  const appleAudit = [];
  const nowIso = new Date().toISOString();

  for (const pid of APPROVED_APPLE_FINISHED_IDS) {
    if (SKIPPED_DD_APPLE_IDS.has(pid) || SKIPPED_FORM_APPLE_IDS.has(pid)) continue;
    const detail = await tigerGet(tigerBase, tigerKey, tigerSecret, `/products/${pid}`);
    const item = detail.data?.product || detail.product || detail.data || detail;
    if (!item || !item.id) throw new Error(`TigerAcc product #${pid} not found`);

    const ftype = String(item.fulfillment_type || "").toLowerCase();
    const formFields = Array.isArray(item.manual_form_schema)
      ? item.manual_form_schema
      : (item.manual_form_schema?.fields || []);
    if (!["auto", "upstream"].includes(ftype) || formFields.length > 0) {
      throw new Error(`GUARDRAIL: TigerAcc #${pid} is not pure auto-delivery (type=${ftype}, form=${formFields.length})`);
    }
    const rawTitle = pickLocalized(item.title, "zh");
    const title = normalizeTigeraccTitle(rawTitle, "Apple ID");
    const rawDesc = stripHtmlToText(pickLocalized(item.description, "zh"), 500);
    const rawContent = stripHtmlToText(pickLocalized(item.content, "zh"), 2000);
    const validSkus = (item.skus || []).filter((s) => {
      if (s.is_active === false) return false;
      const code = String(s.sku_code || "").toUpperCase();
      if (code.startsWith("DD-")) return false;
      const cost = Number(s.price_amount ?? s.price ?? item.price_amount ?? item.price ?? 0);
      return Number.isFinite(cost) && cost > 0;
    });
    if (validSkus.length === 0) {
      throw new Error(`GUARDRAIL: TigerAcc #${pid} has no valid non-DD SKUs`);
    }

    const prodUuid = deterministicUuid(`tigeracc:product:${pid}`);
    const prodSlug = `acct-apple-finished-${pid}`;
    let minPrice = Infinity;
    let totalStock = 0;

    for (let idx = 0; idx < validSkus.length; idx++) {
      const s = validSkus[idx];
      const pricing = computeTigeraccPrice(s.price_amount ?? s.price ?? item.price_amount ?? item.price);
      const stockStatus = String(s.stock_status || "").trim().toLowerCase();
      let safeStock = 0;
      if (["out_of_stock", "sold_out", "empty", "unavailable"].includes(stockStatus)) {
        safeStock = 0;
      } else if (stockStatus === "unlimited") {
        safeStock = 999;
      } else {
        const stockNum = Number(s.stock_quantity ?? s.stock ?? 0);
        safeStock = Number.isFinite(stockNum) && stockNum > 0 ? Math.trunc(stockNum) : 0;
      }
      minPrice = Math.min(minPrice, pricing.price);
      totalStock += safeStock;
      const specText = s.spec_values && typeof s.spec_values === "object"
        ? Object.values(s.spec_values).map((v) => String(v || "").trim()).filter(Boolean).join(" / ")
        : "";
      const skuTitle = validSkus.length === 1 ? "自动发货" : (specText || `规格 ${idx + 1}`);
      const skuUuid = deterministicUuid(`tigeracc:sku:${pid}:${s.id}`);
      const enSkuTitle = validSkus.length === 1 ? "Auto Delivery" : buildEnglishSkuTitle(s, idx);

      appleNewSkus.push({
        id: skuUuid,
        product_id: prodUuid,
        sku_code: `JL-AP-${pid}-${s.id}`,
        sku_title: skuTitle,
        combination_key: `tigeracc:${pid}:${s.id}`,
        price: pricing.price,
        stock: safeStock,
        status: safeStock > 0 ? "active" : "sold_out",
        delivery_type: "automatic",
        sort_order: (idx + 1) * 10,
        metadata: {
          supplier: "tigeracc",
          supplier_product_id: String(pid),
          supplier_sku: String(s.id),
          supplier_sku_code: s.sku_code || null,
          supplier_cost: String(pricing.cost),
          supplier_cost_currency: "CNY",
          supplier_currency: "CNY",
          supplier_max_unit_cost: pricing.maxUnitCost,
          supplier_min_unit_profit: pricing.minUnitProfit,
          supplier_min_margin_bps: pricing.minMarginBps,
          supplier_binding_status: "configured",
          supplier_auto_purchase_enabled: true,
          supplier_stock_snapshot: safeStock,
          supplier_stock_sync_status: "synced",
          supplier_stock_stale: false,
          supplier_stock_last_success_at: nowIso,
          fulfillment_source: "supplier",
          pricing_margin_pct: TIGERACC_MARGIN_PCT,
          subcategory: "成品账号",
          website_product_id: prodUuid,
          website_sku_id: skuUuid,
          en: { name: enSkuTitle },
        },
      });
    }

    const enTitle = buildEnglishAppleTitle(rawTitle, pid);
    appleNewProducts.push({
      id: prodUuid,
      category_id: appleCat.id,
      name: title,
      slug: prodSlug,
      short_description: rawDesc || `${title}，自动发货，质保首登。`,
      description: rawContent || rawDesc || `${title}\n下单后系统自动发货，请按说明登录使用，默认质保当天首登。`,
      image_url: "/assets/apple-id-icon.jpg",
      price: minPrice,
      stock: totalStock,
      has_skus: true,
      delivery_type: "automatic",
      status: totalStock > 0 ? "active" : "sold_out",
      sort_order: 500 + APPROVED_APPLE_FINISHED_IDS.indexOf(pid) * 10,
      metadata: {
        supplier: "tigeracc",
        supplier_product_id: String(pid),
        subcategory: "成品账号",
        pricing_margin_pct: TIGERACC_MARGIN_PCT,
        en: {
          name: enTitle,
          short_description: "Instant auto delivery · Dedicated Apple ID with purchased app",
          description: "Dedicated Apple ID with purchased app. Automated delivery upon payment. First-login warranty applies.",
        },
      },
    });
    appleAudit.push({ id: pid, slug: prodSlug, title, skuCount: validSkus.length, minPrice, totalStock });
  }

  const summary = {
    mode: apply ? "APPLY" : "DRY_RUN",
    projectRef,
    googleToGmailProducts: googleProducts.length,
    googleDeactivate: Boolean(googleCat && googleCat.is_active !== false),
    gmailSubcategories: gmailSubSet,
    telegramSubUpdates: tgUpdates.length,
    telegramMergeCounts: tgMergeCounts,
    staleCatCleanup: staleCatCleanup.map((c) => c.slug),
    iconBackfillTotal: iconUpdates.length,
    iconUpdateByCat,
    otherServicesIcon: "Layers",
    appleFinishedProducts: appleAudit,
    appleFinishedSkus: appleNewSkus.length,
    skippedAppleFinished: SKIPPED_APPLE_FINISHED_REPORT,
  };

  if (!apply) {
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  // Execute mutations safely
  // A. Merge Google -> Gmail & deactivate empty google
  if (googleProducts.length > 0) {
    await sb.patch(`products?category_id=eq.${googleCat.id}`, { category_id: gmailCat.id });
  }
  if (googleCat && googleCat.is_active !== false) {
    await sb.patch(`categories?id=eq.${googleCat.id}`, { is_active: false });
  }
  if (gmailSubSet.length > 0) {
    await sb.patch(`categories?id=eq.${gmailCat.id}`, {
      description: `Gmail / Google 邮箱账号 [SUBCATEGORIES:${gmailSubSet.join("|")}]`,
    });
  }

  // B. Merge duplicate Telegram subcategories (metadata.subcategory ONLY; zero supplier/price edits)
  for (const upd of tgUpdates) {
    await sb.patch(`products?id=eq.${upd.id}`, { metadata: upd.metadata });
  }
  await sb.patch(`categories?id=eq.${tgCat.id}`, {
    description: `Telegram 账号 [SUBCATEGORIES:${TG_ORDERED_SUBCATEGORIES.join("|")}]`,
  });

  // C. Clean stale empty [SUBCATEGORIES:...] from instagram/tiktok/x/facebook
  for (const c of staleCatCleanup) {
    const cleanedDesc = String(c.description || "").replace(/\s*\[SUBCATEGORIES:[^\]]*\]/gi, "").trim();
    await sb.patch(`categories?id=eq.${c.id}`, { description: cleanedDesc });
  }

  // D. Set L1 other-services icon + backfill product image_url in batches by icon path
  await sb.patch(`categories?id=eq.${otherServicesCat.id}`, { icon: "Layers" });
  const byIcon = new Map();
  for (const u of iconUpdates) {
    const arr = byIcon.get(u.image_url) || [];
    arr.push(u.id);
    byIcon.set(u.image_url, arr);
  }
  for (const [iconUrl, ids] of byIcon.entries()) {
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100);
      await sb.patch(`products?id=in.(${chunk.join(",")})`, { image_url: iconUrl });
    }
  }

  // E. Upsert 6 TigerAcc Apple ID finished-account products & SKUs
  await sb.upsert("products", appleNewProducts, "id");
  await sb.upsert("product_skus", appleNewSkus, "id");

  console.log(JSON.stringify({ APPLIED: true, ...summary }, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("polish-catalog-and-appleid-finished-20270102.mjs")) {
  run().catch((err) => {
    console.error("[POLISH_FAILED]", err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
