import type { Metadata } from "next";
import ApiDocsClient from "@/components/docs/ApiDocsClient";

export const metadata: Metadata = {
  title: "开放平台 API 开发文档 (REST v1 / OpenAPI 3.1 / 接码短链) - Jianlian",
  description:
    "Jianlian 开放平台开发文档，提供已上线 4 个 Bearer REST API v1 接口（余额、商品目录、SKU 详情、订单与卡密物流查询）、GET /api/otp/{token} 短链取码、OpenAPI 3.1 与 AI 一键接入上下文。",
};

export default function ApiDocsPage() {
  return <ApiDocsClient />;
}
