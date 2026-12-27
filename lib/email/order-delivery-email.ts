import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { queueAndDispatchPreRenderedEmail } from "@/lib/email/jobs";
import { sendEmail } from "@/lib/email/provider";
import { hasEsimLpaDelivery } from "@/lib/orders/esim-delivery";
import { generateOrderQueryToken, hashOrderQueryToken } from "@/lib/orders/order-query-service";
import { sanitizeCustomerDeliveryText } from "@/lib/orders/sanitize-customer-delivery";
import { applyTgCodeProxiesToDeliveries } from "@/lib/tg-code/proxy-service";

const SITE_BASE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.jianlian.shop").replace(/\/+$/, "");
const TOKEN_TTL_DAYS = 30;
const GUEST_EMAIL_DOMAIN = "@guest.jianlian.shop";

export type DeliveryEmailItem = {
  productName: string;
  skuTitle?: string | null;
  quantity: number;
  lineTotal: number;
};

export type DeliveryEmailPreviewEntry = {
  productName?: string | null;
  maskedContent: string;
  fullContent?: string | null;
  deliveryNote?: string | null;
  isEsim?: boolean;
};

export type OrderDeliveryEmailPayload = {
  orderNo: string;
  totalAmount: number;
  currency: string;
  deliveredAtText: string;
  items: DeliveryEmailItem[];
  deliveryPreviews: DeliveryEmailPreviewEntry[];
  queryUrl: string;
  queryToken: string;
  isPreviewSample?: boolean;
  includeFullContent?: boolean;
};

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatMoney(value: number, currency: string) {
  const prefix = currency === "CNY" ? "¥" : `${currency} `;
  return `${prefix}${Number(value || 0).toFixed(2)}`;
}

export function maskDeliverySnippet(raw: string | null | undefined): string {
  const cleaned = String(sanitizeCustomerDeliveryText(raw) ?? "").trim();
  if (!cleaned) return "已准备就绪，请点击下方安全短链查收";
  const firstLine = cleaned.split(/\r?\n/)[0]?.trim() || cleaned;
  if (/^LPA:1\$/i.test(firstLine)) {
    const tail = firstLine.length > 4 ? firstLine.slice(-4) : "****";
    return `eSIM 激活凭证 (LPA:1$ •••• ${tail})`;
  }
  if (firstLine.length <= 8) return `${firstLine.slice(0, 2)}****`;
  return `${firstLine.slice(0, 4)} •••• ${firstLine.slice(-4)}`;
}

