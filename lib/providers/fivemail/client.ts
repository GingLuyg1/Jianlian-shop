import "server-only";
import {
  isRedirectStatus,
  MAX_FIVEMAIL_RESPONSE_BYTES,
  readBoundedResponseText,
} from "./http-guard.mjs";
import {
  extractOtpCodeFromInboxMailList,
  isFivemailInboxViewerUrl,
} from "./inbox-otp-extractor.mjs";

const DEFAULT_FIVEMAIL_BASE_URL = "https://gapi.mailsapi.com";
const DEFAULT_FIVEMAIL_SHOP_BASE_URL = "https://shop.5mail.io";
const DEFAULT_TIMEOUT_MS = 12_000;

export class FivemailError extends Error {
  readonly code: string;
  readonly upstreamCode: number | null;
  readonly status: number;

  constructor(code: string, message: string, options?: { upstreamCode?: number | null; status?: number }) {
    super(message);
    this.name = "FivemailError";
    this.code = code;
    this.upstreamCode = options?.upstreamCode ?? null;
    this.status = options?.status ?? 502;
  }
}

export function getFivemailApiKey(): string {
  return String(process.env.FIVEMAIL_API_KEY ?? "").trim();
}

export function getFivemailBaseUrl(): string {
  return String(process.env.FIVEMAIL_API_BASE_URL ?? DEFAULT_FIVEMAIL_BASE_URL)
    .trim()
    .replace(/\/+$/, "");
}

export function getFivemailShopBaseUrl(): string {
  return String(process.env.FIVEMAIL_SHOP_API_BASE_URL ?? DEFAULT_FIVEMAIL_SHOP_BASE_URL)
    .trim()
    .replace(/\/+$/, "");
}

export function isFivemailConfigured(): boolean {
  return Boolean(getFivemailApiKey());
}

export function isFivemailAutoPurchaseEnabled(): boolean {
  if (!isFivemailConfigured()) return false;
  return process.env.FIVEMAIL_AUTO_PURCHASE_ENABLED !== "false";
}

function mapUpstreamError(code: number, fallbackMessage: string): FivemailError {
  switch (code) {
    case 101:
      return new FivemailError("FIVEMAIL_OUT_OF_STOCK", "当前项目暂无可用邮箱库存，请稍后重试", {
        upstreamCode: code,
        status: 503,
      });
    case 204:
      return new FivemailError("FIVEMAIL_PROJECT_DISABLED", "该项目通道暂未开放，请联系在线客服", {
        upstreamCode: code,
        status: 503,
      });
    case 401:
      return new FivemailError("FIVEMAIL_INSUFFICIENT_BALANCE", "上游余额不足，已触发告警并转人工补货", {
        upstreamCode: code,
        status: 503,
      });
    case 602:
      return new FivemailError("FIVEMAIL_MAILBOX_UNAVAILABLE", "该邮箱已不可用或已失效", {
        upstreamCode: code,
        status: 410,
      });
    case 502:
    case 503:
      return new FivemailError("FIVEMAIL_UPSTREAM_ERROR", "接码通道暂时繁忙，请稍后重试", {
        upstreamCode: code,
        status: 503,
      });
    default:
      return new FivemailError(
        `FIVEMAIL_CODE_${code}`,
        fallbackMessage ? fallbackMessage.slice(0, 120) : "接码服务暂时不可用",
        { upstreamCode: code, status: 502 }
      );
  }
}

