import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { adminAuthErrorResponse, getServerSuperAdminContext } from "@/lib/auth/require-admin";
import { resolveSupplierUsdCnyRate } from "@/lib/providers/core/supplier-usd-rate";
import {
  fetchFivesimProfile,
  isFivesimAutoPurchaseEnabled,
  isFivesimConfigured,
} from "@/lib/providers/fivesim/client";

export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  const response = NextResponse.json(body, { status });
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}

export async function GET() {
  const requestId = randomUUID();
  const admin = await getServerSuperAdminContext();
  if (!admin.ok) {
    return adminAuthErrorResponse(admin, { fallbackCode: "FIVESIM_ADMIN_REQUIRED", requestId });
  }

  if (!isFivesimConfigured()) {
    return json(
      {
        error: "5SIM 全球接码供应商尚未配置服务端密钥参数。",
        code: "FIVESIM_NOT_CONFIGURED",
        configured: false,
        purchaseEnabled: false,
        requestId,
      },
      503
    );
  }

  try {
    const [profile, fx] = await Promise.all([
      fetchFivesimProfile(),
      resolveSupplierUsdCnyRate(),
    ]);
    return json({
      supplier: "5SIM 全球接码",
      balance: {
        balance: String(profile.balance),
        frozenBalance: String(profile.frozenBalance),
        rating: profile.rating,
        currency: "USD",
        usdtCnyRate: fx.rate,
        usdtCnyRateSource: fx.source,
      },
      configured: true,
      purchaseEnabled: isFivesimAutoPurchaseEnabled(),
      requestId,
    });
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error && typeof error.code === "string"
        ? error.code
        : "FIVESIM_READ_FAILED";
    return json(
      {
        error: "读取 5SIM 上游余额与状态失败，请检查配置或网络连通性。",
        code,
        configured: true,
        purchaseEnabled: isFivesimAutoPurchaseEnabled(),
        requestId,
      },
      502
    );
  }
}
