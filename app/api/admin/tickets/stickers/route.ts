import crypto from "node:crypto";
import { NextResponse } from "next/server";

import { adminAuthErrorResponse, getServerAdminContext } from "@/lib/auth/require-admin";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { TICKET_MEDIA_BUCKET } from "@/lib/tickets/server";

export const dynamic = "force-dynamic";

const STICKERS_PREFIX = "admin-stickers";
const SAFE_FILE_RE = /^[a-zA-Z0-9_-]{8,64}\.(png|jpg|jpeg|webp)$/;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const MAX_STICKER_BYTES = 2 * 1024 * 1024;
const MAX_STICKERS_COUNT = 60;
const STICKERS_CACHE_TTL_MS = 60_000;

let stickersCache: { items: StickerRecord[]; expiresAt: number } | null = null;
let stickersInFlight: Promise<StickerRecord[]> | null = null;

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

function toStickerResponse(record: StickerRecord) {
  return {
    ...record,
    previewUrl: `/api/admin/tickets/stickers?file=${encodeURIComponent(record.fileName)}`,
  };
}

async function listStoredStickers(
  service: NonNullable<ReturnType<typeof getSupabaseServiceRoleClient>>,
  options?: { forceFresh?: boolean }
): Promise<StickerRecord[]> {
  const now = Date.now();
  if (!options?.forceFresh && stickersCache && now < stickersCache.expiresAt) {
    return stickersCache.items;
  }
  if (!options?.forceFresh && stickersInFlight) {
    return stickersInFlight;
  }
  const loadPromise = (async () => {
    const { data, error } = await service.storage.from(TICKET_MEDIA_BUCKET).list(STICKERS_PREFIX, {
      limit: 100,
      sortBy: { column: "created_at", order: "desc" },
    });
    if (error) {
      throw new Error(`读取收藏表情列表失败：${error.message}`);
    }
    if (!Array.isArray(data)) return [];
    const results: StickerRecord[] = [];
    for (const item of data) {
      const fileName = String(item?.name ?? "").trim();
      if (!SAFE_FILE_RE.test(fileName)) continue;
      const dotIdx = fileName.lastIndexOf(".");
      const id = dotIdx > 0 ? fileName.slice(0, dotIdx) : "";
      const ext = dotIdx > 0 ? fileName.slice(dotIdx + 1).toLowerCase() : "";
      if (!SAFE_ID_RE.test(id) || !EXT_TO_MIME[ext]) continue;
      results.push({
        id,
        fileName,
        mimeType: EXT_TO_MIME[ext],
        createdAt: String(item?.created_at || item?.updated_at || new Date().toISOString()),
      });
    }
    stickersCache = { items: results, expiresAt: Date.now() + STICKERS_CACHE_TTL_MS };
    return results;
  })();
  stickersInFlight = loadPromise;
  try {
    return await loadPromise;
  } finally {
    if (stickersInFlight === loadPromise) {
      stickersInFlight = null;
    }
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

  try {
    const forceFresh = url.searchParams.get("refresh") === "1";
    const items = await listStoredStickers(service, { forceFresh });
    return NextResponse.json({ stickers: items.map(toStickerResponse) });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "读取收藏表情列表失败" },
      { status: 500 }
    );
  }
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

  let existing: StickerRecord[];
  try {
    existing = await listStoredStickers(service);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "读取收藏表情列表失败" },
      { status: 500 }
    );
  }

  if (existing.length >= MAX_STICKERS_COUNT) {
    return NextResponse.json(
      { error: `收藏表情包已达上限（${MAX_STICKERS_COUNT} 张），请先删除不常用的表情` },
      { status: 400 }
    );
  }

  const id = `stk_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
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

  const createdRecord: StickerRecord = {
    id,
    fileName,
    mimeType: detected.mimeType,
    createdAt: new Date().toISOString(),
  };
  stickersCache = {
    items: [createdRecord, ...existing.filter((item) => item.id !== id)],
    expiresAt: Date.now() + STICKERS_CACHE_TTL_MS,
  };

  return NextResponse.json({
    sticker: toStickerResponse(createdRecord),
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

  let existing: StickerRecord[];
  try {
    existing = await listStoredStickers(service);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "读取收藏表情列表失败" },
      { status: 500 }
    );
  }

  const target = existing.find((item) => item.id === id);
  if (!target) {
    return NextResponse.json({ error: "该表情不存在或已被删除" }, { status: 404 });
  }

  const { error: removeError } = await service.storage
    .from(TICKET_MEDIA_BUCKET)
    .remove([`${STICKERS_PREFIX}/${target.fileName}`]);
  if (removeError) {
    return NextResponse.json(
      { error: `删除表情包失败：${removeError.message}` },
      { status: 500 }
    );
  }

  stickersCache = {
    items: existing.filter((item) => item.id !== id),
    expiresAt: Date.now() + STICKERS_CACHE_TTL_MS,
  };

  return NextResponse.json({ ok: true, id });
}
