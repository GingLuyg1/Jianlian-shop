// This format is already used by live orders. Keep it stable across retries and reconciliation.
export function buildDownstreamOrderNo(orderId: string, orderItemId: string) {
  const order = orderId.replace(/-/g, "").slice(0, 16);
  const item = orderItemId.replace(/-/g, "").slice(0, 16);
  return `jl_${order}_${item}`;
}
