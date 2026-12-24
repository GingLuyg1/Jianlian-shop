import { NextResponse } from "next/server";
import { adminAuthErrorResponse, getServerSuperAdminContext } from "@/lib/auth/require-admin";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { getPersonalCatalogManager } from "@/lib/providers/bitrefill/catalog-server";
import { createBitrefillMcpReadonlyClient } from "@/lib/providers/bitrefill/mcp-readonly-client.mjs";
import { getBitrefillBindingErrorMessage, saveBitrefillSkuBinding } from "@/lib/providers/core/admin-sku-binding.mjs";
import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";
export const dynamic = "force-dynamic";
async function readInput(request: Request) {
  const reader = request.body?.getReader(); if (!reader) throw Error("BINDING_INPUT_REQUIRED");
  const chunks: Uint8Array[] = []; let bytes = 0;
  try { for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    bytes += value.byteLength;
    if (bytes > 12000) { void reader.cancel().catch(() => {}); throw Error("BINDING_BODY_TOO_LARGE"); }
    chunks.push(value);
  } } finally { reader.releaseLock(); }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
function sameOrigin(request: Request) {
  try {
    const supplied = request.headers.get("origin"); if (!supplied) return false;
    const origin = new URL(supplied), host = request.headers.get("host") ?? new URL(request.url).host;
    return ["http:", "https:"].includes(origin.protocol) && supplied === origin.origin && origin.host === host &&
      request.headers.get("sec-fetch-site") !== "cross-site";
  } catch { return false; }
}
function readonlyMcp() {
  const apiKey = process.env.BITREFILL_API_KEY;
  if ((process.env.BITREFILL_AUTH_MODE && process.env.BITREFILL_AUTH_MODE !== "personal") || !apiKey) {
    throw new Error("BITREFILL_READONLY_BALANCE_NOT_CONFIGURED");
  }
  return createBitrefillMcpReadonlyClient({
    credentials: { authMode: "personal", apiKey },
    fetchImpl: fetch,
  });
}
export async function POST(request: Request, props: { params: Promise<{ productId: string }> }) {
  const params = await props.params;
  const admin = await getServerSuperAdminContext();
  const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  if (!admin.ok) return adminAuthErrorResponse(admin, { headers });
  const limit = checkRateLimit("admin_write", getAdminRateLimitKey(admin.user.id, "bitrefill_binding_write"));
  if (!limit.allowed) return limit.response!;
  if (!sameOrigin(request)) return NextResponse.json({ error: "同源管理请求必需" }, { status: 403, headers });
  try {
    const input = await readInput(request);
    if (!input || typeof input !== "object" || Array.isArray(input) || typeof input.website_sku_id !== "string") throw Error("BINDING_INPUT_INVALID");
    const service = getSupabaseServiceRoleClient(); if (!service) throw Error("BINDING_DATABASE_UNAVAILABLE");
    let authoritativeRecipientType: string | null = null;
    if (typeof input.supplier_product_id === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(input.supplier_product_id)) {
      try {
        const mcpDetail = await readonlyMcp().readProductDetails(input.supplier_product_id);
        if (typeof mcpDetail?.recipientType === "string" && mcpDetail.recipientType.trim()) {
          authoritativeRecipientType = mcpDetail.recipientType.trim().toLowerCase();
        }
      } catch {
        // MCP unavailable: saveBitrefillSkuBinding falls back to REST catalog recipientType and fails closed if both are missing.
      }
    }
    const result = await saveBitrefillSkuBinding({
      service,
      productId: params.productId,
      input,
      catalog: getPersonalCatalogManager(),
      actor: admin.user.id,
      authoritativeRecipientType,
    });
    const audit = await writeAdminAuditLog({ request, admin: { id: admin.user.id }, action: "bind_bitrefill_supplier_sku_candidate",
      module: "products", targetType: "product_sku", targetId: input.website_sku_id, result: "success",
      afterSummary: { supplier: "bitrefill", binding_version: result.candidate.supplier_binding_version, automatic_purchase: false, candidate_only: true } });
    return NextResponse.json({ ...result, auditMirrored: audit.ok }, { headers });
  } catch (e) {
    const message = (e as Error)?.message;
    const code = /^BINDING_[A-Z0-9_]+$/.test(message ?? "") ? message! : "BINDING_SAVE_UNAVAILABLE";
    const status = code === "BINDING_RECIPIENT_TYPE_UNSUPPORTED" || code === "BINDING_EXTERNAL_LINK_RISK_BLOCKED" ? 400 : 409;
    return NextResponse.json(
      {
        error: getBitrefillBindingErrorMessage(code),
        code,
        ...(code === "BINDING_EXTERNAL_LINK_RISK_BLOCKED" ? { externalLinkWarning: true } : {}),
      },
      { status, headers }
    );
  }
}
