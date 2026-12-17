export type AuthEmailOtpPurpose =
  | "register"
  | "forgot_password"
  | "change_email_current"
  | "change_email_new"
  | "reset_password"
  | "order_query";

export type RenderedAuthOtpEmail = {
  subject: string;
  html: string;
  text: string;
  templateCode: string;
  businessType: string;
  replyTo: string;
};

const DEFAULT_SUPPORT_REPLY_TO = "Xilu@jianlian.shop";

const PURPOSE_COPY: Record<
  AuthEmailOtpPurpose,
  {
    subjectZh: string;
    subjectEn: string;
    titleZh: string;
    titleEn: string;
    descZh: string;
    descEn: string;
    templateCode: string;
    businessType: string;
  }
> = {
  register: {
    subjectZh: "注册验证码",
    subjectEn: "Sign-Up Verification Code",
    titleZh: "注册账号邮箱验证",
    titleEn: "Verify Your Email to Sign Up",
    descZh: "感谢注册 Jianlian 账号，请使用下方 6 位数字验证码完成邮箱核验与账号创建：",
    descEn: "Thank you for signing up for Jianlian. Enter the 6-digit verification code below to confirm your email address:",
    templateCode: "email_verification",
    businessType: "auth",
  },
  forgot_password: {
    subjectZh: "重置密码验证码",
    subjectEn: "Password Reset Code",
    titleZh: "找回并重置登录密码",
    titleEn: "Reset Your Password",
    descZh: "我们收到了您的密码重置申请，请使用下方 6 位数字验证码设置新密码：",
    descEn: "We received a request to reset your Jianlian password. Use the 6-digit verification code below to set a new password:",
    templateCode: "password_reset",
    businessType: "auth",
  },
  change_email_current: {
    subjectZh: "当前邮箱安全验证码",
    subjectEn: "Current Email Verification Code",
    titleZh: "更换绑定邮箱 · 验证当前邮箱",
    titleEn: "Change Email · Verify Current Address",
    descZh: "您正在申请更换 Jianlian 账号绑定邮箱，请先使用下方 6 位验证码验证当前邮箱身份：",
    descEn: "You requested to change your Jianlian account email. Use the 6-digit code below to verify your current email address:",
    templateCode: "email_verification",
    businessType: "auth",
  },
  change_email_new: {
    subjectZh: "新邮箱绑定验证码",
    subjectEn: "New Email Verification Code",
    titleZh: "更换绑定邮箱 · 验证新邮箱",
    titleEn: "Change Email · Verify New Address",
    descZh: "您正在申请将此邮箱绑定至 Jianlian 账号，请使用下方 6 位验证码完成新邮箱确认：",
    descEn: "You requested to link this address to your Jianlian account. Enter the 6-digit code below to confirm your new email:",
    templateCode: "email_verification",
    businessType: "auth",
  },
  reset_password: {
    subjectZh: "安全改密验证码",
    subjectEn: "Security Password Change Code",
    titleZh: "账号安全 · 修改登录密码",
    titleEn: "Account Security · Change Password",
    descZh: "您正在账号安全中心通过邮箱验证码修改登录密码，请使用下方 6 位验证码完成验证：",
    descEn: "You are changing your Jianlian login password in Account Security. Enter the 6-digit verification code below:",
    templateCode: "password_reset",
    businessType: "auth",
  },
  order_query: {
    subjectZh: "订单查询验证码",
    subjectEn: "Order Lookup Verification Code",
    titleZh: "邮箱订单查询安全核验",
    titleEn: "Verify Email for Order Lookup",
    descZh: "您正在使用当前邮箱查询 Jianlian 订单记录，请使用下方 6 位验证码完成安全核验：",
    descEn: "You requested to view Jianlian orders associated with this email. Enter the 6-digit code below to continue:",
    templateCode: "email_verification",
    businessType: "order",
  },
};

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function renderAuthOtpEmail(input: {
  purpose: AuthEmailOtpPurpose;
  code: string;
  expiresMinutes?: number;
  replyTo?: string | null;
}): RenderedAuthOtpEmail {
  const copy = PURPOSE_COPY[input.purpose];
  const expiresMinutes =
    typeof input.expiresMinutes === "number" && Number.isFinite(input.expiresMinutes) && input.expiresMinutes > 0
      ? Math.trunc(input.expiresMinutes)
      : 10;
  const replyTo = (input.replyTo || process.env.EMAIL_REPLY_TO || DEFAULT_SUPPORT_REPLY_TO).trim() || DEFAULT_SUPPORT_REPLY_TO;
  const safeCode = escapeHtml(input.code.trim());
  const safeReplyTo = escapeHtml(replyTo);
  const safeTitleZh = escapeHtml(copy.titleZh);
  const safeTitleEn = escapeHtml(copy.titleEn);
  const safeDescZh = escapeHtml(copy.descZh);
  const safeDescEn = escapeHtml(copy.descEn);

  const subject = `【Jianlian】${input.code.trim()} 是您的${copy.subjectZh} / ${copy.subjectEn}`;

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitleZh}</title>
</head>
<body style="margin:0;padding:24px 12px;background-color:#faf6f0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',Helvetica,Arial,sans-serif;color:#1f1915;-webkit-font-smoothing:antialiased;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;border-collapse:collapse;">
    <tr>
      <td align="center" style="padding:0;">
        <table role="presentation" width="540" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:540px;background-color:#ffffff;border:1px solid #ece3d8;border-radius:16px;border-collapse:separate;">
          <tr>
            <td style="padding:28px 28px 20px 28px;border-bottom:1px solid #f3ece2;text-align:center;">
              <div style="font-size:22px;font-weight:800;letter-spacing:-0.4px;color:#ea580c;line-height:1.2;">Jianlian</div>
              <div style="margin-top:8px;font-size:18px;font-weight:700;color:#1a1410;line-height:1.4;">${safeTitleZh}</div>
              <div style="margin-top:4px;font-size:13px;font-weight:500;color:#786759;line-height:1.4;">${safeTitleEn}</div>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 28px 8px 28px;">
              <p style="margin:0 0 10px 0;font-size:14px;line-height:1.7;color:#3f342c;">您好 / Hello,</p>
              <p style="margin:0 0 8px 0;font-size:14px;line-height:1.7;color:#4a3d33;">${safeDescZh}</p>
              <p style="margin:0 0 20px 0;font-size:13px;line-height:1.6;color:#786759;">${safeDescEn}</p>
              <div style="margin:20px 0;padding:18px 16px;background-color:#fff7ed;border:1px dashed #ea580c;border-radius:12px;text-align:center;">
                <div style="font-family:'Courier New',Courier,monospace;font-size:34px;font-weight:800;letter-spacing:8px;color:#c2410c;line-height:1.2;">${safeCode}</div>
                <div style="margin-top:8px;font-size:12px;color:#9a5b32;line-height:1.4;">有效期 ${expiresMinutes} 分钟 · Valid for ${expiresMinutes} minutes</div>
              </div>
              <div style="margin:18px 0 0 0;padding:14px 16px;background-color:#faf8f5;border-radius:10px;border:1px solid #f0e7dc;">
                <p style="margin:0 0 6px 0;font-size:12px;line-height:1.6;color:#5c4d41;">• 此验证码仅限本人一次使用，切勿向任何人（包括自称客服人员）泄露。</p>
                <p style="margin:0 0 6px 0;font-size:12px;line-height:1.6;color:#786759;">• This one-time code is for your personal use only. Never share it with anyone.</p>
                <p style="margin:0;font-size:12px;line-height:1.6;color:#786759;">• 若非您本人操作，请直接忽略本邮件；如发现异常请及时修改密码。/ If you did not request this, you can safely ignore this email.</p>
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 28px 26px 28px;border-top:1px solid #f3ece2;text-align:center;">
              <p style="margin:0 0 6px 0;font-size:12px;line-height:1.6;color:#786759;">
                需要协助？可直接回复本邮件联系客服（<a href="mailto:${safeReplyTo}" style="color:#c2410c;text-decoration:none;font-weight:600;">${safeReplyTo}</a>）。
              </p>
              <p style="margin:0;font-size:11px;line-height:1.6;color:#9c8d80;">
                Need help? Reply directly to this email (${safeReplyTo}). · Jianlian Security Center
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `【Jianlian 安全中心 / Jianlian Security Center】`,
    `${copy.titleZh} / ${copy.titleEn}`,
    ``,
    `${copy.descZh}`,
    `${copy.descEn}`,
    ``,
    `验证码 / Verification Code: ${input.code.trim()}`,
    `有效期 / Valid for: ${expiresMinutes} 分钟 (${expiresMinutes} minutes)`,
    ``,
    `安全提示：切勿将验证码泄露给任何人；若非本人操作请忽略本邮件。`,
    `Security Notice: Never share this code with anyone. If you did not request it, please ignore this email.`,
    ``,
    `需要协助可直接回复本邮件联系客服：${replyTo}`,
    `Need help? Reply directly to this email: ${replyTo}`,
  ].join("\n");

  return {
    subject,
    html,
    text,
    templateCode: copy.templateCode,
    businessType: copy.businessType,
    replyTo,
  };
}
