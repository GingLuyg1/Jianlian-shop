import "server-only";

import { signDujiaoNextRequest } from "@/lib/providers/xingxuan/signing.mjs";

export const DEFAULT_XINGXUAN_API_BASE_URL = "https://xingxuan.si";
const REQUEST_TIMEOUT_MS = 12_000;
const MAX_CATALOG_PAGES = 6;
const DEFAULT_PAGE_SIZE = 50;

export class XingxuanError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 502) {
    super(message);
    this.name = "XingxuanError";
    this.code = code;
    this.status = status;
  }
}

export type XingxuanBalance = {
  balance: string;
  name: string;
  totalSpent: string | null;
  totalOrders: number | null;
  currency: string;
  memberLevel: string | null;
  protocolVersion: string | null;
};

export type XingxuanProduct = {
  id: number | string;
  title: string;
  price: string;
  currency: string;
  stock: number;
  sales: number;
  isAuto: boolean;
  sortId: string | number | null;
  variantsCount: number;
};

export type XingxuanProductDetail = XingxuanProduct & {
  description: string | null;
  minQty: number | null;
  maxQty: number | null;
  requiredInputs: Record<string, unknown> | readonly unknown[] | null;
  skuVariants: readonly Record<string, unknown>[] | null;
};

export type XingxuanCreateOrderInput = {
  skuId: number;
  quantity: number;
  downstreamOrderNo: string;
  manualFormData?: Record<string, unknown>;
  callbackUrl?: string;
  traceId?: string;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function toFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function formatMoneyString(value: unknown, fallback = "0.00"): string {
  const n = toFiniteNumber(value);
  if (n === null) return fallback;
  return n.toFixed(2);
}

function pickLocalizedText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  const obj = asRecord(value);
  for (const key of ["zh-CN", "zh_CN", "zh", "cn", "en-US", "en"]) {
    const candidate = obj[key];
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
  }
  for (const candidate of Object.values(obj)) {
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
  }
  return "";
}

function readXingxuanConfig() {
  const rawBase = (process.env.XINGXUAN_API_BASE_URL || DEFAULT_XINGXUAN_API_BASE_URL).trim();
  const baseUrl = rawBase.replace(/\/+$/, "");
  if (!/^https:\/\/[^\s]+$/i.test(baseUrl)) {
    throw new XingxuanError("XINGXUAN_BASE_URL_INVALID", "星选AI 接口地址配置无效", 500);
  }
  const apiKey = (process.env.XINGXUAN_API_KEY || "").trim();
  const apiSecret = (process.env.XINGXUAN_API_SECRET || "").trim();
  if (!apiKey || !apiSecret) {
    throw new XingxuanError("XINGXUAN_NOT_CONFIGURED", "服务端尚未配置星选AI API Key / Secret", 503);
  }
  return { baseUrl, apiKey, apiSecret };
}

export function isXingxuanAutoPurchaseEnabled(): boolean {
  return String(process.env.XINGXUAN_AUTO_PURCHASE_ENABLED ?? "").trim().toLowerCase() === "true";
}

export function getSafeXingxuanError(error: unknown): { code: string; message: string; status: number } {
  if (error instanceof XingxuanError) {
    return { code: error.code, message: error.message, status: error.status };
  }
  return {
    code: "XINGXUAN_UPSTREAM_UNAVAILABLE",
    message: "星选AI 接口暂不可用，请稍后重试",
    status: 502,
  };
}

