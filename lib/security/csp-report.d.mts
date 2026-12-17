export type CspReportSummary = {
  directive: string;
  blocked: string;
  documentPath: string;
  disposition: "enforce" | "report";
};

export function sanitizeCspUrlToOrigin(value: unknown): string;
export function sanitizeCspDocumentPath(value: unknown): string;
export function summarizeCspReports(payload: unknown): CspReportSummary[];
