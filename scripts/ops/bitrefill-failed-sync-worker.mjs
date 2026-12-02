const secret = String(process.env.BITREFILL_COST_SYNC_SECRET ?? "").trim();
if (secret.length < 24 || secret.length > 4096) {
  throw new Error("BITREFILL_FAILED_SYNC_SECRET_MISSING_OR_INVALID");
}

const baseUrl = String(process.env.JIANLIAN_INTERNAL_BASE_URL ?? "http://127.0.0.1:3001")
  .trim()
  .replace(/\/$/, "");
if (!/^http:\/\/127\.0\.0\.1(?::\d+)?$/.test(baseUrl)) {
  throw new Error("BITREFILL_FAILED_SYNC_BASE_URL_INVALID");
}

const url = new URL("/api/internal/bitrefill-cost-sync", baseUrl);
url.searchParams.set("scope", "failed");
url.searchParams.set("mode", "apply");
url.searchParams.set("updateRetailPrice", "1");
url.searchParams.set("markupPercent", "13");
url.searchParams.set("simMarkupPercent", "12");
url.searchParams.set("maxPriceDriftPercent", "15");

const response = await fetch(url, {
  method: "GET",
  cache: "no-store",
  headers: { Authorization: `Bearer ${secret}`, Accept: "application/json" },
  signal: AbortSignal.timeout(15 * 60 * 1000),
});
const payload = await response.json().catch(() => null);
if (!response.ok || payload?.ok !== true) {
  throw new Error(`BITREFILL_FAILED_SYNC_HTTP_${response.status}`);
}

const safe = {
  scanned: Number(payload.scannedSkus ?? 0),
  updated: Number(payload.updatedSkus ?? 0),
  retailUpdated: Number(payload.retailUpdatedSkus ?? 0),
  unlisted: Number(payload.availabilityUnlistedSkus ?? 0) + Number(payload.quoteStaleUnlistedSkus ?? 0),
  relisted: Number(payload.relistedSkus ?? 0),
  noticeSent: payload.availabilityNoticeSent === true,
  anomalies: Number(payload.anomalyCount ?? 0),
};
console.log(`BITREFILL_FAILED_SYNC=PASS ${Object.entries(safe).map(([key, value]) => `${key}=${value}`).join(" ")}`);
