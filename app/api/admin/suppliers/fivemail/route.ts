import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { adminAuthErrorResponse, getServerSuperAdminContext } from "@/lib/auth/require-admin";
import { resolveSupplierUsdCnyRate } from "@/lib/providers/core/supplier-usd-rate";
import {
  fetchFivemailBalance,
  fetchFivemailShopProductList,
  isFivemailAutoPurchaseEnabled,
  isFivemailConfigured,
} from "@/lib/providers/fivemail/client";

export const dynamic = "force-dynamic";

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
    return adminAuthErrorResponse(admin, { fallbackCode: "FIVEMAIL_ADMIN_REQUIRED", requestId });
  }

  if (!isFivemailConfigured()) {
    return json(
      {
        error: "5mail 接码邮箱供应商尚未配置服务端密钥参数。",
        code: "FIVEMAIL_NOT_CONFIGURED",
        configured: false,
        purchaseEnabled: false,
        requestId,
      },
      503
    );
  }

  const url = new URL(request.url);
  const resource = url.searchParams.get("resource") ?? "balance";

  try {
    if (resource === "products") {
      const [list, fx] = await Promise.all([
        fetchFivemailShopProductList(),
        resolveSupplierUsdCnyRate(),
      ]);
      const rawItems = Array.isArray(list) ? list : [];
      const products = rawItems.slice(0, 100).map((item, index) => {
        const row = item as Record<string, unknown>;
        return {
          id: String(row.id ?? row.goods_id ?? row.code ?? index),
          name: String(row.name ?? row.title ?? "未命名接码商品"),
          price: row.price ?? row.amount ?? null,
          stock: row.stock ?? row.count ?? null,
          currency: "USD",
        };
      });
      return json({
        supplier: "5mail API 接码邮箱",
        products,
        total: rawItems.length,
        usdtCnyRate: fx.rate,
        usdtCnyRateSource: fx.source,
        configured: true,
        purchaseEnabled: isFivemailAutoPurchaseEnabled(),
        requestId,
      });
    }

    const [res, fx] = await Promise.all([
      fetchFivemailBalance(),
      resolveSupplierUsdCnyRate(),
    ]);
    return json({
      supplier: "5mail API 接码邮箱",
      balance: {
        balance: res.balance === null ? "0.00" : String(res.balance),
        currency: "USD",
        usdtCnyRate: fx.rate,
        usdtCnyRateSource: fx.source,
      },
      configured: true,
      purchaseEnabled: isFivemailAutoPurchaseEnabled(),
      requestId,
    });
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error && typeof error.code === "string"
        ? error.code
        : "FIVEMAIL_READ_FAILED";
    return json(
      {
        error: "读取 5mail 上游状态失败，请检查配置或网络连通性。",
        code,
        configured: true,
        purchaseEnabled: isFivemailAutoPurchaseEnabled(),
        requestId,
      },
      502
    );
  }
}