export function buildOrderDeliveryEmailContent(input: OrderDeliveryEmailPayload) {
  const showFull = Boolean(input.includeFullContent);
  const containsEsim = input.deliveryPreviews.some(
    (entry) =>
      Boolean(entry.isEsim) ||
      hasEsimLpaDelivery(entry.fullContent) ||
      hasEsimLpaDelivery(entry.maskedContent)
  );
  const badgeText = input.isPreviewSample ? "预览样例 · 订单已完成" : "订单已完成 · 已发货";
  const subjectPrefix = input.isPreviewSample ? "【发卡邮件效果预览】" : "【Jianlian】";
  const subject = containsEsim
    ? `${subjectPrefix}您的 eSIM 订单 ${input.orderNo} 已自动发货，请查收安装二维码与激活码`
    : showFull
      ? `${subjectPrefix}您的订单 ${input.orderNo} 已发货，请查收发货内容`
      : `${subjectPrefix}您的订单 ${input.orderNo} 已发货，点击安全短链查收卡密`;

  const itemsHtml = input.items
    .map((item) => {
      const skuHtml = item.skuTitle
        ? `<div style="margin-top:3px;font-size:12px;color:#64748b;">规格：${escapeHtml(item.skuTitle)}</div>`
        : "";
      return `
        <tr>
          <td style="padding:12px 14px;border-bottom:1px solid #f1f5f9;vertical-align:top;">
            <div style="font-size:14px;font-weight:600;color:#0f172a;line-height:1.45;">${escapeHtml(item.productName)}</div>
            ${skuHtml}
          </td>
          <td style="padding:12px 10px;border-bottom:1px solid #f1f5f9;text-align:center;font-size:13px;color:#475569;white-space:nowrap;">× ${item.quantity}</td>
          <td style="padding:12px 14px;border-bottom:1px solid #f1f5f9;text-align:right;font-size:14px;font-weight:600;color:#0f172a;white-space:nowrap;">${escapeHtml(formatMoney(item.lineTotal, input.currency))}</td>
        </tr>`;
    })
    .join("");

  const previewHtml = input.deliveryPreviews
    .map((entry, idx) => {
      const safeFull = entry.fullContent ? sanitizeCustomerDeliveryText(entry.fullContent) : null;
      const safeMasked = sanitizeCustomerDeliveryText(entry.maskedContent) ?? entry.maskedContent;
      const safeNote = entry.deliveryNote ? sanitizeCustomerDeliveryText(entry.deliveryNote) : null;
      const noteHtml = safeNote
        ? `<div style="margin-top:8px;padding-top:8px;border-top:1px dashed #e2e8f0;font-size:12px;color:#475569;line-height:1.6;"><strong>使用说明：</strong>${escapeHtml(safeNote)}</div>`
        : "";
      const displayText = showFull && safeFull ? safeFull : safeMasked;
      return `
        <div style="margin-top:${idx === 0 ? "0" : "10px"};padding:12px 14px;border-radius:10px;background:#ffffff;border:1px solid #f3e3d3;">
          <div style="font-size:11px;font-weight:600;color:#78716c;letter-spacing:0.4px;text-transform:uppercase;">
            ${showFull ? "发货内容" : "交付凭证"} #${idx + 1}${entry.productName ? ` · ${escapeHtml(entry.productName)}` : ""}
          </div>
          <div style="margin-top:6px;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:13.5px;font-weight:600;color:#0f172a;line-height:1.6;white-space:pre-wrap;word-break:break-all;">
            ${escapeHtml(displayText)}
          </div>
          ${noteHtml}
        </div>`;
    })
    .join("");

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#fbf7f1;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei','Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1c1917;-webkit-font-smoothing:antialiased;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#fbf7f1;padding:28px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:20px;border:1px solid #f0e2d4;overflow:hidden;box-shadow:0 12px 32px rgba(180,83,9,0.08);">
          <!-- Header -->
          <tr>
            <td style="padding:28px 28px 22px;background:linear-gradient(135deg,#c2410c 0%,#ea580c 52%,#f97316 100%);color:#ffffff;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <div style="font-size:19px;font-weight:700;letter-spacing:-0.3px;">Jianlian Shop</div>
                    <div style="margin-top:4px;font-size:12px;color:rgba(255,255,255,0.85);">全球数字商品与礼品卡 · 自动极速交付中心</div>
                  </td>
                  <td align="right" style="vertical-align:top;">
                    <span style="display:inline-block;padding:5px 12px;border-radius:999px;background:rgba(255,255,255,0.18);border:1px solid rgba(255,255,255,0.42);color:#ffffff;font-size:12px;font-weight:600;white-space:nowrap;">
                      ✓ ${escapeHtml(badgeText)}
                    </span>
                  </td>
                </tr>
              </table>
              <div style="margin-top:20px;font-size:21px;font-weight:700;line-height:1.35;">您的商品已发货，可随时一键查收卡密</div>
              <div style="margin-top:6px;font-size:13px;color:rgba(255,255,255,0.9);line-height:1.6;">
                即使已关闭下单页面或使用游客购买，通过下方专属安全短链即可直接查看并一键复制完整卡密。
              </div>
            </td>
          </tr>

          <!-- Order Summary Meta -->
          <tr>
            <td style="padding:24px 28px 8px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#fffaf5;border:1px solid #f3e3d3;border-radius:14px;">
                <tr>
                  <td style="padding:14px 16px;width:55%;border-right:1px solid #f3e3d3;">
                    <div style="font-size:11px;color:#78716c;">订单编号</div>
                    <div style="margin-top:4px;font-family:'SFMono-Regular',Consolas,monospace;font-size:14px;font-weight:700;color:#1c1917;word-break:break-all;">${escapeHtml(input.orderNo)}</div>
                  </td>
                  <td style="padding:14px 16px;width:45%;">
                    <div style="font-size:11px;color:#78716c;">实付金额 · 交付时间</div>
                    <div style="margin-top:4px;font-size:15px;font-weight:700;color:#ea580c;">${escapeHtml(formatMoney(input.totalAmount, input.currency))}</div>
                    <div style="margin-top:2px;font-size:11px;color:#78716c;">${escapeHtml(input.deliveredAtText)}</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- CTA Card: Secure Short Link -->
          <tr>
            <td style="padding:16px 28px;">
              <div style="padding:20px;border-radius:16px;background:linear-gradient(180deg,#fff7ed 0%,#fffbf7 100%);border:1px solid #fed7aa;">
                <div style="font-size:14px;font-weight:700;color:#9a3412;">${showFull ? "📦 您的发货内容与查单通道" : "🔐 安全卡密与查单直达通道"}</div>
                <div style="margin-top:6px;font-size:12.5px;color:#57534e;line-height:1.6;">
                  ${showFull ? "以下为您本次订单的完整发货内容，请妥善保存；也可随时通过下方专属短链在官网免登录查单。" : "为防止邮件转发导致卡密泄露，正文仅展示脱敏摘要。点击下方专属加密短链即可在官网秒开完整卡密（有效期内免登录，支持一键复制）。"}
                </div>

                ${previewHtml ? `<div style="margin-top:14px;">${previewHtml}</div>` : ""}

                ${
                  containsEsim
                    ? `<div style="margin-top:14px;padding:14px 16px;border-radius:12px;background:#f0f9ff;border:1px solid #bae6fd;color:#0c4a6e;font-size:12.5px;line-height:1.7;">
                  <div style="font-weight:700;color:#075985;margin-bottom:4px;">📱 eSIM 扫码 / 手动安装指引（隐私保护：站内本地生成二维码）</div>
                  <div><strong>iOS (iPhone / iPad)：</strong>打开「设置」→「蜂窝网络」→「添加 eSIM」→「使用二维码」，点击下方安全短链在站内订单页直接扫码安装（或选择「手动输入详细信息」，填写订单页展示的 SM-DP+ 地址与激活码）。</div>
                  <div style="margin-top:4px;"><strong>Android (Pixel / 三星等支持 eSIM 机型)：</strong>打开「设置」→「网络和互联网 / 连接」→「SIM 卡管理器」→「添加 eSIM」，扫描站内订单页高清二维码或手动输入 LPA 激活串。</div>
                  <div style="margin-top:4px;color:#0369a1;">提示：请在稳定 Wi-Fi 环境下安装；抵达目的地后开启该 eSIM 的「数据漫游」即可自动联网。为保护激活码安全，邮件不调用第三方二维码接口。</div>
                </div>`
                    : ""
                }

                <div style="margin-top:18px;text-align:center;">
                  <a href="${escapeHtml(input.queryUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 28px;border-radius:12px;background:linear-gradient(135deg,#ea580c 0%,#f97316 100%);color:#ffffff;font-size:15px;font-weight:700;text-decoration:none;box-shadow:0 6px 16px rgba(234,88,12,0.28);">
                    ${containsEsim ? "立即打开站内 eSIM 二维码与激活码 →" : "立即查看并复制完整卡密 →"}
                  </a>
                </div>

                <div style="margin-top:14px;padding-top:12px;border-top:1px dashed #fed7aa;font-size:11.5px;color:#78716c;line-height:1.6;word-break:break-all;">
                  <div><strong>备用直达链接：</strong><a href="${escapeHtml(input.queryUrl)}" style="color:#c2410c;text-decoration:underline;">${escapeHtml(input.queryUrl)}</a></div>
                  <div style="margin-top:4px;"><strong>查单凭证（30 天有效）：</strong><code style="padding:2px 6px;border-radius:6px;background:#ffedd5;color:#9a3412;font-family:monospace;">${escapeHtml(input.queryToken)}</code></div>
                </div>
              </div>
            </td>
          </tr>

          <!-- Order Items Table -->
          <tr>
            <td style="padding:6px 28px 20px;">
              <div style="margin-bottom:10px;font-size:13px;font-weight:700;color:#44403c;">订单商品明细</div>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #f3e3d3;border-radius:12px;overflow:hidden;border-collapse:separate;">
                <thead>
                  <tr style="background:#fffaf5;">
                    <th style="padding:9px 14px;text-align:left;font-size:11.5px;font-weight:600;color:#78716c;border-bottom:1px solid #f3e3d3;">商品 / 规格</th>
                    <th style="padding:9px 10px;text-align:center;font-size:11.5px;font-weight:600;color:#78716c;border-bottom:1px solid #f3e3d3;">数量</th>
                    <th style="padding:9px 14px;text-align:right;font-size:11.5px;font-weight:600;color:#78716c;border-bottom:1px solid #f3e3d3;">小计</th>
                  </tr>
                </thead>
                <tbody>${itemsHtml}</tbody>
              </table>
            </td>
          </tr>

          <!-- Security Notice & Footer -->
          <tr>
            <td style="padding:18px 28px 26px;background:#fffaf5;border-top:1px solid #f3e3d3;">
              <div style="font-size:12px;color:#57534e;line-height:1.7;">
                <strong style="color:#1c1917;">安全与售后提示：</strong><br>
                1. 请妥善保管本邮件中的安全短链与查单凭证，切勿泄露给他人，数字卡密一经兑换无法退换。<br>
                2. 如需永久保存历史订单，可使用同一邮箱注册/登录 <a href="${escapeHtml(SITE_BASE_URL)}/account/orders" style="color:#c2410c;text-decoration:none;font-weight:600;">Jianlian 用户中心</a>。<br>
                3. 如有激活或售后疑问，请携带订单号 <strong>${escapeHtml(input.orderNo)}</strong> 联系官网在线客服。
              </div>
              <div style="margin-top:16px;padding-top:14px;border-top:1px solid #f3e3d3;font-size:11px;color:#a8a29e;text-align:center;">
                本邮件由系统自动发送，请勿直接回复 · © ${new Date().getFullYear()} Jianlian Shop
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const fullContentLines = showFull
    ? [
        "",
        "发货内容：",
        ...input.deliveryPreviews.map((entry, idx) => {
          const header = `[#${idx + 1}${entry.productName ? ` ${entry.productName}` : ""}]`;
          const safeFull = entry.fullContent ? sanitizeCustomerDeliveryText(entry.fullContent) : null;
          const safeMasked = sanitizeCustomerDeliveryText(entry.maskedContent) ?? entry.maskedContent;
          const safeNote = entry.deliveryNote ? sanitizeCustomerDeliveryText(entry.deliveryNote) : null;
          const bodyText = safeFull || safeMasked;
          const noteLine = safeNote ? `\n使用说明：${safeNote}` : "";
          return `${header}\n${bodyText}${noteLine}`;
        }),
      ]
    : [];

  const esimGuideTextLines = containsEsim
    ? [
        "",
        "eSIM 安装指引（iOS / Android）：",
        "- iPhone / iPad：设置 → 蜂窝网络 → 添加 eSIM → 扫描站内订单页二维码，或选择手动输入 SM-DP+ 地址与激活码。",
        "- Android：设置 → 网络与互联网 / SIM 卡管理器 → 添加 eSIM → 扫描站内订单页二维码或手动输入 LPA 激活串。",
        "- 请在 Wi-Fi 下安装，抵达目的地后开启该 eSIM 数据漫游即可自动联网。",
      ]
    : [];

  const text = [
    subject,
    "",
    `订单编号：${input.orderNo}`,
    `实付金额：${formatMoney(input.totalAmount, input.currency)}`,
    `交付时间：${input.deliveredAtText}`,
    "",
    "商品明细：",
    ...input.items.map(
      (i) => `- ${i.productName}${i.skuTitle ? ` (${i.skuTitle})` : ""} x${i.quantity} ${formatMoney(i.lineTotal, input.currency)}`
    ),
    ...fullContentLines,
    ...esimGuideTextLines,
    "",
    `${containsEsim ? "一键打开站内 eSIM 二维码与激活码" : "一键查看完整卡密"}（30 天有效）：${input.queryUrl}`,
    `安全查单凭证：${input.queryToken}`,
    "",
    "提示：请勿向他人泄露短链或卡密；如有疑问请携带订单号联系官网在线客服。",
  ].join("\n");

  return { subject, html, text };
}

