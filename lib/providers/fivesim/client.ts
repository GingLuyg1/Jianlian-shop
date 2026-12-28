import "server-only";

const DEFAULT_FIVESIM_BASE_URL = "https://5sim.net/v1";
const DEFAULT_TIMEOUT_MS = 12_000;
const SAFE_SEGMENT_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

export class FivesimError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 502) {
    super(message);
    this.name = "FivesimError";
    this.code = code;
    this.status = status;
  }
}

export function getFivesimApiKey(): string {
  return String(process.env.FIVESIM_API_KEY ?? "").trim();
}

export function getFivesimBaseUrl(): string {
  return String(process.env.FIVESIM_API_BASE_URL ?? DEFAULT_FIVESIM_BASE_URL)
    .trim()
    .replace(/\/+$/, "");
}

export function isFivesimConfigured(): boolean {
  return Boolean(getFivesimApiKey());
}

export function isFivesimAutoPurchaseEnabled(): boolean {
  if (!isFivesimConfigured()) return false;
  return String(process.env.FIVESIM_AUTO_PURCHASE_ENABLED ?? "").trim().toLowerCase() === "true";
}

function assertSafePathSegment(value: string, fieldName: string): string {
  const clean = String(value ?? "").trim().toLowerCase();
  if (!SAFE_SEGMENT_RE.test(clean)) {
    throw new FivesimError("FIVESIM_INVALID_PARAM", `无效的${fieldName}参数`, 400);
  }
  return clean;
}

function mapTextError(rawText: string, httpStatus: number): FivesimError {
  const lower = rawText.trim().toLowerCase();
  if (lower.includes("max price") || lower.includes("maxprice") || lower.includes("price too high")) {
    return new FivesimError("FIVESIM_COST_EXCEEDS_PAID_PRICE", "当前通道实时价格超出订单实付上限，已中止取号", 409);
  }
  if (lower.includes("no free phones") || lower.includes("no product")) {
    return new FivesimError("FIVESIM_NO_FREE_PHONES", "当前国家/运营商暂时无可用号码，请更换其他运营商或国家", 409);
  }
  if (lower.includes("not enough user balance")) {
    return new FivesimError("FIVESIM_INSUFFICIENT_BALANCE", "全球接码上游余额不足，已暂停出号，请稍后重试或联系客服", 503);
  }
  if (lower.includes("not enough rating")) {
    return new FivesimError("FIVESIM_RATING_RESTRICTED", "当前通道受限，请更换其他国家或运营商", 503);
  }
  if (lower.includes("bad country")) {
    return new FivesimError("FIVESIM_BAD_COUNTRY", "所选国家暂不支持", 400);
  }
  if (lower.includes("bad operator")) {
    return new FivesimError("FIVESIM_BAD_OPERATOR", "所选运营商暂不支持", 400);
  }
  if (lower.includes("bad product")) {
    return new FivesimError("FIVESIM_BAD_PRODUCT", "所选接码应用暂不支持", 400);
  }
  if (lower.includes("order not found")) {
    return new FivesimError("FIVESIM_ORDER_NOT_FOUND", "未找到对应的全球接码激活记录", 404);
  }
  if (lower.includes("order has sms")) {
    return new FivesimError("FIVESIM_ORDER_HAS_SMS", "该号码已收到短信验证码，无法取消退款", 409);
  }
  if (lower.includes("order expired") || lower.includes("order is expired")) {
    return new FivesimError("FIVESIM_ORDER_EXPIRED", "该号码已过期", 409);
  }
  if (httpStatus === 401 || httpStatus === 403) {
    return new FivesimError("FIVESIM_AUTH_FAILED", "全球接码通道认证失败，请联系管理员检查配置", 502);
  }
  if (httpStatus === 429) {
    return new FivesimError("FIVESIM_RATE_LIMITED", "请求过于频繁，请稍后再试", 429);
  }
  return new FivesimError(
    "FIVESIM_UPSTREAM_ERROR",
    "全球接码通道暂时繁忙，请稍后重试",
    httpStatus >= 500 ? 503 : 502
  );
}