async function requestFivemail<T>(
  path: string,
  params: Record<string, string | number | undefined>,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<{ code: number; message: string; data: T }> {
  const token = getFivemailApiKey();
  if (!token) {
    throw new FivemailError("FIVEMAIL_NOT_CONFIGURED", "API 接码服务尚未配置上游凭证", { status: 503 });
  }

  const url = new URL(`${getFivemailBaseUrl()}${path}`);
  url.searchParams.set("token", token);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      url.searchParams.set(k, String(v).trim());
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url.toString(), {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      redirect: "manual",
      signal: controller.signal,
    });
    if (isRedirectStatus(response.status)) {
      throw new FivemailError("FIVEMAIL_UNEXPECTED_REDIRECT", "接码通道返回了未预期的重定向响应", { status: 502 });
    }
    const text = await readBoundedResponseText(response, MAX_FIVEMAIL_RESPONSE_BYTES);
    let parsed: { code?: unknown; message?: unknown; msg?: unknown; data?: unknown } | null = null;
    try {
      parsed = JSON.parse(text) as { code?: unknown; message?: unknown; msg?: unknown; data?: unknown };
    } catch {
      throw new FivemailError("FIVEMAIL_INVALID_JSON", "接码通道返回格式异常", { status: 502 });
    }
    if (!response.ok && typeof parsed?.code !== "number") {
      throw new FivemailError("FIVEMAIL_HTTP_ERROR", `接码通道 HTTP ${response.status}`, {
        status: response.status >= 500 ? 503 : 502,
      });
    }
    const code = Number(parsed?.code ?? -1);
    const message = String(parsed?.message ?? parsed?.msg ?? "").trim();
    return { code, message, data: parsed?.data as T };
  } catch (error) {
    if (error instanceof FivemailError) throw error;
    if ((error as { code?: string })?.code === "RESPONSE_TOO_LARGE") {
      throw new FivemailError("FIVEMAIL_RESPONSE_TOO_LARGE", "接码通道返回内容超出安全大小限制", { status: 502 });
    }
    if ((error as { name?: string })?.name === "AbortError") {
      throw new FivemailError("FIVEMAIL_TIMEOUT", "接码通道请求超时，请稍后重试", { status: 504 });
    }
    throw new FivemailError("FIVEMAIL_NETWORK_ERROR", "接码通道网络连接失败", { status: 503 });
  } finally {
    clearTimeout(timer);
  }
}

export type FivemailAllocatedEmail = {
  uid: string;
  account: string;
  url: string | null;
};

/**
 * 申请 1 个原生 Gmail 接码邮箱。
 */
export async function allocateFivemailEmail(productCode: string): Promise<FivemailAllocatedEmail> {
  const res = await requestFivemail<Record<string, unknown>>("/api/code/email", {
    productCode,
  });
  if (res.code !== 0) {
    throw mapUpstreamError(res.code, res.message);
  }
  const data = res.data ?? {};
  const uid = String(data.uid ?? data.id ?? "").trim();
  const account = String(data.account ?? data.email ?? "").trim();
  const url = typeof data.url === "string" && data.url.trim() ? data.url.trim() : null;
  if (!uid || !account) {
    throw new FivemailError("FIVEMAIL_EMPTY_ALLOCATION", "上游未返回有效邮箱信息", { status: 502 });
  }
  return { uid, account, url };
}

export type FivemailLatestMail = {
  subject: string;
  from: string;
  snippet: string;
  verifyUrl: string | null;
  date: number | null;
};

export type FivemailOtpFetchResult =
  | {
      status: "done";
      code: string;
      latestMail?: FivemailLatestMail;
    }
  | { status: "waiting"; message: string }
  | { status: "error"; errorCode: string; message: string };

const LATEST_MAIL_CACHE_TTL_MS = 30 * 60 * 1000;
const LATEST_MAIL_CACHE_MAX_ENTRIES = 500;
const latestMailCache = new Map<string, { value: FivemailLatestMail; expiresAt: number }>();

function cacheLatestMail(uid: string, mail: FivemailLatestMail) {
  const key = String(uid ?? "").trim();
  if (!key) return;
  if (latestMailCache.size >= LATEST_MAIL_CACHE_MAX_ENTRIES) {
    const oldestKey = latestMailCache.keys().next().value;
    if (oldestKey !== undefined) latestMailCache.delete(oldestKey);
  }
  latestMailCache.set(key, {
    value: mail,
    expiresAt: Date.now() + LATEST_MAIL_CACHE_TTL_MS,
  });
}

export function peekCachedFivemailLatestMail(uid: string | null | undefined): FivemailLatestMail | null {
  const key = String(uid ?? "").trim();
  if (!key) return null;
  const hit = latestMailCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    latestMailCache.delete(key);
    return null;
  }
  return hit.value;
}

