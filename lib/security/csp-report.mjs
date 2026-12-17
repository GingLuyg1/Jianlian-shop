// CSP violation report sanitizer (P2-3 Report-Only rollout).
// Reports are untrusted browser input: keep only the directive, the blocked origin
// (or keyword such as "inline"/"eval"), the document path WITHOUT query/fragment,
// and the disposition. Never keep query strings, tokens, script samples or full URLs.

const MAX_ENTRIES = 5;
const MAX_FIELD_LENGTH = 120;

function clip(value) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, MAX_FIELD_LENGTH);
}

export function sanitizeCspUrlToOrigin(value) {
  const raw = clip(value);
  if (!raw) return "";
  // CSP keywords reported instead of URLs.
  if (/^(?:inline|eval|wasm-eval|trusted-types-policy|trusted-types-sink|self|data|blob)$/i.test(raw)) {
    return raw.toLowerCase();
  }
  try {
    const url = new URL(raw);
    if (url.protocol === "http:" || url.protocol === "https:" || url.protocol === "wss:" || url.protocol === "ws:") {
      return url.origin;
    }
    return url.protocol.replace(/:$/, "");
  } catch {
    return "unparseable";
  }
}

export function sanitizeCspDocumentPath(value) {
  const raw = clip(value);
  if (!raw) return "";
  try {
    const url = new URL(raw);
    // Drop dynamic tail segments that may carry tokens (e.g. /api/otp/<token>, /r/<code>).
    return url.pathname
      .split("/")
      .map((segment) => (/^[A-Za-z0-9_-]{20,}$/.test(segment) ? ":id" : segment))
      .join("/")
      .slice(0, MAX_FIELD_LENGTH);
  } catch {
    return "unparseable";
  }
}

function normalizeOne(report) {
  if (!report || typeof report !== "object") return null;
  // Legacy report-uri format: { "csp-report": { ... } } (kebab-case keys)
  // Reporting API format: { type: "csp-violation", body: { ... } } (camelCase keys)
  const body = report["csp-report"] ?? report.body ?? report;
  if (!body || typeof body !== "object") return null;
  const directive = clip(body["effective-directive"] ?? body.effectiveDirective ?? body["violated-directive"] ?? body.violatedDirective);
  if (!directive) return null;
  return {
    directive: directive.split(/\s+/)[0],
    blocked: sanitizeCspUrlToOrigin(body["blocked-uri"] ?? body.blockedURL ?? body.blockedUri),
    documentPath: sanitizeCspDocumentPath(body["document-uri"] ?? body.documentURL ?? body.documentUri),
    disposition: clip(body.disposition ?? "report").toLowerCase() === "enforce" ? "enforce" : "report",
  };
}

export function summarizeCspReports(payload) {
  const list = Array.isArray(payload) ? payload : [payload];
  const out = [];
  for (const item of list) {
    if (out.length >= MAX_ENTRIES) break;
    const normalized = normalizeOne(item);
    if (normalized) out.push(normalized);
  }
  return out;
}
