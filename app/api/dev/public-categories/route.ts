import { NextResponse } from "next/server";

import { fetchDevMirrorPublicCategories, isDevPublicMirrorEnabled } from "@/lib/dev/public-storefront-mirror";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isDevPublicMirrorEnabled()) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }

  try {
    const categories = await fetchDevMirrorPublicCategories();
    return NextResponse.json(
      {
        categories,
        source: "dev-readonly-public-mirror",
      },
      {
        headers: {
          "Cache-Control": "no-store",
          "X-Jianlian-Dev-Mirror": "readonly-public",
        },
      }
    );
  } catch {
    return NextResponse.json(
      { error: "本地公开分类镜像暂时不可用，请稍后重试" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
