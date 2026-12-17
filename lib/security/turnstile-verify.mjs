export function getTurnstileSiteKeyFromEnv(env = process.env) {
  const direct = env?.["TURNSTILE_SITE_KEY"]?.trim();
  if (direct) return direct;
  return env?.["NEXT_PUBLIC_TURNSTILE_SITE_KEY"]?.trim() || "";
}

export function getTurnstileSecretKeyFromEnv(env = process.env) {
  return env?.["TURNSTILE_SECRET_KEY"]?.trim() || "";
}

export function isTurnstileConfiguredFromEnv(env = process.env) {
  return Boolean(getTurnstileSecretKeyFromEnv(env) && getTurnstileSiteKeyFromEnv(env));
}

export async function verifyTurnstileTokenWithOptions(token, remoteIp = null, options = {}) {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const requireWhenSecretPresent = Boolean(options.requireWhenSecretPresent);
  const missingTokenMessage =
    typeof options.missingTokenMessage === "string" && options.missingTokenMessage.trim()
      ? options.missingTokenMessage.trim()
      : "请先完成 Cloudflare 人机验证后再查询";
  const timeoutMs =
    typeof options.timeoutMs === "number" && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : 8000;

  const secret = getTurnstileSecretKeyFromEnv(env);
  const siteKey = getTurnstileSiteKeyFromEnv(env);

  // When requireWhenSecretPresent is enabled (e.g. eco-transfer send-otp),
  // configuring TURNSTILE_SECRET_KEY alone enforces server-side verification.
  // Otherwise preserve legacy behaviour: both secret & siteKey must be set.
  if (requireWhenSecretPresent ? !secret : !secret || !siteKey) {
    return { ok: true, skipped: true };
  }

  const trimmed = String(token ?? "").trim();
  if (!trimmed) {
    return {
      ok: false,
      code: "TURNSTILE_REQUIRED",
      message: missingTokenMessage,
    };
  }

  if (typeof fetchImpl !== "function") {
    return {
      ok: false,
      code: "TURNSTILE_UPSTREAM_ERROR",
      message: "人机验证服务暂时不可用，请稍后重试",
    };
  }

  try {
    const body = new URLSearchParams();
    body.set("secret", secret);
    body.set("response", trimmed);
    if (remoteIp && remoteIp !== "unknown") {
      body.set("remoteip", remoteIp);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const response = await fetchImpl("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      cache: "no-store",
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    if (!response.ok) {
      return {
        ok: false,
        code: "TURNSTILE_UPSTREAM_ERROR",
        message: "人机验证服务暂时不可用，请稍后重试",
      };
    }

    const payload = await response.json().catch(() => null);

    if (!payload?.success) {
      return {
        ok: false,
        code: "TURNSTILE_INVALID",
        message: "人机验证未通过或已过期，请刷新后重试",
      };
    }

    return { ok: true };
  } catch {
    return {
      ok: false,
      code: "TURNSTILE_TIMEOUT",
      message: "人机验证超时，请重试",
    };
  }
}
