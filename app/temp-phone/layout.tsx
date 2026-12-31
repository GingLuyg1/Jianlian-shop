import type { Metadata } from "next";

import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "全球接码 - 临时手机号在线接收短信验证码",
  description:
    "覆盖全球 150+ 国家与 500+ 应用的临时手机号在线接码服务（Telegram、OpenAI、Google、X、WhatsApp、Discord），未收到短信超时自动全额退回余额。",
  path: "/temp-phone",
  locale: "zh-CN",
  alternatePaths: { zhPath: "/temp-phone", enPath: "/en/temp-phone" },
});

export default function TempPhoneLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
