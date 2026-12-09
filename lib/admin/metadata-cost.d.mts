export function extractMetadataCostCny(
  metadata: unknown,
  options?: {
    fallbackUsdCnyRate?: number | null;
    allowZero?: boolean;
  }
): { costCny: number; source: string } | null;