export function isInboxStyleFivemailMailbox(input: {
  upstreamUrl?: string | null;
  serviceCode?: string | null;
}): boolean {
  const normalizedService = String(input.serviceCode ?? "").trim().toLowerCase();
  return isFivemailInboxViewerUrl(input.upstreamUrl) || normalizedService === "g_api_mail";
}

async function fetchFivemailInboxOtp(uid: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<FivemailOtpFetchResult> {
  const url = new URL(`${getFivemailBaseUrl()}/api/get-mail`);
  url.searchParams.set("uid", uid);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url.toString(), {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      redirect: "manual",
      signal: controller.signal,
    });
    if (isRedirectStatus(response.status)) {
      return { status: "error", errorCode: "FIVEMAIL_UNEXPECTED_REDIRECT", message: "收件箱通道返回了未预期的重定向响应" };
    }
    const text = await readBoundedResponseText(response, MAX_FIVEMAIL_RESPONSE_BYTES);
    let parsed: { code?: unknown; message?: unknown; data?: Record<string, unknown> | null } | null = null;
    try {
      parsed = JSON.parse(text) as { code?: unknown; message?: unknown; data?: Record<string, unknown> | null };
    } catch {
      return { status: "error", errorCode: "FIVEMAIL_INVALID_JSON", message: "收件箱通道返回格式异常" };
    }

    const code = Number(parsed?.code ?? -1);
    if (code === 601) {
      return { status: "waiting", message: "暂未收到邮件，请 3 秒后重试" };
    }
    if (code !== 0) {
      const mapped = mapUpstreamError(code, String(parsed?.message ?? ""));
      return { status: "error", errorCode: mapped.code, message: mapped.message };
    }

    const data = parsed?.data ?? {};
    const accountStatus = Number(data.accountStatus ?? 1);
    if (accountStatus === 0 || accountStatus === 2) {
      return {
        status: "error",
        errorCode: "FIVEMAIL_MAILBOX_UNAVAILABLE",
        message: "该邮箱已不可用或已失效",
      };
    }

    const mailList = Array.isArray(data.mailList) ? (data.mailList as Array<Record<string, unknown>>) : [];
    const extracted = extractOtpCodeFromInboxMailList(mailList);
    if (!extracted?.code) {
      return { status: "waiting", message: "暂未收到邮件，请 3 秒后重试" };
    }

    const latestMail: FivemailLatestMail = {
      subject: extracted.subject,
      from: extracted.from,
      snippet: extracted.snippet,
      verifyUrl: extracted.verifyUrl,
      date: extracted.date,
    };
    cacheLatestMail(uid, latestMail);

    return {
      status: "done",
      code: extracted.code,
      latestMail,
    };
  } catch (error) {
    if ((error as { code?: string })?.code === "RESPONSE_TOO_LARGE") {
      return { status: "error", errorCode: "FIVEMAIL_RESPONSE_TOO_LARGE", message: "收件箱通道返回内容超出安全大小限制" };
    }
    if ((error as { name?: string })?.name === "AbortError") {
      return { status: "error", errorCode: "FIVEMAIL_TIMEOUT", message: "收件箱通道请求超时，请稍后重试" };
    }
    return { status: "error", errorCode: "FIVEMAIL_NETWORK_ERROR", message: "收件箱通道网络连接失败" };
  } finally {
    clearTimeout(timer);
  }
}

export function cacheFivemailLatestMailForMailbox(mailboxId: string | null | undefined, mail: FivemailLatestMail) {
  const key = String(mailboxId ?? "").trim();
  if (!key) return;
  cacheLatestMail(`mb:${key}`, mail);
}

export function peekCachedFivemailLatestMailByMailboxId(mailboxId: string | null | undefined): FivemailLatestMail | null {
  const key = String(mailboxId ?? "").trim();
  if (!key) return null;
  return peekCachedFivemailLatestMail(`mb:${key}`);
}

/**
 * 读取收件箱型邮箱（如 AnyMail）的最新邮件摘要（优先命中内存缓存，未命中则限时拉取 /api/get-mail）。
 */
