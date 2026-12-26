export type WhiteLabelReceiptSplitFulfillment = {
  quantity: number;
  unitValue: number;
  currency: string;
  unitDenomination: string;
  totalValue: number;
  totalDenomination: string;
  source: "auto" | "manual";
};

export type WhiteLabelReceiptSplitOverride = {
  quantity?: number;
  unitDenomination?: string;
};

export type WhiteLabelReceiptLineItem = {
  itemName: string;
  productCode: string;
  quantity: number;
  unitPrice: string;
  unitPriceAllocated: boolean;
  lineTotal: string;
};

export type WhiteLabelReceipt = {
  merchant: {
    readonly name: string;
    readonly website: string;
    readonly supportEmail: string;
  };
  receiptNo: string;
  orderNo: string;
  orderDateUtc: string;
  paymentDateUtc: string;
  issuedAtUtc: string;
  paymentStatus: "Paid" | "Partially Refunded" | "Refunded";
  paymentStatusCode: "paid" | "partially_refunded" | "refunded";
  paymentMethod: string;
  customerEmail: string;
  currency: string;
  lineItems: WhiteLabelReceiptLineItem[];
  subtotal: string;
  addonAmount: string | null;
  discount: string | null;
  refunded: string | null;
  totalPaid: string;
  netPaid: string | null;
  deliveryStatus: "Delivered" | "Processing" | "Shipped";
  deliveredAtUtc: string | null;
  deliveryNotice: string;
  fulfillmentDetail: string | null;
  splitFulfillment: {
    quantity: number;
    unitDenomination: string;
    totalDenomination: string | null;
    source: "auto" | "manual";
  } | null;
};

export declare const RECEIPT_MERCHANT: {
  readonly name: "Jianlian Digital";
  readonly website: "https://www.jianlian.shop";
  readonly supportEmail: "Xilu@jianlian.shop";
};

export declare function escapeReceiptHtml(value: unknown): string;

export declare function formatUtcTimestamp(value: string | Date | null | undefined): string;

export declare function parseSplitFulfillmentCandidatesFromNote(
  note: string | null | undefined,
  regionLabel?: string,
  fallbackCurrency?: string
): Array<{
  quantity: number;
  unitValue: number;
  currency: string;
  unitDenomination: string;
}>;

export declare function detectEquivalentSplitFulfillment(
  order: Record<string, unknown>,
  explicitNotes?: string[] | null
): WhiteLabelReceiptSplitFulfillment | null;

export declare function normalizeReceiptItemNameToEnglish(
  productName: string | null | undefined,
  skuTitle?: string | null | undefined,
  productSlug?: string | null | undefined,
  overrideDenomination?: string | null | undefined
): string;

export type WhiteLabelReceiptEligibilityOptions = {
  allowRefunded?: boolean;
};

export declare function isOrderEligibleForWhiteLabelReceipt(
  order: Record<string, unknown> | null | undefined,
  options?: WhiteLabelReceiptEligibilityOptions
): boolean;

export declare function buildWhiteLabelReceipt(
  order: Record<string, unknown>,
  options?: {
    now?: Date | string;
    splitOverride?: WhiteLabelReceiptSplitOverride | null;
    allowRefunded?: boolean;
  }
): WhiteLabelReceipt;

export declare function formatWhiteLabelReceiptPlainText(receipt: WhiteLabelReceipt): string;
