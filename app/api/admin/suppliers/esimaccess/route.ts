import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { adminAuthErrorResponse, getServerSuperAdminContext } from "@/lib/auth/require-admin";
import { notifySupplierInsufficientBalance } from "@/lib/providers/core/supplier-balance-alert";
import {
  createEsimaccessClient,
  getSafeEsimaccessError,
  isEsimaccessAutoPurchaseEnabled,
  isEsimaccessConfigured,
} from "@/lib/providers/esimaccess/client";
import {
  calculateSuggestedCnyPrice,
  compareBitrefillAndEsimaccessCatalog,
  ESIMACCESS_SUPPLIER_CODE,
  isEsimaccessProfileCancelable,
  isValidEsimaccessPackageCode,
  parseEsimaccessDailyLimitUsd,
  parseEsimaccessFxRate,
  parseEsimaccessLowBalanceThresholdUsd,
  parseEsimaccessMaxOrderQuantity,
  parsePositiveNumber,
} from "@/lib/providers/esimaccess/protocol.mjs";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const BALANCE_CACHE_TTL_MS = 30_000;
let balanceCache: { expiresAt: number; balance: { balance: string; balanceRaw: number; currency: string } } | null = null;

function json(body: unknown, status = 200) {
  const response = NextResponse.json(body, { status });
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function buildRuntimeMeta() {
  return {
    configured: isEsimaccessConfigured(),
    purchaseEnabled: isEsimaccessAutoPurchaseEnabled(),
    globalPurchaseEnabled: process.env.SUPPLIER_AUTO_PURCHASE_ENABLED === "true",
    fxRate: parseEsimaccessFxRate(),
    maxOrderQuantity: parseEsimaccessMaxOrderQuantity(),
    dailyLimitUsd: parseEsimaccessDailyLimitUsd(),
    lowBalanceThresholdUsd: parseEsimaccessLowBalanceThresholdUsd(),
  };
}

function slugifyPackageCode(code: string): string {
  const clean = code
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `esim-${clean || randomUUID().slice(0, 8)}`;
}

export async function GET(request: Request) {
  const requestId = randomUUID();
  const admin = await getServerSuperAdminContext();
  if (!admin.ok) {
    return adminAuthErrorResponse(admin, { fallbackCode: "ESIMACCESS_ADMIN_REQUIRED", requestId });
  }

  const url = new URL(request.url);
  const resource = url.searchParams.get("resource") ?? "balance";
  const forceRefresh = url.searchParams.get("refresh") === "1";
  const meta = buildRuntimeMeta();

  if (!meta.configured) {
    return json(
      {
        supplier: "红茶 eSIM Access",
        code: "ESIMACCESS_NOT_CONFIGURED",
        error: "服务端尚未配置 ESIMACCESS_ACCESS_CODE 或 ESIMACCESS_SECRET_KEY",
        meta,
        requestId,
      },
      503,
    );
  }

  try {
    const client = createEsimaccessClient();

    if (resource === "balance") {
      let balance = !forceRefresh && balanceCache && balanceCache.expiresAt > Date.now()
        ? balanceCache.balance
        : null;
      const cached = Boolean(balance);
      if (!balance) {
        balance = await client.getBalance();
        balanceCache = { expiresAt: Date.now() + BALANCE_CACHE_TTL_MS, balance };
        const numeric = Number(balance.balance);
        if (meta.lowBalanceThresholdUsd > 0 && Number.isFinite(numeric) && numeric < meta.lowBalanceThresholdUsd) {
          void notifySupplierInsufficientBalance({
            supplierCode: ESIMACCESS_SUPPLIER_CODE,
            supplierName: "红茶 eSIM Access",
            availableBalance: balance.balance,
            currency: balance.currency || "USD",
            reason: `LOW_BALANCE_THRESHOLD (< ${meta.lowBalanceThresholdUsd} USD)`,
          });
        }
      }

      return json({
        supplier: "红茶 eSIM Access",
        balance: {
          balance: balance.balance,
          currency: balance.currency,
          usdtCnyRate: meta.fxRate,
          usdtCnyRateSource: "ESIMACCESS_USD_CNY_RATE",
          name: meta.purchaseEnabled ? "自动采购已开启" : "只读比价模式（采购开关未开）",
        },
        cached,
        purchaseEnabled: meta.purchaseEnabled,
        meta,
        requestId,
      });
    }

    if (resource === "packages") {
      const locationCode = url.searchParams.get("locationCode")?.trim().toUpperCase() || "";
      const q = url.searchParams.get("q")?.slice(0, 120) || "";
      const packages = await client.listPackages({
        locationCode: locationCode && locationCode !== "ALL" ? locationCode : undefined,
        query: q,
        fxRate: meta.fxRate,
      });
      return json({
        supplier: "红茶 eSIM Access",
        packages: packages.slice(0, 200),
        total: packages.length,
        meta,
        requestId,
      });
    }

    if (resource === "compare-bitrefill") {
      const service = getSupabaseServiceRoleClient();
      if (!service) {
        return json({ error: "服务端数据库权限不可用", code: "SERVICE_ROLE_UNAVAILABLE", requestId }, 503);
      }

      const { data: products, error: prodErr } = await service
        .from("products")
        .select("id,name,slug,price,status,metadata")
        .limit(500);
      if (prodErr) {
        return json({ error: "读取站内商品失败", code: "PRODUCTS_READ_FAILED", requestId }, 500);
      }

      const esimProducts = (products ?? []).filter((p) => {
        const metaRec = asRecord(p.metadata);
        const hay = `${p.slug ?? ""} ${p.name ?? ""} ${metaRec.supplier ?? ""}`.toLowerCase();
        const isBitrefill =
          String(metaRec.supplier ?? "").toLowerCase() === "bitrefill"
          || String(p.slug ?? "").toLowerCase().startsWith("bitrefill-");
        const isEsim =
          hay.includes("esim")
          || String(metaRec.bitrefill_delivery_kind ?? "").toLowerCase() === "esim_new";
        return isBitrefill && isEsim;
      });

      const productIds = esimProducts.map((p) => p.id);
      const skuMap = new Map<string, Array<Record<string, unknown>>>();
      if (productIds.length > 0) {
        const { data: skus } = await service
          .from("product_skus")
          .select("id,product_id,name,title,price,status,metadata")
          .in("product_id", productIds);
        for (const sku of skus ?? []) {
          const pid = String(sku.product_id);
          const list = skuMap.get(pid) ?? [];
          list.push(sku as Record<string, unknown>);
          skuMap.set(pid, list);
        }
      }

      const bitrefillItems: Array<{
        productId: string;
        skuId: string | null;
        slug: string | null;
        productName: string;
        skuTitle: string | null;
        countryCode: string | null;
        costUsd: number | null;
        retailCny: number | null;
      }> = [];

      for (const p of esimProducts) {
        const pMeta = asRecord(p.metadata);
        const skus = skuMap.get(String(p.id)) ?? [];
        if (skus.length === 0) {
          bitrefillItems.push({
            productId: String(p.id),
            skuId: null,
            slug: String(p.slug ?? ""),
            productName: String(p.name ?? ""),
            skuTitle: null,
            countryCode: typeof pMeta.supplier_country === "string" ? pMeta.supplier_country : null,
            costUsd: parsePositiveNumber(pMeta.supplier_cost ?? pMeta.supplier_max_unit_cost),
            retailCny: parsePositiveNumber(p.price),
          });
        } else {
          for (const sku of skus) {
            const sMeta = asRecord(sku.metadata);
            bitrefillItems.push({
              productId: String(p.id),
              skuId: String(sku.id),
              slug: String(p.slug ?? ""),
              productName: String(p.name ?? ""),
              skuTitle: String(sku.title ?? sku.name ?? ""),
              countryCode:
                typeof (sMeta.supplier_country ?? pMeta.supplier_country) === "string"
                  ? String(sMeta.supplier_country ?? pMeta.supplier_country)
                  : null,
              costUsd: parsePositiveNumber(
                sMeta.supplier_cost
                ?? sMeta.supplier_max_unit_cost
                ?? pMeta.supplier_cost
                ?? pMeta.supplier_max_unit_cost,
              ),
              retailCny: parsePositiveNumber(sku.price ?? p.price),
            });
          }
        }
      }

      const locationFilter = url.searchParams.get("locationCode")?.trim().toUpperCase() || undefined;
      const esimPackages = await client.listPackages({
        locationCode: locationFilter && locationFilter !== "ALL" ? locationFilter : undefined,
        fxRate: meta.fxRate,
      });
      const comparisons = compareBitrefillAndEsimaccessCatalog(bitrefillItems, esimPackages, {
        fxRate: meta.fxRate,
      });

      return json({
        supplier: "红茶 eSIM Access",
        comparisons,
        bitrefillCount: bitrefillItems.length,
        esimaccessPackageCount: esimPackages.length,
        meta,
        requestId,
      });
    }

    return json({ error: `不支持的查询类型: ${resource}`, code: "ESIMACCESS_RESOURCE_INVALID", requestId }, 400);
  } catch (err) {
    const safe = getSafeEsimaccessError(err);
    return json({ error: safe.message, code: safe.code, meta, requestId }, safe.httpStatus);
  }
}

export async function POST(request: Request) {
  const requestId = randomUUID();
  const admin = await getServerSuperAdminContext();
  if (!admin.ok) {
    return adminAuthErrorResponse(admin, { fallbackCode: "ESIMACCESS_ADMIN_REQUIRED", requestId });
  }
  const limit = checkRateLimit("admin_write", getAdminRateLimitKey(admin.user.id, "esimaccess_admin_write"));
  if (!limit.allowed) return limit.response!;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "请求参数无效", code: "ESIMACCESS_BODY_INVALID", requestId }, 400);
  }
  const input = body as Record<string, unknown>;
  const action = String(input.action ?? "").trim();

  try {
    const client = createEsimaccessClient();

    if (action === "import_product") {
      const service = getSupabaseServiceRoleClient();
      if (!service) {
        return json({ error: "服务端商品写入权限不可用", code: "SERVICE_ROLE_UNAVAILABLE", requestId }, 503);
      }

      const packageCode = String(input.packageCode ?? "").trim();
      if (!isValidEsimaccessPackageCode(packageCode)) {
        return json({ error: "红茶套餐编码（packageCode）无效", code: "ESIMACCESS_PACKAGE_CODE_INVALID", requestId }, 400);
      }

      const fxRate = parseEsimaccessFxRate();
      const pkgs = await client.listPackages({ packageCode, fxRate });
      const pkg = pkgs.find((p) => p.packageCode === packageCode);
      if (!pkg || !pkg.priceUsd) {
        return json({ error: "未在红茶实时目录中找到该套餐", code: "ESIMACCESS_PACKAGE_NOT_FOUND", requestId }, 404);
      }

      const liveCostUsd = Number(pkg.priceUsd);
      const calc = calculateSuggestedCnyPrice({ costUsd: liveCostUsd, fxRate, markupMultiplier: 1.3 });
      const customRetail = parsePositiveNumber(input.retailPriceCny);
      const retailPrice = customRetail !== null ? Number(customRetail.toFixed(2)) : Number(calc?.suggestedRetailCny ?? 0);
      const costCny = Number(calc?.costCny ?? 0);
      if (retailPrice <= 0 || retailPrice < costCny) {
        return json(
          {
            error: `售价（¥${retailPrice.toFixed(2)}）不得低于红茶实时成本（¥${costCny.toFixed(2)}）`,
            code: "ESIMACCESS_RETAIL_BELOW_COST",
            requestId,
          },
          400,
        );
      }

      const customMaxCost = parsePositiveNumber(input.maxUnitCostUsd);
      const maxUnitCostUsd = customMaxCost !== null ? Number(customMaxCost.toFixed(4)) : Number((liveCostUsd * 1.05).toFixed(4));
      if (maxUnitCostUsd < liveCostUsd) {
        return json(
          {
            error: `最高成本上限（$${maxUnitCostUsd.toFixed(4)}）不得低于当前实时底价（$${liveCostUsd.toFixed(4)}）`,
            code: "ESIMACCESS_MAX_COST_BELOW_LIVE",
            requestId,
          },
          400,
        );
      }

      const publishNow = input.publish === true;
      const productName = String(input.productName ?? "").trim().slice(0, 120) || `${pkg.name} eSIM`;
      const slug = slugifyPackageCode(packageCode);

      // Resolve a visible category so newly published eSIM products never fail-closed
      // under effective-category-visibility (category_id MUST be non-null when active).
      const { data: allCats } = await service
        .from("categories")
        .select("id,name,slug,level,is_active")
        .order("level", { ascending: true })
        .order("sort_order", { ascending: true })
        .limit(200);
      const activeCats = (allCats ?? []).filter((c) => c.is_active !== false);
      const locUpper = String(pkg.locationCode ?? "").trim().toUpperCase();
      const countrySlugCandidates =
        locUpper === "GB" || locUpper === "UK"
          ? ["uk", "sim-cards-gb", "sim-gb"]
          : locUpper === "US"
            ? ["us", "sim-cards-us", "sim-us"]
            : locUpper === "JP"
              ? ["jp", "sim-cards-jp", "sim-jp"]
              : locUpper === "SG"
                ? ["sim-cards-sg", "sg", "sim-sg"]
                : locUpper === "HK"
                  ? ["sim-hk", "hk", "sim-cards-hk"]
                  : [];
      const esimCat = activeCats.find((c) => /esim/i.test(`${c.slug ?? ""} ${c.name ?? ""}`));
      const countryCat =
        countrySlugCandidates.length > 0
          ? activeCats.find((c) => countrySlugCandidates.includes(String(c.slug ?? "").toLowerCase()))
          : undefined;
      const globalSimCat = activeCats.find((c) => String(c.slug ?? "").toLowerCase() === "sim-cards-gl");
      const rootSimCat = activeCats.find((c) => String(c.slug ?? "").toLowerCase() === "sim-cards");
      const categoryId = esimCat?.id ?? countryCat?.id ?? globalSimCat?.id ?? rootSimCat?.id ?? null;

      const esimZone =
        pkg.isChinaRoaming
          ? "cn_roaming"
          : "travel_auto";
      const esimCountryCodes: string[] = [];
      if (locUpper === "CN-3") {
        esimCountryCodes.push("CN", "HK", "MO");
      } else if (locUpper.startsWith("CN-")) {
        esimCountryCodes.push("CN");
      } else if (locUpper === "UK") {
        esimCountryCodes.push("GB");
      } else if (/^[A-Z]{2,3}$/.test(locUpper)) {
        esimCountryCodes.push(locUpper);
      }
      const esimIpExport = pkg.ipExport ? String(pkg.ipExport).trim().toUpperCase() : null;
      const exportParts = esimIpExport ? esimIpExport.split(/[/,\s]+/).filter(Boolean) : [];
      const hasHkOrCn = exportParts.some((code) => code === "HK" || code === "MO" || code === "CN");
      const hasNonHk = exportParts.some((code) => code !== "HK" && code !== "MO" && code !== "CN");
      const esimSupportsClaude =
        pkg.ipExitRisk === "low"
          ? true
          : pkg.ipExitRisk === "high"
            ? false
            : exportParts.length > 0 && hasNonHk && !hasHkOrCn
              ? true
              : null;

      const { data: existing } = await service
        .from("products")
        .select("id,slug")
        .eq("slug", slug)
        .maybeSingle();
      if (existing) {
        return json(
          {
            error: `商品已存在（slug: ${slug}），请到比价或商品编辑页管理`,
            code: "ESIMACCESS_PRODUCT_EXISTS",
            productId: existing.id,
            requestId,
          },
          409,
        );
      }

      const bindingMeta: Record<string, unknown> = {
        fulfillment_source: "supplier",
        supplier: ESIMACCESS_SUPPLIER_CODE,
        supplier_product_id: packageCode,
        supplier_sku: packageCode,
        supplier_currency: "USD",
        supplier_cost: pkg.priceUsd,
        supplier_cost_currency: "USD",
        supplier_max_unit_cost: maxUnitCostUsd.toFixed(4),
        supplier_country: pkg.locationCode || null,
        supplier_binding_status: "bound",
        supplier_auto_purchase_enabled: true,
        supplier_stock_synced_at: new Date().toISOString(),
        esim_zone: esimZone,
        ...(esimIpExport ? { esim_ip_export: esimIpExport } : {}),
        ...(typeof esimSupportsClaude === "boolean" ? { esim_supports_claude: esimSupportsClaude } : {}),
        ...(esimCountryCodes.length > 0 ? { esim_country_codes: esimCountryCodes } : {}),
        esim_ip_exit_risk: pkg.ipExitRisk,
        esim_ip_exit_hint: pkg.ipExitHint,
        esim_data_label: pkg.dataLabel,
        esim_duration_days: pkg.duration,
      };

      const descriptionLines = [
        `套餐规格：${pkg.dataLabel}${pkg.duration ? ` / ${pkg.duration} 天` : ""}`,
        pkg.ipExitHint,
        "交付说明：支付成功后自动下发标准 GSMA eSIM 安装二维码（LPA 激活串），支持 iPhone 及兼容 eSIM 的海外安卓设备扫码安装。国行双卡手机需搭配外置写卡贴使用。",
      ];

      const { data: createdProduct, error: createProdErr } = await service
        .from("products")
        .insert({
          name: productName,
          slug,
          description: descriptionLines.join("\n"),
          price: retailPrice,
          cost_price: costCny,
          stock: 99,
          status: publishNow ? "active" : "draft",
          delivery_type: "automatic",
          category_id: categoryId,
          metadata: bindingMeta,
        })
        .select("id,name,slug,status,price")
        .single();
      if (createProdErr || !createdProduct) {
        return json(
          {
            error: createProdErr?.message || "创建商品失败",
            code: "ESIMACCESS_PRODUCT_CREATE_FAILED",
            requestId,
          },
          500,
        );
      }

      const { data: createdSku, error: createSkuErr } = await service
        .from("product_skus")
        .insert({
          product_id: createdProduct.id,
          name: `${pkg.dataLabel}${pkg.duration ? ` · ${pkg.duration}天` : ""}`,
          title: `${pkg.dataLabel}${pkg.duration ? ` · ${pkg.duration}天` : ""}`,
          price: retailPrice,
          cost_price: costCny,
          stock: 99,
          status: publishNow ? "active" : "draft",
          delivery_type: "automatic",
          metadata: bindingMeta,
        })
        .select("id")
        .maybeSingle();

      await writeAdminAuditLog({
        request,
        admin: { id: admin.user.id, email: admin.user.email ?? null },
        action: "esimaccess_import_product",
        module: "products",
        targetType: "product",
        targetId: String(createdProduct.id),
        targetLabel: String(createdProduct.name ?? productName),
        result: "success",
        requestId,
        metadata: {
          packageCode,
          retailPriceCny: retailPrice,
          liveCostUsd: pkg.priceUsd,
          maxUnitCostUsd: maxUnitCostUsd.toFixed(4),
          publishNow,
          skuId: createdSku?.id ?? null,
          skuError: createSkuErr?.message ?? null,
        },
      }).catch(() => undefined);

      return json({
        ok: true,
        product: createdProduct,
        skuId: createdSku?.id ?? null,
        skuWarning: createSkuErr ? `商品已创建，但 SKU 创建异常：${createSkuErr.message}` : null,
        requestId,
      });
    }

    if (action === "check_or_cancel_esim") {
      const mode = String(input.mode ?? "inspect").trim().toLowerCase();
      const iccid = String(input.iccid ?? "").trim();
      const orderNo = String(input.orderNo ?? "").trim();
      if (!iccid && !orderNo) {
        return json({ error: "请输入 ICCID 或红茶订单号（orderNo）", code: "ESIMACCESS_LOOKUP_KEY_REQUIRED", requestId }, 400);
      }

      const profiles = await client.queryProfiles({
        iccid: iccid || undefined,
        orderNo: !iccid && orderNo ? orderNo : undefined,
        pageNum: 1,
        pageSize: 10,
      });
      if (profiles.length === 0) {
        return json({ error: "未在红茶查到对应的 eSIM 记录", code: "ESIMACCESS_PROFILE_NOT_FOUND", requestId }, 404);
      }

      const target = profiles[0];
      const check = isEsimaccessProfileCancelable(target);
      const summary = {
        iccid: target.iccid ?? null,
        esimTranNo: target.esimTranNo ?? null,
        orderNo: target.orderNo ?? null,
        packageCode: target.packageCode ?? null,
        esimStatus: target.esimStatus ?? null,
        smdpStatus: target.smdpStatus ?? null,
        orderUsage: Number(target.orderUsage ?? 0),
        totalVolume: Number(target.totalVolume ?? 0),
        expiredTime: target.expiredTime ?? null,
        cancelable: check.cancelable,
        cancelableReason: check.reason,
      };

      if (mode !== "cancel") {
        return json({ ok: true, mode: "inspect", profile: summary, requestId });
      }

      if (!check.cancelable) {
        return json(
          {
            error: `已拦截撤单：${check.reason}`,
            code: "ESIMACCESS_CANCEL_NOT_ALLOWED",
            profile: summary,
            requestId,
          },
          409,
        );
      }

      if (input.confirmCancel !== true) {
        return json({ error: "请先勾选/确认向红茶撤单退回上游余额", code: "ESIMACCESS_CANCEL_CONFIRM_REQUIRED", requestId }, 400);
      }

      await client.cancelProfile({
        iccid: target.iccid ? String(target.iccid) : undefined,
        esimTranNo: target.esimTranNo ? String(target.esimTranNo) : undefined,
      });

      await writeAdminAuditLog({
        request,
        admin: { id: admin.user.id, email: admin.user.email ?? null },
        action: "esimaccess_cancel_profile",
        module: "orders",
        targetType: "supplier_esim",
        targetId: String(target.iccid ?? target.esimTranNo ?? orderNo),
        result: "success",
        requestId,
        metadata: summary,
      }).catch(() => undefined);

      return json({
        ok: true,
        mode: "cancel",
        profile: { ...summary, esimStatus: "CANCEL", cancelable: false },
        message: "已向红茶申请撤单并退回上游余额；请随后到订单详情页走标准「退款至客户余额/原路退款」完成客户退款。",
        requestId,
      });
    }

    return json({ error: `不支持的操作: ${action}`, code: "ESIMACCESS_ACTION_INVALID", requestId }, 400);
  } catch (err) {
    const safe = getSafeEsimaccessError(err);
    return json({ error: safe.message, code: safe.code, requestId }, safe.httpStatus);
  }
}
