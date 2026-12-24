import { NextResponse } from "next/server";

import { adminAuthErrorResponse, getServerAdminContext } from "@/lib/auth/require-admin";
import {
  buildOrderDeliveryEmailContent,
  maskDeliverySnippet,
} from "@/lib/email/order-delivery-email";
import { hasEsimLpaDelivery, parseEsimDeliveryBlocks } from "@/lib/orders/esim-delivery";

export const dynamic = "force-dynamic";

const PREVIEW_SENDER_EMAIL = "Xilu@jianlian.shop";
const PREVIEW_ORDER_NO = "JL-PREVIEW-ESIM-001";
const PREVIEW_PRODUCT_NAME = "美国旅行高速流量 eSIM";
const PREVIEW_SKU_TITLE = "1GB · 7 天（美国本土 4G/5G 高速漫游）";
const PREVIEW_TOTAL_AMOUNT = 29.9;
const PREVIEW_CURRENCY = "CNY";
const PREVIEW_SMDP_ADDRESS = "rsp-3104.idemia.io";
const PREVIEW_ACTIVATION_CODE = "DEMO-ACT-CODE-2026-PREVIEW";
const PREVIEW_ICCID = "8900000000000000001";
const PREVIEW_EXPIRATION_DATE = "2027-06-22";
const PREVIEW_QUERY_TOKEN = "PREVIEW-DEMO-TOKEN-READONLY";

const PREVIEW_DELIVERY_CONTENT = [
  `LPA:1$${PREVIEW_SMDP_ADDRESS}$${PREVIEW_ACTIVATION_CODE}`,
  `SM-DP+ 地址: ${PREVIEW_SMDP_ADDRESS}`,
  `激活码: ${PREVIEW_ACTIVATION_CODE}`,
  `ICCID: ${PREVIEW_ICCID}`,
  `有效期至: ${PREVIEW_EXPIRATION_DATE}`,
].join("\n");

const PREVIEW_DELIVERY_NOTE =
  "请在稳定 Wi-Fi 环境下扫码或手动输入 SM-DP+ 地址与激活码安装；抵达目的地后开启该 eSIM 的「数据漫游」即可自动联网。本页面为只读演示样例，不涉及真实卡密或扣款。";

export async function GET() {
  const admin = await getServerAdminContext();
  if (!admin.ok) {
    return adminAuthErrorResponse(admin);
  }

  const siteBaseUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.jianlian.shop").replace(/\/+$/, "");
  const deliveredAtIso = new Date().toISOString();
  const deliveredAtText = `${new Date(deliveredAtIso).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
  })} (北京时间)`;

  const queryUrl = `${siteBaseUrl}/order-query?orderNo=${encodeURIComponent(PREVIEW_ORDER_NO)}&token=${encodeURIComponent(PREVIEW_QUERY_TOKEN)}`;
  const isEsim = hasEsimLpaDelivery(PREVIEW_DELIVERY_CONTENT);

  const baseEmailPayload = {
    orderNo: PREVIEW_ORDER_NO,
    totalAmount: PREVIEW_TOTAL_AMOUNT,
    currency: PREVIEW_CURRENCY,
    deliveredAtText,
    items: [
      {
        productName: PREVIEW_PRODUCT_NAME,
        skuTitle: PREVIEW_SKU_TITLE,
        quantity: 1,
        lineTotal: PREVIEW_TOTAL_AMOUNT,
      },
    ],
    deliveryPreviews: [
      {
        productName: `${PREVIEW_PRODUCT_NAME} (${PREVIEW_SKU_TITLE})`,
        maskedContent: maskDeliverySnippet(PREVIEW_DELIVERY_CONTENT),
        fullContent: PREVIEW_DELIVERY_CONTENT,
        deliveryNote: PREVIEW_DELIVERY_NOTE,
        isEsim,
      },
    ],
    queryUrl,
    queryToken: PREVIEW_QUERY_TOKEN,
    isPreviewSample: true,
  };

  // Default customer auto-delivery email masks secrets and directs buyer to the on-site QR page;
  // also expose full-content email variant so admins can inspect manual/full-delivery rendering.
  const email = buildOrderDeliveryEmailContent({
    ...baseEmailPayload,
    includeFullContent: false,
  });
  const emailFullContent = buildOrderDeliveryEmailContent({
    ...baseEmailPayload,
    includeFullContent: true,
  });

  const parsedItems = parseEsimDeliveryBlocks(
    [
      {
        id: "preview-esim-delivery-1",
        product_name: `${PREVIEW_PRODUCT_NAME} · ${PREVIEW_SKU_TITLE}`,
        content: PREVIEW_DELIVERY_CONTENT,
        delivered_at: deliveredAtIso,
        delivery_note: PREVIEW_DELIVERY_NOTE,
      },
    ],
    PREVIEW_PRODUCT_NAME
  );

  return NextResponse.json(
    {
      isPreview: true,
      readOnly: true,
      senderEmail: PREVIEW_SENDER_EMAIL,
      order: {
        orderNo: PREVIEW_ORDER_NO,
        productName: PREVIEW_PRODUCT_NAME,
        skuTitle: PREVIEW_SKU_TITLE,
        quantity: 1,
        totalAmount: PREVIEW_TOTAL_AMOUNT,
        currency: PREVIEW_CURRENCY,
        deliveredAtIso,
        deliveredAtText,
        queryUrl,
        queryToken: PREVIEW_QUERY_TOKEN,
      },
      deliveryContent: PREVIEW_DELIVERY_CONTENT,
      deliveryNote: PREVIEW_DELIVERY_NOTE,
      parsedItems,
      email,
      emailFullContent,
    },
    {
      headers: { "Cache-Control": "no-store" },
    }
  );
}
