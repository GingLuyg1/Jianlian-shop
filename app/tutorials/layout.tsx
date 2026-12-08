import type { Metadata } from "next";

import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "使用教程（Gemini / ChatGPT / Apple ID / Giffgaff / Google Play 指南）",
  description: "Jianlian Shop 数字商品、AI 会员、海外 Apple ID、Google Play 礼品卡与国际 SIM/eSIM 激活使用教程。",
  path: "/tutorials",
  alternatePaths: { zhPath: "/tutorials", enPath: "/en/tutorials" },
});

export default function TutorialsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
