export type ReconciliationLiveDisplayState = "auto_paid" | "session_closed" | null;

export type ReconciliationLiveStateInput = {
  result: string;
  session_status?: string | null;
  provider_status?: string | null;
  risk_level?: string | null;
};

const ACTIONABLE_RAW_RESULTS = new Set(["mismatched", "query_failed", "manual_review", "pending"]);
const CONVERGABLE_RESULTS = new Set(["query_failed", "pending", "mismatched"]);
const CLOSED_SESSION_STATUSES = new Set(["expired", "closed", "cancelled"]);

/**
 * Derives a safe display-only live convergence state for reconciliation rows.
 * Fail-safe rules:
 * - High-risk anomalies are NEVER suppressed.
 * - Late/uncredited payments (provider_status === "paid" while session_status !== "paid")
 *   are NEVER suppressed.
 */
export function deriveReconciliationLiveState(
  row: ReconciliationLiveStateInput
): ReconciliationLiveDisplayState {
  if (String(row.risk_level ?? "").trim().toLowerCase() === "high") {
    return null;
  }

  const result = String(row.result ?? "").trim().toLowerCase();
  if (!CONVERGABLE_RESULTS.has(result)) {
    return null;
  }

  const sessionStatus = String(row.session_status ?? "").trim().toLowerCase();
  const providerStatus = String(row.provider_status ?? "").trim().toLowerCase();

  if (providerStatus === "paid" && sessionStatus !== "paid") {
    return null;
  }

  if (sessionStatus === "paid") {
    return "auto_paid";
  }

  if (CLOSED_SESSION_STATUSES.has(sessionStatus) && providerStatus !== "paid") {
    return "session_closed";
  }

  return null;
}

export function isReconciliationTrulyActionable(row: ReconciliationLiveStateInput): boolean {
  const result = String(row.result ?? "").trim().toLowerCase();
  if (!ACTIONABLE_RAW_RESULTS.has(result)) {
    return false;
  }
  return deriveReconciliationLiveState(row) === null;
}
