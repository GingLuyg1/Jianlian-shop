import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { adminAuthErrorResponse, getServerSuperAdminContext } from "@/lib/auth/require-admin";
import { notifySupplierInsufficientBalance } from "@/lib/providers/core/supplier-balance-alert";
import {
  createTigeraccClient,
  getSafeTigeraccError,
  isTigeraccAutoPurchaseEnabled,
  parseTigeraccMaxOrderCostCny,
} from "@/lib/providers/tigeracc/client";

export const dynamic = "force-dynamic";

const TIGERACC_BALANCE_CACHE_TTL_MS = 30_000;
let tigeraccBalanceCache: { expiresAt: number; balance: unknown } | null = null;

function json(body: unknown, status = 200) {
  const response = NextResponse.json(body, { status });
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}

export async function GET(request: Request) {
  const requestId = randomUUID();
  const admin = await getServerSuperAdminContext();
  if (!admin.ok) {
    return adminAuthErrorResponse(admin, { fallbackCode: "TIGERACC_ADMIN_REQUIRED", requestId });
  }

  const url = new URL(request.url);
  const resource = url.searchParams.get("resource") ?? "balance";
  const forceRefresh = url.searchParams.get("refresh") === "1";

  try {
    const client = createTigeraccClient();

    if (resource === "balance") {
      if (!forceRefresh && tigeraccBalanceCache && tigeraccBalanceCache.expiresAt > Date.now()) {
        return json({
          supplier: "老虎网（主力货盘）",
          balance: tigeraccBalanceCache.balance,
          purchaseEnabled: isTigeraccAutoPurchaseEnabled(),
          maxOrderCostCny: parseTigeraccMaxOrderCostCny(),
          cached: true,
          requestId,
        });
      }

      const balance = await client.getBalance();
      tigeraccBalanceCache = { expiresAt: Date.now() + TIGERACC_BALANCE_CACHE_TTL_MS, balance };
      const numericBalance = Number(balance.balance);
      const lowThreshold = Number(process.env.TIGERACC_LOW_BALANCE_THRESHOLD_CNY) || 50;
      if (Number.isFinite(numericBalance) && numericBalance < lowThreshold) {
        void notifySupplierInsufficientBalance({
          supplierCode: "tigeracc",
          supplierName: "老虎网",
          availableBalance: balance.balance,
          currency: balance.currency || "CNY",
          reason: `LOW_BALANCE_THRESHOLD (< ${lowThreshold} CNY)`,
        });
      }

      return json({
        supplier: "老虎网（主力货盘）",
        balance,
        purchaseEnabled: isTigeraccAutoPurchaseEnabled(),
        maxOrderCostCny: parseTigeraccMaxOrderCostCny(),
        requestId,
      });
    }

    if (resource === "products") {
      const q = url.searchParams.get("q")?.slice(0, 120) ?? "";
      const products = await client.getProducts(q);
      return json({
        supplier: "老虎网（主力货盘）",
        products,
        purchaseEnabled: isTigeraccAutoPurchaseEnabled(),
        requestId,
      });
    }

    if (resource === "product" || resource === "stock") {
      const id = url.searchParams.get("id")?.trim() ?? "";
      if (!id) {
        return json({ error: "供应商商品 ID 无效", code: "TIGERACC_PRODUCT_ID_INVALID", requestId }, 400);
      }
      const product = await client.getProduct(id);
      if (resource === "stock") {
        return json({
          supplier: "老虎网（主力货盘）",
          productId: String(product.id),
          stock: product.stock,
          price: product.price,
          currency: product.currency,
          isAuto: product.isAuto,
          checkedAt: new Date().toISOString(),
          purchaseEnabled: isTigeraccAutoPurchaseEnabled(),
          requestId,
        });
      }
      return json({
        supplier: "老虎网（主力货盘）",
        product,
        purchaseEnabled: isTigeraccAutoPurchaseEnabled(),
        requestId,
      });
    }

    return json({ error: "不支持的供应商查询", code: "TIGERACC_RESOURCE_INVALID", requestId }, 400);
  } catch (error) {
    const safe = getSafeTigeraccError(error);
    console.error("[TigeraccAdmin] supplier read failed", { requestId, code: safe.code });
    if (resource === "balance" && safe.code !== "TIGERACC_NOT_CONFIGURED") {
      return json(
        {
          supplier: "老虎网（主力货盘）",
          balance: tigeraccBalanceCache?.balance ?? null,
          degraded: true,
          warning: "老虎网上游接口暂不可达，已展示最近缓存或降级状态",
          code: safe.code,
          requestId,
        },
        200
      );
    }
    return json({ error: safe.message, code: safe.code, requestId }, safe.status);
  }
}
