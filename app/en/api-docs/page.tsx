import type { Metadata } from "next";

import ApiDocsClient from "@/components/docs/ApiDocsClient";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Supplier API Documentation (REST, Dujiao-Next, AcgFaka & OTP Proxy)",
  description:
    "Jianlian Open Platform unified supplier API documentation covering REST API v1, Dujiao-Next native HMAC signing, AcgFaka integration, webhooks, and GET /api/otp/{token} polling.",
  path: "/en/api-docs",
  locale: "en",
  alternatePaths: { zhPath: "/api-docs", enPath: "/en/api-docs" },
});

export default function EnApiDocsPage() {
  return <ApiDocsClient />;
}
