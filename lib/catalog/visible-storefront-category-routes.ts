import type { PublicCategory } from "@/lib/supabase/public-catalog";

export const DYNAMIC_CATEGORY_ROUTE_PREFIX = "/products/category/";

const CATEGORY_ROUTE_MATCHERS: Record<string, { slugs: string[]; names: string[] }> = {
  "/products/sim-cards": { slugs: ["sim-cards", "phone-cards", "international-phone-cards"], names: ["国际通讯卡", "国际电话卡", "电话卡", "国际sim卡", "sim卡", "sim"] },
  "/products/gift-cards": { slugs: ["gift-cards", "gift-card", "recharge-card"], names: ["礼品卡", "充值卡"] },
  "/products/digital-accounts": { slugs: ["digital-accounts", "digital-account"], names: ["数字账号", "社媒账号", "数字/社媒", "数字"] },
  "/products/ai-membership": { slugs: ["ai-membership", "ai-member", "ai-recharge"], names: ["ai", "会员"] },
};

function normalize(value: string | null | undefined) {
  return String(value ?? "").trim().toLowerCase();
}

function stripHrefQueryAndHash(href: string) {
  return String(href ?? "").split(/[?#]/)[0];
}

function isPrimaryCategoryActive(category: PublicCategory) {
  if (category.level !== 1) return false;
  if (category.is_active === false) return false;
  if (String(category.status ?? "").trim().toLowerCase() === "inactive") return false;
  return true;
}

export function formatStorefrontCategoryNavLabel(rawName: string) {
  return String(rawName ?? "")
    .replace(/国际\s*sim\s*卡|国际电话卡|国际通讯卡/gi, "国际通讯卡")
    .replace(/数字\s*\/\s*社媒账号/g, "数字 / 社媒账号")
    .replace(/礼品卡\s*\/\s*充值卡/g, "礼品卡 / 充值卡");
}

export function parseDynamicCategorySlugFromHref(href: string): string | null {
  const clean = stripHrefQueryAndHash(href);
  if (!clean.startsWith(DYNAMIC_CATEGORY_ROUTE_PREFIX)) return null;
  const rawSegment = clean.slice(DYNAMIC_CATEGORY_ROUTE_PREFIX.length);
  if (!rawSegment || rawSegment.includes("/")) return null;
  try {
    const decoded = decodeURIComponent(rawSegment).trim();
    return decoded || null;
  } catch {
    return rawSegment.trim() || null;
  }
}

export function resolveBuiltInStorefrontCategoryHref(category: Pick<PublicCategory, "level" | "slug" | "name">): string | null {
  if (category.level !== 1) return null;
  const slug = normalize(category.slug);
  const name = normalize(category.name);
  for (const [href, matcher] of Object.entries(CATEGORY_ROUTE_MATCHERS)) {
    const slugs = new Set(matcher.slugs.map(normalize));
    const names = matcher.names.map(normalize);
    if (slugs.has(slug) || names.some((candidate) => candidate && name.includes(candidate))) {
      return href;
    }
  }
  return null;
}

export function resolveStorefrontPrimaryCategoryHref(category: Pick<PublicCategory, "id" | "level" | "slug" | "name">): string {
  const builtIn = resolveBuiltInStorefrontCategoryHref(category);
  if (builtIn) return builtIn;
  const slugOrId = String(category.slug || category.id || "").trim();
  return `${DYNAMIC_CATEGORY_ROUTE_PREFIX}${encodeURIComponent(slugOrId)}`;
}

export type VisibleStorefrontPrimaryCategoryEntry = {
  category: PublicCategory;
  href: string;
  isBuiltIn: boolean;
  label: string;
};

export function listVisibleStorefrontPrimaryCategories(
  categories: PublicCategory[]
): VisibleStorefrontPrimaryCategoryEntry[] {
  const roots = categories
    .filter(isPrimaryCategoryActive)
    .sort((a, b) => {
      const orderA = Number.isFinite(Number(a.sort_order)) ? Number(a.sort_order) : Number.MAX_SAFE_INTEGER;
      const orderB = Number.isFinite(Number(b.sort_order)) ? Number(b.sort_order) : Number.MAX_SAFE_INTEGER;
      return orderA - orderB || String(a.name ?? "").localeCompare(String(b.name ?? ""));
    });

  const seenHrefs = new Set<string>();
  const entries: VisibleStorefrontPrimaryCategoryEntry[] = [];
  for (const category of roots) {
    const builtInHref = resolveBuiltInStorefrontCategoryHref(category);
    const href = builtInHref ?? resolveStorefrontPrimaryCategoryHref(category);
    if (!href || seenHrefs.has(href)) continue;
    seenHrefs.add(href);
    entries.push({
      category,
      href,
      isBuiltIn: Boolean(builtInHref),
      label: formatStorefrontCategoryNavLabel(category.name),
    });
  }
  return entries;
}

export function findVisibleStorefrontPrimaryCategory(href: string, categories: PublicCategory[]) {
  const cleanHref = stripHrefQueryAndHash(href);
  const matcher = CATEGORY_ROUTE_MATCHERS[cleanHref];
  if (matcher) {
    const slugs = new Set(matcher.slugs.map(normalize));
    const names = matcher.names.map(normalize);
    return categories.find((category) => {
      if (!isPrimaryCategoryActive(category)) return false;
      const slug = normalize(category.slug);
      const name = normalize(category.name);
      return slugs.has(slug) || names.some((candidate) => candidate && name.includes(candidate));
    });
  }
  const dynamicSlug = parseDynamicCategorySlugFromHref(cleanHref);
  if (!dynamicSlug) return undefined;
  const normalizedTarget = normalize(dynamicSlug);
  return categories.find((category) => {
    if (!isPrimaryCategoryActive(category)) return false;
    return normalize(category.slug) === normalizedTarget || normalize(category.id) === normalizedTarget;
  });
}

export function matchesVisibleStorefrontCategory(href: string, categories: PublicCategory[]) {
  if (!isCatalogCategoryHref(href)) return true;
  return Boolean(findVisibleStorefrontPrimaryCategory(href, categories));
}

export function isCatalogCategoryHref(href: string) {
  const cleanHref = stripHrefQueryAndHash(href);
  return Boolean(CATEGORY_ROUTE_MATCHERS[cleanHref]) || Boolean(parseDynamicCategorySlugFromHref(cleanHref));
}

export const storefrontCategoryPaths = Object.keys(CATEGORY_ROUTE_MATCHERS);

export function sortStorefrontCategoryItems<T extends { href: string }>(
  items: T[],
  categories: PublicCategory[] | null | undefined
): T[] {
  if (!categories || categories.length === 0) return items;
  const rankByHref = new Map<string, number>();
  for (const entry of listVisibleStorefrontPrimaryCategories(categories)) {
    const primary = entry.category;
    const order = Number(primary.sort_order);
    rankByHref.set(entry.href, Number.isFinite(order) ? order : Number.MAX_SAFE_INTEGER);
  }
  if (rankByHref.size === 0) return items;

  const catalogSlots: number[] = [];
  const catalogEntries: Array<{ item: T; rank: number; originalIndex: number }> = [];
  items.forEach((item, index) => {
    if (isCatalogCategoryHref(item.href)) {
      catalogSlots.push(index);
      const cleanHref = stripHrefQueryAndHash(item.href);
      catalogEntries.push({
        item,
        rank: rankByHref.get(cleanHref) ?? Number.MAX_SAFE_INTEGER,
        originalIndex: index,
      });
    }
  });
  if (catalogEntries.length <= 1) return items;

  catalogEntries.sort((a, b) => a.rank - b.rank || a.originalIndex - b.originalIndex);
  const result = [...items];
  catalogSlots.forEach((slotIndex, i) => {
    result[slotIndex] = catalogEntries[i].item;
  });
  return result;
}
