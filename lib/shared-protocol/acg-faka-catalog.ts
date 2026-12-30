import "server-only";

import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  isB2bHiddenCatalogProduct,
  normalizeB2bDeliveryType,
  sanitizeB2bImageUrl,
  sanitizeB2bText,
} from "@/lib/v1/b2b-catalog-sanitizer.mjs";
import {
  MANUAL_FORM_MAX_ORDER_QUANTITY,
  resolveManualOrderFormSpec,
  type ManualOrderFormSpec,
} from "@/lib/v1/manual-order-form.mjs";

export const ACG_MAX_ORDER_QUANTITY = 50;
export const ACG_SHOP_NAME = "Jianlian";
const MAX_CATALOG_PRODUCTS = 500;
const ALLOWED_AUTO_SUPPLIERS = new Set(["xingxuan", "xiamuid", "didipifa"]);

export type AcgResolvedSkuOption = {
  skuId: string;
  raceName: string;
  unitPrice: number;
  stock: number;
  localStock: number;
  deliveryType: string;
  normalizedDeliveryType: "automatic" | "shipping" | "manual";
  manualFormSpec: ManualOrderFormSpec | null;
  isSupplierAuto: boolean;
  supplierBinding: Record<string, unknown> | null;
};

export type AcgResolvedProduct = {
  productId: string;
  stableId: number;
  categoryId: number;
  categoryName: string;
  name: string;
  description: string;
  cover: string;
  deliveryType: string;
  normalizedDeliveryType: "automatic" | "shipping" | "manual";
  manualFormSpec: ManualOrderFormSpec | null;
  hasSkus: boolean;
  isMultiSku: boolean;
  unitPrice: number;
  stock: number;
  localStock: number;
  isSupplierAuto: boolean;
  supplierBinding: Record<string, unknown> | null;
  skuOptions: AcgResolvedSkuOption[];
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function roundMoney(value: unknown): number {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Number(n.toFixed(2));
}

function toSafeInt(value: unknown): number {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.trunc(n);
}

/**
 * Deterministic 31-bit positive integer ID from a UUID/string so ACG-Faka
 * integer PK columns stay stable across repeated syncs.
 */
export function uuidToStablePositiveInt(raw: string): number {
  const digest = createHash("sha256").update(String(raw ?? ""), "utf8").digest();
  const num = digest.readUInt32BE(0) & 0x7fffffff;
  return num > 0 ? num : 1;
}

/**
 * Cleans a SKU title into a safe INI key (strips brackets, `=`, newlines, `#`, `;`).
 */
export function sanitizeRaceKey(raw: string, fallbackIndex: number): string {
  const cleaned = (sanitizeB2bText(raw) ?? "")
    .replace(/[\[\]=\r\n#;]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  return cleaned || `规格${fallbackIndex + 1}`;
}

export function isNonEmptyObject(value: unknown): boolean {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value) && Object.keys(value as Record<string, unknown>).length > 0;
}

export function requiresBuyerCustomInput(metadata: unknown): boolean {
  const meta = asRecord(metadata);
  if (meta.requires_buyer_input === true) return true;
  if (isNonEmptyObject(meta.supplier_inputs_mapping)) return true;
  if (Array.isArray(meta.required_inputs) && meta.required_inputs.length > 0) return true;
  if (isNonEmptyObject(meta.required_inputs)) return true;
  if (Array.isArray(meta.custom_fields) && meta.custom_fields.length > 0) return true;
  return false;
}

export function resolveSupplierAutoBinding(
  productId: string,
  productMeta: Record<string, unknown>,
  skuId: string | null,
  skuMeta: Record<string, unknown>
): Record<string, unknown> | null {
  const merged = { ...productMeta, ...skuMeta };
  const fulfillmentSource = String(merged.fulfillment_source ?? "").trim().toLowerCase();
  const supplier = String(merged.supplier ?? "").trim().toLowerCase();
  const autoEnabled = merged.supplier_auto_purchase_enabled === true;

  if (fulfillmentSource !== "supplier" || !supplier || !autoEnabled) {
    return null;
  }

  // Explicitly exclude live OTP suppliers from ACG-Faka shared catalog.
  if (supplier === "fivemail" || supplier === "fivesim") {
    return null;
  }

  const bitrefillEnabled =
    supplier === "bitrefill" && process.env.BITREFILL_REAL_PURCHASE_ENABLED === "true";
  if (!ALLOWED_AUTO_SUPPLIERS.has(supplier) && !bitrefillEnabled) {
    return null;
  }

  const supplierProductId = String(merged.supplier_product_id ?? "").trim();
  if (!supplierProductId) return null;

  const supplierSku = String(
    merged.supplier_sku ?? skuMeta.supplier_sku_id ?? productMeta.supplier_sku_id ?? ""
  ).trim();
  if ((supplier === "xingxuan" || supplier === "xiamuid") && !supplierSku) {
    return null;
  }

  return {
    fulfillment_source: "supplier",
    supplier,
    website_product_id: productId,
    website_sku_id: skuId,
    supplier_product_id: supplierProductId,
    supplier_sku: supplierSku || null,
    supplier_sku_id: skuMeta.supplier_sku_id ?? productMeta.supplier_sku_id ?? null,
    supplier_currency: String(merged.supplier_currency ?? "CNY").trim() || "CNY",
    supplier_max_unit_cost: merged.supplier_max_unit_cost ?? null,
    supplier_inputs_mapping: asRecord(
      skuMeta.supplier_inputs_mapping ?? productMeta.supplier_inputs_mapping
    ),
    supplier_auto_purchase_enabled: true,
  };
}

export function buildAcgConfigObject(options: AcgResolvedSkuOption[]): {
  category: Record<string, string>;
  category_factory: Record<string, string>;
} {
  const category: Record<string, string> = {};
  const categoryFactory: Record<string, string> = {};
  for (const opt of options) {
    const priceStr = opt.unitPrice.toFixed(2);
    category[opt.raceName] = priceStr;
    categoryFactory[opt.raceName] = priceStr;
  }
  return { category, category_factory: categoryFactory };
}

export function serializeAcgConfigIni(options: AcgResolvedSkuOption[]): string {
  if (options.length === 0) return "";
  const categoryLines = options.map((opt) => `${opt.raceName}=${opt.unitPrice.toFixed(2)}`);
  const factoryLines = options.map((opt) => `${opt.raceName}=${opt.unitPrice.toFixed(2)}`);
  return [`[category]`, ...categoryLines, `[category_factory]`, ...factoryLines].join("\n");
}

function buildUniqueRaceNames(rawNames: string[], ids: string[]): string[] {
  const used = new Set<string>();
  return rawNames.map((raw, idx) => {
    const base = sanitizeRaceKey(raw, idx);
    if (!used.has(base)) {
      used.add(base);
      return base;
    }
    const shortId = String(ids[idx] ?? idx).replace(/[^a-zA-Z0-9]/g, "").slice(0, 4) || String(idx + 1);
    let candidate = `${base}-${shortId}`;
    let counter = 2;
    while (used.has(candidate)) {
      candidate = `${base}-${shortId}-${counter}`;
      counter += 1;
    }
    used.add(candidate);
    return candidate;
  });
}

function chunkIds(ids: string[], size: number): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}

async function loadLocalAvailableCounts(
  service: SupabaseClient,
  productIds: string[]
): Promise<{
  byProductNoSku: Map<string, number>;
  bySkuId: Map<string, number>;
}> {
  const byProductNoSku = new Map<string, number>();
  const bySkuId = new Map<string, number>();
  if (productIds.length === 0) return { byProductNoSku, bySkuId };

  const nowIso = new Date().toISOString();
  const PAGE_SIZE = 1000;

  for (const batch of chunkIds(productIds, 60)) {
    let offset = 0;
    while (true) {
      const { data, error } = await service
        .from("digital_inventory")
        .select("product_id,sku_id,expires_at")
        .in("product_id", batch)
        .eq("status", "available")
        .is("order_id", null)
        .is("reserved_order_id", null)
        .range(offset, offset + PAGE_SIZE - 1);

      if (error) break;
      const rows = (data ?? []) as Array<{
        product_id?: string | null;
        sku_id?: string | null;
        expires_at?: string | null;
      }>;
      for (const row of rows) {
        if (row.expires_at && row.expires_at <= nowIso) continue;
        const pid = String(row.product_id ?? "");
        const sid = row.sku_id ? String(row.sku_id) : "";
        if (sid) {
          bySkuId.set(sid, (bySkuId.get(sid) ?? 0) + 1);
        } else if (pid) {
          byProductNoSku.set(pid, (byProductNoSku.get(pid) ?? 0) + 1);
        }
      }
      if (rows.length < PAGE_SIZE) break;
      offset += PAGE_SIZE;
    }
  }

  return { byProductNoSku, bySkuId };
}

function buildCommodityPayload(
  product: AcgResolvedProduct,
  options: { configAsObject: boolean }
): Record<string, unknown> {
  const config = product.isMultiSku
    ? options.configAsObject
      ? buildAcgConfigObject(product.skuOptions)
      : serializeAcgConfigIni(product.skuOptions)
    : options.configAsObject
      ? {}
      : "";

  const isManualOrShipping = product.normalizedDeliveryType !== "automatic";
  return {
    id: product.stableId,
    category_id: product.categoryId,
    name: product.name,
    description: product.description,
    cover: product.cover,
    price: product.unitPrice.toFixed(2),
    user_price: product.unitPrice.toFixed(2),
    factory_price: product.isMultiSku ? 0 : product.unitPrice,
    status: 1,
    code: product.productId,
    sort: 0,
    delivery_way: isManualOrShipping ? 1 : 0,
    delivery_type: product.normalizedDeliveryType,
    contact_type: 0,
    password_status: 0,
    coupon: 0,
    seckill_status: 0,
    seckill_start_time: null,
    seckill_end_time: null,
    draft_status: 0,
    draft_premium: 0,
    inventory_hidden: 0,
    only_user: 0,
    purchase_count: 0,
    widget:
      isManualOrShipping && product.manualFormSpec
        ? JSON.stringify(product.manualFormSpec.acgWidgets)
        : "[]",
    minimum: 1,
    maximum: isManualOrShipping ? MANUAL_FORM_MAX_ORDER_QUANTITY : ACG_MAX_ORDER_QUANTITY,
    config,
    stock: product.stock,
    tags: "",
    leave_message: isManualOrShipping
      ? product.normalizedDeliveryType === "shipping"
        ? "实体手机卡人工安排快递发出，请通过查单接口或 Webhook 获取物流单号。"
        : "人工处理完成后将通过查单接口与 Webhook 推送结果。"
      : "",
  };
}

function resolveProductEntry(
  row: Record<string, unknown>,
  categoriesById: Map<string, { name: string }>,
  skusByProductId: Map<string, Array<Record<string, unknown>>>,
  localCounts: { byProductNoSku: Map<string, number>; bySkuId: Map<string, number> },
  options?: { includeManualAndShipping?: boolean }
): AcgResolvedProduct | null {
  const includeManualAndShipping = options?.includeManualAndShipping !== false;
  const productId = String(row.id ?? "").trim();
  if (!productId) return null;
  if (String(row.status ?? "") !== "active") return null;
  if (isB2bHiddenCatalogProduct(row)) return null;

  const categoryIdRaw = String(row.category_id ?? "").trim();
  const category = categoryIdRaw ? categoriesById.get(categoryIdRaw) : undefined;
  if (!category) return null;

  const prodMeta = asRecord(row.metadata);
  const hasSkus = Boolean(row.has_skus);
  const rawSkus = hasSkus ? (skusByProductId.get(productId) ?? []) : [];

  const eligibleSkusRaw: Array<{
    skuId: string;
    rawTitle: string;
    unitPrice: number;
    stock: number;
    localStock: number;
    deliveryType: string;
    normalizedDeliveryType: "automatic" | "shipping" | "manual";
    manualFormSpec: ManualOrderFormSpec | null;
    isSupplierAuto: boolean;
    supplierBinding: Record<string, unknown> | null;
  }> = [];

  if (hasSkus) {
    for (const sku of rawSkus) {
      if (String(sku.status ?? "") !== "active") continue;
      const skuId = String(sku.id ?? "").trim();
      if (!skuId) continue;
      const skuMeta = asRecord(sku.metadata);
      const effDelivery = String(sku.delivery_type ?? row.delivery_type ?? "").trim();
      const normDelivery = normalizeB2bDeliveryType(effDelivery);

      const unitPrice = roundMoney(sku.price);
      if (unitPrice <= 0) continue;

      if (normDelivery === "automatic") {
        if (requiresBuyerCustomInput({ ...prodMeta, ...skuMeta })) continue;
        const binding = resolveSupplierAutoBinding(productId, prodMeta, skuId, skuMeta);
        const localStock = localCounts.bySkuId.get(skuId) ?? 0;
        const rawSkuStock = toSafeInt(sku.stock);
        const isSupplierAuto = binding !== null;
        const effectiveStock = isSupplierAuto ? Math.max(localStock, rawSkuStock) : localStock;

        eligibleSkusRaw.push({
          skuId,
          rawTitle: String(sku.sku_title ?? sku.sku_code ?? "标准规格"),
          unitPrice,
          stock: effectiveStock,
          localStock,
          deliveryType: effDelivery || "automatic",
          normalizedDeliveryType: "automatic",
          manualFormSpec: null,
          isSupplierAuto,
          supplierBinding: binding,
        });
      } else if (includeManualAndShipping) {
        const formSpec = resolveManualOrderFormSpec(row, sku);
        if (!formSpec) continue;
        eligibleSkusRaw.push({
          skuId,
          rawTitle: String(sku.sku_title ?? sku.sku_code ?? "标准规格"),
          unitPrice,
          stock: toSafeInt(sku.stock),
          localStock: 0,
          deliveryType: normDelivery,
          normalizedDeliveryType: normDelivery,
          manualFormSpec: formSpec,
          isSupplierAuto: false,
          supplierBinding: null,
        });
      }
    }

    if (eligibleSkusRaw.length === 0) return null;

    const uniqueNames = buildUniqueRaceNames(
      eligibleSkusRaw.map((s) => s.rawTitle),
      eligibleSkusRaw.map((s) => s.skuId)
    );
    const skuOptions: AcgResolvedSkuOption[] = eligibleSkusRaw.map((s, idx) => ({
      skuId: s.skuId,
      raceName: uniqueNames[idx],
      unitPrice: s.unitPrice,
      stock: s.stock,
      localStock: s.localStock,
      deliveryType: s.deliveryType,
      normalizedDeliveryType: s.normalizedDeliveryType,
      manualFormSpec: s.manualFormSpec,
      isSupplierAuto: s.isSupplierAuto,
      supplierBinding: s.supplierBinding,
    }));

    const minPrice = Math.min(...skuOptions.map((s) => s.unitPrice));
    const totalStock = skuOptions.reduce((sum, s) => sum + s.stock, 0);
    const totalLocalStock = skuOptions.reduce((sum, s) => sum + s.localStock, 0);
    const firstNonAuto = skuOptions.find((s) => s.normalizedDeliveryType !== "automatic");
    const productNormDelivery: "automatic" | "shipping" | "manual" = firstNonAuto
      ? firstNonAuto.normalizedDeliveryType
      : "automatic";

    return {
      productId,
      stableId: uuidToStablePositiveInt(productId),
      categoryId: uuidToStablePositiveInt(categoryIdRaw),
      categoryName: sanitizeB2bText(category.name) ?? "数字商品",
      name: sanitizeB2bText(String(row.name ?? "")) ?? "标准商品",
      description: sanitizeB2bText(String(row.description ?? "")) ?? "",
      cover: sanitizeB2bImageUrl(row.image_url, undefined, {
        name: String(row.name ?? ""),
        slug: String(row.slug ?? ""),
        categoryPath: category.name,
      }) ?? "",
      deliveryType: productNormDelivery,
      normalizedDeliveryType: productNormDelivery,
      manualFormSpec: firstNonAuto?.manualFormSpec ?? null,
      hasSkus: true,
      isMultiSku: true,
      unitPrice: roundMoney(minPrice),
      stock: totalStock,
      localStock: totalLocalStock,
      isSupplierAuto: skuOptions.some((s) => s.isSupplierAuto),
      supplierBinding: null,
      skuOptions,
    };
  }

  // Single-SKU product
  const effDelivery = String(row.delivery_type ?? "").trim();
  const normDelivery = normalizeB2bDeliveryType(effDelivery);
  const unitPrice = roundMoney(row.price);
  if (unitPrice <= 0) return null;

  if (normDelivery === "automatic") {
    if (requiresBuyerCustomInput(prodMeta)) return null;
    const binding = resolveSupplierAutoBinding(productId, prodMeta, null, {});
    const localStock = localCounts.byProductNoSku.get(productId) ?? 0;
    const rawProdStock = toSafeInt(row.stock);
    const isSupplierAuto = binding !== null;
    const effectiveStock = isSupplierAuto ? Math.max(localStock, rawProdStock) : localStock;

    return {
      productId,
      stableId: uuidToStablePositiveInt(productId),
      categoryId: uuidToStablePositiveInt(categoryIdRaw),
      categoryName: sanitizeB2bText(category.name) ?? "数字商品",
      name: sanitizeB2bText(String(row.name ?? "")) ?? "标准商品",
      description: sanitizeB2bText(String(row.description ?? "")) ?? "",
      cover: sanitizeB2bImageUrl(row.image_url, undefined, {
        name: String(row.name ?? ""),
        slug: String(row.slug ?? ""),
        categoryPath: category.name,
      }) ?? "",
      deliveryType: effDelivery || "automatic",
      normalizedDeliveryType: "automatic",
      manualFormSpec: null,
      hasSkus: false,
      isMultiSku: false,
      unitPrice,
      stock: effectiveStock,
      localStock,
      isSupplierAuto,
      supplierBinding: binding,
      skuOptions: [],
    };
  }

  if (!includeManualAndShipping) return null;
  const formSpec = resolveManualOrderFormSpec(row, null);
  if (!formSpec) return null;

  return {
    productId,
    stableId: uuidToStablePositiveInt(productId),
    categoryId: uuidToStablePositiveInt(categoryIdRaw),
    categoryName: sanitizeB2bText(category.name) ?? "数字商品",
    name: sanitizeB2bText(String(row.name ?? "")) ?? "标准商品",
    description: sanitizeB2bText(String(row.description ?? "")) ?? "",
    cover: sanitizeB2bImageUrl(row.image_url, undefined, {
      name: String(row.name ?? ""),
      slug: String(row.slug ?? ""),
      categoryPath: category.name,
    }) ?? "",
    deliveryType: normDelivery,
    normalizedDeliveryType: normDelivery,
    manualFormSpec: formSpec,
    hasSkus: false,
    isMultiSku: false,
    unitPrice,
    stock: toSafeInt(row.stock),
    localStock: 0,
    isSupplierAuto: false,
    supplierBinding: null,
    skuOptions: [],
  };
}

export async function loadAcgCatalogTree(
  service: SupabaseClient,
  options?: { includeManualAndShipping?: boolean }
): Promise<Array<Record<string, unknown>>> {
  const [catsRes, prodsRes] = await Promise.all([
    service.from("categories").select("id,name,is_active,sort_order").eq("is_active", true).order("sort_order", { ascending: true }),
    service
      .from("products")
      .select("id,name,slug,category_id,price,stock,status,delivery_type,has_skus,image_url,description,metadata,sort_order")
      .eq("status", "active")
      .order("sort_order", { ascending: true })
      .order("id", { ascending: true })
      .limit(MAX_CATALOG_PRODUCTS),
  ]);

  if (catsRes.error || prodsRes.error) {
    throw new Error("CATALOG_LOAD_FAILED");
  }

  const categoriesById = new Map<string, { name: string }>();
  const categoryOrder: string[] = [];
  for (const c of (catsRes.data ?? []) as Array<Record<string, unknown>>) {
    const id = String(c.id ?? "").trim();
    if (!id) continue;
    categoriesById.set(id, { name: String(c.name ?? "数字商品") });
    categoryOrder.push(id);
  }

  const products = (prodsRes.data ?? []) as Array<Record<string, unknown>>;
  const productIds = products.map((p) => String(p.id ?? "")).filter(Boolean);
  const multiIds = products.filter((p) => Boolean(p.has_skus) && p.id).map((p) => String(p.id));

  const skusByProductId = new Map<string, Array<Record<string, unknown>>>();
  const [localCounts] = await Promise.all([
    loadLocalAvailableCounts(service, productIds),
    (async () => {
      if (multiIds.length === 0) return;
      for (const batch of chunkIds(multiIds, 80)) {
        const { data } = await service
          .from("product_skus")
          .select("id,product_id,sku_code,sku_title,price,stock,status,delivery_type,metadata")
          .in("product_id", batch)
          .eq("status", "active")
          .order("id", { ascending: true });
        for (const sku of (data ?? []) as Array<Record<string, unknown>>) {
          const pid = String(sku.product_id ?? "").trim();
          if (!pid) continue;
          const bucket = skusByProductId.get(pid);
          if (bucket) bucket.push(sku);
          else skusByProductId.set(pid, [sku]);
        }
      }
    })(),
  ]);

  const grouped = new Map<string, Array<Record<string, unknown>>>();
  for (const row of products) {
    const resolved = resolveProductEntry(row, categoriesById, skusByProductId, localCounts, options);
    if (!resolved) continue;
    const catId = String(row.category_id ?? "").trim();
    const list = grouped.get(catId) ?? [];
    list.push(buildCommodityPayload(resolved, { configAsObject: false }));
    grouped.set(catId, list);
  }

  const tree: Array<Record<string, unknown>> = [];
  for (const catId of categoryOrder) {
    const children = grouped.get(catId);
    if (!children || children.length === 0) continue;
    const cat = categoriesById.get(catId)!;
    tree.push({
      id: uuidToStablePositiveInt(catId),
      name: sanitizeB2bText(cat.name) ?? "数字商品",
      sort: 0,
      status: 1,
      children,
    });
  }

  return tree;
}

export async function resolveAcgProductByCode(
  service: SupabaseClient,
  code: string,
  options?: { includeManualAndShipping?: boolean }
): Promise<AcgResolvedProduct | null> {
  const cleanCode = String(code ?? "").trim();
  if (!cleanCode) return null;

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanCode);
  const { data: product, error } = await service
    .from("products")
    .select("id,name,slug,category_id,price,stock,status,delivery_type,has_skus,image_url,description,metadata")
    .eq(isUuid ? "id" : "slug", cleanCode)
    .eq("status", "active")
    .maybeSingle();

  if (error || !product) return null;
  const prodRow = product as Record<string, unknown>;
  const productId = String(prodRow.id ?? "");
  const catId = String(prodRow.category_id ?? "").trim();
  if (!catId) return null;

  const [catRes, skusRes, localCounts] = await Promise.all([
    service.from("categories").select("id,name,is_active").eq("id", catId).eq("is_active", true).maybeSingle(),
    Boolean(prodRow.has_skus)
      ? service
          .from("product_skus")
          .select("id,product_id,sku_code,sku_title,price,stock,status,delivery_type,metadata")
          .eq("product_id", productId)
          .eq("status", "active")
          .order("id", { ascending: true })
      : Promise.resolve({ data: [] as Array<Record<string, unknown>>, error: null }),
    loadLocalAvailableCounts(service, [productId]),
  ]);

  if (catRes.error || !catRes.data) return null;
  const categoriesById = new Map<string, { name: string }>([
    [catId, { name: String((catRes.data as Record<string, unknown>).name ?? "数字商品") }],
  ]);
  const skusByProductId = new Map<string, Array<Record<string, unknown>>>([
    [productId, (skusRes.data ?? []) as Array<Record<string, unknown>>],
  ]);

  return resolveProductEntry(prodRow, categoriesById, skusByProductId, localCounts, options);
}

