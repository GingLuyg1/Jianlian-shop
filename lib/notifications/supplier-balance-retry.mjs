export const DEFAULT_SUPPLIER_TIMEOUT_MS = 8000;
export const DEFAULT_SUPPLIER_MAX_ATTEMPTS = 2;
export const DEFAULT_SUPPLIER_RETRY_DELAY_MS = 1200;

function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label}_TIMEOUT`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isConfigError(error) {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  const code = error && typeof error === "object" && "code" in error ? String(error.code ?? "") : "";
  const combined = `${code} ${msg}`;
  return (
    combined.includes("NOT_CONFIGURED") ||
    combined.includes("MISSING") ||
    combined.includes("未配置")
  );
}

function isTimeoutError(error) {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  const code = error && typeof error === "object" && "code" in error ? String(error.code ?? "") : "";
  const combined = `${code} ${msg}`.toUpperCase();
  return combined.includes("TIMEOUT") || msg.includes("超时");
}

/**
 * Checks a single upstream supplier balance with automatic retry debounce
 * (default: 2 attempts) so transient single-shot network/CDN jitter does not
 * trigger false Telegram ops alerts.
 */
export async function runSupplierBalanceCheck({
  name,
  fn,
  timeoutMs = DEFAULT_SUPPLIER_TIMEOUT_MS,
  maxAttempts = DEFAULT_SUPPLIER_MAX_ATTEMPTS,
  retryDelayMs = DEFAULT_SUPPLIER_RETRY_DELAY_MS,
}) {
  const attempts = Math.max(1, Math.trunc(Number(maxAttempts) || DEFAULT_SUPPLIER_MAX_ATTEMPTS));
  let lastError = null;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const res = await withTimeout(fn(), timeoutMs, name);
      const num = Number(res.amount);
      const currency = (res.currency || "CNY").toUpperCase();
      if (res.amount == null || String(res.amount).trim() === "" || !Number.isFinite(num)) {
        return { name, ok: false, display: "余额未知" };
      }
      const low = typeof res.lowThreshold === "number" && num < res.lowThreshold;
      const prefix = currency === "CNY" ? "¥" : currency === "USD" ? "$" : "";
      const suffix = prefix ? "" : ` ${currency}`;
      return {
        name,
        ok: true,
        low,
        display: `${prefix}${num.toFixed(2)}${suffix}${low ? " ⚠️ 偏低" : ""}`,
      };
    } catch (error) {
      lastError = error;
      if (error?.status === 522) return { name, ok: false, display: "上游连接超时（HTTP 522），余额未知" };
      if (error?.code === "KUAJINGZY_AUTH_OR_PERMISSION") return { name, ok: false, display: "接口鉴权失败，请核对密钥或权限" };
      if (isConfigError(error)) {
        return { name, ok: false, display: "未配置密钥" };
      }
      if (attempt < attempts && retryDelayMs > 0) {
        await sleep(retryDelayMs);
      }
    }
  }

  if (isTimeoutError(lastError)) {
    return { name, ok: false, display: "接口超时" };
  }
  return { name, ok: false, display: "暂不可达" };
}
