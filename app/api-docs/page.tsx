import type { Metadata } from "next";
import ApiDocsClient from "@/components/docs/ApiDocsClient";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "开放平台 API 开发文档 (异次元 V3.1.2 / REST v1 / 接码短链)",
  description:
    "Jianlian 开放平台开发文档，完整覆盖已上线的 30 个生产接口：10 个原生异次元 V3.1.2 货源直连 /shared/* 接口、6 个 Bearer REST API v1 接口、5 个独角兽上游网关接口、7 个全球手机/邮箱接码 API 与 2 个免鉴权取码短链，内置本地签名调试器、OpenAPI 3.1 与 AI 上下文。",
  path: "/api-docs",
  locale: "zh-CN",
  alternatePaths: { zhPath: "/api-docs", enPath: "/en/api-docs" },
});

export default function ApiDocsPage() {
  return <ApiDocsClient initialLocale="zh-CN" />;
}
