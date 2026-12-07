import type { Metadata } from "next";

import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "实用工具箱（2FA解码 / 免税地址 / eSIM / AI Key测活 / USDT校验）",
  description:
    "Jianlian Shop 免费在线数字工具箱：2FA 双重验证 TOTP 实时解码、海外免税州账单地址生成、eSIM LPA 二维码解析、卡密分列清洗、Gmail 无限别名、跨境网络风控自检、AI API Key 测活与 USDT 链上地址校验。",
  path: "/tools",
  alternatePaths: { zhPath: "/tools", enPath: "/en/tools" },
});

export default function ToolsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
