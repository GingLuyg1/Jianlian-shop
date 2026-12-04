import type { BitrefillAuth } from "./client-core.mjs";

export class BitrefillTransportError extends Error {
  code: string;
  kind: string;
  submitted: boolean;
}

export class BitrefillHttpTransport {
  readonly kind: "http";
  readonly readOnlyMode: true;
  constructor(input: BitrefillAuth & Record<string, unknown>);
  request(method: string, operation: string, input?: Record<string, unknown>): Promise<unknown>;
  readCatalog(input?: Record<string, unknown>): Promise<unknown>;
  readProduct(productId: string): Promise<unknown>;
  searchProducts(query: string, input?: Record<string, unknown>): Promise<unknown>;
  ping(): Promise<unknown>;
  createInvoice(input: unknown): Promise<never>;
}

export type BitrefillFakeTransportFixtures = {
  catalog?: unknown;
  products?: Record<string, unknown>;
  invoices?: Record<string, unknown>;
  orders?: Record<string, unknown>;
  createInvoice?: (input: unknown) => unknown;
} & Record<string, unknown>;

export class BitrefillFakeTransport {
  readonly kind: "fake";
  readonly readOnlyMode: false;
  invoiceSubmissions: number;
  orderReads: number;
  constructor(fixtures?: BitrefillFakeTransportFixtures);
  readCatalog(input?: Record<string, unknown>): Promise<unknown>;
  readProduct(productId: string): Promise<unknown>;
  createInvoice(input: unknown): Promise<unknown>;
  readInvoice(invoiceId: string): Promise<unknown>;
  readOrder(orderId: string): Promise<unknown>;
}
