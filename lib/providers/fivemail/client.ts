import "server-only";

const DEFAULT_FIVEMAIL_BASE_URL = "https://gapi.mailsapi.com";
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
      signal: controller.signal,
    });
    const text = await response.text();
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

export type FivemailOtpFetchResult =
  | { status: "done"; code: string }
  | { status: "waiting"; message: string }
  | { status: "error"; errorCode: string; message: string };

/**
 * 轮询指定 uid 的最新验证码。
 * 5mail 规范：code === 0 成功拿到验证码；code === 601 等待验证码到达。
 */
export async function fetchFivemailOtpCode(input: {
  uid: string;
  codeTime?: number;
}): Promise<FivemailOtpFetchResult> {
  const res = await requestFivemail<Record<string, unknown> | string>("/api/code/fetch", {
    uid: input.uid,
    codetime: input.codeTime ?? 0,
  });

  if (res.code === 601) {
    return { status: "waiting", message: "暂未收到验证码，请 3 秒后重试" };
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

/**
 * 查询 5mail 账户余额（供内部监控/余额预警使用）。
 */
export async function fetchFivemailBalance(): Promise<{ balance: number | null; raw: unknown }> {
  const res = await requestFivemail<Record<string, unknown> | number>("/api/user/balance", {});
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
  return { balance: Number.isFinite(num) ? num : null, raw: res.data };
}
