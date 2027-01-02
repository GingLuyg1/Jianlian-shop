#!/usr/bin/env node
/**
 * Controlled one-shot recovery script for owner-verified UNPAID Didipifa UNCERTAIN orders.
 *
 * Defaults to DRY-RUN (read-only balance + order + upstream price/stock checks).
 * Requires explicit `--apply --confirm-project=<ref> --orders=<no1,no2,...> --expected-balance=<bal> --note=<reason>`
 * to unlock UNCERTAIN (provider_order_code IS NULL) -> claim -> purchase -> record canonical outcome.
 *
 * NEVER prints plaintext cards/secrets or API tokens.
 */
import crypto from "node:crypto";
import { resolveEffectivePaidUnitCny } from "../../lib/providers/core/effective-paid-unit.mjs";
import { extractAllowlistedTgCodeUrls } from "../../lib/tg-code/upstream-parser.mjs";
import { encryptAgentSecret } from "../../lib/v1/agent-secret-crypto.mjs";

function parseArgs(argv) {
  const getVal = (prefix) => argv.find((a) => a.startsWith(prefix))?.slice(prefix.length).trim() || "";
  return {
    apply: argv.includes("--apply"),
    confirmProject: getVal("--confirm-project="),
    orders: getVal("--orders=")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    expectedBalance: getVal("--expected-balance="),
    note: getVal("--note="),
  };
}

function getProjectRef(url) {
  const m = String(url || "").match(/^https?:\/\/([a-z0-9-]+)\.supabase\.co/i);
  return m ? m[1] : "";
}

function createSb(url, key) {
  const base = url.replace(/\/+$/, "") + "/rest/v1";
  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
    Prefer: "return=representation",
  };
  return {
    async get(path) {
      const r = await fetch(`${base}/${path}`, { headers });
      const t = await r.text();
      if (!r.ok) throw new Error(`SB GET ${path} ${r.status}: ${t.slice(0, 200)}`);
      return JSON.parse(t);
    },
    async post(path, body) {
      const r = await fetch(`${base}/${path}`, { method: "POST", headers, body: JSON.stringify(body) });
      const t = await r.text();
      if (!r.ok) throw new Error(`SB POST ${path} ${r.status}: ${t.slice(0, 200)}`);
      return t ? JSON.parse(t) : [];
    },
    async patch(path, body) {
      const r = await fetch(`${base}/${path}`, { method: "PATCH", headers, body: JSON.stringify(body) });
      const t = await r.text();
      if (!r.ok) throw new Error(`SB PATCH ${path} ${r.status}: ${t.slice(0, 200)}`);
      return t ? JSON.parse(t) : [];
    },
    async rpc(fn, body) {
      const r = await fetch(`${base}/rpc/${fn}`, { method: "POST", headers, body: JSON.stringify(body) });
      const t = await r.text();
      if (!r.ok) throw new Error(`SB RPC ${fn} ${r.status}: ${t.slice(0, 240)}`);
      return t ? JSON.parse(t) : null;
    },
  };
}

async function didiReq(baseUrl, token, path, init = {}) {
  const url = `${baseUrl.replace(/\/+$/, "")}${path}`;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
    ...(init.body ? { "Content-Type": "application/json" } : {}),
  };
  const res = await fetch(url, {
    method: init.method || "GET",
    headers,
    body: init.body ? JSON.stringify(init.body) : undefined,
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`DIDIPIFA_INVALID_JSON on ${path} (HTTP ${res.status})`);
  }
  if (!res.ok || json?.success === false || (typeof json?.code === "number" && json.code !== 0 && json.code !== 200)) {
    throw new Error(`DIDIPIFA_ERROR on ${path} (HTTP ${res.status}, code=${json?.code ?? "unknown"})`);
  }
  return json.data ?? json;
}

