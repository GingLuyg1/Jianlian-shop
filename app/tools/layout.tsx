import type { Metadata } from "next";

import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "实用工具",
  description: "Jianlian Shop 提供纯浏览器本地运行的 2FA 动态验证码解码等实用工具。",
  path: "/tools",
});

export default function ToolsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
