import "server-only";

const EMAIL_PATTERN = /^[^\s@<>]{1,64}@[^\s@<>]{1,190}$/;

export function resolveSupplierAlertRecipient(env: NodeJS.ProcessEnv = process.env): string | null {
  const value = String(env.SUPPLIER_BALANCE_ALERT_EMAIL ?? "").trim();
  if (!value || value.length > 254 || !EMAIL_PATTERN.test(value)) return null;
  return value;
}
