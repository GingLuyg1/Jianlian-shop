/**
 * Formats an order's `customer_note` for customer-facing display.
 *
 * Strips auto-injected internal SKU prefix lines (e.g. `SKU：自动助力 10亿 Token`
 * or `SKU: xxx`) so customers only see meaningful remarks they entered (such as
 * Muse invite codes, custom form inputs, or manual notes).
 *
 * @param {string | null | undefined} note
 * @returns {string}
 */
export function formatCustomerVisibleOrderNote(note) {
  if (typeof note !== "string") return "";
  const lines = note
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !/^SKU\s*[：:]/i.test(line));
  return lines.join("\n");
}
