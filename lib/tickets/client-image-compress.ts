export const TICKET_IMAGE_RAW_MAX_BYTES = 20 * 1024 * 1024;
export const TICKET_IMAGE_TARGET_MAX_BYTES = Math.floor(4.5 * 1024 * 1024);
export const TICKET_IMAGE_HARD_MAX_BYTES = 5 * 1024 * 1024;
export const TICKET_IMAGE_SKIP_COMPRESS_BYTES = 350 * 1024;

const COMPRESSION_LADDER: ReadonlyArray<{ maxEdge: number; quality: number }> = [
  { maxEdge: 1600, quality: 0.84 },
  { maxEdge: 1280, quality: 0.76 },
  { maxEdge: 1024, quality: 0.66 },
  { maxEdge: 800, quality: 0.56 },
];

export interface CompressedTicketImageResult {
  dataUrl: string;
  compressed: boolean;
  originalBytes: number;
  finalBytes: number;
}

export function formatCompactBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0KB";
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))}KB`;
}

export function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) return 0;
  const base64 = dataUrl.slice(commaIdx + 1).replace(/\s+/g, "");
  if (!base64) return 0;
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error(`图片读取失败：${file.name || "截图"}`));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export async function compressTicketImageFile(file: File): Promise<CompressedTicketImageResult> {
  const displayName = file.name || "截图";
  if (file.size > TICKET_IMAGE_RAW_MAX_BYTES) {
    throw new Error(`图片 ${displayName} 超过 20MB 上限，请先裁剪后再上传`);
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const originalBytes = Math.max(file.size, estimateDataUrlBytes(rawDataUrl));

  if (!rawDataUrl) {
    throw new Error(`图片 ${displayName} 内容为空，请重新选择`);
  }

  const img = await loadImageElement(rawDataUrl);
  if (!img) {
    if (originalBytes > TICKET_IMAGE_HARD_MAX_BYTES) {
      throw new Error(`图片 ${displayName} 无法在浏览器中压缩且超过 5MB，请裁剪后重试`);
    }
    return {
      dataUrl: rawDataUrl,
      compressed: false,
      originalBytes,
      finalBytes: originalBytes,
    };
  }

  const naturalWidth = img.naturalWidth || img.width || 1;
  const naturalHeight = img.naturalHeight || img.height || 1;
  const maxDim = Math.max(naturalWidth, naturalHeight);

  if (originalBytes <= TICKET_IMAGE_SKIP_COMPRESS_BYTES && maxDim <= 1600) {
    return {
      dataUrl: rawDataUrl,
      compressed: false,
      originalBytes,
      finalBytes: originalBytes,
    };
  }

  let bestDataUrl = rawDataUrl;
  let bestBytes = originalBytes;

  for (const step of COMPRESSION_LADDER) {
    const scale = Math.min(1, step.maxEdge / maxDim);
    const w = Math.max(1, Math.round(naturalWidth * scale));
    const h = Math.max(1, Math.round(naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) break;
    // Fill white background so transparent PNGs do not turn black when encoded as JPEG.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const candidate = canvas.toDataURL("image/jpeg", step.quality);
    const candidateBytes = estimateDataUrlBytes(candidate);

    if (candidateBytes < bestBytes) {
      bestDataUrl = candidate;
      bestBytes = candidateBytes;
    }

    if (
      candidateBytes <= TICKET_IMAGE_TARGET_MAX_BYTES &&
      (candidateBytes < originalBytes || originalBytes > TICKET_IMAGE_HARD_MAX_BYTES)
    ) {
      return {
        dataUrl: candidate,
        compressed: true,
        originalBytes,
        finalBytes: candidateBytes,
      };
    }
  }

  if (bestBytes > TICKET_IMAGE_HARD_MAX_BYTES) {
    throw new Error(`图片 ${displayName} 自动压缩后仍超过 5MB，请裁剪后重试`);
  }

  return {
    dataUrl: bestDataUrl,
    compressed: bestDataUrl !== rawDataUrl,
    originalBytes,
    finalBytes: bestBytes,
  };
}
