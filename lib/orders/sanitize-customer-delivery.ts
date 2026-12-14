export function sanitizeCustomerDeliveryText(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const rawLines = value.split(/\r?\n/);
  const cleanedLines: string[] = [];

  for (const rawLine of rawLines) {
    if (/^\s*兑换链接\s*[:：]\s*https?:\/\/(?:www\.)?bitrefill\.com/i.test(rawLine)) {
      continue;
    }
    const cleaned = rawLine
      .replace(/https?:\/\/(?:www\.)?bitrefill\.com\/\S*/gi, "")
      .replace(/\bbitrefill\b/gi, "")
      .trimEnd();

    if (cleaned.trim().length === 0) {
      // Preserve single blank line between multi-card blocks so block parsers never merge cards.
      if (cleanedLines.length > 0 && cleanedLines[cleanedLines.length - 1] !== "") {
        cleanedLines.push("");
      }
      continue;
    }
    cleanedLines.push(cleaned);
  }

  while (cleanedLines.length > 0 && cleanedLines[cleanedLines.length - 1] === "") {
    cleanedLines.pop();
  }
  return cleanedLines.length > 0 ? cleanedLines.join("\n") : null;
}
