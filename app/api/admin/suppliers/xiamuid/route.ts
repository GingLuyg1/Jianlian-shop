import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { adminAuthErrorResponse, getServerSuperAdminContext } from "@/lib/auth/require-admin";
import { notifySupplierInsufficientBalance } from "@/lib/providers/core/supplier-balance-alert";
import {
  createXiamuidClient,
  getSafeXiamuidError,
  isXiamuidAutoPurchaseEnabled,
} from "@/lib/providers/xiamuid/client";

export const dynamic = "force-dynamic";

const XIAMUID_BALANCE_CACHE_TTL_MS = 30_000;
let xiamuidBalanceCache: { expiresAt: number; balance: unknown } | null = null;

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
    return adminAuthErrorResponse(admin, { fallbackCode: "XIAMUID_ADMIN_REQUIRED", requestId });
  }

  const url = new URL(request.url);
  const resource = url.searchParams.get("resource") ?? "balance";
  const forceRefresh = url.searchParams.get("refresh") === "1";

  try {
    const client = createXiamuidClient();

    if (resource === "balance") {
      if (!forceRefresh && xiamuidBalanceCache && xiamuidBalanceCache.expiresAt > Date.now()) {
        return json({
          supplier: "下木供应链",
          balance: xiamuidBalanceCache.balance,
          purchaseEnabled: isXiamuidAutoPurchaseEnabled(),
          cached: true,
          requestId,
        });
      }

      const balance = await client.getBalance();
      xiamuidBalanceCache = { expiresAt: Date.now() + XIAMUID_BALANCE_CACHE_TTL_MS, balance };
      const numericBalance = Number(balance.balance);
      const lowThreshold = Number(process.env.XIAMUID_LOW_BALANCE_THRESHOLD_CNY) || 20;
      if (Number.isFinite(numericBalance) && numericBalance < lowThreshold) {
        void notifySupplierInsufficientBalance({
          supplierCode: "xiamuid",
          supplierName: "下木供应链",
          availableBalance: balance.balance,
          currency: balance.currency || "CNY",
          reason: `LOW_BALANCE_THRESHOLD (< ${lowThreshold} CNY)`,
        });
      }

      return json({
        supplier: "下木供应链",
        balance,
        purchaseEnabled: isXiamuidAutoPurchaseEnabled(),
        requestId,
      });
    }

    if (resource === "products") {
      const q = url.searchParams.get("q")?.slice(0, 120) ?? "";
      const products = await client.getProducts(q);
      return json({
        supplier: "下木供应链",
        products,
        purchaseEnabled: isXiamuidAutoPurchaseEnabled(),
        requestId,
      });
    }

    if (resource === "product" || resource === "stock") {
      const id = url.searchParams.get("id")?.trim() ?? "";
      if (!id) {
        return json({ error: "供应商商品 ID 无效", code: "XIAMUID_PRODUCT_ID_INVALID", requestId }, 400);
      }
      const product = await client.getProduct(id);
      if (resource === "stock") {
        return json({
          supplier: "下木供应链",
          productId: String(product.id),
          stock: product.stock,
          price: product.price,
          currency: product.currency,
          isAuto: product.isAuto,
          checkedAt: new Date().toISOString(),
          purchaseEnabled: isXiamuidAutoPurchaseEnabled(),
          requestId,
        });
      }
      return json({
        supplier: "下木供应链",
        product,
        purchaseEnabled: isXiamuidAutoPurchaseEnabled(),
        requestId,
      });
    }

    return json({ error: "不支持的供应商查询", code: "XIAMUID_RESOURCE_INVALID", requestId }, 400);
  } catch (error) {
    const safe = getSafeXiamuidError(error);
    console.error("[XiamuidAdmin] supplier read failed", { requestId, code: safe.code });
    if (resource === "balance" && safe.code !== "XIAMUID_NOT_CONFIGURED") {
      return json(
        {
          supplier: "下木供应链",
          balance: xiamuidBalanceCache?.balance ?? null,
          degraded: true,
          warning: "下木供应链上游接口暂不可达，已展示最近缓存或降级状态",
          code: safe.code,
          requestId,
        },
        200
      );
    }
    return json({ error: safe.message, code: safe.code, requestId }, safe.status);
  }
}
