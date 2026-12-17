export const MIN_AUTH_PASSWORD_LENGTH = 8;
export const MAX_AUTH_PASSWORD_BYTES = 72;
export const PASSWORD_POLICY_DESCRIPTION = "密码需为 8–72 位字符（不支持超过 72 字节），建议使用字母与数字组合。";

export function getUtf8ByteLength(value: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(value).length;
  }
  return Buffer.byteLength(value, "utf8");
}

export function validateAuthPassword(value: string) {
  if (value.length < MIN_AUTH_PASSWORD_LENGTH) {
    return `密码至少需要 ${MIN_AUTH_PASSWORD_LENGTH} 位字符。`;
  }
  if (getUtf8ByteLength(value) > MAX_AUTH_PASSWORD_BYTES) {
    return `密码长度不能超过 ${MAX_AUTH_PASSWORD_BYTES} 字节（约 72 个英文字符或 24 个中文字符），请适当缩短。`;
  }
  return "";
}

export function isEmailFormatValid(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim().toLowerCase());
}

export function isSamePasswordAuthError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = "code" in error && typeof (error as { code?: unknown }).code === "string"
    ? (error as { code: string }).code.toLowerCase()
    : "";
  const message = "message" in error && typeof (error as { message?: unknown }).message === "string"
    ? (error as { message: string }).message.toLowerCase()
    : "";
  return code === "same_password" || message.includes("different from the old password") || message.includes("same password");
}

export function getSafeAuthErrorMessage(error: unknown, fallback: string) {
  const code =
    error &&
    typeof error === "object" &&
    "code" in error &&
    typeof (error as { code?: unknown }).code === "string"
      ? (error as { code: string }).code.toLowerCase()
      : "";
  const message =
    error &&
    typeof error === "object" &&
    "message" in error &&
    typeof (error as { message?: unknown }).message === "string"
      ? (error as { message: string }).message.toLowerCase()
      : "";

  if (message.includes("invalid login credentials")) return "邮箱或密码不正确。";
  if (message.includes("email not confirmed")) return "邮箱尚未验证，请先完成邮箱验证。";
  if (message.includes("invalid email")) return "邮箱格式不正确。";
  if (isSamePasswordAuthError(error)) {
    return "新密码不能与当前密码相同，如注册时已设置此密码请直接登录。";
  }
  if (message.includes("72") || message.includes("too long") || message.includes("maximum")) {
    return `密码长度不能超过 ${MAX_AUTH_PASSWORD_BYTES} 字节，请适当缩短后重试。`;
  }
  if (message.includes("at least") || message.includes("too short") || message.includes("minimum")) {
    return `密码至少需要 ${MIN_AUTH_PASSWORD_LENGTH} 位字符。`;
  }
  if (code === "weak_password" || message.includes("pwned") || message.includes("leaked") || message.includes("breach")) {
    return "该密码过于简单或存在公开泄露风险，请更换其他 8–72 位密码。";
  }
  if (message.includes("password")) {
    return "密码不符合格式要求（需为 8–72 位字符），请调整后重试。";
  }
  if (message.includes("rate") || message.includes("too many")) return "请求过于频繁，请稍后再试。";
  if (message.includes("signup") && message.includes("disabled")) return "注册服务暂时不可用。";
  if (message.includes("already registered") || message.includes("already exists")) {
    return "该邮箱已注册，请直接登录；如忘记密码请点击「忘记密码」重置。";
  }

  return fallback;
}

export function getSafeNetworkAuthMessage(error: unknown) {
  const message =
    error instanceof Error ? error.message.toLowerCase() : String(error ?? "").toLowerCase();
  if (message.includes("failed to fetch") || message.includes("networkerror") || message.includes("load failed")) {
    return "无法连接认证服务，请稍后重试。";
  }
  return "认证请求失败，请稍后重试。";
}