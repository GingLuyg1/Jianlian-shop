export type EsimSceneKey = "cn_roaming" | "travel_auto" | "long_term_number";
export type EsimSceneFilterKey = "all" | EsimSceneKey;
export type EsimCountryFilterCode =
  | "ALL"
  | "CN"
  | "GB"
  | "SG"
  | "US"
  | "JP"
  | "PK"
  | "HK"
  | "OTHER";

export type EsimSceneOption = {
  readonly key: EsimSceneFilterKey;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly shortLabelZh: string;
  readonly shortLabelEn: string;
};

export type EsimCountryOption = {
  readonly code: EsimCountryFilterCode;
  readonly labelZh: string;
  readonly labelEn: string;
};

export type EsimFaqItem = {
  readonly qZh: string;
  readonly aZh: string;
  readonly qEn: string;
  readonly aEn: string;
};

export const ESIM_ZONE_FAQS: readonly EsimFaqItem[];
export const ESIM_SCENE_OPTIONS: readonly EsimSceneOption[];
export const ESIM_HOT_COUNTRIES: readonly EsimCountryOption[];

export type EsimClassification = {
  scene: EsimSceneKey;
  isAutoDelivery: boolean;
  countryCodes: string[];
  ipExport: string | null;
  supportsClaude: boolean | null;
  ipExportLabelZh: string;
  ipExportLabelEn: string;
  writeCardHintZh: string;
  writeCardHintEn: string;
  dataLabel: string | null;
  durationDays: number | null;
};

export type EsimProductLike = {
  id?: string | null;
  slug?: string | null;
  name?: string | null;
  category_path?: string | null;
  delivery_type?: string | null;
  metadata?: Record<string, unknown> | null;
};

export function sanitizePublicEsimMeta(rawMetadata: unknown): Record<string, unknown>;
export function isEsimZoneProduct(product: EsimProductLike | null | undefined): boolean;
export function isAutoDeliveryEsimProduct(product: EsimProductLike | null | undefined): boolean;
export function classifyEsimCatalogProduct(product: EsimProductLike | null | undefined): EsimClassification;
export function matchesEsimCountryFilter(countryCodes: string[], filterCode?: string | null): boolean;
export function normalizeEsimSceneFilter(raw?: string | null): EsimSceneFilterKey;
export function normalizeEsimCountryFilter(raw?: string | null): EsimCountryFilterCode;
export function getEsimSceneSortRank(scene: string): number;