async function requestFivesim<T>(
  path: string,
  options: {
    auth?: boolean;
    timeoutMs?: number;
  } = {}
): Promise<T> {
  const needsAuth = options.auth !== false;
  const headers: Record<string, string> = {
    Accept: "application/json",
    "User-Agent": "Mozilla/5.0",
  };
  if (needsAuth) {
    const apiKey = getFivesimApiKey();
    if (!apiKey) {
      throw new FivesimError("FIVESIM_NOT_CONFIGURED", "全球接码通道尚未配置上游凭证", 503);
    }
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const url = `${getFivesimBaseUrl()}${path.startsWith("/") ? path : `/${path}`}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: "GET",
      headers,
      cache: "no-store",
      redirect: "manual",
      signal: controller.signal,
    });
    if (response.status >= 300 && response.status < 400) {
      throw new FivesimError("FIVESIM_REDIRECT_REJECTED", "全球接码通道返回异常重定向", 502);
    }
    const text = await response.text();
    if (text.length > 12_000_000) {
      throw new FivesimError("FIVESIM_RESPONSE_TOO_LARGE", "全球接码通道响应过大", 502);
    }
    if (!response.ok) {
      throw mapTextError(text, response.status);
    }
    const trimmed = text.trim();
    if (!trimmed) {
      throw new FivesimError("FIVESIM_EMPTY_RESPONSE", "全球接码通道返回空内容", 502);
    }
    try {
      return JSON.parse(trimmed) as T;
    } catch {
      // 5sim returns plain text errors even on HTTP 200 for cases like "no free phones"
      throw mapTextError(trimmed, 409);
    }
  } catch (err) {
    if (err instanceof FivesimError) throw err;
    if ((err as { name?: string })?.name === "AbortError") {
      throw new FivesimError("FIVESIM_TIMEOUT", "全球接码通道请求超时，请稍后重试", 504);
    }
    throw new FivesimError("FIVESIM_NETWORK_ERROR", "全球接码通道网络连接失败", 503);
  } finally {
    clearTimeout(timer);
  }
}

export type FivesimCountryInfo = {
  code: string;
  textEn: string;
  iso: string;
  prefix: string;
};

export type FivesimOperatorQuote = {
  country: string;
  product: string;
  operator: string;
  cost: number;
  count: number;
  rate: number | null;
};

export type FivesimSmsEntry = {
  created_at: string | null;
  date: string | null;
  sender: string;
  text: string;
  code: string;
};

export type FivesimOrderSnapshot = {
  id: string;
  phone: string;
  operator: string;
  product: string;
  country: string;
  price: number;
  status: "pending" | "received" | "finished" | "canceled" | "timeout" | "banned";
  upstreamStatus: string;
  expiresAt: string | null;
  createdAt: string | null;
  sms: FivesimSmsEntry[];
  latestCode: string | null;
};

export function normalizeFivesimStatus(
  rawStatus: string,
  smsCount: number
): FivesimOrderSnapshot["status"] {
  const upper = String(rawStatus ?? "").trim().toUpperCase();
  if (upper === "FINISHED") return "finished";
  if (upper === "CANCELED" || upper === "CANCELLED") return "canceled";
  if (upper === "TIMEOUT") return "timeout";
  if (upper === "BANNED") return "banned";
  // 5SIM "RECEIVED" means the number is assigned and waiting for SMS, not that an SMS arrived.
  // Only a real SMS entry may move the activation to "received"; otherwise keep polling as pending.
  if (smsCount > 0) return "received";
  return "pending";
}

function normalizeSmsArray(raw: unknown): FivesimSmsEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => {
      const rec = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
      const text = String(rec.text ?? "").trim();
      const code = String(rec.code ?? "").trim();
      const sender = String(rec.sender ?? "").trim();
      return {
        created_at: typeof rec.created_at === "string" ? rec.created_at : null,
        date: typeof rec.date === "string" ? rec.date : null,
        sender,
        text,
        code,
      };
    })
    .filter((item) => Boolean(item.code || item.text));
}

function normalizeOrderResponse(raw: Record<string, unknown>): FivesimOrderSnapshot {
  const id = String(raw.id ?? "").trim();
  const phone = String(raw.phone ?? "").trim();
  if (!id) {
    throw new FivesimError("FIVESIM_INVALID_ORDER_RESPONSE", "上游未返回有效激活单号", 502);
  }
  const sms = normalizeSmsArray(raw.sms);
  const upstreamStatus = String(raw.status ?? "PENDING").trim().toUpperCase();
  const status = normalizeFivesimStatus(upstreamStatus, sms.length);
  const latestWithCode = [...sms].reverse().find((s) => s.code);
  const priceNum = Number(raw.price ?? 0);

  return {
    id,
    phone,
    operator: String(raw.operator ?? "any").trim().toLowerCase(),
    product: String(raw.product ?? "").trim().toLowerCase(),
    country: String(raw.country ?? "").trim().toLowerCase(),
    price: Number.isFinite(priceNum) && priceNum >= 0 ? priceNum : 0,
    status,
    upstreamStatus,
    expiresAt:
      typeof raw.expires === "string"
        ? raw.expires
        : typeof raw.expires_at === "string"
          ? raw.expires_at
          : null,
    createdAt: typeof raw.created_at === "string" ? raw.created_at : null,
    sms,
    latestCode: latestWithCode?.code ?? null,
  };
}

// --- Short-TTL in-memory caches for public catalog & profile balance ---
const COUNTRIES_CACHE_TTL_MS = 10 * 60 * 1000;
let cachedCountries: { items: FivesimCountryInfo[]; map: Map<string, FivesimCountryInfo>; expiresAt: number } | null = null;

export async function getCachedFivesimCountries(
  options: { force?: boolean; timeoutMs?: number } = {}
): Promise<Map<string, FivesimCountryInfo>> {
  if (!options.force && cachedCountries && Date.now() < cachedCountries.expiresAt) {
    return cachedCountries.map;
  }
  try {
    const raw = await requestFivesim<Record<string, Record<string, unknown>>>("/guest/countries", {
      auth: false,
      timeoutMs: options.timeoutMs ?? 8000,
    });
    const items: FivesimCountryInfo[] = [];
    for (const [code, info] of Object.entries(raw ?? {})) {
      if (!info || typeof info !== "object") continue;
      const isoObj = info.iso && typeof info.iso === "object" ? (info.iso as Record<string, unknown>) : {};
      const prefixObj = info.prefix && typeof info.prefix === "object" ? (info.prefix as Record<string, unknown>) : {};
      items.push({
        code: code.toLowerCase(),
        textEn: String(info.text_en ?? code),
        iso: Object.keys(isoObj)[0] ?? "",
        prefix: Object.keys(prefixObj)[0] ?? "",
      });
    }
    const map = new Map(items.map((c) => [c.code, c]));
    cachedCountries = { items, map, expiresAt: Date.now() + COUNTRIES_CACHE_TTL_MS };
    return map;
  } catch {
    return cachedCountries?.map ?? new Map();
  }
}

const PRICES_CACHE_TTL_MS = 30 * 1000;
const PRICES_CACHE_MAX_KEYS = 80;
const pricesCache = new Map<string, { quotes: FivesimOperatorQuote[]; expiresAt: number }>();

/**
 * 查询 5sim 某应用（或国家+应用）下的实时国家/运营商报价与库存（30s 缓存）。
 */
export async function getCachedFivesimProductPrices(input: {
  product: string;
  country?: string;
  force?: boolean;
  timeoutMs?: number;
}): Promise<FivesimOperatorQuote[]> {
  const product = assertSafePathSegment(input.product, "接码应用");
  const country = input.country ? assertSafePathSegment(input.country, "国家") : "";
  const cacheKey = `${product}:${country || "*"}`;

  const hit = pricesCache.get(cacheKey);
  if (!input.force && hit && Date.now() < hit.expiresAt) {
    return hit.quotes;
  }

  const qs = new URLSearchParams();
  qs.set("product", product);
  if (country) qs.set("country", country);

  const raw = await requestFivesim<Record<string, unknown>>(`/guest/prices?${qs.toString()}`, {
    auth: false,
    timeoutMs: input.timeoutMs ?? 9000,
  });

  const quotes: FivesimOperatorQuote[] = [];
  // 5sim /guest/prices?product=X returns: { [product]: { [country]: { [operator]: { cost, count, rate } } } }
  // 5sim /guest/prices?country=C&product=X returns: { [country]: { [product]: { [operator]: { cost, count, rate } } } }
  const parseOperators = (countryCode: string, prodCode: string, opsObj: unknown) => {
    if (!opsObj || typeof opsObj !== "object" || Array.isArray(opsObj)) return;
    for (const [opCode, val] of Object.entries(opsObj as Record<string, unknown>)) {
      if (!val || typeof val !== "object" || Array.isArray(val)) continue;
      const rec = val as Record<string, unknown>;
      const cost = Number(rec.cost ?? NaN);
      const count = Math.max(0, Math.floor(Number(rec.count ?? 0) || 0));
      const rateRaw = rec.rate ?? rec.rate24 ?? rec.rate72 ?? null;
      const rateNum = rateRaw === null || rateRaw === undefined ? null : Number(rateRaw);
      if (!Number.isFinite(cost) || cost <= 0) continue;
      quotes.push({
        country: countryCode.toLowerCase(),
        product: prodCode.toLowerCase(),
        operator: opCode.toLowerCase(),
        cost,
        count,
        rate: rateNum !== null && Number.isFinite(rateNum) ? Number(rateNum.toFixed(2)) : null,
      });
    }
  };

  if (country) {
    const countryNode = raw?.[country] as Record<string, unknown> | undefined;
    const prodNode = countryNode?.[product];
    parseOperators(country, product, prodNode);
  } else {
    const rootByProd = raw?.[product] as Record<string, unknown> | undefined;
    if (rootByProd && typeof rootByProd === "object" && !Array.isArray(rootByProd)) {
      for (const [countryCode, opsObj] of Object.entries(rootByProd)) {
        parseOperators(countryCode, product, opsObj);
      }
    } else {
      // Fallback shape { [country]: { [product]: { [operator]: ... } } }
      for (const [countryCode, countryVal] of Object.entries(raw ?? {})) {
        if (!countryVal || typeof countryVal !== "object" || Array.isArray(countryVal)) continue;
        const prodNode = (countryVal as Record<string, unknown>)[product];
        parseOperators(countryCode, product, prodNode);
      }
    }
  }

  if (pricesCache.size >= PRICES_CACHE_MAX_KEYS) {
    const oldest = pricesCache.keys().next().value;
    if (oldest) pricesCache.delete(oldest);
  }
  pricesCache.set(cacheKey, { quotes, expiresAt: Date.now() + PRICES_CACHE_TTL_MS });
  return quotes;
}

const BALANCE_CACHE_TTL_MS = 60 * 1000;
let cachedBalance: { balance: number | null; frozenBalance: number | null; rating: number | null; expiresAt: number } | null = null;

export async function fetchFivesimProfile(timeoutMs = 8000): Promise<{
  balance: number;
  frozenBalance: number;
  rating: number | null;
}> {
  const data = await requestFivesim<Record<string, unknown>>("/user/profile", {
    auth: true,
    timeoutMs,
  });
  const balance = Number(data?.balance ?? NaN);
  const frozenBalance = Number(data?.frozen_balance ?? 0);
  const rating = Number(data?.rating ?? NaN);
  if (!Number.isFinite(balance)) {
    throw new FivesimError("FIVESIM_PROFILE_INVALID", "无法解析 5SIM 账户余额", 502);
  }
  cachedBalance = {
    balance,
    frozenBalance: Number.isFinite(frozenBalance) ? frozenBalance : 0,
    rating: Number.isFinite(rating) ? rating : null,
    expiresAt: Date.now() + BALANCE_CACHE_TTL_MS,
  };
  return {
    balance,
    frozenBalance: Number.isFinite(frozenBalance) ? frozenBalance : 0,
    rating: Number.isFinite(rating) ? rating : null,
  };
}

export async function getCachedFivesimBalance(
  options: { force?: boolean; timeoutMs?: number } = {}
): Promise<number | null> {
  if (!isFivesimConfigured()) return null;
  if (!options.force && cachedBalance && Date.now() < cachedBalance.expiresAt) {
    return cachedBalance.balance;
  }
  try {
    const profile = await fetchFivesimProfile(options.timeoutMs ?? 4000);
    return profile.balance;
  } catch {
    return cachedBalance?.balance ?? null;
  }
}

export async function buyFivesimActivation(input: {
  country: string;
  operator: string;
  product: string;
  maxPrice?: number;
}): Promise<FivesimOrderSnapshot> {
  const country = assertSafePathSegment(input.country, "国家");
  const operator = assertSafePathSegment(input.operator || "any", "运营商");
  const product = assertSafePathSegment(input.product, "接码应用");
  const qs = new URLSearchParams();
  if (typeof input.maxPrice === "number" && Number.isFinite(input.maxPrice) && input.maxPrice > 0) {
    qs.set("maxPrice", String(Number(input.maxPrice.toFixed(4))));
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const data = await requestFivesim<Record<string, unknown>>(
    `/user/buy/activation/${encodeURIComponent(country)}/${encodeURIComponent(operator)}/${encodeURIComponent(product)}${suffix}`,
    { auth: true, timeoutMs: 15_000 }
  );
  return normalizeOrderResponse(data);
}

export async function checkFivesimOrder(upstreamOrderId: string | number): Promise<FivesimOrderSnapshot> {
  const cleanId = String(upstreamOrderId ?? "").trim();
  if (!/^\d{1,24}$/.test(cleanId)) {
    throw new FivesimError("FIVESIM_INVALID_ORDER_ID", "无效的全球接码激活单号", 400);
  }
  const data = await requestFivesim<Record<string, unknown>>(`/user/check/${cleanId}`, {
    auth: true,
    timeoutMs: 10_000,
  });
  return normalizeOrderResponse(data);
}

export async function cancelFivesimOrder(upstreamOrderId: string | number): Promise<FivesimOrderSnapshot> {
  const cleanId = String(upstreamOrderId ?? "").trim();
  if (!/^\d{1,24}$/.test(cleanId)) {
    throw new FivesimError("FIVESIM_INVALID_ORDER_ID", "无效的全球接码激活单号", 400);
  }
  const data = await requestFivesim<Record<string, unknown>>(`/user/cancel/${cleanId}`, {
    auth: true,
    timeoutMs: 10_000,
  });
  return normalizeOrderResponse(data);
}

export async function finishFivesimOrder(upstreamOrderId: string | number): Promise<FivesimOrderSnapshot> {
  const cleanId = String(upstreamOrderId ?? "").trim();
  if (!/^\d{1,24}$/.test(cleanId)) {
    throw new FivesimError("FIVESIM_INVALID_ORDER_ID", "无效的全球接码激活单号", 400);
  }
  const data = await requestFivesim<Record<string, unknown>>(`/user/finish/${cleanId}`, {
    auth: true,
    timeoutMs: 10_000,
  });
  return normalizeOrderResponse(data);
}

export async function banFivesimOrder(upstreamOrderId: string | number): Promise<FivesimOrderSnapshot> {
  const cleanId = String(upstreamOrderId ?? "").trim();
  if (!/^\d{1,24}$/.test(cleanId)) {
    throw new FivesimError("FIVESIM_INVALID_ORDER_ID", "无效的全球接码激活单号", 400);
  }
  const data = await requestFivesim<Record<string, unknown>>(`/user/ban/${cleanId}`, {
    auth: true,
    timeoutMs: 10_000,
  });
  return normalizeOrderResponse(data);
}
