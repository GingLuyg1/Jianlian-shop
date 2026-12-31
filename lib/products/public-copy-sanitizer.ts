/**
 * Public storefront copy sanitizer for product descriptions & summaries.
 * Ensures internal/supplier phrasing (e.g. "上游标注出口 IP 为 SG") is presented
 * cleanly as white-label buyer-facing text without mutating database records.
 */
export function sanitizePublicProductCopy(raw: string | null | undefined): string {
  if (!raw) return "";
  return String(raw)
    .replace(
      /上游标注出口\s*IP\s*为\s*([A-Za-z0-9/、，,\s-]+?)(?=[，。；,.;\s]|$)/g,
      "出口 IP 地区：$1"
    )
    .replace(/上游标注[：:\s]*/g, "说明：");
}
