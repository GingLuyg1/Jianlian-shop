/**
 * Pure per-merchant supply pricing & cost-floor protection engine.
 * Shared across ACG-Faka (/shared/*), Dujiao-Next (/api/v1/upstream/*),
 * Open REST API (/api/v1/*), and Admin Agents management.
 *
 * Pricing policy:
 * - Allowed multiplier range: 0.7000 .. 1.0000 (70% .. 100%).
 * - Per-category slug override takes precedence over merchant base discount_rate
 *   (checking child category slug first, then ancestor slugs).
 * - Mandatory cost-floor protection: discounted unit price can NEVER fall below
 *   `ceil(unitCostCny * 1.10)` (minimum 10% markup over cost).
 * - Fail-closed when unitCostCny is missing / non-positive: keep retailPrice (no discount).
 * - Discounted price can never exceed retailPrice.
 */

export const AGENT_DISCOUNT_MIN_RATE = 0.7;
export const AGENT_DISCOUNT_MAX_RATE = 1.0;
export const AGENT_COST_FLOOR_MULTIPLIER = 1.1;
export const MAX_CATEGORY_DISCOUNT_OVERRIDES = 40;

/**
 * Root category slugs excluded from all B2B / distribution APIs (including all descendants).
 */
export const AI_EXCLUDED_ROOT_CATEGORY_SLUGS = new Set(["ai-membership"]);

const CATEGORY_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export function roundMoney(value) {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Number(n.toFixed(2));
}

export function ceilMoney(value) {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  // Subtract tiny epsilon to avoid IEEE-754 upward drift on exact cent values (e.g. 4.75 * 1.1 * 100 = 522.5)
  return Number((Math.ceil(n * 100 - 1e-9) / 100).toFixed(2));
}

export function normalizeDiscountRate(raw, fallback = AGENT_DISCOUNT_MAX_RATE) {
  if (raw === null || raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  if (n < AGENT_DISCOUNT_MIN_RATE || n > AGENT_DISCOUNT_MAX_RATE) return fallback;
  return Number(n.toFixed(4));
}

export function normalizeCategoryDiscounts(raw) {
  const out = {};
  let source = raw;
  if (typeof source === "string") {
    try {
      source = JSON.parse(source);
    } catch {
      return out;
    }
  }
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    return out;
  }
  let count = 0;
  for (const [rawSlug, rawRate] of Object.entries(source)) {
    if (count >= MAX_CATEGORY_DISCOUNT_OVERRIDES) break;
    const slug = String(rawSlug ?? "").trim().toLowerCase();
    if (!slug || !CATEGORY_SLUG_RE.test(slug)) continue;
    const n = Number(rawRate);
    if (!Number.isFinite(n) || n < AGENT_DISCOUNT_MIN_RATE || n > AGENT_DISCOUNT_MAX_RATE) continue;
    out[slug] = Number(n.toFixed(4));
    count += 1;
  }
  return out;
}

export function normalizeAgentPricingConfig(raw) {
  if (!raw || typeof raw !== "object") {
    return {
      discountRate: AGENT_DISCOUNT_MAX_RATE,
      categoryDiscounts: {},
    };
  }
  const rec = raw;
  return {
    discountRate: normalizeDiscountRate(
      rec.discountRate !== undefined ? rec.discountRate : rec.discount_rate,
      AGENT_DISCOUNT_MAX_RATE
    ),
    categoryDiscounts: normalizeCategoryDiscounts(
      rec.categoryDiscounts !== undefined ? rec.categoryDiscounts : rec.category_discounts
    ),
  };
}

/**
 * Strict validator for admin API writes (rejects out-of-range inputs instead of silently clamping).
 */
