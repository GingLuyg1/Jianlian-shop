import { NextResponse } from "next/server";

import { adminAuthErrorResponse, getServerAdminContext } from "@/lib/auth/require-admin";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { TICKET_MEDIA_BUCKET } from "@/lib/tickets/server";

export const dynamic = "force-dynamic";

const TICKET_MEDIA_PATH_RE = /^ticket-media\/(GD-[A-Z0-9-]+)\/([a-zA-Z0-9._-]+)$/;

const EXT_TO_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  pdf: "application/pdf",
};

export async function GET(request: Request) {
  const admin = await getServerAdminContext({ request });
  if (!admin.ok) {
    return adminAuthErrorResponse(admin);
  }

  const url = new URL(request.url);
  const rawPath = (url.searchParams.get("path") ?? "").trim();
  if (rawPath.includes("..") || !TICKET_MEDIA_PATH_RE.test(rawPath)) {
    return NextResponse.json({ error: "无效的附件路径" }, { status: 400 });
  }

  const match = rawPath.match(TICKET_MEDIA_PATH_RE)!;
  const fileName = match[2];

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return NextResponse.json({ error: "附件存储服务暂不可用" }, { status: 500 });
  }

  const { data, error } = await service.storage.from(TICKET_MEDIA_BUCKET).download(rawPath);
  if (error || !data) {
    return NextResponse.json({ error: "附件不存在或已过期" }, { status: 404 });
  }

  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  const contentType = EXT_TO_MIME[ext] || "application/octet-stream";
  const safeFileName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
  const arrayBuffer = await data.arrayBuffer();

  return new NextResponse(arrayBuffer, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(arrayBuffer.byteLength),
      "Cache-Control": "private, max-age=3600, immutable",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": "sandbox; default-src 'none'",
      ...(contentType === "application/pdf" || contentType === "application/octet-stream"
        ? { "Content-Disposition": `attachment; filename="${safeFileName}"` }
        : {}),
    },
  });
}
