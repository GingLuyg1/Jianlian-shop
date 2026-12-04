export type SkuBulkAction = "set_draft" | "set_sold_out" | "activate";
export type SkuBulkDisposition = "will_change" | "no_change" | "blocked";

export type SkuBulkReadiness = {
  ready?: boolean;
  reasons?: string[];
  [key: string]: unknown;
};

export type SkuBulkInputSku = {
  id: string;
  sku_code?: string | null;
  status?: string | null;
  [key: string]: unknown;
};

export type SkuBulkPreviewItem = {
  sku_id: string;
  sku_code: string | null;
  current_status: string;
  target_status: string;
  disposition: SkuBulkDisposition;
  can_execute: boolean;
  reasons: string[];
  readiness: SkuBulkReadiness | null;
};

export type SkuBulkPreview = {
  action: SkuBulkAction;
  target_status: string;
  selected_count: number;
  executable_count: number;
  will_change_count: number;
  no_change_count: number;
  blocked_count: number;
  can_execute: boolean;
  execution_supported: boolean;
  items: SkuBulkPreviewItem[];
};

export type SkuBulkExecutionSuccess = {
  ok: true;
  code: string;
  updated_count: number;
  no_change_count: number;
  [key: string]: unknown;
};

export type SkuBulkExecutionFailure = {
  ok: false;
  code: string;
  updated_count: number;
  no_change_count: number;
  [key: string]: unknown;
};

export type SkuBulkExecutionResult = SkuBulkExecutionSuccess | SkuBulkExecutionFailure;

export const SKU_BULK_BATCH_LIMIT: 100;
export const SKU_BULK_ACTIONS: readonly SkuBulkAction[];
export const SKU_BULK_TARGET_STATUS: Readonly<Record<SkuBulkAction, string>>;

export function parseSkuBulkOperationRequest(value: unknown):
  | { ok: true; action: SkuBulkAction; skuIds: string[] }
  | { ok: false; code: string; message: string };

export function buildSkuBulkPreview(input: {
  action: SkuBulkAction;
  skus: ReadonlyArray<SkuBulkInputSku>;
  readinessBySku?: Record<string, SkuBulkReadiness>;
  activationGuardBySku?: Record<string, boolean>;
}): SkuBulkPreview;

export function executeSkuBulkStatusUpdate(input: {
  preview: SkuBulkPreview;
  productId?: string;
  skuIds?: string[];
  runTransaction?: (input: {
    productId?: string;
    skuIds: string[];
    targetStatus: string;
  }) => Promise<Record<string, unknown>>;
}): Promise<SkuBulkExecutionResult>;

export function executeSkuBulkActivation(input: {
  preview: SkuBulkPreview;
  productId?: string;
  skuIds?: string[];
  runTransaction?: (input: {
    productId?: string;
    skuIds: string[];
  }) => Promise<Record<string, unknown>>;
}): Promise<SkuBulkExecutionResult>;