export async function fetchFivemailLatestMailSummary(input: {
  uid: string;
  mailboxId?: string | null;
  upstreamUrl?: string | null;
  serviceCode?: string | null;
  timeoutMs?: number;
}): Promise<FivemailLatestMail | null> {
  if (!isInboxStyleFivemailMailbox(input)) return null;
  const cached =
    peekCachedFivemailLatestMailByMailboxId(input.mailboxId) ??
    peekCachedFivemailLatestMail(input.uid);
  if (cached) return cached;
  try {
    const res = await fetchFivemailInboxOtp(input.uid, input.timeoutMs ?? 3500);
    if (res.status === "done" && res.latestMail) {
      if (input.mailboxId) cacheFivemailLatestMailForMailbox(input.mailboxId, res.latestMail);
      return res.latestMail;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * 服务端隔离补全收件箱型邮箱的 `latestMail` 摘要：
 * - 上游 `upstream_uid` / `upstream_url` 仅在本模块内部读取，绝不返回给调用路由，防止意外序列化泄露。
 */
export async function hydrateFivemailLatestMailByMailboxIds(
  service: {
    from: (table: string) => {
      select: (columns: string) => {
        in: (column: string, values: string[]) => Promise<{ data: Array<Record<string, unknown>> | null }>;
      };
    };
  },
  mailboxIds: string[],
  timeoutMs = 3500
): Promise<Map<string, FivemailLatestMail>> {
  const result = new Map<string, FivemailLatestMail>();
  const uniqueIds = Array.from(new Set(mailboxIds.filter(Boolean))).slice(0, 10);
  if (uniqueIds.length === 0) return result;

  const missingIds: string[] = [];
  for (const id of uniqueIds) {
    const cached = peekCachedFivemailLatestMailByMailboxId(id);
    if (cached) result.set(id, cached);
    else missingIds.push(id);
  }
  if (missingIds.length === 0) return result;

  const { data: upstreamRows } = await service
    .from("api_otp_mailboxes")
    .select("id,upstream_uid,upstream_url,service_code")
    .in("id", missingIds);

  if (!upstreamRows || upstreamRows.length === 0) return result;

  await Promise.allSettled(
    upstreamRows.map(async (row) => {
      const id = String(row.id ?? "").trim();
      const uid = String(row.upstream_uid ?? "").trim();
      if (!id || !uid) return;
      const summary = await fetchFivemailLatestMailSummary({
        uid,
        mailboxId: id,
        upstreamUrl: row.upstream_url ? String(row.upstream_url) : null,
        serviceCode: row.service_code ? String(row.service_code) : null,
        timeoutMs,
      });
      if (summary) result.set(id, summary);
    })
  );

  return result;
}

/**
 * 轮询指定 uid 的最新验证码。
 * - 常规专项项目走 `/api/code/fetch`（code === 0 出码，code === 601 等待中）；
 * - AnyMail (`g_api_mail`) 等返回 `/inbox/list?uid=...` 的收件箱型项目自动走 `/api/get-mail?uid=...` 并提取验证码与邮件摘要。
 */
export async function fetchFivemailOtpCode(input: {
  uid: string;
  codeTime?: number;
  upstreamUrl?: string | null;
  serviceCode?: string | null;
}): Promise<FivemailOtpFetchResult> {
  if (isInboxStyleFivemailMailbox(input)) {
    return fetchFivemailInboxOtp(input.uid);
  }

  const res = await requestFivemail<Record<string, unknown> | string>("/api/code/fetch", {
    uid: input.uid,
    codetime: input.codeTime ?? 0,
  });

  if (res.code === 601) {
    return { status: "waiting", message: "暂未收到验证码，请 3 秒后重试" };
  }
  if (res.code === 502 && input.upstreamUrl) {
    // Some 5mail inbox-style products return 502 on /api/code/fetch and serve mail via /api/get-mail
    const inboxFallback = await fetchFivemailInboxOtp(input.uid);
    if (inboxFallback.status === "done" || inboxFallback.status === "waiting") {
      return inboxFallback;
    }
  }
  if (res.code !== 0) {
    const mapped = mapUpstreamError(res.code, res.message);
    return { status: "error", errorCode: mapped.code, message: mapped.message };
  }

  const rawCode =
    typeof res.data === "string"
      ? res.data.trim()
      : String(
          (res.data as Record<string, unknown> | null)?.code ??
            (res.data as Record<string, unknown> | null)?.otp ??
            ""
        ).trim();

  if (!rawCode) {
    return { status: "waiting", message: "暂未收到验证码，请 3 秒后重试" };
  }
  return { status: "done", code: rawCode };
}

const BALANCE_CACHE_TTL_MS = 60 * 1000;
let cachedBalanceEntry: { balance: number | null; expiresAt: number } | null = null;

/**
 * 查询 5mail 账户余额（供内部监控/余额预警使用）。
 */
export async function fetchFivemailBalance(timeoutMs = DEFAULT_TIMEOUT_MS): Promise<{ balance: number | null; raw: unknown }> {
  const res = await requestFivemail<Record<string, unknown> | number>("/api/user/balance", {}, timeoutMs);
  if (res.code !== 0) {
    throw mapUpstreamError(res.code, res.message);
  }
  const num =
    typeof res.data === "number"
      ? res.data
      : Number(
          (res.data as Record<string, unknown> | null)?.balance ??
            (res.data as Record<string, unknown> | null)?.amount ??
            (res.data as Record<string, unknown> | null)?.score ??
            NaN
        );
  const balance = Number.isFinite(num) ? num : null;
  cachedBalanceEntry = { balance, expiresAt: Date.now() + BALANCE_CACHE_TTL_MS };
  return { balance, raw: res.data };
}

/**
 * 读取短时缓存的 5mail 实时余额（60s TTL，未命中时限时拉取，异常静默回退 null 避免拖垮目录加载）。
 */
export async function getCachedFivemailBalance(options: { force?: boolean; timeoutMs?: number } = {}): Promise<number | null> {
  if (!isFivemailConfigured()) return null;
  if (!options.force && cachedBalanceEntry && Date.now() < cachedBalanceEntry.expiresAt) {
    return cachedBalanceEntry.balance;
  }
  try {
    const res = await fetchFivemailBalance(options.timeoutMs ?? 3500);
    return res.balance;
  } catch {
    return cachedBalanceEntry ? cachedBalanceEntry.balance : null;
  }
}

export type FivemailShopProduct = {
  code: string;
  name: string;
  price: number;
  stock: number;
};

const SHOP_STOCK_CACHE_TTL_MS = 30 * 1000;
let cachedShopStockEntry: { map: Map<string, FivemailShopProduct>; expiresAt: number } | null = null;

async function requestFivemailShop<T>(
  path: string,
  params: Record<string, string | number | undefined>,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<{ code: number; message: string; data: T }> {
  const token = getFivemailApiKey();
  if (!token) {
    throw new FivemailError("FIVEMAIL_NOT_CONFIGURED", "API 接码服务尚未配置上游凭证", { status: 503 });
  }

  const url = new URL(`${getFivemailShopBaseUrl()}${path}`);
  url.searchParams.set("token", token);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      url.searchParams.set(k, String(v).trim());
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url.toString(), {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      redirect: "manual",
      signal: controller.signal,
    });
    if (isRedirectStatus(response.status)) {
      throw new FivemailError("FIVEMAIL_UNEXPECTED_REDIRECT", "5mail 库存接口返回了未预期的重定向响应", { status: 502 });
    }
    const text = await readBoundedResponseText(response, MAX_FIVEMAIL_RESPONSE_BYTES);
    let parsed: { code?: unknown; message?: unknown; msg?: unknown; data?: unknown } | null = null;
    try {
      parsed = JSON.parse(text) as { code?: unknown; message?: unknown; msg?: unknown; data?: unknown };
    } catch {
      throw new FivemailError("FIVEMAIL_INVALID_JSON", "5mail 库存接口返回格式异常", { status: 502 });
    }
    if (!response.ok && typeof parsed?.code !== "number") {
      throw new FivemailError("FIVEMAIL_HTTP_ERROR", `5mail 库存接口 HTTP ${response.status}`, {
        status: response.status >= 500 ? 503 : 502,
      });
    }
    return {
      code: Number(parsed?.code ?? -1),
      message: String(parsed?.message ?? parsed?.msg ?? "").trim(),
      data: parsed?.data as T,
    };
  } catch (error) {
    if (error instanceof FivemailError) throw error;
    if ((error as { code?: string })?.code === "RESPONSE_TOO_LARGE") {
      throw new FivemailError("FIVEMAIL_RESPONSE_TOO_LARGE", "5mail 库存接口返回内容超出安全大小限制", { status: 502 });
    }
    if ((error as { name?: string })?.name === "AbortError") {
      throw new FivemailError("FIVEMAIL_TIMEOUT", "5mail 库存接口请求超时", { status: 504 });
    }
    throw new FivemailError("FIVEMAIL_NETWORK_ERROR", "5mail 库存接口网络连接失败", { status: 503 });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 实时查询 5mail 商品目录与库存（默认 category=gmail-api）。
 */
export async function fetchFivemailShopProductList(
  category = "gmail-api",
  timeoutMs = 8000
): Promise<FivemailShopProduct[]> {
  const res = await requestFivemailShop<Array<Record<string, unknown>>>(
    "/shop/product/list",
    { category },
    timeoutMs
  );
  if (res.code !== 0 || !Array.isArray(res.data)) {
    throw mapUpstreamError(res.code, res.message);
  }
  const items: FivemailShopProduct[] = [];
  for (const row of res.data) {
    const code = String(row?.code ?? "").trim();
    if (!code) continue;
    const priceNum = Number(row?.price ?? 0);
    const stockNum = Number(row?.stock);
    if (row?.stock == null || row.stock === "" || !Number.isFinite(stockNum) || stockNum < 0) continue;
    items.push({
      code,
      name: String(row?.name ?? code).trim(),
      price: Number.isFinite(priceNum) && priceNum >= 0 ? priceNum : 0,
      stock: Number.isFinite(stockNum) && stockNum > 0 ? Math.floor(stockNum) : 0,
    });
  }
  if (category === "gmail-api") {
    const map = new Map(items.map((item) => [item.code, item]));
    cachedShopStockEntry = { map, expiresAt: Date.now() + SHOP_STOCK_CACHE_TTL_MS };
  }
  return items;
}

/**
 * 读取短时缓存的 5mail 实时库存映射（30s TTL，未命中时限时拉取，异常静默回退旧缓存或 null）。
 */
export async function getCachedFivemailShopStockMap(
  options: { force?: boolean; timeoutMs?: number } = {}
): Promise<Map<string, FivemailShopProduct> | null> {
  if (!isFivemailConfigured()) return null;
  if (!options.force && cachedShopStockEntry && Date.now() < cachedShopStockEntry.expiresAt) {
    return cachedShopStockEntry.map;
  }
  try {
    await fetchFivemailShopProductList("gmail-api", options.timeoutMs ?? 3500);
    return cachedShopStockEntry ? cachedShopStockEntry.map : null;
  } catch {
    return cachedShopStockEntry ? cachedShopStockEntry.map : null;
  }
}

/**
 * 实时查询单个 5mail 接码项目的库存与单价。
 */
export async function fetchFivemailShopProductInfo(
  productCode: string,
  timeoutMs = 5000
): Promise<FivemailShopProduct | null> {
  const cleanCode = String(productCode ?? "").trim();
  if (!cleanCode) return null;
  const res = await requestFivemailShop<Record<string, unknown>>(
    "/shop/product/info",
    { productCode: cleanCode },
    timeoutMs
  );
  if (res.code !== 0 || !res.data) return null;
  const priceNum = Number(res.data.price ?? 0);
  const stockNum = Number(res.data.stock ?? 0);
  return {
    code: String(res.data.code ?? cleanCode).trim(),
    name: String(res.data.name ?? cleanCode).trim(),
    price: Number.isFinite(priceNum) && priceNum >= 0 ? priceNum : 0,
    stock: Number.isFinite(stockNum) && stockNum > 0 ? Math.floor(stockNum) : 0,
  };
}
