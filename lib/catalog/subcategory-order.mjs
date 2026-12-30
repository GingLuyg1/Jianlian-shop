/**
 * Pure helper utilities for ordering, validating, merging, and serializing
 * secondary category subcategory directories (`[SUBCATEGORIES:a|b|c]`).
 */

export const INVALID_SUBCATEGORY_CHAR_RE = /[|\[\]]/;
export const MAX_SUBCATEGORY_NAME_LENGTH = 80;
const SUBCATEGORIES_TAG_RE = /\s*\[SUBCATEGORIES:[^\]]*\]/g;

/**
 * Normalize a subcategory label for duplicate/membership comparison.
 * Aligns bracket variants and collapses whitespace without altering display text.
 * @param {string | null | undefined} value
 * @returns {string}
 */
export function normalizeSubcategoryKey(value) {
  return String(value ?? "")
    .trim()
    .replace(/[｢「『]/g, "「")
    .replace(/[｣」』]/g, "」")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

/**
 * Validate a single subcategory directory name.
 * @param {unknown} rawName
 * @returns {{ ok: boolean, value: string, error: string }}
 */
export function validateSubcategoryName(rawName) {
  const value = typeof rawName === "string" ? rawName.trim() : "";
  if (!value) {
    return { ok: false, value: "", error: "子分类名称不能为空" };
  }
  if (value.length > MAX_SUBCATEGORY_NAME_LENGTH) {
    return { ok: false, value, error: `子分类名称不能超过 ${MAX_SUBCATEGORY_NAME_LENGTH} 个字符` };
  }
  if (INVALID_SUBCATEGORY_CHAR_RE.test(value)) {
    return { ok: false, value, error: "子分类名称不能包含 |、[ 或 ]" };
  }
  return { ok: true, value, error: "" };
}

/**
 * Extract, validate, filter empty entries, and deduplicate subcategory names preserving order.
 * Accepts `string[]` or `{ name?: unknown }[]`.
 * @param {unknown[]} list
 * @returns {{ names: string[], errors: string[] }}
 */
export function sanitizeSubcategoryList(list) {
  if (!Array.isArray(list)) return { names: [], errors: [] };
  const names = [];
  const errors = [];
  const seen = new Set();

  for (const item of list) {
    let raw = "";
    if (typeof item === "string") {
      raw = item.trim();
    } else if (item && typeof item === "object" && "name" in item && typeof item.name === "string") {
      raw = item.name.trim();
    }
    if (!raw) continue;

    const check = validateSubcategoryName(raw);
    if (!check.ok) {
      errors.push(check.error);
      continue;
    }

    const key = normalizeSubcategoryKey(check.value);
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(check.value);
  }

  return { names, errors };
}

/**
 * Move an element in a subcategory list from `fromIndex` to `toIndex` immutably.
 * @template T
 * @param {T[]} list
 * @param {number} fromIndex
 * @param {number} toIndex
 * @returns {T[]}
 */
export function reorderSubcategories(list, fromIndex, toIndex) {
  if (!Array.isArray(list)) return [];
  const copy = [...list];
  if (
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(toIndex) ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= copy.length ||
    toIndex >= copy.length ||
    fromIndex === toIndex
  ) {
    return copy;
  }
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy;
}

/**
 * Append discovered product subcategories that are not yet present in `configured`.
 * Preserves the exact order of `configured` first.
 * @param {string[]} configured
 * @param {string[]} discovered
 * @returns {{ merged: string[], added: string[] }}
 */
export function mergeSubcategoriesWithDiscovered(configured, discovered) {
  const { names: base } = sanitizeSubcategoryList(Array.isArray(configured) ? configured : []);
  const { names: incoming } = sanitizeSubcategoryList(Array.isArray(discovered) ? discovered : []);
  const seen = new Set(base.map(normalizeSubcategoryKey));
  const merged = [...base];
  const added = [];

  for (const name of incoming) {
    const key = normalizeSubcategoryKey(name);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(name);
    added.push(name);
  }

  return { merged, added };
}

/**
 * Remove existing `[SUBCATEGORIES:...]` tag(s) from a category description.
 * @param {string | null | undefined} description
 * @returns {string}
 */
export function stripSubcategoriesTag(description) {
  return String(description ?? "")
    .replace(SUBCATEGORIES_TAG_RE, "")
    .trim();
}

/**
 * Build a category description preserving base prose while appending the ordered `[SUBCATEGORIES:...]` tag.
 * @param {string | null | undefined} baseDescription
 * @param {string[]} subNames
 * @returns {string | null}
 */
export function buildCategoryDescriptionWithSubcategories(baseDescription, subNames) {
  const stripped = stripSubcategoriesTag(baseDescription);
  const { names } = sanitizeSubcategoryList(Array.isArray(subNames) ? subNames : []);
  const tag = names.length > 0 ? `[SUBCATEGORIES:${names.join("|")}]` : "";
  return [stripped, tag].filter(Boolean).join(" ") || null;
}

/**
 * Ensure `Sim卡` always appears first and `Esim卡` second for International
 * Telecom Cards categories while preserving the relative order of all other items.
 * @template T
 * @param {T[]} list
 * @param {(item: T) => string} [getLabel]
 * @returns {T[]}
 */
export function prioritizeSimEsimSubcategories(list, getLabel = (item) => String(item ?? "")) {
  if (!Array.isArray(list)) return [];
  const sim = [];
  const esim = [];
  const rest = [];
  for (const item of list) {
    const label = String(getLabel(item) ?? "").trim();
    if (/^sim\s*卡$/i.test(label)) {
      sim.push(item);
    } else if (/^e\s*sim\s*卡$/i.test(label)) {
      esim.push(item);
    } else {
      rest.push(item);
    }
  }
  return [...sim, ...esim, ...rest];
}

/**
 * Validate and deduplicate explicit subcategory rename pairs `[{ from, to }]`.
 * Rejects empty names, no-op renames, invalid characters, and conflicting chains.
 * @param {unknown} rawRenames
 * @returns {Array<{ from: string, to: string }>}
 */
export function sanitizeSubcategoryRenames(rawRenames) {
  if (!Array.isArray(rawRenames)) return [];
  const result = [];
  const seenFrom = new Set();
  const seenTo = new Set();
  for (const item of rawRenames) {
    if (!item || typeof item !== "object") continue;
    const fromCheck = validateSubcategoryName(item.from);
    const toCheck = validateSubcategoryName(item.to);
    if (!fromCheck.ok || !toCheck.ok) continue;
    const fromKey = normalizeSubcategoryKey(fromCheck.value);
    const toKey = normalizeSubcategoryKey(toCheck.value);
    // Allow casing/quote-only normalization when raw strings differ, skip exact identical strings
    if (fromCheck.value === toCheck.value) continue;
    if (seenFrom.has(fromKey) || seenTo.has(toKey)) continue;
    // Block conflicting chains / cycles (e.g. A->B paired with B->C)
    if (fromKey !== toKey && (seenTo.has(fromKey) || seenFrom.has(toKey))) continue;
    seenFrom.add(fromKey);
    seenTo.add(toKey);
    result.push({ from: fromCheck.value, to: toCheck.value });
  }
  return result;
}

/**
 * Safely infer positional subcategory renames between two equal-length lists.
 * Never treats pure reordering or additions/deletions as renames.
 * @param {string[]} previousList
 * @param {string[]} nextList
 * @returns {Array<{ from: string, to: string }>}
 */
export function inferSubcategoryRenames(previousList, nextList) {
  const { names: prev } = sanitizeSubcategoryList(Array.isArray(previousList) ? previousList : []);
  const { names: next } = sanitizeSubcategoryList(Array.isArray(nextList) ? nextList : []);
  if (prev.length === 0 || prev.length !== next.length) return [];

  const prevKeys = new Set(prev.map(normalizeSubcategoryKey));
  const nextKeys = new Set(next.map(normalizeSubcategoryKey));
  const raw = [];

  for (let i = 0; i < prev.length; i += 1) {
    const from = prev[i];
    const to = next[i];
    if (from === to) continue;
    const fromKey = normalizeSubcategoryKey(from);
    const toKey = normalizeSubcategoryKey(to);
    // Skip if either side exists elsewhere in the opposite list (reordering / swap),
    // unless it is a pure quote/whitespace normalization of the same slot.
    if (fromKey !== toKey && (nextKeys.has(fromKey) || prevKeys.has(toKey))) continue;
    raw.push({ from, to });
  }
  return sanitizeSubcategoryRenames(raw);
}

/**
 * Rewrite leading `【oldSubcategory】` prefix in a product's `short_description`
 * while preserving the rest of the text verbatim.
 * @param {string | null | undefined} shortDescription
 * @param {string} fromName
 * @param {string} toName
 * @returns {string}
 */
export function rewriteShortDescriptionSubcategoryPrefix(shortDescription, fromName, toName) {
  const raw = String(shortDescription ?? "");
  const match = raw.match(/^(\s*【)([^】]+)(】)([\s\S]*)$/);
  if (!match) return raw;
  if (normalizeSubcategoryKey(match[2]) !== normalizeSubcategoryKey(fromName)) return raw;
  return `${match[1]}${toName}${match[3]}${match[4]}`;
}
