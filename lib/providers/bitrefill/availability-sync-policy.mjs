export const BITREFILL_FAILED_RETRY_INTERVAL_MS = 7 * 60 * 60 * 1000;
export const BITREFILL_QUOTE_STALE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const BITREFILL_QUOTE_FAILURE_UNLIST_THRESHOLD = 3;

function record(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function timestamp(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function isBitrefillFailedRetryDue(metadata, nowMs = Date.now()) {
  const meta = record(metadata);
  const failed = Number(meta.supplier_quote_consecutive_failures ?? 0) > 0
    || meta.supplier_quote_sync_status === "error"
    || meta.supplier_auto_unlisted_by === "bitrefill_sync"
    || meta.supplier_auto_suspended_by === "bitrefill_sync";
  if (!failed) return false;
  const attemptedAt = timestamp(meta.supplier_quote_sync_attempted_at);
  return attemptedAt === null || nowMs - attemptedAt >= BITREFILL_FAILED_RETRY_INTERVAL_MS;
}

export function buildBitrefillFailureMetadata(metadata, input) {
  const meta = record(metadata);
  const nowMs = Number(input?.nowMs ?? Date.now());
  const nowIso = new Date(nowMs).toISOString();
  const previousFailures = Math.max(0, Number(meta.supplier_quote_consecutive_failures ?? 0) || 0);
  const failureCount = previousFailures + 1;
  const firstFailureAt = timestamp(meta.supplier_quote_first_failure_at) === null
    ? nowIso
    : meta.supplier_quote_first_failure_at;
  const lastSuccessAt = timestamp(meta.supplier_quote_last_success_at)
    ?? timestamp(meta.supplier_last_synced_at)
    ?? timestamp(meta.supplier_stock_last_success_at);
  const firstFailureMs = timestamp(firstFailureAt) ?? nowMs;
  const staleAnchor = lastSuccessAt ?? firstFailureMs;
  const quoteStale = nowMs - staleAnchor >= BITREFILL_QUOTE_STALE_MAX_AGE_MS;
  const immediateUnlist = input?.availability === "out_of_stock"
    || input?.availability === "delisted"
    || input?.availability === "package_unavailable";
  const shouldUnlist = immediateUnlist
    || failureCount >= BITREFILL_QUOTE_FAILURE_UNLIST_THRESHOLD
    || quoteStale;

  return {
    metadata: {
      ...meta,
      supplier_quote_sync_attempted_at: nowIso,
      supplier_quote_sync_status: "error",
      supplier_quote_sync_error: String(input?.errorCode || "UPSTREAM_FETCH_FAILED").slice(0, 120),
      supplier_quote_consecutive_failures: failureCount,
      supplier_quote_first_failure_at: firstFailureAt,
      supplier_quote_stale: quoteStale || failureCount >= BITREFILL_QUOTE_FAILURE_UNLIST_THRESHOLD,
      supplier_stock_sync_attempted_at: nowIso,
      supplier_stock_stale: input?.availability === "unknown",
      supplier_stock_sync_status: input?.availability === "unknown" ? "error" : "synced",
      supplier_stock_sync_error: input?.availability === "unknown" ? String(input?.errorCode || "UPSTREAM_FETCH_FAILED").slice(0, 120) : null,
      supplier_available: input?.availability === "available"
        ? true
        : input?.availability === "unknown"
          ? meta.supplier_available ?? null
          : false,
      supplier_availability: input?.availability === "available"
        ? "AVAILABLE"
        : input?.availability === "out_of_stock"
          ? "OUT_OF_STOCK"
          : input?.availability === "delisted"
            ? "DELISTED"
            : input?.availability === "package_unavailable"
              ? "PACKAGE_UNAVAILABLE"
              : "UNKNOWN",
      supplier_quantity_known: false,
      supplier_stock_snapshot: null,
      ...(input?.availability !== "unknown" ? { supplier_stock_last_success_at: nowIso } : {}),
    },
    failureCount,
    quoteStale,
    shouldUnlist,
    immediateUnlist,
  };
}

export function buildBitrefillSuccessMetadata(metadata, input = {}) {
  const meta = record(metadata);
  const nowMs = Number(input.nowMs ?? Date.now());
  const nowIso = new Date(nowMs).toISOString();
  return {
    ...meta,
    supplier_quote_sync_attempted_at: nowIso,
    supplier_quote_last_success_at: nowIso,
    supplier_quote_sync_status: "synced",
    supplier_quote_sync_error: null,
    supplier_quote_consecutive_failures: 0,
    supplier_quote_first_failure_at: null,
    supplier_quote_stale: false,
    supplier_stock_sync_attempted_at: nowIso,
    supplier_stock_last_success_at: nowIso,
    supplier_stock_stale: false,
    supplier_stock_sync_status: "synced",
    supplier_stock_sync_error: null,
    supplier_available: true,
    supplier_availability: "AVAILABLE",
    supplier_quantity_known: false,
    supplier_stock_snapshot: null,
  };
}

export function markBitrefillAutoUnlisted(metadata, reason, previousStatus, nowMs = Date.now()) {
  return {
    ...record(metadata),
    supplier_auto_unlisted_by: "bitrefill_sync",
    supplier_auto_unlisted_reason: String(reason || "UPSTREAM_UNAVAILABLE").slice(0, 120),
    supplier_auto_unlisted_at: new Date(nowMs).toISOString(),
    supplier_auto_unlisted_previous_status: previousStatus || "active",
  };
}

export function clearBitrefillAutoUnlisted(metadata) {
  const next = { ...record(metadata) };
  for (const key of [
    "supplier_auto_unlisted_by",
    "supplier_auto_unlisted_reason",
    "supplier_auto_unlisted_at",
    "supplier_auto_unlisted_previous_status",
    "supplier_auto_suspended_by",
    "supplier_auto_suspended_reason",
    "supplier_auto_suspended_at",
    "supplier_auto_suspended_previous_status",
  ]) delete next[key];
  return next;
}