export function validateAgentPricingInput(input) {
  const rawRate =
    input?.discountRate !== undefined ? input.discountRate : input?.discount_rate;
  let discountRate = AGENT_DISCOUNT_MAX_RATE;
  if (rawRate !== undefined && rawRate !== null && rawRate !== "") {
    const n = Number(rawRate);
    if (!Number.isFinite(n) || n < AGENT_DISCOUNT_MIN_RATE || n > AGENT_DISCOUNT_MAX_RATE) {
      return {
        ok: false,
        error: `整站供货折扣率必须在 ${Math.round(AGENT_DISCOUNT_MIN_RATE * 100)}% ~ 100%（0.70 ~ 1.00）之间`,
      };
    }
    discountRate = Number(n.toFixed(4));
  }

  const rawCatMap =
    input?.categoryDiscounts !== undefined ? input.categoryDiscounts : input?.category_discounts;
  const categoryDiscounts = {};
  if (rawCatMap !== undefined && rawCatMap !== null) {
    if (typeof rawCatMap !== "object" || Array.isArray(rawCatMap)) {
      return { ok: false, error: "分类折扣覆盖配置格式无效" };
    }
    const entries = Object.entries(rawCatMap);
    if (entries.length > MAX_CATEGORY_DISCOUNT_OVERRIDES) {
      return {
        ok: false,
        error: `单商户最多配置 ${MAX_CATEGORY_DISCOUNT_OVERRIDES} 条分类专属折扣`,
      };
    }
    for (const [rawSlug, rawVal] of entries) {
      const slug = String(rawSlug ?? "").trim().toLowerCase();
      if (!slug || !CATEGORY_SLUG_RE.test(slug)) {
        return { ok: false, error: `分类标识「${String(rawSlug).slice(0, 32)}」格式无效` };
      }
      if (AI_EXCLUDED_ROOT_CATEGORY_SLUGS.has(slug)) {
        return { ok: false, error: "AI 分类商品不开放分销，无需配置分类折扣" };
      }
      const n = Number(rawVal);
      if (!Number.isFinite(n) || n < AGENT_DISCOUNT_MIN_RATE || n > AGENT_DISCOUNT_MAX_RATE) {
        return {
          ok: false,
          error: `分类「${slug}」的折扣率必须在 ${Math.round(AGENT_DISCOUNT_MIN_RATE * 100)}% ~ 100% 之间`,
        };
      }
      categoryDiscounts[slug] = Number(n.toFixed(4));
    }
  }

  return {
    ok: true,
    config: {
      discountRate,
      categoryDiscounts,
    },
  };
}

export function isAgentPricingDefault(config) {
  if (!config) return true;
  const rate = normalizeDiscountRate(config.discountRate, AGENT_DISCOUNT_MAX_RATE);
  if (rate < AGENT_DISCOUNT_MAX_RATE) return false;
  const cats = config.categoryDiscounts;
  if (!cats || typeof cats !== "object") return true;
  return Object.values(cats).every((v) => normalizeDiscountRate(v, AGENT_DISCOUNT_MAX_RATE) >= AGENT_DISCOUNT_MAX_RATE);
}

/**
 * Recursively collects all category IDs belonging to AI-excluded root categories (e.g. `ai-membership`).
 * @param {Array<{ id?: unknown; slug?: unknown; parent_id?: unknown }>} categories
 * @returns {Set<string>}
 */
export function buildAiExcludedCategoryIdSet(categories) {
  const excluded = new Set();
  if (!Array.isArray(categories) || categories.length === 0) return excluded;

  const childrenByParent = new Map();
  const queue = [];

  for (const row of categories) {
    const id = String(row?.id ?? "").trim();
    if (!id) continue;
    const slug = String(row?.slug ?? "").trim().toLowerCase();
    const parentId = row?.parent_id ? String(row.parent_id).trim() : "";

    if (parentId) {
      const list = childrenByParent.get(parentId);
      if (list) list.push(id);
      else childrenByParent.set(parentId, [id]);
    }

    if (AI_EXCLUDED_ROOT_CATEGORY_SLUGS.has(slug)) {
      excluded.add(id);
      queue.push(id);
    }
  }

  while (queue.length > 0) {
    const cur = queue.shift();
    const children = childrenByParent.get(cur) ?? [];
    for (const childId of children) {
      if (!excluded.has(childId)) {
        excluded.add(childId);
        queue.push(childId);
      }
    }
  }

  return excluded;
}

/**
 * Returns `[categorySlug, parentSlug, ...]` ordered from most-specific to root.
 */
