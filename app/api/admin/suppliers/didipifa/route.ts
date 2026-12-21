import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { adminAuthErrorResponse, getServerSuperAdminContext } from "@/lib/auth/require-admin";
import { notifySupplierInsufficientBalance } from "@/lib/providers/core/supplier-balance-alert";
import {
  createDidipifaClient,
  getSafeDidipifaError,
  isDidipifaAutoPurchaseEnabled,
} from "@/lib/providers/didipifa/client";

export const dynamic = "force-dynamic";

const DIDIPIFA_BALANCE_CACHE_TTL_MS = 30_000;
let didipifaBalanceCache: { expiresAt: number; balance: unknown } | null = null;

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
    return adminAuthErrorResponse(admin, { fallbackCode: "DIDIPIFA_ADMIN_REQUIRED", requestId });
  }

  const url = new URL(request.url);
  const resource = url.searchParams.get("resource") ?? "balance";
  const forceRefresh = url.searchParams.get("refresh") === "1";

  try {
    const client = createDidipifaClient();

    if (resource === "balance") {
      if (!forceRefresh && didipifaBalanceCache && didipifaBalanceCache.expiresAt > Date.now()) {
        return json({
          supplier: "滴滴批发网",
          balance: didipifaBalanceCache.balance,
          purchaseEnabled: isDidipifaAutoPurchaseEnabled(),
          cached: true,
          requestId,
        });
      }

      const balance = await client.getBalance();
      didipifaBalanceCache = { expiresAt: Date.now() + DIDIPIFA_BALANCE_CACHE_TTL_MS, balance };
      const numericBalance = Number(balance.balance);
      const lowBalanceThreshold = Number(process.env.DIDIPIFA_LOW_BALANCE_THRESHOLD_CNY) || 20;
      if (Number.isFinite(numericBalance) && numericBalance < lowBalanceThreshold) {
        void notifySupplierInsufficientBalance({
          supplierCode: "didipifa",
          supplierName: "滴滴批发网",
          availableBalance: balance.balance,
          currency: balance.currency || "CNY",
          reason: `LOW_BALANCE_THRESHOLD (< ${lowBalanceThreshold} CNY)`,
        });
      }

      return json({
        supplier: "滴滴批发网",
        balance,
        purchaseEnabled: isDidipifaAutoPurchaseEnabled(),
        requestId,
      });
    }

    if (resource === "products") {
      const q = url.searchParams.get("q")?.slice(0, 120) ?? "";
      const products = await client.getProducts(q);
      return json({
        supplier: "滴滴批发网",
        products,
        purchaseEnabled: isDidipifaAutoPurchaseEnabled(),
        requestId,
      });
    }

    if (resource === "product") {
      const id = url.searchParams.get("id")?.trim() ?? "";
      if (!id) {
        return json({ error: "供应商商品 ID 无效", code: "DIDIPIFA_PRODUCT_ID_INVALID", requestId }, 400);
      }
      const product = await client.getProduct(id);
      return json({
        supplier: "滴滴批发网",
        product,
        purchaseEnabled: isDidipifaAutoPurchaseEnabled(),
        requestId,
      });
    }

    return json({ error: "不支持的供应商查询", code: "DIDIPIFA_RESOURCE_INVALID", requestId }, 400);
  } catch (error) {
    const safe = getSafeDidipifaError(error);
    console.error("[DidipifaAdmin] supplier read failed", { requestId, code: safe.code });
    if (resource === "balance" && safe.code !== "DIDIPIFA_NOT_CONFIGURED") {
      return json(
        {
          supplier: "滴滴批发网",
          balance: didipifaBalanceCache?.balance ?? null,
          degraded: true,
          warning: "滴滴批发网上游接口暂不可达，已展示最近缓存或降级状态",
          code: safe.code,
          requestId,
        },
        200
      );
    }
    return json({ error: safe.message, code: safe.code, requestId }, safe.status);
  }
}
