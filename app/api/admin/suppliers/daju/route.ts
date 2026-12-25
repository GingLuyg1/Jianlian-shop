import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { adminAuthErrorResponse, getServerSuperAdminContext } from "@/lib/auth/require-admin";
import { createDajuClient, getDajuConfiguration } from "@/lib/providers/daju/client";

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
    return adminAuthErrorResponse(admin, { fallbackCode: "DAJU_ADMIN_REQUIRED", requestId });
  }

  const config = getDajuConfiguration();
  if (!config.configured) {
    return json(
      {
        error: "大橘AI 供应商尚未配置服务端密钥参数（历史受控只读渠道）。",
        code: "DAJU_CONFIGURATION_MISSING",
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
    const client = createDajuClient();
    if (resource === "products") {
      const products = await client.getProducts();
      const rawItems = Array.isArray(products) ? products : [];
      return json({
        supplier: "大橘AI（历史受控）",
        products: rawItems.slice(0, 100),
        total: rawItems.length,
        configured: true,
        purchaseEnabled: false,
        requestId,
      });
    }

    const balance = await client.getBalance();
    return json({
      supplier: "大橘AI（历史受控）",
      balance,
      configured: true,
      purchaseEnabled: false,
      requestId,
    });
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error && typeof error.code === "string"
        ? error.code
        : "DAJU_READ_FAILED";
    return json(
      {
        error: "读取大橘AI 只读状态失败，请检查历史渠道状态或配置。",
        code,
        configured: true,
        purchaseEnabled: false,
        requestId,
      },
      502
    );
  }
}
