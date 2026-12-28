import { NextResponse } from "next/server";
import { buildAiIntegrationMarkdown } from "@/lib/docs/api-v1-spec";

export const dynamic = "force-static";

export async function GET() {
  const markdown = buildAiIntegrationMarkdown();
  return new NextResponse(markdown, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
      "X-Content-Type-Options": "nosniff",
      "X-Api-Docs-Scope": "live-30-endpoints-full-contract",
    },
  });
}