function mapSkuSummary(rawSkus: unknown): {
  minPrice: string;
  totalStock: number;
  skus: Record<string, unknown>[];
} {
  const list = Array.isArray(rawSkus) ? rawSkus.map((s) => asRecord(s)) : [];
  const activeSkus = list.filter((s) => s.is_active !== false);
  const pool = activeSkus.length > 0 ? activeSkus : list;

  let minPriceNum = Number.POSITIVE_INFINITY;
  let totalStock = 0;
  let hasUnlimited = false;

  for (const sku of pool) {
    const priceNum = toFiniteNumber(sku.price_amount ?? sku.price ?? sku.member_price ?? sku.original_price);
    if (priceNum !== null && priceNum >= 0 && priceNum < minPriceNum) {
      minPriceNum = priceNum;
    }
    const qty = toFiniteNumber(sku.stock_quantity ?? sku.stock);
    const statusStr = String(sku.stock_status ?? "").toLowerCase();
    if (statusStr === "unlimited" || (qty !== null && qty < 0)) {
      hasUnlimited = true;
    } else if (qty !== null && qty > 0) {
      totalStock += Math.trunc(qty);
    }
  }

  return {
    minPrice: Number.isFinite(minPriceNum) ? minPriceNum.toFixed(2) : "0.00",
    totalStock: hasUnlimited && totalStock === 0 ? 999 : totalStock,
    skus: pool.map((sku) => ({
      id: sku.id,
      title: pickLocalizedText(sku.title ?? sku.name ?? sku.sku_code) || `SKU #${String(sku.id ?? "")}`,
      price: formatMoneyString(sku.price_amount ?? sku.price),
      originalPrice: sku.original_price !== undefined ? formatMoneyString(sku.original_price) : null,
      stockStatus: sku.stock_status ?? null,
      stockQuantity: toFiniteNumber(sku.stock_quantity ?? sku.stock),
      isActive: sku.is_active !== false,
    })),
  };
}

function mapProductRecord(raw: unknown): XingxuanProductDetail | null {
  const row = asRecord(raw);
  const id = row.id;
  if (id === undefined || id === null || id === "") return null;
  const title = pickLocalizedText(row.title ?? row.name) || `星选商品 #${String(id)}`;
  const skuSummary = mapSkuSummary(row.skus);
  const fallbackPrice = formatMoneyString(row.price_amount ?? row.price, skuSummary.minPrice);
  const price = skuSummary.skus.length > 0 && skuSummary.minPrice !== "0.00" ? skuSummary.minPrice : fallbackPrice;
  const fulfillmentType = String(row.fulfillment_type ?? "auto").toLowerCase();
  const isAuto = fulfillmentType === "auto" || fulfillmentType === "upstream";

  const manualSchema =
    row.manual_form_schema && typeof row.manual_form_schema === "object"
      ? (row.manual_form_schema as Record<string, unknown> | readonly unknown[])
      : null;

  return {
    id: typeof id === "number" || typeof id === "string" ? id : String(id),
    title,
    price,
    currency: String(row.currency ?? "CNY").trim().toUpperCase() || "CNY",
    stock: skuSummary.totalStock,
    sales: Math.max(0, Math.trunc(toFiniteNumber(row.sales_count ?? row.sales) ?? 0)),
    isAuto,
    sortId: row.category_id !== undefined && row.category_id !== null ? String(row.category_id) : null,
    variantsCount: skuSummary.skus.length,
    description: pickLocalizedText(row.description) || null,
    minQty: toFiniteNumber(row.min_purchase_quantity) ?? 1,
    maxQty: toFiniteNumber(row.max_purchase_quantity),
    requiredInputs: manualSchema,
    skuVariants: skuSummary.skus,
  };
}

