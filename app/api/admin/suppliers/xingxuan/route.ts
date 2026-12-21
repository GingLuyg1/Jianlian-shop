import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { adminAuthErrorResponse, getServerSuperAdminContext } from "@/lib/auth/require-admin";
import { notifySupplierInsufficientBalance } from "@/lib/providers/core/supplier-balance-alert";
import {
  createXingxuanClient,
  getSafeXingxuanError,
  isXingxuanAutoPurchaseEnabled,
} from "@/lib/providers/xingxuan/client";

export const dynamic = "force-dynamic";

const XINGXUAN_BALANCE_CACHE_TTL_MS = 30_000;
let xingxuanBalanceCache: { expiresAt: number; balance: unknown } | null = null;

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
    return adminAuthErrorResponse(admin, { fallbackCode: "XINGXUAN_ADMIN_REQUIRED", requestId });
  }

  const url = new URL(request.url);
  const resource = url.searchParams.get("resource") ?? "balance";
  const forceRefresh = url.searchParams.get("refresh") === "1";

  try {
    const client = createXingxuanClient();

    if (resource === "balance") {
      if (!forceRefresh && xingxuanBalanceCache && xingxuanBalanceCache.expiresAt > Date.now()) {
        return json({
          supplier: "星选AI",
          balance: xingxuanBalanceCache.balance,
          purchaseEnabled: isXingxuanAutoPurchaseEnabled(),
          cached: true,
          requestId,
        });
      }

      const balance = await client.getBalance();
      xingxuanBalanceCache = { expiresAt: Date.now() + XINGXUAN_BALANCE_CACHE_TTL_MS, balance };
      const numericBalance = Number(balance.balance);
      if (Number.isFinite(numericBalance) && numericBalance < 10) {
        void notifySupplierInsufficientBalance({
          supplierCode: "xingxuan",
          supplierName: "星选AI",
          availableBalance: balance.balance,
          currency: balance.currency || "CNY",
          reason: "LOW_BALANCE_THRESHOLD (< 10 CNY)",
        });
      }

      return json({
        supplier: "星选AI",
        balance,
        purchaseEnabled: isXingxuanAutoPurchaseEnabled(),
        requestId,
      });
    }

    if (resource === "products") {
      const q = url.searchParams.get("q")?.slice(0, 120) ?? "";
      const products = await client.getProducts(q);
      return json({
        supplier: "星选AI",
        products,
        purchaseEnabled: isXingxuanAutoPurchaseEnabled(),
        requestId,
      });
    }

    if (resource === "product" || resource === "stock") {
      const id = url.searchParams.get("id")?.trim() ?? "";
      if (!id) {
        return json({ error: "供应商商品 ID 无效", code: "XINGXUAN_PRODUCT_ID_INVALID", requestId }, 400);
      }
      const product = await client.getProduct(id);
      if (resource === "stock") {
        return json({
          supplier: "星选AI",
          productId: String(product.id),
          stock: product.stock,
          price: product.price,
          currency: product.currency,
          isAuto: product.isAuto,
          checkedAt: new Date().toISOString(),
          purchaseEnabled: isXingxuanAutoPurchaseEnabled(),
          requestId,
        });
      }
      return json({
        supplier: "星选AI",
        product,
        purchaseEnabled: isXingxuanAutoPurchaseEnabled(),
        requestId,
      });
    }

    return json({ error: "不支持的供应商查询", code: "XINGXUAN_RESOURCE_INVALID", requestId }, 400);
  } catch (error) {
    const safe = getSafeXingxuanError(error);
    console.error("[XingxuanAdmin] supplier read failed", { requestId, code: safe.code });
    if (resource === "balance" && safe.code !== "XINGXUAN_NOT_CONFIGURED") {
      return json(
        {
          supplier: "星选AI",
          balance: xingxuanBalanceCache?.balance ?? null,
          degraded: true,
          warning: "星选AI 上游接口暂不可达，已展示最近缓存或降级状态",
          code: safe.code,
          requestId,
        },
        200
      );
    }
    return json({ error: safe.message, code: safe.code, requestId }, safe.status);
  }
}
