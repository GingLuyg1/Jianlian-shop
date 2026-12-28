export const CSV_FILTERED_EXPORT_MAX_ROWS = 5000;

/**
 * Neutralize spreadsheet formula injection and format a single RFC4180 CSV cell.
 * Always wraps values in double quotes and escapes embedded quotes.
 */
export function sanitizeCsvCell(value) {
  const text = value == null ? "" : String(value);
  const needsPrefix = /^[\s\t\r\n\0]*[=+\-@]|^[\t\r\0]/.test(text);
  const safe = needsPrefix ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * Build a UTF-8 BOM CSV document with CRLF line endings.
 */
export function buildCsvDocument(headers, rows) {
  const allRows = [headers, ...rows];
  return (
    "\uFEFF" +
    allRows.map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(",")).join("\r\n")
  );
}

/**
 * Mask email addresses for CSV exports (matches storefront/refund masking conventions).
 */
export function maskExportEmail(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  const atIndex = trimmed.lastIndexOf("@");
  if (atIndex <= 0) {
    return trimmed.length <= 2 ? `${trimmed[0] ?? "*"}***` : `${trimmed.slice(0, 2)}***`;
  }
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  if (!domain) return `${local.slice(0, 1)}***`;
  const hasMultipleAt = trimmed.indexOf("@") !== atIndex;
  const visible = hasMultipleAt
    ? local.slice(0, 1)
    : local.length <= 2
      ? local.slice(0, 1)
      : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

/**
 * Build a compact non-sensitive summary string of order line items for CSV export.
 * Never includes card secrets, snapshots, or delivery notes.
 */
export function formatOrderItemsSummaryForCsv(items) {
  if (!Array.isArray(items) || items.length === 0) return "";
  const parts = [];
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const name = typeof raw.product_name === "string" && raw.product_name.trim()
      ? raw.product_name.trim()
      : "未知商品";
    const sku = typeof raw.sku_title === "string" && raw.sku_title.trim()
      ? ` (${raw.sku_title.trim()})`
      : "";
    const qtyNum = Number(raw.quantity ?? 1);
    const floored = Math.floor(qtyNum);
    const qty = Number.isFinite(qtyNum) && floored > 0 ? floored : 1;
    parts.push(`${name}${sku} × ${qty}`);
  }
  return parts.join(" | ");
}
