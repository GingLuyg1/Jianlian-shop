const MIN_SPLIT_TOTAL_LENGTH = 20;
const MIN_SEGMENT_LENGTH = 5;
const MAX_LINES = 3;

function splitOutsideParens(text, matcher) {
  const parts = [];
  let depth = 0;
  let start = 0;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "（" || ch === "(") {
      depth += 1;
      continue;
    }
    if (ch === "）" || ch === ")") {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (depth > 0) continue;

    const matchLen = matcher(text, i);
    if (matchLen > 0) {
      parts.push(text.slice(start, i).trim());
      start = i + matchLen;
      i += matchLen - 1;
    }
  }
  const tail = text.slice(start).trim();
  if (tail) parts.push(tail);
  return parts.filter(Boolean);
}

function cleanTrailingPunctuation(line) {
  return line.replace(/[，,；;。]+$/u, "").trim();
}

function mergeTinyParts(parts) {
  if (parts.length <= 1) return parts;
  const merged = [];
  for (const raw of parts) {
    const part = cleanTrailingPunctuation(raw);
    if (!part) continue;
    if (merged.length > 0 && part.length < MIN_SEGMENT_LENGTH) {
      merged[merged.length - 1] = `${merged[merged.length - 1]}，${part}`;
    } else {
      merged.push(part);
    }
  }
  while (merged.length > MAX_LINES) {
    const tail = merged.pop();
    merged[merged.length - 1] = `${merged[merged.length - 1]}，${tail}`;
  }
  return merged;
}

/**
 * Formats a multi-clause prompt/toast message into clean 2-3 semantic lines
 * so dialogs and toasts avoid awkward single-word orphan wrap lines.
 * Preserves existing explicit newlines, URLs, parenthesized groups, and order IDs.
 */
export function formatPromptMessageLines(message) {
  const raw = String(message ?? "").trim();
  if (!raw) return "";

  if (raw.includes("\n")) {
    return raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .join("\n");
  }

  if (raw.length < MIN_SPLIT_TOTAL_LENGTH || /https?:\/\//i.test(raw)) {
    return raw;
  }

  // Tier 1: strong Chinese sentence / clause separators or spaced dashes (` - ` / ` — `)
  const strongParts = mergeTinyParts(
    splitOutsideParens(raw, (text, i) => {
      const ch = text[i];
      if (ch === "。" || ch === "；" || ch === "！") return 1;
      if (text.slice(i, i + 3) === " - " || text.slice(i, i + 3) === " — ") return 3;
      if (text.slice(i, i + 2) === "——") return 2;
      return 0;
    })
  );
  if (strongParts.length >= 2) {
    return strongParts.join("\n");
  }

  // Tier 2: Chinese comma or non-numeric ASCII comma when both sides are substantial clauses
  const commaParts = mergeTinyParts(
    splitOutsideParens(raw, (text, i) => {
      const ch = text[i];
      if (ch === "，") return 1;
      if (ch === ",") {
        const prev = text[i - 1] ?? "";
        const next = text[i + 1] ?? "";
        // Avoid splitting thousands separators like 1,000
        if (/\d/.test(prev) && /\d/.test(next)) return 0;
        return 1;
      }
      return 0;
    })
  );
  if (commaParts.length >= 2 && commaParts.every((p) => p.length >= MIN_SEGMENT_LENGTH)) {
    return commaParts.join("\n");
  }

  return raw;
}
