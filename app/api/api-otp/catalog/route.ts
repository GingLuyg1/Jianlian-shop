import { NextResponse } from "next/server";
import { FIVEMAIL_CATALOG_SEED } from "@/lib/providers/fivemail/catalog-seed";
import {
  getCachedFivemailBalance,
  isFivemailAutoPurchaseEnabled,
} from "@/lib/providers/fivemail/client";
import {
  computeFivemailRetailPrice,
  FIVEMAIL_DEFAULT_USDT_CNY_RATE,
} from "@/lib/providers/fivemail/pricing.mjs";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

function resolveConfiguredRate(): number {
  const fixed = Number(process.env.CNY_USDT_FIXED_RATE ?? "");
  return Number.isFinite(fixed) && fixed >= 5 && fixed <= 10
    ? fixed
    : FIVEMAIL_DEFAULT_USDT_CNY_RATE;
}

export async function GET(request: Request) {
  const rate = checkRateLimit("catalog_read", `api_otp_catalog:${getRequestSourceKey(request)}`);
  if (!rate.allowed) return rate.response!;

  const fallbackRate = resolveConfiguredRate();
  const autoPurchaseReady = isFivemailAutoPurchaseEnabled();
  const service = getSupabaseServiceRoleClient();
  const liveUpstreamBalance = autoPurchaseReady
    ? await getCachedFivemailBalance({ timeoutMs: 3000 })
    : null;
  const upstreamBalanceKnown = liveUpstreamBalance !== null;
  const upstreamBalanceOk = !upstreamBalanceKnown || liveUpstreamBalance >= 0.02;

  try {
    if (service) {
      const { data, error } = await service
        .from("fivemail_services")
        .select(
          "code,name,category,badge,description,abbr,color,aliases,upstream_price_usd,sell_price_usd,sell_price_cny,exchange_rate,stock,is_hot,sort_order,product_id,sku_id"
        )
        .eq("enabled", true)
        .order("sort_order", { ascending: true })
        .order("code", { ascending: true });

      if (!error && Array.isArray(data) && data.length > 0) {
        const items = data.map((row) => {
          const rawStock = Math.max(0, Number(row.stock ?? 0));
          const upstreamUnitUsd = Math.max(0.01, Number(row.upstream_price_usd ?? 0.04));
          const maxAffordableByBalance = upstreamBalanceKnown
            ? Math.floor((liveUpstreamBalance + 1e-9) / upstreamUnitUsd)
            : rawStock;
          const effectiveStock = upstreamBalanceKnown
            ? Math.max(0, Math.min(rawStock, maxAffordableByBalance))
            : rawStock;
          return {
            code: String(row.code),
            name: String(row.name),
            category: String(row.category || "cloud"),
            badge: String(row.badge || "Gmail API"),
            description: String(row.description || ""),
            abbr: String(row.abbr || String(row.code).slice(0, 2).toUpperCase()),
            color: String(row.color || "#df7334"),
            aliases: Array.isArray(row.aliases) ? row.aliases.map(String) : [],
            sellPriceUsd: Number(row.sell_price_usd ?? 0),
            sellPriceCny: Number(row.sell_price_cny ?? 0),
            exchangeRate: Number(row.exchange_rate ?? fallbackRate),
            stock: effectiveStock,
            isHot: Boolean(row.is_hot),
            productId: row.product_id ? String(row.product_id) : null,
            skuId: row.sku_id ? String(row.sku_id) : null,
          };
        });

        const availableCount = items.filter((item) => item.stock > 0).length;

        return NextResponse.json(
          {
            source: "database",
            autoPurchaseReady,
            upstreamBalanceOk,
            exchangeRate: items[0]?.exchangeRate ?? fallbackRate,
            totalCount: items.length,
            availableCount,
            updatedAt: new Date().toISOString(),
            items,
          },
          { headers: { "Cache-Control": "no-store, max-age=0" } }
        );
      }
    }
  } catch {
    // Graceful fallback to computed seed catalog before migration is executed.
  }

  const items = FIVEMAIL_CATALOG_SEED.map((item) => {
    const pricing = computeFivemailRetailPrice({
      upstreamPriceUsd: item.upstreamPriceUsd,
      serviceCode: item.code,
      serviceName: item.name,
      usdtCnyRate: fallbackRate,
    });
    return {
      code: item.code,
      name: item.name,
      category: item.category,
      badge: item.badge,
      description: item.description,
      abbr: item.abbr,
      color: item.color,
      aliases: item.aliases,
      sellPriceUsd: pricing.sellPriceUsd,
      sellPriceCny: pricing.sellPriceCny,
      exchangeRate: pricing.exchangeRate,
      stock: 999,
      isHot: Boolean(item.isHot),
      productId: null,
      skuId: null,
    };
  });

  return NextResponse.json(
    {
      source: "seed_preview",
      autoPurchaseReady,
      upstreamBalanceOk,
      exchangeRate: fallbackRate,
      totalCount: items.length,
      availableCount: items.filter((item) => item.stock > 0).length,
      updatedAt: new Date().toISOString(),
      items,
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
