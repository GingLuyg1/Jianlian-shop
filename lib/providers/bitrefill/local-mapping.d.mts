export type LocalSku = {
  id: string;
  title: string;
  brand: string;
  country: string;
  denominationCurrency: string;
  faceValue: string;
  saleCurrency: string;
  salePrice: string | null;
  source: string;
  priceVerified: false;
};

export type MappingActualCost = {
  amount: string;
  currency: string;
  source: string;
  verified: false;
  invoiceId: string;
  childId: string;
  evidenceFingerprint: string;
};

export type MappingPreview = {
  salePrice: string | null;
  saleCurrency: string;
  salePriceSource: string;
  salePriceVerified: false;
  configuredCost: string | null;
  costCurrency: string | null;
  configuredFees: string | null;
  costVerified: false;
  estimatedProfit: string | null;
  profitVerified: false;
  profitReason: string;
  actualCost: MappingActualCost | null;
};

export type LocalMapping = {
  skuId: string;
  productId: string;
  packageId: string | null;
  rangeValue: string | null;
  mode: "package" | "range";
  status: string;
  version: number;
  reviewNote: string;
  configuredCost: string | null;
  costCurrency: string | null;
  configuredFees: string | null;
  automaticPurchaseAllowed: false;
  catalogFingerprint: string;
  financials: MappingPreview;
};

export function initialLocalSkus(): LocalSku[];
export function createLocalBitrefillMappingService(input: {
  backend: unknown;
  catalog: unknown;
  now?: () => number;
}): {
  list(): Promise<{
    localOnly: true;
    realPurchaseEnabled: false;
    skus: LocalSku[];
    mappings: LocalMapping[];
    actualCosts: unknown[];
    notes: unknown[];
  }>;
  save(input: unknown, actor: string): Promise<LocalMapping>;
  addSku(input: unknown, actor: string): Promise<LocalSku>;
  recordSyntheticActualCost(input: unknown): Promise<unknown>;
  annotateCase(input: unknown, actor: string): Promise<unknown>;
};
export function mappingMoney(value: string): bigint;
export function mappingPreview(
  sku: Pick<LocalSku, "salePrice" | "saleCurrency" | "source">,
  mapping: Pick<LocalMapping, "configuredCost" | "costCurrency" | "configuredFees">,
  actual?: MappingActualCost | null
): MappingPreview;
