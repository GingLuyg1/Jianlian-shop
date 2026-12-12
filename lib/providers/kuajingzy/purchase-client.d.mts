type KuajingZyBinding = Readonly<{
  supplier: "kuajingzy"; productId: string; sku: string | null;
  websiteProductId: string; websiteSkuId: string | null;
  maxUnitCost: string; minUnitProfit: string; minMarginBps: number; enabled: boolean;
}>;
type KuajingZyFrozenRequest = Readonly<{ key: string; body: string; fingerprint: string }>;
type KuajingZyExpectedOrder = Readonly<{
  itemId: string; skuId?: string | null; quantity: number; expectedAmount: string;
}>;
type KuajingZyOrderResult = Readonly<{
  orderCode: string; itemId: string; skuId: string | null; quantity: number;
  currency: "CNY"; unitPrice: string | null; totalPrice: string;
  status: "paid" | "processing" | "completed" | "cancelled";
  refundStatus: "none" | "partial" | "full"; refundAmount: string;
  deliveryPresent: boolean; deliveryCount: number;
}>;
export const KUAJINGZY_DURABLE_SUBMIT:unique symbol;
export class KuajingZyPurchaseError extends Error {
  readonly classification:string;readonly code:string;readonly httpStatus:number|null;
}
export function createKuajingZyPurchaseClient(input:{
  apiKey:string|undefined;fetchImpl:typeof fetch;timeoutMs?:number;environment?:NodeJS.ProcessEnv;releaseGate?:boolean;
}):Readonly<{
  purchase(frozen:KuajingZyFrozenRequest,authority:typeof KUAJINGZY_DURABLE_SUBMIT,binding:KuajingZyBinding):Promise<KuajingZyOrderResult>;
  getOrder(id:string,expected:KuajingZyExpectedOrder):Promise<KuajingZyOrderResult>;
}>;
export function classifyKuajingZyOrder(result:KuajingZyOrderResult):string;
export function commitKuajingZyPrivateDelivery(result:KuajingZyOrderResult,commit:(content:string)=>Promise<unknown>|unknown):Promise<void>;
