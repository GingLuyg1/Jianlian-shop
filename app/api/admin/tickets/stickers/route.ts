import crypto from "node:crypto";
import { NextResponse } from "next/server";

import { adminAuthErrorResponse, getServerAdminContext } from "@/lib/auth/require-admin";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { TICKET_MEDIA_BUCKET } from "@/lib/tickets/server";

export const dynamic = "force-dynamic";

const STICKERS_PREFIX = "admin-stickers";
const MANIFEST_PATH = `${STICKERS_PREFIX}/manifest.json`;
const SAFE_FILE_RE = /^[a-zA-Z0-9_-]{8,64}\.(png|jpg|jpeg|webp)$/;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const MAX_STICKER_BYTES = 2 * 1024 * 1024;
const MAX_STICKERS_COUNT = 60;

const EXT_TO_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

type StickerRecord = {
  id: string;
  fileName: string;
  mimeType: string;
  createdAt: string;
};

function detectSafeImageFormat(buffer: Buffer): { ext: string; mimeType: string } | null {
  if (buffer.length < 12) return null;
  // PNG signature
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { ext: "png", mimeType: "image/png" };
  }
  // JPEG signature
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: "jpg", mimeType: "image/jpeg" };
  }
  // WebP signature (RIFF....WEBP)
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { ext: "webp", mimeType: "image/webp" };
  }
  return null;
}

async function readManifest(
  service: NonNullable<ReturnType<typeof getSupabaseServiceRoleClient>>
): Promise<StickerRecord[]> {
  const { data, error } = await service.storage.from(TICKET_MEDIA_BUCKET).download(MANIFEST_PATH);
  if (error || !data) return [];
  try {
    const parsed = JSON.parse(await data.text());
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is StickerRecord =>
        Boolean(item) &&
        typeof item.id === "string" &&
        SAFE_ID_RE.test(item.id) &&
        typeof item.fileName === "string" &&
        SAFE_FILE_RE.test(item.fileName) &&
        typeof item.mimeType === "string" &&
        typeof item.createdAt === "string"
    );
  } catch {
    return [];
  }
}

async function writeManifest(
  service: NonNullable<ReturnType<typeof getSupabaseServiceRoleClient>>,
  items: StickerRecord[]
): Promise<void> {
  const payload = Buffer.from(JSON.stringify(items), "utf8");
  const { error } = await service.storage
    .from(TICKET_MEDIA_BUCKET)
    .upload(MANIFEST_PATH, payload, {
      contentType: "application/json",
      upsert: true,
      cacheControl: "0",
    });
  if (error) {
    throw new Error(`收藏清单保存失败：${error.message}`);
  }
}

export async function GET(request: Request) {
  const admin = await getServerAdminContext({ request });
  if (!admin.ok) return adminAuthErrorResponse(admin);

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return NextResponse.json({ error: "表情存储服务暂不可用" }, { status: 500 });
  }

  const url = new URL(request.url);
  const file = (url.searchParams.get("file") ?? "").trim();
  if (file) {
    if (file.includes("..") || !SAFE_FILE_RE.test(file)) {
      return NextResponse.json({ error: "无效的表情文件路径" }, { status: 400 });
    }
    const { data, error } = await service.storage
      .from(TICKET_MEDIA_BUCKET)
      .download(`${STICKERS_PREFIX}/${file}`);
    if (error || !data) {
      return NextResponse.json({ error: "表情图片不存在" }, { status: 404 });
    }
    const ext = file.split(".").pop()?.toLowerCase() ?? "";
    const contentType = EXT_TO_MIME[ext] ?? "application/octet-stream";
    const buf = await data.arrayBuffer();
    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(buf.byteLength),
        "Cache-Control": "private, max-age=86400, immutable",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Content-Security-Policy": "sandbox; default-src 'none'",
      },
    });
  }

  const items = await readManifest(service);
  return NextResponse.json({
    stickers: items.map((item) => ({
      ...item,
      previewUrl: `/api/admin/tickets/stickers?file=${encodeURIComponent(item.fileName)}`,
    })),
  });
}

