import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

import { applyVersionedCostToMetadata } from "../../lib/admin/metadata-cost.mjs";
import {
  CLAUDE_MANUAL_DEFAULT_IMAGE_URL,
  CLAUDE_MANUAL_PRODUCTS,
  isLegacyClaudeVerificationToRetire,
} from "../../lib/products/claude-manual-catalog.mjs";

const PRODUCTION_PROJECT_REF = "qvbovrvybirscaurwuov";
const DEFAULT_BACKUP_PATH = "/var/backups/jianlian/pre-claude-manual-catalog-20261225.json";

function parseArgs(argv) {
  const args = {
    apply: false,
    confirmProject: "",
    backupPath: DEFAULT_BACKUP_PATH,
  };
  for (const arg of argv) {
    if (arg === "--apply") {
      args.apply = true;
    } else if (arg === "--dry-run") {
      args.apply = false;
    } else if (arg.startsWith("--confirm-project=")) {
      args.confirmProject = arg.slice("--confirm-project=".length).trim();
    } else if (arg.startsWith("--backup-path=")) {
      args.backupPath = arg.slice("--backup-path=".length).trim();
    } else {
      throw new Error(`未知参数: ${arg}`);
    }
  }
  return args;
}

function extractProjectRefFromUrl(supabaseUrl) {
  try {
    const host = new URL(supabaseUrl).hostname;
    const match = host.match(/^([a-z0-9-]+)\.supabase\.co$/i);
    return match ? match[1] : "";
  } catch {
    return "";
  }
}

