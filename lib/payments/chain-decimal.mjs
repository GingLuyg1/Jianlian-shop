// Shared exact BigInt decimal math & pure status helpers for USDT chain payment services
// (BEP20 & TRC20). Pure ESM so Node unit tests can import directly without Next.js runtime.

export function pow10(decimals) {
  let value = BigInt(1);
  for (let index = 0; index < decimals; index += 1) {
    value *= BigInt(10);
  }
  return value;
}

export function ceilDiv(numerator, denominator) {
  return (numerator + denominator - BigInt(1)) / denominator;
}

export function decimalString(value) {
  const text = String(value ?? "0").trim();
  if (!/^\d+(\.\d+)?$/.test(text)) return "0";
  const [integerPart, fractionPart] = text.split(".");
  const integer = integerPart.replace(/^0+(?=\d)/, "") || "0";
  if (!fractionPart) return integer;
  const fraction = fractionPart.replace(/0+$/, "");
  return fraction ? `${integer}.${fraction}` : integer;
}

export function decimalToScaled(value, scale) {
  const [integerPart, fractionPart = ""] = decimalString(value).split(".");
  const normalizedFraction = (fractionPart + "0".repeat(scale)).slice(0, scale);
  return BigInt(integerPart || "0") * pow10(scale) + BigInt(normalizedFraction || "0");
}

export function scaledToDecimal(value, scale) {
  const base = pow10(scale);
  const integer = value / base;
  const fraction = (value % base).toString().padStart(scale, "0").replace(/0+$/, "");
  return fraction ? `${integer}.${fraction}` : integer.toString();
}

export function scaledToFixedDecimal(value, scale) {
  const base = pow10(scale);
  const integer = value / base;
  const fraction = (value % base).toString().padStart(scale, "0");
  return `${integer}.${fraction}`;
}

export function normalizeDecimal(value, scale, rounding = "truncate") {
  const text = decimalString(value);
  const [integerPart, fractionPart = ""] = text.split(".");
  if (fractionPart.length <= scale) {
    return fractionPart
      ? `${integerPart}.${fractionPart.replace(/0+$/, "")}`.replace(/\.$/, "")
      : integerPart;
  }
  const truncated = fractionPart.slice(0, scale);
  const hasRemainder = /[1-9]/.test(fractionPart.slice(scale));
  let units = BigInt(integerPart || "0") * pow10(scale) + BigInt(truncated || "0");
  if (rounding === "ceil" && hasRemainder) units += BigInt(1);
  return scaledToDecimal(units, scale);
}

export function decimalToRawAmount(value, decimals) {
  const [integerPart, fractionPart = ""] = normalizeDecimal(value, decimals).split(".");
  const normalizedFraction = (fractionPart + "0".repeat(decimals)).slice(0, decimals);
  return BigInt(integerPart || "0") * pow10(decimals) + BigInt(normalizedFraction || "0");
}

export function rawToDecimal(raw, decimals) {
  const base = pow10(decimals);
  const integer = raw / base;
  const fraction = (raw % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return fraction ? `${integer}.${fraction}` : integer.toString();
}

export function isUniqueViolation(error) {
  return error?.code === "23505";
}

export function getChainUserPaymentAction(session, nowMs = Date.now()) {
  if (session.status === "paid") return "paid";
  if (session.manual_review_decision === "rejected") return "rejected";
  if (session.status === "expired") return "closed";
  if (
    ["manual_review", "confirming", "verified", "completing", "payment_failed", "underpaid"].includes(
      session.status
    )
  ) {
    return "view_status";
  }
  const expiresAt = Date.parse(String(session.expires_at ?? ""));
  if (Number.isFinite(expiresAt) && expiresAt <= nowMs) return "renew_payment_session";
  return "continue_active_payment";
}
