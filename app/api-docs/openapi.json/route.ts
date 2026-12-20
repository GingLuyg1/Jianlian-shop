import { NextResponse } from "next/server";
import { buildOpenApi31Spec } from "@/lib/docs/api-v1-spec";

export const dynamic = "force-static";

export async function GET() {
  const spec = buildOpenApi31Spec();
  return NextResponse.json(spec, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
