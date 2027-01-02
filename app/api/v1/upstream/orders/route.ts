import { NextRequest, NextResponse } from "next/server";

import { uuidToStablePositiveInt } from "@/lib/shared-protocol/acg-faka-catalog";
import { executeDistributionOrder } from "@/lib/v1/distribution-order-service";
import {
  authenticateDujiaoUpstreamRequest,
  dujiaoJsonError,
} from "@/lib/v1/dujiao-upstream-auth";
import { loadDujiaoUpstreamCatalog } from "@/lib/v1/dujiao-upstream-catalog";
import { validateWebhookUrlSyntax } from "@/lib/v1/webhook-ssrf-guard.mjs";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await authenticateDujiaoUpstreamRequest(request, "POST");
  if (!auth.ok) return auth.response;

  let body: Record<string, unknown>;
  try {
    const parsed = auth.rawBody ? (JSON.parse(auth.rawBody) as unknown) : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return dujiaoJsonError(400, "invalid_json", "请求体必须是 JSON 对象");
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return dujiaoJsonError(400, "invalid_json", "JSON 解析失败");
  }

  const rawSkuId = Number(body.sku_id);
  const rawQuantity = Number(body.quantity ?? 1);
  const downstreamOrderNo = String(body.downstream_order_no ?? "").trim();
  const rawCallbackUrl = String(body.callback_url ?? "").trim();
  const traceId = String(body.trace_id ?? "").trim().slice(0, 64);

  if (!Number.isSafeInteger(rawSkuId) || rawSkuId < 1) {
    return dujiaoJsonError(400, "invalid_sku_id", "sku_id 必须是有效的正整数");
  }
  if (!Number.isInteger(rawQuantity) || rawQuantity < 1 || rawQuantity > 50) {
    return dujiaoJsonError(400, "invalid_quantity", "购买数量须为 1~50 之间的整数");
  }
  const quantity = rawQuantity;
  if (!downstreamOrderNo || !/^[A-Za-z0-9._:-]{1,64}$/.test(downstreamOrderNo)) {
    return dujiaoJsonError(400, "invalid_order_no", "downstream_order_no 格式无效");
  }

  let validatedCallbackUrl: string | null = null;
  if (rawCallbackUrl) {
    const check = validateWebhookUrlSyntax(rawCallbackUrl);
    if (!check.ok) {
      return dujiaoJsonError(400, "invalid_callback_url", check.error);
    }
    validatedCallbackUrl = check.normalizedUrl;
  }

  try {
    const { skuTargetsByNumericId } = await loadDujiaoUpstreamCatalog(auth.service, {
      pricingConfig: auth.pricingConfig,
    });
    const target = skuTargetsByNumericId.get(rawSkuId);
    if (!target) {
      return dujiaoJsonError(404, "sku_not_found", "未找到对应的可分销自动发货 SKU");
    }

    const result = await executeDistributionOrder(auth.service, {
      channel: "dujiao_upstream",
      userId: auth.userId,
      email: auth.email,
      appId: auth.appId,
      balance: auth.balance,
      productCode: target.productCode,
      race: target.race,
      quantity,
      contact: traceId ? `trace:${traceId}` : "",
      requestNo: downstreamOrderNo,
      overrideCallbackUrl: validatedCallbackUrl,
      pricingConfig: auth.pricingConfig,
    });

    if (!result.ok) {
      return dujiaoJsonError(422, "order_rejected", result.msg);
    }

    const tradeData = result.data;
    const orderNo = String(tradeData.tradeNo ?? "");
    const secretText = typeof tradeData.secret === "string" ? tradeData.secret : "";
    const isDelivered = Number(tradeData.delivery_status) === 1;
    const cards = isDelivered && secretText ? secretText.split(/\r?\n/).filter(Boolean) : [];

    return NextResponse.json(
      {
        ok: true,
        order_id: uuidToStablePositiveInt(orderNo),
        order_no: orderNo,
        downstream_order_no: downstreamOrderNo,
        status: isDelivered ? "delivered" : "processing",
        total_amount: Number(tradeData.amount ?? 0).toFixed(2),
        currency: "CNY",
        fulfillment: {
          type: "auto",
          status: isDelivered ? "delivered" : "pending",
          payload: isDelivered ? secretText : "",
          cards,
        },
        stock: Number(tradeData.stock ?? 0),
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (err) {
    console.error("[DujiaoUpstream] create order error:", err instanceof Error ? err.message : String(err));
    return dujiaoJsonError(500, "order_create_failed", "上游创建订单失败，请稍后查询确认");
  }
}
