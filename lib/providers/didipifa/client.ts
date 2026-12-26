import "server-only";

export const DEFAULT_DIDIPIFA_API_BASE_URL = "https://didipifa.net/api/v1";
const REQUEST_TIMEOUT_MS = 12_000;

export class DidipifaError extends Error {
  readonly code: string;
  readonly status: number;
  readonly requestId: string | null;

  constructor(code: string, message: string, status = 502, requestId: string | null = null) {
    super(message);
    this.name = "DidipifaError";
    this.code = code;
    this.status = status;
    this.requestId = requestId;
  }
}

export type DidipifaBalance = {
  balance: string;
  name: string;
  totalSpent: string | null;
  totalOrders: number | null;
  currency: string;
};

export type DidipifaProduct = {
  id: number | string;
  title: string;
  price: string;
  currency: string;
  stock: number;
  sales: number;
  isAuto: boolean;
  sortId: string | number | null;
};

export type DidipifaProductDetail = DidipifaProduct & {
  description: string | null;
  minQty: number | null;
  maxQty: number | null;
  requiredInputs: null;
  skuVariants: null;
};

export type DidipifaCreateOrderInput = {
  goodsId: number;
  quantity: number;
  requestId: string;
  notifyEmail?: string | null;
};

export type DidipifaOrderResult = {
  orderSn: string;
  status: string;
  goodsId: number | string | null;
  quantity: number;
  totalAmount: string | null;
  cards: string[];
  upstreamRequestId: string | null;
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

function formatPositiveMoneyString(value: unknown): string {
  const n = toFiniteNumber(value);
  if (n === null || n <= 0) return "";
  return n.toFixed(2);
}

function readDidipifaConfig() {
  const rawBase = (process.env.DIDIPIFA_API_BASE_URL || DEFAULT_DIDIPIFA_API_BASE_URL).trim();
  const baseUrl = rawBase.replace(/\/+$/, "");
  if (!/^https:\/\/[^\s]+$/i.test(baseUrl)) {
    throw new DidipifaError("DIDIPIFA_BASE_URL_INVALID", "滴滴批发网接口地址配置无效", 500);
  }
  const token = (process.env.DIDIPIFA_API_TOKEN || "").trim();
  if (!token) {
    throw new DidipifaError("DIDIPIFA_NOT_CONFIGURED", "服务端尚未配置滴滴批发网 API Token", 503);
  }
  return { baseUrl, token };
}

export function isDidipifaAutoPurchaseEnabled(): boolean {
  return String(process.env.DIDIPIFA_AUTO_PURCHASE_ENABLED ?? "").trim().toLowerCase() === "true";
}

function unwrapPayload(raw: unknown): unknown {
  const rec = asRecord(raw);
  if ("data" in rec && rec.data !== undefined && rec.data !== null) {
    return rec.data;
  }
  return raw;
}

function extractCards(raw: unknown): string[] {
  const rec = asRecord(raw);
  const directList = rec.cards ?? rec.codes ?? rec.carmis ?? rec.kamis ?? rec.items ?? rec.secrets;
  if (Array.isArray(directList)) {
    return directList
      .map((entry) => {
        if (typeof entry === "string") return entry.trim();
        const obj = asRecord(entry);
        const candidate = obj.card ?? obj.code ?? obj.content ?? obj.carmi ?? obj.secret ?? obj.value;
        return typeof candidate === "string" ? candidate.trim() : "";
      })
      .filter(Boolean);
  }
  if (typeof rec.card === "string" && rec.card.trim()) return [rec.card.trim()];
  if (typeof rec.content === "string" && rec.content.trim()) return [rec.content.trim()];
  if (typeof rec.carmi === "string" && rec.carmi.trim()) return [rec.carmi.trim()];
  return [];
}

function formatMoneyString(value: unknown, fallback = "0.00"): string {
  const n = toFiniteNumber(value);
  if (n === null) return fallback;
  return n.toFixed(2);
}

function mapGoodsRecord(entry: unknown): DidipifaProduct | null {
  const row = asRecord(entry);
  const id = row.id ?? row.goods_id ?? row.product_id;
  if (id === undefined || id === null || id === "") return null;
  const title = String(row.title ?? row.name ?? row.goods_name ?? row.gd_name ?? "").trim();
  if (!title) return null;

  const priceRaw = row.price ?? row.actual_price ?? row.unit_price ?? row.wholesale_price;
  const stockRaw = row.stock ?? row.in_stock ?? row.available_stock ?? row.carmi_count ?? 0;
  const salesRaw = row.sales ?? row.sales_volume ?? row.sold ?? 0;
  const sortRaw = row.category_name ?? row.group_name ?? row.category_id ?? row.group_id ?? null;

  return {
    id: typeof id === "number" || typeof id === "string" ? id : String(id),
    title,
    price: formatPositiveMoneyString(priceRaw),
    currency: String(row.currency ?? "CNY").trim().toUpperCase() || "CNY",
    stock: Math.max(0, Math.trunc(toFiniteNumber(stockRaw) ?? 0)),
    sales: Math.max(0, Math.trunc(toFiniteNumber(salesRaw) ?? 0)),
    isAuto: row.is_auto !== false && String(row.delivery_type ?? "auto").toLowerCase() !== "manual",
    sortId: typeof sortRaw === "string" || typeof sortRaw === "number" ? sortRaw : null,
  };
}

export function getSafeDidipifaError(error: unknown): { code: string; message: string; status: number } {
  if (error instanceof DidipifaError) {
    return { code: error.code, message: error.message, status: error.status };
  }
  return {
    code: "DIDIPIFA_UPSTREAM_UNAVAILABLE",
    message: "滴滴批发网接口暂不可用，请稍后重试",
    status: 502,
  };
}

export function createDidipifaClient() {
  const { baseUrl, token } = readDidipifaConfig();

  async function requestJson(
    path: string,
    init?: { method?: "GET" | "POST"; body?: Record<string, unknown> }
  ): Promise<{ payload: unknown; upstreamRequestId: string | null }> {
    const method = init?.method ?? "GET";
    const url = `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    };
    let bodyText: string | undefined;
    if (init?.body) {
      headers["Content-Type"] = "application/json";
      bodyText = JSON.stringify(init.body);
    }

    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers,
        body: bodyText,
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      const isTimeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      throw new DidipifaError(
        isTimeout ? "DIDIPIFA_TIMEOUT" : "DIDIPIFA_NETWORK_ERROR",
        isTimeout ? "滴滴批发网接口请求超时" : "滴滴批发网接口网络请求失败",
        504
      );
    }

    if (response.status >= 300 && response.status < 400) {
      throw new DidipifaError("DIDIPIFA_REDIRECT_REJECTED", "滴滴批发网接口返回了异常重定向", 502);
    }

    const upstreamRequestId =
      response.headers.get("request-id") ??
      response.headers.get("x-request-id") ??
      null;

    const rawText = await response.text().catch(() => "");
    if (rawText.length > 2_000_000) {
      throw new DidipifaError("DIDIPIFA_RESPONSE_TOO_LARGE", "滴滴批发网返回数据过大", 502, upstreamRequestId);
    }

    let parsed: unknown = null;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        throw new DidipifaError("DIDIPIFA_INVALID_JSON", "滴滴批发网返回非 JSON 响应", 502, upstreamRequestId);
      }
    }

    const parsedObj = asRecord(parsed);
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new DidipifaError("DIDIPIFA_AUTH_FAILED", "滴滴批发网 API Token 无效或无权限", 502, upstreamRequestId);
      }
      if (response.status === 409) {
        throw new DidipifaError("DIDIPIFA_IDEMPOTENCY_CONFLICT", "滴滴批发网请求幂等冲突", 409, upstreamRequestId);
      }
      if (response.status === 429) {
        throw new DidipifaError("DIDIPIFA_RATE_LIMITED", "滴滴批发网接口频率受限，请稍后重试", 429, upstreamRequestId);
      }
      const upstreamCode = typeof parsedObj.code === "string" ? parsedObj.code.slice(0, 60) : null;
      throw new DidipifaError(
        upstreamCode ? `DIDIPIFA_${upstreamCode.toUpperCase().replace(/[^A-Z0-9_]/g, "_")}` : "DIDIPIFA_HTTP_ERROR",
        `滴滴批发网接口返回错误（HTTP ${response.status}）`,
        response.status >= 400 && response.status < 500 ? response.status : 502,
        upstreamRequestId
      );
    }

    if (parsedObj.success === false || (typeof parsedObj.code === "number" && parsedObj.code !== 0 && parsedObj.code !== 200)) {
      throw new DidipifaError("DIDIPIFA_BUSINESS_ERROR", "滴滴批发网业务请求被拒绝", 502, upstreamRequestId);
    }

    return { payload: unwrapPayload(parsed), upstreamRequestId };
  }

  return {
    async getBalance(): Promise<DidipifaBalance> {
      const { payload } = await requestJson("/account");
      const rec = asRecord(payload);
      const accountRec = asRecord(rec.account);
      const source = Object.keys(accountRec).length > 0 ? accountRec : rec;
      const balanceVal = source.balance ?? source.available_balance ?? source.money ?? source.wallet_balance ?? 0;
      const nameVal = String(source.username ?? source.name ?? source.email ?? "滴滴批发网").trim() || "滴滴批发网";
      const totalSpentVal = source.total_spent ?? source.spent ?? null;
      const totalOrdersVal = toFiniteNumber(source.total_orders ?? source.orders_count);

      return {
        balance: formatMoneyString(balanceVal),
        name: nameVal,
        totalSpent: totalSpentVal !== null && totalSpentVal !== undefined ? formatMoneyString(totalSpentVal) : null,
        totalOrders: totalOrdersVal !== null ? Math.trunc(totalOrdersVal) : null,
        currency: String(source.currency ?? "CNY").trim().toUpperCase() || "CNY",
      };
    },

    async getProducts(query = ""): Promise<DidipifaProduct[]> {
      const { payload } = await requestJson("/goods");
      const rec = asRecord(payload);
      const list = Array.isArray(payload)
        ? payload
        : Array.isArray(rec.goods)
          ? rec.goods
          : Array.isArray(rec.items)
            ? rec.items
            : Array.isArray(rec.list)
              ? rec.list
              : Array.isArray(rec.data)
                ? rec.data
                : [];

      const mapped = list
        .map((item) => mapGoodsRecord(item))
        .filter((item): item is DidipifaProduct => item !== null);

      const keyword = query.trim().toLowerCase();
      if (!keyword) return mapped;
      return mapped.filter(
        (item) =>
          item.title.toLowerCase().includes(keyword) ||
          String(item.id).toLowerCase().includes(keyword) ||
          String(item.sortId ?? "").toLowerCase().includes(keyword)
      );
    },

    async getProduct(goodsId: number | string): Promise<DidipifaProductDetail> {
      const safeId = String(goodsId).trim();
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(safeId)) {
        throw new DidipifaError("DIDIPIFA_PRODUCT_ID_INVALID", "滴滴批发网商品 ID 无效", 400);
      }
      const { payload } = await requestJson(`/goods/${encodeURIComponent(safeId)}`);
      const rec = asRecord(payload);
      const itemSource = Object.keys(asRecord(rec.goods)).length > 0 ? asRecord(rec.goods) : rec;
      const mapped = mapGoodsRecord(itemSource);
      if (!mapped) {
        throw new DidipifaError("DIDIPIFA_PRODUCT_NOT_FOUND", "滴滴批发网未返回有效商品详情", 404);
      }
      const desc =
        typeof itemSource.description === "string"
          ? itemSource.description
          : typeof itemSource.desc === "string"
            ? itemSource.desc
            : typeof itemSource.intro === "string"
              ? itemSource.intro
              : null;

      return {
        ...mapped,
        description: desc,
        minQty: toFiniteNumber(itemSource.min_quantity ?? itemSource.min_qty ?? itemSource.buy_min) ?? 1,
        maxQty: toFiniteNumber(itemSource.max_quantity ?? itemSource.max_qty ?? itemSource.buy_max),
        requiredInputs: null,
        skuVariants: null,
      };
    },

    async createOrder(input: DidipifaCreateOrderInput): Promise<DidipifaOrderResult> {
      if (!isDidipifaAutoPurchaseEnabled()) {
        throw new DidipifaError(
          "DIDIPIFA_AUTO_PURCHASE_DISABLED",
          "滴滴批发网自动采购门禁未开启（需显式配置 DIDIPIFA_AUTO_PURCHASE_ENABLED=true）",
          403
        );
      }
      if (!Number.isSafeInteger(input.goodsId) || input.goodsId < 1) {
        throw new DidipifaError("DIDIPIFA_GOODS_ID_INVALID", "滴滴批发网商品 ID 无效", 400);
      }
      if (!Number.isSafeInteger(input.quantity) || input.quantity < 1 || input.quantity > 100) {
        throw new DidipifaError("DIDIPIFA_QUANTITY_INVALID", "采购数量无效", 400);
      }
      const requestId = input.requestId.trim();
      if (!requestId || requestId.length > 128) {
        throw new DidipifaError("DIDIPIFA_REQUEST_ID_INVALID", "缺少唯一幂等 request_id", 400);
      }

      const body: Record<string, unknown> = {
        goods_id: input.goodsId,
        quantity: input.quantity,
        request_id: requestId,
      };
      if (input.notifyEmail && input.notifyEmail.trim()) {
        body.notify_email = input.notifyEmail.trim();
      }

      const { payload, upstreamRequestId } = await requestJson("/orders", {
        method: "POST",
        body,
      });
      const rec = asRecord(payload);
      const orderSource = Object.keys(asRecord(rec.order)).length > 0 ? asRecord(rec.order) : rec;

      return {
        orderSn: String(orderSource.order_sn ?? orderSource.sn ?? orderSource.order_no ?? "").trim(),
        status: String(orderSource.status ?? "completed").trim(),
        goodsId: (orderSource.goods_id as number | string | undefined) ?? input.goodsId,
        quantity: Math.trunc(toFiniteNumber(orderSource.quantity) ?? input.quantity),
        totalAmount:
          orderSource.amount !== undefined || orderSource.total_amount !== undefined || orderSource.actual_price !== undefined
            ? formatMoneyString(orderSource.amount ?? orderSource.total_amount ?? orderSource.actual_price)
            : null,
        cards: extractCards(orderSource),
        upstreamRequestId,
      };
    },

    async getOrder(orderSn: string): Promise<DidipifaOrderResult> {
      const safeSn = orderSn.trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(safeSn)) {
        throw new DidipifaError("DIDIPIFA_ORDER_SN_INVALID", "滴滴批发网订单号无效", 400);
      }
      const { payload, upstreamRequestId } = await requestJson(`/orders/${encodeURIComponent(safeSn)}`);
      const rec = asRecord(payload);
      const orderSource = Object.keys(asRecord(rec.order)).length > 0 ? asRecord(rec.order) : rec;

      return {
        orderSn: String(orderSource.order_sn ?? orderSource.sn ?? safeSn).trim(),
        status: String(orderSource.status ?? "unknown").trim(),
        goodsId: (orderSource.goods_id as number | string | undefined) ?? null,
        quantity: Math.trunc(toFiniteNumber(orderSource.quantity) ?? 1),
        totalAmount:
          orderSource.amount !== undefined || orderSource.total_amount !== undefined || orderSource.actual_price !== undefined
            ? formatMoneyString(orderSource.amount ?? orderSource.total_amount ?? orderSource.actual_price)
            : null,
        cards: extractCards(orderSource),
        upstreamRequestId,
      };
    },
  };
}
