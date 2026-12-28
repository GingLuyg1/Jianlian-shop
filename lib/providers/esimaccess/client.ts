import "server-only";

import {
  buildEsimaccessAuthHeaders,
  ESIMACCESS_DEFAULT_BASE_URL,
  esimaccessRawAmountToUsdString,
  normalizeEsimaccessPackage,
  parseEsimaccessFxRate,
  type NormalizedEsimaccessPackage,
} from "./protocol.mjs";

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 15_000;

export class EsimaccessError extends Error {
  code: string;
  httpStatus: number;
  retryable: boolean;

  constructor(code: string, message: string, options?: { httpStatus?: number; retryable?: boolean }) {
    super(message);
    this.name = "EsimaccessError";
    this.code = code;
    this.httpStatus = options?.httpStatus ?? 502;
    this.retryable = Boolean(options?.retryable);
  }
}

export function getEsimaccessConfig() {
  const accessCode = String(process.env.ESIMACCESS_ACCESS_CODE ?? "").trim();
  const secretKey = String(process.env.ESIMACCESS_SECRET_KEY ?? "").trim();
  const rawBaseUrl = String(process.env.ESIMACCESS_API_BASE_URL ?? "").trim() || ESIMACCESS_DEFAULT_BASE_URL;
  const baseUrl = rawBaseUrl.replace(/\/+$/, "");
  return { accessCode, secretKey, baseUrl };
}

export function isEsimaccessConfigured(): boolean {
  const { accessCode, secretKey } = getEsimaccessConfig();
  return Boolean(accessCode && secretKey);
}

/**
 * Default OFF (1A): requires explicit ESIMACCESS_PURCHASE_ENABLED=true before
 * any automatic deduction from eSIM Access balance is allowed.
 */
export function isEsimaccessAutoPurchaseEnabled(): boolean {
  return process.env.ESIMACCESS_PURCHASE_ENABLED === "true";
}

export function getSafeEsimaccessError(error: unknown, fallbackMessage = "红茶 eSIM Access 请求失败") {
  if (error instanceof EsimaccessError) {
    return {
      code: error.code,
      message: error.message,
      httpStatus: error.httpStatus,
      retryable: error.retryable,
    };
  }
  const msg = error instanceof Error ? error.message : "";
  if (/ESIMACCESS_NOT_CONFIGURED/i.test(msg)) {
    return {
      code: "ESIMACCESS_NOT_CONFIGURED",
      message: "服务端尚未配置 ESIMACCESS_ACCESS_CODE 或 ESIMACCESS_SECRET_KEY",
      httpStatus: 503,
      retryable: false,
    };
  }
  return {
    code: "ESIMACCESS_UPSTREAM_ERROR",
    message: fallbackMessage,
    httpStatus: 502,
    retryable: true,
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

async function readBoundedText(response: Response, maxBytes = MAX_RESPONSE_BYTES): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return response.text();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          throw new EsimaccessError("ESIMACCESS_RESPONSE_TOO_LARGE", "上游响应体积超过限制", {
            httpStatus: 502,
            retryable: false,
          });
        }
        chunks.push(value);
      }
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Ignore cancel cleanup failures
    }
  }
  return Buffer.concat(chunks).toString("utf8");
}

export type EsimaccessBalanceResult = {
  balance: string;
  balanceRaw: number;
  currency: string;
};

export type EsimaccessOrderResult = {
  orderNo: string;
  transactionId: string;
  amountUsd: string | null;
  amountRaw: number | null;
};

export type EsimaccessProfileRow = Record<string, unknown> & {
  iccid?: string;
  esimTranNo?: string;
  orderNo?: string;
  transactionId?: string;
  packageCode?: string;
  ac?: string;
  smdpStatus?: string;
  esimStatus?: string;
  orderUsage?: number;
  totalVolume?: number;
  expiredTime?: string;
};