export async function issueOrderQueryShortLink(
  service: SupabaseClient,
  orderId: string,
  orderNo: string,
  options?: { onlyIfMissingOrExpired?: boolean }
): Promise<{ token: string; tokenHash: string; url: string; claimed: boolean }> {
  const token = generateOrderQueryToken();
  const tokenHash = hashOrderQueryToken(token);
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const url = `${SITE_BASE_URL}/account/orders?orderNo=${encodeURIComponent(orderNo)}&token=${encodeURIComponent(token)}`;

  if (options?.onlyIfMissingOrExpired) {
    // Atomic CAS: only write a new query token hash when no active unexpired token exists.
    // Prevents concurrent delivery email triggers from clobbering the token already emailed to the customer.
    const { data: claimedRows, error: claimErr } = await service
      .from("orders")
      .update({
        order_query_token_hash: tokenHash,
        order_query_token_expires_at: expiresAt,
        order_query_token_revoked_at: null,
      })
      .eq("id", orderId)
      .or(
        `order_query_token_hash.is.null,order_query_token_revoked_at.not.is.null,order_query_token_expires_at.lte.${nowIso}`
      )
      .select("id");

    if (claimErr) {
      throw new Error(`ORDER_QUERY_TOKEN_CLAIM_FAILED:${claimErr.message}`);
    }
    const claimed = Array.isArray(claimedRows) && claimedRows.length > 0;
    return { token, tokenHash, url, claimed };
  }

  const { error: updateErr } = await service
    .from("orders")
    .update({
      order_query_token_hash: tokenHash,
      order_query_token_expires_at: expiresAt,
      order_query_token_revoked_at: null,
    })
    .eq("id", orderId);

  if (updateErr) {
    throw new Error(`ORDER_QUERY_TOKEN_UPDATE_FAILED:${updateErr.message}`);
  }

  return { token, tokenHash, url, claimed: true };
}

