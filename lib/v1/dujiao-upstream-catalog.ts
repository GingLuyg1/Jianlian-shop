import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  ACG_MAX_ORDER_QUANTITY,
  loadAcgCatalogTree,
  uuidToStablePositiveInt,
} from "@/lib/shared-protocol/acg-faka-catalog";
import type { AgentPricingConfig } from "@/lib/v1/agent-pricing.mjs";

export type DujiaoUpstreamSkuDto = {
  id: number;
  sku_code: string;
  title: { "zh-CN": string };
  price_amount: string;
  original_price: string;
  currency: "CNY";
  stock_status: "in_stock" | "out_of_stock";
  stock_quantity: number;
  is_active: boolean;
};

export type DujiaoUpstreamProductDto = {
  id: number;
  product_code: string;
  category_id: number;
  title: { "zh-CN": string };
  description: { "zh-CN": string };
  cover_url: string;
  price_amount: string;
  currency: "CNY";
  fulfillment_type: "auto";
  is_active: boolean;
  min_purchase_quantity: 1;
  max_purchase_quantity: number;
  sales_count: 0;
  skus: DujiaoUpstreamSkuDto[];
};

export type ResolvedDujiaoSkuTarget = {
  productCode: string;
  race: string;
  productTitle: string;
  skuTitle: string;
  unitPrice: string;
  stock: number;
  numericProductId: number;
  numericSkuId: number;
};

function parseIniCategoryPrices(configIni: unknown): Array<{ race: string; price: string }> {
  if (typeof configIni !== "string" || !configIni.trim()) return [];
  const lines = configIni.split(/\r?\n/);
  let inCategory = false;
  const out: Array<{ race: string; price: string }> = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("[")) {
      inCategory = line.toLowerCase() === "[category]";
      continue;
    }
    if (!inCategory) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const race = line.slice(0, eqIdx).trim();
    const price = line.slice(eqIdx + 1).trim();
    if (race && price) out.push({ race, price });
  }
  return out;
}

/**
 * Projects the existing white-label automatic-delivery ACG-Faka catalog pool
 * into Dujiao-Next 1.0 upstream protocol objects (single source of truth).
 */
export async function loadDujiaoUpstreamCatalog(
  service: SupabaseClient,
  options?: { pricingConfig?: AgentPricingConfig | null }
): Promise<{
  products: DujiaoUpstreamProductDto[];
  skuTargetsByNumericId: Map<number, ResolvedDujiaoSkuTarget>;
}> {
  const tree = await loadAcgCatalogTree(service, {
    includeManualAndShipping: false,
    pricingConfig: options?.pricingConfig ?? null,
  });
  const products: DujiaoUpstreamProductDto[] = [];
  const skuTargetsByNumericId = new Map<number, ResolvedDujiaoSkuTarget>();

  for (const cat of tree) {
    const categoryId = Number(cat.id ?? 0);
    const children = Array.isArray(cat.children) ? (cat.children as Array<Record<string, unknown>>) : [];
    for (const item of children) {
      const productCode = String(item.code ?? "").trim();
      if (!productCode) continue;
      const numericProductId = Number(item.id ?? uuidToStablePositiveInt(productCode));
      const productTitle = String(item.name ?? "标准商品");
      const description = String(item.description ?? "");
      const coverUrl = String(item.cover ?? "");
      const totalStock = Math.max(0, Math.trunc(Number(item.stock ?? 0) || 0));
      const minPrice = String(item.price ?? "0.00");

      const iniSkus = parseIniCategoryPrices(item.config);
      const skus: DujiaoUpstreamSkuDto[] = [];

      if (iniSkus.length > 0) {
        for (const entry of iniSkus) {
          const skuKey = `${productCode}::${entry.race}`;
          const numericSkuId = uuidToStablePositiveInt(skuKey);
          skus.push({
            id: numericSkuId,
            sku_code: skuKey,
            title: { "zh-CN": entry.race },
            price_amount: entry.price,
            original_price: entry.price,
            currency: "CNY",
            stock_status: totalStock > 0 ? "in_stock" : "out_of_stock",
            stock_quantity: totalStock,
            is_active: true,
          });
          skuTargetsByNumericId.set(numericSkuId, {
            productCode,
            race: entry.race,
            productTitle,
            skuTitle: entry.race,
            unitPrice: entry.price,
            stock: totalStock,
            numericProductId,
            numericSkuId,
          });
        }
      } else {
        const numericSkuId = uuidToStablePositiveInt(`${productCode}::default`);
        skus.push({
          id: numericSkuId,
          sku_code: productCode,
          title: { "zh-CN": "标准规格" },
          price_amount: minPrice,
          original_price: minPrice,
          currency: "CNY",
          stock_status: totalStock > 0 ? "in_stock" : "out_of_stock",
          stock_quantity: totalStock,
          is_active: true,
        });
        skuTargetsByNumericId.set(numericSkuId, {
          productCode,
          race: "",
          productTitle,
          skuTitle: "标准规格",
          unitPrice: minPrice,
          stock: totalStock,
          numericProductId,
          numericSkuId,
        });
      }

      products.push({
        id: numericProductId,
        product_code: productCode,
        category_id: categoryId,
        title: { "zh-CN": productTitle },
        description: { "zh-CN": description },
        cover_url: coverUrl,
        price_amount: minPrice,
        currency: "CNY",
        fulfillment_type: "auto",
        is_active: true,
        min_purchase_quantity: 1,
        max_purchase_quantity: ACG_MAX_ORDER_QUANTITY,
        sales_count: 0,
        skus,
      });
    }
  }

  return { products, skuTargetsByNumericId };
}
