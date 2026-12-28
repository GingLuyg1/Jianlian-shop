/**
 * Shared pure parser for white-label GSMA eSIM LPA delivery blocks.
 *
 * Used identically by customer delivery views (order-success, order detail,
 * guest order lookup), delivery email formatting, and automated tests.
 */

export type ParsedEsimDeliveryItem = {
  id: string;
  index: number;
  lpa: string;
  smdpAddress: string;
  activationCode: string;
  iccid: string | null;
  expirationDate: string | null;
  productName: string;
  deliveredAt?: string | null;
  note?: string | null;
};

export type EsimDeliveryRowLike = {
  id?: string | null;
  product_name?: string | null;
  content?: string | null;
  delivered_at?: string | null;
  delivery_note?: string | null;
};

const SMDP_HOST_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const UPSTREAM_OR_URL_RE = /bitrefill|esimaccess|redtea|qrsim|https?:\/\/|\bwww\.[a-z0-9-]+\.[a-z]{2,}/i;
const LPA_TOKEN_RE = /LPA:1\$([^\s$]+)\$([^\s$]+)(?:\$([^\s$]*))?(?:\$([^\s$]*))?/i;
const ICCID_VALUE_RE = /^[A-Za-z0-9]{10,32}$/;
const ISO_DATE_RE = /\b(\d{4}-\d{2}-\d{2})\b/;

export function isValidEsimSmdpHost(value: string | null | undefined): boolean {
  const host = String(value ?? "").trim();
  if (!host || host.length > 253) return false;
  if (UPSTREAM_OR_URL_RE.test(host)) return false;
  return SMDP_HOST_RE.test(host);
}

export function parseEsimLpaUri(
  raw: string | null | undefined
): { lpa: string; smdpAddress: string; activationCode: string } | null {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  const match = LPA_TOKEN_RE.exec(text);
  if (!match) return null;

  const smdpAddress = (match[1] ?? "").trim();
  const activationCode = (match[2] ?? "").trim();
  const oid = (match[3] ?? "").trim();
  const conf = (match[4] ?? "").trim();

  if (!isValidEsimSmdpHost(smdpAddress)) return null;
  if (!activationCode || activationCode.length > 160 || UPSTREAM_OR_URL_RE.test(activationCode)) {
    return null;
  }
  if ((oid && UPSTREAM_OR_URL_RE.test(oid)) || (conf && UPSTREAM_OR_URL_RE.test(conf))) {
    return null;
  }

  const parts = ["LPA:1", smdpAddress, activationCode];
  if (oid || conf) parts.push(oid);
  if (conf) parts.push(conf);

  return {
    lpa: parts.join("$"),
    smdpAddress,
    activationCode,
  };
}

export function hasEsimLpaDelivery(text: string | null | undefined): boolean {
  return parseEsimLpaUri(text) !== null;
}

function splitDeliveryIntoCandidateBlocks(content: string): string[] {
  const normalized = content.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  // Prefer explicit blank-line or horizontal-rule block separation.
  const coarseBlocks = normalized
    .split(/\n\s*(?:---+)\s*\n|\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);

  // If a single block somehow contains multiple `LPA:1$` lines without blank lines, split on each LPA line.
  const blocks: string[] = [];
  for (const block of coarseBlocks) {
    const lines = block.split("\n");
    const lpaLineIndices: number[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      if (LPA_TOKEN_RE.test(lines[i])) {
        lpaLineIndices.push(i);
      }
    }
    if (lpaLineIndices.length <= 1) {
      blocks.push(block);
      continue;
    }
    for (let idx = 0; idx < lpaLineIndices.length; idx += 1) {
      const start = lpaLineIndices[idx];
      const end = idx + 1 < lpaLineIndices.length ? lpaLineIndices[idx + 1] : lines.length;
      const chunk = lines.slice(start, end).join("\n").trim();
      if (chunk) blocks.push(chunk);
    }
  }
  return blocks;
}

function parseSingleEsimBlock(block: string): {
  lpa: string;
  smdpAddress: string;
  activationCode: string;
  iccid: string | null;
  expirationDate: string | null;
} | null {
  const parsed = parseEsimLpaUri(block);
  if (!parsed) return null;

  let iccid: string | null = null;
  let expirationDate: string | null = null;

  for (const rawLine of block.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;

    const iccidMatch = /^(?:ICCID)\s*[:：]\s*([A-Za-z0-9-]+)$/i.exec(line);
    if (iccidMatch && !iccid) {
      const compact = iccidMatch[1].replace(/-/g, "");
      if (ICCID_VALUE_RE.test(compact)) {
        iccid = compact;
      }
      continue;
    }

    const expMatch = /^(?:有效期至|最晚安装有效期|过期时间|Valid\s*Until|Expires)\s*[:：]\s*(.+)$/i.exec(line);
    if (expMatch && !expirationDate) {
      const dateHit = ISO_DATE_RE.exec(expMatch[1].trim());
      if (dateHit) {
        expirationDate = dateHit[1];
      }
    }
  }

  return {
    lpa: parsed.lpa,
    smdpAddress: parsed.smdpAddress,
    activationCode: parsed.activationCode,
    iccid,
    expirationDate,
  };
}

export function parseEsimDeliveryBlocks(
  rows: ReadonlyArray<EsimDeliveryRowLike>,
  fallbackProductName = "国际旅行流量 eSIM"
): ParsedEsimDeliveryItem[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const results: ParsedEsimDeliveryItem[] = [];
  for (let rowIdx = 0; rowIdx < rows.length; rowIdx += 1) {
    const row = rows[rowIdx];
    const content = typeof row?.content === "string" ? row.content : "";
    if (!content.trim()) continue;

    const blocks = splitDeliveryIntoCandidateBlocks(content);
    for (let blockIdx = 0; blockIdx < blocks.length; blockIdx += 1) {
      const parsed = parseSingleEsimBlock(blocks[blockIdx]);
      if (!parsed) continue;
      results.push({
        id: `${row?.id || `esim-row-${rowIdx}`}-${blockIdx}`,
        index: results.length + 1,
        lpa: parsed.lpa,
        smdpAddress: parsed.smdpAddress,
        activationCode: parsed.activationCode,
        iccid: parsed.iccid,
        expirationDate: parsed.expirationDate,
        productName: String(row?.product_name ?? fallbackProductName).trim() || fallbackProductName,
        deliveredAt: row?.delivered_at ?? null,
        note: row?.delivery_note ?? null,
      });
    }
  }

  return results;
}
