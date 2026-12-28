export declare const CSV_FILTERED_EXPORT_MAX_ROWS: number;

export declare function sanitizeCsvCell(value: unknown): string;

export declare function buildCsvDocument(
  headers: ReadonlyArray<unknown>,
  rows: ReadonlyArray<ReadonlyArray<unknown>>
): string;

export declare function maskExportEmail(value: unknown): string;

export declare function formatOrderItemsSummaryForCsv(items: unknown): string;