export function createEsimaccessClient(customOptions?: {
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}) {
  const timeoutMs = customOptions?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchImpl = customOptions?.fetchImpl ?? fetch;

  async function postJson(path: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const { accessCode, secretKey, baseUrl } = getEsimaccessConfig();
    if (!accessCode || !secretKey) {
      throw new EsimaccessError(
        "ESIMACCESS_NOT_CONFIGURED",
        "服务端尚未配置 ESIMACCESS_ACCESS_CODE 或 ESIMACCESS_SECRET_KEY",
        { httpStatus: 503, retryable: false },
      );
    }

    const rawBody = JSON.stringify(body);
    const headers = buildEsimaccessAuthHeaders({
      accessCode,
      secretKey,
      rawBody,
      authMode: "key_pair",
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method: "POST",
        headers,
        body: rawBody,
        signal: controller.signal,
        cache: "no-store",
      });
    } catch (err) {
      const isAbort = err instanceof Error && err.name === "AbortError";
      throw new EsimaccessError(
        isAbort ? "ESIMACCESS_TIMEOUT" : "ESIMACCESS_NETWORK_ERROR",
        isAbort ? "请求红茶 eSIM Access 超时" : "无法连接红茶 eSIM Access 接口",
        { httpStatus: isAbort ? 504 : 502, retryable: true },
      );
    } finally {
      clearTimeout(timer);
    }

    const text = await readBoundedText(response);
    let payload: Record<string, unknown>;
    try {
      payload = asRecord(JSON.parse(text));
    } catch {
      throw new EsimaccessError(
        "ESIMACCESS_INVALID_JSON",
        `红茶接口返回非 JSON 数据（HTTP ${response.status}）`,
        { httpStatus: 502, retryable: response.status >= 500 },
      );
    }

    const errorCode = String(payload.errorCode ?? "").trim();
    const errorMsg = String(payload.errorMsg ?? "").trim();
    const isSuccess = response.ok && (payload.success === true || errorCode === "0" || errorCode === "000000");
    if (!isSuccess) {
      const safeMsg = errorMsg ? errorMsg.slice(0, 180) : `红茶接口返回异常（${errorCode || `HTTP ${response.status}`}）`;
      const isBalance = /balance|insufficient|credit|资金|余额/i.test(`${errorCode} ${errorMsg}`);
      throw new EsimaccessError(
        isBalance ? "ESIMACCESS_INSUFFICIENT_BALANCE" : errorCode ? `ESIMACCESS_${errorCode}` : "ESIMACCESS_API_ERROR",
        safeMsg,
        {
          httpStatus: response.status >= 400 && response.status < 500 ? response.status : 502,
          retryable: !isBalance && response.status >= 500,
        },
      );
    }

    return asRecord(payload.obj);
  }

  return {
    async getBalance(): Promise<EsimaccessBalanceResult> {
      const obj = await postJson("/balance/query", {});
      const rawBalance = Number(obj.balance ?? 0);
      const balanceStr = esimaccessRawAmountToUsdString(obj.balance ?? 0) ?? "0.0000";
      return {
        balance: balanceStr,
        balanceRaw: Number.isFinite(rawBalance) ? Math.trunc(rawBalance) : 0,
        currency: String(obj.currency ?? "USD").trim().toUpperCase() || "USD",
      };
    },

    async listPackages(filter?: {
      locationCode?: string;
      packageCode?: string;
      slug?: string;
      type?: "BASE" | "TOPUP";
      iccid?: string;
      query?: string;
      fxRate?: number;
      markupMultiplier?: number;
    }): Promise<NormalizedEsimaccessPackage[]> {
      const body: Record<string, unknown> = {
        type: filter?.type ?? "BASE",
      };
      if (filter?.locationCode && filter.locationCode !== "ALL") {
        body.locationCode = filter.locationCode.trim().toUpperCase();
      }
      if (filter?.packageCode) {
        body.packageCode = filter.packageCode.trim();
      }
      if (filter?.slug) {
        body.slug = filter.slug.trim();
      }
      if (filter?.iccid) {
        body.iccid = filter.iccid.trim();
      }

      const obj = await postJson("/package/list", body);
      const rawList = Array.isArray(obj.packageList) ? obj.packageList : [];
      const fxRate = filter?.fxRate ?? parseEsimaccessFxRate();
      const normalized = rawList
        .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
        .map((item) =>
          normalizeEsimaccessPackage(item, {
            fxRate,
            markupMultiplier: filter?.markupMultiplier ?? 1.3,
          }),
        );

      const q = String(filter?.query ?? "").trim().toLowerCase();
      if (!q) return normalized;
      return normalized.filter((pkg) =>
        `${pkg.packageCode} ${pkg.name} ${pkg.locationCode} ${pkg.location} ${pkg.description ?? ""}`
          .toLowerCase()
          .includes(q),
      );
    },

    async orderProfiles(input: {
      transactionId: string;
      packageCode: string;
      count: number;
      priceRaw?: number | null;
    }): Promise<EsimaccessOrderResult> {
      const pkgEntry: Record<string, unknown> = {
        packageCode: input.packageCode.trim(),
        count: input.count,
      };
      if (Number.isFinite(input.priceRaw) && Number(input.priceRaw) > 0) {
        pkgEntry.price = Math.trunc(Number(input.priceRaw));
      }
      const body: Record<string, unknown> = {
        transactionId: input.transactionId.trim(),
        packageInfoList: [pkgEntry],
      };
      if (Number.isFinite(input.priceRaw) && Number(input.priceRaw) > 0) {
        body.amount = Math.trunc(Number(input.priceRaw)) * input.count;
      }

      const obj = await postJson("/esim/order", body);
      const orderNo = String(obj.orderNo ?? "").trim();
      if (!orderNo) {
        throw new EsimaccessError("ESIMACCESS_ORDER_NO_MISSING", "红茶下单响应缺少 orderNo", {
          httpStatus: 502,
          retryable: false,
        });
      }
      const amountRaw = Number.isFinite(Number(obj.amount)) ? Math.trunc(Number(obj.amount)) : null;
      return {
        orderNo,
        transactionId: String(obj.transactionId ?? input.transactionId).trim(),
        amountUsd: amountRaw !== null ? esimaccessRawAmountToUsdString(amountRaw) : null,
        amountRaw,
      };
    },

    async queryProfiles(filter: {
      orderNo?: string;
      iccid?: string;
      esimTranNo?: string;
      pageNum?: number;
      pageSize?: number;
    }): Promise<EsimaccessProfileRow[]> {
      const body: Record<string, unknown> = {
        pager: {
          pageNum: filter.pageNum ?? 1,
          pageSize: filter.pageSize ?? 20,
        },
      };
      if (filter.orderNo) body.orderNo = filter.orderNo.trim();
      if (filter.iccid) body.iccid = filter.iccid.trim();
      if (filter.esimTranNo) body.esimTranNo = filter.esimTranNo.trim();

      const obj = await postJson("/esim/query", body);
      const list = Array.isArray(obj.esimList) ? obj.esimList : [];
      return list.filter((item): item is EsimaccessProfileRow => Boolean(item) && typeof item === "object");
    },

    async cancelProfile(input: { iccid?: string; esimTranNo?: string }): Promise<{ ok: true }> {
      const body: Record<string, unknown> = {};
      if (input.iccid) body.iccid = input.iccid.trim();
      if (input.esimTranNo) body.esimTranNo = input.esimTranNo.trim();
      if (!body.iccid && !body.esimTranNo) {
        throw new EsimaccessError("ESIMACCESS_CANCEL_KEY_MISSING", "撤单必须提供 iccid 或 esimTranNo", {
          httpStatus: 400,
          retryable: false,
        });
      }
      await postJson("/esim/cancel", body);
      return { ok: true };
    },
  };
}
