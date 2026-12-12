export function sanitizeCustomerDeliveryText(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const cleanedLines = value
    .split(/\r?\n/)
    .filter((line) => !/^\s*兑换链接\s*[:：]\s*https?:\/\/(?:www\.)?bitrefill\.com/i.test(line))
    .map((line) =>
      line
        .replace(/https?:\/\/(?:www\.)?bitrefill\.com\/\S*/gi, "")
        .replace(/\bbitrefill\b/gi, "")
        .trimEnd()
    )
    .filter((line) => line.trim().length > 0);
  return cleanedLines.length > 0 ? cleanedLines.join("\n") : null;
}
