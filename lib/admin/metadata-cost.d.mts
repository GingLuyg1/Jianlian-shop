export type MetadataCostHistoryEntry = {
  cost_cny: number | null;
  effective_from: string;
  mode?: string;
  updated_by?: string | null;
};

export type CostEffectiveMode = "auto" | "future_only" | "retroactive";

export const COST_HISTORY_EPOCH_ISO: string;

export function normalizeCostHistory(rawHistory: unknown): MetadataCostHistoryEntry[];

export function resolveCostFromHistoryAtTime(
  rawHistory: unknown,
  atTime: string | Date | null | undefined,
  options?: { allowZero?: boolean }
): { matched: boolean; cost: { costCny: number; source: string } | null };

export function extractMetadataCostCny(
  metadata: unknown,
  options?: {
    fallbackUsdCnyRate?: number | null;
    allowZero?: boolean;
  }
): { costCny: number; source: string } | null;

export function extractMetadataCostCnyAtTime(
  metadata: unknown,
  atTime: string | Date | null | undefined,
  options?: {
    fallbackUsdCnyRate?: number | null;
    allowZero?: boolean;
  }
): { costCny: number; source: string } | null;

export function applyVersionedCostToMetadata(
  metadata: unknown,
  nextCostCny: number | null,
  options?: {
    effectiveMode?: CostEffectiveMode;
    effectiveFrom?: string | Date | null;
    updatedBy?: string | null;
    fallbackUsdCnyRate?: number | null;
  }
): Record<string, unknown>;
