export type XiamuidOrderMeta = {
  upstreamOrderId: string | null;
  status: string;
  totalPrice: number | null;
  content: string | null;
};

export function extractXiamuidDeliveryContent(raw: Record<string, unknown>): string | null;
export function extractXiamuidOrderMeta(raw: Record<string, unknown>): XiamuidOrderMeta;
export function mergeXiamuidOrderMeta(previous: XiamuidOrderMeta, polled: XiamuidOrderMeta): XiamuidOrderMeta;