function extractCards(orderObj) {
  const rec = orderObj && typeof orderObj === "object" ? orderObj : {};
  const list = rec.cards ?? rec.codes ?? rec.carmis ?? rec.kamis ?? rec.items ?? rec.secrets;
  if (Array.isArray(list)) {
    return list
      .map((e) => {
        if (typeof e === "string") return e.trim();
        if (!e || typeof e !== "object") return "";
        return String(e.card ?? e.code ?? e.content ?? e.carmi ?? e.secret ?? e.value ?? "").trim();
      })
      .filter(Boolean);
  }
  for (const k of ["card", "content", "carmi"]) {
    if (typeof rec[k] === "string" && rec[k].trim()) return [rec[k].trim()];
  }
  return [];
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const sbKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const didiBase = (process.env.DIDIPIFA_API_BASE_URL || "https://didipifa.net/api/v1").replace(/\/+$/, "");
  const didiToken = process.env.DIDIPIFA_API_TOKEN;
  const projectRef = getProjectRef(sbUrl);

  if (!sbUrl || !sbKey || !didiToken) throw new Error("Missing required Supabase or Didipifa env vars");
  if (args.orders.length === 0) throw new Error("Missing --orders=<orderNo1,orderNo2,...>");
  if (args.apply) {
    if (args.confirmProject !== projectRef) throw new Error(`Expected --confirm-project=${projectRef}`);
    if (!args.expectedBalance) throw new Error("Missing --expected-balance=<bal> for safety check");
    if (args.note.length < 4) throw new Error("Missing --note=<reason> (min 4 chars)");
    if (String(process.env.DIDIPIFA_AUTO_PURCHASE_ENABLED).toLowerCase() !== "true") {
      throw new Error("DIDIPIFA_AUTO_PURCHASE_ENABLED is not true");
    }
  }

  const sb = createSb(sbUrl, sbKey);
  const accBefore = await didiReq(didiBase, didiToken, "/account");
  const balanceBefore = Number(accBefore.balance ?? accBefore.account?.balance ?? NaN);
  if (!Number.isFinite(balanceBefore)) throw new Error("Unable to read numeric Didipifa balance");
  if (args.expectedBalance) {
    const exp = Number(args.expectedBalance);
    if (!Number.isFinite(exp) || Math.abs(balanceBefore - exp) > 0.01) {
      throw new Error(`BALANCE_MISMATCH: expected=${exp}, actual=${balanceBefore}. Aborting!`);
    }
  }

  const orders = await sb.get(
    `orders?select=id,order_no,user_id,status,payment_status,refund_status,total_amount,subtotal,discount_amount,addon_amount,customer_email&order_no=in.(${args.orders.join(",")})`
  );
  const orderMap = new Map(orders.map((o) => [o.order_no, o]));
  const report = [];

  for (const orderNo of args.orders) {
    const order = orderMap.get(orderNo);
    if (!order) throw new Error(`Order not found: ${orderNo}`);
    if (order.payment_status !== "paid" || ["cancelled", "expired", "refunded", "failed"].includes(order.status)) {
      throw new Error(`Order ${orderNo} state blocked: status=${order.status}, pay=${order.payment_status}`);
    }
    if (order.refund_status && order.refund_status !== "none") {
      throw new Error(`Order ${orderNo} has refund_status=${order.refund_status}`);
    }

    const items = await sb.get(
      `order_items?select=id,order_id,quantity,unit_price,line_total,delivery_status,product_snapshot&order_id=eq.${order.id}`
    );
    const reqs = await sb.get(
      `supplier_fulfillment_requests?select=id,order_item_id,supplier,supplier_product_id,supplier_sku,request_id,status,provider_order_code,last_error_code&order_id=eq.${order.id}`
    );
    if (items.length !== 1 || reqs.length !== 1) {
      throw new Error(`Order ${orderNo} expected 1 item & 1 supplier request, got ${items.length}/${reqs.length}`);
    }
    const item = items[0];
    const req = reqs[0];
    if (item.delivery_status === "delivered") {
      report.push({ orderNo, skipped: "already_delivered" });
      continue;
    }
    if (req.supplier !== "didipifa" || req.status !== "UNCERTAIN" || req.provider_order_code !== null) {
      throw new Error(`Order ${orderNo} req blocked: supplier=${req.supplier} status=${req.status} code=${req.provider_order_code}`);
    }

    const goodsId = Number(req.supplier_product_id);
    const qty = Number(item.quantity);
    const prod = await didiReq(didiBase, didiToken, `/goods/${goodsId}`);
    const g = prod.goods || prod;
    const liveCost = Number(g.price ?? g.actual_price ?? g.unit_price ?? NaN);
    const liveStock = Number(g.stock ?? g.in_stock ?? g.available_stock ?? g.carmi_count ?? 0);
    const maxUnitCost = Number(item.product_snapshot?.supplier_binding?.supplier_max_unit_cost ?? NaN);
    const paidBreakdown = resolveEffectivePaidUnitCny({ order, items, targetItem: item });
    const effectivePaidUnitCny = paidBreakdown.effectiveUnitPaidCny;
    const effectiveCap =
      effectivePaidUnitCny <= 0
        ? NaN
        : Number.isFinite(maxUnitCost) && maxUnitCost > 0
          ? Math.min(maxUnitCost, effectivePaidUnitCny)
          : effectivePaidUnitCny;
    if (!Number.isFinite(effectiveCap) || !Number.isFinite(liveCost) || liveCost <= 0 || liveCost > effectiveCap + 0.0001) {
      throw new Error(`Order ${orderNo} cost cap exceeded: liveCost=${liveCost}, cap=${effectiveCap}`);
    }
    if (liveStock < qty) {
      throw new Error(`Order ${orderNo} insufficient Didipifa stock: liveStock=${liveStock}, need=${qty}`);
    }

    if (!args.apply) {
      report.push({
        orderNo,
        mode: "DRY_RUN",
        goodsId,
        qty,
        liveCost,
        effectiveCap,
        liveStock,
        prevErr: req.last_error_code,
      });
      continue;
    }

    // 1. Conditional atomic unlock (only if still UNCERTAIN & provider_order_code IS NULL)
    const unlocked = await sb.patch(
      `supplier_fulfillment_requests?id=eq.${req.id}&status=eq.UNCERTAIN&provider_order_code=is.null`,
      {
        status: "FAILED",
        retryable: true,
        last_error_code: "ADMIN_FORCE_RETRY_UNLOCKED",
        updated_at: new Date().toISOString(),
      }
    );
    if (!Array.isArray(unlocked) || unlocked.length !== 1) {
      throw new Error(`Order ${orderNo} conditional unlock failed (concurrent modification?)`);
    }

    // 2. Canonical claim
    const claimRaw = await sb.rpc("claim_supplier_fulfillment", {
      p_supplier: "didipifa",
      p_order_id: order.id,
      p_order_item_id: item.id,
      p_request_id: req.request_id,
      p_supplier_product_id: String(goodsId),
      p_supplier_sku: req.supplier_sku || null,
      p_trigger_source: "admin_force_retry",
    });
    const claim = Array.isArray(claimRaw) ? claimRaw[0] : claimRaw;
    if (!claim || claim.action !== "PURCHASE" || !claim.attempt_token) {
      throw new Error(`Order ${orderNo} claim returned unexpected action: ${JSON.stringify(claim)}`);
    }

    // 3. Purchase from Didipifa
    let purchased;
    try {
      const pRes = await didiReq(didiBase, didiToken, "/orders", {
        method: "POST",
        body: {
          goods_id: goodsId,
          quantity: qty,
          request_id: req.request_id,
          ...(order.customer_email ? { notify_email: order.customer_email } : {}),
        },
      });
      purchased = pRes.order || pRes;
    } catch (buyErr) {
      await sb.rpc("record_supplier_fulfillment_outcome", {
        p_supplier: "didipifa",
        p_order_id: order.id,
        p_order_item_id: item.id,
        p_request_id: req.request_id,
        p_attempt_token: claim.attempt_token,
        p_status: "UNCERTAIN",
        p_retryable: true,
        p_error_code: String(buyErr?.message || "DIDIPIFA_RETRY_FAILED").slice(0, 80),
        p_provider_order_code: null,
        p_delivery_content: null,
        p_supplier_unit_price: null,
        p_supplier_total_price: null,
        p_trigger_source: "admin_force_retry",
      });
      throw buyErr;
    }

    const providerOrderCode = String(purchased.order_sn ?? purchased.sn ?? purchased.order_no ?? "").trim();
    const upstreamStatus = String(purchased.status ?? "").trim().toLowerCase();
    const cards = extractCards(purchased);

    if (["failed", "cancelled", "canceled", "refunded", "closed"].includes(upstreamStatus)) {
      await sb.rpc("record_supplier_fulfillment_outcome", {
        p_supplier: "didipifa",
        p_order_id: order.id,
        p_order_item_id: item.id,
        p_request_id: req.request_id,
        p_attempt_token: claim.attempt_token,
        p_status: "FAILED",
        p_retryable: false,
        p_error_code: `DIDIPIFA_ORDER_${upstreamStatus.toUpperCase()}`,
        p_provider_order_code: providerOrderCode || null,
        p_delivery_content: null,
        p_supplier_unit_price: null,
        p_supplier_total_price: null,
        p_trigger_source: "admin_force_retry",
      });
      throw new Error(`Order ${orderNo} Didipifa returned terminal status=${upstreamStatus}`);
    }

    if (upstreamStatus !== "completed" || !providerOrderCode || cards.length === 0) {
      await sb.rpc("record_supplier_fulfillment_outcome", {
        p_supplier: "didipifa",
        p_order_id: order.id,
        p_order_item_id: item.id,
        p_request_id: req.request_id,
        p_attempt_token: claim.attempt_token,
        p_status: "UNCERTAIN",
        p_retryable: true,
        p_error_code: upstreamStatus !== "completed" ? `DIDIPIFA_STATUS_${(upstreamStatus || "UNKNOWN").toUpperCase()}` : "DIDIPIFA_MISSING_CARDS_OR_SN",
        p_provider_order_code: providerOrderCode || null,
        p_delivery_content: null,
        p_supplier_unit_price: null,
        p_supplier_total_price: null,
        p_trigger_source: "admin_force_retry",
      });
      throw new Error(`Order ${orderNo} not completed (status=${upstreamStatus}, sn=${Boolean(providerOrderCode)}, cards=${cards.length})`);
    }
    const totalPrice = Number(purchased.amount ?? purchased.total_amount ?? liveCost * qty);
    const unitPrice = Number((totalPrice / qty).toFixed(4));
    const joinedCards = cards.join("\n");

    // 4. Canonical FULFILLED outcome
    await sb.rpc("record_supplier_fulfillment_outcome", {
      p_supplier: "didipifa",
      p_order_id: order.id,
      p_order_item_id: item.id,
      p_request_id: req.request_id,
      p_attempt_token: claim.attempt_token,
      p_status: "FULFILLED",
      p_retryable: false,
      p_error_code: null,
      p_provider_order_code: providerOrderCode,
      p_delivery_content: joinedCards,
      p_supplier_unit_price: unitPrice,
      p_supplier_total_price: Number(totalPrice.toFixed(4)),
      p_trigger_source: "admin_force_retry",
    });

    // 5. Idempotently create white-label TG-code proxies so upstream domains never leak to buyers.
    let tgProxyCreated = 0;
    const tgUrls = extractAllowlistedTgCodeUrls(joinedCards);
    if (tgUrls.length > 0) {
      const deliveries = await sb.get(
        `order_deliveries?select=id&order_id=eq.${order.id}&order_item_id=eq.${item.id}&delivery_status=eq.delivered&limit=1`
      );
      const deliveryId = deliveries?.[0]?.id;
      if (deliveryId) {
        const existingProxies = await sb.get(
          `delivery_link_proxies?select=upstream_url_sha256&order_delivery_id=eq.${deliveryId}`
        ).catch(() => []);
        const existingHashes = new Set((Array.isArray(existingProxies) ? existingProxies : []).map((r) => String(r.upstream_url_sha256 || "")));
        for (const u of tgUrls) {
          const sha = crypto.createHash("sha256").update(u.url, "utf8").digest("hex");
          if (existingHashes.has(sha)) continue;
          const token = crypto.randomBytes(16).toString("hex");
          const ciphertext = encryptAgentSecret(u.url);
          await sb.post("delivery_link_proxies", {
            token,
            order_id: order.id,
            order_delivery_id: deliveryId,
            provider_host: u.host,
            upstream_url_ciphertext: ciphertext,
            upstream_url_sha256: sha,
            phone_hint: u.phoneHint,
            status: "active",
          });
          existingHashes.add(sha);
          tgProxyCreated += 1;
        }
      }
    }

    // 6. Clear stale payment_sessions last_error
    await sb.patch(
      `payment_sessions?business_type=eq.order&business_id=eq.${order.id}&status=eq.paid`,
      { last_error: null }
    ).catch(() => undefined);

    report.push({
      orderNo,
      status: "FULFILLED",
      providerOrderCode,
      cardCount: cards.length,
      tgProxyCreated,
      unitPrice,
      totalPrice: Number(totalPrice.toFixed(4)),
    });
  }

  const accAfter = args.apply ? await didiReq(didiBase, didiToken, "/account") : accBefore;
  const balanceAfter = Number(accAfter.balance ?? accAfter.account?.balance ?? balanceBefore);

  console.log(
    JSON.stringify(
      {
        mode: args.apply ? "APPLY" : "DRY_RUN",
        projectRef,
        balanceBefore,
        balanceAfter,
        spentDelta: Number((balanceBefore - balanceAfter).toFixed(4)),
        note: args.note || null,
        report,
      },
      null,
      2
    )
  );
}

run().catch((err) => {
  console.error("[FORCE_RETRY_SCRIPT_FAILED]", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
