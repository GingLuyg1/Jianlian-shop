export const AGENT_DISCOUNT_MIN_RATE: number;
export const AGENT_DISCOUNT_MAX_RATE: number;
export const AGENT_COST_FLOOR_MULTIPLIER: number;
export const MAX_CATEGORY_DISCOUNT_OVERRIDES: number;
export const AI_EXCLUDED_ROOT_CATEGORY_SLUGS: Set<string>;

export type AgentPricingConfig = {
  discountRate: number;
  categoryDiscounts: Record<string, number>;
};

export type AgentUnitPriceResult = {
  retailPrice: number;
  finalPrice: number;
  discountAmount: number;
  configuredRate: number;
  floorApplied: boolean;
  costMissing: boolean;
};

export type AgentOrderPricingResult = AgentUnitPriceResult & {
  quantity: number;
  subtotal: number;
  discountAmount: number;
  totalAmount: number;
};

export function roundMoney(value: unknown): number;
export function ceilMoney(value: unknown): number;
export function normalizeDiscountRate(raw: unknown, fallback?: number): number;
export function normalizeCategoryDiscounts(raw: unknown): Record<string, number>;
export function normalizeAgentPricingConfig(raw: unknown): AgentPricingConfig;
export function validateAgentPricingInput(input: {
  discountRate?: unknown;
  discount_rate?: unknown;
  categoryDiscounts?: unknown;
  category_discounts?: unknown;
}):
  | { ok: true; config: AgentPricingConfig }
  | { ok: false; error: string };
export function isAgentPricingDefault(config: AgentPricingConfig | null | undefined): boolean;
export function buildAiExcludedCategoryIdSet(
  categories: Array<{ id?: unknown; slug?: unknown; parent_id?: unknown }>
): Set<string>;
export function resolveCategorySlugChain(
  categoryId: unknown,
  categoriesById: Map<string, { slug?: string | null; parentId?: string | null }>
): string[];
export function resolveEffectiveDiscountRate(
  pricingConfig: AgentPricingConfig | null | undefined,
  categorySlugs?: string[]
): number;
export function computeAgentUnitPrice(input: {
  retailPrice: number;
  unitCostCny: number | null | undefined;
  pricingConfig?: AgentPricingConfig | null;
  categorySlugs?: string[];
  costFloorMultiplier?: number;
}): AgentUnitPriceResult;
export function computeAgentOrderPricing(input: {
  retailUnitPrice: number;
  quantity: number;
  unitCostCny: number | null | undefined;
  pricingConfig?: AgentPricingConfig | null;
  categorySlugs?: string[];
  costFloorMultiplier?: number;
}): AgentOrderPricingResult;
export function formatDiscountRateLabel(rate: unknown): string;