export function resolveCategorySlugChain(categoryId, categoriesById) {
  const slugs = [];
  const seen = new Set();
  let curId = String(categoryId ?? "").trim();
  while (curId && !seen.has(curId)) {
    seen.add(curId);
    const info = categoriesById?.get(curId);
    if (!info) break;
    const slug = String(info.slug ?? "").trim().toLowerCase();
    if (slug) slugs.push(slug);
    curId = info.parentId ? String(info.parentId).trim() : "";
  }
  return slugs;
}

export function resolveEffectiveDiscountRate(pricingConfig, categorySlugs = []) {
  const normalized = normalizeAgentPricingConfig(pricingConfig);
  if (Array.isArray(categorySlugs)) {
    for (const rawSlug of categorySlugs) {
      const slug = String(rawSlug ?? "").trim().toLowerCase();
      if (slug && Object.prototype.hasOwnProperty.call(normalized.categoryDiscounts, slug)) {
        return normalized.categoryDiscounts[slug];
      }
    }
  }
  return normalized.discountRate;
}

/**
 * Computes discounted unit price for an agent with mandatory 10% cost-floor protection.
 */
export function computeAgentUnitPrice({
  retailPrice,
  unitCostCny,
  pricingConfig,
  categorySlugs = [],
  costFloorMultiplier = AGENT_COST_FLOOR_MULTIPLIER,
}) {
  const retail = roundMoney(retailPrice);
  if (retail <= 0) {
    return {
      retailPrice: 0,
      finalPrice: 0,
      discountAmount: 0,
      configuredRate: 1,
      floorApplied: false,
      costMissing: false,
    };
  }

  const configuredRate = resolveEffectiveDiscountRate(pricingConfig, categorySlugs);
  if (configuredRate >= AGENT_DISCOUNT_MAX_RATE) {
    return {
      retailPrice: retail,
      finalPrice: retail,
      discountAmount: 0,
      configuredRate: 1,
      floorApplied: false,
      costMissing: false,
    };
  }

  const parsedCost = unitCostCny === null || unitCostCny === undefined || unitCostCny === "" ? null : Number(unitCostCny);
  if (parsedCost === null || !Number.isFinite(parsedCost) || parsedCost <= 0) {
    // Fail-closed: never discount products without an explicit positive unit cost.
    return {
      retailPrice: retail,
      finalPrice: retail,
      discountAmount: 0,
      configuredRate,
      floorApplied: false,
      costMissing: true,
    };
  }

  const targetDiscounted = roundMoney(retail * configuredRate);
  const floorPrice = ceilMoney(parsedCost * costFloorMultiplier);

  if (floorPrice >= retail) {
    return {
      retailPrice: retail,
      finalPrice: retail,
      discountAmount: 0,
      configuredRate,
      floorApplied: true,
      costMissing: false,
    };
  }

  const finalPrice = Math.min(retail, Math.max(targetDiscounted, floorPrice));
  const floorApplied = targetDiscounted < floorPrice;
  const discountAmount = roundMoney(Math.max(0, retail - finalPrice));

  return {
    retailPrice: retail,
    finalPrice,
    discountAmount,
    configuredRate,
    floorApplied,
    costMissing: false,
  };
}

export function computeAgentOrderPricing({
  retailUnitPrice,
  quantity,
  unitCostCny,
  pricingConfig,
  categorySlugs = [],
  costFloorMultiplier = AGENT_COST_FLOOR_MULTIPLIER,
}) {
  const qty = Math.max(1, Math.trunc(Number(quantity) || 1));
  const unit = computeAgentUnitPrice({
    retailPrice: retailUnitPrice,
    unitCostCny,
    pricingConfig,
    categorySlugs,
    costFloorMultiplier,
  });
  const subtotal = roundMoney(unit.retailPrice * qty);
  const totalAmount = roundMoney(unit.finalPrice * qty);
  const discountAmount = roundMoney(Math.max(0, subtotal - totalAmount));

  return {
    ...unit,
    quantity: qty,
    subtotal,
    discountAmount,
    totalAmount,
  };
}

export function formatDiscountRateLabel(rate) {
  const n = normalizeDiscountRate(rate, AGENT_DISCOUNT_MAX_RATE);
  if (n >= AGENT_DISCOUNT_MAX_RATE) return "原价";
  const zhe = Number((n * 10).toFixed(2));
  return `${zhe}折`;
}