export async function POST(request: Request) {
  const admin = await getServerAdminContext({ request });
  if (!admin.ok) return adminAuthErrorResponse(admin);

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return NextResponse.json({ error: "表情存储服务暂不可用" }, { status: 500 });
  }

  let body: { dataUrl?: unknown };
  try {
    body = (await request.json()) as { dataUrl?: unknown };
  } catch {
    return NextResponse.json({ error: "请求体格式无效" }, { status: 400 });
  }

  const rawDataUrl = typeof body.dataUrl === "string" ? body.dataUrl.trim() : "";
  const match = rawDataUrl.match(/^data:image\/(?:png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    return NextResponse.json(
      { error: "仅支持上传 PNG / JPG / WebP 格式表情包图片" },
      { status: 400 }
    );
  }

  const buffer = Buffer.from(match[1].replace(/\s+/g, ""), "base64");
  if (buffer.length === 0 || buffer.length > MAX_STICKER_BYTES) {
    return NextResponse.json({ error: "单张表情包图片需小于 2MB" }, { status: 400 });
  }

  const detected = detectSafeImageFormat(buffer);
  if (!detected) {
    return NextResponse.json(
      { error: "文件内容校验失败，请确认是有效的 PNG / JPG / WebP 图片" },
      { status: 400 }
    );
  }

  const existing = await readManifest(service);
  if (existing.length >= MAX_STICKERS_COUNT) {
    return NextResponse.json(
      { error: `收藏表情包已达上限（${MAX_STICKERS_COUNT} 张），请先删除不常用的表情` },
      { status: 400 }
    );
  }

  const id = `stk_${crypto.randomBytes(8).toString("hex")}`;
  const fileName = `${id}.${detected.ext}`;
  const storagePath = `${STICKERS_PREFIX}/${fileName}`;

  const { error: uploadError } = await service.storage
    .from(TICKET_MEDIA_BUCKET)
    .upload(storagePath, buffer, {
      contentType: detected.mimeType,
      upsert: false,
      cacheControl: "31536000",
    });
  if (uploadError) {
    return NextResponse.json(
      { error: `上传表情包失败：${uploadError.message}` },
      { status: 500 }
    );
  }

  const record: StickerRecord = {
    id,
    fileName,
    mimeType: detected.mimeType,
    createdAt: new Date().toISOString(),
  };

  try {
    await writeManifest(service, [record, ...existing]);
  } catch (err) {
    await service.storage.from(TICKET_MEDIA_BUCKET).remove([storagePath]).catch(() => undefined);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "保存表情清单失败" },
      { status: 500 }
    );
  }

  return NextResponse.json({
    sticker: {
      ...record,
      previewUrl: `/api/admin/tickets/stickers?file=${encodeURIComponent(fileName)}`,
    },
  });
}

export async function DELETE(request: Request) {
  const admin = await getServerAdminContext({ request });
  if (!admin.ok) return adminAuthErrorResponse(admin);

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return NextResponse.json({ error: "表情存储服务暂不可用" }, { status: 500 });
  }

  const id = (new URL(request.url).searchParams.get("id") ?? "").trim();
  if (!SAFE_ID_RE.test(id)) {
    return NextResponse.json({ error: "无效的表情 ID" }, { status: 400 });
  }

  const existing = await readManifest(service);
  const target = existing.find((item) => item.id === id);
  if (!target) {
    return NextResponse.json({ error: "该表情不存在或已被删除" }, { status: 404 });
  }

  const next = existing.filter((item) => item.id !== id);
  await writeManifest(service, next);
  await service.storage
    .from(TICKET_MEDIA_BUCKET)
    .remove([`${STICKERS_PREFIX}/${target.fileName}`])
    .catch(() => undefined);

  return NextResponse.json({ ok: true, id });
}
