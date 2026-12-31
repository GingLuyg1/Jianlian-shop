import type { Metadata } from "next";

import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "API 接码 - 原生 Gmail 邮箱验证码自动发货",
  description:
    "提供覆盖 134+ 平台的原生 Gmail API 接码邮箱服务，支持并发下单与独立取码 API 轮询，秒级自动交付。",
  path: "/api-otp",
  locale: "zh-CN",
  alternatePaths: { zhPath: "/api-otp", enPath: "/en/api-otp" },
});

export default function ApiOtpLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
