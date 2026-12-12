import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { syncBitrefillCostsAndRates } from "@/lib/providers/bitrefill/cost-sync-service";
import { syncDajuProductStock } from "@/lib/providers/daju/stock-sync";
import { fetchFivemailShopProductList } from "@/lib/providers/fivemail/client";
import { FIVESIM_POPULAR_PRODUCTS } from "@/lib/providers/fivesim/pricing.mjs";
import { getCachedFivesimProductPrices } from "@/lib/providers/fivesim/client";
import { POST as syncMailPrices } from "@/app/api/internal/fivemail/sync/route";

const job = process.argv[2];
async function main() {
  const db = getSupabaseServiceRoleClient();
  if (!db || !process.env.INTERNAL_JOB_SECRET) throw new Error("config");
  if (job === "check") return { ready: true };
  if (job === "bitrefill" || job === "bitrefill-price") {
    const pricing = job === "bitrefill-price";
    const result = await syncBitrefillCostsAndRates(db, {
      mode: "apply", stockOnly: !pricing, syncStock: !pricing,
      updateRetailPrice: pricing, markupPercent: 13, maxPriceDriftPercent: 15,
      notifyOnAnomaly: pricing,
      // Fetch FX on schedule, then wait for the stock writer before loading SKU metadata.
      beforeCatalog: pricing ? async () => {
        await promisify(execFile)("/usr/bin/flock", ["-w", "1800", "/run/lock/jianlian-bitrefill-stock.lock", "true"]);
      } : undefined,
    });
    const failures = result.anomalies.filter(row => row.kind === "UPSTREAM_FETCH_FAILED").length;
    if (failures || !result.scannedSkus) process.exitCode = 1;
    return { checked: result.scannedSkus, changed: result.updatedSkus, failures };
  }
  if (job === "fivemail-price") {
    const response = await syncMailPrices(new Request("http://localhost/api/internal/fivemail/sync?syncStock=0", {
      method: "POST", headers: { "x-internal-job-secret": process.env.INTERNAL_JOB_SECRET },
    }));
    const result = await response.json();
    if (!response.ok || !result.ok || result.liveStockSynced !== false) throw new Error("price");
    return { priced: result.syncedCount };
  }
  if (job === "daju") {
    const ids = new Set<string>();
    for (const table of ["products", "product_skus"]) {
      for (let start = 0; ; start += 500) {
        const { data, error } = await db.from(table).select(table === "products" ? "id" : "id,product_id")
          .contains("metadata", { supplier: job }).order("id").range(start, start + 499);
        if (error) throw error;
        for (const row of data as unknown as { id: string; product_id?: string }[]) ids.add(row.product_id ?? row.id);
        if (data.length < 500) break;
      }
    }
    let updated = 0, failures = 0;
    for (const productId of Array.from(ids)) {
      try {
        const result = await syncDajuProductStock({ service: db, productId });
        updated += result.updated;
        if (!result.ok) failures++;
      } catch { failures++; }
    }
    if (failures || !updated) process.exitCode = 1;
    return { products: ids.size, updated, failures };
  }
  if (job === "fivemail") {
    const live = await fetchFivemailShopProductList("gmail-api", 8000);
    const levels = new Map(live.map(item => [item.code, item.stock]));
    if (!levels.size) throw new Error("catalog");
    const { data, error } = await db.from("fivemail_services").select("code,sku_id,stock,product_skus!inner(stock,metadata)").eq("enabled", true);
    if (error || !data.length) throw new Error("bindings");
    let updated = 0, missing = 0;
    for (const row of data) {
      const stock = levels.get(row.code);
      const sku = Array.isArray(row.product_skus) ? row.product_skus[0] : row.product_skus;
      if (stock === undefined || sku?.metadata?.supplier !== job || sku.metadata.supplier_product_id !== row.code) {
        missing++;
        continue;
      }
      if (stock !== sku.stock) {
        const write = await db.from("product_skus").update({ stock }).eq("id", row.sku_id)
          .eq("stock", sku.stock).select("id").single();
        if (write.error) { missing++; continue; }
      }
      if (stock !== row.stock) {
        const write = await db.from("fivemail_services").update({ stock }).eq("code", row.code)
          .eq("sku_id", row.sku_id).select("code").single();
        if (write.error) { missing++; continue; }
      }
      if (stock !== row.stock || stock !== sku.stock) updated++;
    }
    if (missing) process.exitCode = 1;
    return { checked: data.length, updated, missing };
  }
  if (job === "fivesim") {
    // Dynamic offers have no local SKUs. Check availability without reserving numbers.
    let available = 0, failures = 0;
    for (const { code } of FIVESIM_POPULAR_PRODUCTS) {
      try {
        const quotes = await getCachedFivesimProductPrices({ product: code, force: true });
        if (quotes.some(q => q.count > 0)) available++;
      } catch { failures++; }
      await delay(1200);
    }
    if (failures) process.exitCode = 1;
    return { checked: FIVESIM_POPULAR_PRODUCTS.length, available, failures };
  }
  throw new Error("unknown job");
}
main().then(result => console.log(job, result)).catch(() => {
  console.error("Supplier job failed", job);
  process.exitCode = 1;
});