export function buildAcgItemDetail(product: AcgResolvedProduct): Record<string, unknown> {
  return buildCommodityPayload(product, { configAsObject: true });
}

function formatAvailableRacesSummary(options: AcgResolvedSkuOption[]): string {
  if (options.length === 0) return "";
  const preview = options.slice(0, 5).map((opt) => opt.raceName).join("、");
  return options.length > 5 ? `${preview} 等共 ${options.length} 个规格` : preview;
}

export function buildAcgInventoryPayload(product: AcgResolvedProduct, race?: string): Record<string, unknown> {
  const cleanRace = String(race ?? "").trim();
  const selected = cleanRace ? resolveSelectedSku(product, cleanRace) : null;
  const count = selected && selected.ok ? selected.stock : product.stock;
  return {
    count,
    delivery_way: product.normalizedDeliveryType === "automatic" ? 0 : 1,
    delivery_type: product.normalizedDeliveryType,
    draft_status: 0,
    price: product.unitPrice.toFixed(2),
    user_price: product.unitPrice.toFixed(2),
    config: product.isMultiSku ? serializeAcgConfigIni(product.skuOptions) : "",
    factory_price: product.isMultiSku ? 0 : product.unitPrice,
    is_category: product.isMultiSku,
  };
}

export function resolveSelectedSku(
  product: AcgResolvedProduct,
  race?: string
): {
  ok: true;
  skuId: string | null;
  raceName: string | null;
  unitPrice: number;
  stock: number;
  localStock: number;
  deliveryType: string;
  normalizedDeliveryType: "automatic" | "shipping" | "manual";
  manualFormSpec: ManualOrderFormSpec | null;
  isSupplierAuto: boolean;
  supplierBinding: Record<string, unknown> | null;
} | {
  ok: false;
  msg: string;
} {
  if (!product.isMultiSku) {
    return {
      ok: true,
      skuId: null,
      raceName: null,
      unitPrice: product.unitPrice,
      stock: product.stock,
      localStock: product.localStock,
      deliveryType: product.deliveryType,
      normalizedDeliveryType: product.normalizedDeliveryType,
      manualFormSpec: product.manualFormSpec,
      isSupplierAuto: product.isSupplierAuto,
      supplierBinding: product.supplierBinding,
    };
  }

  const cleanRace = String(race ?? "").trim();
  const availableSummary = formatAvailableRacesSummary(product.skuOptions);
  if (!cleanRace) {
    return {
      ok: false,
      msg: availableSummary
        ? `请选择具体商品规格（race），可选规格：${availableSummary}`
        : "请选择具体商品规格（race）",
    };
  }

  const exact = product.skuOptions.find((s) => s.raceName === cleanRace || s.skuId === cleanRace);
  if (!exact) {
    const safeRace = cleanRace.slice(0, 60);
    return {
      ok: false,
      msg: availableSummary
        ? `所选商品规格「${safeRace}」不存在或已下架，可选规格：${availableSummary}`
        : `所选商品规格「${safeRace}」不存在或已下架`,
    };
  }

  return {
    ok: true,
    skuId: exact.skuId,
    raceName: exact.raceName,
    unitPrice: exact.unitPrice,
    stock: exact.stock,
    localStock: exact.localStock,
    deliveryType: exact.deliveryType,
    normalizedDeliveryType: exact.normalizedDeliveryType,
    manualFormSpec: exact.manualFormSpec,
    isSupplierAuto: exact.isSupplierAuto,
    supplierBinding: exact.supplierBinding,
  };
}
