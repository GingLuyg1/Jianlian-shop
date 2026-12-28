import type { Metadata } from "next";

import ApiDocsClient from "@/components/docs/ApiDocsClient";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Open Platform API Docs (ACG-Faka V3.1.2, REST v1 & OTP Proxy)",
  description:
    "Jianlian Open Platform API docs covering 30 live production endpoints: 10 native ACG-Faka V3.1.2 /shared/* endpoints, 6 Bearer REST API v1 endpoints, 5 Dujiao-Next upstream endpoints, 7 Phone/Email OTP APIs, 2 public OTP/TG code relays, OpenAPI 3.1 JSON, and llms.txt.",
  path: "/en/api-docs",
  locale: "en",
  alternatePaths: { zhPath: "/api-docs", enPath: "/en/api-docs" },
});

export default function EnApiDocsPage() {
  return <ApiDocsClient initialLocale="en" />;
}
