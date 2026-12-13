import "server-only";

import { sendEmail } from "@/lib/email/provider";

const SITE_BASE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.jianlian.shop").replace(/\/+$/, "");

export type AgentApprovalEmailInput = {
  applicationId: string;
  recipientEmail: string;
  merchantName: string;
  appId: string;
  whitelistedIpCount?: number;
};

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildAgentApprovalEmailContent(input: AgentApprovalEmailInput) {
  const merchantName = input.merchantName.trim() || input.recipientEmail;
  const appId = input.appId.trim();
  const ipCount = Math.max(0, Math.trunc(Number(input.whitelistedIpCount ?? 0)));
  const apiConsoleUrl = `${SITE_BASE_URL}/account/api`;
  const apiDocsUrl = `${SITE_BASE_URL}/api-docs`;

  const subject = `【Jianlian】您的开发者 API 申请已通过 | Developer API Approved (${appId})`;

  const ipNoteHtml =
    ipCount > 0
      ? `<div style="margin-top:10px;font-size:12.5px;color:#57534e;line-height:1.6;">已自动将您申请时填写的 <strong>${ipCount}</strong> 个服务器 IP 加入白名单。<br><span style="color:#78716c;">${ipCount} server IP(s) from your application have been automatically whitelisted.</span></div>`
      : `<div style="margin-top:10px;font-size:12.5px;color:#57534e;line-height:1.6;">调用接口前，请先登录开发者 API 控制台配置您的服务器出口 IP 白名单。<br><span style="color:#78716c;">Please add your server egress IP to the whitelist in the Developer API Console before making requests.</span></div>`;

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
          <tr>
            <td style="padding:28px 28px 22px;background:linear-gradient(135deg,#c2410c 0%,#ea580c 52%,#f97316 100%);color:#ffffff;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <div style="font-size:19px;font-weight:700;letter-spacing:-0.3px;">Jianlian Shop</div>
                    <div style="margin-top:4px;font-size:12px;color:rgba(255,255,255,0.86);">开放平台 · Developer Open API</div>
                  </td>
                  <td align="right" style="vertical-align:top;">
                    <span style="display:inline-block;padding:5px 12px;border-radius:999px;background:rgba(255,255,255,0.18);border:1px solid rgba(255,255,255,0.42);color:#ffffff;font-size:12px;font-weight:600;white-space:nowrap;">
                      ✓ 审核通过 · Approved
                    </span>
                  </td>
                </tr>
              </table>
              <div style="margin-top:20px;font-size:20px;font-weight:700;line-height:1.35;">您的 API 商户申请已批准</div>
              <div style="margin-top:4px;font-size:14px;color:rgba(255,255,255,0.92);font-weight:600;">Your Developer API Application Has Been Approved</div>
            </td>
          </tr>

          <tr>
            <td style="padding:24px 28px 8px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#fffaf5;border:1px solid #f3e3d3;border-radius:14px;">
                <tr>
                  <td style="padding:14px 16px;width:52%;border-right:1px solid #f3e3d3;">
                    <div style="font-size:11px;color:#78716c;">商户名称 / Merchant</div>
                    <div style="margin-top:4px;font-size:14px;font-weight:700;color:#1c1917;word-break:break-word;">${escapeHtml(merchantName)}</div>
                  </td>
                  <td style="padding:14px 16px;width:48%;">
                    <div style="font-size:11px;color:#78716c;">专属 AppID</div>
                    <div style="margin-top:4px;font-family:'SFMono-Regular',Consolas,monospace;font-size:15px;font-weight:700;color:#ea580c;word-break:break-all;">${escapeHtml(appId)}</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding:16px 28px 20px;">
              <div style="padding:20px;border-radius:16px;background:linear-gradient(180deg,#fff7ed 0%,#fffbf7 100%);border:1px solid #fed7aa;">
                <div style="font-size:14px;font-weight:700;color:#9a3412;">🚀 接下来的接入步骤 / Next Steps</div>
                <div style="margin-top:8px;font-size:13px;color:#44403c;line-height:1.7;">
                  1. 登录官网前往「开发者 API 控制台」获取或重置您的 <strong>AppSecret</strong>（为保障账户安全，密钥不在邮件中明文发送）。<br>
                  <span style="color:#78716c;font-size:12px;">Sign in to the Developer API Console to obtain or rotate your AppSecret (never sent in plaintext via email).</span>
                </div>
                <div style="margin-top:8px;font-size:13px;color:#44403c;line-height:1.7;">
                  2. 在账号充值中保持充足余额，并参考开放平台 API 文档完成 Dujiao-Next 签名对接。<br>
                  <span style="color:#78716c;font-size:12px;">Top up your account balance and follow the Open API Docs to integrate Dujiao-Next signing.</span>
                </div>
                ${ipNoteHtml}

                <div style="margin-top:20px;text-align:center;">
                  <a href="${escapeHtml(apiConsoleUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 24px;border-radius:12px;background:linear-gradient(135deg,#ea580c 0%,#f97316 100%);color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;box-shadow:0 6px 16px rgba(234,88,12,0.28);">
                    打开开发者控制台 / Open API Console →
                  </a>
                </div>
                <div style="margin-top:12px;text-align:center;font-size:12px;">
                  <a href="${escapeHtml(apiDocsUrl)}" target="_blank" rel="noopener noreferrer" style="color:#c2410c;font-weight:600;text-decoration:underline;">
                    查看开放平台接口文档 / View API Documentation
                  </a>
                </div>
              </div>
            </td>
          </tr>

          <tr>
            <td style="padding:16px 28px 24px;background:#fffaf5;border-top:1px solid #f3e3d3;font-size:11.5px;color:#78716c;line-height:1.65;text-align:center;">
              如有对接或白名单配置疑问，请随时联系官网在线客服。<br>
              Need integration help? Contact Jianlian Live Support anytime.<br>
              <span style="color:#a8a29e;">本邮件由系统自动发送，请勿直接回复 · © ${new Date().getFullYear()} Jianlian Shop</span>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    subject,
    "",
    `商户名称 / Merchant: ${merchantName}`,
    `AppID: ${appId}`,
    ipCount > 0
      ? `IP 白名单：已自动加入 ${ipCount} 个申请 IP / ${ipCount} server IP(s) whitelisted.`
      : "IP 白名单：请先在控制台添加您的服务器出口 IP / Please whitelist your server egress IP in the console.",
    "",
    `开发者控制台 / API Console: ${apiConsoleUrl}`,
    `接口文档 / API Docs: ${apiDocsUrl}`,
    "",
    "出于安全原因，AppSecret 不会通过邮件明文发送；请登录后在控制台获取或联系客服协助。",
    "For security reasons, AppSecret is never sent via email. Please sign in to the Developer Console to manage credentials.",
  ].join("\n");

  return { subject, html, text };
}

export async function sendAgentApprovalEmail(
  input: AgentApprovalEmailInput
): Promise<{ sent: boolean; reason?: string }> {
  const to = input.recipientEmail.trim();
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return { sent: false, reason: "invalid_recipient" };
  }
  const { subject, html, text } = buildAgentApprovalEmailContent(input);
  const result = await sendEmail({
    to,
    subject,
    html,
    text,
    templateCode: "agent_api_approved",
    businessType: "account",
    businessId: input.applicationId,
    businessNo: input.appId,
    idempotencyKey: `agent_approved_${input.applicationId}_${input.appId}`,
  });
  return result.status === "sent" ? { sent: true } : { sent: false, reason: result.errorCode ?? result.status };
}
