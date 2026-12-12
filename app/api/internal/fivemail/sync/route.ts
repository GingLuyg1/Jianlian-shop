import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { requireApiAdmin } from "@/lib/admin/api-auth";
import { fetchBinanceC2cUsdtCnyBuyRate } from "@/lib/providers/bitrefill/binance-c2c-rate.mjs";
import { invalidateStorefrontUsdtRateCache } from "@/lib/payments/storefront-usdt-rate";
import { FIVEMAIL_CATALOG_SEED } from "@/lib/providers/fivemail/catalog-seed";
import { fetchFivemailShopProductList, type FivemailShopProduct } from "@/lib/providers/fivemail/client";
import {
  computeFivemailRetailPrice,
  FIVEMAIL_DEFAULT_USDT_CNY_RATE,
} from "@/lib/providers/fivemail/pricing.mjs";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const API_OTP_PARENT_PRODUCT_SLUG = "api-otp-gmail-service";

function verifyInternalSecret(request: Request): boolean {
  const expected = String(process.env.INTERNAL_JOB_SECRET ?? "").trim();
  if (!expected) return false;
  const auth = String(request.headers.get("authorization") ?? "").trim();
  const headerSecret = String(request.headers.get("x-internal-job-secret") ?? "").trim();
  const candidate = auth.startsWith("Bearer ") ? auth.slice(7).trim() : headerSecret;
  const candidateBuf = Buffer.from(candidate, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (!candidate || candidateBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(candidateBuf, expectedBuf);
}

/**
 * 同步 5mail.io 目录定价与商品/SKU 桥接（供内部定时器或管理员调用）
 * - 自动拉取币安 C2C 实时 USDT/CNY 买入价并向上取整至 0.1
 * - 按规则重算全部项目：Instagram 维持原价（+0 U），其余 +0.01 U
 * - 自动维护 canonical `products` (api-otp-gmail-service) 与各项目 `product_skus`
 */
export async function POST(request: Request) {
  const rate = checkRateLimit("admin_write", `fivemail_sync:${getRequestSourceKey(request)}`);
  if (!rate.allowed) return rate.response!;

  const isInternal = verifyInternalSecret(request);
  if (!isInternal) {
    const adminCheck = await requireApiAdmin();
    if (!adminCheck.ok) {
      return NextResponse.json({ error: "无权执行同步操作" }, { status: 403 });
    }
  }

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return NextResponse.json({ error: "服务端配置未就绪" }, { status: 500 });
  }

  const priceOnly = isInternal && new URL(request.url).searchParams.get("syncStock") === "0";
  let usdtCnyRate = Number(process.env.CNY_USDT_FIXED_RATE ?? "");
  let rateSource = "env_fallback";
  if (!Number.isFinite(usdtCnyRate) || usdtCnyRate < 5 || usdtCnyRate > 10) {
    usdtCnyRate = FIVEMAIL_DEFAULT_USDT_CNY_RATE;
  }

  try {
    const live = await fetchBinanceC2cUsdtCnyBuyRate({ timeoutMs: 8000 });
    usdtCnyRate = live.roundedRate;
    rateSource = live.source;
  } catch {
    // Keep safe fallback rate
  }

  // 1. Ensure canonical parent product exists for unified order/payment pipeline
  let { data: parentProduct } = await service
    .from("products")
    .select("id")
    .eq("slug", API_OTP_PARENT_PRODUCT_SLUG)
    .maybeSingle();

  if (!parentProduct?.id) {
    const minPricing = computeFivemailRetailPrice({
      upstreamPriceUsd: 0.04,
      serviceCode: "g_api_chatgpt",
      usdtCnyRate,
    });
    const { data: created, error: createErr } = await service
      .from("products")
      .insert({
        name: "API 原生 Gmail 接码邮箱",
        slug: API_OTP_PARENT_PRODUCT_SLUG,
        short_description: "134+ 平台原生 Gmail API 自动并发出号，交付格式 邮箱----API，支持 Jianlian 自有中转一键实时取码",
        price: minPricing.sellPriceCny,
        stock: 0,
        status: "active",
        delivery_type: "automatic",
        has_skus: true,
        metadata: {
          supplier: "fivemail",
          fulfillment_source: "supplier",
          supplier_auto_purchase_enabled: true,
          api_otp_catalog: true,
          hidden_from_standard_catalog: true,
        },
      })
      .select("id")
      .single();
    if (createErr || !created?.id) {
      return NextResponse.json({ error: "初始化 API 接码主商品失败" }, { status: 500 });
    }
    parentProduct = created;
  }

  const parentProductId = String(parentProduct.id);
  const nowIso = new Date().toISOString();
  let syncedCount = 0;
  let skuSyncedCount = 0;
  let skuErrorCount = 0;

  let liveShopMap = new Map<string, FivemailShopProduct>();
  let liveStockSynced = false;
  try {
    const liveList = await fetchFivemailShopProductList("gmail-api", 8000);
    liveShopMap = new Map(liveList.map((entry) => [entry.code, entry]));
    liveStockSynced = liveShopMap.size > 0;
  } catch {
    // Fallback to existing DB stock when upstream list endpoint temporarily times out
  }

  const { data: knownServices, error: serviceReadError } = await service.from("fivemail_services").select("code");
  if (serviceReadError) return NextResponse.json({ ok: false }, { status: 503 });
  const knownCodes = new Set((knownServices ?? []).map(row => row.code));
  for (const item of FIVEMAIL_CATALOG_SEED) {
    const liveEntry = liveShopMap.get(item.code);
    const effectiveUpstreamPriceUsd =
      liveEntry && liveEntry.price > 0 ? liveEntry.price : item.upstreamPriceUsd;
    const effectiveStock = !priceOnly && liveEntry ? liveEntry.stock : undefined;
    const pricing = computeFivemailRetailPrice({
      upstreamPriceUsd: effectiveUpstreamPriceUsd,
      serviceCode: item.code,
      serviceName: item.name,
      usdtCnyRate,
    });

    const skuCode = `fivemail:${item.code}`;
    const skuMetadata = {
      supplier: "fivemail",
      fulfillment_source: "supplier",
      supplier_auto_purchase_enabled: true,
      supplier_product_id: item.code,
      supplier_sku: item.code,
      upstream_price_usd: pricing.upstreamPriceUsd,
      markup_usd: pricing.markupUsd,
      sell_price_usd: pricing.sellPriceUsd,
      exchange_rate: pricing.exchangeRate,
    };

    const { data: existingSku } = await service
      .from("product_skus")
      .select("id")
      .eq("product_id", parentProductId)
      .eq("sku_code", skuCode)
      .maybeSingle();

    let skuId: string | null = existingSku?.id ? String(existingSku.id) : null;
    if (skuId) {
      const { error: updateSkuErr } = await service
        .from("product_skus")
        .update({
          sku_title: item.name,
          combination_key: skuCode,
          price: pricing.sellPriceCny,
          ...(effectiveStock === undefined ? {} : { stock: effectiveStock }),
          status: "active",
          delivery_type: "automatic",
          sort_order: item.sortOrder,
          metadata: skuMetadata,
          updated_at: nowIso,
        })
        .eq("id", skuId);
      if (updateSkuErr) {
        skuErrorCount += 1;
      } else {
        skuSyncedCount += 1;
      }
    } else {
      const { data: insertedSku, error: insertSkuErr } = await service
        .from("product_skus")
        .insert({
          product_id: parentProductId,
          sku_code: skuCode,
          sku_title: item.name,
          combination_key: skuCode,
          price: pricing.sellPriceCny,
          stock: effectiveStock ?? 0,
          status: "active",
          delivery_type: "automatic",
          sort_order: item.sortOrder,
          metadata: skuMetadata,
        })
        .select("id")
        .single();
      if (insertSkuErr || !insertedSku?.id) {
        skuErrorCount += 1;
        skuId = null;
      } else {
        skuId = String(insertedSku.id);
        skuSyncedCount += 1;
      }
    }

    const { error: upsertErr } = await service.from("fivemail_services").upsert(
      {
        code: item.code,
        name: item.name,
        category: item.category,
        badge: item.badge,
        description: item.description,
        abbr: item.abbr,
        color: item.color,
        aliases: item.aliases,
        upstream_price_usd: pricing.upstreamPriceUsd,
        markup_usd: pricing.markupUsd,
        sell_price_usd: pricing.sellPriceUsd,
        exchange_rate: pricing.exchangeRate,
        sell_price_cny: pricing.sellPriceCny,
        ...(effectiveStock === undefined && knownCodes.has(item.code) ? {} : { stock: effectiveStock ?? 0 }),
        is_hot: Boolean(item.isHot),
        enabled: true,
        sort_order: item.sortOrder,
        product_id: parentProductId,
        sku_id: skuId,
        synced_at: nowIso,
        updated_at: nowIso,
      },
      { onConflict: "code" }
    );
    if (!upsertErr) syncedCount += 1;
    else skuErrorCount += 1;
  }

  // 2. 自动下线不在最新官方 5mail 真实列表中的旧短代码记录（保留历史订单外键引用）
  const activeCodes = new Set(FIVEMAIL_CATALOG_SEED.map((item) => item.code));
  const activeSkuCodes = new Set(FIVEMAIL_CATALOG_SEED.map((item) => `fivemail:${item.code}`));
  let retiredServicesCount = 0;
  let retiredSkusCount = 0;

  const { data: existingServices } = await service
    .from("fivemail_services")
    .select("code")
    .eq("enabled", true);
  const obsoleteServiceCodes = (existingServices ?? [])
    .map((row) => String(row.code))
    .filter((code) => !activeCodes.has(code));
  if (obsoleteServiceCodes.length > 0) {
    const { error: retireServiceErr } = await service
      .from("fivemail_services")
      .update({ enabled: false, updated_at: nowIso })
      .in("code", obsoleteServiceCodes);
    if (!retireServiceErr) retiredServicesCount = obsoleteServiceCodes.length;
  }

  const { data: existingSkus } = await service
    .from("product_skus")
    .select("id,sku_code")
    .eq("product_id", parentProductId)
    .eq("status", "active");
  const obsoleteSkuIds = (existingSkus ?? [])
    .filter((row) => !activeSkuCodes.has(String(row.sku_code ?? "")))
    .map((row) => String(row.id));
  if (obsoleteSkuIds.length > 0) {
    const { error: retireSkuErr } = await service
      .from("product_skus")
      .update({ status: "inactive", updated_at: nowIso })
      .in("id", obsoleteSkuIds);
    if (!retireSkuErr) retiredSkusCount = obsoleteSkuIds.length;
  }

  invalidateStorefrontUsdtRateCache();

  return NextResponse.json({
    ok: skuErrorCount === 0,
    syncedCount,
    skuSyncedCount,
    skuErrorCount,
    retiredServicesCount,
    retiredSkusCount,
    liveStockSynced: liveStockSynced && !priceOnly,
    usdtCnyRate,
    rateSource,
    parentProductId,
  });
}
