import type { Metadata } from "next";

import ApiDocsClient from "@/components/docs/ApiDocsClient";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Open Platform API Documentation (REST v1, OpenAPI 3.1 & OTP Proxy)",
  description:
    "Jianlian Open Platform API docs covering the 4 live Bearer REST API v1 endpoints (assets, products, SKU details, orders & deliveries), GET /api/otp/{token} polling, OpenAPI 3.1 JSON, and llms.txt.",
  path: "/en/api-docs",
  locale: "en",
  alternatePaths: { zhPath: "/api-docs", enPath: "/en/api-docs" },
});

export default function EnApiDocsPage() {
  return <ApiDocsClient />;
}