function isUsableEmail(email: string | null | undefined): email is string {
  if (!email) return false;
  const trimmed = email.trim().toLowerCase();
  if (!trimmed || trimmed.endsWith(GUEST_EMAIL_DOMAIN)) return false;
  return /^[^\s@%\\]+@[^\s@%\\]+\.[^\s@%\\]+$/.test(trimmed);
}

export async function sendOrderDeliveryEmail(
  service: SupabaseClient,
  orderId: string,
  options?: { includeFullContent?: boolean; deliveryId?: string; forceRotateToken?: boolean }
): Promise<{ sent: boolean; recipientEmail?: string | null; reason?: string }> {
  try {
    const { data: order, error: orderErr } = await service
      .from("orders")
      .select(
        "id,order_no,user_id,total_amount,currency,customer_email,payment_status,status,order_items(id,product_name,sku_title,quantity,line_total),order_deliveries(id,order_item_id,delivery_status,delivery_note,delivered_at)"
      )
      .eq("id", orderId)
      .maybeSingle();

    if (orderErr || !order) return { sent: false, recipientEmail: null, reason: "order_not_found" };
    if (!["paid", "partially_refunded"].includes(String(order.payment_status ?? ""))) return { sent: false, recipientEmail: null, reason: "order_not_paid" };

    const deliveries = (Array.isArray(order.order_deliveries) ? order.order_deliveries : []) as Array<{
      id?: string;
      order_item_id?: string | null;
      delivery_status?: string | null;
      delivery_note?: string | null;
      delivered_at?: string | null;
    }>;
    const deliveredRows = deliveries.filter((d) => d.delivery_status === "delivered");
    if (!deliveredRows.length) return { sent: false, recipientEmail: null, reason: "no_delivered_rows" };

    const secretByDeliveryId = new Map<string, string>();
    const deliveredIds = deliveredRows.map((d) => String(d.id ?? "").trim()).filter(Boolean);
    if (deliveredIds.length > 0) {
      const { data: secrets } = await service
        .from("digital_delivery_secrets")
        .select("delivery_id,content")
        .in("delivery_id", deliveredIds);
      for (const row of (secrets ?? []) as Array<{ delivery_id?: unknown; content?: unknown }>) {
        const id = String(row.delivery_id ?? "").trim();
        const content = typeof row.content === "string" ? row.content.trim() : "";
        if (id && content) secretByDeliveryId.set(id, content);
      }
    }

    let recipient: string | null = isUsableEmail(order.customer_email)
      ? String(order.customer_email).trim().toLowerCase()
      : null;

    if (!recipient && order.user_id) {
      const { data: authUser } = await service.auth.admin.getUserById(String(order.user_id)).catch(() => ({ data: null }));
      const authEmail = authUser?.user?.email;
      if (isUsableEmail(authEmail)) recipient = authEmail.trim().toLowerCase();
    }

    if (!recipient) return { sent: false, recipientEmail: null, reason: "no_valid_recipient_email" };

    const items = (Array.isArray(order.order_items) ? order.order_items : []) as Array<{
      id?: string;
      product_name?: string | null;
      sku_title?: string | null;
      quantity?: number | null;
      line_total?: number | null;
    }>;
    const itemNameById = new Map<string, string>();
    for (const item of items) {
      if (item.id) itemNameById.set(String(item.id), String(item.product_name ?? "数字商品"));
    }

    // Automatic delivery notifications must NOT overwrite an already-valid query token issued by a concurrent call.
    const shouldAllowOnlyIfMissing = !options?.deliveryId && !options?.forceRotateToken;
    const { token, tokenHash, url, claimed } = await issueOrderQueryShortLink(
      service,
      String(order.id),
      String(order.order_no),
      { onlyIfMissingOrExpired: shouldAllowOnlyIfMissing }
    );
    if (shouldAllowOnlyIfMissing && !claimed) {
      return { sent: false, recipientEmail: recipient, reason: "already_issued" };
    }

    const deliveredAtText = new Date().toLocaleString("zh-CN", {
      timeZone: "Asia/Shanghai",
      hour12: false,
    });

    const proxiedEmailSecrets = await applyTgCodeProxiesToDeliveries(
      service,
      deliveredRows.slice(0, 6).map((d) => {
        const id = d.id ? String(d.id) : "";
        return { deliveryId: id, content: id ? secretByDeliveryId.get(id) ?? null : null };
      })
    );

    const includeFullContent = Boolean(options?.includeFullContent);
    const content = buildOrderDeliveryEmailContent({
      orderNo: String(order.order_no),
      totalAmount: Number(order.total_amount ?? 0),
      currency: String(order.currency ?? "CNY"),
      deliveredAtText: `${deliveredAtText} (北京时间)`,
      items: items.map((item) => ({
        productName: String(item.product_name ?? "数字商品"),
        skuTitle: item.sku_title ? String(item.sku_title) : null,
        quantity: Number(item.quantity ?? 1),
        lineTotal: Number(item.line_total ?? 0),
      })),
      deliveryPreviews: deliveredRows.slice(0, 6).map((d) => {
        const did = d.id ? String(d.id) : "";
        const rawSecret = did ? proxiedEmailSecrets.get(did) ?? secretByDeliveryId.get(did) ?? null : null;
        const sanitizedSecret = sanitizeCustomerDeliveryText(rawSecret);
        const sanitizedNote = d.delivery_note ? sanitizeCustomerDeliveryText(String(d.delivery_note)) : null;
        return {
          productName: d.order_item_id ? itemNameById.get(String(d.order_item_id)) ?? null : null,
          maskedContent: maskDeliverySnippet(sanitizedSecret),
          fullContent: includeFullContent ? sanitizedSecret : null,
          deliveryNote: sanitizedNote,
          isEsim: hasEsimLpaDelivery(sanitizedSecret),
        };
      }),
      queryUrl: url,
      queryToken: token,
      includeFullContent,
    });

    const idempotencyKey = options?.deliveryId
      ? `order-delivered:${order.id}:manual:${options.deliveryId}`
      : options?.forceRotateToken
        ? `order-delivered:${order.id}:rotate:${tokenHash.slice(0, 12)}`
        : `order-delivered:${order.id}:${deliveredRows.length}`;

    const dispatch = await queueAndDispatchPreRenderedEmail(
      service,
      {
        userId: typeof order.user_id === "string" ? order.user_id : null,
        recipientEmail: recipient,
        subject: content.subject,
        html: content.html,
        text: content.text,
        templateCode: "order_delivered",
        businessType: "order",
        businessId: String(order.id),
        businessNo: String(order.order_no ?? ""),
        idempotencyKey,
        metadata: {
          includeFullContent,
          deliveredCount: deliveredRows.length,
        },
      },
      sendEmail
    );

    if (!dispatch.sent && !dispatch.queued && shouldAllowOnlyIfMissing) {
      // Roll back the claimed token hash only if it is still ours and not queued for automatic retry.
      await service
        .from("orders")
        .update({ order_query_token_hash: null, order_query_token_expires_at: null })
        .eq("id", String(order.id))
        .eq("order_query_token_hash", tokenHash);
    }

    return {
      sent: dispatch.sent,
      recipientEmail: recipient,
      reason: dispatch.errorCode ?? undefined,
    };
  } catch (err) {
    console.error("[OrderDeliveryEmail] send failed", err instanceof Error ? err.message : String(err));
    return { sent: false, recipientEmail: null, reason: "unexpected_error" };
  }
}
