import type { BitrefillFakeTransport, BitrefillHttpTransport } from "./transport.mjs";

export const BITREFILL_CAPABILITIES: Readonly<{
  catalog: true;
  availability: true;
  purchase: false;
  orderLookup: "fixture_only";
  reconciliation: "fixture_only";
  variableAmountPurchase: false;
}>;

export type BitrefillFixedPackage = {
  package_id: string;
  face_value: string | number | null;
  value_label?: string;
  currency: string;
  price: number | null;
};

export type BitrefillVariableRange = {
  min: number;
  max: number;
  step: number;
  price_rate: number | null;
};

export type BitrefillNormalizedProduct = {
  provider: "bitrefill";
  external_product_id: string;
  name: string;
  country: string;
  currency: string;
  availability: "available" | "unavailable";
  supplier_quantity: null;
  supplier_quantity_known: false;
  product_type: string;
  fixed_packages: BitrefillFixedPackage[];
  variable_range: BitrefillVariableRange | null;
};

export type BitrefillProductSnapshot = Record<string, unknown>;

export type BitrefillInvoiceItemInput = Record<string, unknown>;

export type BitrefillInvoiceSplit = Record<string, unknown>;

export type BitrefillInvoiceGroupPlan = {
  request: { products: Array<{ product_id: string; package_id: string; quantity: number }> } & Record<string, unknown>;
  allocations: Array<Record<string, unknown>>;
};

export type BitrefillNormalizedOrder = Record<string, unknown>;
export type BitrefillNormalizedInvoice = Record<string, unknown>;
export type BitrefillReconciliationResult = Record<string, unknown>;
export type BitrefillFailureClassification = Record<string, unknown>;

export type BitrefillTransportLike =
  | BitrefillHttpTransport
  | BitrefillFakeTransport
  | {
      readCatalog(input?: Record<string, unknown>): Promise<unknown>;
      readProduct(productId: string): Promise<unknown>;
      createInvoice?(input: unknown): Promise<unknown>;
      readInvoice?(invoiceId: string): Promise<unknown>;
      readOrder?(orderId: string): Promise<unknown>;
    };

export function assertBitrefillCostWithinLimit(expectedCost: string | number, frozenMaxSupplierCost: string | number): true;
export function normalizeBitrefillProduct(product: Record<string, unknown>): BitrefillNormalizedProduct;
export function buildBitrefillSnapshot(
  product: Record<string, unknown>,
  packageId: string | null,
  checkedAt: string,
  errorCode?: string | null
): BitrefillProductSnapshot;
export function evaluateBitrefillSnapshotAvailability(
  snapshot: unknown,
  nowMs: number,
  maxAgeMs: number
): { state: string; purchasable: boolean };
export function buildBitrefillInvoiceRequest(input: {
  items: Array<BitrefillInvoiceItemInput>;
}): { products: Array<{ product_id: string; package_id: string; quantity: number }> };
export function planBitrefillInvoiceSplits(input: {
  items: Array<BitrefillInvoiceItemInput>;
}): Array<BitrefillInvoiceSplit>;
export function planBitrefillInvoiceGroups(input: {
  items: Array<BitrefillInvoiceItemInput>;
}): Array<BitrefillInvoiceGroupPlan>;
export function normalizeBitrefillOrder(value: unknown): BitrefillNormalizedOrder;
export function normalizeBitrefillInvoice(value: unknown): BitrefillNormalizedInvoice;
export function normalizeBitrefillRedemption(
  value: unknown
): { storage: "digital_delivery_secrets"; payload: Record<string, string> } | null;
export function reconcileBitrefillInvoice(value: unknown): BitrefillReconciliationResult;
export function reconcileBitrefillInvoiceGroups(
  groups: Array<Record<string, unknown>>,
  authoritativeInvoices: unknown[],
  externalOrderBindings: Record<string, unknown>
): BitrefillReconciliationResult;
export function classifyBitrefillSubmitFailure(error: unknown): BitrefillFailureClassification;
export function buildBitrefillLogMetadata(input: Record<string, unknown>): Record<string, string | number>;
export class BitrefillDeliveryDeduplicator {
  claim(orderId: string): boolean;
}
export class BitrefillProvider {
  constructor(transport: BitrefillTransportLike);
  readonly capabilities: typeof BITREFILL_CAPABILITIES;
  readCatalog(input?: Record<string, unknown>): Promise<Record<string, unknown>>;
  readProduct(productId: string): Promise<BitrefillNormalizedProduct>;
  readAvailability(productId: string): Promise<Record<string, unknown>>;
  createOrder(request: Record<string, unknown>): Promise<Record<string, unknown>>;
}
