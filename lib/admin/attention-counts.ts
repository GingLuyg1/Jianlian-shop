type Row = Record<string, unknown>;

export const CLOSED_ORDER_PAYMENTS = "(paid,closed,cancelled,expired,refunded)";
export const CLOSED_RECHARGES = "(succeeded,paid,completed,closed,cancelled,expired,rejected)";

function units(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 0;
}

export function sumActiveSkuStock(rows: Row[]) {
  const stock = new Map<string, number>();
  for (const row of rows) {
    const id = String(row.product_id ?? "").trim();
    if (id) stock.set(id, (stock.get(id) ?? 0) + units(row.stock));
  }
  return stock;
}

export function productUnits(p: Row, stock: Map<string, number>) {
  return p.has_skus === true ? (stock.get(String(p.id)) ?? 0) : units(p.stock);
}

export function lowStock(units: number) {
  return units > 0 && units <= 5;
}
