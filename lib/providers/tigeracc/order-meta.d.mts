export type TigeraccOrderMeta = {
  upstreamOrderId: string | null;
  status: string;
  totalPrice: number | null;
  content: string | null;
};

export function extractTigeraccDeliveryContent(raw: Record<string, unknown>): string | null;
export function extractTigeraccOrderMeta(raw: Record<string, unknown>): TigeraccOrderMeta;
export function mergeTigeraccOrderMeta(previous: TigeraccOrderMeta, polled: TigeraccOrderMeta): TigeraccOrderMeta;