function resolveClaudeCategory(categories) {
  const active = categories.filter((c) => c.is_active !== false);
  const bySlug = active.find((c) => String(c.slug ?? "").toLowerCase() === "claude");
  if (bySlug) return bySlug;

  const byName = active.find((c) => /claude/i.test(String(c.name ?? "")));
  if (byName) return byName;

  const aiMembership = active.find((c) => {
    const slug = String(c.slug ?? "").toLowerCase();
    const name = String(c.name ?? "").toLowerCase();
    return slug === "ai-membership" || name.includes("ai 会员") || name.includes("ai会员");
  });
  if (aiMembership) return aiMembership;

  return null;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const supabaseUrl = String(
    process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""
  ).trim();
  const serviceRoleKey = String(
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
      process.env.SUPABASE_SERVICE_ROLE ??
      process.env.SUPABASE_SECRET_KEY ??
      process.env.SUPABASE_SECRET ??
      process.env.SUPABASE_SERVICE_KEY ??
      ""
  ).trim();

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("缺少 SUPABASE_URL / NEXT_PUBLIC_SUPABASE_URL 或服务端 Secret/Service Role Key");
  }

  const detectedRef = extractProjectRefFromUrl(supabaseUrl);
  if (args.apply) {
    if (!args.confirmProject) {
      throw new Error("安全拦截：--apply 必须显式传入 --confirm-project=<project_ref>");
    }
    if (args.confirmProject !== PRODUCTION_PROJECT_REF || detectedRef !== PRODUCTION_PROJECT_REF) {
      throw new Error(
        `安全拦截：目标项目 ref 不匹配（expected=${PRODUCTION_PROJECT_REF}, confirm=${args.confirmProject || "empty"}, url=${detectedRef || "unknown"}）`
      );
    }
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const [{ data: categories, error: catErr }, { data: existingProducts, error: prodErr }] =
    await Promise.all([
      supabase
        .from("categories")
        .select("id,parent_id,level,name,slug,is_active")
        .order("sort_order", { ascending: true }),
      supabase
        .from("products")
        .select(
          "id,category_id,name,slug,short_description,description,image_url,price,original_price,stock,has_skus,delivery_type,status,sort_order,metadata,updated_at,created_at"
        )
        .or("slug.ilike.%claude%,name.ilike.%claude%"),
    ]);

  if (catErr) throw new Error(`读取 categories 失败: ${catErr.message}`);
  if (prodErr) throw new Error(`读取 products 失败: ${prodErr.message}`);

  const targetCategory = resolveClaudeCategory(categories ?? []);
  if (!targetCategory) {
    throw new Error("未定位到有效的 Claude 或 AI 会员分类，中止执行（fail-closed）");
  }

  const existingList = existingProducts ?? [];
  const existingBySlug = new Map(
    existingList.map((row) => [String(row.slug ?? "").trim().toLowerCase(), row])
  );
  const toRetire = existingList.filter((row) => isLegacyClaudeVerificationToRetire(row));

  const existingProductIds = existingList.map((row) => row.id).filter(Boolean);
  let existingSkus = [];
  if (existingProductIds.length > 0) {
    const { data: skuRows, error: skuErr } = await supabase
      .from("product_skus")
      .select(
        "id,product_id,sku_code,sku_title,combination_key,price,original_price,stock,status,delivery_type,image_url,sort_order,metadata,updated_at,created_at"
      )
      .in("product_id", existingProductIds);
    if (skuErr) throw new Error(`读取 product_skus 失败: ${skuErr.message}`);
    existingSkus = skuRows ?? [];
  }
  const existingSkusByProductId = new Map();
  for (const sku of existingSkus) {
    const pid = String(sku.product_id ?? "");
    if (!existingSkusByProductId.has(pid)) existingSkusByProductId.set(pid, []);
    existingSkusByProductId.get(pid).push(sku);
  }

  const upsertPlan = CLAUDE_MANUAL_PRODUCTS.map((spec) => {
    const existing = existingBySlug.get(spec.slug) ?? null;
    const baseMeta =
      existing?.metadata && typeof existing.metadata === "object" && !Array.isArray(existing.metadata)
        ? { ...existing.metadata }
        : {};
    const nextMeta = applyVersionedCostToMetadata(
      {
        ...baseMeta,
        service_kind: spec.serviceKind,
        service_region: spec.region,
        eta_label: spec.etaLabel,
        manual_support_required: true,
        slug: spec.slug,
      },
      spec.costCny,
      {
        effectiveMode: existing ? "future_only" : "retroactive",
        updatedBy: "ops:upsert-claude-manual-catalog-20261225",
      }
    );

    const payload = {
      category_id: targetCategory.id,
      name: spec.name,
      slug: spec.slug,
      short_description: spec.shortDescription,
      description: spec.description,
      image_url: CLAUDE_MANUAL_DEFAULT_IMAGE_URL,
      price: spec.priceCny,
      stock: spec.stock,
      has_skus: true,
      delivery_type: "manual",
      status: "active",
      sort_order: spec.sortOrder,
      metadata: nextMeta,
    };

    const existingProductSkus = existing?.id ? existingSkusByProductId.get(String(existing.id)) ?? [] : [];
    const matchedSku =
      existingProductSkus.find((sku) => String(sku.sku_code ?? "").trim().toLowerCase() === spec.slug) ?? null;
    const conflictingSkus = existingProductSkus.filter(
      (sku) => String(sku.sku_code ?? "").trim().toLowerCase() !== spec.slug
    );
    if (conflictingSkus.length > 0) {
      throw new Error(
        `安全拦截：商品 ${spec.slug} 已存在非预期 SKU 记录（${conflictingSkus
          .map((s) => s.sku_code || s.id)
          .join(", ")}），请人工核验后再执行。`
      );
    }

    const baseSkuMeta =
      matchedSku?.metadata && typeof matchedSku.metadata === "object" && !Array.isArray(matchedSku.metadata)
        ? { ...matchedSku.metadata }
        : {};
    const nextSkuMeta = applyVersionedCostToMetadata(
      {
        ...baseSkuMeta,
        service_kind: spec.serviceKind,
        service_region: spec.region,
        eta_label: spec.etaLabel,
        manual_support_required: true,
        slug: spec.slug,
      },
      spec.costCny,
      {
        effectiveMode: matchedSku ? "future_only" : "retroactive",
        updatedBy: "ops:upsert-claude-manual-catalog-20261225",
      }
    );

    const skuPayload = {
      sku_code: spec.slug,
      sku_title: spec.name,
      combination_key: spec.slug,
      price: spec.priceCny,
      stock: spec.stock,
      delivery_type: "manual",
      status: "active",
      sort_order: 0,
      image_url: CLAUDE_MANUAL_DEFAULT_IMAGE_URL,
      metadata: nextSkuMeta,
    };

    return {
      action: existing ? "update" : "insert",
      existingId: existing?.id ?? null,
      skuAction: matchedSku ? "update" : "insert",
      existingSkuId: matchedSku?.id ?? null,
      spec,
      payload,
      skuPayload,
    };
  });

  console.log(
    JSON.stringify(
      {
        mode: args.apply ? "APPLY" : "DRY_RUN",
        projectRef: detectedRef || "unknown",
        targetCategory: {
          id: targetCategory.id,
          name: targetCategory.name,
          slug: targetCategory.slug,
        },
        toRetire: toRetire.map((row) => ({
          id: row.id,
          slug: row.slug,
          name: row.name,
          price: row.price,
          statusBefore: row.status,
          statusAfter: "inactive",
        })),
        toUpsert: upsertPlan.map((item) => ({
          action: item.action,
          existingId: item.existingId,
          skuAction: item.skuAction,
          existingSkuId: item.existingSkuId,
          slug: item.spec.slug,
          name: item.spec.name,
          priceCny: item.spec.priceCny,
          costCny: item.spec.costCny,
          grossMarginCny: item.spec.priceCny - item.spec.costCny,
          stock: item.spec.stock,
          hasSkus: item.payload.has_skus,
          deliveryType: item.payload.delivery_type,
        })),
        skuPlan: upsertPlan.map((item) => ({
          skuAction: item.skuAction,
          existingSkuId: item.existingSkuId,
          skuCode: item.skuPayload.sku_code,
          skuTitle: item.skuPayload.sku_title,
          priceCny: item.skuPayload.price,
          costCny: item.skuPayload.metadata?.cost_price_cny ?? null,
          stock: item.skuPayload.stock,
          deliveryType: item.skuPayload.delivery_type,
          status: item.skuPayload.status,
        })),
      },
      null,
      2
    )
  );

  if (!args.apply) {
    console.log("DRY_RUN 完成：未修改任何数据库记录。");
    return;
  }

  // Backup affected rows with 0600 permissions before any write
  const backupDir = path.dirname(args.backupPath);
  fs.mkdirSync(backupDir, { recursive: true });
  const backupPayload = {
    createdAt: new Date().toISOString(),
    projectRef: detectedRef,
    targetCategory,
    existingClaudeProducts: existingList,
    existingClaudeProductSkus: existingSkus,
    retireIds: toRetire.map((r) => r.id),
    newSlugs: CLAUDE_MANUAL_PRODUCTS.map((p) => p.slug),
  };
  fs.writeFileSync(args.backupPath, JSON.stringify(backupPayload, null, 2), {
    encoding: "utf8",
    mode: 0o600,
  });
  fs.chmodSync(args.backupPath, 0o600);
  console.log(`热备已写入（0600）：${args.backupPath}`);

  // 1. Retire legacy active Claude verification items (status -> inactive; never DELETE)
  for (const row of toRetire) {
    const { error } = await supabase
      .from("products")
      .update({ status: "inactive" })
      .eq("id", row.id)
      .eq("status", "active");
    if (error) {
      throw new Error(`下架旧商品失败 (${row.slug} / ${row.id}): ${error.message}`);
    }
    console.log(`已下架旧商品: ${row.slug} (${row.name}) -> inactive`);
  }

  // 2. Idempotent upsert of the 5 new Claude manual verification products and default active SKUs
  for (const item of upsertPlan) {
    let productId = item.existingId;
    if (productId) {
      const { error } = await supabase
        .from("products")
        .update(item.payload)
        .eq("id", productId);
      if (error) {
        throw new Error(`更新商品失败 (${item.spec.slug}): ${error.message}`);
      }
      console.log(`已更新商品: ${item.spec.slug} (has_skus=true, ¥${item.spec.priceCny}, 成本 ¥${item.spec.costCny})`);
    } else {
      const { data: inserted, error } = await supabase
        .from("products")
        .insert(item.payload)
        .select("id")
        .single();
      if (error || !inserted?.id) {
        throw new Error(`新增商品失败 (${item.spec.slug}): ${error?.message ?? "未返回商品 ID"}`);
      }
      productId = inserted.id;
      console.log(`已新增商品: ${item.spec.slug} (has_skus=true, ¥${item.spec.priceCny}, 成本 ¥${item.spec.costCny})`);
    }

    if (item.existingSkuId) {
      const { error: skuErr } = await supabase
        .from("product_skus")
        .update({
          ...item.skuPayload,
          product_id: productId,
        })
        .eq("id", item.existingSkuId)
        .eq("product_id", productId);
      if (skuErr) {
        throw new Error(`更新默认 SKU 失败 (${item.spec.slug}): ${skuErr.message}`);
      }
      console.log(`已更新默认 SKU: ${item.spec.slug} (status=active, delivery=manual, ¥${item.spec.priceCny}, 成本 ¥${item.spec.costCny})`);
    } else {
      const { error: skuErr } = await supabase
        .from("product_skus")
        .insert({
          ...item.skuPayload,
          product_id: productId,
        });
      if (skuErr) {
        throw new Error(`新增默认 SKU 失败 (${item.spec.slug}): ${skuErr.message}`);
      }
      console.log(`已新增默认 SKU: ${item.spec.slug} (status=active, delivery=manual, ¥${item.spec.priceCny}, 成本 ¥${item.spec.costCny})`);
    }
  }

  console.log("APPLY 全部完成：5 款商品均已绑定默认 active SKU（has_skus=true），0 DELETE，保留全部成品号与历史订单。");
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
