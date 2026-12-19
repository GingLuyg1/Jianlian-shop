import "server-only";

import { NextResponse } from "next/server";
import { evaluateSilentBotRequest } from "./cf-bot-guard-core.mjs";

export { evaluateSilentBotRequest };

/**
 * Silent bot/script shield for browser-facing mutation endpoints.
 * Returns a 403 NextResponse when automated script / Cloudflare bot signals match,
 * or null when the request looks like a normal browser user.
 */
export function checkSilentBotGuard(request: Request, routeTag: string): NextResponse | null {
  const verdict = evaluateSilentBotRequest(request);
  if (verdict.ok) return null;

  console.warn("[SilentBotGuard] blocked automated mutation", {
    route: routeTag,
    code: verdict.code,
    reason: verdict.reason,
    cfRay: request.headers.get("cf-ray") ?? null,
    cfCountry: request.headers.get("cf-ipcountry") ?? null,
  });

  return NextResponse.json(
    {
      error: "请求环境校验未通过，请使用常规浏览器刷新页面后重试。",
      code: "AUTOMATED_REQUEST_BLOCKED",
    },
    {
      status: 403,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