export function createXingxuanClient() {
  const { baseUrl, apiKey, apiSecret } = readXingxuanConfig();

  async function signedRequest(
    method: "GET" | "POST",
    pathWithQuery: string,
    payload?: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const pathOnly = pathWithQuery.split("?")[0] || "/";
    const rawBody = payload !== undefined ? JSON.stringify(payload) : "";
    const timestamp = String(Math.floor(Date.now() / 1000));
    const { signature } = signDujiaoNextRequest({
      method,
      path: pathOnly,
      timestamp,
      rawBody,
      apiSecret,
    });

    const headers: Record<string, string> = {
      Accept: "application/json",
      "Dujiao-Next-Api-Key": apiKey,
      "Dujiao-Next-Timestamp": timestamp,
      "Dujiao-Next-Signature": signature,
    };
    if (payload !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    let response: Response;
    try {
      response = await fetch(`${baseUrl}${pathWithQuery}`, {
        method,
        headers,
        body: payload !== undefined ? rawBody : undefined,
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      const isTimeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      throw new XingxuanError(
        isTimeout ? "XINGXUAN_TIMEOUT" : "XINGXUAN_NETWORK_ERROR",
        isTimeout ? "星选AI 接口请求超时" : "星选AI 接口网络请求失败",
        504
      );
    }

    if (response.status >= 300 && response.status < 400) {
      throw new XingxuanError("XINGXUAN_REDIRECT_REJECTED", "星选AI 接口返回了异常重定向", 502);
    }

    const rawText = await response.text().catch(() => "");
    if (rawText.length > 3_000_000) {
      throw new XingxuanError("XINGXUAN_RESPONSE_TOO_LARGE", "星选AI 返回数据过大", 502);
    }

    let parsed: Record<string, unknown> = {};
    if (rawText) {
      try {
        parsed = asRecord(JSON.parse(rawText));
      } catch {
        throw new XingxuanError("XINGXUAN_INVALID_JSON", "星选AI 返回非 JSON 响应", 502);
      }
    }

    if (!response.ok) {
      const upstreamErrCode = typeof parsed.error === "string"
        ? parsed.error
        : typeof parsed.code === "string"
          ? parsed.code
          : "";
      if (response.status === 401 || response.status === 403) {
        throw new XingxuanError("XINGXUAN_AUTH_FAILED", "星选AI API 凭证无效或签名校验未通过", 502);
      }
      if (response.status === 409 || upstreamErrCode === "idempotency_conflict") {
        throw new XingxuanError("XINGXUAN_IDEMPOTENCY_CONFLICT", "星选AI 采购单号幂等冲突", 409);
      }
      if (response.status === 503 && upstreamErrCode === "payment_outcome_unknown") {
        throw new XingxuanError("XINGXUAN_PAYMENT_OUTCOME_UNKNOWN", "星选AI 扣款结果待确认，请使用原单号查单核实", 503);
      }
      throw new XingxuanError(
        upstreamErrCode
          ? `XINGXUAN_${upstreamErrCode.toUpperCase().replace(/[^A-Z0-9_]/g, "_").slice(0, 60)}`
          : "XINGXUAN_HTTP_ERROR",
        `星选AI 接口返回错误（HTTP ${response.status}）`,
        response.status >= 400 && response.status < 500 ? response.status : 502
      );
    }

    if (parsed.ok === false) {
      const errCode = typeof parsed.error === "string" ? parsed.error : "business_rejected";
      throw new XingxuanError(
        `XINGXUAN_${errCode.toUpperCase().replace(/[^A-Z0-9_]/g, "_").slice(0, 60)}`,
        "星选AI 业务请求返回 ok=false",
        502
      );
    }

    return parsed;
  }

  return {
    async getBalance(): Promise<XingxuanBalance> {
      const data = await signedRequest("POST", "/api/v1/upstream/ping");
      return {
        balance: formatMoneyString(data.balance),
        name: String(data.site_name ?? "星选AI").trim() || "星选AI",
        totalSpent: null,
        totalOrders: null,
        currency: String(data.currency ?? "CNY").trim().toUpperCase() || "CNY",
        memberLevel: data.member_level ? String(data.member_level) : null,
        protocolVersion: data.protocol_version ? String(data.protocol_version) : null,
      };
    },

    async getProducts(query = ""): Promise<XingxuanProduct[]> {
      const allProducts: XingxuanProduct[] = [];
      for (let page = 1; page <= MAX_CATALOG_PAGES; page += 1) {
        const data = await signedRequest(
          "GET",
          `/api/v1/upstream/products?page=${page}&page_size=${DEFAULT_PAGE_SIZE}`
        );
        const items = Array.isArray(data.items) ? data.items : [];
        for (const rawItem of items) {
          const rec = asRecord(rawItem);
          if (rec.is_active === false) continue;
          const mapped = mapProductRecord(rawItem);
          if (mapped) {
            allProducts.push({
              id: mapped.id,
              title: mapped.title,
              price: mapped.price,
              currency: mapped.currency,
              stock: mapped.stock,
              sales: mapped.sales,
              isAuto: mapped.isAuto,
              sortId: mapped.sortId,
              variantsCount: mapped.variantsCount,
            });
          }
        }
        const total = toFiniteNumber(data.total);
        if (items.length < DEFAULT_PAGE_SIZE || (total !== null && page * DEFAULT_PAGE_SIZE >= total)) {
          break;
        }
      }

      const keyword = query.trim().toLowerCase();
      if (!keyword) return allProducts;
      return allProducts.filter(
        (item) =>
          item.title.toLowerCase().includes(keyword) ||
          String(item.id).toLowerCase().includes(keyword) ||
          String(item.sortId ?? "").toLowerCase().includes(keyword)
      );
    },

    async getProduct(productId: number | string): Promise<XingxuanProductDetail> {
      const safeId = String(productId).trim();
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(safeId)) {
        throw new XingxuanError("XINGXUAN_PRODUCT_ID_INVALID", "星选AI 商品 ID 无效", 400);
      }
      const data = await signedRequest("GET", `/api/v1/upstream/products/${encodeURIComponent(safeId)}`);
      const mapped = mapProductRecord(data.product ?? data);
      if (!mapped) {
        throw new XingxuanError("XINGXUAN_PRODUCT_NOT_FOUND", "星选AI 未返回有效商品详情", 404);
      }
      return mapped;
    },

    async createOrder(input: XingxuanCreateOrderInput) {
      if (!isXingxuanAutoPurchaseEnabled()) {
        throw new XingxuanError(
          "XINGXUAN_AUTO_PURCHASE_DISABLED",
          "星选AI 自动采购门禁未开启（需显式配置 XINGXUAN_AUTO_PURCHASE_ENABLED=true）",
          403
        );
      }
      if (!Number.isSafeInteger(input.skuId) || input.skuId < 1) {
        throw new XingxuanError("XINGXUAN_SKU_ID_INVALID", "星选AI SKU ID 无效", 400);
      }
      if (!Number.isSafeInteger(input.quantity) || input.quantity < 1 || input.quantity > 100) {
        throw new XingxuanError("XINGXUAN_QUANTITY_INVALID", "星选AI 采购数量无效", 400);
      }
      const orderNo = input.downstreamOrderNo.trim();
      if (!orderNo || Buffer.byteLength(orderNo, "utf8") > 64 || /[\x00-\x1f\x7f]/.test(orderNo)) {
        throw new XingxuanError("XINGXUAN_INVALID_ORDER_KEY", "downstream_order_no 格式无效", 400);
      }

      const payload: Record<string, unknown> = {
        sku_id: input.skuId,
        quantity: input.quantity,
        downstream_order_no: orderNo,
      };
      if (input.manualFormData && Object.keys(input.manualFormData).length > 0) {
        payload.manual_form_data = input.manualFormData;
      }
      if (input.callbackUrl && /^https?:\/\//i.test(input.callbackUrl)) {
        payload.callback_url = input.callbackUrl;
      }
      if (input.traceId) {
        payload.trace_id = input.traceId;
      }

      return signedRequest("POST", "/api/v1/upstream/orders", payload);
    },

    async getOrder(orderId: number | string) {
      const safeId = String(orderId).trim();
      if (!/^[0-9]{1,32}$/.test(safeId)) {
        throw new XingxuanError("XINGXUAN_ORDER_ID_INVALID", "星选AI 订单 ID 必须是数字", 400);
      }
      return signedRequest("GET", `/api/v1/upstream/orders/${safeId}`);
    },
  };
}
